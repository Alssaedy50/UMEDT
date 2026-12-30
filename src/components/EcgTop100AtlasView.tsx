import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Folder,
  GraduationCap,
  RotateCcw,
  Search,
  Shuffle,
  SlidersHorizontal,
  X,
  XCircle
} from 'lucide-react';
import {
  TOP_100_ECG_CASES,
  TOP_100_TRACKS,
  getDueAtlasCases,
  getStudentAccuracyStats,
  type AtlasDifficulty,
  type Top100EcgCase,
  type Top100ProgressState
} from '../data/ecgTop100Atlas';
import type { EcgCoachMode } from '../services/ecgGuidedCoachService';
import type { CustomEcgTrack, SavedEcgCase } from '../services/ecgStorageService';
import { usePracticalArabicEnabled } from '../services/ecgLanguagePref';

interface EcgTop100AtlasViewProps {
  progress: Top100ProgressState;
  promotedCases?: SavedEcgCase[];
  customTracks?: CustomEcgTrack[];
  onLaunchCase: (atlasCase: Top100EcgCase, mode: EcgCoachMode) => void;
  onLaunchPromotedCase?: (savedCase: SavedEcgCase, mode: EcgCoachMode) => void;
  onRemovePromotedCase?: (caseId: string) => void;
  onStartRandomExam: (cases: Top100EcgCase[]) => void;
}

type SelectedActionTarget =
  | { kind: 'atlas'; item: Top100EcgCase }
  | { kind: 'promoted'; item: SavedEcgCase };

export const EcgTop100AtlasView: React.FC<EcgTop100AtlasViewProps> = ({
  progress,
  promotedCases = [],
  customTracks = [],
  onLaunchCase,
  onLaunchPromotedCase,
  onRemovePromotedCase,
  onStartRandomExam
}) => {
  const [arabicEnabled] = usePracticalArabicEnabled();
  const [openFolderId, setOpenFolderId] = useState<string | null>(null);
  const [selectedDiff, setSelectedDiff] = useState<'all' | AtlasDifficulty>('all');
  const [onlyMissed, setOnlyMissed] = useState<boolean>(false);
  const [filterModalOpen, setFilterModalOpen] = useState<boolean>(false);
  const [actionTarget, setActionTarget] = useState<SelectedActionTarget | null>(null);
  const [query, setQuery] = useState<string>('');

  const masteredSet = useMemo(() => new Set(progress.masteredIds), [progress.masteredIds]);
  const missedSet = useMemo(() => new Set(progress.missedIds), [progress.missedIds]);

  const activeFilterCount = (selectedDiff !== 'all' ? 1 : 0) + (onlyMissed ? 1 : 0);
  const isShowingCases = openFolderId !== null || query.trim().length > 0 || activeFilterCount > 0;

  const openFolderTitle = useMemo(() => {
    if (!openFolderId) return '';
    const builtIn = TOP_100_TRACKS.find((t) => t.id === openFolderId);
    if (builtIn) return `${builtIn.number}. ${builtIn.shortLabel}`;
    const custom = customTracks.find((t) => t.id === openFolderId);
    return custom ? custom.titleEn : '';
  }, [openFolderId, customTracks]);

  const filteredBuiltIn = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TOP_100_ECG_CASES.filter((c) => {
      if (openFolderId && c.trackId !== openFolderId) return false;
      if (selectedDiff !== 'all' && c.difficulty !== selectedDiff) return false;
      if (onlyMissed && !missedSet.has(c.id)) return false;
      if (q) {
        const hay = `${c.id} ${c.titleEn} ${c.titleAr} ${c.patientInfo} ${c.actionTag}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [openFolderId, selectedDiff, onlyMissed, query, missedSet]);

  const filteredPromoted = useMemo(() => {
    const q = query.trim().toLowerCase();
    return promotedCases.filter((c) => {
      if (openFolderId && (c.bankTrackId || 'mixed_clinical') !== openFolderId) return false;
      if (onlyMissed) return false;
      if (q) {
        const hay = `${c.titleEn} ${c.titleAr} ${c.bankTrackName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [promotedCases, openFolderId, onlyMissed, query]);

  const masteredPct = Math.round((masteredSet.size / TOP_100_ECG_CASES.length) * 100);
  const dueCases = useMemo(() => getDueAtlasCases(progress), [progress]);
  const studentStats = useMemo(() => getStudentAccuracyStats(progress), [progress]);

  const handleRandomExam = () => {
    const pool = filteredBuiltIn.length >= 5 ? filteredBuiltIn : TOP_100_ECG_CASES;
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    onStartRandomExam(shuffled.slice(0, Math.min(10, shuffled.length)));
  };

  const handleLaunchFromModal = (mode: EcgCoachMode) => {
    if (!actionTarget) return;
    const target = actionTarget;
    setActionTarget(null);
    if (target.kind === 'atlas') {
      onLaunchCase(target.item, mode);
    } else {
      onLaunchPromotedCase?.(target.item, mode);
    }
  };

  return (
    <div dir="ltr" className="space-y-2.5">
      {/* Single Clean Toolbar: Search + Pop-up Filter + Random */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-2.5 space-y-2">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search..."
              className="w-full h-9 pl-8 pr-7 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200/70 dark:border-slate-700/70 focus:outline-none focus:border-rose-500"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setFilterModalOpen(true)}
            aria-label="Filter"
            className={`h-9 px-2.5 rounded-xl border text-[11px] font-extrabold flex items-center gap-1 shrink-0 transition-colors ${
              activeFilterCount > 0
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                : 'bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 border-slate-200/70 dark:border-slate-700/70'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filter</span>
            {activeFilterCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-rose-500 text-white text-[9.5px] font-black flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleRandomExam}
            title="Random Exam"
            className="h-9 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-extrabold flex items-center gap-1 shrink-0 transition-colors"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span>Random</span>
          </button>
        </div>

        {/* Mastery Bar + Persistent Accuracy & Spaced-Repetition Due Launcher */}
        <div className="flex items-center gap-2 px-0.5">
          <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${masteredPct}%` }}
            />
          </div>
          <span className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400 shrink-0">
            {masteredSet.size}/{TOP_100_ECG_CASES.length}
            {studentStats.accuracyPct !== null ? ` • ${studentStats.accuracyPct}%` : ''}
          </span>
          {dueCases.length > 0 && (
            <button
              type="button"
              onClick={() => onStartRandomExam(dueCases.slice(0, 10))}
              className="px-2 py-0.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-[10px] font-extrabold shrink-0 transition-colors"
            >
              Due ({dueCases.length})
            </button>
          )}
        </div>
      </div>

      {/* FOLDER VIEW (Default Clean Folders: 10 Built-in + Custom Folders) */}
      {!isShowingCases ? (
        <div className="grid grid-cols-1 gap-1.5">
          {customTracks.map((ct) => {
            const cnt = promotedCases.filter((c) => c.bankTrackId === ct.id).length;
            return (
              <button
                key={ct.id}
                type="button"
                onClick={() => setOpenFolderId(ct.id)}
                className="w-full text-left rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-300/70 dark:border-emerald-800/60 px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <Folder className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-extrabold text-slate-900 dark:text-white truncate">
                      {ct.titleEn}
                    </div>
                    <div className="text-[10.5px] font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                      {cnt}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              </button>
            );
          })}

          {TOP_100_TRACKS.map((tr) => {
            const trackCases = TOP_100_ECG_CASES.filter((c) => c.trackId === tr.id);
            const extraCount = promotedCases.filter((c) => c.bankTrackId === tr.id).length;
            const totalInFolder = trackCases.length + extraCount;
            const doneCount = trackCases.filter((c) => masteredSet.has(c.id)).length;
            const pct = trackCases.length > 0 ? Math.round((doneCount / trackCases.length) * 100) : 0;

            return (
              <button
                key={tr.id}
                type="button"
                onClick={() => setOpenFolderId(tr.id)}
                className="w-full text-left rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/80 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                    <Folder className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-extrabold text-slate-900 dark:text-white truncate">
                        {tr.number}. {tr.shortLabel}
                      </span>
                      <span className="text-[10.5px] font-mono font-bold text-slate-500 dark:text-slate-400 shrink-0">
                        {totalInFolder}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <div className="flex-1 h-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-[9.5px] font-mono font-bold text-slate-400 shrink-0">
                        {doneCount}/{trackCases.length}
                      </span>
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            );
          })}
        </div>
      ) : (
        /* CASES INSIDE OPEN FOLDER OR SEARCH RESULTS */
        <div className="space-y-2">
          {openFolderId && (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setOpenFolderId(null)}
                className="h-8 px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Folders</span>
              </button>
              <span className="text-xs font-black text-slate-900 dark:text-white truncate">
                {openFolderTitle} ({filteredBuiltIn.length + filteredPromoted.length})
              </span>
            </div>
          )}

          {/* Promoted Verified User Cases (Icon-Only Checkmark) */}
          {filteredPromoted.length > 0 && (
            <div className="space-y-1.5">
              {filteredPromoted.map((saved) => (
                <button
                  key={saved.id}
                  type="button"
                  onClick={() => setActionTarget({ kind: 'promoted', item: saved })}
                  className="w-full text-left rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-300/70 dark:border-emerald-800/60 px-3 py-2.5 flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <CheckCircle2
                      className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                      aria-label="Verified"
                    />
                    <div className="text-[13px] font-extrabold text-slate-900 dark:text-white leading-snug line-clamp-2">
                      {saved.titleEn || saved.titleAr}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                </button>
              ))}
            </div>
          )}

          {/* Built-in Cases */}
          <div className="space-y-1.5">
            {filteredBuiltIn.map((item) => {
              const isMastered = masteredSet.has(item.id);
              const isMissed = missedSet.has(item.id);
              const diffCls =
                item.difficulty === 'Basic'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : item.difficulty === 'Intermediate'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-rose-600 dark:text-rose-400';

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActionTarget({ kind: 'atlas', item })}
                  className="w-full text-left rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/80 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-extrabold text-slate-900 dark:text-white leading-snug line-clamp-2">
                      {item.titleEn}
                    </div>
                    {arabicEnabled && (
                      <div
                        dir="rtl"
                        className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate mt-0.5"
                      >
                        {item.titleAr}
                      </div>
                    )}
                    <div className="flex items-center gap-1.5 mt-1 text-[10px] font-bold text-slate-500 dark:text-slate-400">
                      <span className="font-mono font-black text-rose-600 dark:text-rose-400">
                        {item.id}
                      </span>
                      <span>•</span>
                      <span className={diffCls}>{item.difficulty}</span>
                      {isMastered && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                      {!isMastered && isMissed && <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              );
            })}

            {filteredBuiltIn.length === 0 && filteredPromoted.length === 0 && (
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-6 text-center text-xs font-bold text-slate-500">
                No matches.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pop-up Modal 1: Filter (Level & Missed) */}
      {filterModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-3"
          onClick={() => setFilterModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-sm font-black text-slate-900 dark:text-white">Filter</span>
              <div className="flex items-center gap-2">
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDiff('all');
                      setOnlyMissed(false);
                    }}
                    className="text-[11px] font-extrabold text-rose-600 dark:text-rose-400"
                  >
                    Reset
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFilterModalOpen(false)}
                  aria-label="Close"
                  className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 space-y-3">
              <div className="grid grid-cols-2 gap-1.5">
                {(['all', 'Basic', 'Intermediate', 'Advanced'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSelectedDiff(d)}
                    className={`h-9 px-3 rounded-xl text-xs font-extrabold transition-colors ${
                      selectedDiff === d
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {d === 'all' ? 'All' : d}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setOnlyMissed((v) => !v)}
                className={`w-full h-9 px-3 rounded-xl text-xs font-extrabold transition-colors ${
                  onlyMissed
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                Missed ({missedSet.size})
              </button>
            </div>

            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setFilterModalOpen(false)}
                className="w-full h-10 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pop-up Modal 2: Case Mode Picker */}
      {actionTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-3"
          onClick={() => setActionTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-black text-slate-900 dark:text-white leading-snug">
                  {actionTarget.kind === 'atlas'
                    ? actionTarget.item.titleEn
                    : actionTarget.item.titleEn || actionTarget.item.titleAr}
                </div>
                <div className="text-[10.5px] font-mono font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                  {actionTarget.kind === 'atlas'
                    ? `${actionTarget.item.id} • ${actionTarget.item.difficulty}`
                    : actionTarget.item.bankTrackName || ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActionTarget(null)}
                aria-label="Close"
                className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 space-y-2">
              <button
                type="button"
                onClick={() => handleLaunchFromModal('learn')}
                className="w-full h-11 px-3.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4" />
                  <span>Learn</span>
                </span>
                <ChevronRight className="w-4 h-4 opacity-80" />
              </button>

              <button
                type="button"
                onClick={() => handleLaunchFromModal('guided')}
                className="w-full h-11 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  <GraduationCap className="w-4 h-4" />
                  <span>Train</span>
                </span>
                <ChevronRight className="w-4 h-4 opacity-80" />
              </button>

              <button
                type="button"
                onClick={() => handleLaunchFromModal('exam')}
                className="w-full h-11 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4" />
                  <span>Exam</span>
                </span>
                <ChevronRight className="w-4 h-4 opacity-80" />
              </button>

              {actionTarget.kind === 'promoted' && onRemovePromotedCase && (
                <button
                  type="button"
                  onClick={() => {
                    const id = actionTarget.item.id;
                    setActionTarget(null);
                    onRemovePromotedCase(id);
                  }}
                  className="w-full h-10 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-500/15 text-slate-700 dark:text-slate-200 hover:text-rose-500 text-xs font-extrabold flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Return</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
