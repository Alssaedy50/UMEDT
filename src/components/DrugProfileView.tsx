import React, { useEffect, useRef, useState } from 'react';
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
  StickyNote
} from 'lucide-react';
import type { DrugMediaAsset, DrugRecord } from '../types/drug';
import {
  attachMediaToDrug,
  getDrugMediaRecord,
  removeMediaFromDrug,
  updateDrugPersonalNotes
} from '../services/drugStorageService';
import { MobileSafeTextarea } from './MobileSafeInput';

interface DrugProfileViewProps {
  drug: DrugRecord;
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
    className:
      'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
  },
  peer_reviewed: {
    labelAr: 'مُراجع علمياً',
    className: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
  },
  draft: {
    labelAr: 'مسودة قيد المراجعة',
    className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
  },
  unverified: {
    labelAr: 'غير موثّق',
    className: 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
  }
};

const INTERACTION_SEVERITY_STYLE: Record<string, { labelAr: string; badgeClass: string }> = {
  contraindicated: {
    labelAr: 'ممنوع تماماً',
    badgeClass: 'bg-rose-600 text-white'
  },
  major: {
    labelAr: 'تداخل خطير (Major)',
    badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
  },
  moderate: {
    labelAr: 'تداخل متوسط (Moderate)',
    badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
  },
  minor: {
    labelAr: 'تداخل بسيط (Minor)',
    badgeClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30'
  },
  unknown: {
    labelAr: 'تداخل سريري',
    badgeClass: 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
  }
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
}

export const DrugProfileView: React.FC<DrugProfileViewProps> = ({
  drug,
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
  const mediaUploadInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setNotesDraft(drug.personalNotes || '');
    setConfirmDelete(false);
  }, [drug.id, drug.personalNotes]);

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
    await updateDrugPersonalNotes(drug.id, notesDraft.trim());
    onDrugUpdated({
      ...drug,
      personalNotes: notesDraft.trim(),
      updatedAt: new Date().toISOString()
    });
    setIsSavingNotes(false);
    showToast('تم حفظ ملاحظاتك الدراسية للدواء أوفلاين.');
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

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-4 pb-6 w-full box-border">
      {/* Sticky Profile Top Bar */}
      <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-extrabold flex items-center gap-1.5 shrink-0"
            >
              <ArrowRight className="w-4 h-4" />
              <span>رجوع</span>
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1
                  dir="ltr"
                  className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight break-words"
                >
                  {drug.genericName}
                </h1>
                {drug.atcCode && (
                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300">
                    ATC: {drug.atcCode}
                  </span>
                )}
              </div>
              {drug.genericNameAr && (
                <div className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {drug.genericNameAr}
                </div>
              )}
              <div className="flex items-center gap-2 flex-wrap mt-1.5">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  {drug.drugClass}
                  {drug.drugClassAr ? ` · ${drug.drugClassAr}` : ''}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-extrabold ${verification.className}`}
                >
                  <FileCheck2 className="w-3 h-3" />
                  <span>{verification.labelAr}</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onTriggerTTS(drug.genericName, `drug-tts-${drug.id}`, 'en-US')}
              className={`min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center transition-colors ${
                speakingKey === `drug-tts-${drug.id}`
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15'
              }`}
              title="نطق الاسم العلمي"
              aria-label={`نطق ${drug.genericName}`}
            >
              <Volume2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onToggleFavorite(drug.id)}
              className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-amber-500/15 text-amber-500 flex items-center justify-center"
              title="المفضلة"
              aria-label="إضافة أو إزالة من المفضلة"
            >
              <Star className={`w-4 h-4 ${drug.favorite ? 'fill-amber-400' : ''}`} />
            </button>
          </div>
        </div>

        {/* Structured Product Identity Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
          {drug.brandNames.length > 0 && (
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
              <div className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400 mb-1">
                الأسماء التجارية (Brand Names)
              </div>
              <div dir="ltr" className="text-xs font-bold text-slate-800 dark:text-slate-100 text-left">
                {drug.brandNames.join(' · ')}
              </div>
            </div>
          )}

          {(drug.strengths.length > 0 || drug.dosageForms.length > 0) && (
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
              <div className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400 mb-1">
                التراكيز والأشكال الصيدلانية
              </div>
              <div dir="ltr" className="text-xs font-bold text-slate-800 dark:text-slate-100 text-left">
                {[drug.strengths.join(', '), drug.dosageForms.join(', '), drug.routesOfAdministration?.join(', ')]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
          )}

          {drug.manufacturers.length > 0 && (
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
              <div className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400 mb-1">
                الشركات المصنعة (Manufacturers)
              </div>
              <div dir="ltr" className="text-xs font-bold text-slate-800 dark:text-slate-100 text-left">
                {drug.manufacturers.join(' · ')}
              </div>
            </div>
          )}
        </div>

        {/* Linked Product Barcodes */}
        {drug.barcodes.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-slate-100 dark:border-slate-800">
            <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-slate-500 dark:text-slate-400">
              <ScanBarcode className="w-3.5 h-3.5 text-emerald-600" />
              <span>الباركود المرتبط:</span>
            </span>
            {drug.barcodes.map((bc) => (
              <button
                key={bc}
                type="button"
                onClick={() => onCopyToClipboard(bc, `bc-${bc}`, 'الباركود')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-emerald-500/15 dark:bg-slate-800 text-xs font-mono font-bold text-slate-800 dark:text-slate-200 transition-colors"
              >
                <span dir="ltr">{bc}</span>
                {copiedId === `bc-${bc}` ? (
                  <Check className="w-3 h-3 text-emerald-600" />
                ) : (
                  <Copy className="w-3 h-3 text-slate-400" />
                )}
              </button>
            ))}
          </div>
        )}

        {/* Quick Section Navigation Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-1 border-t border-slate-100 dark:border-slate-800 no-scrollbar">
          {[
            ['sec-pd', 'آلية العمل'],
            ['sec-pk', 'الحركية ADME'],
            ['sec-indications', 'الاستطبابات والجرعة'],
            ['sec-safety', 'الموانع والأعراض'],
            ['sec-interactions', 'التداخلات'],
            ['sec-special', 'الفئات الخاصة والسمية'],
            ['sec-media', `الوسائط (${drug.media?.length || 0})`],
            ['sec-refs', 'المراجع']
          ].map(([secId, label]) => (
            <button
              key={secId}
              type="button"
              onClick={() => scrollToSection(secId)}
              className="min-h-[34px] px-3 py-1 rounded-xl bg-slate-100 hover:bg-emerald-500/15 dark:bg-slate-800 dark:hover:bg-emerald-500/20 text-[11px] font-extrabold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 transition-colors"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Boxed Warning Alert */}
      {drug.boxedWarning && (
        <div className="rounded-3xl bg-rose-500/10 border-2 border-rose-500/50 p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300 font-black text-xs sm:text-sm">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <span>تحذير سريري هام (Boxed Warning)</span>
          </div>
          <p dir="auto" className="text-xs sm:text-sm font-bold text-rose-900 dark:text-rose-100 leading-relaxed">
            {drug.boxedWarning}
          </p>
        </div>
      )}

      {/* Overview */}
      {(drug.overview || drug.overviewAr) && (
        <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 space-y-2 shadow-xs">
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>نظرة عامة (Overview)</span>
          </h2>
          {drug.overview && (
            <p dir="ltr" className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed text-left">
              {drug.overview}
            </p>
          )}
          {drug.overviewAr && (
            <p className="text-xs sm:text-sm text-emerald-800 dark:text-emerald-300 leading-relaxed bg-emerald-500/5 rounded-2xl p-3">
              {drug.overviewAr}
            </p>
          )}
        </section>
      )}

      {/* 1. Pharmacodynamics & Mechanism of Action */}
      <section
        id="sec-pd"
        className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 space-y-3 shadow-xs scroll-mt-20"
      >
        <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
          <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>الديناميكا الدوائية وآلية العمل (Pharmacodynamics & MOA)</span>
        </h2>

        <div className="space-y-2.5">
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
            <div className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-400">
              آلية العمل (Mechanism of Action)
            </div>
            <p dir="ltr" className="text-xs sm:text-sm text-slate-800 dark:text-slate-100 leading-relaxed text-left">
              {drug.mechanismOfAction}
            </p>
            {drug.mechanismOfActionAr && (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed pt-1 border-t border-slate-200/70 dark:border-slate-800">
                {drug.mechanismOfActionAr}
              </p>
            )}
          </div>

          {(drug.pharmacodynamics || drug.pharmacodynamicsAr) && (
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
              <div className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400">
                الديناميكا الدوائية (Pharmacodynamics)
              </div>
              {drug.pharmacodynamics && (
                <p dir="ltr" className="text-xs sm:text-sm text-slate-800 dark:text-slate-100 leading-relaxed text-left">
                  {drug.pharmacodynamics}
                </p>
              )}
              {drug.pharmacodynamicsAr && (
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {drug.pharmacodynamicsAr}
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 2. Pharmacokinetics (ADME) */}
      {hasPk && (
        <section
          id="sec-pk"
          className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 space-y-3 shadow-xs scroll-mt-20"
        >
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <span>الحركية الدوائية (Pharmacokinetics — ADME)</span>
          </h2>

          {/* Key Numeric Metrics Strip */}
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
                    className="p-2.5 rounded-2xl bg-sky-500/5 border border-sky-500/20"
                  >
                    <div className="text-[10px] font-extrabold text-sky-700 dark:text-sky-300">
                      {label}
                    </div>
                    <div dir="auto" className="text-xs font-bold text-slate-900 dark:text-white mt-0.5">
                      {val}
                    </div>
                  </div>
                ))}
            </div>
          )}

          {/* ADME 4-Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[
              ['A · الامتصاص (Absorption)', drug.pharmacokinetics.absorption],
              ['D · التوزّع (Distribution)', drug.pharmacokinetics.distribution],
              ['M · الأيض (Metabolism)', drug.pharmacokinetics.metabolism],
              ['E · الإطراح (Elimination)', drug.pharmacokinetics.elimination]
            ]
              .filter(([, val]) => Boolean(val))
              .map(([label, val]) => (
                <div
                  key={label}
                  className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-1"
                >
                  <div className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                    {label}
                  </div>
                  <p dir="ltr" className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed text-left">
                    {val}
                  </p>
                </div>
              ))}
          </div>

          {(drug.pharmacokinetics.summary || drug.pharmacokinetics.summaryAr) && (
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200 leading-relaxed space-y-1">
              {drug.pharmacokinetics.summary && <p dir="ltr" className="text-left">{drug.pharmacokinetics.summary}</p>}
              {drug.pharmacokinetics.summaryAr && <p>{drug.pharmacokinetics.summaryAr}</p>}
            </div>
          )}
        </section>
      )}

      {/* 3. Indications & Dosage */}
      <section
        id="sec-indications"
        className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-xs scroll-mt-20"
      >
        {drug.indications.length > 0 && (
          <div className="space-y-2">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Stethoscope className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>الاستطبابات والاستخدامات السريرية (Indications)</span>
            </h2>
            <ul className="space-y-1.5 list-disc list-inside text-xs sm:text-sm text-slate-800 dark:text-slate-100">
              {drug.indications.map((ind, i) => (
                <li key={i} dir="ltr" className="text-left leading-relaxed">
                  {ind}
                </li>
              ))}
            </ul>
            {drug.indicationsAr && drug.indicationsAr.length > 0 && (
              <div className="p-3 rounded-2xl bg-emerald-500/5 border border-emerald-500/20 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                {drug.indicationsAr.map((ar, idx) => (
                  <div key={idx}>• {ar}</div>
                ))}
              </div>
            )}
          </div>
        )}

        {hasDosage && (
          <div className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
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
                ['إرشادات الإعطاء (Administration)', drug.dosageAndAdministration.administrationNotes]
              ]
                .filter(([, val]) => Boolean(val))
                .map(([label, val]) => (
                  <div
                    key={label}
                    className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-1"
                  >
                    <div className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-400">
                      {label}
                    </div>
                    <p dir="ltr" className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed text-left">
                      {val}
                    </p>
                  </div>
                ))}
            </div>
            {drug.dosageAndAdministration.notesAr && (
              <p className="text-xs text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 p-3 rounded-2xl">
                {drug.dosageAndAdministration.notesAr}
              </p>
            )}
          </div>
        )}
      </section>

      {/* 4. Contraindications, Precautions & Adverse Effects */}
      {(drug.contraindications.length > 0 ||
        drug.precautions.length > 0 ||
        (drug.warnings?.length || 0) > 0 ||
        hasAdverse) && (
        <section
          id="sec-safety"
          className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-xs scroll-mt-20"
        >
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>موانع الاستعمال والاحتياطات والأعراض الجانبية</span>
          </h2>

          {drug.contraindications.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-rose-500/5 border border-rose-500/25 space-y-1.5">
              <div className="text-xs font-extrabold text-rose-700 dark:text-rose-300">
                موانع الاستعمال (Contraindications)
              </div>
              <ul className="space-y-1 list-disc list-inside text-xs text-slate-800 dark:text-slate-100">
                {drug.contraindications.map((item, i) => (
                  <li key={i} dir="ltr" className="text-left">
                    {item}
                  </li>
                ))}
              </ul>
              {drug.contraindicationsAr && drug.contraindicationsAr.length > 0 && (
                <div className="pt-1 text-xs text-rose-800 dark:text-rose-200 space-y-0.5">
                  {drug.contraindicationsAr.map((ar, i) => (
                    <div key={i}>• {ar}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          {(drug.precautions.length > 0 || (drug.warnings?.length || 0) > 0) && (
            <div className="p-3.5 rounded-2xl bg-amber-500/5 border border-amber-500/25 space-y-1.5">
              <div className="text-xs font-extrabold text-amber-800 dark:text-amber-300">
                الاحتياطات والتحذيرات (Precautions & Warnings)
              </div>
              <ul className="space-y-1 list-disc list-inside text-xs text-slate-800 dark:text-slate-100">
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
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
                  <div className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                    شائعة (Common)
                  </div>
                  <ul className="space-y-1 text-xs text-slate-800 dark:text-slate-100">
                    {drug.adverseEffects.common!.map((ae, i) => (
                      <li key={i} dir="ltr" className="text-left">
                        • {ae}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {(drug.adverseEffects.serious?.length || 0) > 0 && (
                <div className="p-3 rounded-2xl bg-rose-500/5 border border-rose-500/25 space-y-1.5">
                  <div className="text-[11px] font-extrabold text-rose-700 dark:text-rose-300">
                    خطيرة (Serious)
                  </div>
                  <ul className="space-y-1 text-xs text-slate-800 dark:text-slate-100">
                    {drug.adverseEffects.serious!.map((ae, i) => (
                      <li key={i} dir="ltr" className="text-left">
                        • {ae}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {(drug.adverseEffects.rare?.length || 0) > 0 && (
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
                  <div className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400">
                    نادرة (Rare)
                  </div>
                  <ul className="space-y-1 text-xs text-slate-800 dark:text-slate-100">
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
            <p className="text-xs text-slate-600 dark:text-slate-300">{drug.adverseEffects.summaryAr}</p>
          )}
        </section>
      )}

      {/* 5. Drug Interactions */}
      {drug.drugInteractions.length > 0 && (
        <section
          id="sec-interactions"
          className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 space-y-3 shadow-xs scroll-mt-20"
        >
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Zap className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            <span>التداخلات الدوائية (Drug Interactions · {drug.drugInteractions.length})</span>
          </h2>
          <div className="space-y-2.5">
            {drug.drugInteractions.map((inter, idx) => {
              const sev =
                INTERACTION_SEVERITY_STYLE[inter.severity] || INTERACTION_SEVERITY_STYLE.unknown;
              return (
                <div
                  key={idx}
                  className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span dir="ltr" className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                      {inter.interactingDrug}
                    </span>
                    <span className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${sev.badgeClass}`}>
                      {sev.labelAr}
                    </span>
                  </div>
                  <p dir="ltr" className="text-xs text-slate-700 dark:text-slate-200 text-left leading-relaxed">
                    {inter.clinicalEffect}
                  </p>
                  {inter.mechanism && (
                    <div dir="ltr" className="text-[11px] text-slate-500 dark:text-slate-400 text-left">
                      <strong>Mechanism:</strong> {inter.mechanism}
                    </div>
                  )}
                  {inter.management && (
                    <div
                      dir="ltr"
                      className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/5 px-2.5 py-1.5 rounded-xl text-left"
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
        <section
          id="sec-special"
          className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-xs scroll-mt-20"
        >
          {hasSpecialPopulations && (
            <div className="space-y-2.5">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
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
                    <div
                      key={label}
                      className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-1"
                    >
                      <div className="text-[11px] font-extrabold text-purple-700 dark:text-purple-300">
                        {label}
                      </div>
                      <p dir="ltr" className="text-xs text-slate-800 dark:text-slate-100 text-left leading-relaxed">
                        {val}
                      </p>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {(drug.toxicityAndOverdose || drug.antidote) && (
            <div className="p-3.5 rounded-2xl bg-rose-500/5 border border-rose-500/25 space-y-2">
              <div className="text-xs font-extrabold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                <Skull className="w-4 h-4" />
                <span>السمية والجرعة الزائدة والترياق (Toxicity & Antidote)</span>
              </div>
              {drug.toxicityAndOverdose && (
                <p dir="ltr" className="text-xs text-slate-800 dark:text-slate-100 text-left leading-relaxed">
                  {drug.toxicityAndOverdose}
                </p>
              )}
              {drug.antidote && (
                <div dir="ltr" className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 text-left">
                  Antidote / Management: {drug.antidote}
                </div>
              )}
            </div>
          )}

          {drug.monitoringParameters.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <span>معايير المراقبة السريرية (Monitoring Parameters)</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {drug.monitoringParameters.map((m, idx) => (
                  <span
                    key={idx}
                    dir="ltr"
                    className="px-3 py-1.5 rounded-xl bg-sky-500/10 border border-sky-500/20 text-xs font-bold text-slate-800 dark:text-slate-100"
                  >
                    {m}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 7. Rich Medical Explanations & Clinical Tables */}
      {(drug.medicalExplanations.length > 0 || drug.tables.length > 0) && (
        <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-xs">
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Table2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>الشروحات الطبية والجداول السريرية</span>
          </h2>

          {drug.medicalExplanations.map((block) => (
            <div
              key={block.id}
              className={`p-3.5 rounded-2xl border space-y-1.5 ${
                block.tone === 'warning'
                  ? 'bg-amber-500/10 border-amber-500/30'
                  : block.tone === 'pearl'
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200/80 dark:border-slate-800'
              }`}
            >
              {(block.title || block.titleAr) && (
                <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                  {block.title}
                  {block.titleAr ? ` — ${block.titleAr}` : ''}
                </div>
              )}
              {block.content && (
                <p dir="ltr" className="text-xs text-slate-700 dark:text-slate-200 text-left leading-relaxed whitespace-pre-line">
                  {block.content}
                </p>
              )}
              {block.contentAr && (
                <p className="text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed whitespace-pre-line">
                  {block.contentAr}
                </p>
              )}
              {block.items && block.items.length > 0 && (
                <ul className="list-disc list-inside text-xs text-slate-700 dark:text-slate-200 space-y-0.5">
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
              <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                {tbl.title}
                {tbl.titleAr ? ` · ${tbl.titleAr}` : ''}
              </div>
              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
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
                      <tr key={rIdx} className="bg-white dark:bg-slate-900">
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-3 py-2 text-slate-700 dark:text-slate-200">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {tbl.caption && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{tbl.caption}</div>
              )}
            </div>
          ))}
        </section>
      )}

      {/* 8. Images, Diagrams & Offline Media Gallery */}
      <section
        id="sec-media"
        className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 space-y-3 shadow-xs scroll-mt-20"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>الصور والمخططات والوسائط ({drug.media?.length || 0})</span>
          </h2>
          <button
            type="button"
            disabled={isAttachingMedia}
            onClick={() => mediaUploadInputRef.current?.click()}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAttachingMedia ? 'جاري الحفظ...' : 'إرفاق صور/مخططات'}</span>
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

        {!drug.media || drug.media.length === 0 ? (
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
            لا توجد صور أو مخططات مرتبطة بهذا الدواء بعد. يمكنك استيراد حزمة ZIP دوائية أو إرفاق صور محلياً هنا.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {drug.media.map((asset) => {
              const url = resolvedMediaUrls[asset.id] || asset.dataUrl || '';
              return (
                <div
                  key={asset.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 overflow-hidden flex flex-col"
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
                  <div className="p-3 flex items-start justify-between gap-2 border-t border-slate-200/70 dark:border-slate-800">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                        {asset.titleAr || asset.title}
                      </div>
                      {(asset.captionAr || asset.caption) && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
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
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 space-y-2.5 shadow-xs">
        <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
          <StickyNote className="w-4 h-4 text-amber-500" />
          <span>ملاحظاتي الدراسية الخاصة (محفوظة محلياً)</span>
        </h2>
        <MobileSafeTextarea
          rows={3}
          dir="auto"
          value={notesDraft}
          onValueChange={setNotesDraft}
          placeholder="أضف ملاحظاتك السريرية أو نقاط الامتحان الخاصة بهذا الدواء..."
          className="w-full p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs leading-relaxed text-slate-900 dark:text-white"
        />
        <div className="flex justify-end">
          <button
            type="button"
            disabled={isSavingNotes}
            onClick={handleSaveNotes}
            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold"
          >
            {isSavingNotes ? 'جاري الحفظ...' : 'حفظ الملاحظة'}
          </button>
        </div>
      </section>

      {/* 10. References, Data Source, Review Date & Record Management */}
      <section
        id="sec-refs"
        className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 space-y-3 shadow-xs scroll-mt-20"
      >
        <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
          <FileCheck2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>المراجع والتوثيق ومعلومات السجل</span>
        </h2>

        {drug.references.length > 0 && (
          <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
            {drug.references.map((ref, i) => (
              <li key={i} dir="ltr" className="text-left">
                • <strong>{ref.title}</strong>
                {ref.source ? ` — ${ref.source}` : ''}
                {ref.year ? ` (${ref.year})` : ''}
              </li>
            ))}
          </ul>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950">
            <div className="text-slate-400 font-bold">مصدر البيانات</div>
            <div className="font-extrabold text-slate-800 dark:text-slate-200 mt-0.5 truncate">
              {drug.dataSource}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950">
            <div className="text-slate-400 font-bold">حالة التوثيق</div>
            <div className="font-extrabold text-slate-800 dark:text-slate-200 mt-0.5">
              {verification.labelAr}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950">
            <div className="text-slate-400 font-bold">آخر مراجعة</div>
            <div dir="ltr" className="font-mono font-extrabold text-slate-800 dark:text-slate-200 mt-0.5 text-left">
              {drug.lastReviewDate}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950">
            <div className="text-slate-400 font-bold">إصدار السجل</div>
            <div dir="ltr" className="font-mono font-extrabold text-slate-800 dark:text-slate-200 mt-0.5 text-left">
              v{drug.version}
            </div>
          </div>
        </div>

        {/* Delete Drug Confirmation */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
          <span dir="ltr" className="text-[10px] font-mono text-slate-400 truncate">
            ID: {drug.id}
          </span>
          {confirmDelete ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="min-h-[34px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => onDeleteDrug(drug.id)}
                className="min-h-[34px] px-3 rounded-xl bg-rose-600 text-white text-xs font-extrabold"
              >
                تأكيد حذف الدواء
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="min-h-[34px] px-3 rounded-xl text-rose-600 hover:bg-rose-500/10 text-xs font-bold inline-flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف الدواء محلياً</span>
            </button>
          )}
        </div>
      </section>

      {/* Media Fullscreen Lightbox */}
      {lightboxMedia && (
        <div
          onClick={() => setLightboxMedia(null)}
          className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[90dvh] rounded-3xl bg-slate-950 border border-slate-800 overflow-hidden flex flex-col"
          >
            <div className="px-4 py-3 flex items-center justify-between gap-2 border-b border-slate-800">
              <div className="text-xs sm:text-sm font-extrabold text-white truncate">
                {lightboxMedia.asset.titleAr || lightboxMedia.asset.title}
              </div>
              <button
                type="button"
                onClick={() => setLightboxMedia(null)}
                className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-800 text-white flex items-center justify-center"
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
    </div>
  );
};
