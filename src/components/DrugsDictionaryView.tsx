import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  ChevronLeft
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
import { DrugProfileView } from './DrugProfileView';
import { DrugBarcodeScannerModal } from './DrugBarcodeScannerModal';

interface DrugsDictionaryViewProps {
  onTriggerTTS: (text: string, key: string, lang?: string) => void;
  speakingKey?: string | null;
  onCopyToClipboard: (text: string, key: string, label?: string) => void;
  copiedId?: string | null;
  onOpenDrugImport?: () => void;
  showToast: (message: string, type?: string) => void;
}

export const DrugsDictionaryView: React.FC<DrugsDictionaryViewProps> = ({
  onTriggerTTS,
  speakingKey = null,
  onCopyToClipboard,
  copiedId = null,
  onOpenDrugImport,
  showToast
}) => {
  const [drugs, setDrugs] = useState<DrugRecord[]>(() => loadDrugs());
  const [recentIds, setRecentIds] = useState<string[]>(() => loadRecentDrugIds());
  const [query, setQuery] = useState('');
  const [selectedClass, setSelectedClass] = useState('All');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedDrugId, setSelectedDrugId] = useState<string | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(50);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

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

  const drugClasses = useMemo(() => {
    const classes = Array.from(
      new Set(drugs.map((d) => d.drugClass).filter((c) => Boolean(c && c.trim())))
    ).sort((a, b) => a.localeCompare(b));
    return classes;
  }, [drugs]);

  const filteredDrugs = useMemo(
    () =>
      searchDrugs(drugs, {
        query,
        drugClass: selectedClass,
        favoritesOnly
      }),
    [drugs, query, selectedClass, favoritesOnly]
  );

  const recentDrugs = useMemo(() => {
    const map = new Map(drugs.map((d) => [d.id, d]));
    return recentIds.map((id) => map.get(id)).filter((d): d is DrugRecord => Boolean(d));
  }, [drugs, recentIds]);

  const activeDrug = useMemo(
    () => (selectedDrugId ? drugs.find((d) => d.id === selectedDrugId) || null : null),
    [drugs, selectedDrugId]
  );

  const handleOpenDrug = (drug: DrugRecord) => {
    const updatedRecent = recordRecentDrugId(drug.id);
    setRecentIds(updatedRecent);
    setSelectedDrugId(drug.id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleFav = async (drugId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const next = await toggleFavoriteDrug(drugId);
    setDrugs(next);
  };

  const handleDelete = async (drugId: string) => {
    const next = await deleteDrugById(drugId);
    setDrugs(next);
    setSelectedDrugId(null);
    showToast('تم حذف الدواء من قاعدة البيانات المحلية.');
  };

  if (activeDrug) {
    return (
      <DrugProfileView
        drug={activeDrug}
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

  return (
    <div className="space-y-4 w-full">
      {/* Dedicated Drug Search Bar + Barcode Scan Trigger */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-5 h-5 text-emerald-600 dark:text-emerald-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              dir="auto"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleLimit(50);
              }}
              placeholder="ابحث بالاسم العلمي أو التجاري أو الفئة أو الباركود..."
              aria-label="بحث في قاعدة الأدوية"
              className="w-full min-h-[50px] pr-10 pl-11 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 text-sm text-slate-900 dark:text-white placeholder-slate-400 outline-none transition-colors shadow-xs"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label="مسح البحث"
                className="absolute left-2 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsScannerOpen(true)}
            className="min-h-[50px] px-3.5 sm:px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0 shadow-xs transition-colors"
            title="مسح أو إدخال باركود الدواء"
          >
            <ScanBarcode className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">باركود</span>
          </button>
        </div>

        {/* Filter Row: Favorites + Drug Class Selector */}
        {drugs.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setFavoritesOnly((prev) => !prev)}
              className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
                favoritesOnly
                  ? 'bg-amber-500 text-white border-amber-500'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-white' : 'text-amber-500'}`} />
              <span>المفضلة</span>
            </button>

            {drugClasses.length > 0 && (
              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                aria-label="تصفية حسب الفئة الدوائية"
                className="min-h-[36px] max-w-[230px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none focus:border-emerald-500"
              >
                <option value="All">كل الفئات الدوائية ({drugs.length})</option>
                {drugClasses.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            )}

            {(query || selectedClass !== 'All' || favoritesOnly) && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSelectedClass('All');
                  setFavoritesOnly(false);
                }}
                className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline px-1"
              >
                إعادة ضبط
              </button>
            )}
          </div>
        )}
      </div>

      {/* Empty Database State */}
      {drugs.length === 0 ? (
        <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-center space-y-3 shadow-xs">
          <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
            <Pill className="w-7 h-7" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              قاعدة بيانات الأدوية المحلية فارغة حالياً
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              هذا القسم مخصص بالكامل للأدوية ومنفصل عن المصطلحات الطبية. استورد حزم الأدوية بصيغة{' '}
              <span dir="ltr" className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                JSON · XLSX · ZIP
              </span>{' '}
              من المكتبة للعمل والبحث أوفلاين بالكامل.
            </p>
          </div>
          {onOpenDrugImport && (
            <button
              type="button"
              onClick={onOpenDrugImport}
              className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-2 shadow-xs"
            >
              <Upload className="w-4 h-4" />
              <span>استيراد بيانات الأدوية من المكتبة</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Recently Viewed Drugs (only on default view) */}
          {isDefaultView && recentDrugs.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-xs font-extrabold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-emerald-600" />
                  <span>الأدوية التي تمت مراجعتها مؤخراً ({recentDrugs.length})</span>
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    clearRecentDrugIds();
                    setRecentIds([]);
                  }}
                  className="text-[11px] font-bold text-slate-400 hover:text-rose-500 inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>مسح</span>
                </button>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                {recentDrugs.slice(0, 8).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleOpenDrug(item)}
                    className="min-h-[40px] px-3.5 py-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 text-right shrink-0 transition-colors"
                  >
                    <div dir="ltr" className="text-xs font-extrabold text-slate-900 dark:text-white text-left">
                      {item.genericName}
                    </div>
                    <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                      {item.strengths[0] || item.drugClass}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Drug Results Count */}
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
              الأدوية المتاحة:{' '}
              <strong className="text-emerald-600 dark:text-emerald-400 font-mono">
                {filteredDrugs.length.toLocaleString()}
              </strong>
            </span>
            {onOpenDrugImport && (
              <button
                type="button"
                onClick={onOpenDrugImport}
                className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>استيراد أدوية</span>
              </button>
            )}
          </div>

          {filteredDrugs.length === 0 ? (
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
              <Pill className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200">
                لا توجد أدوية مطابقة للبحث «{query}»
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                جرب البحث بالاسم العلمي أو التجاري أو استخدم مسح الباركود.
              </p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-slate-200/75 dark:divide-slate-800 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-xs">
                {filteredDrugs.slice(0, visibleLimit).map((item) => (
                  <div
                    key={item.id}
                    onClick={() => handleOpenDrug(item)}
                    className="p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 active:bg-emerald-500/10 cursor-pointer flex items-center justify-between gap-3 transition-colors group"
                  >
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => void handleToggleFav(item.id, e)}
                        className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-400 hover:text-amber-500"
                        title="المفضلة"
                      >
                        <Star
                          className={`w-4 h-4 ${
                            item.favorite ? 'fill-amber-400 text-amber-400' : ''
                          }`}
                        />
                      </button>
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="min-w-0 flex items-center gap-2 flex-wrap">
                          <span
                            dir="ltr"
                            className="text-sm sm:text-[15px] font-black text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors"
                          >
                            {item.genericName}
                          </span>
                          {item.genericNameAr && (
                            <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                              ({item.genericNameAr})
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 truncate max-w-[200px]">
                          {item.drugClass}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500 dark:text-slate-400">
                        {item.brandNames.length > 0 && (
                          <span dir="ltr" className="font-bold text-slate-600 dark:text-slate-300">
                            {item.brandNames.slice(0, 3).join(', ')}
                          </span>
                        )}
                        {item.strengths.length > 0 && (
                          <span dir="ltr">· {item.strengths.slice(0, 2).join(' / ')}</span>
                        )}
                        {item.dosageForms.length > 0 && <span>· {item.dosageForms[0]}</span>}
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
                          <FileCheck2 className="w-3.5 h-3.5 text-emerald-600" />
                        )}
                      </div>
                    </div>

                    <ChevronLeft className="w-4 h-4 text-slate-400 shrink-0 group-hover:text-emerald-600" />
                  </div>
                ))}
              </div>

              {filteredDrugs.length > visibleLimit && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + 50)}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold"
                  >
                    عرض المزيد ({filteredDrugs.length - visibleLimit} متبقٍ)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Barcode Scanner & Manual Lookup Modal */}
      <DrugBarcodeScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        drugs={drugs}
        onSelectDrug={handleOpenDrug}
        onSwitchToManualSearch={(q) => {
          if (q) setQuery(q);
          window.setTimeout(() => searchInputRef.current?.focus(), 60);
        }}
        onOpenDrugImport={onOpenDrugImport}
        showToast={showToast}
      />
    </div>
  );
};
