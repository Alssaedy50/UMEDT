import { buildCanonicalPerLeadFromDspCells } from '../services/ecgCanonicalStandardService';
import { EcgFullScreenCropModal } from './EcgFullScreenCropModal';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BookmarkCheck,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  Grid3X3,
  Download,
  FileCode2,
  FlaskConical,
  FolderHeart,
  Gauge,
  Image as ImageIcon,
  Layers,
  ListChecks,
  Maximize2,
  MoreVertical,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Share2,
  Upload,
  Wand2,
  X,
  XCircle,
  Zap
,
  ShieldCheck
,
  FolderPlus
,
  BookOpen
,
  GraduationCap
,
  ClipboardCheck,
  Folder
} from 'lucide-react';
import {
  ECG_CONDITIONS,
  EcgConditionId,
  EcgLeadLayout,
  EcgQuestionMode,
  generateDynamicEcgQuestion,
  generateEcgStrip,
  resolveEffectivePerLeadOverrides,
  StandardLeadName
} from '../services/ecgGeneratorService';
import {
  analyzeEcg12LeadGridOffline,
  analyzeEcgImageOffline,
  buildInteractiveStripFromAnalysis,
  detectImageLayoutPreset,
  Ecg12LeadScanResult,
  EcgImageAnalysisResult,
  EcgScanBandMode,
  EcgScanLayoutMode,
  synthesize12LeadFindings
} from '../services/ecgImageAnalyzerService';
import {
  buildEcgAiPrompt,
  buildEcgCaseJsonExport,
  deleteEcgCaseWithMediaAsync,
  loadCustomEcgTracks,
  addCustomEcgTrack,
  updateEcgCaseReviewAndBank,
  type CustomEcgTrack,
  ECG_CASES_UPDATED_EVENT,
  loadSavedEcgCases,
  parseImportedEcgJson,
  resolveEcgCaseImageDataUrlAsync,
  saveEcgCaseWithMediaAsync,
  SavedEcgCase
} from '../services/ecgStorageService';
import {
  buildEcgCaseXml,
  parseEcgCaseXml
} from '../services/ecgXmlPackageService';
import {
  buildStandaloneEcgHtmlAsync,
  buildSingleEcgCaseHtmlAsync
} from '../services/ecgStandaloneExportService';
import { prepareAndDownloadFile } from '../utils/downloadHelper';
import { EcgInteractiveViewer } from './EcgInteractiveViewer';
import { EcgGuidedCoachPanel } from './EcgGuidedCoachPanel';
import { EcgTop100AtlasView } from './EcgTop100AtlasView';
import { usePracticalArabicEnabled } from '../services/ecgLanguagePref';
import {
  buildEcgGuidedSessionFromAtlasCase
} from '../services/ecgGuidedCoachService';
import {
  loadTop100Progress,
  recordTop100Outcome,
  TOP_100_TRACKS,
  type Top100EcgCase,
  type Top100ProgressState
} from '../data/ecgTop100Atlas';
import {
  buildEcgGuidedSession,
  buildEcgGuidedSessionFromBankCase,
  type EcgCoachMode,
  type EcgGuidedSession
} from '../services/ecgGuidedCoachService';
import { writeClipboardTextSafe } from '../utils/clipboardHelper';
import { StructuredExplanationView } from './StructuredExplanationView';

interface EcgStudioViewProps {
  onBack?: () => void;
  onOpenLibraryImport?: () => void;
  initialDrillMode?: EcgQuestionMode;
  showToast: (message: string, tone?: 'success' | 'info') => void;
}

type StudioTab = 'drill' | 'scanner' | 'explorer' | 'bank';

const DRILL_MODES: ReadonlyArray<{
  id: EcgQuestionMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'guided_steps', label: '7-Step Coach', icon: ListChecks },
  { id: 'rhythm_id', label: '12-Lead', icon: Activity },
  { id: 'rate_calc', label: 'Rate', icon: Gauge },
  { id: 'axis_leads', label: 'Axis', icon: Compass },
  { id: 'rapid_osce', label: 'OSCE', icon: Zap }
];


interface ScannedLeadSnapshot {
  tag: 'II' | 'V1' | 'V2_V4' | 'V5_V6' | 'III_aVF';
  label: string;
  hr: number;
  isRegular: boolean;
  pWaveRatio: number;
  prMs: number;
  qrsMs: number;
  qtcMs: number;
  stMm: number;
  tToR: number;
}

function synthesizeMultiLeadFindings(leads: ScannedLeadSnapshot[]): {
  consensusHr: number;
  consensusQrs: number;
  primaryConclusion: string;
  bullets: string[];
} {
  const mapped = leads.flatMap((l) => {
    const base = {
      ok: true,
      heartRateBpm: l.hr,
      isRegular: l.isRegular,
      rrCvPercent: l.isRegular ? 4 : 20,
      pWaveRatio: l.pWaveRatio,
      prMs: l.prMs,
      qrsMs: l.qrsMs,
      qtcFMs: l.qtcMs,
      stDeviationMm: l.stMm,
      tToRRatio: l.tToR
    };
    if (l.tag === 'III_aVF') return [{ ...base, leadName: 'III' }, { ...base, leadName: 'aVF' }];
    if (l.tag === 'V2_V4') return [{ ...base, leadName: 'V2' }, { ...base, leadName: 'V3' }, { ...base, leadName: 'V4' }];
    if (l.tag === 'V5_V6') return [{ ...base, leadName: 'V5' }, { ...base, leadName: 'V6' }, { ...base, leadName: 'I' }];
    return [{ ...base, leadName: l.tag }];
  });
  const syn = synthesize12LeadFindings(mapped);
  return {
    consensusHr: syn.consensusHr,
    consensusQrs: syn.consensusQrs,
    primaryConclusion: syn.primaryConclusion,
    bullets: syn.bullets
  };
}

interface BankQuizOption {
  id: string;
  label: string;
  isCorrect: boolean;
}

function buildBankQuizOptions(target: SavedEcgCase, allCases: SavedEcgCase[]): BankQuizOption[] {
  const norm = (s: string) => s.trim().toLowerCase();
  const targetNorm = norm(target.titleEn);
  const used = new Set<string>([targetNorm]);
  const distractors: string[] = [];

  const tryPush = (candidate: string) => {
    const trimmed = candidate.trim();
    if (!trimmed) return;
    const n = norm(trimmed);
    if (used.has(n) || n.includes(targetNorm) || targetNorm.includes(n)) return;
    used.add(n);
    distractors.push(trimmed);
  };

  const shuffleArr = <T,>(arr: readonly T[]): T[] => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  // 1. Prioritize explicit clinical differentials on the case itself
  if (Array.isArray(target.differentialsEn)) {
    for (const diff of shuffleArr(target.differentialsEn)) {
      if (distractors.length >= 3) break;
      tryPush(diff);
    }
  }

  // 2. Prioritize same-condition differential pairs from the clinical ontology
  const matchedCond = target.conditionId
    ? ECG_CONDITIONS.find((c) => c.id === target.conditionId)
    : undefined;
  if (matchedCond && distractors.length < 3) {
    for (const pairId of shuffleArr(matchedCond.differentialPairIds || [])) {
      if (distractors.length >= 3) break;
      const pairCond = ECG_CONDITIONS.find((c) => c.id === pairId);
      if (pairCond) tryPush(pairCond.nameEn);
    }
  }

  // 3. Same-track shuffled bank cases, then remaining shuffled bank cases
  const sameTrack = shuffleArr(allCases.filter((c) => c.id !== target.id && target.bankTrackId && c.bankTrackId === target.bankTrackId));
  const otherBank = shuffleArr(allCases.filter((c) => c.id !== target.id && (!target.bankTrackId || c.bankTrackId !== target.bankTrackId)));
  for (const c of [...sameTrack, ...otherBank]) {
    if (distractors.length >= 3) break;
    tryPush(c.titleEn);
  }

  // 4. Shuffled fallback from same-category then all ECG_CONDITIONS
  const sameCatConds = matchedCond
    ? shuffleArr(ECG_CONDITIONS.filter((c) => c.category === matchedCond.category))
    : [];
  const otherConds = shuffleArr(ECG_CONDITIONS);
  for (const cond of [...sameCatConds, ...otherConds]) {
    if (distractors.length >= 3) break;
    tryPush(cond.nameEn);
  }

  const raw: BankQuizOption[] = [
    { id: 'bank-correct', label: target.titleEn, isCorrect: true },
    ...distractors.slice(0, 3).map((label, i) => ({
      id: `bank-d-${i}`,
      label,
      isCorrect: false
    }))
  ];

  // Fisher-Yates shuffle
  for (let i = raw.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [raw[i], raw[j]] = [raw[j], raw[i]];
  }
  return raw;
}

function buildStripForSavedCase(saved: SavedEcgCase) {
  if (saved.digitizedLeads && saved.digitizedLeads.length >= 2) {
    const speed = saved.paperSpeedMmPerSec || 25;
    const widthMm = saved.digitizedWidthMm || 262;
    const hasRhythmRow = saved.digitizedLeads.some((l) => l.gridRow >= 3);
    const heightMm = saved.digitizedHeightMm || (hasRhythmRow ? 140 : 105);
    const hr = saved.heartRateBpm || saved.overrideHr || 0;
    const matchedCond =
      (saved.conditionId && ECG_CONDITIONS.find((c) => c.id === saved.conditionId)) ||
      ECG_CONDITIONS[0];
    return {
      seed: 2026 + saved.id.length * 17,
      condition: {
        ...matchedCond,
        nameEn: saved.titleEn || matchedCond.nameEn,
        axisLabelEn: saved.axisLabel || matchedCond.axisLabelEn
      },
      heartRateBpm: hr,
      prMs: saved.prMs || 0,
      qrsMs: saved.qrsMs || 0,
      rrMmAvg: hr > 0 ? Number(((60 / hr) * speed).toFixed(2)) : 20,
      durationSec: Number((widthMm / speed).toFixed(1)),
      paperSpeedMmPerSec: speed,
      widthMm,
      heightMm,
      layout: saved.digitizedLayout || ('12lead' as const),
      leads: saved.digitizedLeads.map((l) => ({
        leadName: l.leadName,
        gridCol: l.gridCol,
        gridRow: l.gridRow,
        pathD: l.pathD,
        rPeaksMm: l.leadName === 'Rhythm II' || l.leadName === 'II' ? (saved.rPeaksMm || []) : []
      })),
      clueRangeMm: [28, 75] as [number, number]
    };
  }
  if (saved.conditionId) {
    return generateEcgStrip(saved.conditionId, {
      layout: saved.digitizedLayout === 'rhythm_ii' ? 'rhythm_ii' : '12lead',
      overrideHr: saved.overrideHr || saved.heartRateBpm,
      overridePrMs: saved.prMs,
      overrideQrsMs: saved.qrsMs,
      overrideAxisLabel: saved.axisLabel,
      perLeadOverrides: resolveEffectivePerLeadOverrides(saved),
      seed: 2026 + saved.id.length * 17
    });
  }
  if (saved.digitizedSamplesMmY && saved.digitizedSamplesMmY.length > 5) {
    const speed = saved.paperSpeedMmPerSec || 25;
    const widthMm = saved.digitizedWidthMm || 150;
    return buildInteractiveStripFromAnalysis({
      ok: true,
      engine: 'kotlin_native',
      widthMm,
      durationSec: Number((widthMm / speed).toFixed(1)),
      paperSpeedMmPerSec: speed,
      bandTopRatio: 0.25,
      bandBottomRatio: 0.75,
      heartRateBpm: saved.heartRateBpm || 0,
      isRegular: saved.isRegular ?? true,
      rrCvPercent: saved.rrCvPercent ?? 0,
      prMs: saved.prMs,
      qrsMs: saved.qrsMs || 0,
      qtcMs: saved.qtcMs,
      qtcFMs: saved.qtcFMs,
      stDeviationMm: saved.stDeviationMm || 0,
      rPeaksCount: saved.rPeaksMm?.length || 0,
      rPeaksMm: saved.rPeaksMm || [],
      samplesMmY: saved.digitizedSamplesMmY,
      findingsAr: [],
      findingsEn: [],
      suspectedPatterns: [],
      signalQualityPercent: 0,
      confidencePercent: 0
    });
  }
  return null;
}

export const EcgStudioView: React.FC<EcgStudioViewProps> = ({
  onBack,
  initialDrillMode = 'guided_steps',
  showToast
}) => {
  const [studioTab, setStudioTab] = useState<StudioTab>('drill');
  const [practicalArabic, setPracticalArabic] = usePracticalArabicEnabled();
  const [bankSubTab, setBankSubTab] = useState<'top100' | 'saved'>('top100');
  const [top100Progress, setTop100Progress] = useState<Top100ProgressState>(() => loadTop100Progress());
  const [atlasExamQueue, setAtlasExamQueue] = useState<Top100EcgCase[] | null>(null);
  const [atlasExamIdx, setAtlasExamIdx] = useState<number>(0);
  const [customTracks, setCustomTracks] = useState<CustomEcgTrack[]>(() => loadCustomEcgTracks());
  const [promoteCaseTarget, setPromoteCaseTarget] = useState<SavedEcgCase | null>(null);
  const [importedActionCase, setImportedActionCase] = useState<SavedEcgCase | null>(null);
  const [promoteTrackId, setPromoteTrackId] = useState<string>('mixed_clinical');
  const [newCustomTrackName, setNewCustomTrackName] = useState<string>('');
  const [drillMode, setDrillMode] = useState<EcgQuestionMode>(initialDrillMode);
  const [menuOpen, setMenuOpen] = useState(false);
  const [drillModeMenuOpen, setDrillModeMenuOpen] = useState(false);
  const [coachSettingsOpen, setCoachSettingsOpen] = useState(false);
  const [scanSettingsOpen, setScanSettingsOpen] = useState(false);
  const [bankDetailMenuOpen, setBankDetailMenuOpen] = useState(false);
  const [openBankCardMenuId, setOpenBankCardMenuId] = useState<string | null>(null);
  const [bankDetailViewMode, setBankDetailViewMode] = useState<'digital' | 'photo'>('digital');
  const [bankPerLeadExpanded, setBankPerLeadExpanded] = useState(false);

  // Unified Prompt & JSON Importer modal
  const [showImportModal, setShowImportModal] = useState(false);
  const [importModalTab, setImportModalTab] = useState<'prompt' | 'import'>('prompt');
  const [promptSource, setPromptSource] = useState<'auto' | 'photos' | 'syllabus'>('auto');
  const [promptCount, setPromptCount] = useState<'all' | number>('all');
  const [promptDetailLevel, setPromptDetailLevel] = useState<'standard' | 'consultant'>('standard');
  const [promptNotes, setPromptNotes] = useState('');
  const [importText, setImportText] = useState('');
  const [importFolderName, setImportFolderName] = useState('');
  const [openImportedFolderId, setOpenImportedFolderId] = useState<string | null>(null);
  const [importedSearchQuery, setImportedSearchQuery] = useState('');
  const [importedSelectMode, setImportedSelectMode] = useState(false);
  const [selectedImportedIds, setSelectedImportedIds] = useState<string[]>([]);
  const [openFolderMenuId, setOpenFolderMenuId] = useState<string | null>(null);

  // Dynamic Drill state + Rapid OSCE timer
  const [question, setQuestion] = useState(() => generateDynamicEcgQuestion('rhythm_id'));
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [timeLeftSec, setTimeLeftSec] = useState<number | null>(null);
  const [stats, setStats] = useState({ answered: 0, correct: 0, streak: 0 });

  // Interactive 7-Step Doctor's ECG Coach state
  const [coachMode, setCoachMode] = useState<EcgCoachMode>('guided');
  const [coachSource, setCoachSource] = useState<'all_patterns' | 'bank_cases'>('all_patterns');
  const [coachSession, setCoachSession] = useState<EcgGuidedSession>(() => buildEcgGuidedSession());
  const [coachCalipersNeeded, setCoachCalipersNeeded] = useState<boolean>(false);
  const [coachCompleted, setCoachCompleted] = useState<boolean>(false);

  // Live 12-Lead Explorer state (24 pathologies)
  const [explorerCondId, setExplorerCondId] = useState<EcgConditionId>('nsr');
  const [explorerLayout, setExplorerLayout] = useState<EcgLeadLayout>('12lead');
  const [explorerSeed, setExplorerSeed] = useState<number>(() => Math.floor(Math.random() * 999999));

  // Offline Image-to-Interactive-ECG Digitizer state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadedDataUrl, setUploadedDataUrl] = useState<string | null>(null);
  const [uploadedImgDims, setUploadedImgDims] = useState<{ width: number; height: number } | null>(null);
  const [isRotatingImage, setIsRotatingImage] = useState(false);
  const [isCropStudioOpen, setIsCropStudioOpen] = useState(false);
  const [showInlineCropSliders, setShowInlineCropSliders] = useState(false);
  const [scanDurationSec, setScanDurationSec] = useState<number>(10);
  const [scanSpeedMmSec, setScanSpeedMmSec] = useState<number>(25);
  const [scanBandMode, setScanBandMode] = useState<EcgScanBandMode>('auto');
  const [useCustomCrop, setUseCustomCrop] = useState(false);
  const [cropTopPct, setCropTopPct] = useState(60);
  const [cropBottomPct, setCropBottomPct] = useState(88);
  const [cropLeftPct, setCropLeftPct] = useState(0);
  const [cropRightPct, setCropRightPct] = useState(100);
  const [scanRotationDeg, setScanRotationDeg] = useState(0);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<EcgImageAnalysisResult | null>(null);
  const [scanLayoutMode, setScanLayoutMode] = useState<EcgScanLayoutMode>('grid_4x3_rhythm');
  const [grid12Result, setGrid12Result] = useState<Ecg12LeadScanResult | null>(null);
  const [selectedGridLeadName, setSelectedGridLeadName] = useState<string>('II');
  const [scannerDisplayMode, setScannerDisplayMode] = useState<'digitized' | 'overlay' | 'crop'>('crop');
  const [saveTitle, setSaveTitle] = useState('');
  const [scannedLeads, setScannedLeads] = useState<ScannedLeadSnapshot[]>([]);

  // Local ECG Case Bank + Bank Quiz Mode + OSCE Blind Mode + Per-Lead Inspector
  const [savedCases, setSavedCases] = useState<SavedEcgCase[]>(() => loadSavedEcgCases());
  const [activeBankCase, setActiveBankCase] = useState<SavedEcgCase | null>(null);
  const [bankBlindMode, setBankBlindMode] = useState(false);
  const [selectedBankLead, setSelectedBankLead] = useState<StandardLeadName>('V2');
  const [bankQuizQueue, setBankQuizQueue] = useState<SavedEcgCase[] | null>(null);
  const [bankQuizIdx, setBankQuizIdx] = useState(0);
  const [bankQuizSelectedId, setBankQuizSelectedId] = useState<string | null>(null);
  const [bankQuizScore, setBankQuizScore] = useState(0);
  const xmlFileInputRef = useRef<HTMLInputElement | null>(null);
  const [resolvedActiveBankImg, setResolvedActiveBankImg] = useState<string | undefined>(undefined);
  const [resolvedQuizBankImg, setResolvedQuizBankImg] = useState<string | undefined>(undefined);

  useEffect(() => {
    const refresh = () => setSavedCases(loadSavedEcgCases());
    window.addEventListener(ECG_CASES_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(ECG_CASES_UPDATED_EVENT, refresh);
  }, []);

  useEffect(() => {
    if (studioTab !== 'drill' || !question.timeLimitSec || selectedOptionId !== null) {
      return;
    }
    setTimeLeftSec(question.timeLimitSec);
    const timer = window.setInterval(() => {
      setTimeLeftSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          window.clearInterval(timer);
          setSelectedOptionId('__timeout__');
          setStats((s) => ({ answered: s.answered + 1, correct: s.correct, streak: 0 }));
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [question.id, question.timeLimitSec, studioTab, selectedOptionId]);

  const explorerStrip = useMemo(
    () =>
      generateEcgStrip(explorerCondId, {
        layout: explorerLayout,
        seed: explorerSeed
      }),
    [explorerCondId, explorerLayout, explorerSeed]
  );

  const digitizedStrip = useMemo(() => {
    if (!analysis || !analysis.ok) return null;
    return buildInteractiveStripFromAnalysis(analysis);
  }, [analysis]);

  const activeBankStrip = useMemo(
    () => (activeBankCase ? buildStripForSavedCase(activeBankCase) : null),
    [activeBankCase]
  );

  const currentBankQuizCase = bankQuizQueue ? bankQuizQueue[bankQuizIdx] || null : null;

  useEffect(() => {
    let cancelled = false;
    if (!activeBankCase) {
      setResolvedActiveBankImg(undefined);
      return;
    }
    void resolveEcgCaseImageDataUrlAsync(activeBankCase).then((url) => {
      if (!cancelled) setResolvedActiveBankImg(url);
    });
    return () => {
      cancelled = true;
    };
  }, [activeBankCase]);

  useEffect(() => {
    let cancelled = false;
    if (!currentBankQuizCase) {
      setResolvedQuizBankImg(undefined);
      return;
    }
    void resolveEcgCaseImageDataUrlAsync(currentBankQuizCase).then((url) => {
      if (!cancelled) setResolvedQuizBankImg(url);
    });
    return () => {
      cancelled = true;
    };
  }, [currentBankQuizCase]);
  const currentBankQuizStrip = useMemo(
    () => (currentBankQuizCase ? buildStripForSavedCase(currentBankQuizCase) : null),
    [currentBankQuizCase]
  );
  const currentBankQuizOptions = useMemo(
    () => (currentBankQuizCase ? buildBankQuizOptions(currentBankQuizCase, savedCases) : []),
    [currentBankQuizCase, savedCases]
  );

  const startBankQuiz = () => {
    if (savedCases.length === 0) {
      showToast('No cases available in Bank to quiz', 'info');
      return;
    }
    const shuffled = [...savedCases];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    setActiveBankCase(null);
    setBankQuizQueue(shuffled);
    setBankQuizIdx(0);
    setBankQuizSelectedId(null);
    setBankQuizScore(0);
  };

  const promotedBankCases = useMemo(
    () => savedCases.filter((c) => Boolean(c.inTrainingBank)),
    [savedCases]
  );
  const quarantinedImportedCases = useMemo(
    () => savedCases.filter((c) => !c.inTrainingBank),
    [savedCases]
  );
  const bankConditionCases = savedCases;

  const startNextCoachSession = (nextSource: 'all_patterns' | 'bank_cases' = coachSource) => {
    setCoachSource(nextSource);
    setCoachCompleted(false);
    setCoachCalipersNeeded(false);
    if (nextSource === 'bank_cases' && bankConditionCases.length > 0) {
      const picked =
        bankConditionCases[Math.floor(Math.random() * bankConditionCases.length)];
      const built = buildEcgGuidedSessionFromBankCase(picked);
      if (built) {
        setCoachSession(built);
        return;
      }
    }
    setCoachSession(buildEcgGuidedSession());
  };

  const startNextQuestion = (nextMode: EcgQuestionMode = drillMode) => {
    setDrillMode(nextMode);
    setSelectedOptionId(null);
    if (nextMode === 'guided_steps') {
      startNextCoachSession(coachSource);
      return;
    }
    const nextQ = generateDynamicEcgQuestion(nextMode);
    setQuestion(nextQ);
    setTimeLeftSec(nextQ.timeLimitSec ?? null);
  };

  const handleSelectOption = (optionId: string, isCorrect: boolean) => {
    if (selectedOptionId) return;
    setSelectedOptionId(optionId);
    setStats((prev) => ({
      answered: prev.answered + 1,
      correct: prev.correct + (isCorrect ? 1 : 0),
      streak: isCorrect ? prev.streak + 1 : 0
    }));
  };

  const runOfflineImageAnalysis = async (
    dataUrl: string,
    speed: number = scanSpeedMmSec,
    duration: number = scanDurationSec,
    band: EcgScanBandMode = scanBandMode,
    customCrop?: { top: number; bottom: number; left: number; right: number } | null,
    rotationDeg: number = scanRotationDeg
  ) => {
    setIsAnalyzing(true);
    try {
      const applyCrop =
        customCrop !== undefined
          ? customCrop
          : useCustomCrop
            ? { top: cropTopPct, bottom: cropBottomPct, left: cropLeftPct, right: cropRightPct }
            : null;
      const res = await analyzeEcgImageOffline(dataUrl, {
        paperSpeedMmPerSec: speed,
        stripDurationSec: duration,
        bandMode: band,
        cropTopRatio: applyCrop ? applyCrop.top / 100 : -1,
        cropBottomRatio: applyCrop ? applyCrop.bottom / 100 : -1,
        cropLeftRatio: applyCrop ? applyCrop.left / 100 : -1,
        cropRightRatio: applyCrop ? applyCrop.right / 100 : -1,
        rotationDeg
      });
      setAnalysis(res);
      if (res.ok) {
        if (!applyCrop) {
          setCropTopPct(Math.max(0, Math.min(85, Math.round(res.bandTopRatio * 100))));
          setCropBottomPct(Math.max(15, Math.min(100, Math.round(res.bandBottomRatio * 100))));
          setCropLeftPct(Math.max(0, Math.min(80, Math.round((res.cropLeftRatio ?? 0) * 100))));
          setCropRightPct(Math.max(20, Math.min(100, Math.round((res.cropRightRatio ?? 1) * 100))));
        }
        const primaryCond = ECG_CONDITIONS.find((c) => c.id === res.suspectedPatterns?.[0]);
        setSaveTitle(primaryCond ? `${primaryCond.nameEn} (Scanned)` : 'Scanned ECG Strip');
        setScannerDisplayMode('digitized');
        showToast(
          res.engine === 'kotlin_native'
            ? 'Analyzed offline via Native Kotlin Engine'
            : 'Analyzed locally offline',
          'success'
        );
      } else {
        showToast(res.error || 'Could not detect ECG waveform in image', 'info');
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  const run12LeadGridAnalysis = async (
    dataUrl: string,
    mode: 'grid_4x3' | 'grid_4x3_rhythm' | 'grid_4x3_3rhythm' | 'grid_6x2' | 'grid_6x2_rhythm' | 'stacked_4_rows',
    box: { top: number; bottom: number; left: number; right: number },
    rotDeg: number,
    speedOverride?: number
  ) => {
    setIsAnalyzing(true);
    try {
      const res = await analyzeEcg12LeadGridOffline(dataUrl, {
        layoutMode: mode,
        paperSpeedMmPerSec: speedOverride ?? scanSpeedMmSec,
        cropTopRatio: box.top / 100,
        cropBottomRatio: box.bottom / 100,
        cropLeftRatio: box.left / 100,
        cropRightRatio: box.right / 100,
        rotationDeg: rotDeg
      });
      setGrid12Result(res);
      if (res.ok && res.primaryAnalysis) {
        setAnalysis(res.primaryAnalysis);
        // Always match highlighted chip to the exact displayed primaryAnalysis lead!
        const syncedLead = res.primaryLeadName
          || res.leads.find((l) => l.leadName === 'Rhythm II' && l.analysis.ok)?.leadName
          || res.leads.find((l) => l.leadName === 'II' && l.analysis.ok)?.leadName
          || res.leads.find((l) => l.analysis.ok)?.leadName
          || 'II';
        setSelectedGridLeadName(syncedLead);
        const synCond = res.synthesis?.primaryConditionId
          ? ECG_CONDITIONS.find((c) => c.id === res.synthesis?.primaryConditionId)
          : undefined;
        const primaryLabel =
          res.synthesis?.primaryConclusion?.trim() ||
          (synCond ? `${synCond.nameEn} (12-Lead Scan)` : 'Scanned 12-Lead ECG');
        setSaveTitle(primaryLabel);
        setScannerDisplayMode('overlay');
        const okCount = res.leads.filter((l) => l.analysis.ok).length;
        showToast(
          `Digitized ${okCount}/${res.leads.length} leads${res.openCvUsed ? ' (OpenCV)' : ' (offline)'}`,
          'success'
        );
      } else {
        showToast('Could not detect leads inside selected grid box. Adjust crop borders.', 'info');
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleRotateUploadedImage90 = (direction: 'left' | 'right') => {
    if (!uploadedDataUrl || isRotatingImage) return;
    setIsRotatingImage(true);
    const img = new Image();
    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        const canvas = document.createElement('canvas');
        canvas.width = srcH;
        canvas.height = srcW;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setIsRotatingImage(false);
          return;
        }
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(direction === 'right' ? Math.PI / 2 : -Math.PI / 2);
        ctx.drawImage(img, -srcW / 2, -srcH / 2);
        const rotatedDataUrl = canvas.toDataURL('image/jpeg', 0.94);
        setUploadedDataUrl(rotatedDataUrl);
        setUploadedImgDims({ width: canvas.width, height: canvas.height });
        setAnalysis(null);
        setGrid12Result(null);
        setScanRotationDeg(0);
        if (scanLayoutMode === 'single') {
          setCropTopPct(34);
          setCropBottomPct(62);
          setCropLeftPct(2);
          setCropRightPct(98);
        } else {
          setCropTopPct(4);
          setCropBottomPct(96);
          setCropLeftPct(2);
          setCropRightPct(98);
        }
        showToast(direction === 'right' ? 'Rotated 90° clockwise' : 'Rotated 90° counter-clockwise', 'info');
      } finally {
        setIsRotatingImage(false);
      }
    };
    img.onerror = () => {
      setIsRotatingImage(false);
      showToast('Could not rotate image', 'info');
    };
    img.src = uploadedDataUrl;
  };

  const handleStartConfiguredScan = () => {
    if (!uploadedDataUrl) return;
    setIsCropStudioOpen(false);
    const top = Math.min(cropTopPct, cropBottomPct - 10);
    const bot = Math.max(cropBottomPct, top + 10);
    const left = Math.min(cropLeftPct, cropRightPct - 12);
    const right = Math.max(cropRightPct, left + 12);
    setUseCustomCrop(true);
    setCropTopPct(top);
    setCropBottomPct(bot);
    setCropLeftPct(left);
    setCropRightPct(right);

    if (scanLayoutMode === 'single') {
      setGrid12Result(null);
      void runOfflineImageAnalysis(
        uploadedDataUrl,
        scanSpeedMmSec,
        scanDurationSec,
        scanBandMode,
        { top, bottom: bot, left, right },
        scanRotationDeg
      );
    } else {
      void run12LeadGridAnalysis(
        uploadedDataUrl,
        scanLayoutMode,
        { top, bottom: bot, left, right },
        scanRotationDeg
      );
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : null;
      if (dataUrl) {
        setUploadedDataUrl(dataUrl);
        setUploadedImgDims(null);
        setAnalysis(null);
        setGrid12Result(null);
        setUseCustomCrop(true);
        setCropTopPct(4);
        setCropBottomPct(92);
        setCropLeftPct(2);
        setCropRightPct(98);
        setScanRotationDeg(0);
        setScannedLeads([]);
        setScannerDisplayMode('crop');
        setIsCropStudioOpen(true);
        // Auto-detect 4-row 12-Lead + Rhythm II vs 3-row vs Stacked 4-Row vs Single Strip + ML Kit OCR speed
        void detectImageLayoutPreset(dataUrl).then((det) => {
          if (!det) return;
          setScanLayoutMode(det.suggestedLayout);
          if (det.suggestedLayout !== 'single') {
            setCropTopPct(Math.max(0, Math.min(20, Math.round(det.cropTopRatio * 100))));
            setCropBottomPct(Math.max(70, Math.min(98, Math.round(det.cropBottomRatio * 100))));
          }
          if (
            typeof det.detectedPaperSpeedMmPerSec === 'number' &&
            (det.detectedPaperSpeedMmPerSec === 50 || det.detectedPaperSpeedMmPerSec === 25 || det.detectedPaperSpeedMmPerSec === 12.5)
          ) {
            setScanSpeedMmSec(det.detectedPaperSpeedMmPerSec);
            showToast(
              `Auto-detected ${det.detectedPaperSpeedMmPerSec} mm/s${det.suggestedLayout === 'stacked_4_rows' ? ' • Stacked 4-Row' : ''}`,
              'info'
            );
          }
        });
        showToast('Adjust the crop box then tap Scan', 'info');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveAnalyzedCase = () => {
    if (!analysis || !analysis.ok) return;
    const syn = grid12Result?.ok ? grid12Result.synthesis : null;
    const primaryCondId = syn?.primaryConditionId || analysis.suspectedPatterns?.[0];
    const primaryCond = ECG_CONDITIONS.find((c) => c.id === primaryCondId);

    // Populate unified 0.1 mm canonical per-lead map from scanned cells when available
    const perLeadOverrides: SavedEcgCase['perLeadOverrides'] = grid12Result?.ok
      ? buildCanonicalPerLeadFromDspCells(grid12Result.leads)
      : undefined;

    const qtcFVal = syn ? (syn.consensusQtcF || undefined) : (analysis.qtcFMs || undefined);
    const prVal = syn ? (syn.consensusPr || undefined) : (analysis.prMs || undefined);
    const hrVal = syn ? syn.consensusHr : analysis.heartRateBpm;
    const qrsVal = syn ? syn.consensusQrs : analysis.qrsMs;
    const stVal = syn ? syn.consensusStMm : analysis.stDeviationMm;
    const regVal = syn ? syn.consensusRegular : analysis.isRegular;
    const cvVal = syn ? syn.consensusRrCvPercent : analysis.rrCvPercent;
    const diffs = syn?.differentials?.length
      ? syn.differentials
      : (analysis.suspectedPatterns || [])
          .map((id) => ECG_CONDITIONS.find((c) => c.id === id)?.nameEn)
          .filter((x): x is string => Boolean(x));

    const strip12 = grid12Result?.ok ? grid12Result.strip12Lead : null;
    const digitizedLeads = strip12?.leads?.length
      ? strip12.leads.map((l) => ({
          leadName: l.leadName,
          gridCol: l.gridCol,
          gridRow: l.gridRow,
          pathD: l.pathD
        }))
      : undefined;

    const item: SavedEcgCase = {
      id: `ecg-photo-${Date.now()}`,
      titleEn: saveTitle.trim() || syn?.primaryConclusion || (primaryCond ? `${primaryCond.nameEn} (Scanned)` : 'Scanned ECG Strip'),
      titleAr: saveTitle.trim() || syn?.primaryConclusion || 'Scanned ECG Strip',
      source: 'digitized_photo',
      imageDataUrl: uploadedDataUrl || undefined,
      digitizedSamplesMmY: analysis.samplesMmY,
      digitizedWidthMm: strip12 ? strip12.widthMm : analysis.widthMm,
      digitizedHeightMm: strip12 ? strip12.heightMm : undefined,
      digitizedLayout: digitizedLeads ? '12lead' : 'rhythm_ii',
      digitizedLeads,
      rPeaksMm: analysis.rPeaksMm,
      heartRateBpm: hrVal,
      prMs: prVal,
      qrsMs: qrsVal,
      qtcMs: analysis.qtcMs || undefined,
      qtcFMs: qtcFVal,
      paperSpeedMmPerSec: analysis.paperSpeedMmPerSec || scanSpeedMmSec,
      isRegular: regVal,
      rrCvPercent: cvVal,
      axisLabel: syn?.axisLabel && !syn.axisLabel.includes('pending') ? syn.axisLabel : undefined,
      stDeviationMm: stVal,
      perLeadOverrides,
      differentialsEn: diffs.length > 0 ? diffs : undefined,
      explanationEn: `Description: Offline digitized analysis — HR ~${hrVal || '--'} bpm (${regVal ? 'Regular' : 'Irregular'}), QRS ~${qrsVal || '--'} ms${prVal ? `, PR ~${prVal} ms` : ''}${qtcFVal ? `, QTcF ~${qtcFVal} ms` : ''}, ST (J+20ms) ${stVal >= 0 ? '+' : ''}${Number(stVal).toFixed(1)} mm. ${syn ? syn.bullets.join(' ') : analysis.findingsEn.join(' ')}`,
      explanationAr: '',
      highYieldEn:
        primaryCond?.highYieldEn ||
        'Offline educational signal analysis — always confirm clinically on the original 12-Lead ECG.',
      highYieldAr:
        primaryCond?.highYieldEn ||
        'Offline educational signal analysis — always confirm clinically on the original 12-Lead ECG.',
      createdAt: new Date().toISOString()
    };
    void saveEcgCaseWithMediaAsync(item).then((updated) => {
      setSavedCases(updated);
    });
    showToast('Saved interactive ECG case to local Bank', 'success');
  };

  const handleExportBankJson = async () => {
    const payload = JSON.stringify(
      { version: 1, exportedAt: new Date().toISOString(), cases: savedCases },
      null,
      2
    );
    const res = await prepareAndDownloadFile({
      filename: `UMEDT-ECG-Bank-${new Date().toISOString().slice(0, 10)}.json`,
      content: payload,
      mime: 'application/json'
    });
    showToast(res.verified ? 'Exported ECG Bank JSON' : res.messageAr || 'Exported ECG JSON', 'success');
  };

  const handleExportStandaloneHtml = async () => {
    if (savedCases.length === 0) {
      showToast('No saved ECG cases to export', 'info');
      return;
    }
    const html = await buildStandaloneEcgHtmlAsync(
      savedCases,
      `UMEDT ECG Bank (${savedCases.length} Cases)`
    );
    const res = await prepareAndDownloadFile({
      filename: `UMEDT-ECG-Full-Bank-${savedCases.length}-Cases-${new Date().toISOString().slice(0, 10)}.html`,
      content: html,
      mime: 'text/html;charset=utf-8'
    });
    showToast(
      res.verified
        ? `Exported Full Bank HTML (${savedCases.length} cases)`
        : `Exported ${savedCases.length} cases HTML`,
      'success'
    );
  };

  const handleExportFolderHtml = async (folderName: string, folderCases: SavedEcgCase[]) => {
    if (!folderCases.length) return;
    try {
      const html = await buildStandaloneEcgHtmlAsync(
        folderCases,
        `${folderName} (${folderCases.length} Cases)`
      );
      const slug =
        folderName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 42) || 'ecg-folder';
      const res = await prepareAndDownloadFile({
        filename: `UMEDT-ECG-Folder-${slug}-${folderCases.length}-Cases.html`,
        content: html,
        mime: 'text/html;charset=utf-8'
      });
      showToast(
        res.verified
          ? `Exported folder "${folderName}" (${folderCases.length} cases)`
          : `Exported folder HTML (${folderCases.length} cases)`,
        'success'
      );
    } catch {
      showToast('Failed to export folder HTML', 'info');
    }
  };

  const handleDeleteFolder = async (folderId: string, folderName: string, folderCases: SavedEcgCase[]) => {
    if (!folderCases.length) return;
    const confirmed = window.confirm(
      `Delete folder "${folderName}" and all ${folderCases.length} cases inside it?`
    );
    if (!confirmed) return;
    let latest = savedCases;
    for (const c of folderCases) {
      latest = await deleteEcgCaseWithMediaAsync(c.id);
    }
    setSavedCases(latest);
    if (openImportedFolderId === folderId) setOpenImportedFolderId(null);
    showToast(`Deleted folder "${folderName}" (${folderCases.length} cases)`, 'info');
  };

  const handleExportActiveScreenCaseHtml = async () => {
    if (studioTab !== 'drill' && activeBankCase) {
      await handleExportCaseHtml(activeBankCase);
      return;
    }
    if (coachSession?.strip) {
      const cond = coachSession.strip.condition;
      const syntheticCase: SavedEcgCase = {
        id: `drill-${cond.id}-${Date.now()}`,
        titleEn: coachSession.atlasTitleEn || cond.nameEn,
        titleAr: coachSession.atlasTitleEn || cond.nameEn,
        source: 'physiology_lab',
        conditionId: cond.id,
        overrideHr: coachSession.strip.heartRateBpm,
        heartRateBpm: coachSession.strip.heartRateBpm,
        paperSpeedMmPerSec: coachSession.strip.paperSpeedMmPerSec || 25,
        patientInfo: coachSession.patientInfo || '',
        explanationEn: cond.subtitleEn || coachSession.highYieldPearlEn || '',
        explanationAr: coachSession.highYieldPearlAr || cond.subtitleEn || '',
        highYieldEn: coachSession.highYieldPearlEn || cond.highYieldEn || '',
        highYieldAr: coachSession.highYieldPearlAr || cond.highYieldEn || '',
        createdAt: new Date().toISOString()
      };
      await handleExportCaseHtml(syntheticCase);
      return;
    }
    if (activeBankCase) {
      await handleExportCaseHtml(activeBankCase);
      return;
    }
    showToast('Open a single ECG case first to export it', 'info');
  };

  const handleExportCaseHtml = async (targetCase: SavedEcgCase) => {
    try {
      const html = await buildSingleEcgCaseHtmlAsync(targetCase);
      const slug = (targetCase.titleEn || targetCase.id || 'ecg-case')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'ecg-case';
      const res = await prepareAndDownloadFile({
        filename: `UMEDT-ECG-${slug}-1-Case.ecg.html`,
        mime: 'text/html;charset=utf-8',
        content: html
      });
      showToast(
        res.verified
          ? `Exported 1 Case HTML: ${targetCase.titleEn}`
          : 'Exported ECG HTML file',
        'success'
      );
    } catch {
      showToast('Failed to export ECG HTML file', 'info');
    }
  };

  const handleExportCaseXml = async (targetCase: SavedEcgCase) => {
    try {
      const resolvedImg = await resolveEcgCaseImageDataUrlAsync(targetCase);
      const xml = buildEcgCaseXml(targetCase, resolvedImg);
      const slug = (targetCase.titleEn || targetCase.id || 'ecg-case')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'ecg-case';
      const res = await prepareAndDownloadFile({
        filename: `${slug}.ecg.xml`,
        mime: 'application/xml;charset=utf-8',
        content: xml
      });
      showToast(
        res.verified
          ? 'Exported complete ECG XML package (Image + 7-Step Guide)'
          : 'Exported ECG XML file',
        'success'
      );
    } catch {
      showToast('Failed to export ECG XML package', 'info');
    }
  };

  const handleImportXmlFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const baseFolderName = file.name.replace(/\.(json|xml)$/i, '').replace(/[_-]+/g, ' ').trim();
      const trimmed = text.trim();
      const isXml = trimmed.startsWith('<');
      const { cases, errors } = isXml
        ? parseEcgCaseXml(trimmed)
        : parseImportedEcgJson(trimmed, importFolderName.trim() || baseFolderName);
      if (cases.length === 0) {
        showToast(errors[0] || 'No valid ECG cases found', 'info');
        return;
      }
      const groupName = importFolderName.trim() || cases[0]?.importGroupName || (cases.length >= 2 ? baseFolderName : undefined);
      const groupId = groupName ? `pack-${Date.now()}` : undefined;
      let next = loadSavedEcgCases();
      for (const c of cases) {
        const withFolder = groupName
          ? { ...c, importGroupId: c.importGroupId || groupId, importGroupName: c.importGroupName || groupName }
          : c;
        next = await saveEcgCaseWithMediaAsync(withFolder);
      }
      setSavedCases(next);
      setImportText('');
      setImportFolderName('');
      setShowImportModal(false);
      setStudioTab('bank');
      setBankSubTab('saved');
      showToast(`Imported ${cases.length}`, 'success');
    } catch {
      showToast('Unable to read file', 'info');
    }
  };

  const handleExportCaseJson = async (targetCase: SavedEcgCase) => {
    try {
      const jsonStr = buildEcgCaseJsonExport([targetCase], targetCase.titleEn);
      const safeName = (targetCase.titleEn || targetCase.id)
        .replace(/[^a-z0-9_-]+/gi, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48) || 'ecg_case';
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeName}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast('Exported JSON', 'success');
    } catch {
      showToast('Export failed', 'info');
    }
  };

  const handleImportJsonSubmit = async () => {
    const trimmed = importText.trim();
    const isXml = trimmed.startsWith('<');
    const folderOverride = importFolderName.trim() || undefined;
    const { cases, errors } = isXml
      ? parseEcgCaseXml(trimmed)
      : parseImportedEcgJson(trimmed, folderOverride);
    if (cases.length === 0) {
      showToast(errors[0] || 'No valid ECG cases found', 'info');
      return;
    }
    let next = loadSavedEcgCases();
    const sharedGroupId = folderOverride ? `pack-${Date.now()}` : undefined;
    for (const c of cases) {
      const withFolder = folderOverride
        ? { ...c, importGroupId: c.importGroupId || sharedGroupId, importGroupName: folderOverride }
        : c;
      next = await saveEcgCaseWithMediaAsync(withFolder);
    }
    setSavedCases(next);
    setImportText('');
    setImportFolderName('');
    setShowImportModal(false);
    setStudioTab('bank');
    setBankSubTab('saved');
    showToast(`Imported ${cases.length}`, 'success');
  };

  const isAnswered = selectedOptionId !== null;
  const accuracy = stats.answered > 0 ? Math.round((stats.correct / stats.answered) * 100) : 0;

  const osceTimerBadge =
    timeLeftSec !== null && !isAnswered ? (
      <span
        className={`h-7 px-2 rounded-lg font-mono text-[11px] font-black flex items-center gap-1 border whitespace-nowrap ${
          timeLeftSec <= 7
            ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
            : 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-400/60'
        }`}
      >
        <Clock className="w-3 h-3" />
        {timeLeftSec}s
      </span>
    ) : null;

  return (
    <div dir="ltr" className="min-h-[calc(100dvh-2rem)] pb-10 space-y-3">
      {/* Compact Icon-First Header — Zero Truncation & Single-Line Tabs */}
      <header className="sticky top-0 z-20 -mx-3 sm:-mx-4 px-3 sm:px-4 py-2 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 shrink-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Practical Lab"
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          {studioTab === 'drill' && stats.answered > 0 && (
            <span
              title={`Accuracy ${accuracy}% • Streak ${stats.streak}`}
              className="px-2 py-1 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono font-extrabold whitespace-nowrap"
            >
              {stats.correct}/{stats.answered}
            </span>
          )}
        </div>

        {/* Icon-First 4-Tab Switcher (Single-line Active Label) + Popup Menu */}
        <div className="flex items-center gap-1 relative shrink-0">
          <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70">
            {(
              [
                { id: 'drill', label: 'Drill', icon: Sparkles },
                { id: 'scanner', label: 'Scan', icon: Camera },
                { id: 'explorer', label: '12-Lead', icon: FlaskConical },
                { id: 'bank', label: 'Bank', icon: FolderHeart }
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = studioTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setStudioTab(t.id)}
                  title={t.label}
                  aria-label={t.label}
                  className={`h-8 px-2.5 rounded-lg flex items-center gap-1 text-[11px] font-extrabold whitespace-nowrap transition-all ${
                    active
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  {active && <span>{t.label}</span>}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="ECG Studio options"
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors shrink-0"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {menuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 top-11 z-40 w-56 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-1.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    const next = !practicalArabic;
                    setPracticalArabic(next);
                    setMenuOpen(false);
                    showToast(next ? 'Practical Lab: English + Arabic hints enabled' : 'Practical Lab: English Only mode', 'info');
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between gap-2"
                >
                  <span>Lab Language</span>
                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${practicalArabic ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'}`}>
                    {practicalArabic ? 'EN + AR' : 'EN Only'}
                  </span>
                </button>
                <div className="my-1 border-t border-slate-200/70 dark:border-slate-800" />
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setImportModalTab('prompt');
                    setShowImportModal(true);
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <Upload className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>Import</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void handleExportBankJson();
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <Download className="w-4 h-4 text-sky-500 shrink-0" />
                  <span>Export Bank (JSON)</span>
                </button>
                {(studioTab === 'drill' || Boolean(activeBankCase)) ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void handleExportActiveScreenCaseHtml();
                    }}
                    className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                  >
                    <FileCode2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>Export This Case HTML (1)</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void handleExportStandaloneHtml();
                    }}
                    className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                  >
                    <FileCode2 className="w-4 h-4 text-teal-500 shrink-0" />
                    <span>Export Full Bank HTML ({savedCases.length})</span>
                  </button>
                )}
                <div className="my-1 border-t border-slate-200/70 dark:border-slate-800" />
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setStats({ answered: 0, correct: 0, streak: 0 });
                    showToast('Session stats reset', 'info');
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <RotateCcw className="w-4 h-4 text-amber-500 shrink-0" />
                  <span>Reset Session Stats</span>
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      {/* =================================================================== */}
      {/* TAB 1: DYNAMIC 5-MODE 12-LEAD DRILL                                 */}
      {/* =================================================================== */}
      {studioTab === 'drill' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            {/* Compact Mode Picker Popover */}
            <div className="relative min-w-0">
              {(() => {
                const activeMode = DRILL_MODES.find((m) => m.id === drillMode) || DRILL_MODES[0];
                const ActiveIcon = activeMode.icon;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      setDrillModeMenuOpen((v) => !v);
                      setCoachSettingsOpen(false);
                    }}
                    className="h-9 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs transition-colors"
                  >
                    <ActiveIcon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{activeMode.label}</span>
                    <ChevronDown className="w-3.5 h-3.5 opacity-85 shrink-0" />
                  </button>
                );
              })()}

              {drillModeMenuOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setDrillModeMenuOpen(false)} />
                  <div className="absolute left-0 top-11 z-40 w-52 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-1.5 space-y-0.5">
                    {DRILL_MODES.map((m) => {
                      const Icon = m.icon;
                      const active = drillMode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setDrillModeMenuOpen(false);
                            startNextQuestion(m.id);
                          }}
                          className={`w-full px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between gap-2 transition-colors ${
                            active
                              ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                              : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <Icon className="w-4 h-4 shrink-0" />
                            <span>{m.label}</span>
                          </span>
                          {active && <Check className="w-3.5 h-3.5 text-rose-600 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {drillMode === 'guided_steps' && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setCoachSettingsOpen((v) => !v);
                      setDrillModeMenuOpen(false);
                    }}
                    title="Coach settings"
                    aria-label="Coach settings"
                    className="h-9 px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold flex items-center gap-1.5 hover:border-rose-400/60 transition-colors"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                    <span>{coachMode === 'learn' ? 'Learn' : coachMode === 'guided' ? 'Train' : 'Exam'}</span>
                  </button>

                  {coachSettingsOpen && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setCoachSettingsOpen(false)} />
                      <div className="absolute right-0 top-11 z-40 w-60 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-3 space-y-3">
                        <div className="space-y-1.5">
                          <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                            Mode
                          </div>
                          <div className="grid grid-cols-3 gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setCoachMode('learn');
                                setCoachCompleted(true);
                                setCoachSettingsOpen(false);
                              }}
                              className={`px-2 py-2 rounded-xl text-[11px] font-extrabold border transition-colors ${
                                coachMode === 'learn'
                                  ? 'bg-sky-600 text-white border-sky-600'
                                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              Learn
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCoachMode('guided');
                                setCoachCompleted(false);
                                setCoachSettingsOpen(false);
                              }}
                              className={`px-2 py-2 rounded-xl text-[11px] font-extrabold border transition-colors ${
                                coachMode === 'guided'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              Train
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCoachMode('exam');
                                setCoachCompleted(false);
                                setCoachSettingsOpen(false);
                              }}
                              className={`px-2 py-2 rounded-xl text-[11px] font-extrabold border transition-colors ${
                                coachMode === 'exam'
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              Exam
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                            Case Source
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                startNextCoachSession('all_patterns');
                                setCoachSettingsOpen(false);
                              }}
                              className={`px-2.5 py-2 rounded-xl text-[11px] font-extrabold border transition-colors ${
                                coachSource === 'all_patterns'
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              24 Patterns
                            </button>
                            <button
                              type="button"
                              disabled={bankConditionCases.length === 0}
                              onClick={() => {
                                startNextCoachSession('bank_cases');
                                setCoachSettingsOpen(false);
                              }}
                              className={`px-2.5 py-2 rounded-xl text-[11px] font-extrabold border transition-colors disabled:opacity-40 ${
                                coachSource === 'bank_cases'
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              Bank ({bankConditionCases.length})
                            </button>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => startNextQuestion(drillMode)}
                title="Generate new ECG"
                aria-label="New ECG question"
                className="w-9 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-xs transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {drillMode === 'guided_steps' ? (
            <>
              <EcgInteractiveViewer
                key={coachSession.id}
                strip={coachSession.strip}
                showCalipersDefault={coachMode === 'guided' && coachCalipersNeeded}
                hideAutoCalcInExam={!coachCompleted}
                showVisualClue={coachCompleted}
                patientHeader={coachSession.patientInfo}
              />
              <EcgGuidedCoachPanel
                hideModeSourceHeader={true}
                session={coachSession}
                coachMode={coachMode}
                onCoachModeChange={(nextMode) => {
                  setCoachMode(nextMode);
                  setCoachCompleted(false);
                }}
                sourceFilter={coachSource}
                bankCasesCount={bankConditionCases.length}
                onSourceFilterChange={(nextSrc) => startNextCoachSession(nextSrc)}
                onActiveStepChange={(_stepIdx, needsCalipers, isCompleted) => {
                  setCoachCalipersNeeded(needsCalipers);
                  setCoachCompleted(isCompleted);
                }}
                onCompleteSession={(score, total, atlasCaseId) => {
                  setCoachCompleted(true);
                  const passed = score >= Math.ceil(total * 0.7);
                  if (atlasCaseId) {
                    setTop100Progress(recordTop100Outcome(atlasCaseId, passed));
                  }
                  setStats((prev) => ({
                    answered: prev.answered + 1,
                    correct: prev.correct + (passed ? 1 : 0),
                    streak: passed ? prev.streak + 1 : 0
                  }));
                }}
                onNextCase={() => {
                  if (atlasExamQueue && atlasExamIdx + 1 < atlasExamQueue.length) {
                    const nextIdx = atlasExamIdx + 1;
                    setAtlasExamIdx(nextIdx);
                    setCoachSession(buildEcgGuidedSessionFromAtlasCase(atlasExamQueue[nextIdx]));
                    setCoachCompleted(false);
                    return;
                  }
                  setAtlasExamQueue(null);
                  startNextCoachSession(coachSource);
                }}
                onCopyReport={async (txt) => {
                  const ok = await writeClipboardTextSafe(txt);
                  showToast(ok ? '12-Point CVS ECG report copied' : 'Unable to copy report', ok ? 'success' : 'info');
                }}
              />
            </>
          ) : (
            <>
          <EcgInteractiveViewer
            key={question.id}
            strip={question.strip}
            showCalipersDefault={drillMode === 'rate_calc'}
            hideAutoCalcInExam={!isAnswered}
            showVisualClue={isAnswered}
            timerBadge={osceTimerBadge}
          />

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5">
            <p className="text-sm font-extrabold text-slate-900 dark:text-white leading-relaxed whitespace-pre-line">
              {question.promptEn}
            </p>

            <div className="grid grid-cols-1 gap-2">
              {question.options.map((opt) => {
                const picked = selectedOptionId === opt.id;
                let styleClass =
                  'bg-slate-50 dark:bg-slate-800/70 border-slate-200/90 dark:border-slate-700/80 text-slate-900 dark:text-slate-100 hover:border-rose-400';
                if (isAnswered) {
                  if (opt.isCorrect) {
                    styleClass =
                      'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-900 dark:text-emerald-200';
                  } else if (picked) {
                    styleClass =
                      'bg-rose-50 dark:bg-rose-950/50 border-rose-500 text-rose-900 dark:text-rose-200';
                  } else {
                    styleClass =
                      'bg-slate-50/60 dark:bg-slate-900/50 border-slate-200/50 dark:border-slate-800 text-slate-400 dark:text-slate-500';
                  }
                }

                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isAnswered}
                    onClick={() => handleSelectOption(opt.id, opt.isCorrect)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-2 ${styleClass}`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold truncate">{opt.labelEn}</div>
                      {/* Reveal differential criteria ONLY after answering (zero exam spoilers!) */}
                      {isAnswered && opt.sublabelEn && (
                        <div className="text-[11px] opacity-80 truncate mt-0.5">{opt.sublabelEn}</div>
                      )}
                    </div>
                    {isAnswered && opt.isCorrect && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    )}
                    {isAnswered && picked && !opt.isCorrect && (
                      <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {isAnswered && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-900/50 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                  {selectedOptionId === '__timeout__'
                    ? `Time Up — Answer: ${question.correctAnswerLabel}`
                    : question.correctAnswerLabel}
                </span>
                <button
                  type="button"
                  onClick={() => startNextQuestion(drillMode)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Next</span>
                </button>
              </div>
              <StructuredExplanationView
                text={`${question.explanationText}\n${question.highYieldNote}`}
                primaryAnswer={question.correctAnswerLabel}
              />
            </div>
          )}
            </>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: 100% OFFLINE IMAGE-TO-INTERACTIVE-ECG DIGITIZER (KOTLIN)     */}
      {/* =================================================================== */}
      {studioTab === 'scanner' && (
        <div className="space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageUpload}
            className="hidden"
          />

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Cpu className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-xs font-extrabold text-slate-900 dark:text-white whitespace-nowrap shrink-0">
                    ECG
                  </h2>
                  <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[9px] font-extrabold whitespace-nowrap">
                    Offline
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setScanSettingsOpen((v) => !v)}
                  title="Scan calibration settings"
                  aria-label="Scan calibration settings"
                  className="h-8 px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-mono font-extrabold flex items-center gap-1.5 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                >
                  <span>{scanDurationSec}s · {scanSpeedMmSec} · {scanBandMode === 'middle' ? 'Mid' : scanBandMode.charAt(0).toUpperCase() + scanBandMode.slice(1)}</span>
                  <SlidersHorizontal className="w-3 h-3 text-slate-500 dark:text-slate-400 shrink-0" />
                </button>

                {scanSettingsOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setScanSettingsOpen(false)} />
                    <div className="absolute right-0 top-10 z-40 w-64 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-3 space-y-3">
                      <div className="space-y-1.5">
                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                          Strip Duration
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {[3, 6, 10].map((sec) => (
                            <button
                              key={sec}
                              type="button"
                              onClick={() => {
                                setScanDurationSec(sec);
                                setScanSettingsOpen(false);
                                if (uploadedDataUrl) {
                                  setGrid12Result(null);
                                  setScanLayoutMode('single');
                                  void runOfflineImageAnalysis(uploadedDataUrl, scanSpeedMmSec, sec, scanBandMode);
                                }
                              }}
                              className={`py-1.5 rounded-xl text-[11px] font-mono font-extrabold border ${
                                scanDurationSec === sec
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              {sec}s
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                          Paper Speed
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {[25, 50].map((sp) => (
                            <button
                              key={sp}
                              type="button"
                              onClick={() => {
                                setScanSpeedMmSec(sp);
                                setScanSettingsOpen(false);
                                if (!uploadedDataUrl) return;
                                if (grid12Result && scanLayoutMode !== 'single') {
                                  void run12LeadGridAnalysis(
                                    uploadedDataUrl,
                                    scanLayoutMode,
                                    { top: cropTopPct, bottom: cropBottomPct, left: cropLeftPct, right: cropRightPct },
                                    scanRotationDeg,
                                    sp
                                  );
                                } else {
                                  setGrid12Result(null);
                                  void runOfflineImageAnalysis(uploadedDataUrl, sp, scanDurationSec, scanBandMode);
                                }
                              }}
                              className={`py-1.5 rounded-xl text-[11px] font-mono font-extrabold border ${
                                scanSpeedMmSec === sp
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              {sp} mm/s
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                          Single-Strip Row Band
                        </div>
                        <div className="grid grid-cols-4 gap-1">
                          {(
                            [
                              { id: 'auto', label: 'Auto' },
                              { id: 'top', label: 'Top' },
                              { id: 'middle', label: 'Mid' },
                              { id: 'bottom', label: 'Bot' }
                            ] as const
                          ).map((b) => (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => {
                                setScanBandMode(b.id);
                                setUseCustomCrop(false);
                                setGrid12Result(null);
                                setScanLayoutMode('single');
                                setScanSettingsOpen(false);
                                if (uploadedDataUrl) {
                                  void runOfflineImageAnalysis(uploadedDataUrl, scanSpeedMmSec, scanDurationSec, b.id, null);
                                }
                              }}
                              className={`py-1.5 rounded-xl text-[10px] font-extrabold border ${
                                scanBandMode === b.id
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              {b.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {uploadedDataUrl && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Upload another photo"
                  aria-label="Upload another ECG photo"
                  className="h-8 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-extrabold flex items-center gap-1 shrink-0 shadow-xs"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>New</span>
                </button>
              )}
            </div>
          </div>

          {isAnalyzing && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 flex flex-col items-center justify-center gap-2">
              <div className="w-7 h-7 rounded-full border-2 border-rose-600 border-t-transparent animate-spin" />
              <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                Suppressing grid & extracting R-peaks offline...
              </p>
            </div>
          )}

          {!uploadedDataUrl && !isAnalyzing && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full rounded-2xl border-2 border-dashed border-rose-300/80 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/15 p-8 flex flex-col items-center justify-center gap-2.5 text-center hover:border-rose-500 transition-colors"
            >
              <div className="w-12 h-12 rounded-2xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                <ImageIcon className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Upload any ECG photo to digitize & analyze
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Native Kotlin Engine • Auto grid suppression, R-peak detection & Digital Calipers
                </p>
              </div>
            </button>
          )}

          {uploadedDataUrl && (!analysis || !analysis.ok) && !isAnalyzing && (
            <div className="space-y-3">
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-emerald-300/70 dark:border-emerald-800/60 p-3 space-y-2.5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Grid3X3 className="w-4 h-4 text-emerald-500 shrink-0" />
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                        Pre-Scan Crop & Layout
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setIsCropStudioOpen(true)}
                        className="h-7 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-extrabold inline-flex items-center gap-1 whitespace-nowrap"
                        title="Full-Screen Precision Crop"
                      >
                        <Maximize2 className="w-3 h-3" />
                        <span>شاشة كاملة</span>
                      </button>
                      <button
                        type="button"
                        disabled={isRotatingImage}
                        onClick={() => handleRotateUploadedImage90('left')}
                        className="h-7 px-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-extrabold whitespace-nowrap disabled:opacity-50"
                        title="Rotate 90° Left"
                      >
                        ↺
                      </button>
                      <button
                        type="button"
                        disabled={isRotatingImage}
                        onClick={() => handleRotateUploadedImage90('right')}
                        className="h-7 px-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-extrabold whitespace-nowrap disabled:opacity-50"
                        title="Rotate 90° Right"
                      >
                        ↻
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowInlineCropSliders((v) => !v)}
                        className={`h-7 w-7 rounded-lg inline-flex items-center justify-center ${
                          showInlineCropSliders
                            ? 'bg-rose-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                        title="Fine-Tune Sliders"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {(
                      [
                        { id: 'grid_4x3', label: '4×3' },
                        { id: 'grid_4x3_rhythm', label: '4×3 + II' },
                        { id: 'grid_6x2', label: '6×2' },
                        { id: 'grid_6x2_rhythm', label: '6×2 + II' },
                        { id: 'grid_4x3_3rhythm', label: '6-Row (3+3)' },
                        { id: 'stacked_4_rows', label: '4-Row Stack' },
                        { id: 'single', label: 'Single / Custom' }
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setScanLayoutMode(m.id);
                          if (m.id === 'single') {
                            setCropTopPct(34);
                            setCropBottomPct(62);
                          } else {
                            setCropTopPct(4);
                            setCropBottomPct(96);
                            setCropLeftPct(2);
                            setCropRightPct(98);
                          }
                        }}
                        className={`h-7 px-2.5 rounded-lg text-[10px] font-extrabold whitespace-nowrap shrink-0 transition-colors ${
                          scanLayoutMode === m.id
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  {uploadedImgDims && uploadedImgDims.height > uploadedImgDims.width && scanLayoutMode !== 'single' && (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-amber-500/12 border border-amber-500/35 px-2.5 py-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                      <span>الصورة طولية — دوّرها 90° لتصبح خطوط التخطيط أفقية قبل المسح</span>
                      <button
                        type="button"
                        disabled={isRotatingImage}
                        onClick={() => handleRotateUploadedImage90('left')}
                        className="px-2 py-1 rounded-lg bg-amber-500 text-slate-950 text-[10px] font-extrabold whitespace-nowrap shrink-0"
                      >
                        تدوير 90°
                      </button>
                    </div>
                  )}
                </div>

                <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-black">
                  <div
                    className="relative w-full origin-center"
                    style={
                      Math.abs(scanRotationDeg) > 0.05
                        ? { transform: `rotate(${scanRotationDeg}deg)` }
                        : undefined
                    }
                  >
                    <img
                      src={uploadedDataUrl}
                      alt="Pre-Scan ECG Crop Preview"
                      className="w-full h-auto block"
                      onLoad={(e) => {
                        const el = e.currentTarget;
                        if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                          setUploadedImgDims({ width: el.naturalWidth, height: el.naturalHeight });
                        }
                      }}
                    />
                    <div
                      className="pointer-events-none absolute border-2 border-emerald-400 bg-emerald-400/10"
                      style={{
                        top: `${cropTopPct}%`,
                        height: `${Math.max(8, cropBottomPct - cropTopPct)}%`,
                        left: `${cropLeftPct}%`,
                        width: `${Math.max(12, cropRightPct - cropLeftPct)}%`
                      }}
                    >
                      {scanLayoutMode === 'stacked_4_rows' ? (
                        <div className="w-full h-full grid grid-cols-1 grid-rows-4">
                          {['V1', 'V2', 'V3', 'Rhythm II'].map((ln) => (
                            <div
                              key={ln}
                              className="border border-amber-300/70 flex items-start justify-start p-0.5"
                            >
                              <span className="px-1 rounded bg-slate-950/75 text-[8px] font-mono font-black text-amber-300">
                                {ln}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : scanLayoutMode === 'grid_6x2' || scanLayoutMode === 'grid_6x2_rhythm' ? (
                        <div
                          className={`w-full h-full grid grid-cols-2 ${
                            scanLayoutMode === 'grid_6x2_rhythm' ? 'grid-rows-7' : 'grid-rows-6'
                          }`}
                        >
                          {['I', 'V1', 'II', 'V2', 'III', 'V3', 'aVR', 'V4', 'aVL', 'V5', 'aVF', 'V6'].map(
                            (ln) => (
                              <div
                                key={ln}
                                className="border border-cyan-300/60 flex items-start justify-start p-0.5"
                              >
                                <span className="px-1 rounded bg-slate-950/75 text-[8px] font-mono font-black text-cyan-300">
                                  {ln}
                                </span>
                              </div>
                            )
                          )}
                          {scanLayoutMode === 'grid_6x2_rhythm' && (
                            <div className="col-span-2 border border-amber-300/70 flex items-start justify-start p-0.5">
                              <span className="px-1 rounded bg-slate-950/75 text-[8px] font-mono font-black text-amber-300">
                                Rhythm II
                              </span>
                            </div>
                          )}
                        </div>
                      ) : scanLayoutMode !== 'single' ? (
                        <div
                          className={`w-full h-full grid grid-cols-4 ${
                            scanLayoutMode === 'grid_4x3_3rhythm'
                              ? 'grid-rows-6'
                              : scanLayoutMode === 'grid_4x3_rhythm'
                                ? 'grid-rows-4'
                                : 'grid-rows-3'
                          }`}
                        >
                          {['I', 'aVR', 'V1', 'V4', 'II', 'aVL', 'V2', 'V5', 'III', 'aVF', 'V3', 'V6'].map(
                            (ln) => (
                              <div
                                key={ln}
                                className="border border-cyan-300/60 flex items-start justify-start p-0.5"
                              >
                                <span className="px-1 rounded bg-slate-950/75 text-[8px] font-mono font-black text-cyan-300">
                                  {ln}
                                </span>
                              </div>
                            )
                          )}
                          {scanLayoutMode === 'grid_4x3_rhythm' && (
                            <div className="col-span-4 border border-amber-300/70 flex items-start justify-start p-0.5">
                              <span className="px-1 rounded bg-slate-950/75 text-[8px] font-mono font-black text-amber-300">
                                Rhythm II
                              </span>
                            </div>
                          )}
                          {scanLayoutMode === 'grid_4x3_3rhythm' &&
                            ['Rhythm V1', 'Rhythm II', 'Rhythm V5'].map((rl) => (
                              <div
                                key={rl}
                                className="col-span-4 border border-amber-300/70 flex items-start justify-start p-0.5"
                              >
                                <span className="px-1 rounded bg-slate-950/75 text-[8px] font-mono font-black text-amber-300">
                                  {rl}
                                </span>
                              </div>
                            ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>

                {showInlineCropSliders && (
                  <>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10px] text-slate-500 space-y-0.5">
                    <span>Top ({cropTopPct}%)</span>
                    <input
                      type="range"
                      min={0}
                      max={85}
                      value={cropTopPct}
                      onChange={(e) => setCropTopPct(Math.min(Number(e.target.value), cropBottomPct - 10))}
                      className="w-full accent-emerald-600"
                    />
                  </label>
                  <label className="text-[10px] text-slate-500 space-y-0.5">
                    <span>Bottom ({cropBottomPct}%)</span>
                    <input
                      type="range"
                      min={15}
                      max={100}
                      value={cropBottomPct}
                      onChange={(e) => setCropBottomPct(Math.max(Number(e.target.value), cropTopPct + 10))}
                      className="w-full accent-emerald-600"
                    />
                  </label>
                  <label className="text-[10px] text-slate-500 space-y-0.5">
                    <span>Left ({cropLeftPct}%)</span>
                    <input
                      type="range"
                      min={0}
                      max={80}
                      value={cropLeftPct}
                      onChange={(e) => setCropLeftPct(Math.min(Number(e.target.value), cropRightPct - 12))}
                      className="w-full accent-sky-600"
                    />
                  </label>
                  <label className="text-[10px] text-slate-500 space-y-0.5">
                    <span>Right ({cropRightPct}%)</span>
                    <input
                      type="range"
                      min={20}
                      max={100}
                      value={cropRightPct}
                      onChange={(e) => setCropRightPct(Math.max(Number(e.target.value), cropLeftPct + 12))}
                      className="w-full accent-sky-600"
                    />
                  </label>
                </div>

                <label className="block text-[10px] text-slate-500 space-y-0.5">
                  <span>Tilt ({scanRotationDeg >= 0 ? `+${scanRotationDeg.toFixed(1)}°` : `${scanRotationDeg.toFixed(1)}°`})</span>
                  <input
                    type="range"
                    min={-10}
                    max={10}
                    step={0.5}
                    value={scanRotationDeg}
                    onChange={(e) => setScanRotationDeg(Number(e.target.value))}
                    className="w-full accent-rose-600"
                  />
                </label>
                  </>
                )}

                <button
                  type="button"
                  onClick={handleStartConfiguredScan}
                  className="w-full h-10 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm"
                >
                  <Activity className="w-4 h-4" />
                  <span>
                    {scanLayoutMode === 'single'
                      ? 'Scan Selected Area (Offline)'
                      : 'Scan All 12 Leads (Offline)'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {uploadedDataUrl && analysis && analysis.ok && digitizedStrip && !isAnalyzing && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setScannerDisplayMode('digitized')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold ${
                      scannerDisplayMode === 'digitized'
                        ? 'bg-rose-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Trace
                  </button>
                  <button
                    type="button"
                    onClick={() => setScannerDisplayMode('overlay')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold ${
                      scannerDisplayMode === 'overlay'
                        ? 'bg-rose-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    1:1 Overlay
                  </button>
                  <button
                    type="button"
                    onClick={() => setScannerDisplayMode('crop')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold ${
                      scannerDisplayMode === 'crop'
                        ? 'bg-rose-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Crop & Tilt
                  </button>
                </div>

                <span
                  className={`px-2 py-1 rounded-lg text-[10px] font-extrabold whitespace-nowrap ${
                    analysis.clippedEdge
                      ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {analysis.clippedEdge ? 'Clipped • ' : ''}
                  {analysis.openCvUsed ? 'OpenCV • ' : ''}
                  {analysis.grid2DLocked
                    ? '2D Grid'
                    : analysis.gridCalibrated
                      ? 'Grid'
                      : 'Est.'}{' '}
                  • Q {analysis.signalQualityPercent ?? analysis.confidencePercent}%
                </span>
              </div>

              {scannerDisplayMode === 'digitized' ? (
                <EcgInteractiveViewer
                  strip={grid12Result?.strip12Lead || digitizedStrip}
                  showCalipersDefault={true}
                  showVisualClue={true}
                />
              ) : scannerDisplayMode === 'overlay' ? (
                <div className="space-y-2">
                  <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-black">
                    <img
                      src={uploadedDataUrl}
                      alt="Uploaded ECG 1:1 Overlay"
                      className="w-full h-auto block"
                    />
                    <svg
                      viewBox="0 0 1000 1000"
                      preserveAspectRatio="none"
                      className="pointer-events-none absolute inset-0 w-full h-full"
                    >
                      <rect
                        x={(analysis.cropLeftRatio ?? 0) * 1000}
                        y={analysis.bandTopRatio * 1000}
                        width={Math.max(40, ((analysis.cropRightRatio ?? 1) - (analysis.cropLeftRatio ?? 0)) * 1000)}
                        height={Math.max(40, (analysis.bandBottomRatio - analysis.bandTopRatio) * 1000)}
                        fill="rgba(16, 185, 129, 0.08)"
                        stroke="rgba(52, 211, 153, 0.75)"
                        strokeWidth="2.5"
                        strokeDasharray="8 6"
                      />
                      {grid12Result && grid12Result.ok ? (
                        grid12Result.leads.map((cell) => {
                          const isSel = cell.leadName === selectedGridLeadName;
                          const ox = cell.analysis.overlayNormX;
                          const oy = cell.analysis.overlayNormY;
                          return (
                            <g key={cell.leadName}>
                              <rect
                                x={cell.leftRatio * 1000}
                                y={cell.topRatio * 1000}
                                width={Math.max(20, (cell.rightRatio - cell.leftRatio) * 1000)}
                                height={Math.max(20, (cell.bottomRatio - cell.topRatio) * 1000)}
                                fill={isSel ? 'rgba(34, 211, 238, 0.12)' : 'transparent'}
                                stroke={isSel ? 'rgba(34, 211, 238, 0.95)' : 'rgba(52, 211, 153, 0.45)'}
                                strokeWidth={isSel ? '2.5' : '1.2'}
                              />
                              {ox && oy && ox.length > 2 && (
                                <polyline
                                  fill="none"
                                  stroke={isSel ? '#f43f5e' : '#22d3ee'}
                                  strokeWidth={isSel ? '2.6' : '2.0'}
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  points={ox
                                    .map((nx, idx) => `${(nx * 1000).toFixed(1)},${((oy[idx] ?? 0.5) * 1000).toFixed(1)}`)
                                    .join(' ')}
                                />
                              )}
                            </g>
                          );
                        })
                      ) : (
                        <>
                          {analysis.overlayNormX &&
                            analysis.overlayNormY &&
                            analysis.overlayNormX.length > 2 && (
                              <polyline
                                fill="none"
                                stroke="#22d3ee"
                                strokeWidth="2.4"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                points={analysis.overlayNormX
                                  .map((nx, idx) => `${(nx * 1000).toFixed(1)},${((analysis.overlayNormY?.[idx] ?? 0.5) * 1000).toFixed(1)}`)
                                  .join(' ')}
                              />
                            )}
                          {analysis.rPeakNormX &&
                            analysis.rPeakNormY &&
                            analysis.rPeakNormX.map((rx, idx) => (
                              <circle
                                key={`rpk-${idx}`}
                                cx={rx * 1000}
                                cy={(analysis.rPeakNormY?.[idx] ?? 0.5) * 1000}
                                r="7"
                                fill="#f59e0b"
                                stroke="#020617"
                                strokeWidth="2"
                              />
                            ))}
                        </>
                      )}
                    </svg>
                  </div>
                  <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2.5 h-1 rounded-full bg-cyan-400 inline-block" />
                        Digitized Trace
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
                        R-Peaks ({analysis.rPeaksCount})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setScannerDisplayMode('crop')}
                      className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-extrabold"
                    >
                      Adjust Crop / Tilt
                    </button>
                  </div>
                  {grid12Result && grid12Result.ok && (
                    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2 space-y-1.5">
                      <div className="text-[10px] font-extrabold text-slate-500 dark:text-slate-400">
                        12-Lead Inspector (Tap any lead to view its measurements):
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {grid12Result.leads.map((cell) => {
                          const isSel = cell.leadName === selectedGridLeadName;
                          return (
                            <button
                              key={cell.leadName}
                              type="button"
                              onClick={() => {
                                setSelectedGridLeadName(cell.leadName);
                                if (cell.analysis.ok) setAnalysis(cell.analysis);
                              }}
                              className={`px-2 py-1 rounded-lg text-[10px] font-mono font-extrabold border ${
                                isSel
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : cell.analysis.ok
                                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                                    : 'bg-slate-50 dark:bg-slate-900 text-slate-400 border-slate-200/50 dark:border-slate-800'
                              }`}
                            >
                              {cell.leadName}
                              {cell.analysis.ok ? ` (${cell.analysis.stDeviationMm >= 0 ? '+' : ''}${Number(cell.analysis.stDeviationMm).toFixed(1)})` : ''}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-black">
                    <div
                      className="relative w-full origin-center"
                      style={
                        Math.abs(scanRotationDeg) > 0.05
                          ? { transform: `rotate(${scanRotationDeg}deg)` }
                          : undefined
                      }
                    >
                      <img
                        src={uploadedDataUrl}
                        alt="Uploaded ECG Crop Preview"
                        className="w-full h-auto block"
                      />
                      <div
                        className="pointer-events-none absolute border-2 border-emerald-400 bg-emerald-400/15"
                        style={{
                          top: `${useCustomCrop ? cropTopPct : analysis.bandTopRatio * 100}%`,
                          height: `${
                            useCustomCrop
                              ? Math.max(8, cropBottomPct - cropTopPct)
                              : (analysis.bandBottomRatio - analysis.bandTopRatio) * 100
                          }%`,
                          left: `${useCustomCrop ? cropLeftPct : (analysis.cropLeftRatio ?? 0) * 100}%`,
                          width: `${
                            useCustomCrop
                              ? Math.max(12, cropRightPct - cropLeftPct)
                              : ((analysis.cropRightRatio ?? 1) - (analysis.cropLeftRatio ?? 0)) * 100
                          }%`
                        }}
                      />
                    </div>
                  </div>
                  <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                      <span>
                        4-Edge Crop & Tilt ({scanRotationDeg >= 0 ? `+${scanRotationDeg.toFixed(1)}°` : `${scanRotationDeg.toFixed(1)}°`})
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setUseCustomCrop(false);
                            setCropTopPct(60);
                            setCropBottomPct(88);
                            setCropLeftPct(0);
                            setCropRightPct(100);
                            setScanRotationDeg(0);
                            void runOfflineImageAnalysis(uploadedDataUrl, scanSpeedMmSec, scanDurationSec, scanBandMode, null, 0);
                          }}
                          className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-extrabold"
                        >
                          Reset
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsCropStudioOpen(true)}
                          className="px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-extrabold inline-flex items-center gap-1"
                          title="Full-Screen Precision Crop"
                        >
                          <Maximize2 className="w-3 h-3" />
                          <span>Full</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleStartConfiguredScan}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-extrabold"
                        >
                          {scanLayoutMode === 'single' ? 'Scan Area' : 'Scan 12-Lead'}
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      {(
                        [
                          { id: 'grid_4x3', label: '4×3' },
                          { id: 'grid_4x3_rhythm', label: '4×3 + II' },
                          { id: 'grid_6x2', label: '6×2' },
                          { id: 'grid_6x2_rhythm', label: '6×2 + II' },
                          { id: 'grid_4x3_3rhythm', label: '6-Row (3+3)' },
                          { id: 'stacked_4_rows', label: '4-Row Stack' },
                          { id: 'single', label: 'Single / Custom' }
                        ] as const
                      ).map((m) => (
                        <button
                          key={`post-${m.id}`}
                          type="button"
                          onClick={() => {
                            setScanLayoutMode(m.id);
                            setUseCustomCrop(true);
                            if (m.id !== 'single') {
                              setCropTopPct(4);
                              setCropBottomPct(96);
                              setCropLeftPct(2);
                              setCropRightPct(98);
                            }
                          }}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                            scanLayoutMode === m.id
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                      {(
                        [
                          { label: 'Rhythm II', top: 72, bottom: 98, left: 0, right: 100 },
                          { label: 'Row 1', top: 6, bottom: 32, left: 0, right: 100 },
                          { label: 'Row 2', top: 30, bottom: 56, left: 0, right: 100 },
                          { label: 'Row 3', top: 52, bottom: 76, left: 0, right: 100 },
                          { label: 'V1–V3', top: 10, bottom: 72, left: 48, right: 76 }
                        ] as const
                      ).map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setUseCustomCrop(true);
                            setCropTopPct(preset.top);
                            setCropBottomPct(preset.bottom);
                            setCropLeftPct(preset.left);
                            setCropRightPct(preset.right);
                            void runOfflineImageAnalysis(
                              uploadedDataUrl,
                              scanSpeedMmSec,
                              scanDurationSec,
                              scanBandMode,
                              { top: preset.top, bottom: preset.bottom, left: preset.left, right: preset.right },
                              scanRotationDeg
                            );
                          }}
                          className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 text-[10px] font-bold"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-[10px] text-slate-500 space-y-0.5">
                        <span>Top ({cropTopPct}%)</span>
                        <input
                          type="range"
                          min={0}
                          max={85}
                          value={cropTopPct}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setUseCustomCrop(true);
                            setCropTopPct(Math.min(val, cropBottomPct - 10));
                          }}
                          className="w-full accent-emerald-600"
                        />
                      </label>
                      <label className="text-[10px] text-slate-500 space-y-0.5">
                        <span>Bottom ({cropBottomPct}%)</span>
                        <input
                          type="range"
                          min={15}
                          max={100}
                          value={cropBottomPct}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setUseCustomCrop(true);
                            setCropBottomPct(Math.max(val, cropTopPct + 10));
                          }}
                          className="w-full accent-emerald-600"
                        />
                      </label>
                      <label className="text-[10px] text-slate-500 space-y-0.5">
                        <span>Left ({cropLeftPct}%)</span>
                        <input
                          type="range"
                          min={0}
                          max={80}
                          value={cropLeftPct}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setUseCustomCrop(true);
                            setCropLeftPct(Math.min(val, cropRightPct - 15));
                          }}
                          className="w-full accent-sky-600"
                        />
                      </label>
                      <label className="text-[10px] text-slate-500 space-y-0.5">
                        <span>Right ({cropRightPct}%)</span>
                        <input
                          type="range"
                          min={20}
                          max={100}
                          value={cropRightPct}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setUseCustomCrop(true);
                            setCropRightPct(Math.max(val, cropLeftPct + 15));
                          }}
                          className="w-full accent-sky-600"
                        />
                      </label>
                    </div>
                    <label className="block text-[10px] text-slate-500 space-y-0.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                      <span>Fine Deskew / Tilt ({scanRotationDeg >= 0 ? `+${scanRotationDeg.toFixed(1)}°` : `${scanRotationDeg.toFixed(1)}°`})</span>
                      <input
                        type="range"
                        min={-10}
                        max={10}
                        step={0.5}
                        value={scanRotationDeg}
                        onChange={(e) => setScanRotationDeg(Number(e.target.value))}
                        className="w-full accent-rose-600"
                      />
                    </label>
                  </div>
                </div>
              )}

              {analysis.clippedEdge && (
                <div className="rounded-xl bg-amber-500/15 border border-amber-500/35 px-3 py-2 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                  {practicalArabic ? 'Clipped Lead: المسار ملامس لحافة الصورة المقصوصة — اختر سطراً آخر (Mid / Bottom) أو ارفع صورة غير مقصوصة لدقة PR/QTc كاملة.' : 'Clipped Lead: Trace touches the cropped edge — adjust Crop & Tilt or select another strip for full PR/QTc accuracy.'}
                </div>
              )}

              {grid12Result?.ok && grid12Result.synthesis?.lowResWarning && (
                <div className="rounded-xl bg-amber-500/15 border border-amber-500/35 px-3 py-2 text-[11px] font-bold text-amber-700 dark:text-amber-300 space-y-2">
                  <div>
                    {practicalArabic
                      ? 'Thumbnail / Estimated Scale: دقة الصورة منخفضة أو الشبكة تقديرية — تم كبح قياسات PR و QRS و Wide QRS و BBB الحساسة للزمن؛ ارفع صورة أعلى دقة أو بدّل لوضع الشريط المفرد.'
                      : 'Thumbnail / Estimated Scale: Low image resolution or estimated grid — timing-sensitive PR, QRS, Wide QRS & BBB calls are suppressed; upload a higher-resolution image or crop a single strip.'}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setScanLayoutMode('single');
                      setUseCustomCrop(true);
                      setCropTopPct(20);
                      setCropBottomPct(80);
                      setCropLeftPct(2);
                      setCropRightPct(98);
                      setScannerDisplayMode('crop');
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-extrabold shadow-sm"
                  >
                    Switch to Single Strip &amp; Crop
                  </button>
                </div>
              )}

              {(() => {
                const syn12 = grid12Result?.ok ? grid12Result.synthesis : null;
                const kpiSuppressed = Boolean(syn12 ? syn12.suppressMetrics : analysis.suppressMetrics);
                const timingAbstained = Boolean(syn12?.lowResWarning || syn12?.abstentionRecommended);
                const displayHr = kpiSuppressed ? 0 : ((syn12?.consensusHr || 0) || analysis.heartRateBpm || 0);
                const displayPr = kpiSuppressed || timingAbstained ? 0 : (syn12 ? syn12.consensusPr : (analysis.prMs || 0));
                const displayQrs = kpiSuppressed || timingAbstained ? 0 : ((syn12?.consensusQrs || 0) || analysis.qrsMs || 0);
                const displayQtc = kpiSuppressed ? 0 : ((syn12?.consensusQtcF || 0) || analysis.qtcFMs || analysis.qtcMs || 0);
                const displayQtcLabel = syn12 ? 'QTcF' : (analysis.qtcFMs ? 'QTcF' : 'QTc');
                const displaySt = kpiSuppressed ? null : (syn12 ? syn12.consensusStMm : analysis.stDeviationMm);
                return (
                  <div className="grid grid-cols-5 gap-1">
                    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-1 py-2 text-center">
                      <div className="text-[9px] text-slate-400 font-bold">HR</div>
                      <div className="text-[11px] font-mono font-black text-rose-600 dark:text-rose-400">
                        {displayHr || '--'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-1 py-2 text-center">
                      <div className="text-[9px] text-slate-400 font-bold">PR</div>
                      <div className="text-[11px] font-mono font-black text-violet-600 dark:text-violet-400">
                        {displayPr ? `${displayPr}` : '--'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-1 py-2 text-center">
                      <div className="text-[9px] text-slate-400 font-bold">QRS</div>
                      <div className="text-[11px] font-mono font-black text-sky-600 dark:text-sky-400">
                        {displayQrs || '--'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-1 py-2 text-center">
                      <div className="text-[9px] text-slate-400 font-bold">{displayQtcLabel}</div>
                      <div className="text-[11px] font-mono font-black text-emerald-600 dark:text-emerald-400">
                        {displayQtc ? `${displayQtc}` : '--'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-1 py-2 text-center">
                      <div className="text-[9px] text-slate-400 font-bold">ST mm</div>
                      <div className="text-[11px] font-mono font-black text-amber-600 dark:text-amber-400">
                        {displaySt === null || !Number.isFinite(Number(displaySt)) ? '--' : (Number(displaySt) >= 0 ? `+${Number(displaySt).toFixed(1)}` : Number(displaySt).toFixed(1))}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Multi-Lead Synthesis (auto-populated from 12-Lead Grid scan, or manual snapshots) */}
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black text-slate-800 dark:text-slate-100">
                    Multi-Lead Synthesis ({(() => {
                      if (!grid12Result?.ok) return `${scannedLeads.length} captured`;
                      const okLeads = grid12Result.leads.filter((l) => l.analysis.ok);
                      const hasRhythmOk = okLeads.some((l) => l.leadName === 'Rhythm II');
                      const stdCount = okLeads.filter((l) => l.leadName !== 'Rhythm II').length;
                      return hasRhythmOk ? `${stdCount} leads + Rhythm II` : `${stdCount} leads`;
                    })()})
                  </span>
                  {scannedLeads.length > 0 && !grid12Result?.ok && (
                    <button
                      type="button"
                      onClick={() => setScannedLeads([])}
                      className="text-[10px] font-bold text-slate-400 hover:text-rose-500"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {grid12Result?.ok && grid12Result.synthesis ? (
                  <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-500/30 p-2.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[11px] font-black text-emerald-800 dark:text-emerald-300">
                        {grid12Result.synthesis.primaryConclusion}
                      </span>
                      <span className="text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        HR ~{grid12Result.synthesis.consensusHr || '--'} • QRS {grid12Result.synthesis.consensusQrs || '--'}ms
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[9px] font-bold">
                        {grid12Result.synthesis.axisLabel}
                      </span>
                      {grid12Result.synthesis.bundleBranch !== 'none' && (
                        <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-700 dark:text-violet-300 text-[9px] font-bold uppercase">
                          {grid12Result.synthesis.bundleBranch}
                        </span>
                      )}
                      {grid12Result.synthesis.consensusQtcF > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[9px] font-mono font-bold">
                          QTcF {grid12Result.synthesis.consensusQtcF}ms
                        </span>
                      )}
                    </div>
                    {grid12Result.synthesis.bullets.map((b, bi) => (
                      <p key={bi} className="text-[10px] text-slate-700 dark:text-slate-200 leading-relaxed">
                        • {b}
                      </p>
                    ))}
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 mr-0.5">
                        Tag crop:
                      </span>
                      {(
                        [
                          { tag: 'II', label: 'II' },
                          { tag: 'III_aVF', label: 'III/aVF' },
                          { tag: 'V1', label: 'V1' },
                          { tag: 'V2_V4', label: 'V2–V4' },
                          { tag: 'V5_V6', label: 'V5–V6/I' }
                        ] as const
                      ).map((item) => {
                        const already = scannedLeads.some((l) => l.tag === item.tag);
                        return (
                          <button
                            key={item.tag}
                            type="button"
                            onClick={() => {
                              const snap: ScannedLeadSnapshot = {
                                tag: item.tag,
                                label: item.label,
                                hr: analysis.heartRateBpm,
                                isRegular: analysis.isRegular,
                                pWaveRatio: analysis.pWaveRatio ?? 0.5,
                                prMs: analysis.prMs ?? 0,
                                qrsMs: analysis.qrsMs,
                                qtcMs: analysis.qtcFMs ?? analysis.qtcMs ?? 0,
                                stMm: analysis.stDeviationMm,
                                tToR: analysis.tToRRatio ?? 0
                              };
                              setScannedLeads((prev) => [
                                ...prev.filter((x) => x.tag !== item.tag),
                                snap
                              ]);
                              showToast(`Captured ${item.label} for Multi-Lead synthesis`, 'success');
                            }}
                            className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition-colors ${
                              already
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-emerald-500/15'
                            }`}
                          >
                            {already ? `✓ ${item.label}` : `+ ${item.label}`}
                          </button>
                        );
                      })}
                    </div>
                    {scannedLeads.length >= 2 && (() => {
                      const syn = synthesizeMultiLeadFindings(scannedLeads);
                      return (
                        <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-500/30 p-2.5 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-black text-emerald-800 dark:text-emerald-300">
                              {syn.primaryConclusion}
                            </span>
                            <span className="text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                              HR ~{syn.consensusHr || '--'} • QRS {syn.consensusQrs}ms
                            </span>
                          </div>
                          {syn.bullets.map((b, bi) => (
                            <p key={bi} className="text-[10px] text-slate-700 dark:text-slate-200 leading-relaxed">
                              • {b}
                            </p>
                          ))}
                        </div>
                      );
                    })()}
                  </>
                )}
              </div>

              {(() => {
                const syn12 = grid12Result?.ok ? grid12Result.synthesis : null;
                const activeDiffs =
                  syn12 && syn12.consensusDifferentials && syn12.consensusDifferentials.length > 0
                    ? syn12.consensusDifferentials
                    : (analysis.suspectedPatterns || []).slice(0, 3).map((id, i) => {
                        const sc = analysis.differentialScores?.find((d) => d.id === id);
                        return {
                          id,
                          score: sc?.score ?? (i === 0 ? 75 : 50),
                          tier: sc?.tier ?? (i === 0 ? 'strong' : i === 1 ? 'consider' : 'rule_out')
                        };
                      });
                if (activeDiffs.length === 0) return null;
                return (
                  <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-black text-slate-800 dark:text-slate-100">
                        Educational Differentials
                      </span>
                      <span className="text-[9px] font-bold text-slate-400">
                        {syn12 ? '12-Lead Consensus Match' : 'Rule-Based Match (Not Clinical %)'}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {activeDiffs.slice(0, 3).map((diffObj, diffIdx) => {
                        const cond = ECG_CONDITIONS.find((c) => c.id === diffObj.id);
                        const rawDiffLabel = 'label' in diffObj && typeof diffObj.label === 'string' ? diffObj.label : '';
                        const diffLabel = rawDiffLabel || cond?.nameEn || '';
                        if (!diffLabel) return null;
                        const rawDiffSubtitle = 'subtitle' in diffObj && typeof diffObj.subtitle === 'string' ? diffObj.subtitle : '';
                        const diffSubtitle = rawDiffSubtitle || cond?.subtitleEn || '';
                        const tier = diffObj.tier;
                        const badgeLabel = tier === 'strong' ? 'Strong Match' : tier === 'consider' ? 'Consider' : 'Rule Out';
                        const badgeCls =
                          tier === 'strong'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : tier === 'consider'
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300';
                        return (
                          <div
                            key={`${diffObj.id}-${diffIdx}`}
                            className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 px-2.5 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className={`px-1.5 py-0.5 rounded-md text-[9px] font-extrabold ${badgeCls}`}>
                                  {badgeLabel}
                                </span>
                                <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                                  {diffLabel}
                                </span>
                              </div>
                              {diffSubtitle && (
                                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {diffSubtitle}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setExplorerCondId(cond.id);
                                setExplorerLayout('12lead');
                                setStudioTab('explorer');
                              }}
                              className="px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-extrabold shrink-0"
                            >
                              12-Lead
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
                <StructuredExplanationView
                  text={(() => {
                    const syn12 = grid12Result?.ok ? grid12Result.synthesis : null;
                    if (syn12) {
                      const stStr = `${syn12.consensusStMm >= 0 ? '+' : ''}${syn12.consensusStMm.toFixed(1)} mm`;
                      const summaryLine = `1. Multi-Lead Consensus: ${syn12.primaryConclusion}. 2. Rate & Rhythm: HR ~${syn12.consensusHr || '--'} bpm (${syn12.consensusRegular ? 'Regular' : 'Irregular'}, CV ${syn12.consensusRrCvPercent}%). 3. Intervals: PR ${syn12.consensusPr ? `~${syn12.consensusPr} ms` : '--'} • QRS ~${syn12.consensusQrs || '--'} ms (${syn12.consensusQrs >= 120 ? 'Wide' : 'Narrow'}) • QTcF ${syn12.consensusQtcF ? `~${syn12.consensusQtcF} ms` : '--'} • ST (J+20ms): ${stStr}. 4. ${syn12.bullets.join(' ')}`;
                      return `Description: ${summaryLine}\n★ HIGH-YIELD: Educational offline measurement aid — always verify clinically on the complete 12-Lead ECG.`;
                    }
                    return `Description: ${analysis.findingsEn.map((f, i) => `${i + 1}. ${f}`).join(' ')}\n★ HIGH-YIELD: Educational offline measurement aid — always verify clinically on the complete 12-Lead ECG.`;
                  })()}
                />

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
                  <input
                    type="text"
                    value={saveTitle}
                    onChange={(e) => setSaveTitle(e.target.value)}
                    placeholder="Case title to save in Bank..."
                    className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={handleSaveAnalyzedCase}
                    className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: FULL 12-LEAD LIVE EXPLORER (24 PATHOLOGIES)                  */}
      {/* =================================================================== */}
      {studioTab === 'explorer' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <select
              value={explorerCondId}
              onChange={(e) => {
                setExplorerCondId(e.target.value as EcgConditionId);
                setExplorerSeed(Math.floor(Math.random() * 999999));
              }}
              aria-label="Select ECG condition"
              className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-extrabold text-slate-900 dark:text-white"
            >
              {ECG_CONDITIONS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameEn}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() =>
                setExplorerLayout((l) => (l === '12lead' ? 'rhythm_ii' : '12lead'))
              }
              title="Toggle Full 12-Lead vs Single Lead II"
              aria-label="Toggle 12-Lead layout"
              className={`h-10 px-3 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 shrink-0 ${
                explorerLayout === '12lead'
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>{explorerLayout === '12lead' ? '12L' : 'II'}</span>
            </button>

            <button
              type="button"
              onClick={() => setExplorerSeed(Math.floor(Math.random() * 999999))}
              title="Regenerate reading"
              aria-label="Regenerate reading"
              className="w-10 h-10 rounded-xl bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shrink-0"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          <EcgInteractiveViewer
            key={`${explorerCondId}-${explorerLayout}-${explorerSeed}`}
            strip={explorerStrip}
            showCalipersDefault={false}
            showVisualClue={true}
          />

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="px-2 py-0.5 rounded-lg bg-rose-500/12 text-rose-700 dark:text-rose-300 text-[11px] font-mono font-bold">
                HR ~{explorerStrip.heartRateBpm} bpm
              </span>
              {explorerStrip.prMs > 0 && (
                <span className="px-2 py-0.5 rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300 text-[11px] font-mono font-bold">
                  PR {explorerStrip.prMs} ms
                </span>
              )}
              <span className="px-2 py-0.5 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[11px] font-mono font-bold">
                QRS {explorerStrip.qrsMs} ms
              </span>
              <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-bold">
                {explorerStrip.condition.axisLabelEn}
              </span>
            </div>

            <StructuredExplanationView
              text={`Description: ${explorerStrip.condition.keyFindingsEn.map((f, i) => `${i + 1}. ${f}`).join(' ')}\n★ HIGH-YIELD: ${explorerStrip.condition.highYieldEn}`}
              primaryAnswer={explorerStrip.condition.nameEn}
            />
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: OFFLINE ECG CASE BANK + BANK QUIZ MODE                       */}
      {/* =================================================================== */}
      {studioTab === 'bank' && (
        <div className="space-y-3">
          {!bankQuizQueue && (
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70 w-full">
              <button
                type="button"
                onClick={() => setBankSubTab('top100')}
                className={`flex-1 h-8 rounded-lg text-xs font-extrabold transition-all ${
                  bankSubTab === 'top100'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Atlas ({100 + promotedBankCases.length})
              </button>
              <button
                type="button"
                onClick={() => setBankSubTab('saved')}
                className={`flex-1 h-8 rounded-lg text-xs font-extrabold transition-all ${
                  bankSubTab === 'saved'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Imported ({quarantinedImportedCases.length})
              </button>
            </div>
          )}

          {!bankQuizQueue && bankSubTab === 'top100' ? (
            <EcgTop100AtlasView
              progress={top100Progress}
              promotedCases={promotedBankCases}
              customTracks={customTracks}
              onLaunchPromotedCase={(savedCase, mode) => {
                setAtlasExamQueue(null);
                setCoachMode(mode);
                setDrillMode('guided_steps');
                setCoachSession(buildEcgGuidedSessionFromBankCase(savedCase));
                setCoachCompleted(mode === 'learn');
                setStudioTab('drill');
              }}
              onRemovePromotedCase={(caseId) => {
                const next = updateEcgCaseReviewAndBank(caseId, {
                  inTrainingBank: false,
                  bankTrackId: undefined,
                  bankTrackName: undefined
                });
                setSavedCases(next);
                showToast('Returned case to Imported section', 'info');
              }}
              onLaunchCase={(atlasCase, mode) => {
                setAtlasExamQueue(null);
                setCoachMode(mode);
                setDrillMode('guided_steps');
                setCoachSession(buildEcgGuidedSessionFromAtlasCase(atlasCase));
                setCoachCompleted(false);
                setStudioTab('drill');
              }}
              onStartRandomExam={(queue) => {
                if (queue.length === 0) return;
                setAtlasExamQueue(queue);
                setAtlasExamIdx(0);
                setCoachMode('exam');
                setDrillMode('guided_steps');
                setCoachSession(buildEcgGuidedSessionFromAtlasCase(queue[0]));
                setCoachCompleted(false);
                setStudioTab('drill');
                showToast(`Started ${queue.length}-case Top 100 OSCE Exam`, 'info');
              }}
            />
          ) : bankQuizQueue && currentBankQuizCase ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBankQuizQueue(null);
                    setBankQuizSelectedId(null);
                  }}
                  className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Exit Quiz</span>
                </button>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-mono font-extrabold">
                    {bankQuizIdx + 1} / {bankQuizQueue.length}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-mono font-extrabold">
                    Score {bankQuizScore}
                  </span>
                </div>
              </div>

              {currentBankQuizStrip ? (
                <EcgInteractiveViewer
                  key={`bq-${currentBankQuizCase.id}-${bankQuizIdx}`}
                  strip={currentBankQuizStrip}
                  showCalipersDefault={false}
                  hideAutoCalcInExam={bankQuizSelectedId === null}
                  showVisualClue={bankQuizSelectedId !== null}
                  patientHeader={currentBankQuizCase.patientInfo}
                />
              ) : resolvedQuizBankImg ? (
                <img
                  src={resolvedQuizBankImg}
                  alt="Bank ECG Case"
                  className="w-full rounded-2xl border border-slate-200 dark:border-slate-800"
                />
              ) : null}

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5">
                <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Identify the ECG diagnosis for this Bank case:
                </p>
                <div className="grid grid-cols-1 gap-2">
                  {currentBankQuizOptions.map((opt) => {
                    const answered = bankQuizSelectedId !== null;
                    const picked = bankQuizSelectedId === opt.id;
                    let cls =
                      'bg-slate-50 dark:bg-slate-800/70 border-slate-200/90 dark:border-slate-700/80 text-slate-900 dark:text-slate-100 hover:border-rose-400';
                    if (answered) {
                      if (opt.isCorrect) {
                        cls =
                          'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-900 dark:text-emerald-200';
                      } else if (picked) {
                        cls =
                          'bg-rose-50 dark:bg-rose-950/50 border-rose-500 text-rose-900 dark:text-rose-200';
                      } else {
                        cls =
                          'bg-slate-50/60 dark:bg-slate-900/50 border-slate-200/50 dark:border-slate-800 text-slate-400';
                      }
                    }
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={answered}
                        onClick={() => {
                          setBankQuizSelectedId(opt.id);
                          if (opt.isCorrect) setBankQuizScore((s) => s + 1);
                          setTop100Progress(recordTop100Outcome(currentBankQuizCase.id, opt.isCorrect));
                        }}
                        className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-2 ${cls}`}
                      >
                        <span className="text-xs font-extrabold truncate">{opt.label}</span>
                        {answered && opt.isCorrect && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                        )}
                        {answered && picked && !opt.isCorrect && (
                          <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {bankQuizSelectedId !== null && (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-900/50 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 truncate">
                      {currentBankQuizCase.titleEn}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (bankQuizIdx + 1 < bankQuizQueue.length) {
                          setBankQuizIdx((i) => i + 1);
                          setBankQuizSelectedId(null);
                        } else {
                          showToast(
                            `Bank Quiz completed: ${bankQuizScore}/${bankQuizQueue.length}`,
                            'success'
                          );
                          setBankQuizQueue(null);
                          setBankQuizSelectedId(null);
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold shrink-0"
                    >
                      {bankQuizIdx + 1 < bankQuizQueue.length ? 'Next Case' : 'Finish'}
                    </button>
                  </div>
                  <StructuredExplanationView
                    text={`${currentBankQuizCase.explanationEn}\n★ HIGH-YIELD: ${currentBankQuizCase.highYieldEn || currentBankQuizCase.highYieldAr}`}
                    primaryAnswer={currentBankQuizCase.titleEn}
                  />
                </div>
              )}
            </div>
          ) : activeBankCase ? (
            <div className="space-y-3">
              {/* Clean Case Detail Header: Back + Full Title + Blind Toggle + ⋮ Action Popover */}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveBankCase(null);
                    setBankBlindMode(false);
                    setBankDetailMenuOpen(false);
                    setBankDetailViewMode('digital');
                    setBankPerLeadExpanded(false);
                  }}
                  aria-label="Back to all cases"
                  className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 flex items-center justify-center shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>

                <span className="flex-1 min-w-0 text-xs font-extrabold text-slate-900 dark:text-white truncate">
                  {bankBlindMode ? 'OSCE Blind Mode' : activeBankCase.titleEn}
                </span>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setBankBlindMode((v) => !v)}
                    title={bankBlindMode ? 'Reveal diagnosis' : 'Hide diagnosis (OSCE Blind)'}
                    aria-label={bankBlindMode ? 'Reveal diagnosis' : 'Blind mode'}
                    className={`h-9 px-2.5 rounded-xl text-[11px] font-extrabold flex items-center gap-1 shrink-0 transition-colors ${
                      bankBlindMode
                        ? 'bg-amber-500 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {bankBlindMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{bankBlindMode ? 'Reveal' : 'Blind'}</span>
                  </button>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setBankDetailMenuOpen((v) => !v)}
                      aria-label="Case actions"
                      className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>

                    {bankDetailMenuOpen && (
                      <>
                        <div className="fixed inset-0 z-30" onClick={() => setBankDetailMenuOpen(false)} />
                        <div className="absolute right-0 top-11 z-40 w-48 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-1.5 space-y-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setBankDetailMenuOpen(false);
                              void handleExportCaseHtml(activeBankCase);
                            }}
                            className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                          >
                            <Download className="w-4 h-4 text-emerald-500 shrink-0" />
                            <span>Export HTML</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setBankDetailMenuOpen(false);
                              void handleExportCaseXml(activeBankCase);
                            }}
                            className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                          >
                            <Share2 className="w-4 h-4 text-sky-500 shrink-0" />
                            <span>Share XML</span>
                          </button>
                          {activeBankCase.source !== 'physiology_lab' && (
                            <>
                              <div className="my-1 border-t border-slate-200/70 dark:border-slate-800" />
                              <button
                                type="button"
                                onClick={() => {
                                  const idToDelete = activeBankCase.id;
                                  setBankDetailMenuOpen(false);
                                  setActiveBankCase(null);
                                  void deleteEcgCaseWithMediaAsync(idToDelete).then((updated) => {
                                    setSavedCases(updated);
                                    showToast('Deleted case from ECG Bank', 'info');
                                  });
                                }}
                                className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2.5"
                              >
                                <Trash2 className="w-4 h-4 shrink-0" />
                                <span>Delete Case</span>
                              </button>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Digital 12-Lead vs Original Photo Switcher (when both exist) */}
              {activeBankStrip && resolvedActiveBankImg && (
                <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70">
                  <button
                    type="button"
                    onClick={() => setBankDetailViewMode('digital')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition-all ${
                      bankDetailViewMode === 'digital'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {activeBankStrip.layout === '12lead' ? '12-Lead Digital' : 'Digital Trace'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBankDetailViewMode('photo')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition-all ${
                      bankDetailViewMode === 'photo'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Original Photo
                  </button>
                </div>
              )}

              {activeBankStrip && (bankDetailViewMode === 'digital' || !resolvedActiveBankImg) ? (
                <EcgInteractiveViewer
                  strip={activeBankStrip}
                  showCalipersDefault={false}
                  hideAutoCalcInExam={bankBlindMode}
                  showVisualClue={!bankBlindMode}
                  patientHeader={activeBankCase.patientInfo}
                />
              ) : resolvedActiveBankImg ? (
                <img
                  src={resolvedActiveBankImg}
                  alt={activeBankCase.titleEn}
                  className="w-full rounded-2xl border border-slate-200 dark:border-slate-800"
                />
              ) : null}

              {bankBlindMode ? (
                <button
                  type="button"
                  onClick={() => setBankBlindMode(false)}
                  className="w-full rounded-2xl bg-amber-500/15 border border-amber-500/40 p-4 text-center space-y-1"
                >
                  <div className="text-xs font-extrabold text-amber-700 dark:text-amber-300">
                    OSCE Blind Mode Active
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    Inspect the 12-Lead ECG & Digital Calipers first, then tap here to reveal Final Diagnosis & Per-Lead Findings.
                  </div>
                </button>
              ) : (
                <>
                  {/* Final Diagnosis + KPIs + Differentials + Management (Primary Card Directly Below ECG) */}
                  <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
                    <div className="space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-rose-500">
                          Final Diagnosis
                        </div>
                        {activeBankCase.axisLabel && (
                          <span className="px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[10px] font-bold">
                            {activeBankCase.axisLabel}
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-black text-slate-900 dark:text-white">
                        {activeBankCase.titleEn}
                      </div>
                      {activeBankCase.titleAr && activeBankCase.titleAr !== activeBankCase.titleEn && (
                        <div className="text-xs font-bold text-slate-700 dark:text-slate-200" dir="rtl">
                          {activeBankCase.titleAr}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-1 pt-1" dir="ltr">
                        {Boolean(activeBankCase.heartRateBpm) && (
                          <span className="px-2 py-0.5 rounded-lg bg-rose-500/12 text-rose-700 dark:text-rose-300 text-[10px] font-mono font-bold">
                            HR {activeBankCase.heartRateBpm} bpm
                          </span>
                        )}
                        {Boolean(activeBankCase.prMs) && (
                          <span className="px-2 py-0.5 rounded-lg bg-violet-500/12 text-violet-700 dark:text-violet-300 text-[10px] font-mono font-bold">
                            PR {activeBankCase.prMs} ms
                          </span>
                        )}
                        {Boolean(activeBankCase.qrsMs) && (
                          <span className="px-2 py-0.5 rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300 text-[10px] font-mono font-bold">
                            QRS {activeBankCase.qrsMs} ms
                          </span>
                        )}
                        {Boolean(activeBankCase.qtcFMs || activeBankCase.qtcMs) && (
                          <span className="px-2 py-0.5 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono font-bold">
                            {activeBankCase.qtcFMs ? `QTcF ${activeBankCase.qtcFMs} ms` : `QTc ${activeBankCase.qtcMs} ms`}
                          </span>
                        )}
                        {activeBankCase.paperSpeedMmPerSec && activeBankCase.paperSpeedMmPerSec !== 25 && (
                          <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-mono font-bold">
                            {activeBankCase.paperSpeedMmPerSec} mm/s
                          </span>
                        )}
                      </div>
                    </div>

                    {((activeBankCase.differentialsAr && activeBankCase.differentialsAr.length > 0) ||
                      (activeBankCase.differentialsEn && activeBankCase.differentialsEn.length > 0)) && (
                      <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-2.5 space-y-1">
                        <div className="text-[10px] font-extrabold text-amber-700 dark:text-amber-300">
                          Differential Diagnoses
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(activeBankCase.differentialsEn || activeBankCase.differentialsAr || []).map(
                            (d, i) => (
                              <span
                                key={`diff-${i}`}
                                className="px-2 py-0.5 rounded-lg bg-white/80 dark:bg-slate-900/80 text-[10px] font-bold text-slate-700 dark:text-slate-200 border border-amber-500/20"
                              >
                                {d}
                              </span>
                            )
                          )}
                        </div>
                      </div>
                    )}

                    {activeBankCase.managementAr && (
                      <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-2.5 space-y-0.5" dir="rtl">
                        <div className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">
                          التدبير السريري الفوري
                        </div>
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          {activeBankCase.managementAr}
                        </p>
                      </div>
                    )}

                    {activeBankCase.sevenStepNotes && activeBankCase.sevenStepNotes.length > 0 && (
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-3 space-y-2">
                        <div className="text-[11px] font-black text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                          <ListChecks className="w-3.5 h-3.5 text-emerald-500" />
                          <span>7-Step Systematic Breakdown</span>
                        </div>
                        <div className="space-y-1.5">
                          {activeBankCase.sevenStepNotes.map((st) => (
                            <div
                              key={st.stepNumber}
                              className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 px-2.5 py-2 text-[11px] space-y-0.5"
                            >
                              <div className="font-extrabold text-slate-900 dark:text-white">
                                {st.stepNumber}. {st.titleEn}
                              </div>
                              <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                                {st.summary}
                              </div>
                              {st.rationaleAr && (
                                <div dir="rtl" className="text-slate-600 dark:text-slate-300">
                                  {st.rationaleAr}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <StructuredExplanationView
                      text={`${activeBankCase.explanationEn || activeBankCase.explanationAr}\n★ HIGH-YIELD: ${activeBankCase.highYieldAr || activeBankCase.highYieldEn}`}
                      primaryAnswer={activeBankCase.titleEn}
                    />
                  </div>

                  {/* Collapsible Per-Lead 12-Lead Breakdown Accordion */}
                  {activeBankCase.perLeadOverrides &&
                    Object.keys(activeBankCase.perLeadOverrides).length > 0 && (() => {
                      const abnCount = Object.values(activeBankCase.perLeadOverrides).filter((v) => v?.abnormal).length;
                      return (
                        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setBankPerLeadExpanded((v) => !v)}
                            className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                                Per-Lead 12-Lead Breakdown
                              </span>
                              {abnCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded-md bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[10px] font-extrabold shrink-0">
                                  {abnCount} flagged
                                </span>
                              )}
                            </div>
                            <ChevronDown
                              className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                                bankPerLeadExpanded ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {bankPerLeadExpanded && (
                            <div className="px-3.5 pb-3.5 pt-1 space-y-2.5 border-t border-slate-100 dark:border-slate-800">
                              <div className="grid grid-cols-4 gap-1.5 pt-1.5">
                                {(
                                  ['I', 'aVR', 'V1', 'V4', 'II', 'aVL', 'V2', 'V5', 'III', 'aVF', 'V3', 'V6'] as StandardLeadName[]
                                ).map((ln) => {
                                  const info = activeBankCase.perLeadOverrides?.[ln];
                                  const isAbn = Boolean(info?.abnormal);
                                  const isSel = selectedBankLead === ln;
                                  return (
                                    <button
                                      key={ln}
                                      type="button"
                                      onClick={() => setSelectedBankLead(ln)}
                                      className={`px-2 py-1.5 rounded-xl text-[11px] font-mono font-extrabold border transition-all ${
                                        isSel
                                          ? 'bg-violet-600 text-white border-violet-600 shadow-xs'
                                          : isAbn
                                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-400/50'
                                            : 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                      }`}
                                    >
                                      {ln}
                                      {isAbn ? ' •' : ''}
                                    </button>
                                  );
                                })}
                              </div>
                              {(() => {
                                const det = activeBankCase.perLeadOverrides?.[selectedBankLead];
                                if (!det) {
                                  return (
                                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-2.5 text-[11px] text-slate-500">
                                      Lead {selectedBankLead}: No specific abnormality recorded.
                                    </div>
                                  );
                                }
                                return (
                                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 p-2.5 space-y-1">
                                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                                      <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                                        Lead {selectedBankLead}{' '}
                                        <span
                                          className={`ml-1 px-1.5 py-0.5 rounded text-[9px] ${
                                            det.abnormal
                                              ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                                              : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                          }`}
                                        >
                                          {det.abnormal ? 'Abnormal' : 'Normal'}
                                        </span>
                                      </span>
                                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono font-bold text-slate-600 dark:text-slate-300">
                                        {typeof det.pMm === 'number' && (
                                          <span>P {det.pMm >= 0 ? `+${det.pMm}` : det.pMm}mm</span>
                                        )}
                                        {typeof det.rMm === 'number' && <span>R {det.rMm}mm</span>}
                                        {typeof det.sMm === 'number' && det.sMm > 0 && <span>S -{det.sMm}mm</span>}
                                        {typeof det.stMm === 'number' && (
                                          <span>ST {det.stMm >= 0 ? `+${det.stMm}` : det.stMm}mm</span>
                                        )}
                                        {typeof det.tMm === 'number' && (
                                          <span>T {det.tMm >= 0 ? `+${det.tMm}` : det.tMm}mm</span>
                                        )}
                                        {typeof det.qDepthMm === 'number' && det.qDepthMm > 0 && (
                                          <span>Q {det.qDepthMm}mm</span>
                                        )}
                                        {typeof det.tMm !== 'number' && typeof det.tScale === 'number' && det.tScale < 0 && (
                                          <span>T-Inv</span>
                                        )}
                                      </div>
                                    </div>
                                    {det.findingAr && (
                                      <p className="text-xs font-bold text-slate-800 dark:text-slate-100" dir="rtl">
                                        {det.findingAr}
                                      </p>
                                    )}
                                    {det.findingEn && (
                                      <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                        {det.findingEn}
                                      </p>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                </>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {/* Hidden XML file picker for importing complete ECG XML packages */}
              <input
                ref={xmlFileInputRef}
                type="file"
                accept=".json,application/json,.xml,application/xml,text/xml"
                onChange={handleImportXmlFile}
                className="hidden"
              />

              {/* Balanced Search + Actions Bar */}
              <div className="space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={importedSearchQuery}
                    onChange={(e) => setImportedSearchQuery(e.target.value)}
                    placeholder="Search imported cases or folders..."
                    className="w-full h-9 pl-8 pr-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-500"
                  />
                  {importedSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setImportedSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-500 flex items-center justify-center"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setImportModalTab('prompt');
                      setShowImportModal(true);
                    }}
                    className="h-9 px-2.5 rounded-xl bg-sky-500/12 hover:bg-sky-500/20 border border-sky-500/25 text-sky-700 dark:text-sky-300 text-xs font-extrabold flex items-center justify-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5 shrink-0" />
                    <span>Import</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImportedSelectMode((prev) => {
                        if (prev) setSelectedImportedIds([]);
                        return !prev;
                      });
                    }}
                    className={`h-9 px-2.5 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                      importedSelectMode
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <ListChecks className="w-3.5 h-3.5 shrink-0" />
                    <span>{importedSelectMode ? 'Done' : 'Select'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={startBankQuiz}
                    className="h-9 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-xs"
                  >
                    <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                    <span>Quiz</span>
                  </button>
                </div>
              </div>

              {(() => {
                const q = importedSearchQuery.trim().toLowerCase();
                const matchesQuery = (c: SavedEcgCase) =>
                  !q ||
                  c.titleEn.toLowerCase().includes(q) ||
                  (c.titleAr || '').toLowerCase().includes(q) ||
                  (c.importGroupName || '').toLowerCase().includes(q);

                // Separate multi-case/named imported packs into distinct Folders, keeping loose single cases below
                const folderMap = new Map<string, { id: string; name: string; items: SavedEcgCase[] }>();
                const looseCases: SavedEcgCase[] = [];
                quarantinedImportedCases.forEach((c) => {
                  if (c.importGroupId && c.importGroupName) {
                    const existing = folderMap.get(c.importGroupId);
                    if (existing) existing.items.push(c);
                    else folderMap.set(c.importGroupId, { id: c.importGroupId, name: c.importGroupName, items: [c] });
                  } else {
                    looseCases.push(c);
                  }
                });
                const allFolders = Array.from(folderMap.values());
                const activeFolder = openImportedFolderId
                  ? allFolders.find((f) => f.id === openImportedFolderId) || null
                  : null;

                const visibleFolders = allFolders.filter(
                  (f) => !q || f.name.toLowerCase().includes(q) || f.items.some(matchesQuery)
                );
                const visibleLooseCases = looseCases.filter(matchesQuery);
                const visibleFolderCases = activeFolder ? activeFolder.items.filter(matchesQuery) : [];
                const selectableScope = activeFolder ? visibleFolderCases : visibleLooseCases;

                const toggleSelectCase = (id: string) => {
                  setSelectedImportedIds((prev) =>
                    prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                  );
                };

                const renderSelectionBar = () => {
                  if (!importedSelectMode) return null;
                  const pickedCases = quarantinedImportedCases.filter((c) => selectedImportedIds.includes(c.id));
                  return (
                    <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/30 px-3 py-2 flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
                        Selected: {pickedCases.length}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const scopeIds = selectableScope.map((x) => x.id);
                            const allPicked = scopeIds.length > 0 && scopeIds.every((id) => selectedImportedIds.includes(id));
                            setSelectedImportedIds(allPicked ? [] : scopeIds);
                          }}
                          className="h-7 px-2.5 rounded-lg bg-white/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-extrabold text-slate-700 dark:text-slate-200"
                        >
                          Toggle All
                        </button>
                        <button
                          type="button"
                          disabled={pickedCases.length === 0}
                          onClick={() => {
                            if (pickedCases.length === 1) {
                              void handleExportCaseHtml(pickedCases[0]);
                            } else if (pickedCases.length > 1) {
                              void handleExportFolderHtml(`Selected ECG Cases (${pickedCases.length})`, pickedCases);
                            }
                          }}
                          className="h-7 px-2.5 rounded-lg bg-emerald-600 disabled:opacity-40 text-white text-[10px] font-extrabold inline-flex items-center gap-1"
                        >
                          <FileCode2 className="w-3 h-3" />
                          <span>Export HTML ({pickedCases.length})</span>
                        </button>
                      </div>
                    </div>
                  );
                };

                const renderImportedRow = (c: SavedEcgCase) => {
                  const isSelected = selectedImportedIds.includes(c.id);
                  const isStrip = c.digitizedLayout === 'rhythm_ii';
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        if (importedSelectMode) toggleSelectCase(c.id);
                        else setImportedActionCase(c);
                      }}
                      className={`w-full text-left rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors ${
                        importedSelectMode && isSelected
                          ? 'bg-emerald-500/10 border-emerald-500/50'
                          : 'bg-white dark:bg-slate-900/90 hover:bg-slate-50 dark:hover:bg-slate-800/80 border-slate-200/80 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        {importedSelectMode ? (
                          <span
                            className={`mt-0.5 w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-slate-400 dark:border-slate-600'
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3" />}
                          </span>
                        ) : c.verifiedByUser ? (
                          <CheckCircle2
                            className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5"
                            aria-label="Verified"
                          />
                        ) : (
                          <Clock
                            className="w-4 h-4 text-amber-500 shrink-0 mt-0.5"
                            aria-label="Pending verification"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-extrabold text-slate-900 dark:text-white leading-snug line-clamp-2">
                            {c.titleEn}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            {c.heartRateBpm ? (
                              <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-mono font-bold text-slate-600 dark:text-slate-300">
                                {c.heartRateBpm} bpm
                              </span>
                            ) : null}
                            <span className="px-1.5 py-0.5 rounded-md bg-sky-500/10 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                              {isStrip ? 'Strip II' : '12-Lead'}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                                c.verifiedByUser
                                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {c.verifiedByUser ? 'Verified' : 'Pending'}
                            </span>
                          </div>
                        </div>
                      </div>
                      {!importedSelectMode && (
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                    </button>
                  );
                };

                if (quarantinedImportedCases.length === 0) {
                  return (
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-6 text-center text-xs font-bold text-slate-500">
                      Empty.
                    </div>
                  );
                }

                if (activeFolder) {
                  return (
                    <div className="space-y-2.5">
                      <div className="rounded-xl bg-sky-50/70 dark:bg-sky-950/25 border border-sky-300/60 dark:border-sky-800/60 p-2.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenImportedFolderId(null);
                                setOpenFolderMenuId(null);
                              }}
                              className="h-8 px-2.5 rounded-lg bg-white/90 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center gap-1 shrink-0"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                              <span>Back</span>
                            </button>
                            <div className="min-w-0 flex-1 pt-0.5">
                              <div className="text-[13px] font-black text-slate-900 dark:text-white leading-snug">
                                {activeFolder.name}
                              </div>
                              <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                                {activeFolder.items.length} cases • {activeFolder.items.filter((x) => x.verifiedByUser).length} verified
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleExportFolderHtml(activeFolder.name, activeFolder.items)}
                            className="flex-1 h-8 px-2.5 rounded-lg bg-teal-600/15 hover:bg-teal-600/25 text-teal-700 dark:text-teal-300 text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5"
                          >
                            <FileCode2 className="w-3.5 h-3.5" />
                            <span>Export Folder HTML ({activeFolder.items.length})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteFolder(activeFolder.id, activeFolder.name, activeFolder.items)}
                            aria-label="Delete Folder"
                            className="h-8 px-2.5 rounded-lg bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-[11px] font-extrabold inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {renderSelectionBar()}
                      <div className="space-y-2">
                        {visibleFolderCases.map(renderImportedRow)}
                      </div>
                    </div>
                  );
                }

                return (
                  <div className="space-y-3">
                    {renderSelectionBar()}

                    {visibleFolders.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between px-1">
                          <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Folders ({visibleFolders.length})
                          </span>
                        </div>
                        {visibleFolders.map((folder) => {
                          const verifiedCount = folder.items.filter((x) => x.verifiedByUser).length;
                          const menuOpen = openFolderMenuId === folder.id;
                          return (
                            <div
                              key={folder.id}
                              className="rounded-xl bg-sky-50/60 dark:bg-sky-950/20 border border-sky-300/60 dark:border-sky-800/60 overflow-hidden"
                            >
                              <div className="flex items-start justify-between gap-2 px-3 py-2.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenFolderMenuId(null);
                                    setOpenImportedFolderId(folder.id);
                                  }}
                                  className="flex items-start gap-2.5 min-w-0 flex-1 text-left"
                                >
                                  <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0 mt-0.5">
                                    <Folder className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="text-[13px] font-extrabold text-slate-900 dark:text-white leading-snug line-clamp-2">
                                      {folder.name}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                      <span className="px-1.5 py-0.5 rounded-md bg-sky-500/12 text-[10px] font-mono font-bold text-sky-700 dark:text-sky-300">
                                        {folder.items.length} cases
                                      </span>
                                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-500/12 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                        <CheckCircle2 className="w-3 h-3" />
                                        {verifiedCount}/{folder.items.length} verified
                                      </span>
                                    </div>
                                  </div>
                                </button>
                                <div className="flex items-center gap-1 shrink-0 pt-0.5">
                                  <button
                                    type="button"
                                    aria-label="Folder options"
                                    onClick={() => setOpenFolderMenuId(menuOpen ? null : folder.id)}
                                    className="w-8 h-8 rounded-lg hover:bg-sky-500/15 text-slate-500 dark:text-slate-300 inline-flex items-center justify-center"
                                  >
                                    <MoreVertical className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label="Open folder"
                                    onClick={() => {
                                      setOpenFolderMenuId(null);
                                      setOpenImportedFolderId(folder.id);
                                    }}
                                    className="w-6 h-8 text-sky-600 dark:text-sky-400 inline-flex items-center justify-center"
                                  >
                                    <ChevronRight className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                              {menuOpen && (
                                <div className="px-3 pb-2.5 pt-1 border-t border-sky-200/60 dark:border-sky-800/50 flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenFolderMenuId(null);
                                      void handleExportFolderHtml(folder.name, folder.items);
                                    }}
                                    className="flex-1 h-8 px-2.5 rounded-lg bg-teal-600/15 hover:bg-teal-600/25 text-teal-700 dark:text-teal-300 text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5"
                                  >
                                    <FileCode2 className="w-3.5 h-3.5" />
                                    <span>Export HTML ({folder.items.length})</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenFolderMenuId(null);
                                      void handleDeleteFolder(folder.id, folder.name, folder.items);
                                    }}
                                    className="h-8 px-3 rounded-lg bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-[11px] font-extrabold inline-flex items-center gap-1"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Delete</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {visibleLooseCases.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between px-1">
                          <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Individual Cases ({visibleLooseCases.length})
                          </span>
                        </div>
                        {visibleLooseCases.map(renderImportedRow)}
                      </div>
                    )}

                    {visibleFolders.length === 0 && visibleLooseCases.length === 0 && (
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 text-center text-xs font-bold text-slate-500">
                        No matching cases found.
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Pop-up Action Sheet for Imported Cases (JSON + HTML only, Icon-only Status) */}
              {importedActionCase && (
                <div
                  className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-3"
                  onClick={() => setImportedActionCase(null)}
                >
                  <div
                    className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {importedActionCase.verifiedByUser ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                        ) : (
                          <Clock className="w-4 h-4 text-amber-500 shrink-0" />
                        )}
                        <div className="text-xs font-black text-slate-900 dark:text-white leading-snug">
                          {importedActionCase.titleEn}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setImportedActionCase(null)}
                        aria-label="Close"
                        className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="p-3 space-y-2.5">
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const target = importedActionCase;
                            setImportedActionCase(null);
                            setAtlasExamQueue(null);
                            setCoachMode('learn');
                            setDrillMode('guided_steps');
                            setCoachSession(buildEcgGuidedSessionFromBankCase(target));
                            setCoachCompleted(true);
                            setStudioTab('drill');
                          }}
                          className="h-10 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold"
                        >
                          Learn
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const target = importedActionCase;
                            setImportedActionCase(null);
                            setAtlasExamQueue(null);
                            setCoachMode('guided');
                            setDrillMode('guided_steps');
                            setCoachSession(buildEcgGuidedSessionFromBankCase(target));
                            setCoachCompleted(false);
                            setStudioTab('drill');
                          }}
                          className="h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold"
                        >
                          Train
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const target = importedActionCase;
                            setImportedActionCase(null);
                            setAtlasExamQueue(null);
                            setCoachMode('exam');
                            setDrillMode('guided_steps');
                            setCoachSession(buildEcgGuidedSessionFromBankCase(target));
                            setCoachCompleted(false);
                            setStudioTab('drill');
                          }}
                          className="h-10 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold"
                        >
                          Exam
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const target = importedActionCase;
                            setImportedActionCase(null);
                            setBankDetailViewMode('digital');
                            setBankPerLeadExpanded(false);
                            setActiveBankCase(target);
                          }}
                          className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-1.5"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const target = importedActionCase;
                            const next = updateEcgCaseReviewAndBank(target.id, {
                              verifiedByUser: !target.verifiedByUser,
                              reviewedAt: new Date().toISOString()
                            });
                            setSavedCases(next);
                            setImportedActionCase(null);
                          }}
                          aria-label={importedActionCase.verifiedByUser ? 'Unverify' : 'Verify'}
                          className={`h-9 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 ${
                            importedActionCase.verifiedByUser
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {importedActionCase.verifiedByUser ? (
                            <CheckCircle2 className="w-4 h-4" />
                          ) : (
                            <Clock className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const target = importedActionCase;
                            setImportedActionCase(null);
                            setPromoteCaseTarget(target);
                            setPromoteTrackId(target.bankTrackId || 'mixed_clinical');
                            setNewCustomTrackName('');
                          }}
                          className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-sky-600 dark:text-sky-400 text-xs font-extrabold flex items-center justify-center gap-1.5"
                        >
                          <FolderPlus className="w-3.5 h-3.5" />
                          <span>To Bank</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const target = importedActionCase;
                            setImportedActionCase(null);
                            void handleExportCaseHtml(target);
                          }}
                          className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-1.5"
                        >
                          <FileCode2 className="w-3.5 h-3.5" />
                          <span>HTML</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const target = importedActionCase;
                            setImportedActionCase(null);
                            void handleExportCaseJson(target);
                          }}
                          className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-1.5"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>JSON</span>
                        </button>
                        {importedActionCase.source !== 'physiology_lab' && (
                          <button
                            type="button"
                            onClick={() => {
                              const target = importedActionCase;
                              setImportedActionCase(null);
                              void deleteEcgCaseWithMediaAsync(target.id).then((updated) => {
                                setSavedCases(updated);
                                showToast('Deleted', 'info');
                              });
                            }}
                            className="h-9 px-3 rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400 text-xs font-extrabold flex items-center justify-center gap-1.5"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* MODAL 0: MOVE IMPORTED CASE TO TRAINING BANK (PICK 10 TRACKS OR CREATE NEW) */}
      {promoteCaseTarget && (
        <div
          onClick={() => setPromoteCaseTarget(null)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-3"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                  <FolderPlus className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>Move to Training &amp; Exam Bank</span>
                </h3>
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                  {promoteCaseTarget.titleEn}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPromoteCaseTarget(null)}
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                Select Section (10 Built-In + Custom)
              </div>
              {TOP_100_TRACKS.map((tr) => (
                <button
                  key={tr.id}
                  type="button"
                  onClick={() => {
                    setPromoteTrackId(tr.id);
                    setNewCustomTrackName('');
                  }}
                  className={`w-full text-left px-3 py-2 rounded-xl border text-xs font-extrabold transition-colors ${
                    promoteTrackId === tr.id && !newCustomTrackName.trim()
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-900 dark:text-emerald-200'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  {tr.number}. {tr.titleEn}
                </button>
              ))}
              {customTracks.map((ct) => (
                <button
                  key={ct.id}
                  type="button"
                  onClick={() => {
                    setPromoteTrackId(ct.id);
                    setNewCustomTrackName('');
                  }}
                  className={`w-full text-left px-3 py-2 rounded-xl border text-xs font-extrabold transition-colors ${
                    promoteTrackId === ct.id && !newCustomTrackName.trim()
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-900 dark:text-emerald-200'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  ★ {ct.titleEn}
                </button>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5">
              <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                Or Create New Section Name
              </label>
              <input
                type="text"
                value={newCustomTrackName}
                onChange={(e) => setNewCustomTrackName(e.target.value)}
                placeholder="e.g. Ward Rounds / Professor Exam Cases"
                className="w-full h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPromoteCaseTarget(null)}
                className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  let targetId = promoteTrackId;
                  let targetName =
                    TOP_100_TRACKS.find((t) => t.id === targetId)?.titleEn ||
                    customTracks.find((t) => t.id === targetId)?.titleEn ||
                    'Mixed Clinical';
                  if (newCustomTrackName.trim()) {
                    const created = addCustomEcgTrack(newCustomTrackName.trim());
                    setCustomTracks(loadCustomEcgTracks());
                    targetId = created.id;
                    targetName = created.titleEn;
                  }
                  const updated = updateEcgCaseReviewAndBank(promoteCaseTarget.id, {
                    verifiedByUser: true,
                    reviewedAt: new Date().toISOString(),
                    inTrainingBank: true,
                    bankTrackId: targetId,
                    bankTrackName: targetName
                  });
                  setSavedCases(updated);
                  setPromoteCaseTarget(null);
                  showToast(`Verified & moved to "${targetName}"`, 'success');
                }}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold"
              >
                Verify &amp; Move
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: AI PROMPT GENERATOR */}
      {/* UNIFIED MODAL: AI PROMPT & JSON IMPORT */}
      {showImportModal && (
        <div
          onClick={() => setShowImportModal(false)}
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-3"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setImportModalTab('prompt')}
                  className={`h-8 px-3 rounded-lg text-xs font-extrabold transition-all ${
                    importModalTab === 'prompt'
                      ? 'bg-violet-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Prompt
                </button>
                <button
                  type="button"
                  onClick={() => setImportModalTab('import')}
                  className={`h-8 px-3 rounded-lg text-xs font-extrabold transition-all ${
                    importModalTab === 'import'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Import
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                aria-label="Close"
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {importModalTab === 'prompt' ? (
              <div className="p-4 space-y-3">
                {/* Source Row */}
                <div className="space-y-1">
                  <div className="text-[10.5px] font-extrabold text-slate-500 dark:text-slate-400 uppercase">
                    Source
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'photos', label: 'Photos' },
                        { id: 'syllabus', label: 'Syllabus' }
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setPromptSource(s.id)}
                        className={`h-9 rounded-xl text-xs font-extrabold transition-colors ${
                          promptSource === s.id
                            ? 'bg-violet-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Count Row */}
                <div className="space-y-1">
                  <div className="text-[10.5px] font-extrabold text-slate-500 dark:text-slate-400 uppercase">
                    Count
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {(['all', 1, 5, 10, 20] as const).map((n) => (
                      <button
                        key={String(n)}
                        type="button"
                        onClick={() => setPromptCount(n)}
                        className={`h-9 rounded-xl text-xs font-mono font-extrabold transition-colors ${
                          promptCount === n
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {n === 'all' ? 'All' : n}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Depth Row */}
                <div className="space-y-1">
                  <div className="text-[10.5px] font-extrabold text-slate-500 dark:text-slate-400 uppercase">
                    Depth
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'standard', label: 'Standard' },
                        { id: 'consultant', label: 'Consultant' }
                      ] as const
                    ).map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setPromptDetailLevel(d.id)}
                        className={`h-9 rounded-xl text-xs font-extrabold transition-colors ${
                          promptDetailLevel === d.id
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Free Notes */}
                <input
                  type="text"
                  value={promptNotes}
                  onChange={(e) => setPromptNotes(e.target.value)}
                  placeholder="Notes (optional)..."
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                />

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      const text = buildEcgAiPrompt({
                        source: promptSource,
                        count: promptCount,
                        detailLevel: promptDetailLevel,
                        notes: promptNotes
                      });
                      try {
                        await navigator.clipboard.writeText(text);
                        showToast('Prompt copied', 'success');
                        setImportModalTab('import');
                      } catch {
                        showToast('Clipboard unavailable', 'info');
                      }
                    }}
                    className="h-10 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                  >
                    <Copy className="w-4 h-4" />
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportModalTab('import')}
                    className="h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-1.5"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Paste</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={importFolderName}
                    onChange={(e) => setImportFolderName(e.target.value)}
                    placeholder="Folder name (optional)..."
                    className="flex-1 h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => xmlFileInputRef.current?.click()}
                    className="h-9 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-700 dark:text-sky-300 text-xs font-extrabold flex items-center gap-1.5 shrink-0"
                  >
                    <Folder className="w-3.5 h-3.5" />
                    <span>JSON</span>
                  </button>
                </div>

                <textarea
                  rows={7}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder='{"packName": "CVS Practical", "cases": [...]}'
                  className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-slate-100"
                />

                <button
                  type="button"
                  onClick={handleImportJsonSubmit}
                  className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-2"
                >
                  <Upload className="w-4 h-4" />
                  <span>Import</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {uploadedDataUrl && (
        <EcgFullScreenCropModal
          open={isCropStudioOpen}
          imageUrl={uploadedDataUrl}
          imgDims={uploadedImgDims}
          isRotating={isRotatingImage}
          layoutMode={scanLayoutMode}
          cropTopPct={cropTopPct}
          cropBottomPct={cropBottomPct}
          cropLeftPct={cropLeftPct}
          cropRightPct={cropRightPct}
          rotationDeg={scanRotationDeg}
          onImageLoad={setUploadedImgDims}
          onClose={() => setIsCropStudioOpen(false)}
          onRotate90={handleRotateUploadedImage90}
          onLayoutChange={(m) => {
            setScanLayoutMode(m);
            setUseCustomCrop(true);
            if (m === 'single') {
              setCropTopPct(34);
              setCropBottomPct(62);
            } else {
              setCropTopPct(4);
              setCropBottomPct(96);
              setCropLeftPct(2);
              setCropRightPct(98);
            }
          }}
          onCropChange={({ top, bottom, left, right }) => {
            setUseCustomCrop(true);
            setCropTopPct(top);
            setCropBottomPct(bottom);
            setCropLeftPct(left);
            setCropRightPct(right);
          }}
          onRotationDegChange={setScanRotationDeg}
          onResetCrop={() => {
            setScanRotationDeg(0);
            if (scanLayoutMode === 'single') {
              setCropTopPct(34);
              setCropBottomPct(62);
              setCropLeftPct(2);
              setCropRightPct(98);
            } else {
              setCropTopPct(4);
              setCropBottomPct(96);
              setCropLeftPct(2);
              setCropRightPct(98);
            }
          }}
          onScan={handleStartConfiguredScan}
        />
      )}
    </div>
  );
};
