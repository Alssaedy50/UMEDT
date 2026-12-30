import React, { useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  Search,
  Shuffle,
  XCircle
} from 'lucide-react';
import {
  TOP_100_ECG_CASES,
  TOP_100_TRACKS,
  type AtlasDifficulty,
  type AtlasTrackId,
  type Top100EcgCase,
  type Top100ProgressState
} from '../data/ecgTop100Atlas';
import { usePracticalArabicEnabled } from '../services/ecgLanguagePref';

interface EcgTop100AtlasViewProps {
  progress: Top100ProgressState;
  onLaunchCase: (atlasCase: Top100EcgCase, mode: 'guided' | 'exam') => void;
  onStartRandomExam: (cases: Top100EcgCase[]) => void;
}

export const EcgTop100AtlasView: React.FC<EcgTop100AtlasViewProps> = ({
  progress,
  onLaunchCase,
  onStartRandomExam
}) => {
  const [arabicEnabled] = usePracticalArabicEnabled();
  const [selectedTrack, setSelectedTrack] = useState<'all' | AtlasTrackId>('all');
  const [selectedDiff, setSelectedDiff] = useState<'all' | AtlasDifficulty>('all');
  const [onlyMissed, setOnlyMissed] = useState<boolean>(false);
  const [query, setQuery] = useState<string>('');

  const masteredSet = useMemo(() => new Set(progress.masteredIds), [progress.masteredIds]);
  const missedSet = useMemo(() => new Set(progress.missedIds), [progress.missedIds]);

  const filtered = useMemo(() => {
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

  const masteredPct = Math.round((masteredSet.size / TOP_100_ECG_CASES.length) * 100);

  const handleRandomExam = () => {
    const pool = filtered.length >= 5 ? filtered : TOP_100_ECG_CASES;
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
              <span>Top 100 Clinical ECG Atlas</span>
            </h3>
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {masteredSet.size} / {TOP_100_ECG_CASES.length} mastered ({masteredPct}%) • Vector HD 12-Lead + Live Calipers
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
              placeholder="Search ECG-001, STEMI, WPW, U-wave..."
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
              {d === 'all' ? 'All Levels' : d}
            </button>
          ))}

          {missedSet.size > 0 && (
            <button
              type="button"
              onClick={() => setOnlyMissed((v) => !v)}
              className={`h-8 px-2.5 rounded-xl text-[10.5px] font-extrabold transition-colors ${
                onlyMissed
                  ? 'bg-rose-600 text-white'
                  : 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
              }`}
            >
              Missed ({missedSet.size})
            </button>
          )}
        </div>

        {/* 10 Clinical Track Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button"
            onClick={() => setSelectedTrack('all')}
            className={`h-7 px-2.5 rounded-lg text-[10.5px] font-extrabold whitespace-nowrap shrink-0 transition-colors ${
              selectedTrack === 'all'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            All 10 Tracks (100)
          </button>
          {TOP_100_TRACKS.map((tr) => (
            <button
              key={tr.id}
              type="button"
              onClick={() => setSelectedTrack(tr.id)}
              className={`h-7 px-2.5 rounded-lg text-[10.5px] font-extrabold whitespace-nowrap shrink-0 transition-colors ${
                selectedTrack === tr.id
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {tr.number}. {tr.shortLabel}
            </button>
          ))}
        </div>
      </div>

      {/* Filtered Case Cards */}
      <div className="space-y-2">
        {filtered.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-6 text-center text-xs font-bold text-slate-500">
            No matching ECG cases for the current filter.
          </div>
        ) : (
          filtered.map((item) => {
            const isMastered = masteredSet.has(item.id);
            const isMissed = missedSet.has(item.id);
            return (
              <div
                key={item.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3 flex flex-col gap-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-mono font-extrabold">
                        {item.id}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold ${
                          item.difficulty === 'Basic'
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                            : item.difficulty === 'Intermediate'
                              ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                              : 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {item.difficulty}
                      </span>
                      {isMastered && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      )}
                      {isMissed && !isMastered && (
                        <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      )}
                    </div>
                    <h4 className="text-xs font-extrabold text-slate-900 dark:text-white mt-1 leading-snug">
                      {item.titleEn}
                    </h4>
                    {arabicEnabled && (
                      <p dir="rtl" className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {item.titleAr}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {item.patientInfo}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onLaunchCase(item, 'guided')}
                      className="h-8 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold flex items-center gap-1 transition-colors"
                    >
                      <GraduationCap className="w-3.5 h-3.5" />
                      <span>Study</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onLaunchCase(item, 'exam')}
                      className="h-8 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-extrabold flex items-center gap-1 transition-colors"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      <span>Exam</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
