import React, { lazy, Suspense, useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ChevronLeft,
  ClipboardCheck,
  Download,
  GitFork,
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

export type PracticalSectionId = 'exams' | 'ecg' | 'mindmaps' | 'drugs' | 'whiteboard';

export interface PracticalSectionConfig {
  id: PracticalSectionId;
  titleAr: string;
  subtitleAr: string;
  icon: React.ComponentType<{ className?: string }>;
  iconBgClass: string;
  iconTextClass: string;
  borderHoverClass: string;
  badgeClass: string;
}

/**
 * Extensible Practical Hub registry.
 * Adding a new future practical tool only requires appending an entry here
 * and rendering its lazy component inside PracticalHubView.
 */
export const PRACTICAL_SECTIONS: ReadonlyArray<PracticalSectionConfig> = [
  {
    id: 'exams',
    titleAr: 'الاختبارات والمسابقات',
    subtitleAr: 'اختبارات، شرائح عملية، وأسئلة تفاعلية',
    icon: ClipboardCheck,
    iconBgClass: 'bg-emerald-500/15 dark:bg-emerald-500/20',
    iconTextClass: 'text-emerald-600 dark:text-emerald-400',
    borderHoverClass: 'hover:border-emerald-400/70 dark:hover:border-emerald-500/60',
    badgeClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
  },
  {
    id: 'ecg',
    titleAr: 'استوديو ECG',
    subtitleAr: 'تدريبات ديناميكية وفرجار قياس رقمي',
    icon: Activity,
    iconBgClass: 'bg-rose-500/15 dark:bg-rose-500/20',
    iconTextClass: 'text-rose-600 dark:text-rose-400',
    borderHoverClass: 'hover:border-rose-400/70 dark:hover:border-rose-500/60',
    badgeClass: 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
  },
  {
    id: 'mindmaps',
    titleAr: 'الخرائط الذهنية',
    subtitleAr: 'خرائط مفاهيم تفاعلية وملخصات بصرية',
    icon: GitFork,
    iconBgClass: 'bg-violet-500/15 dark:bg-violet-500/20',
    iconTextClass: 'text-violet-600 dark:text-violet-400',
    borderHoverClass: 'hover:border-violet-400/70 dark:hover:border-violet-500/60',
    badgeClass: 'bg-violet-500/12 text-violet-700 dark:text-violet-300'
  },
  {
    id: 'drugs',
    titleAr: 'الأدوية',
    subtitleAr: 'موسوعة الأدوية، التصنيف، والاستيراد',
    icon: Pill,
    iconBgClass: 'bg-sky-500/15 dark:bg-sky-500/20',
    iconTextClass: 'text-sky-600 dark:text-sky-400',
    borderHoverClass: 'hover:border-sky-400/70 dark:hover:border-sky-500/60',
    badgeClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300'
  },
  {
    id: 'whiteboard',
    titleAr: 'السبورة الطبية',
    subtitleAr: 'دفاتر رسم حر ومخططات توضيحية',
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
  const [activeSection, setActiveSection] = useState<PracticalSectionId | null>(initialSection);
  const [hubMenuOpen, setHubMenuOpen] = useState(false);
  const [drugsMenuOpen, setDrugsMenuOpen] = useState(false);
  const [showDrugPromptModal, setShowDrugPromptModal] = useState(false);
  const [innerSubPageOpen, setInnerSubPageOpen] = useState(false);

  const [counts, setCounts] = useState(() => ({
    exams: loadQuizQuestions(topics, terms).length,
    ecg: ECG_CONDITIONS.length,
    mindmaps: loadMindMaps().length,
    drugs: loadDrugs().length,
    whiteboard: loadMedicalDrawings().length
  }));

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

  // Refresh live counts when returning to hub or when storage updates
  useEffect(() => {
    const refreshCounts = () => {
      setCounts({
        exams: loadQuizQuestions(topics, terms).length,
        ecg: ECG_CONDITIONS.length,
        mindmaps: loadMindMaps().length,
        drugs: loadDrugs().length,
        whiteboard: loadMedicalDrawings().length
      });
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
  }, [activeSection]);

  // Android Hardware Back returns cleanly from any dedicated section page to the Practical Hub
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
        setActiveSection(null);
        setInnerSubPageOpen(false);
      }
    },
    BACK_PRIORITY.SUBPAGE
  );

  const closeSection = () => {
    setActiveSection(null);
    setInnerSubPageOpen(false);
    setDrugsMenuOpen(false);
  };

  // =========================================================================
  // DEDICATED SECTION PAGES (Each opens cleanly on its own page)
  // =========================================================================
  if (activeSection === 'ecg') {
    return (
      <Suspense fallback={<SectionLoadingFallback />}>
        <EcgStudioView
          onBack={closeSection}
          onOpenLibraryImport={onOpenLibraryImport}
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
          backLabel="القسم العملي"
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

  if (activeSection === 'exams') {
    return (
      <div className="space-y-2 pb-6">
        <header className="sticky top-0 z-20 -mx-3 sm:-mx-4 px-3 sm:px-4 py-2 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={closeSection}
              aria-label="العودة للقسم العملي"
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-4 h-4" />
            </div>
            <h1 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
              الاختبارات والمسابقات
            </h1>
          </div>
          <button
            type="button"
            onClick={onOpenLibraryImport}
            title="المكتبة والاستيراد والتصدير"
            aria-label="المكتبة والاستيراد والتصدير"
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            <Upload className="w-4 h-4" />
          </button>
        </header>
        <Suspense fallback={<SectionLoadingFallback />}>
          <ExamStudioView
            topics={topics}
            terms={terms}
            showToast={showToast}
            onSubPageOpenChange={setInnerSubPageOpen}
          />
        </Suspense>
      </div>
    );
  }

  if (activeSection === 'drugs') {
    return (
      <div className="space-y-2 pb-6">
        <header className="sticky top-0 z-20 -mx-3 sm:-mx-4 px-3 sm:px-4 py-2 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={closeSection}
              aria-label="العودة للقسم العملي"
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
            <div className="w-8 h-8 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Pill className="w-4 h-4" />
            </div>
            <h1 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
              الأدوية
            </h1>
          </div>

          {/* Icon-First Popup Action Menu for Drugs */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setDrugsMenuOpen((v) => !v)}
              aria-label="خيارات الأدوية"
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            {drugsMenuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setDrugsMenuOpen(false)} />
                <div className="absolute left-0 top-11 z-40 w-52 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-1.5 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setDrugsMenuOpen(false);
                      setShowDrugPromptModal(true);
                    }}
                    className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                  >
                    <Wand2 className="w-4 h-4 text-violet-500 shrink-0" />
                    <span>بناء برومبت توليد أدوية</span>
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
                    <span>استيراد أدوية (JSON / ZIP)</span>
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
                    <span>بوابة التصدير الشاملة</span>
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
      <div className="space-y-2 pb-6">
        <header className="sticky top-0 z-20 -mx-3 sm:-mx-4 px-3 sm:px-4 py-2 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={closeSection}
              aria-label="العودة للقسم العملي"
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <PenTool className="w-4 h-4" />
            </div>
            <h1 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
              السبورة الطبية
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
  // MAIN PRACTICAL HUB DASHBOARD (Extensible Card Grid + Icon-First Header)
  // =========================================================================
  const getCountLabel = (id: PracticalSectionId): string => {
    switch (id) {
      case 'exams':
        return `${counts.exams.toLocaleString()} سؤال`;
      case 'ecg':
        return `${counts.ecg} نمط ديناميكي`;
      case 'mindmaps':
        return `${counts.mindmaps.toLocaleString()} خريطة`;
      case 'drugs':
        return `${counts.drugs.toLocaleString()} دواء`;
      case 'whiteboard':
        return `${counts.whiteboard.toLocaleString()} دفتر`;
    }
  };

  return (
    <div className="space-y-4 pb-8">
      {/* Sleek Icon-First Hub Header */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-teal-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 shadow-xs">
            <Stethoscope className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-black text-slate-900 dark:text-white tracking-tight truncate">
              القسم العملي
            </h1>
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
              أدوات التدريب والاختبارات والتطبيق الطبي
            </p>
          </div>
        </div>

        {/* Unified Quick-Actions Popup Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setHubMenuOpen((v) => !v)}
            aria-label="خيارات القسم العملي"
            className="w-9 h-9 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shadow-xs hover:border-emerald-400/60 transition-colors"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {hubMenuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setHubMenuOpen(false)} />
              <div className="absolute left-0 top-11 z-40 w-56 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-1.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setHubMenuOpen(false);
                    onOpenLibraryImport();
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <Upload className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>الاستيراد والتصدير الشامل</span>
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
                  <span>مولّد برومبتات الأدوية</span>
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
                  <span>بدء تدريب ECG سريع</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Extensible Practical Sections Grid */}
      <div className="grid grid-cols-2 gap-3">
        {PRACTICAL_SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const isFeatured = sec.id === 'exams' || sec.id === 'ecg';
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => setActiveSection(sec.id)}
              className={`group text-right rounded-2xl bg-white dark:bg-slate-900/95 border border-slate-200/85 dark:border-slate-800 p-3.5 shadow-xs hover:shadow-md transition-all active:scale-[0.985] flex flex-col justify-between gap-3 ${sec.borderHoverClass} ${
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
                    {sec.titleAr}
                  </h2>
                  <ChevronLeft className="w-4 h-4 text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-200 shrink-0 transition-transform group-hover:-translate-x-0.5" />
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-snug">
                  {sec.subtitleAr}
                </p>
              </div>
            </button>
          );
        })}

        {/* Extensible Future Slot Card */}
        <button
          type="button"
          onClick={() =>
            showToast('البنية قابلة للتوسع؛ يمكن إضافة أقسام عملية جديدة بسهولة مستقبلاً', 'info')
          }
          className="text-right rounded-2xl border border-dashed border-slate-300/90 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-900/40 p-3.5 min-h-[124px] flex flex-col justify-between gap-3 hover:border-emerald-400/60 transition-colors"
        >
          <div className="w-11 h-11 rounded-2xl bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center">
            <Plus className="w-5 h-5" />
          </div>
          <div className="space-y-0.5">
            <h2 className="text-xs font-extrabold text-slate-600 dark:text-slate-300">
              أقسام مستقبلية
            </h2>
            <p className="text-[10px] text-slate-400 dark:text-slate-500 leading-snug">
              جاهز لإضافة مختبرات وأدوات سريرية جديدة
            </p>
          </div>
        </button>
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
