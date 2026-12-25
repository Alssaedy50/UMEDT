import React from 'react';
import {
  ArrowLeft,
  FolderKanban,
  GraduationCap,
  Network,
  Sparkles
} from 'lucide-react';
import {
  MedicalBlock,
  MedicalSubject,
  TopicArticle,
  UnifiedQuizQuestion
} from '../../types/lexicon';
import { isLatinLeadText } from '../../utils/bidiHelper';

export interface AcademicBlocksGridProps {
  blocks: MedicalBlock[];
  subjects: MedicalSubject[];
  topics: TopicArticle[];
  filteredTopics: TopicArticle[];
  orphanTopics: TopicArticle[];
  quizQuestions: UnifiedQuizQuestion[];
  getMergedTopicMedicalTerms: (topicId: string) => ReadonlyArray<unknown>;
  onSelectBlock: (blockId: string) => void;
  onShowAllTopics?: () => void;
  onOpenTopic: (topic: TopicArticle) => void;
  onEditTopic: (topic: TopicArticle, e: React.MouseEvent) => void;
  onOpenMindMap: (topic: TopicArticle) => void;
}

export const AcademicBlocksGrid: React.FC<AcademicBlocksGridProps> = React.memo(
  ({
    blocks,
    subjects,
    topics,
    orphanTopics,
    quizQuestions,
    getMergedTopicMedicalTerms,
    onSelectBlock,
    onOpenTopic,
    onEditTopic,
    onOpenMindMap
  }) => {
    return (
      <div className="space-y-4">
        {orphanTopics.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-extrabold tracking-wide text-amber-700 dark:text-amber-300 px-0.5 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>Unassigned · {orphanTopics.length}</span>
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {orphanTopics.map((topic) => {
                const detected = getMergedTopicMedicalTerms(topic.id);
                const tQuestions = quizQuestions.filter((q) => q.topicId === topic.id);
                const primaryTitle = (topic.titleEn || topic.title || '').trim();
                const secondaryTitle = (topic.titleAr || topic.subtitle || '').trim();
                const primaryIsLatin = isLatinLeadText(primaryTitle);

                return (
                  <article
                    key={topic.id}
                    onClick={() => onOpenTopic(topic)}
                    className="umed-virtual-card group w-full rounded-2xl bg-white dark:bg-slate-900/95 border border-slate-200/80 dark:border-slate-800/80 hover:border-emerald-500/55 shadow-xs hover:shadow-md transition-all p-4 flex flex-col justify-between gap-3 cursor-pointer"
                  >
                    <div
                      dir={primaryIsLatin ? 'ltr' : 'rtl'}
                      className={`space-y-1 ${primaryIsLatin ? 'text-left' : 'text-right'}`}
                    >
                      <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug line-clamp-2 break-words">
                        {primaryTitle}
                      </h2>
                      {secondaryTitle && secondaryTitle !== primaryTitle && (
                        <div
                          dir="auto"
                          className={`text-xs font-bold text-emerald-700 dark:text-emerald-300 leading-snug line-clamp-2 break-words ${
                            primaryIsLatin ? 'text-left' : 'text-right'
                          }`}
                        >
                          {secondaryTitle}
                        </div>
                      )}
                    </div>
                    <div className="pt-2.5 border-t border-slate-100/80 dark:border-slate-800/60 space-y-2 text-[11px]">
                      <div className="font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                        {detected.length} {detected.length === 1 ? 'term' : 'terms'} ·{' '}
                        {tQuestions.length} {tQuestions.length === 1 ? 'quiz' : 'quizzes'} ·{' '}
                        {topic.sections.length} {topic.sections.length === 1 ? 'section' : 'sections'}
                      </div>
                      <div
                        className="flex flex-wrap items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={(e) => onEditTopic(topic, e)}
                          className="min-h-[28px] px-2.5 py-0.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 font-bold inline-flex items-center gap-1"
                          title="Assign block & subject"
                        >
                          <FolderKanban className="w-3 h-3" />
                          <span>Assign</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenMindMap(topic)}
                          className="min-h-[28px] px-2.5 py-0.5 rounded-lg bg-slate-100 hover:bg-emerald-500/15 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-300 font-bold inline-flex items-center gap-1"
                        >
                          <Network className="w-3 h-3 text-emerald-500" />
                          <span>Map</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 px-0.5">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <FolderKanban className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Blocks · {blocks.length}</span>
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {blocks.map((blk, blkIdx) => {
            const blkSubjects = subjects.filter((s) => s.blockId === blk.id);
            const blkSubjIds = new Set(blkSubjects.map((s) => s.id));
            const blkTopics = topics.filter(
              (t) =>
                t.blockId === blk.id ||
                (t.subjectId && blkSubjIds.has(t.subjectId))
            );
            const blkTopicsCount = blkTopics.length;
            const blkTopicIds = new Set(blkTopics.map((t) => t.id));
            const blkQuizCount = quizQuestions.filter(
              (q) =>
                q.blockId === blk.id ||
                (q.topicId && blkTopicIds.has(q.topicId))
            ).length;
            const duplicateCodeCount = blocks.filter((b) => b.code === blk.code).length;
            const displayBadgeCode =
              duplicateCodeCount > 1 && blk.code === 'BLK-MED'
                ? (() => {
                    const words = (blk.titleEn || '')
                      .replace(/[^A-Za-z0-9\s]/g, ' ')
                      .trim()
                      .split(/\s+/)
                      .filter(Boolean);
                    if (words.length >= 2) {
                      return `BLK-${words.slice(0, 3).map((w) => w[0]).join('').toUpperCase()}`;
                    }
                    if (words.length === 1 && words[0].length >= 2) {
                      return `BLK-${words[0].slice(0, 4).toUpperCase()}`;
                    }
                    return `BLK-${String(blkIdx + 1).padStart(2, '0')}`;
                  })()
                : blk.code;
            const badgePalette = [
              'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
              'bg-sky-500/12 text-sky-700 dark:text-sky-300',
              'bg-amber-500/12 text-amber-700 dark:text-amber-300',
              'bg-violet-500/12 text-violet-700 dark:text-violet-300'
            ][blkIdx % 4];

            const primaryTitle = (blk.titleEn || blk.titleAr || blk.code).trim();
            const secondaryTitle =
              blk.titleAr && blk.titleAr.trim() !== primaryTitle ? blk.titleAr.trim() : '';
            const primaryIsLatin = isLatinLeadText(primaryTitle);

            return (
              <button
                key={blk.id}
                type="button"
                onClick={() => onSelectBlock(blk.id)}
                className="umed-virtual-card group w-full text-start rounded-2xl bg-white dark:bg-slate-900/95 border border-slate-200/80 dark:border-slate-800/80 hover:border-emerald-500/55 shadow-xs hover:shadow-md transition-all p-4 flex flex-col justify-between gap-3.5"
              >
                {/* Top Metadata Row */}
                <div className="flex items-center justify-between gap-2 w-full">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      dir="ltr"
                      className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-extrabold shrink-0 ${badgePalette}`}
                    >
                      {displayBadgeCode}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate tabular-nums">
                      {blkSubjects.length} {blkSubjects.length === 1 ? 'subject' : 'subjects'} ·{' '}
                      {blkTopicsCount} {blkTopicsCount === 1 ? 'topic' : 'topics'}
                    </span>
                  </div>

                  <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-slate-600 dark:text-slate-300 shrink-0 tabular-nums">
                    <GraduationCap className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>{blkQuizCount > 0 ? `${blkQuizCount} Qs` : 'Browse'}</span>
                  </span>
                </div>

                {/* Main Title Body + Arrow Action Indicator */}
                <div
                  dir={primaryIsLatin ? 'ltr' : 'rtl'}
                  className="flex items-center justify-between gap-3 w-full"
                >
                  <div
                    className={`space-y-1 flex-1 min-w-0 ${
                      primaryIsLatin ? 'text-left' : 'text-right'
                    }`}
                  >
                    <div className="text-base sm:text-[17px] font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-300 transition-colors leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                      {primaryTitle}
                    </div>
                    {secondaryTitle && (
                      <div
                        dir="auto"
                        className={`text-xs font-bold text-emerald-700 dark:text-emerald-300/90 leading-relaxed whitespace-normal break-words [overflow-wrap:anywhere] ${
                          primaryIsLatin ? 'text-left' : 'text-right'
                        }`}
                      >
                        {secondaryTitle}
                      </div>
                    )}
                  </div>

                  <span
                    className={`w-8 h-8 rounded-full bg-emerald-500/10 group-hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 inline-flex items-center justify-center shrink-0 transition-all ${
                      primaryIsLatin ? 'group-hover:translate-x-0.5' : 'group-hover:-translate-x-0.5'
                    }`}
                  >
                    <ArrowLeft
                      className={`w-4 h-4 shrink-0 ${primaryIsLatin ? 'rotate-180' : ''}`}
                    />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }
);

AcademicBlocksGrid.displayName = 'AcademicBlocksGrid';
