import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Star,
  Volume2,
  ShieldAlert,
  Activity,
  FlaskConical,
  Stethoscope,
  ClipboardList,
  AlertTriangle,
  Zap,
  Users,
  Skull,
  Eye,
  BookOpen,
  Image as ImageIcon,
  Table2,
  ScanBarcode,
  Copy,
  Check,
  Plus,
  Trash2,
  FileCheck2,
  X,
  StickyNote,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  Share2,
  FileText,
  Send,
  Download,
  GitBranch,
  GraduationCap,
  ChevronDown,
  ChevronUp,
  Info,
  ListTree,
  Link2,
  ExternalLink,
  Layers,
  Globe,
  SlidersHorizontal
} from 'lucide-react';
import type { DrugMediaAsset, DrugRecord } from '../types/drug';
import type { TopicArticle } from '../types/lexicon';
import { resolveLinkedTopicsForDrug } from '../services/pharmacologyLinkService';
import {
  attachMediaToDrug,
  getDrugMediaRecord,
  removeMediaFromDrug,
  updateDrugPersonalNotes
} from '../services/drugStorageService';
import {
  buildDrugLearningChain,
  classifyDrugBodySystem,
  detectInnStem,
  extractDrugPropertiesSummary,
  extractOfficialAtcReference,
  findRelatedDrugs,
  PACKAGING_IMAGES_GUIDANCE_AR,
  resolveDrugClassificationAxes
} from '../services/drugStudyOrganizerService';
import {
  DrugReaderTheme,
  renderDrugsAsPdfBytes,
  renderSingleDrugAsPngBytes
} from '../utils/drugExportHelper';
import {
  prepareAndDownloadFile,
  shareFileWithVerification
} from '../utils/downloadHelper';
import { sendInteractiveFileToTelegram } from '../services/telegramBackupService';
import { MobileSafeTextarea } from './MobileSafeInput';

interface DrugProfileViewProps {
  drug: DrugRecord;
  allDrugs?: DrugRecord[];
  topics?: TopicArticle[];
  onSelectDrug?: (drug: DrugRecord) => void;
  onOpenTopic?: (topicId: string) => void;
  onToggleTopicLink?: (drugId: string, topicId: string) => Promise<void> | void;
  onBack: () => void;
  onToggleFavorite: (drugId: string) => void;
  onDeleteDrug: (drugId: string) => void;
  onDrugUpdated: (updated: DrugRecord) => void;
  onTriggerTTS: (text: string, key: string, lang?: string) => void;
  speakingKey?: string | null;
  onCopyToClipboard: (text: string, key: string, label?: string) => void;
  copiedId?: string | null;
  showToast: (message: string, type?: string) => void;
}

const VERIFICATION_META: Record<
  DrugRecord['verificationStatus'],
  { labelAr: string; className: string }
> = {
  verified: {
    labelAr: 'موثّق سريرياً',
    className: 'text-emerald-700 dark:text-emerald-300'
  },
  peer_reviewed: {
    labelAr: 'مُراجع علمياً',
    className: 'text-sky-700 dark:text-sky-300'
  },
  draft: {
    labelAr: 'مسودة قيد المراجعة',
    className: 'text-amber-700 dark:text-amber-300'
  },
  unverified: {
    labelAr: 'غير موثّق',
    className: 'text-slate-600 dark:text-slate-300'
  }
};

const INTERACTION_SEVERITY_STYLE: Record<string, { labelAr: string; badgeClass: string }> = {
  contraindicated: {
    labelAr: 'ممنوع تماماً',
    badgeClass: 'bg-rose-600 text-white'
  },
  major: {
    labelAr: 'تداخل خطير',
    badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
  },
  moderate: {
    labelAr: 'تداخل متوسط',
    badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
  },
  minor: {
    labelAr: 'تداخل بسيط',
    badgeClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30'
  },
  unknown: {
    labelAr: 'تداخل سريري',
    badgeClass: 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
  }
};

const READER_THEMES: Array<{
  id: DrugReaderTheme;
  labelAr: string;
  swatchBg: string;
  shellStyle: React.CSSProperties;
  cardClass: string;
  subCardClass: string;
  textClass: string;
  mutedClass: string;
  accentClass: string;
}> = [
  {
    id: 'light',
    labelAr: 'ورق أبيض',
    swatchBg: '#ffffff',
    shellStyle: { backgroundColor: '#f4f7f6', color: '#0f172a' },
    cardClass: 'bg-white border-slate-200 text-slate-900',
    subCardClass: 'bg-slate-50 border-slate-200/80 text-slate-800',
    textClass: 'text-slate-800',
    mutedClass: 'text-slate-500',
    accentClass: 'text-emerald-700'
  },
  {
    id: 'sepia',
    labelAr: 'ورق دافئ',
    swatchBg: '#f6ecd2',
    shellStyle: { backgroundColor: '#f5edd6', color: '#2b2416' },
    cardClass: 'bg-[#fffcf2] border-[#e0d2ae] text-[#2b2416]',
    subCardClass: 'bg-[#f8f1dc] border-[#e2d4b0] text-[#322919]',
    textClass: 'text-[#322919]',
    mutedClass: 'text-[#736449]',
    accentClass: 'text-emerald-800'
  },
  {
    id: 'mint',
    labelAr: 'أخضر مريح',
    swatchBg: '#dff2e7',
    shellStyle: { backgroundColor: '#e9f4ee', color: '#0f2920' },
    cardClass: 'bg-[#fbfffd] border-[#c4e0d0] text-[#0f2920]',
    subCardClass: 'bg-[#eff8f3] border-[#cbe5d6] text-[#15352a]',
    textClass: 'text-[#15352a]',
    mutedClass: 'text-[#496b5c]',
    accentClass: 'text-emerald-800'
  },
  {
    id: 'dark',
    labelAr: 'ليلي داكن',
    swatchBg: '#0f172a',
    shellStyle: { backgroundColor: '#0b1220', color: '#e2e8f0' },
    cardClass: 'bg-[#121c30] border-[#21324f] text-slate-100',
    subCardClass: 'bg-[#0e1727] border-[#1d2d47] text-slate-200',
    textClass: 'text-slate-200',
    mutedClass: 'text-slate-400',
    accentClass: 'text-emerald-400'
  }
];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
}

function buildSafeFileSlug(name: string): string {
  return (
    (name || 'drug')
      .trim()
      .replace(/[^a-zA-Z0-9\u0600-\u06FF_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'drug'
  );
}

export const DrugProfileView: React.FC<DrugProfileViewProps> = ({
  drug,
  allDrugs = [],
  topics = [],
  onSelectDrug,
  onOpenTopic,
  onToggleTopicLink,
  onBack,
  onToggleFavorite,
  onDeleteDrug,
  onDrugUpdated,
  onTriggerTTS,
  speakingKey = null,
  onCopyToClipboard,
  copiedId = null,
  showToast
}) => {
  const [resolvedMediaUrls, setResolvedMediaUrls] = useState<Record<string, string>>({});
  const [lightboxMedia, setLightboxMedia] = useState<{ asset: DrugMediaAsset; url: string } | null>(
    null
  );
  const [notesDraft, setNotesDraft] = useState(drug.personalNotes || '');
  const [isSavingNotes, setIsSavingNotes] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isAttachingMedia, setIsAttachingMedia] = useState(false);

  // Fullscreen Clinical Reader & Compact Popup State
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [readerTheme, setReaderTheme] = useState<DrugReaderTheme>('light');
  const [showLearningChain, setShowLearningChain] = useState(false);
  const [showExtendedDetails, setShowExtendedDetails] = useState(false);
  const [isProfileDrawerOpen, setIsProfileDrawerOpen] = useState(false);
  const [isTopicLinkModalOpen, setIsTopicLinkModalOpen] = useState(false);
  const [topicLinkQuery, setTopicLinkQuery] = useState('');
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [exportBusy, setExportBusy] = useState<string | null>(null);

  const mediaUploadInputRef = useRef<HTMLInputElement | null>(null);
  const shareMenuRef = useRef<HTMLDivElement | null>(null);

  const linkedTopics = useMemo(
    () => resolveLinkedTopicsForDrug(drug, topics),
    [drug, topics]
  );

  const filteredLinkableTopics = useMemo(() => {
    const q = topicLinkQuery.trim().toLowerCase();
    if (!q) return topics.slice(0, 40);
    return topics
      .filter((t) =>
        `${t.title} ${t.titleEn || ''} ${t.titleAr || ''} ${t.subtitle || ''}`
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 40);
  }, [topics, topicLinkQuery]);

  useEffect(() => {
    setNotesDraft(drug.personalNotes || '');
    setConfirmDelete(false);
    setShowShareMenu(false);
    setIsProfileDrawerOpen(false);
    setIsTopicLinkModalOpen(false);
    setShowExtendedDetails(false);
  }, [drug.id, drug.personalNotes]);

  useEffect(() => {
    if (!isFullscreen && !isProfileDrawerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isProfileDrawerOpen) {
          setIsProfileDrawerOpen(false);
        } else {
          setIsFullscreen(false);
        }
      } else if (isFullscreen && (e.ctrlKey || e.metaKey) && (e.key === '+' || e.key === '=')) {
        e.preventDefault();
        setZoomPercent((z) => Math.min(170, z + 10));
      } else if (isFullscreen && (e.ctrlKey || e.metaKey) && e.key === '-') {
        e.preventDefault();
        setZoomPercent((z) => Math.max(80, z - 10));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen, isProfileDrawerOpen]);

  useEffect(() => {
    if (!showShareMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (shareMenuRef.current && !shareMenuRef.current.contains(e.target as Node)) {
        setShowShareMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showShareMenu]);

  // Hydrate offline binary media blobs from IndexedDB (`drug_media`)
  useEffect(() => {
    let cancelled = false;
    const loadMedia = async () => {
      const urls: Record<string, string> = {};
      for (const asset of drug.media || []) {
        if (asset.dataUrl) {
          urls[asset.id] = asset.dataUrl;
          continue;
        }
        if (asset.mediaRecordId) {
          const rec = await getDrugMediaRecord(asset.mediaRecordId);
          if (rec?.dataUrl) {
            urls[asset.id] = rec.dataUrl;
          }
        }
      }
      if (!cancelled) {
        setResolvedMediaUrls(urls);
      }
    };
    void loadMedia();
    return () => {
      cancelled = true;
    };
  }, [drug.id, drug.media]);

  const bodySystem = useMemo(() => classifyDrugBodySystem(drug), [drug]);
  const innStem = useMemo(() => detectInnStem(drug.genericName), [drug.genericName]);
  const classificationAxes = useMemo(() => resolveDrugClassificationAxes(drug), [drug]);
  const atcReference = useMemo(() => extractOfficialAtcReference(drug), [drug]);
  const drugPropertiesSummary = useMemo(() => extractDrugPropertiesSummary(drug), [drug]);
  const learningChain = useMemo(() => buildDrugLearningChain(drug), [drug]);
  const related = useMemo(() => findRelatedDrugs(drug, allDrugs), [drug, allDrugs]);

  const activeThemeSpec = useMemo(
    () => READER_THEMES.find((t) => t.id === readerTheme) || READER_THEMES[0],
    [readerTheme]
  );

  const surfaceCard = isFullscreen
    ? `rounded-2xl border p-4 sm:p-5 shadow-xs ${activeThemeSpec.cardClass}`
    : 'rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 shadow-xs';
  const subCard = isFullscreen
    ? `p-3 rounded-xl border ${activeThemeSpec.subCardClass}`
    : 'p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800';
  const bodyText = isFullscreen ? activeThemeSpec.textClass : 'text-slate-700 dark:text-slate-200';
  const mutedText = isFullscreen ? activeThemeSpec.mutedClass : 'text-slate-500 dark:text-slate-400';

  const handleAttachMediaFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setIsAttachingMedia(true);
    let latestDrug = drug;
    let addedCount = 0;

    try {
      for (const file of files) {
        if (!file.type.startsWith('image/')) {
          showToast(`تم تخطي «${file.name}»: يدعم الملف الصوري فقط (PNG/JPG/WEBP/SVG).`, 'info');
          continue;
        }
        const dataUrl = await readFileAsDataUrl(file);
        const updated = await attachMediaToDrug(latestDrug.id, {
          fileName: file.name,
          mimeType: file.type || 'image/png',
          dataUrl,
          sizeBytes: file.size,
          title: file.name.replace(/\.[^.]+$/, ''),
          kind: 'image'
        });
        if (updated) {
          latestDrug = updated;
          addedCount++;
        }
      }
      if (addedCount > 0) {
        onDrugUpdated(latestDrug);
        showToast(`تم حفظ ${addedCount} صورة/مخطط محلياً ضمن ملف الدواء.`);
      }
    } catch {
      showToast('تعذر حفظ الوسيط محلياً.', 'info');
    } finally {
      setIsAttachingMedia(false);
    }
  };

  const handleRemoveMedia = async (assetId: string) => {
    const updated = await removeMediaFromDrug(drug.id, assetId);
    if (updated) {
      onDrugUpdated(updated);
      showToast('تمت إزالة الصورة من ملف الدواء.');
    }
  };

  const handleSaveNotes = async () => {
    setIsSavingNotes(true);
    try {
      const saved = await updateDrugPersonalNotes(drug.id, notesDraft.trim());
      const persistedDrug = saved.find((item) => item.id === drug.id);
      if (!persistedDrug) throw new Error('تعذر تأكيد حفظ الملاحظات.');
      onDrugUpdated(persistedDrug);
      showToast('تم حفظ ملاحظاتك الدراسية للدواء أوفلاين.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'فشل حفظ الملاحظات.', 'error');
    } finally {
      setIsSavingNotes(false);
    }
  };

  const handleExportSingleDrug = async (
    format: 'pdf' | 'png',
    action: 'save' | 'share' | 'telegram'
  ) => {
    const busyKey = `${format}-${action}`;
    setExportBusy(busyKey);
    setShowShareMenu(false);
    setIsProfileDrawerOpen(false);

    try {
      const slug = buildSafeFileSlug(drug.genericName);
      const paperForExport: DrugReaderTheme =
        readerTheme === 'sepia' || readerTheme === 'mint' ? readerTheme : 'light';
      const bytes =
        format === 'pdf'
          ? await renderDrugsAsPdfBytes([drug], {
              paperTheme: paperForExport,
              includeMedia: true
            })
          : await renderSingleDrugAsPngBytes(drug, {
              paperTheme: isFullscreen ? readerTheme : 'light'
            });

      const fileName = `UMEDT-${slug}.${format}`;
      const mime = format === 'pdf' ? 'application/pdf' : 'image/png';

      if (action === 'save') {
        const res = await prepareAndDownloadFile({ filename: fileName, content: bytes, mime });
        showToast(res.messageAr, res.initiated ? 'success' : 'info');
      } else if (action === 'share') {
        const res = await shareFileWithVerification({
          filename: fileName,
          content: bytes,
          mime,
          title: `${drug.genericName} — ملف دوائي UMEDT`,
          text: `مرجع الدواء السريري: ${drug.genericName}${drug.genericNameAr ? ` (${drug.genericNameAr})` : ''}`
        });
        showToast(res.messageAr, res.initiated ? 'success' : 'info');
      } else {
        const res = await sendInteractiveFileToTelegram({
          fileName,
          content: bytes,
          mimeType: mime,
          titleAr: `${drug.genericName}${drug.genericNameAr ? ` · ${drug.genericNameAr}` : ''}`,
          scopeLabel: format === 'pdf' ? 'بطاقة دواء (PDF متجهي)' : 'بطاقة دواء (صورة عالية الدقة)',
          recordsCount: 1
        });
        showToast(res.message, res.ok ? 'success' : 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تصدير ملف الدواء.', 'info');
    } finally {
      setExportBusy(null);
    }
  };

  const verification = VERIFICATION_META[drug.verificationStatus] || VERIFICATION_META.unverified;
  const hasPk =
    Boolean(drug.pharmacokinetics?.absorption) ||
    Boolean(drug.pharmacokinetics?.distribution) ||
    Boolean(drug.pharmacokinetics?.metabolism) ||
    Boolean(drug.pharmacokinetics?.elimination) ||
    Boolean(drug.pharmacokinetics?.halfLife) ||
    Boolean(drug.pharmacokinetics?.bioavailability) ||
    Boolean(drug.pharmacokinetics?.summary);

  const hasDosage =
    Boolean(drug.dosageAndAdministration?.adult) ||
    Boolean(drug.dosageAndAdministration?.pediatric) ||
    Boolean(drug.dosageAndAdministration?.renalAdjustment) ||
    Boolean(drug.dosageAndAdministration?.hepaticAdjustment) ||
    Boolean(drug.dosageAndAdministration?.maxDailyDose) ||
    Boolean(drug.dosageAndAdministration?.administrationNotes);

  const hasSpecialPopulations = Object.values(drug.specialPopulations || {}).some(Boolean);
  const hasAdverse =
    (drug.adverseEffects?.common?.length || 0) > 0 ||
    (drug.adverseEffects?.serious?.length || 0) > 0 ||
    (drug.adverseEffects?.rare?.length || 0) > 0 ||
    Boolean(drug.adverseEffects?.summary);

  const hasSeparatedProperties =
    drugPropertiesSummary.hasAny || Boolean(drug.drugProperties?.clinical?.storageRequirements);

  const sectionIndexItems = useMemo(
    () =>
      [
        { id: 'sec-classifications', label: 'Classifications', visible: true },
        { id: 'sec-properties', label: 'Properties', visible: hasSeparatedProperties },
        { id: 'sec-atc', label: 'WHO ATC', visible: Boolean(atcReference) },
        { id: 'sec-chain', label: 'خريطة الفهم (5 خطوات)', visible: true },
        { id: 'sec-pd', label: 'آلية العمل والديناميكا (MOA)', visible: true },
        { id: 'sec-pk', label: 'الحركية الدوائية (ADME)', visible: hasPk },
        { id: 'sec-indications', label: 'الاستطبابات والجرعات', visible: true },
        {
          id: 'sec-safety',
          label: 'الموانع والأعراض الجانبية',
          visible:
            drug.contraindications.length > 0 ||
            drug.precautions.length > 0 ||
            (drug.warnings?.length || 0) > 0 ||
            hasAdverse
        },
        {
          id: 'sec-interactions',
          label: `التداخلات الدوائية (${drug.drugInteractions.length})`,
          visible: drug.drugInteractions.length > 0
        },
        {
          id: 'sec-special',
          label: 'الفئات الخاصة والسمية والمراقبة',
          visible:
            hasSpecialPopulations ||
            Boolean(drug.toxicityAndOverdose) ||
            Boolean(drug.antidote) ||
            drug.monitoringParameters.length > 0
        },
        { id: 'sec-media', label: `المخططات والوسائط (${drug.media?.length || 0})`, visible: true },
        { id: 'sec-notes', label: 'ملاحظاتي الدراسية', visible: true },
        { id: 'sec-refs', label: 'المراجع والتوثيق', visible: true }
      ].filter((item) => item.visible),
    [drug, hasPk, hasAdverse, hasSpecialPopulations, hasSeparatedProperties, atcReference]
  );

  const scrollToSection = (id: string) => {
    setIsProfileDrawerOpen(false);
    window.setTimeout(() => {
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 60);
  };

  const renderShareDropdown = () => (
    <div ref={shareMenuRef} className="relative">
      <button
        type="button"
        disabled={Boolean(exportBusy)}
        onClick={() => setShowShareMenu((v) => !v)}
        className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
        title="حفظ أو مشاركة الدواء"
      >
        <Share2 className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">{exportBusy ? 'جاري التجهيز...' : 'مشاركة'}</span>
      </button>

      {showShareMenu && (
        <div
          className={`absolute left-0 top-10 z-50 w-56 rounded-xl border shadow-xl p-1.5 space-y-1 ${
            isFullscreen
              ? activeThemeSpec.cardClass
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
          }`}
        >
          <div className="px-2.5 py-1 text-[10px] font-extrabold opacity-70">
            PDF متجهي (نص قابل للنسخ)
          </div>
          <button
            type="button"
            onClick={() => void handleExportSingleDrug('pdf', 'save')}
            className="w-full px-2.5 py-2 rounded-lg hover:bg-emerald-500/10 text-xs font-bold flex items-center gap-2 text-right"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>حفظ ملف PDF</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportSingleDrug('pdf', 'share')}
            className="w-full px-2.5 py-2 rounded-lg hover:bg-emerald-500/10 text-xs font-bold flex items-center gap-2 text-right"
          >
            <FileText className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>مشاركة ملف PDF</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportSingleDrug('pdf', 'telegram')}
            className="w-full px-2.5 py-2 rounded-lg hover:bg-sky-500/10 text-xs font-bold flex items-center gap-2 text-right"
          >
            <Send className="w-3.5 h-3.5 text-sky-600 shrink-0" />
            <span>إرسال PDF إلى تليجرام</span>
          </button>

          <div className="my-1 border-t border-slate-200/70 dark:border-slate-800" />
          <div className="px-2.5 py-1 text-[10px] font-extrabold opacity-70">
            بطاقة صورة عالية الدقة (PNG)
          </div>
          <button
            type="button"
            onClick={() => void handleExportSingleDrug('png', 'save')}
            className="w-full px-2.5 py-2 rounded-lg hover:bg-emerald-500/10 text-xs font-bold flex items-center gap-2 text-right"
          >
            <ImageIcon className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>حفظ صورة PNG</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportSingleDrug('png', 'share')}
            className="w-full px-2.5 py-2 rounded-lg hover:bg-emerald-500/10 text-xs font-bold flex items-center gap-2 text-right"
          >
            <Share2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>مشاركة صورة PNG</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportSingleDrug('png', 'telegram')}
            className="w-full px-2.5 py-2 rounded-lg hover:bg-sky-500/10 text-xs font-bold flex items-center gap-2 text-right"
          >
            <Send className="w-3.5 h-3.5 text-sky-600 shrink-0" />
            <span>إرسال الصورة إلى تليجرام</span>
          </button>
        </div>
      )}
    </div>
  );

  const profileContent = (
    <div className="max-w-4xl mx-auto space-y-3.5 pb-8 w-full box-border">
      {/* Clean Two-Row Header Card (Prevents Mobile Text Squeezing) */}
      <div className={surfaceCard}>
        <div className="space-y-3">
          {/* Row 1: Compact Action Bar (Back + Index Popup Trigger on Right, Utility Icons on Left) */}
          {!isFullscreen && (
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200/70 dark:border-slate-800">
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onBack}
                  className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsProfileDrawerOpen(true)}
                  className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 whitespace-nowrap transition-colors"
                  title="Index & Display"
                >
                  <ListTree className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Index</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onTriggerTTS(drug.genericName, `drug-tts-${drug.id}`, 'en-US')}
                  className={`h-8 w-8 rounded-lg flex items-center justify-center transition-colors ${
                    speakingKey === `drug-tts-${drug.id}`
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15'
                  }`}
                  title="نطق الاسم العلمي"
                  aria-label={`نطق ${drug.genericName}`}
                >
                  <Volume2 className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => onToggleFavorite(drug.id)}
                  className="h-8 w-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-500/15 text-amber-500 flex items-center justify-center transition-colors"
                  title="المفضلة"
                  aria-label="إضافة أو إزالة من المفضلة"
                >
                  <Star className={`w-3.5 h-3.5 ${drug.favorite ? 'fill-amber-400' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => setIsFullscreen(true)}
                  className="h-8 w-8 sm:w-auto sm:px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold inline-flex items-center justify-center gap-1 transition-colors"
                  title="Expand"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="hidden sm:inline">Expand</span>
                </button>

                {renderShareDropdown()}
              </div>
            </div>
          )}

          {/* Row 2: Full-Width Drug Identity Block (Spacious, Uncompressed on Mobile) */}
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2 flex-wrap">
              <div className="flex items-baseline gap-2 flex-wrap min-w-0">
                <h1 dir="ltr" className="text-xl sm:text-2xl font-black tracking-tight break-words text-left">
                  {drug.genericName}
                </h1>
                {innStem && (
                  <span
                    dir="ltr"
                    className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400"
                  >
                    {innStem.stem}
                  </span>
                )}
              </div>
              {drug.atcCode && (
                <span dir="ltr" className={`text-[11px] font-mono font-bold shrink-0 ${mutedText}`}>
                  ATC {drug.atcCode}
                </span>
              )}
            </div>

            {drug.genericNameAr && (
              <div
                className={`text-sm sm:text-base font-extrabold ${
                  isFullscreen ? activeThemeSpec.accentClass : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {drug.genericNameAr}
              </div>
            )}

            <div dir="ltr" className={`text-xs font-bold text-left leading-snug ${bodyText}`}>
              {drug.drugClass}
            </div>

            <div className={`text-[11px] font-semibold flex items-center gap-1.5 flex-wrap ${mutedText}`}>
              {drug.drugClassAr && (
                <>
                  <span>{drug.drugClassAr}</span>
                  <span>·</span>
                </>
              )}
              <span>{bodySystem.nameAr}</span>
              <span>·</span>
              <span className={`inline-flex items-center gap-1 font-bold ${verification.className}`}>
                <FileCheck2 className="w-3 h-3" />
                {verification.labelAr}
              </span>
            </div>
          </div>

          {/* Structured Product Identity Grid */}
          {(drug.brandNames.length > 0 ||
            drug.strengths.length > 0 ||
            drug.dosageForms.length > 0 ||
            drug.manufacturers.length > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
              {drug.brandNames.length > 0 && (
                <div className={subCard}>
                  <div className={`text-[10px] font-extrabold mb-0.5 ${mutedText}`}>
                    الأسماء التجارية (Brand Names)
                  </div>
                  <div dir="ltr" className="text-xs font-bold text-left">
                    {drug.brandNames.join(' · ')}
                  </div>
                </div>
              )}

              {(drug.strengths.length > 0 || drug.dosageForms.length > 0) && (
                <div className={subCard}>
                  <div className={`text-[10px] font-extrabold mb-0.5 ${mutedText}`}>
                    التراكيز والأشكال الصيدلانية
                  </div>
                  <div dir="ltr" className="text-xs font-bold text-left">
                    {[
                      drug.strengths.join(', '),
                      drug.dosageForms.join(', '),
                      drug.routesOfAdministration?.join(', ')
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
              )}

              {drug.manufacturers.length > 0 && (
                <div className={subCard}>
                  <div className={`text-[10px] font-extrabold mb-0.5 ${mutedText}`}>
                    الشركات المصنعة
                  </div>
                  <div dir="ltr" className="text-xs font-bold text-left">
                    {drug.manufacturers.join(' · ')}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Linked Barcodes */}
          {drug.barcodes.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-slate-200/60 dark:border-slate-800">
              <span className={`inline-flex items-center gap-1 text-[11px] font-extrabold ${mutedText}`}>
                <ScanBarcode className="w-3.5 h-3.5 text-emerald-600" />
                <span>الباركود:</span>
              </span>
              {drug.barcodes.map((bc) => (
                <button
                  key={bc}
                  type="button"
                  onClick={() => onCopyToClipboard(bc, `bc-${bc}`, 'الباركود')}
                  className="h-7 px-2 rounded-lg bg-slate-100/80 hover:bg-emerald-500/15 dark:bg-slate-800/80 text-[11px] font-mono font-bold inline-flex items-center gap-1 transition-colors"
                >
                  <span dir="ltr">{bc}</span>
                  {copiedId === `bc-${bc}` ? (
                    <Check className="w-3 h-3 text-emerald-600" />
                  ) : (
                    <Copy className="w-3 h-3 opacity-50" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Boxed Warning Alert */}
      {drug.boxedWarning && (
        <div className="rounded-2xl bg-rose-500/10 border-2 border-rose-500/50 p-4 space-y-1">
          <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300 font-black text-xs sm:text-sm">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>تحذير سريري هام (Boxed Warning)</span>
          </div>
          <p dir="auto" className="text-xs sm:text-sm font-bold text-rose-900 dark:text-rose-100 leading-relaxed">
            {drug.boxedWarning}
          </p>
        </div>
      )}

      {/* Bidirectional Pharmacology Topics Link Card (Deep Study, Quiz Center & Flashcards) */}
      {(linkedTopics.length > 0 || (onToggleTopicLink && topics.length > 0)) && (
        <section id="sec-topics" className={`${surfaceCard} scroll-mt-20 space-y-2.5`}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <h2 className="text-xs sm:text-sm font-extrabold">
                Topics ({linkedTopics.length})
              </h2>
            </div>
            {onToggleTopicLink && topics.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setTopicLinkQuery('');
                  setIsTopicLinkModalOpen(true);
                }}
                className="h-7 px-2.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors"
              >
                <Link2 className="w-3 h-3" />
                <span>Link</span>
              </button>
            )}
          </div>

          {linkedTopics.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {linkedTopics.map(({ topic, isExplicit }) => (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => onOpenTopic?.(topic.id)}
                  className={`h-8 px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 transition-colors max-w-full ${
                    isExplicit
                      ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/20'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-500/40'
                  }`}
                >
                  <span dir="auto" className="truncate max-w-[220px]">
                    {topic.titleEn || topic.title}
                  </span>
                  <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />
                </button>
              ))}
            </div>
          ) : (
            <p className={`text-[11px] ${mutedText}`}>
              Link related Pharmacology Topics for deep study, Quiz Center, and Flashcards.
            </p>
          )}
        </section>
      )}

      {/* Collapsible 5-Step Clinical Understanding Sequence (Collapsed by Default for Clean Reading) */}
      <section id="sec-chain" className={`${surfaceCard} scroll-mt-20`}>
        <button
          type="button"
          onClick={() => setShowLearningChain((v) => !v)}
          className="w-full flex items-center justify-between gap-2 text-right"
        >
          <div className="flex items-center gap-2 min-w-0">
            <GraduationCap className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-extrabold">
                خريطة فهم وحفظ الدواء (5 خطوات متسلسلة)
              </h2>
              <p className={`text-[11px] truncate ${mutedText}`}>
                اضغط لعرض تسلسل الفهم والأدوية المشابهة في نفس العائلة والجهاز
              </p>
            </div>
          </div>
          {showLearningChain ? (
            <ChevronUp className="w-4 h-4 opacity-60 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 opacity-60 shrink-0" />
          )}
        </button>

        {showLearningChain && (
          <div className="mt-3 pt-3 border-t border-slate-200/60 dark:border-slate-800 space-y-2">
            {learningChain.map((step) => (
              <button
                key={step.stepNumber}
                type="button"
                onClick={() => step.targetSectionId && scrollToSection(step.targetSectionId)}
                className={`w-full text-right flex items-start gap-2.5 p-2.5 rounded-xl border transition-colors hover:border-emerald-500/50 ${
                  isFullscreen
                    ? activeThemeSpec.subCardClass
                    : 'bg-slate-50/70 dark:bg-slate-950/70 border-slate-200/70 dark:border-slate-800'
                }`}
              >
                <span className="w-5 h-5 rounded-md bg-emerald-600 text-white text-[11px] font-black flex items-center justify-center shrink-0 mt-0.5">
                  {step.stepNumber}
                </span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-extrabold">{step.titleAr}</span>
                    <span dir="ltr" className={`text-[10px] font-bold ${mutedText}`}>
                      {step.subtitleEn}
                    </span>
                  </div>
                  <p dir="auto" className={`text-xs leading-relaxed ${bodyText}`}>
                    {step.summaryAr}
                  </p>
                </div>
              </button>
            ))}

            {(related.sameFamily.length > 0 || related.sameSystem.length > 0) && onSelectDrug && (
              <div className="pt-2 border-t border-slate-200/60 dark:border-slate-800 space-y-2">
                {related.sameFamily.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`text-[11px] font-extrabold inline-flex items-center gap-1 ${mutedText}`}>
                      <GitBranch className="w-3.5 h-3.5 text-emerald-600" />
                      <span>نفس العائلة:</span>
                    </span>
                    {related.sameFamily.map((rel) => (
                      <button
                        key={rel.id}
                        type="button"
                        onClick={() => onSelectDrug(rel)}
                        className="h-7 px-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5 hover:bg-emerald-500/15 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 transition-colors"
                      >
                        <span dir="ltr">{rel.genericName}</span>
                      </button>
                    ))}
                  </div>
                )}
                {related.sameSystem.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`text-[11px] font-bold ${mutedText}`}>
                      نفس الجهاز ({bodySystem.shortAr}):
                    </span>
                    {related.sameSystem.map((rel) => (
                      <button
                        key={rel.id}
                        type="button"
                        onClick={() => onSelectDrug(rel)}
                        className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-emerald-500/50 text-[11px] font-bold transition-colors"
                      >
                        <span dir="ltr">{rel.genericName}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Overview */}
      {(drug.overview || drug.overviewAr) && (
        <section className={surfaceCard}>
          <h2 className="text-sm font-extrabold flex items-center gap-2 mb-2">
            <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>نظرة عامة (Overview)</span>
          </h2>
          {drug.overview && (
            <p dir="ltr" className={`text-xs sm:text-sm leading-relaxed text-left ${bodyText}`}>
              {drug.overview}
            </p>
          )}
          {drug.overviewAr && (
            <p className={`text-xs sm:text-sm leading-relaxed mt-2 p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/15 ${bodyText}`}>
              {drug.overviewAr}
            </p>
          )}
        </section>
      )}

      {/* Separated Multi-Axis Classifications & Hierarchy */}
      <section id="sec-classifications" className={`${surfaceCard} scroll-mt-20 space-y-3`}>
        <h2 className="text-sm font-extrabold flex items-center gap-2">
          <Layers className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>Classifications</span>
        </h2>

        {drug.therapeuticCategory && (
          <div className={subCard}>
            <div className={`text-[10px] font-extrabold ${mutedText} mb-1`}>Formulary Category</div>
            <div dir="ltr" className="text-xs font-bold text-left">{drug.therapeuticCategory}</div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className={subCard}>
            <div className="text-[10px] font-extrabold text-sky-700 dark:text-sky-300 mb-1">
              Therapeutic
            </div>
            {classificationAxes.therapeuticClasses.length > 0 ? (
              <div dir="ltr" className="flex flex-wrap gap-1">
                {classificationAxes.therapeuticClasses.map((cls) => (
                  <span
                    key={cls}
                    className="px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-500/20 text-[11px] font-bold text-left"
                  >
                    {cls}
                  </span>
                ))}
              </div>
            ) : (
              <span className={`text-xs ${mutedText}`}>—</span>
            )}
          </div>

          <div className={subCard}>
            <div className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 mb-1">
              Pharmacological
            </div>
            {classificationAxes.pharmacologicalClasses.length > 0 ? (
              <div dir="ltr" className="flex flex-wrap gap-1">
                {classificationAxes.pharmacologicalClasses.map((cls) => (
                  <span
                    key={cls}
                    className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-[11px] font-bold text-left"
                  >
                    {cls}
                  </span>
                ))}
              </div>
            ) : (
              <span dir="ltr" className="text-xs font-bold">
                {drug.drugClass}
              </span>
            )}
          </div>

          <div className={subCard}>
            <div className="text-[10px] font-extrabold text-amber-700 dark:text-amber-300 mb-1">
              Chemical
            </div>
            {classificationAxes.chemicalClasses.length > 0 ? (
              <div dir="ltr" className="flex flex-wrap gap-1">
                {classificationAxes.chemicalClasses.map((cls) => (
                  <span
                    key={cls}
                    className="px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/20 text-[11px] font-bold text-left"
                  >
                    {cls}
                  </span>
                ))}
              </div>
            ) : (
              <span className={`text-xs ${mutedText}`}>—</span>
            )}
          </div>
        </div>

        {classificationAxes.hierarchies.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <div className={`text-[10px] font-extrabold ${mutedText}`}>Hierarchy</div>
            <div className="space-y-1.5">
              {classificationAxes.hierarchies.map((h, idx) => (
                <div
                  key={`${h.dimension}-${idx}`}
                  dir="ltr"
                  className={`${subCard} py-2 flex items-center justify-between gap-2 flex-wrap`}
                >
                  <span className="text-xs font-bold text-left">
                    {h.levels.join(' › ')}
                  </span>
                  <span className="px-1.5 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-[10px] font-mono font-bold capitalize">
                    {h.dimension}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Separated Drug Properties (Pharmacokinetic, Safety, Clinical) */}
      {hasSeparatedProperties && (
        <section id="sec-properties" className={`${surfaceCard} scroll-mt-20 space-y-3`}>
          <h2 className="text-sm font-extrabold flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <span>Properties</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {drugPropertiesSummary.pharmacokinetic.length > 0 && (
              <div className={subCard}>
                <div className="text-[10px] font-extrabold text-sky-700 dark:text-sky-300 mb-1">
                  Pharmacokinetic
                </div>
                <ul dir="ltr" className="space-y-1 text-xs text-left">
                  {drugPropertiesSummary.pharmacokinetic.map((item) => (
                    <li key={item}>• {item}</li>
                  ))}
                </ul>
              </div>
            )}

            {drugPropertiesSummary.safety.length > 0 && (
              <div className={subCard}>
                <div className="text-[10px] font-extrabold text-rose-700 dark:text-rose-300 mb-1">
                  Safety
                </div>
                <ul dir="ltr" className="space-y-1 text-xs text-left">
                  {drugPropertiesSummary.safety.map((item) => (
                    <li key={item}>• {item}</li>
                  ))}
                </ul>
              </div>
            )}

            {(drugPropertiesSummary.clinical.length > 0 ||
              drug.drugProperties?.clinical?.storageRequirements) && (
              <div className={subCard}>
                <div className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 mb-1">
                  Clinical
                </div>
                <ul dir="ltr" className="space-y-1 text-xs text-left">
                  {drugPropertiesSummary.clinical.map((item) => (
                    <li key={item}>• {item}</li>
                  ))}
                  {drug.drugProperties?.clinical?.storageRequirements && (
                    <li>• Storage: {drug.drugProperties.clinical.storageRequirements}</li>
                  )}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Official 5-Level WHO ATC Reference */}
      {atcReference && (
        <section id="sec-atc" className={`${surfaceCard} scroll-mt-20 space-y-2.5`}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-sm font-extrabold flex items-center gap-2">
              <Globe className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>WHO ATC</span>
            </h2>
            <span
              dir="ltr"
              className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-xs font-mono font-black text-emerald-700 dark:text-emerald-300"
            >
              {atcReference.code}
            </span>
          </div>

          <div className="space-y-1.5" dir="ltr">
            {[
              { label: 'L1 Anatomical', entry: atcReference.level1 },
              { label: 'L2 Therapeutic', entry: atcReference.level2 },
              { label: 'L3 Pharmacological', entry: atcReference.level3 },
              { label: 'L4 Chemical', entry: atcReference.level4 },
              { label: 'L5 Substance', entry: atcReference.level5 }
            ]
              .filter(
                (row): row is { label: string; entry: { code: string; name: string; nameAr?: string } } =>
                  Boolean(row.entry && (row.entry.code || row.entry.name))
              )
              .map((row) => (
                <div
                  key={row.label}
                  className={`${subCard} py-2 flex items-center justify-between gap-2 text-left`}
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="font-mono text-[11px] font-black text-emerald-700 dark:text-emerald-400 shrink-0 min-w-[58px]">
                      {row.entry.code || '—'}
                    </span>
                    <span className="text-xs font-bold truncate">{row.entry.name}</span>
                  </div>
                  <span className={`text-[10px] font-bold shrink-0 ${mutedText}`}>{row.label}</span>
                </div>
              ))}
          </div>
        </section>
      )}

      {/* 1. Pharmacodynamics & Mechanism of Action */}
      <section id="sec-pd" className={`${surfaceCard} scroll-mt-20 space-y-3`}>
        <h2 className="text-sm font-extrabold flex items-center gap-2">
          <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>الديناميكا الدوائية وآلية العمل (Pharmacodynamics & MOA)</span>
        </h2>

        <div className="space-y-2.5">
          <div className={subCard}>
            <div className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-400 mb-1">
              آلية العمل (Mechanism of Action)
            </div>
            <p dir="ltr" className="text-xs sm:text-sm leading-relaxed text-left">
              {drug.mechanismOfAction}
            </p>
            {drug.mechanismOfActionAr && (
              <p className={`text-xs leading-relaxed pt-1.5 mt-1.5 border-t border-slate-200/70 dark:border-slate-800 ${mutedText}`}>
                {drug.mechanismOfActionAr}
              </p>
            )}
          </div>

          {(drug.pharmacodynamics || drug.pharmacodynamicsAr) && (
            <div className={subCard}>
              <div className={`text-[11px] font-extrabold mb-1 ${mutedText}`}>
                الديناميكا الدوائية (Pharmacodynamics)
              </div>
              {drug.pharmacodynamics && (
                <p dir="ltr" className="text-xs sm:text-sm leading-relaxed text-left">
                  {drug.pharmacodynamics}
                </p>
              )}
              {drug.pharmacodynamicsAr && (
                <p className={`text-xs leading-relaxed mt-1 ${mutedText}`}>
                  {drug.pharmacodynamicsAr}
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 2. Pharmacokinetics (ADME) */}
      {hasPk && (
        <section id="sec-pk" className={`${surfaceCard} scroll-mt-20 space-y-3`}>
          <h2 className="text-sm font-extrabold flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <span>الحركية الدوائية (Pharmacokinetics — ADME)</span>
          </h2>

          {(drug.pharmacokinetics.halfLife ||
            drug.pharmacokinetics.bioavailability ||
            drug.pharmacokinetics.onsetOfAction ||
            drug.pharmacokinetics.durationOfAction ||
            drug.pharmacokinetics.proteinBinding) && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {[
                ['نصف العمر (t½)', drug.pharmacokinetics.halfLife],
                ['التوافر الحيوي', drug.pharmacokinetics.bioavailability],
                ['بداية المفعول', drug.pharmacokinetics.onsetOfAction],
                ['مدة المفعول', drug.pharmacokinetics.durationOfAction],
                ['الارتباط بالبروتين', drug.pharmacokinetics.proteinBinding]
              ]
                .filter(([, val]) => Boolean(val))
                .map(([label, val]) => (
                  <div
                    key={label}
                    className="p-2.5 rounded-xl bg-sky-500/5 border border-sky-500/20"
                  >
                    <div className="text-[10px] font-extrabold text-sky-700 dark:text-sky-300">
                      {label}
                    </div>
                    <div dir="ltr" className="text-xs font-bold mt-0.5 text-left">
                      {val}
                    </div>
                  </div>
                ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[
              ['A · الامتصاص (Absorption)', drug.pharmacokinetics.absorption],
              ['D · التوزّع (Distribution)', drug.pharmacokinetics.distribution],
              ['M · الأيض (Metabolism)', drug.pharmacokinetics.metabolism],
              ['E · الإطراح (Elimination)', drug.pharmacokinetics.elimination]
            ]
              .filter(([, val]) => Boolean(val))
              .map(([label, val]) => (
                <div key={label} className={subCard}>
                  <div className={`text-[11px] font-extrabold mb-1 ${mutedText}`}>{label}</div>
                  <p dir="ltr" className="text-xs leading-relaxed text-left">
                    {val}
                  </p>
                </div>
              ))}
          </div>

          {(drug.pharmacokinetics.summary || drug.pharmacokinetics.summaryAr) && (
            <div className={`${subCard} text-xs leading-relaxed space-y-1`}>
              {drug.pharmacokinetics.summary && (
                <p dir="ltr" className="text-left">
                  {drug.pharmacokinetics.summary}
                </p>
              )}
              {drug.pharmacokinetics.summaryAr && <p>{drug.pharmacokinetics.summaryAr}</p>}
            </div>
          )}
        </section>
      )}

      {/* 3. Indications & Dosage */}
      <section id="sec-indications" className={`${surfaceCard} scroll-mt-20 space-y-4`}>
        {drug.indications.length > 0 && (
          <div className="space-y-2">
            <h2 className="text-sm font-extrabold flex items-center gap-2">
              <Stethoscope className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>الاستطبابات والاستخدامات السريرية (Indications)</span>
            </h2>
            <ul className={`space-y-1.5 list-disc list-inside text-xs sm:text-sm ${bodyText}`}>
              {drug.indications.map((ind, i) => (
                <li key={i} dir="ltr" className="text-left leading-relaxed">
                  {ind}
                </li>
              ))}
            </ul>
            {drug.indicationsAr && drug.indicationsAr.length > 0 && (
              <div className="p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20 text-xs space-y-1">
                {drug.indicationsAr.map((ar, idx) => (
                  <div key={idx}>• {ar}</div>
                ))}
              </div>
            )}
          </div>
        )}

        {hasDosage && (
          <div className="space-y-2.5 pt-3 border-t border-slate-200/60 dark:border-slate-800">
            <h3 className="text-sm font-extrabold flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>الجرعة وطريقة الإعطاء (Dosage & Administration)</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {[
                ['البالغون (Adult)', drug.dosageAndAdministration.adult],
                ['الأطفال (Pediatric)', drug.dosageAndAdministration.pediatric],
                ['التعديل الكلوي (Renal)', drug.dosageAndAdministration.renalAdjustment],
                ['التعديل الكبدي (Hepatic)', drug.dosageAndAdministration.hepaticAdjustment],
                ['الجرعة القصوى اليومية (Max Dose)', drug.dosageAndAdministration.maxDailyDose],
                ['إرشادات الإعطاء', drug.dosageAndAdministration.administrationNotes]
              ]
                .filter(([, val]) => Boolean(val))
                .map(([label, val]) => (
                  <div key={label} className={subCard}>
                    <div className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-400 mb-1">
                      {label}
                    </div>
                    <p dir="ltr" className="text-xs leading-relaxed text-left">
                      {val}
                    </p>
                  </div>
                ))}
            </div>
            {drug.dosageAndAdministration.notesAr && (
              <p className={`${subCard} text-xs`}>{drug.dosageAndAdministration.notesAr}</p>
            )}
          </div>
        )}
      </section>

      {/* 4. Contraindications, Precautions & Adverse Effects */}
      {(drug.contraindications.length > 0 ||
        drug.precautions.length > 0 ||
        (drug.warnings?.length || 0) > 0 ||
        hasAdverse) && (
        <section id="sec-safety" className={`${surfaceCard} scroll-mt-20 space-y-3.5`}>
          <h2 className="text-sm font-extrabold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>موانع الاستعمال والاحتياطات والأعراض الجانبية</span>
          </h2>

          {drug.contraindications.length > 0 && (
            <div className="p-3.5 rounded-xl bg-rose-500/5 border border-rose-500/25 space-y-1.5">
              <div className="text-xs font-extrabold text-rose-700 dark:text-rose-300">
                موانع الاستعمال (Contraindications)
              </div>
              <ul className="space-y-1 list-disc list-inside text-xs">
                {drug.contraindications.map((item, i) => (
                  <li key={i} dir="ltr" className="text-left">
                    {item}
                  </li>
                ))}
              </ul>
              {drug.contraindicationsAr && drug.contraindicationsAr.length > 0 && (
                <div className="pt-1 text-xs text-rose-700 dark:text-rose-200 space-y-0.5">
                  {drug.contraindicationsAr.map((ar, i) => (
                    <div key={i}>• {ar}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          {(drug.precautions.length > 0 || (drug.warnings?.length || 0) > 0) && (
            <div className="p-3.5 rounded-xl bg-amber-500/5 border border-amber-500/25 space-y-1.5">
              <div className="text-xs font-extrabold text-amber-800 dark:text-amber-300">
                الاحتياطات والتحذيرات (Precautions & Warnings)
              </div>
              <ul className="space-y-1 list-disc list-inside text-xs">
                {[...drug.precautions, ...(drug.warnings || [])].map((item, i) => (
                  <li key={i} dir="ltr" className="text-left">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {hasAdverse && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(drug.adverseEffects.common?.length || 0) > 0 && (
                <div className={subCard}>
                  <div className={`text-[11px] font-extrabold mb-1 ${mutedText}`}>شائعة (Common)</div>
                  <ul className="space-y-1 text-xs">
                    {drug.adverseEffects.common!.map((ae, i) => (
                      <li key={i} dir="ltr" className="text-left">
                        • {ae}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {(drug.adverseEffects.serious?.length || 0) > 0 && (
                <div className="p-3 rounded-xl bg-rose-500/5 border border-rose-500/25 space-y-1">
                  <div className="text-[11px] font-extrabold text-rose-700 dark:text-rose-300">
                    خطيرة (Serious)
                  </div>
                  <ul className="space-y-1 text-xs">
                    {drug.adverseEffects.serious!.map((ae, i) => (
                      <li key={i} dir="ltr" className="text-left">
                        • {ae}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {(drug.adverseEffects.rare?.length || 0) > 0 && (
                <div className={subCard}>
                  <div className={`text-[11px] font-extrabold mb-1 ${mutedText}`}>نادرة (Rare)</div>
                  <ul className="space-y-1 text-xs">
                    {drug.adverseEffects.rare!.map((ae, i) => (
                      <li key={i} dir="ltr" className="text-left">
                        • {ae}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          {drug.adverseEffects.summaryAr && (
            <p className={`text-xs ${mutedText}`}>{drug.adverseEffects.summaryAr}</p>
          )}
        </section>
      )}

      {/* 5. Drug Interactions */}
      {drug.drugInteractions.length > 0 && (
        <section id="sec-interactions" className={`${surfaceCard} scroll-mt-20 space-y-3`}>
          <h2 className="text-sm font-extrabold flex items-center gap-2">
            <Zap className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            <span>التداخلات الدوائية (Drug Interactions · {drug.drugInteractions.length})</span>
          </h2>
          <div className="space-y-2.5">
            {drug.drugInteractions.map((inter, idx) => {
              const sev =
                INTERACTION_SEVERITY_STYLE[inter.severity] || INTERACTION_SEVERITY_STYLE.unknown;
              return (
                <div key={idx} className={`${subCard} space-y-1`}>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span dir="ltr" className="text-xs sm:text-sm font-extrabold">
                      {inter.interactingDrug}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${sev.badgeClass}`}>
                      {sev.labelAr}
                    </span>
                  </div>
                  <p dir="ltr" className={`text-xs text-left leading-relaxed ${bodyText}`}>
                    {inter.clinicalEffect}
                  </p>
                  {inter.mechanism && (
                    <div dir="ltr" className={`text-[11px] text-left ${mutedText}`}>
                      <strong>Mechanism:</strong> {inter.mechanism}
                    </div>
                  )}
                  {inter.management && (
                    <div
                      dir="ltr"
                      className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/5 px-2.5 py-1 rounded-lg text-left"
                    >
                      Management: {inter.management}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 6. Special Populations, Toxicity & Monitoring */}
      {(hasSpecialPopulations ||
        drug.toxicityAndOverdose ||
        drug.antidote ||
        drug.monitoringParameters.length > 0) && (
        <section id="sec-special" className={`${surfaceCard} scroll-mt-20 space-y-4`}>
          {hasSpecialPopulations && (
            <div className="space-y-2.5">
              <h2 className="text-sm font-extrabold flex items-center gap-2">
                <Users className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                <span>الفئات الخاصة (Special Populations)</span>
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {[
                  ['الحمل (Pregnancy)', drug.specialPopulations.pregnancy],
                  ['الرضاعة (Lactation)', drug.specialPopulations.lactation],
                  ['الأطفال (Pediatric)', drug.specialPopulations.pediatric],
                  ['كبار السن (Geriatric)', drug.specialPopulations.geriatric],
                  ['القصور الكلوي (Renal)', drug.specialPopulations.renalImpairment],
                  ['القصور الكبدي (Hepatic)', drug.specialPopulations.hepaticImpairment]
                ]
                  .filter(([, v]) => Boolean(v))
                  .map(([label, val]) => (
                    <div key={label} className={subCard}>
                      <div className="text-[11px] font-extrabold text-purple-700 dark:text-purple-300 mb-1">
                        {label}
                      </div>
                      <p dir="ltr" className="text-xs text-left leading-relaxed">
                        {val}
                      </p>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {(drug.toxicityAndOverdose || drug.antidote) && (
            <div className="p-3.5 rounded-xl bg-rose-500/5 border border-rose-500/25 space-y-1.5">
              <div className="text-xs font-extrabold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                <Skull className="w-4 h-4" />
                <span>السمية والجرعة الزائدة والترياق (Toxicity & Antidote)</span>
              </div>
              {drug.toxicityAndOverdose && (
                <p dir="ltr" className="text-xs text-left leading-relaxed">
                  {drug.toxicityAndOverdose}
                </p>
              )}
              {drug.antidote && (
                <div dir="ltr" className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 text-left">
                  Antidote: {drug.antidote}
                </div>
              )}
            </div>
          )}

          {drug.monitoringParameters.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-extrabold flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <span>معايير المراقبة السريرية (Monitoring)</span>
              </div>
              <p dir="ltr" className={`text-xs font-semibold text-left leading-relaxed ${bodyText}`}>
                {drug.monitoringParameters.join(' · ')}
              </p>
            </div>
          )}
        </section>
      )}

      {/* 7. Extended Notes & Reference Tables (Collapsed by default to keep Drug Library concise) */}
      {(drug.medicalExplanations.length > 0 || drug.tables.length > 0) && (
        <section className={`${surfaceCard} space-y-3`}>
          <button
            type="button"
            onClick={() => setShowExtendedDetails((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-right"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Table2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <h2 className="text-xs sm:text-sm font-extrabold">
                Tables & Notes ({drug.tables.length + drug.medicalExplanations.length})
              </h2>
            </div>
            {showExtendedDetails ? (
              <ChevronUp className="w-4 h-4 opacity-60 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 opacity-60 shrink-0" />
            )}
          </button>

          {showExtendedDetails && (
            <div className="space-y-4 pt-2 border-t border-slate-200/60 dark:border-slate-800">
          {drug.medicalExplanations.map((block) => (
            <div
              key={block.id}
              className={`p-3.5 rounded-xl border space-y-1.5 ${
                block.tone === 'warning'
                  ? 'bg-amber-500/10 border-amber-500/30'
                  : block.tone === 'pearl'
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : isFullscreen
                  ? activeThemeSpec.subCardClass
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200/80 dark:border-slate-800'
              }`}
            >
              {(block.title || block.titleAr) && (
                <div className="text-xs font-extrabold">
                  {block.title}
                  {block.titleAr ? ` — ${block.titleAr}` : ''}
                </div>
              )}
              {block.content && (
                <p dir="ltr" className={`text-xs text-left leading-relaxed whitespace-pre-line ${bodyText}`}>
                  {block.content}
                </p>
              )}
              {block.contentAr && (
                <p className="text-xs text-emerald-700 dark:text-emerald-300 leading-relaxed whitespace-pre-line">
                  {block.contentAr}
                </p>
              )}
              {block.items && block.items.length > 0 && (
                <ul className={`list-disc list-inside text-xs space-y-0.5 ${bodyText}`}>
                  {block.items.map((it, i) => (
                    <li key={i} dir="auto">
                      {it}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}

          {drug.tables.map((tbl) => (
            <div key={tbl.id} className="space-y-2">
              <div className="text-xs font-extrabold">
                {tbl.title}
                {tbl.titleAr ? ` · ${tbl.titleAr}` : ''}
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-xs text-left border-collapse" dir="ltr">
                  {tbl.headers.length > 0 && (
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100">
                      <tr>
                        {tbl.headers.map((h, i) => (
                          <th key={i} className="px-3 py-2 font-extrabold border-b border-slate-200 dark:border-slate-700">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    {tbl.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-3 py-2">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {tbl.caption && <div className={`text-[11px] ${mutedText}`}>{tbl.caption}</div>}
            </div>
          ))}
            </div>
          )}
        </section>
      )}

      {/* 8. Scientific Diagrams & Media Gallery + Packaging Guidance */}
      <section id="sec-media" className={`${surfaceCard} scroll-mt-20 space-y-3`}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-sm font-extrabold flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>المخططات العلمية والوسائط ({drug.media?.length || 0})</span>
          </h2>
          <button
            type="button"
            disabled={isAttachingMedia}
            onClick={() => mediaUploadInputRef.current?.click()}
            className="h-8 px-2.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAttachingMedia ? 'جاري الحفظ...' : 'إرفاق مخطط / صورة'}</span>
          </button>
          <input
            ref={mediaUploadInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleAttachMediaFiles}
            className="hidden"
          />
        </div>

        <div className={`p-2.5 rounded-xl border border-slate-200/70 dark:border-slate-800 flex items-start gap-2 text-[11px] leading-relaxed ${mutedText}`}>
          <Info className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
          <span>{PACKAGING_IMAGES_GUIDANCE_AR}</span>
        </div>

        {!drug.media || drug.media.length === 0 ? (
          <div className={`${subCard} border-dashed text-center text-xs py-4 ${mutedText}`}>
            لا توجد مخططات أو صور مرفقة لهذا الدواء حالياً.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {drug.media.map((asset) => {
              const url = resolvedMediaUrls[asset.id] || asset.dataUrl || '';
              return (
                <div
                  key={asset.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col"
                >
                  {url ? (
                    <button
                      type="button"
                      onClick={() => setLightboxMedia({ asset, url })}
                      className="w-full h-44 bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden p-2"
                    >
                      <img
                        src={url}
                        alt={asset.title}
                        className="max-h-full max-w-full object-contain rounded-lg"
                      />
                    </button>
                  ) : (
                    <div className="w-full h-36 flex items-center justify-center text-xs text-slate-400">
                      جاري تحميل الوسيط المحلي...
                    </div>
                  )}
                  <div className="p-2.5 flex items-start justify-between gap-2 border-t border-slate-200/70 dark:border-slate-800">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold truncate">
                        {asset.titleAr || asset.title}
                      </div>
                      {(asset.captionAr || asset.caption) && (
                        <div className={`text-[11px] mt-0.5 ${mutedText}`}>
                          {asset.captionAr || asset.caption}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveMedia(asset.id)}
                      title="حذف الصورة"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-500/10 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 9. Personal Offline Study Notes */}
      <section id="sec-notes" className={`${surfaceCard} scroll-mt-20 space-y-2.5`}>
        <h2 className="text-sm font-extrabold flex items-center gap-2">
          <StickyNote className="w-4 h-4 text-amber-500" />
          <span>ملاحظاتي الدراسية الخاصة (محفوظة محلياً)</span>
        </h2>
        <MobileSafeTextarea
          rows={3}
          dir="auto"
          value={notesDraft}
          onValueChange={setNotesDraft}
          placeholder="أضف ملاحظاتك السريرية أو نقاط الامتحان الخاصة بهذا الدواء..."
          className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs leading-relaxed text-slate-900 dark:text-white"
        />
        <div className="flex justify-end">
          <button
            type="button"
            disabled={isSavingNotes}
            onClick={handleSaveNotes}
            className="h-8 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold"
          >
            {isSavingNotes ? 'جاري الحفظ...' : 'حفظ الملاحظة'}
          </button>
        </div>
      </section>

      {/* 10. References & Record Management */}
      <section id="sec-refs" className={`${surfaceCard} scroll-mt-20 space-y-3`}>
        <h2 className="text-sm font-extrabold flex items-center gap-2">
          <FileCheck2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>المراجع والتوثيق ومعلومات السجل</span>
        </h2>

        {drug.references.length > 0 && (
          <ul className={`space-y-1 text-xs ${bodyText}`}>
            {drug.references.map((ref, i) => (
              <li key={i} dir="ltr" className="text-left">
                • <strong>{ref.title}</strong>
                {ref.source ? ` — ${ref.source}` : ''}
                {ref.year ? ` (${ref.year})` : ''}
              </li>
            ))}
          </ul>
        )}

        <div className={`text-[11px] pt-2 border-t border-slate-200/60 dark:border-slate-800 flex items-center gap-2 flex-wrap ${mutedText}`}>
          <span>المصدر: {drug.dataSource}</span>
          <span>·</span>
          <span>
            المراجعة: <span dir="ltr" className="font-mono">{drug.lastReviewDate}</span>
          </span>
          <span>·</span>
          <span dir="ltr" className="font-mono">v{drug.version}</span>
        </div>

        <div className="pt-2 border-t border-slate-200/60 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
          <span dir="ltr" className={`text-[10px] font-mono truncate ${mutedText}`}>
            ID: {drug.id}
          </span>
          {confirmDelete ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="h-8 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => onDeleteDrug(drug.id)}
                className="h-8 px-3 rounded-lg bg-rose-600 text-white text-xs font-extrabold"
              >
                تأكيد الحذف
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="h-8 px-2.5 rounded-lg text-rose-600 hover:bg-rose-500/10 text-[11px] font-bold inline-flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف الدواء</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );

  return (
    <>
      {isFullscreen ? (
        <div
          style={activeThemeSpec.shellStyle}
          className="fixed inset-0 z-[120] overflow-y-auto flex flex-col transition-colors"
        >
          {/* Sticky Fullscreen Reader Toolbar */}
          <div className="sticky top-0 z-30 border-b border-black/10 dark:border-white/10 backdrop-blur-md bg-inherit px-3 sm:px-5 py-2">
            <div className="max-w-4xl mx-auto flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setIsFullscreen(false)}
                  className="h-8 px-2.5 rounded-lg border border-current/20 hover:bg-black/5 dark:hover:bg-white/10 text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0"
                  title="إنهاء وضع القراءة الكاملة (Esc)"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>تصغير</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsProfileDrawerOpen(true)}
                  className="h-8 w-8 rounded-lg border border-current/20 hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center shrink-0"
                  title="فهرس الأقسام"
                >
                  <ListTree className="w-3.5 h-3.5" />
                </button>
                <span dir="ltr" className="text-xs sm:text-sm font-black truncate max-w-[140px] sm:max-w-[240px]">
                  {drug.genericName}
                </span>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {/* Zoom Controls */}
                <div className="flex items-center gap-0.5 border border-current/15 rounded-lg px-1 py-0.5">
                  <button
                    type="button"
                    onClick={() => setZoomPercent((z) => Math.max(80, z - 10))}
                    disabled={zoomPercent <= 80}
                    className="h-7 w-7 rounded flex items-center justify-center hover:bg-black/5 disabled:opacity-40"
                    title="تصغير الخط"
                    aria-label="تصغير النص"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoomPercent(100)}
                    className="px-1 text-[11px] font-mono font-extrabold"
                    title="إعادة الحجم الطبيعي 100%"
                  >
                    {zoomPercent}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoomPercent((z) => Math.min(170, z + 10))}
                    disabled={zoomPercent >= 170}
                    className="h-7 w-7 rounded flex items-center justify-center hover:bg-black/5 disabled:opacity-40"
                    title="تكبير الخط"
                    aria-label="تكبير النص"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Paper Theme Switcher */}
                <div
                  className="flex items-center gap-1.5 border border-current/15 rounded-lg px-2 py-1"
                  role="radiogroup"
                  aria-label="لون خلفية القراءة"
                >
                  {READER_THEMES.map((themeItem) => (
                    <button
                      key={themeItem.id}
                      type="button"
                      onClick={() => setReaderTheme(themeItem.id)}
                      title={themeItem.labelAr}
                      aria-label={themeItem.labelAr}
                      aria-checked={readerTheme === themeItem.id}
                      role="radio"
                      style={{ backgroundColor: themeItem.swatchBg }}
                      className={`w-4 h-4 rounded-full border transition-transform ${
                        readerTheme === themeItem.id
                          ? 'ring-2 ring-emerald-500 scale-110 border-emerald-600'
                          : 'border-slate-400/70'
                      }`}
                    />
                  ))}
                </div>

                {renderShareDropdown()}
              </div>
            </div>
          </div>

          <div
            className="flex-1 p-3 sm:p-5"
            style={{ zoom: zoomPercent / 100 } as React.CSSProperties}
          >
            {profileContent}
          </div>
        </div>
      ) : (
        profileContent
      )}

      {/* In-Page Popup Card: Section Index & Reader Settings */}
      {isProfileDrawerOpen && (
        <div
          onClick={() => setIsProfileDrawerOpen(false)}
          className="fixed inset-0 z-[125] bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            className="w-full max-w-sm max-h-[82dvh] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <ListTree className="w-4 h-4 text-emerald-600" />
                  <span>فهرس الدواء وأدوات القراءة</span>
                </div>
                <div dir="ltr" className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate text-left">
                  {drug.genericName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsProfileDrawerOpen(false)}
                aria-label="إغلاق"
                className="h-7 w-7 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 flex items-center justify-center shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
              {/* Quick Section Jump List */}
              <div className="space-y-1">
                <div className="px-1 text-[10px] font-extrabold text-slate-400">
                  الانتقال السريع للأقسام
                </div>
                {sectionIndexItems.map((sec) => (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => scrollToSection(sec.id)}
                    className="w-full px-3 py-2 rounded-xl hover:bg-emerald-500/10 text-xs font-bold text-slate-700 dark:text-slate-200 text-right flex items-center justify-between transition-colors"
                  >
                    <span>{sec.label}</span>
                    <span className="text-emerald-600 opacity-60">←</span>
                  </button>
                ))}
              </div>

              {/* Reader Display Preferences */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="px-1 text-[10px] font-extrabold text-slate-400">
                  إعدادات وضع القراءة الكاملة
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsProfileDrawerOpen(false);
                    setIsFullscreen((v) => !v);
                  }}
                  className="w-full h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                >
                  {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  <span>{isFullscreen ? 'إنهاء الشاشة الكاملة' : 'تفعيل الشاشة الكاملة'}</span>
                </button>

                <div className="grid grid-cols-4 gap-1.5">
                  {READER_THEMES.map((themeItem) => (
                    <button
                      key={themeItem.id}
                      type="button"
                      onClick={() => {
                        setReaderTheme(themeItem.id);
                        if (!isFullscreen) setIsFullscreen(true);
                      }}
                      className={`p-2 rounded-xl border text-[10px] font-bold flex flex-col items-center gap-1 transition-colors ${
                        readerTheme === themeItem.id
                          ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <span
                        style={{ backgroundColor: themeItem.swatchBg }}
                        className="w-5 h-5 rounded-full border border-slate-300"
                      />
                      <span className="truncate w-full text-center">{themeItem.labelAr.split(' ')[0]}</span>
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">حجم النص</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setZoomPercent((z) => Math.max(80, z - 10))}
                      className="h-7 w-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-mono font-extrabold min-w-[40px] text-center">
                      {zoomPercent}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setZoomPercent((z) => Math.min(170, z + 10))}
                      className="h-7 w-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Direct Export & Share */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="px-1 text-[10px] font-extrabold text-slate-400">
                  تصدير ومشاركة الدواء
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleExportSingleDrug('pdf', 'save')}
                    className="h-8 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-[11px] font-bold flex items-center justify-center gap-1"
                  >
                    <FileText className="w-3.5 h-3.5 text-emerald-600" />
                    <span>حفظ PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportSingleDrug('png', 'save')}
                    className="h-8 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-[11px] font-bold flex items-center justify-center gap-1"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-emerald-600" />
                    <span>حفظ صورة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportSingleDrug('pdf', 'telegram')}
                    className="col-span-2 h-8 px-2 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-[11px] font-extrabold flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>إرسال PDF إلى تليجرام</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Media Fullscreen Lightbox */}
      {lightboxMedia && (
        <div
          onClick={() => setLightboxMedia(null)}
          className="fixed inset-0 z-[130] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[90dvh] rounded-2xl bg-slate-950 border border-slate-800 overflow-hidden flex flex-col"
          >
            <div className="px-4 py-3 flex items-center justify-between gap-2 border-b border-slate-800">
              <div className="text-xs sm:text-sm font-extrabold text-white truncate">
                {lightboxMedia.asset.titleAr || lightboxMedia.asset.title}
              </div>
              <button
                type="button"
                onClick={() => setLightboxMedia(null)}
                className="h-8 w-8 rounded-lg bg-slate-800 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-white/95 dark:bg-slate-900">
              <img
                src={lightboxMedia.url}
                alt={lightboxMedia.asset.title}
                className="max-h-[72dvh] max-w-full object-contain"
              />
            </div>
            {(lightboxMedia.asset.captionAr || lightboxMedia.asset.caption) && (
              <div className="px-4 py-3 text-xs text-slate-300 border-t border-slate-800">
                {lightboxMedia.asset.captionAr || lightboxMedia.asset.caption}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bidirectional Topic Linker Popup Card */}
      {isTopicLinkModalOpen && onToggleTopicLink && (
        <div
          onClick={() => setIsTopicLinkModalOpen(false)}
          className="fixed inset-0 z-[135] bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm max-h-[80dvh] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-white">
                <Link2 className="w-4 h-4 text-emerald-600" />
                <span>Topics</span>
              </div>
              <button
                type="button"
                onClick={() => setIsTopicLinkModalOpen(false)}
                className="h-7 w-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="p-3 border-b border-slate-100 dark:border-slate-800">
              <input
                type="text"
                dir="auto"
                value={topicLinkQuery}
                onChange={(e) => setTopicLinkQuery(e.target.value)}
                placeholder="Search topics..."
                className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-emerald-500"
              />
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {filteredLinkableTopics.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-400">No topics</div>
              ) : (
                filteredLinkableTopics.map((topic) => {
                  const isExplicitlyLinked =
                    (drug.relatedTopicIds || []).includes(topic.id) ||
                    (topic.relatedDrugIds || []).includes(drug.id);
                  return (
                    <button
                      key={topic.id}
                      type="button"
                      onClick={() => void onToggleTopicLink(drug.id, topic.id)}
                      className={`w-full px-3 py-2 rounded-lg border text-right text-xs font-bold flex items-center justify-between gap-2 transition-colors ${
                        isExplicitlyLinked
                          ? 'bg-emerald-500/10 border-emerald-500 text-emerald-800 dark:text-emerald-200'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <span dir="auto" className="truncate">
                        {topic.titleEn || topic.title}
                      </span>
                      {isExplicitlyLinked && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
