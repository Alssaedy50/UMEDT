import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  Search,
  ShieldCheck,
  Shuffle,
  Trash2,
  XCircle
} from 'lucide-react';
import {
  TOP_100_ECG_CASES,
  TOP_100_TRACKS,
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
  const [selectedTrack, setSelectedTrack] = useState<string>('all');
  const [selectedDiff, setSelectedDiff] = useState<'all' | AtlasDifficulty>('all');
  const [onlyMissed, setOnlyMissed] = useState<boolean>(false);
  const [query, setQuery] = useState<string>('');

  const masteredSet = useMemo(() => new Set(progress.masteredIds), [progress.masteredIds]);
  const missedSet = useMemo(() => new Set(progress.missedIds), [progress.missedIds]);

  const filteredBuiltIn = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TOP_100_ECG_CASES.filter((c) => {
      if (selectedTrack !== 'all' && c.trackId !== selectedTrack) return false;
      if (selectedDiff !== 'all' && c.difficulty !== selectedDiff) return false;
      if (onlyMissed && !missedSet.has(c.id)) return false;
      if (q) {
        const hay = `${c.id} ${c.titleEn} ${c.titleAr} ${c.patientInfo} ${c.actionTag}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [selectedTrack, selectedDiff, onlyMissed, query, missedSet]);

  const filteredPromoted = useMemo(() => {
    const q = query.trim().toLowerCase();
    return promotedCases.filter((c) => {
      if (selectedTrack !== 'all' && (c.bankTrackId || 'mixed_clinical') !== selectedTrack) return false;
      if (onlyMissed) return false;
      if (q) {
        const hay = `${c.titleEn} ${c.titleAr} ${c.bankTrackName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [promotedCases, selectedTrack, onlyMissed, query]);

  const masteredPct = Math.round((masteredSet.size / TOP_100_ECG_CASES.length) * 100);

  const handleRandomExam = () => {
    const pool = filteredBuiltIn.length >= 5 ? filteredBuiltIn : TOP_100_ECG_CASES;
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    onStartRandomExam(shuffled.slice(0, Math.min(10, shuffled.length)));
  };

  return (
    <div dir="ltr" className="space-y-3">
      {/* Progress & Quick Exam Header */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
              <Award className="w-4 h-4 text-rose-500" />
              <span>Training &amp; Exam Bank ({TOP_100_ECG_CASES.length + promotedCases.length})</span>
            </h3>
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {masteredSet.size} / {TOP_100_ECG_CASES.length} mastered ({masteredPct}%)
              {promotedCases.length > 0 ? ` • +${promotedCases.length} verified user cases` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={handleRandomExam}
            className="h-8 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-extrabold flex items-center gap-1.5 transition-colors shrink-0"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span>Random Exam</span>
          </button>
        </div>

        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${masteredPct}%` }}
          />
        </div>

        {/* Search & Quick Filters */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative flex-1 min-w-[160px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search ECG-001, STEMI, WPW..."
              className="w-full h-8 pl-8 pr-3 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200/70 dark:border-slate-700/70 focus:outline-none focus:border-rose-500"
            />
          </div>

          {(['all', 'Basic', 'Intermediate', 'Advanced'] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setSelectedDiff(d)}
              className={`h-8 px-2.5 rounded-xl text-[10.5px] font-extrabold transition-colors ${
                selectedDiff === d
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {d === 'all' ? 'All' : d}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setOnlyMissed((v) => !v)}
            className={`h-8 px-2.5 rounded-xl text-[10.5px] font-extrabold transition-colors ${
              onlyMissed
                ? 'bg-rose-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            Missed ({missedSet.size})
          </button>
        </div>

        {/* 10 Built-In Tracks + User Custom Tracks */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedTrack('all')}
            className={`px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold whitespace-nowrap transition-colors ${
              selectedTrack === 'all'
                ? 'bg-rose-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            All ({TOP_100_ECG_CASES.length + promotedCases.length})
          </button>
          {TOP_100_TRACKS.map((tr) => {
            const extraCount = promotedCases.filter((c) => c.bankTrackId === tr.id).length;
            return (
              <button
                key={tr.id}
                type="button"
                onClick={() => setSelectedTrack(tr.id)}
                className={`px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold whitespace-nowrap transition-colors ${
                  selectedTrack === tr.id
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {tr.number}. {tr.shortLabel}
                {extraCount > 0 ? ` (+${extraCount})` : ''}
              </button>
            );
          })}
          {customTracks.map((ct) => {
            const cnt = promotedCases.filter((c) => c.bankTrackId === ct.id).length;
            return (
              <button
                key={ct.id}
                type="button"
                onClick={() => setSelectedTrack(ct.id)}
                className={`px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold whitespace-nowrap transition-colors ${
                  selectedTrack === ct.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                ★ {ct.titleEn} ({cnt})
              </button>
            );
          })}
        </div>
      </div>

      {/* Manually Promoted & Verified User Cases */}
      {filteredPromoted.length > 0 && (
        <div className="space-y-1.5">
          {filteredPromoted.map((saved) => (
            <div
              key={saved.id}
              className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-300/70 dark:border-emerald-800/60 p-2.5 flex items-center justify-between gap-2.5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9.5px] font-extrabold">
                    <ShieldCheck className="w-3 h-3" />
                    <span>Verified</span>
                  </span>
                  {saved.bankTrackName && (
                    <span className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-[9.5px] font-bold text-slate-600 dark:text-slate-300">
                      {saved.bankTrackName}
                    </span>
                  )}
                </div>
                <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate mt-0.5">
                  {saved.titleEn || saved.titleAr}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {onLaunchPromotedCase && (
                  <>
                    <button
                      type="button"
                      onClick={() => onLaunchPromotedCase(saved, 'learn')}
                      className="h-7 px-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-extrabold flex items-center gap-1"
                    >
                      <BookOpen className="w-3 h-3" />
                      <span>Learn</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onLaunchPromotedCase(saved, 'guided')}
                      className="h-7 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-extrabold flex items-center gap-1"
                    >
                      <GraduationCap className="w-3 h-3" />
                      <span>Train</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onLaunchPromotedCase(saved, 'exam')}
                      className="h-7 px-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-extrabold flex items-center gap-1"
                    >
                      <ClipboardCheck className="w-3 h-3" />
                      <span>Exam</span>
                    </button>
                  </>
                )}
                {onRemovePromotedCase && (
                  <button
                    type="button"
                    onClick={() => onRemovePromotedCase(saved.id)}
                    title="Return to Imported"
                    className="h-7 w-7 rounded-lg bg-slate-200/80 dark:bg-slate-800 hover:bg-rose-500/20 text-slate-500 hover:text-rose-500 flex items-center justify-center"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Built-in Top 100 Case Cards */}
      <div className="space-y-1.5">
        {filteredBuiltIn.map((item) => {
          const isMastered = masteredSet.has(item.id);
          const isMissed = missedSet.has(item.id);
          const diffCls =
            item.difficulty === 'Basic'
              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
              : item.difficulty === 'Intermediate'
                ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                : 'bg-rose-500/12 text-rose-700 dark:text-rose-300';

          return (
            <div
              key={item.id}
              className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-2.5 flex items-center justify-between gap-2"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-mono text-[10px] font-black text-rose-600 dark:text-rose-400">
                    {item.id}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold ${diffCls}`}>
                    {item.difficulty}
                  </span>
                  {isMastered && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                  {!isMastered && isMissed && <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />}
                </div>
                <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate mt-0.5">
                  {item.titleEn}
                </div>
                {arabicEnabled && (
                  <div dir="rtl" className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                    {item.titleAr}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onLaunchCase(item, 'learn')}
                  className="h-7 px-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-extrabold flex items-center gap-1"
                >
                  <BookOpen className="w-3 h-3" />
                  <span>Learn</span>
                </button>
                <button
                  type="button"
                  onClick={() => onLaunchCase(item, 'guided')}
                  className="h-7 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-extrabold flex items-center gap-1"
                >
                  <GraduationCap className="w-3 h-3" />
                  <span>Train</span>
                </button>
                <button
                  type="button"
                  onClick={() => onLaunchCase(item, 'exam')}
                  className="h-7 px-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-extrabold flex items-center gap-1"
                >
                  <ClipboardCheck className="w-3 h-3" />
                  <span>Exam</span>
                </button>
              </div>
            </div>
          );
        })}

        {filteredBuiltIn.length === 0 && filteredPromoted.length === 0 && (
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-6 text-center text-xs font-bold text-slate-500">
            No ECG cases match the current filter.
          </div>
        )}
      </div>
    </div>
  );
};
