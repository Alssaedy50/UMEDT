import React, { lazy, Suspense, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  GitFork,
  GraduationCap,
  Layers,
  MoreVertical,
  PenTool,
  Pill,
  Plus,
  Stethoscope,
  Upload,
  Wand2
} from 'lucide-react';
import type { DictionaryTerm, TopicArticle } from '../types/lexicon';
import type { MindMapDocument } from '../types/mindMap';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import { loadDrugs, DRUGS_UPDATED_EVENT } from '../services/drugStorageService';
import { loadMindMaps, MIND_MAPS_UPDATED_EVENT } from '../services/mindMapStorageService';
import { loadMedicalDrawings, MEDICAL_DRAWINGS_UPDATED_EVENT } from '../services/medicalDrawingService';
import { loadQuizQuestions } from '../services/quizEngineService';
import { ECG_CONDITIONS } from '../services/ecgGeneratorService';

const ExamStudioView = lazy(() =>
  import('./ExamStudioView').then((m) => ({ default: m.ExamStudioView }))
);
const MindMapStudioModal = lazy(() =>
  import('./MindMapStudioModal').then((m) => ({ default: m.MindMapStudioModal }))
);
const DrugsDictionaryView = lazy(() =>
  import('./DrugsDictionaryView').then((m) => ({ default: m.DrugsDictionaryView }))
);
const MedicalDrawingSection = lazy(() =>
  import('./MedicalDrawingSection').then((m) => ({ default: m.MedicalDrawingSection }))
);
const EcgStudioView = lazy(() =>
  import('./EcgStudioView').then((m) => ({ default: m.EcgStudioView }))
);
const DrugPromptGeneratorModal = lazy(() =>
  import('./DrugPromptGeneratorModal').then((m) => ({ default: m.DrugPromptGeneratorModal }))
);

export type PracticalSectionId = 'training' | 'slides' | 'exams' | 'ecg' | 'mindmaps' | 'drugs' | 'whiteboard';

export interface PracticalSectionConfig {
  id: PracticalSectionId;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  iconBgClass: string;
  iconTextClass: string;
  borderHoverClass: string;
  badgeClass: string;
}

/**
 * Extensible Practical Lab registry.
 * Adding any future practical module only requires appending an entry here
 * and rendering its lazy view below.
 */
export const PRACTICAL_SECTIONS: ReadonlyArray<PracticalSectionConfig> = [
  {
    id: 'training',
    title: 'Lab Trainers',
    subtitle: 'Step-by-step lab trainers: ECG 7-Step Coach & Practical Slides',
    icon: GraduationCap,
    iconBgClass: 'bg-rose-500/15 dark:bg-rose-500/20',
    iconTextClass: 'text-rose-600 dark:text-rose-400',
    borderHoverClass: 'hover:border-rose-400/70 dark:hover:border-rose-500/60',
    badgeClass: 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
  },
  {
    id: 'exams',
    title: 'Exams & Quizzes',
    subtitle: 'Theoretical question banks: MCQ, T/F, Matching & Fill-in',
    icon: ClipboardCheck,
    iconBgClass: 'bg-emerald-500/15 dark:bg-emerald-500/20',
    iconTextClass: 'text-emerald-600 dark:text-emerald-400',
    borderHoverClass: 'hover:border-emerald-400/70 dark:hover:border-emerald-500/60',
    badgeClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
  },
  {
    id: 'mindmaps',
    title: 'Mind Maps',
    subtitle: 'Interactive concept maps & visual summaries',
    icon: GitFork,
    iconBgClass: 'bg-violet-500/15 dark:bg-violet-500/20',
    iconTextClass: 'text-violet-600 dark:text-violet-400',
    borderHoverClass: 'hover:border-violet-400/70 dark:hover:border-violet-500/60',
    badgeClass: 'bg-violet-500/12 text-violet-700 dark:text-violet-300'
  },
  {
    id: 'drugs',
    title: 'Drugs',
    subtitle: 'Pharmacology index, study groups & import',
    icon: Pill,
    iconBgClass: 'bg-sky-500/15 dark:bg-sky-500/20',
    iconTextClass: 'text-sky-600 dark:text-sky-400',
    borderHoverClass: 'hover:border-sky-400/70 dark:hover:border-sky-500/60',
    badgeClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300'
  },
  {
    id: 'whiteboard',
    title: 'Whiteboard',
    subtitle: 'Medical drawing notebooks & freehand canvas',
    icon: PenTool,
    iconBgClass: 'bg-amber-500/15 dark:bg-amber-500/20',
    iconTextClass: 'text-amber-600 dark:text-amber-400',
    borderHoverClass: 'hover:border-amber-400/70 dark:hover:border-amber-500/60',
    badgeClass: 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
  }
];

interface PracticalHubViewProps {
  topics: TopicArticle[];
  terms: DictionaryTerm[];
  initialSection?: PracticalSectionId | null;
  onInitialSectionConsumed?: () => void;
  initialMindMapTopic?: TopicArticle | null;
  initialSelectedDrugId?: string | null;
  onInitialDrugConsumed?: () => void;
  onOpenTopic: (topicId: string) => void;
  onOpenTermDetail: (term: DictionaryTerm) => void;
  onEmbedMapInTopic?: (topic: TopicArticle, mindMap: MindMapDocument) => void;
  onToggleDrugTopicLink?: (drugId: string, topicId: string) => void;
  onTriggerTTS: (text: string, key: string) => void;
  speakingKey: string | null;
  onCopyToClipboard: (text: string, id: string) => void;
  copiedId: string | null;
  onOpenLibraryImport: () => void;
  onOpenDrugImport: () => void;
  onSubPageOpenChange?: (isOpen: boolean) => void;
  showToast: (message: string, tone?: 'success' | 'info') => void;
}

const SectionLoadingFallback: React.FC = () => (
  <div className="py-16 flex items-center justify-center">
    <div className="w-7 h-7 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
  </div>
);

export const PracticalHubView: React.FC<PracticalHubViewProps> = ({
  topics,
  terms,
  initialSection = null,
  onInitialSectionConsumed,
  initialMindMapTopic = null,
  initialSelectedDrugId = null,
  onInitialDrugConsumed,
  onOpenTopic,
  onOpenTermDetail,
  onEmbedMapInTopic,
  onToggleDrugTopicLink,
  onTriggerTTS,
  speakingKey,
  onCopyToClipboard,
  copiedId,
  onOpenLibraryImport,
  onOpenDrugImport,
  onSubPageOpenChange,
  showToast
}) => {
  const LAST_PRACTICAL_SECTION_KEY = 'umed_last_practical_section_v1';
  const VALID_PRACTICAL_SECTIONS: PracticalSectionId[] = ['training', 'slides', 'exams', 'ecg', 'mindmaps', 'drugs', 'whiteboard'];
  const [activeSection, setActiveSection] = useState<PracticalSectionId | null>(() => {
    if (initialSection) return initialSection;
    if (typeof window === 'undefined') return null;
    try {
      const saved = window.localStorage.getItem(LAST_PRACTICAL_SECTION_KEY) as PracticalSectionId | null;
      if (saved && VALID_PRACTICAL_SECTIONS.includes(saved)) return saved;
    } catch {
      // ignore storage read error
    }
    return null;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (activeSection) {
        window.localStorage.setItem(LAST_PRACTICAL_SECTION_KEY, activeSection);
      } else {
        window.localStorage.removeItem(LAST_PRACTICAL_SECTION_KEY);
      }
    } catch {
      // ignore storage write error
    }
  }, [activeSection]);

  // Silent idle preload of core practical tools so opening them feels instant
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void import('./EcgStudioView');
      void import('./DrugsDictionaryView');
      void import('./ExamStudioView');
    }, 700);
    return () => window.clearTimeout(timer);
  }, []);
  const [hubMenuOpen, setHubMenuOpen] = useState(false);
  const [drugsMenuOpen, setDrugsMenuOpen] = useState(false);
  const [showDrugPromptModal, setShowDrugPromptModal] = useState(false);
  const [innerSubPageOpen, setInnerSubPageOpen] = useState(false);
  const [returnToTraining, setReturnToTraining] = useState(false);

  const computeCounts = () => {
    const allQs = loadQuizQuestions(topics, terms);
    const slidesCount = allQs.filter((q) => Boolean(q.imageUrl?.trim())).length;
    const theoreticalCount = allQs.length - slidesCount;
    return {
      training: 2,
      slides: slidesCount,
      exams: theoreticalCount,
      ecg: ECG_CONDITIONS.length,
      mindmaps: loadMindMaps().length,
      drugs: loadDrugs().length,
      whiteboard: loadMedicalDrawings().length
    };
  };

  const [counts, setCounts] = useState(computeCounts);

  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
      onInitialSectionConsumed?.();
    }
  }, [initialSection, onInitialSectionConsumed]);

  useEffect(() => {
    onSubPageOpenChange?.(activeSection !== null || innerSubPageOpen);
    return () => {
      onSubPageOpenChange?.(false);
    };
  }, [activeSection, innerSubPageOpen, onSubPageOpenChange]);

  useEffect(() => {
    const refreshCounts = () => {
      setCounts(computeCounts());
    };
    refreshCounts();
    window.addEventListener(DRUGS_UPDATED_EVENT, refreshCounts);
    window.addEventListener(MIND_MAPS_UPDATED_EVENT, refreshCounts);
    window.addEventListener(MEDICAL_DRAWINGS_UPDATED_EVENT, refreshCounts);
    return () => {
      window.removeEventListener(DRUGS_UPDATED_EVENT, refreshCounts);
      window.removeEventListener(MIND_MAPS_UPDATED_EVENT, refreshCounts);
      window.removeEventListener(MEDICAL_DRAWINGS_UPDATED_EVENT, refreshCounts);
    };
  }, [activeSection, topics, terms]);

  useAndroidBackHandler(
    activeSection !== null || hubMenuOpen || drugsMenuOpen || showDrugPromptModal,
    () => {
      if (showDrugPromptModal) {
        setShowDrugPromptModal(false);
        return;
      }
      if (hubMenuOpen || drugsMenuOpen) {
        setHubMenuOpen(false);
        setDrugsMenuOpen(false);
        return;
      }
      if (activeSection !== null) {
        if ((activeSection === 'ecg' || activeSection === 'slides') && returnToTraining) {
          setReturnToTraining(false);
          setActiveSection('training');
          setInnerSubPageOpen(false);
          return;
        }
        setActiveSection(null);
        setInnerSubPageOpen(false);
      }
    },
    BACK_PRIORITY.SUBPAGE
  );

  const closeSection = () => {
    if ((activeSection === 'ecg' || activeSection === 'slides') && returnToTraining) {
      setReturnToTraining(false);
      setActiveSection('training');
      setInnerSubPageOpen(false);
      return;
    }
    setReturnToTraining(false);
    setActiveSection(null);
    setInnerSubPageOpen(false);
    setDrugsMenuOpen(false);
  };

  // =========================================================================
  // DEDICATED SECTION PAGES
  // =========================================================================
  if (activeSection === 'training') {
    return (
      <div dir="ltr" className="space-y-4 pb-8">
        <header className="sticky top-0 z-20 -mx-3 sm:-mx-4 px-3 sm:px-4 py-2 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={closeSection}
              aria-label="Back to Practical Lab"
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <GraduationCap className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                Practical Training
              </h1>
              <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                Guided step-by-step clinical &amp; lab exam trainers
              </p>
            </div>
          </div>
        </header>

        <div className="space-y-3">
          {/* Module 1: ECG Systematic 7-Step Trainer */}
          <button
            type="button"
            onClick={() => {
              setReturnToTraining(true);
              setActiveSection('ecg');
            }}
            className="w-full group text-left rounded-2xl bg-white dark:bg-slate-900/95 border border-rose-200/80 dark:border-rose-900/50 p-4 shadow-xs hover:shadow-md hover:border-rose-400/70 transition-all active:scale-[0.99] space-y-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <Activity className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-black text-slate-900 dark:text-white truncate">
                      ECG Systematic Trainer
                    </h2>
                    <span className="px-2 py-0.5 rounded-md bg-rose-500/12 text-rose-700 dark:text-rose-300 text-[10px] font-extrabold shrink-0">
                      7-Step Coach
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                    Guided doctor&apos;s reading steps, exam grading sheet, calipers, 24 patterns &amp; photo scanner
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-rose-500 shrink-0 mt-1" />
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="px-2 py-0.5 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
                Guided Coach + Exam Mode
              </span>
              <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
                {counts.ecg} Clinical Patterns + Lab Bank
              </span>
            </div>
          </button>

          {/* Module 2: Practical Slides & Image Spotters */}
          <button
            type="button"
            onClick={() => {
              setReturnToTraining(true);
              setActiveSection('slides');
            }}
            className="w-full group text-left rounded-2xl bg-white dark:bg-slate-900/95 border border-slate-200/85 dark:border-slate-800 p-4 shadow-xs hover:shadow-md hover:border-indigo-400/70 transition-all active:scale-[0.99] space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Layers className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-black text-slate-900 dark:text-white truncate">
                      Practical Slides &amp; Spotters
                    </h2>
                    <span className="px-2 py-0.5 rounded-md bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 text-[10px] font-extrabold shrink-0">
                      {counts.slides} slides
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                    Image occlusion masking, clinical spotter identification &amp; practical slide banks
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-500 shrink-0 mt-1" />
            </div>
          </button>

          {/* Extensible Future Practical Trainers Slot */}
          <div className="rounded-2xl border border-dashed border-slate-300/90 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-900/40 p-3.5 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0">
              <Plus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs font-extrabold text-slate-600 dark:text-slate-300">
                Extensible Practical Topics
              </h3>
              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                Ready for additional practical modules (Radiology, ABG/Labs, OSCE checklists)
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (activeSection === 'ecg') {
    return (
      <Suspense fallback={<SectionLoadingFallback />}>
        <EcgStudioView
          onBack={closeSection}
          onOpenLibraryImport={onOpenLibraryImport}
          initialDrillMode="guided_steps"
          showToast={showToast}
        />
      </Suspense>
    );
  }

  if (activeSection === 'mindmaps') {
    return (
      <Suspense fallback={<SectionLoadingFallback />}>
        <MindMapStudioModal
          isOpen={true}
          isStandalonePage={true}
          backLabel="Lab"
          onClose={closeSection}
          topics={topics}
          terms={terms}
          initialTopic={initialMindMapTopic}
          onOpenTermDetail={onOpenTermDetail}
          onOpenLinkedTopic={onOpenTopic}
          onEmbedMapInTopic={onEmbedMapInTopic}
          onSubPageOpenChange={setInnerSubPageOpen}
          showToast={(msg) => showToast(msg)}
        />
      </Suspense>
    );
  }

  if (activeSection === 'slides') {
    return (
      <div dir="ltr" className="space-y-2 pb-6">
        <header className="sticky top-0 z-20 -mx-3 sm:-mx-4 px-3 sm:px-4 py-2 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={closeSection}
              aria-label="Back to Practical Training"
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="w-8 h-8 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <h1 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
              Practical Slides
            </h1>
          </div>
          <button
            type="button"
            onClick={onOpenLibraryImport}
            title="Import / Export Library"
            aria-label="Import and Export"
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            <Upload className="w-4 h-4" />
          </button>
        </header>
        <Suspense fallback={<SectionLoadingFallback />}>
          <ExamStudioView
            topics={topics}
            terms={terms}
            scope="practical_slides"
            showToast={showToast}
            onSubPageOpenChange={setInnerSubPageOpen}
          />
        </Suspense>
      </div>
    );
  }

  if (activeSection === 'exams') {
    return (
      <div dir="ltr" className="space-y-2 pb-6">
        <header className="sticky top-0 z-20 -mx-3 sm:-mx-4 px-3 sm:px-4 py-2 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={closeSection}
              aria-label="Back to Practical Lab"
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-4 h-4" />
            </div>
            <h1 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
              Exams & Quizzes
            </h1>
          </div>
          <button
            type="button"
            onClick={onOpenLibraryImport}
            title="Import / Export Library"
            aria-label="Import and Export"
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            <Upload className="w-4 h-4" />
          </button>
        </header>
        <Suspense fallback={<SectionLoadingFallback />}>
          <ExamStudioView
            topics={topics}
            terms={terms}
            scope="theoretical"
            showToast={showToast}
            onSubPageOpenChange={setInnerSubPageOpen}
          />
        </Suspense>
      </div>
    );
  }

  if (activeSection === 'drugs') {
    return (
      <div dir="ltr" className="space-y-2 pb-6">
        <header className="sticky top-0 z-20 -mx-3 sm:-mx-4 px-3 sm:px-4 py-2 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={closeSection}
              aria-label="Back to Practical Lab"
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="w-8 h-8 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Pill className="w-4 h-4" />
            </div>
            <h1 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
              Drugs
            </h1>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setDrugsMenuOpen((v) => !v)}
              aria-label="Drugs options"
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            {drugsMenuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setDrugsMenuOpen(false)} />
                <div className="absolute right-0 top-11 z-40 w-52 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-1.5 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setDrugsMenuOpen(false);
                      setShowDrugPromptModal(true);
                    }}
                    className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                  >
                    <Wand2 className="w-4 h-4 text-violet-500 shrink-0" />
                    <span>Drug Prompt Builder</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrugsMenuOpen(false);
                      onOpenDrugImport();
                    }}
                    className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                  >
                    <Upload className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>Import Drugs (JSON/ZIP)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrugsMenuOpen(false);
                      onOpenLibraryImport();
                    }}
                    className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                  >
                    <Download className="w-4 h-4 text-sky-500 shrink-0" />
                    <span>Export Center</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </header>

        <Suspense fallback={<SectionLoadingFallback />}>
          <DrugsDictionaryView
            topics={topics}
            initialSelectedDrugId={initialSelectedDrugId}
            onInitialDrugConsumed={onInitialDrugConsumed}
            onOpenTopic={onOpenTopic}
            onToggleDrugTopicLink={onToggleDrugTopicLink}
            onTriggerTTS={onTriggerTTS}
            speakingKey={speakingKey}
            onCopyToClipboard={onCopyToClipboard}
            copiedId={copiedId}
            onOpenDrugImport={onOpenDrugImport}
            onSubPageOpenChange={setInnerSubPageOpen}
            showToast={showToast}
          />
        </Suspense>

        {showDrugPromptModal && (
          <Suspense fallback={null}>
            <DrugPromptGeneratorModal
              isOpen={showDrugPromptModal}
              onClose={() => setShowDrugPromptModal(false)}
              onOpenDrugImport={() => {
                setShowDrugPromptModal(false);
                onOpenDrugImport();
              }}
              showToast={showToast}
            />
          </Suspense>
        )}
      </div>
    );
  }

  if (activeSection === 'whiteboard') {
    return (
      <div dir="ltr" className="space-y-2 pb-6">
        <header className="sticky top-0 z-20 -mx-3 sm:-mx-4 px-3 sm:px-4 py-2 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={closeSection}
              aria-label="Back to Practical Lab"
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <PenTool className="w-4 h-4" />
            </div>
            <h1 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
              Whiteboard
            </h1>
          </div>
        </header>
        <Suspense fallback={<SectionLoadingFallback />}>
          <MedicalDrawingSection
            topics={topics}
            onCloseDrawing={closeSection}
            showToast={(msg) => showToast(msg)}
          />
        </Suspense>
      </div>
    );
  }

  // =========================================================================
  // MAIN PRACTICAL LAB DASHBOARD
  // =========================================================================
  const getCountLabel = (id: PracticalSectionId): string => {
    switch (id) {
      case 'training':
        return `${counts.training} ${counts.training === 1 ? 'trainer' : 'trainers'}`;
      case 'slides':
        return `${counts.slides} ${counts.slides === 1 ? 'slide' : 'slides'}`;
      case 'exams':
        return `${counts.exams.toLocaleString()} Qs`;
      case 'ecg':
        return `${counts.ecg} ${counts.ecg === 1 ? 'pattern' : 'patterns'}`;
      case 'mindmaps':
        return `${counts.mindmaps.toLocaleString()} ${counts.mindmaps === 1 ? 'map' : 'maps'}`;
      case 'drugs':
        return `${counts.drugs.toLocaleString()} ${counts.drugs === 1 ? 'drug' : 'drugs'}`;
      case 'whiteboard':
        return `${counts.whiteboard.toLocaleString()} ${counts.whiteboard === 1 ? 'board' : 'boards'}`;
    }
  };

  return (
    <div dir="ltr" className="space-y-4 pb-8">
      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-teal-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 shadow-xs">
            <Stethoscope className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-black text-slate-900 dark:text-white tracking-tight truncate">
              Practical Lab
            </h1>
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
              Clinical training, testing & visual study tools
            </p>
          </div>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setHubMenuOpen((v) => !v)}
            aria-label="Practical Lab options"
            className="w-9 h-9 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shadow-xs hover:border-emerald-400/60 transition-colors"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {hubMenuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setHubMenuOpen(false)} />
              <div className="absolute right-0 top-11 z-40 w-56 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-1.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setHubMenuOpen(false);
                    onOpenLibraryImport();
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <Upload className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>Unified Import / Export</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHubMenuOpen(false);
                    setShowDrugPromptModal(true);
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <Wand2 className="w-4 h-4 text-violet-500 shrink-0" />
                  <span>Drug Prompt Builder</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHubMenuOpen(false);
                    setActiveSection('ecg');
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <Activity className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>Quick 12-Lead ECG Drill</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Extensible Practical Modules Grid */}
      <div className="grid grid-cols-2 gap-3">
        {PRACTICAL_SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const isFeatured = sec.id === 'training' || sec.id === 'exams';
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => setActiveSection(sec.id)}
              className={`group text-left rounded-2xl bg-white dark:bg-slate-900/95 border border-slate-200/85 dark:border-slate-800 p-3.5 shadow-xs hover:shadow-md transition-all active:scale-[0.985] flex flex-col justify-between gap-3 ${sec.borderHoverClass} ${
                isFeatured ? 'min-h-[132px]' : 'min-h-[124px]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${sec.iconBgClass} ${sec.iconTextClass}`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold leading-tight ${sec.badgeClass}`}
                >
                  {getCountLabel(sec.id)}
                </span>
              </div>

              <div className="space-y-0.5">
                <div className="flex items-center justify-between gap-1">
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                    {sec.title}
                  </h2>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-200 shrink-0 transition-transform group-hover:translate-x-0.5" />
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-snug">
                  {sec.subtitle}
                </p>
              </div>
            </button>
          );
        })}

      </div>

      {showDrugPromptModal && (
        <Suspense fallback={null}>
          <DrugPromptGeneratorModal
            isOpen={showDrugPromptModal}
            onClose={() => setShowDrugPromptModal(false)}
            onOpenDrugImport={() => {
              setShowDrugPromptModal(false);
              onOpenDrugImport();
            }}
            showToast={showToast}
          />
        </Suspense>
      )}
    </div>
  );
};
