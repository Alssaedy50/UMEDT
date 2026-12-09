import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  Eye,
  HeartPulse,
  Info,
  Layers,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import {
  AnatomicalStructureMeta,
  CardiacCameraPreset,
  InstalledSimulationRecord,
  SimulationAssetEntry,
  SimulationQualityTier
} from '../types/simulation';
import { DictionaryTerm, TopicArticle } from '../types/lexicon';
import {
  CardiacCycleState,
  evaluateCardiacCycle,
  sampleFullCardiacCycleCurves
} from '../engine/cardiacCyclePhysics';
import { getSimulationAssets } from '../services/simulationStorageService';
import { CardiacCycleThreeCanvas } from './CardiacCycleThreeCanvas';
import { SandboxedSimulationRunner } from './SandboxedSimulationRunner';

interface SimulationFullScreenViewerProps {
  simulation: InstalledSimulationRecord;
  terms: DictionaryTerm[];
  topics: TopicArticle[];
  onClose: () => void;
  onOpenTermDetail?: (term: DictionaryTerm) => void;
  onOpenLinkedTopic?: (topicId: string) => void;
}

const CAMERA_PRESET_BUTTONS: Array<{ id: CardiacCameraPreset; labelAr: string }> = [
  { id: 'anterior', labelAr: 'Anterior' },
  { id: 'cutaway', labelAr: 'Cutaway' },
  { id: 'valves', labelAr: 'Valves' },
  { id: 'posterior', labelAr: 'Posterior' }
];

export function matchStructureToDictionaryTerms(
  structure: AnatomicalStructureMeta,
  terms: DictionaryTerm[]
): DictionaryTerm[] {
  if (!Array.isArray(terms) || terms.length === 0) return [];
  const keys = [
    structure.nameEn,
    structure.nameAr,
    ...(structure.termLookupKeys || [])
  ]
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length >= 3);

  const scored: Array<{ term: DictionaryTerm; score: number }> = [];
  for (const t of terms) {
    const en = (t.term || '').toLowerCase();
    const ar = (t.translation || '').toLowerCase();
    let score = 0;
    for (const k of keys) {
      if (en === k || ar === k) score = Math.max(score, 100);
      else if (en.includes(k) || k.includes(en)) score = Math.max(score, 70);
      else if (ar.includes(k)) score = Math.max(score, 55);
    }
    if (score > 0) scored.push({ term: t, score });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((x) => x.term);
}

export const SimulationFullScreenViewer: React.FC<SimulationFullScreenViewerProps> = ({
  simulation,
  terms,
  topics,
  onClose,
  onOpenTermDetail,
  onOpenLinkedTopic
}) => {
  const manifest = simulation.manifest;
  const isCardiacRuntime = manifest.runtime === 'cardiac-cycle-v1';
  const isThreeRuntime = isCardiacRuntime || manifest.runtime === 'threejs-glb';

  const [assets, setAssets] = useState<SimulationAssetEntry[]>([]);
  const [isPlaying, setIsPlaying] = useState(true);
  const [heartRateBpm, setHeartRateBpm] = useState(72);
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);
  const [seekPhaseNorm, setSeekPhaseNorm] = useState(0);
  const [seekVersion, setSeekVersion] = useState(0);
  const [cutawayMode, setCutawayMode] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [qualityTier, setQualityTier] = useState<SimulationQualityTier>('auto');
  const [cameraPreset, setCameraPreset] = useState<CardiacCameraPreset>('anterior');
  const [cameraPresetVersion, setCameraPresetVersion] = useState(0);
  const [resetCameraVersion, setResetCameraVersion] = useState(0);
  const [dockExpanded, setDockExpanded] = useState(false);
  const [toolsDrawerOpen, setToolsDrawerOpen] = useState(false);
  const [showWiggersStrip, setShowWiggersStrip] = useState(true);
  const [selectedStructureId, setSelectedStructureId] = useState<string | null>(null);
  const [sandboxTelemetry, setSandboxTelemetry] = useState<{
    phase?: string;
    metrics: Record<string, number | string>;
  }>({ metrics: {} });
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const [rendererInfo, setRendererInfo] = useState<{
    backend: string;
    webGpuSupported: boolean;
    softwareGl: boolean;
  } | null>(null);

  const [cardiacState, setCardiacState] = useState<CardiacCycleState>(() =>
    evaluateCardiacCycle(0, 72)
  );

  useEffect(() => {
    let active = true;
    getSimulationAssets(simulation.id).then((loaded) => {
      if (active) setAssets(loaded);
    });
    return () => {
      active = false;
    };
  }, [simulation.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const glbBytes = useMemo(() => {
    if (manifest.runtime !== 'threejs-glb' || !manifest.entryModelGlb) return null;
    const found = assets.find((a) => a.path === manifest.entryModelGlb);
    return found ? found.data : null;
  }, [assets, manifest.runtime, manifest.entryModelGlb]);

  const selectedStructure = useMemo(
    () =>
      selectedStructureId
        ? manifest.structures.find((s) => s.id === selectedStructureId) || null
        : null,
    [manifest.structures, selectedStructureId]
  );

  const matchedTerms = useMemo(
    () => (selectedStructure ? matchStructureToDictionaryTerms(selectedStructure, terms) : []),
    [selectedStructure, terms]
  );

  const linkedTopic = useMemo(
    () =>
      simulation.academicLinks.topicId
        ? topics.find((t) => t.id === simulation.academicLinks.topicId) || null
        : null,
    [simulation.academicLinks.topicId, topics]
  );

  const wiggersSvg = useMemo(() => {
    if (!isCardiacRuntime) return null;
    const samples = sampleFullCardiacCycleCurves(heartRateBpm, 96);
    const W = 280;
    const H = 64;
    const toPath = (getter: (pt: (typeof samples)[number]) => number, minV: number, maxV: number) =>
      samples
        .map((pt, i) => {
          const x = ((i / (samples.length - 1)) * W).toFixed(1);
          const norm = (getter(pt) - minV) / (maxV - minV);
          const y = (H - Math.max(0, Math.min(1, norm)) * (H - 8) - 4).toFixed(1);
          return `${i === 0 ? 'M' : 'L'}${x},${y}`;
        })
        .join(' ');

    return {
      W,
      H,
      lvPressurePath: toPath((p) => p.lvPressure, 0, 140),
      aorticPressurePath: toPath((p) => p.aorticPressure, 0, 140),
      laPressurePath: toPath((p) => p.laPressure, 0, 140),
      ecgPath: toPath((p) => p.ecgMv, -0.45, 1.45)
    };
  }, [isCardiacRuntime, heartRateBpm]);

  const handleScrub = (nextNorm: number) => {
    setIsPlaying(false);
    setSeekPhaseNorm(nextNorm);
    setSeekVersion((v) => v + 1);
  };

  const handleSelectCameraPreset = (preset: CardiacCameraPreset) => {
    setCameraPreset(preset);
    setCameraPresetVersion((v) => v + 1);
    if (preset === 'cutaway' || preset === 'valves') {
      setCutawayMode(true);
    } else if (preset === 'anterior' || preset === 'posterior') {
      setCutawayMode(false);
    }
  };

  const handleReset = () => {
    setHeartRateBpm(72);
    setPlaybackSpeed(1.0);
    setSeekPhaseNorm(0);
    setSeekVersion((v) => v + 1);
    setCameraPreset('anterior');
    setResetCameraVersion((v) => v + 1);
    setIsPlaying(true);
  };

  const paramValues = useMemo(
    () => ({ heartRateBpm, playbackSpeed }),
    [heartRateBpm, playbackSpeed]
  );

  return (
    <div
      dir="ltr"
      className="fixed inset-0 z-[130] flex flex-col bg-[#071318] text-slate-100 overflow-hidden"
    >
      {/* Top Bar — clean UMEDT 2-button header */}
      <header className="shrink-0 z-20 flex items-center justify-between gap-2 px-3 py-2.5 bg-[#091920] border-b border-emerald-900/60">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 flex items-center justify-center transition-colors"
            title="Close and return to Maps"
          >
            <X className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setToolsDrawerOpen((v) => !v)}
            className="h-8 px-2.5 rounded-xl bg-slate-800 hover:bg-emerald-900/50 text-slate-100 border border-emerald-700/50 text-[11px] font-extrabold flex items-center gap-1.5 transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
            <span>Tools</span>
          </button>
        </div>

        <div className="min-w-0 flex-1 text-left">
          <div className="flex items-center justify-start gap-1.5">
            <span
              className={`shrink-0 px-2 py-0.5 rounded-lg text-[10px] font-black border ${
                manifest.classification === 'validated_simulation'
                  ? 'bg-emerald-950 text-emerald-300 border-emerald-600/50'
                  : 'bg-sky-950 text-sky-300 border-sky-600/50'
              }`}
            >
              {manifest.classification === 'validated_simulation'
                ? 'Validated Simulation'
                : 'Educational Model'}
            </span>
            <h2 dir="auto" className="text-xs sm:text-sm font-black truncate text-white">
              {manifest.title || manifest.titleAr}
            </h2>
          </div>
          <p className="text-[10px] text-slate-400 truncate mt-0.5">
            {isCardiacRuntime
              ? `${cardiacState.phaseLabelEn} • Drag to rotate • Tap any anatomical structure`
              : 'Runs 100% offline locally • Tap any structure to view details & terms'}
          </p>
        </div>
      </header>

      {/* Main 3D Viewport */}
      <div className="relative flex-1 min-h-0">
        {isThreeRuntime ? (
          <CardiacCycleThreeCanvas
            runtime={manifest.runtime}
            glbBytes={glbBytes}
            structures={manifest.structures}
            isPlaying={isPlaying}
            heartRateBpm={heartRateBpm}
            playbackSpeed={playbackSpeed}
            seekPhaseNorm={seekPhaseNorm}
            seekVersion={seekVersion}
            cutawayMode={cutawayMode}
            showLabels={showLabels}
            soundEnabled={soundEnabled}
            qualityTier={qualityTier}
            selectedStructureId={selectedStructureId}
            cameraPreset={cameraPreset}
            cameraPresetVersion={cameraPresetVersion}
            resetCameraVersion={resetCameraVersion}
            onSelectStructure={(id) => setSelectedStructureId(id)}
            onStateSample={(st) => setCardiacState(st)}
            onRendererInfo={setRendererInfo}
          />
        ) : (
          <SandboxedSimulationRunner
            manifest={manifest}
            assets={assets}
            isPlaying={isPlaying}
            qualityTier={qualityTier}
            paramValues={paramValues}
            resetVersion={resetCameraVersion}
            onSelectStructure={(id) => setSelectedStructureId(id)}
            onTelemetry={(phase, metrics) => setSandboxTelemetry({ phase, metrics })}
            onError={setSandboxError}
          />
        )}

        {/* Quick Camera Preset Strip (top-left, solid surface, zero backdrop-blur) */}
        {isCardiacRuntime && (
          <div className="absolute top-2.5 left-2.5 z-10 flex flex-wrap items-center gap-1 bg-[#091920]/95 border border-emerald-800/60 rounded-xl p-1 shadow-lg">
            <Camera className="w-3.5 h-3.5 text-emerald-400 mx-1 shrink-0" />
            {CAMERA_PRESET_BUTTONS.map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => handleSelectCameraPreset(btn.id)}
                className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition-colors ${
                  cameraPreset === btn.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                {btn.labelAr}
              </button>
            ))}
          </div>
        )}

        {/* Compact Top-Right Telemetry Strip (ECG + Wiggers Curves) */}
        {isCardiacRuntime && showWiggersStrip && wiggersSvg && (
          <div className="absolute top-2.5 right-2.5 z-10 w-[230px] sm:w-[290px] rounded-2xl border border-emerald-800/60 bg-[#091920]/95 p-2.5 shadow-xl pointer-events-auto">
            <div className="flex items-center justify-between gap-2 mb-1">
              <div className="flex items-center gap-1.5">
                <HeartPulse className="w-3.5 h-3.5 text-rose-400" />
                <span className="text-[11px] font-black text-white">
                  {cardiacState.heartRateBpm} BPM
                </span>
                <span className="text-[10px] font-bold text-emerald-400">
                  CO {cardiacState.cardiacOutputLMin} L/m
                </span>
              </div>
              <span className="text-[10px] font-bold text-amber-300">
                EF {cardiacState.ejectionFractionPct}%
              </span>
            </div>

            <div className="relative rounded-xl bg-[#050e12] border border-slate-800 p-1">
              <svg
                viewBox={`0 0 ${wiggersSvg.W} ${wiggersSvg.H}`}
                className="w-full h-14 block overflow-visible"
              >
                <path d={wiggersSvg.aorticPressurePath} fill="none" stroke="#f59e0b" strokeWidth="1.5" />
                <path d={wiggersSvg.lvPressurePath} fill="none" stroke="#fb7185" strokeWidth="1.8" />
                <path d={wiggersSvg.laPressurePath} fill="none" stroke="#38bdf8" strokeWidth="1.2" strokeDasharray="3 2" />
                <path d={wiggersSvg.ecgPath} fill="none" stroke="#10b981" strokeWidth="1.5" />
                <line
                  x1={cardiacState.phaseNorm * wiggersSvg.W}
                  y1={0}
                  x2={cardiacState.phaseNorm * wiggersSvg.W}
                  y2={wiggersSvg.H}
                  stroke="#ffffff"
                  strokeWidth="1.2"
                  strokeOpacity="0.85"
                />
              </svg>
            </div>

            <div className="grid grid-cols-4 gap-1 mt-1.5 text-center">
              <div className="rounded-lg bg-slate-900/90 px-1 py-1 border border-slate-800">
                <div className="text-[9px] text-rose-300 font-bold">LV</div>
                <div className="text-[10px] font-black text-white">
                  {Math.round(cardiacState.lvPressureMmHg)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-900/90 px-1 py-1 border border-slate-800">
                <div className="text-[9px] text-amber-300 font-bold">Aorta</div>
                <div className="text-[10px] font-black text-white">
                  {Math.round(cardiacState.aorticPressureMmHg)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-900/90 px-1 py-1 border border-slate-800">
                <div className="text-[9px] text-sky-300 font-bold">Vol</div>
                <div className="text-[10px] font-black text-white">
                  {Math.round(cardiacState.lvVolumeMl)}mL
                </div>
              </div>
              <div className="rounded-lg bg-slate-900/90 px-1 py-1 border border-slate-800">
                <div className="text-[9px] text-emerald-300 font-bold">ECG</div>
                <div className="text-[10px] font-black text-white">
                  {cardiacState.ecgMv.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-1 mt-1.5 text-[9px] font-bold">
              <span
                className={`px-1.5 py-0.5 rounded border ${
                  cardiacState.mitralOpen > 0.25
                    ? 'bg-emerald-900/80 text-emerald-200 border-emerald-500/60'
                    : 'bg-slate-900 text-slate-400 border-slate-800'
                }`}
              >
                AV: {cardiacState.mitralOpen > 0.25 ? 'Open' : 'Closed'}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded border ${
                  cardiacState.aorticOpen > 0.25
                    ? 'bg-amber-900/80 text-amber-200 border-amber-500/60'
                    : 'bg-slate-900 text-slate-400 border-slate-800'
                }`}
              >
                SL: {cardiacState.aorticOpen > 0.25 ? 'Open' : 'Closed'}
              </span>
              <span className="text-slate-300">
                {cardiacState.s1Intensity > 0.45
                  ? 'S1 (Lub)'
                  : cardiacState.s2Intensity > 0.45
                    ? 'S2 (Dub)'
                    : `SV ${cardiacState.strokeVolumeMl}mL`}
              </span>
            </div>
          </div>
        )}

        {!isThreeRuntime && Object.keys(sandboxTelemetry.metrics).length > 0 && (
          <div className="absolute top-2.5 right-2.5 z-10 max-w-xs rounded-2xl border border-emerald-800/60 bg-[#091920]/95 p-2.5 text-[11px]">
            {sandboxTelemetry.phase && (
              <div className="font-black text-emerald-300 mb-1">{sandboxTelemetry.phase}</div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(sandboxTelemetry.metrics).map(([k, v]) => (
                <span
                  key={k}
                  className="px-2 py-0.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 font-bold"
                >
                  {k}: {String(v)}
                </span>
              ))}
            </div>
          </div>
        )}

        {sandboxError && (
          <div className="absolute top-2.5 left-2.5 z-20 max-w-xs rounded-xl bg-rose-950 border border-rose-500/60 px-3 py-2 text-[11px] font-bold text-rose-200">
            {sandboxError}
          </div>
        )}

        {/* In-Page Floating Tools Popup Card */}
        {toolsDrawerOpen && (
          <div
            onClick={() => setToolsDrawerOpen(false)}
            className="absolute inset-0 z-30 bg-black/45 backdrop-blur-xs flex items-start justify-start p-3"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              className="w-[min(92vw,330px)] max-h-[calc(100%-0.5rem)] rounded-2xl bg-[#0a1b22] border border-emerald-700/60 shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-800 shrink-0">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-emerald-400" />
                  <span className="text-xs font-black text-white">Simulation Tools & Info</span>
                </div>
                <button
                  type="button"
                  onClick={() => setToolsDrawerOpen(false)}
                  aria-label="Close"
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className="text-[11px] font-extrabold text-slate-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                  Display Quality
                </label>
                <div className="grid grid-cols-4 gap-1">
                  {(['auto', 'low', 'medium', 'high'] as SimulationQualityTier[]).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setQualityTier(tier)}
                      className={`py-1.5 rounded-xl font-bold text-[11px] border transition-colors ${
                        qualityTier === tier
                          ? 'bg-emerald-600 text-white border-emerald-400'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-emerald-500/50'
                      }`}
                    >
                      {tier === 'auto'
                        ? 'Auto'
                        : tier === 'low'
                          ? 'Low'
                          : tier === 'medium'
                            ? 'Medium'
                            : 'High'}
                    </button>
                  ))}
                </div>
                {rendererInfo && (
                  <p className="text-[10px] text-slate-400">
                    Engine: {rendererInfo.backend}
                    {rendererInfo.webGpuSupported ? ' • WebGPU Available' : ''}
                    {rendererInfo.softwareGl ? ' • Lightweight Graphics' : ''}
                  </p>
                )}
              </div>

              {isThreeRuntime && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCutawayMode((v) => !v)}
                    className={`px-2.5 py-2 rounded-xl font-bold text-[11px] border flex items-center justify-center gap-1.5 ${
                      cutawayMode
                        ? 'bg-emerald-600 text-white border-emerald-400'
                        : 'bg-slate-900 text-slate-300 border-slate-700'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Cutaway View
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowLabels((v) => !v)}
                    className={`px-2.5 py-2 rounded-xl font-bold text-[11px] border flex items-center justify-center gap-1.5 ${
                      showLabels
                        ? 'bg-emerald-600 text-white border-emerald-400'
                        : 'bg-slate-900 text-slate-300 border-slate-700'
                    }`}
                  >
                    <Tag className="w-3.5 h-3.5" />
                    Labels
                  </button>
                  <button
                    type="button"
                    onClick={() => setSoundEnabled((v) => !v)}
                    className={`px-2.5 py-2 rounded-xl font-bold text-[11px] border flex items-center justify-center gap-1.5 ${
                      soundEnabled
                        ? 'bg-emerald-600 text-white border-emerald-400'
                        : 'bg-slate-900 text-slate-300 border-slate-700'
                    }`}
                  >
                    {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                    S1/S2 Sounds
                  </button>
                  {isCardiacRuntime && (
                    <button
                      type="button"
                      onClick={() => setShowWiggersStrip((v) => !v)}
                      className={`px-2.5 py-2 rounded-xl font-bold text-[11px] border flex items-center justify-center gap-1.5 ${
                        showWiggersStrip
                          ? 'bg-emerald-600 text-white border-emerald-400'
                          : 'bg-slate-900 text-slate-300 border-slate-700'
                      }`}
                    >
                      <Activity className="w-3.5 h-3.5" />
                      ECG Chart
                    </button>
                  )}
                </div>
              )}

              {manifest.structures.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-extrabold text-slate-300 flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-emerald-400" />
                    Anatomical Structures ({manifest.structures.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {manifest.structures.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        dir="auto"
                        onClick={() => {
                          setSelectedStructureId(st.id);
                          setToolsDrawerOpen(false);
                        }}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors ${
                          selectedStructureId === st.id
                            ? 'bg-emerald-600 text-white border-emerald-400'
                            : 'bg-slate-900 text-slate-200 border-slate-700 hover:border-emerald-500/60'
                        }`}
                      >
                        {st.nameEn || st.nameAr || st.id}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-emerald-400 font-extrabold text-[11px]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Scientific Classification & Validation
                </div>
                <p dir="auto" className="text-[11px] text-slate-300 leading-relaxed">
                  {manifest.scientificValidationNote || manifest.summaryEn || manifest.summaryAr}
                </p>
                {manifest.equations && manifest.equations.length > 0 && (
                  <div className="space-y-1 pt-1 border-t border-slate-800">
                    {manifest.equations.map((eq, i) => (
                      <div
                        key={i}
                        dir="ltr"
                        className="font-mono text-[10px] text-emerald-300 bg-[#050e12] px-2 py-1 rounded-lg"
                      >
                        {eq}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {manifest.educationalObjectivesAr.length > 0 && (
                <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-3 space-y-1.5">
                  <div className="text-[11px] font-extrabold text-white flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-sky-400" />
                    Learning Objectives
                  </div>
                  <ul dir="auto" className="space-y-1 text-[11px] text-slate-300 list-disc pl-4">
                    {manifest.educationalObjectivesAr.map((obj, idx) => (
                      <li key={idx}>{obj}</li>
                    ))}
                  </ul>
                </div>
              )}

              {linkedTopic && onOpenLinkedTopic && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenLinkedTopic(linkedTopic.id);
                  }}
                  className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs flex items-center justify-center gap-1.5"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span dir="auto">Open Linked Topic: {linkedTopic.title}</span>
                </button>
              )}
              </div>
            </div>
          </div>
        )}

        {/* Selected Anatomical Structure & UMEDT Terminology Inspector Card */}
        {selectedStructure && (
          <div className="absolute bottom-20 left-3 right-3 sm:left-auto sm:right-3 sm:w-[360px] z-20 rounded-2xl border border-emerald-500/60 bg-[#091920] p-3.5 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div dir="auto" className="text-xs font-black text-white">
                  {selectedStructure.nameEn || selectedStructure.nameAr}
                </div>
                {selectedStructure.nameAr && selectedStructure.nameAr !== selectedStructure.nameEn && (
                  <div dir="auto" className="text-[11px] font-bold text-emerald-400">
                    {selectedStructure.nameAr}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedStructureId(null)}
                className="p-1 rounded-lg bg-slate-800 text-slate-300 hover:text-white shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <p dir="auto" className="text-[11px] text-slate-200 leading-relaxed mt-2">
              {selectedStructure.physiologicalRoleEn || selectedStructure.physiologicalRoleAr}
            </p>
            {selectedStructure.clinicalNoteAr && (
              <div dir="auto" className="mt-2 rounded-xl bg-emerald-950/60 border border-emerald-700/40 px-2.5 py-1.5 text-[10px] text-emerald-200">
                <strong>Clinical Note:</strong> {selectedStructure.clinicalNoteAr}
              </div>
            )}

            <div className="mt-2.5 pt-2 border-t border-slate-800">
              <div className="text-[10px] font-extrabold text-slate-400 mb-1.5 flex items-center gap-1">
                <BookOpen className="w-3 h-3 text-emerald-400" />
                Linked UMEDT Terms
              </div>
              {matchedTerms.length > 0 ? (
                <div className="space-y-1.5 max-h-28 overflow-y-auto">
                  {matchedTerms.map((term) => (
                    <button
                      key={term.id}
                      type="button"
                      onClick={() => onOpenTermDetail?.(term)}
                      className="w-full text-left rounded-xl bg-slate-900 hover:bg-emerald-950/60 border border-slate-700 hover:border-emerald-500/60 px-2.5 py-1.5 transition-colors flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-extrabold text-white truncate">
                          {term.term}
                        </div>
                        <div dir="auto" className="text-[10px] text-emerald-300 truncate">
                          {term.translation}
                        </div>
                      </div>
                      <span className="shrink-0 text-[10px] font-bold text-slate-400">
                        Details
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div dir="auto" className="text-[10px] text-slate-400">
                  {selectedStructure.physiologicalRoleEn}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Collapsible Bottom Control Dock */}
      <footer className="shrink-0 z-20 bg-[#091920] border-t border-emerald-900/60 px-3 py-2">
        <div className="max-w-4xl mx-auto space-y-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsPlaying((v) => !v)}
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 shrink-0"
              title="Reset simulation & camera"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            {isCardiacRuntime && (
              <div className="flex-1 flex items-center gap-2 min-w-0">
                <input
                  type="range"
                  min={0}
                  max={1000}
                  value={Math.round(cardiacState.phaseNorm * 1000)}
                  onChange={(e) => handleScrub(Number(e.target.value) / 1000)}
                  className="w-full accent-emerald-500 h-1.5 cursor-pointer"
                  aria-label="Cardiac cycle timeline"
                />
                <span className="text-[10px] font-mono text-emerald-300 shrink-0 w-9 text-right">
                  {Math.round(cardiacState.phaseNorm * 100)}%
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => setDockExpanded((v) => !v)}
              className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-bold flex items-center gap-1 shrink-0"
            >
              <span>Controls</span>
              {dockExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            </button>
          </div>

          {dockExpanded && isCardiacRuntime && (
            <div className="pt-2 border-t border-slate-800 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-900/90 border border-slate-800 px-3 py-2">
                  <div className="flex items-center justify-between text-[11px] font-bold mb-1">
                    <span className="text-slate-300">Heart Rate</span>
                    <span className="text-emerald-400 font-black">{heartRateBpm} BPM</span>
                  </div>
                  <input
                    type="range"
                    min={40}
                    max={180}
                    step={1}
                    value={heartRateBpm}
                    onChange={(e) => setHeartRateBpm(Number(e.target.value))}
                    className="w-full accent-rose-500 h-1.5 cursor-pointer"
                  />
                </div>

                <div className="rounded-xl bg-slate-900/90 border border-slate-800 px-3 py-2">
                  <div className="flex items-center justify-between text-[11px] font-bold mb-1">
                    <span className="text-slate-300">Playback Speed</span>
                    <span className="text-sky-400 font-black">{playbackSpeed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={2.0}
                    step={0.25}
                    value={playbackSpeed}
                    onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                    className="w-full accent-sky-500 h-1.5 cursor-pointer"
                  />
                </div>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {manifest.stages.map((st) => {
                  const isActive = cardiacState.phaseId === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      dir="auto"
                      onClick={() => handleScrub(st.startNorm + 0.01)}
                      className={`shrink-0 px-2.5 py-1 rounded-xl text-[10px] font-bold border transition-colors ${
                        isActive
                          ? 'bg-emerald-600 text-white border-emerald-400'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-emerald-500/60'
                      }`}
                    >
                      {(st.labelEn || st.labelAr || st.id).split('(')[0].trim()}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </footer>
    </div>
  );
};
