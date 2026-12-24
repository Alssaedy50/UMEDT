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

export interface AcademicBlocksGridProps {
  blocks: MedicalBlock[];
  subjects: MedicalSubject[];
  topics: TopicArticle[];
  filteredTopics: TopicArticle[];
  orphanTopics: TopicArticle[];
  quizQuestions: UnifiedQuizQuestion[];
  getMergedTopicMedicalTerms: (topicId: string) => ReadonlyArray<unknown>;
  onSelectBlock: (blockId: string) => void;
  onShowAllTopics: () => void;
  onOpenTopic: (topic: TopicArticle) => void;
  onEditTopic: (topic: TopicArticle, e: React.MouseEvent) => void;
  onOpenMindMap: (topic: TopicArticle) => void;
}

export const AcademicBlocksGrid: React.FC<AcademicBlocksGridProps> = React.memo(
  ({
    blocks,
    subjects,
    topics,
    filteredTopics,
    orphanTopics,
    quizQuestions,
    getMergedTopicMedicalTerms,
    onSelectBlock,
    onShowAllTopics,
    onOpenTopic,
    onEditTopic,
    onOpenMindMap
  }) => {
    return (
      <div className="space-y-4">
        {orphanTopics.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs sm:text-sm font-extrabold text-amber-700 dark:text-amber-300 px-1 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-500" />
              <span>Standalone & Recently Imported Topics ({orphanTopics.length})</span>
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {orphanTopics.map((topic) => {
                const detected = getMergedTopicMedicalTerms(topic.id);
                const tQuestions = quizQuestions.filter((q) => q.topicId === topic.id);
                const primaryTitle = (topic.titleEn || topic.title || '').trim();
                const secondaryTitle = (topic.titleAr || topic.subtitle || '').trim();
                return (
                  <article
                    key={topic.id}
                    onClick={() => onOpenTopic(topic)}
                    className="umed-virtual-card group w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 hover:border-emerald-500/70 transition-all p-3 flex flex-col justify-between gap-2 cursor-pointer"
                  >
                    <div className="space-y-1.5">
                      <h2
                        dir="auto"
                        className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug line-clamp-2 break-words"
                      >
                        {primaryTitle}
                      </h2>
                      {secondaryTitle && secondaryTitle !== primaryTitle && (
                        <div
                          dir="auto"
                          className="text-xs font-bold text-emerald-700 dark:text-emerald-300 leading-snug line-clamp-2 break-words"
                        >
                          {secondaryTitle}
                        </div>
                      )}
                    </div>
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[11px] font-bold text-slate-400">
                      <div
                        className="flex items-center gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span>
                          {detected.length} terms · {tQuestions.length} quizzes
                        </span>
                        <button
                          type="button"
                          onClick={(e) => onEditTopic(topic, e)}
                          className="min-h-[28px] px-2 py-0.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 font-bold inline-flex items-center gap-1"
                          title="Link topic to a block & subject or create a new structure"
                        >
                          <FolderKanban className="w-3 h-3" />
                          <span>Assign Block & Subject</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenMindMap(topic)}
                          className="min-h-[28px] px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-emerald-500/15 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-300 font-bold inline-flex items-center gap-1"
                        >
                          <Network className="w-3 h-3 text-emerald-500" />
                          <span>Map</span>
                        </button>
                      </div>
                      <span>{topic.sections.length} sections</span>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <FolderKanban className="w-4 h-4 text-emerald-500" />
            <span>Academic Blocks ({blocks.length})</span>
          </h2>
          {filteredTopics.length > 0 && (
            <button
              type="button"
              onClick={onShowAllTopics}
              className="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-[11px] font-extrabold text-slate-700 dark:text-slate-200 transition-colors"
            >
              Show All Topics ({filteredTopics.length})
            </button>
          )}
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

            return (
              <button
                key={blk.id}
                type="button"
                onClick={() => onSelectBlock(blk.id)}
                className="umed-virtual-card group w-full text-left rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 hover:border-emerald-500/70 transition-all p-3 flex flex-col justify-between gap-2.5"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span
                    dir="ltr"
                    className={`px-2.5 py-0.5 rounded-lg font-mono text-[11px] font-extrabold ${badgePalette}`}
                  >
                    {displayBadgeCode}
                  </span>
                  <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400">
                    {blkSubjects.length} {blkSubjects.length === 1 ? 'subject' : 'subjects'} ·{' '}
                    {blkTopicsCount} {blkTopicsCount === 1 ? 'topic' : 'topics'}
                  </span>
                </div>

                <div className="space-y-1 w-full min-w-0">
                  <div
                    dir="auto"
                    className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors leading-snug whitespace-normal break-words [overflow-wrap:anywhere]"
                  >
                    {blk.titleEn}
                  </div>
                  {blk.titleAr && blk.titleAr !== blk.titleEn && (
                    <div
                      dir="auto"
                      className="text-xs font-bold text-emerald-700 dark:text-emerald-300 leading-relaxed whitespace-normal break-words [overflow-wrap:anywhere]"
                    >
                      {blk.titleAr}
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[11px] font-extrabold text-slate-500 dark:text-slate-400 w-full">
                  <span className="inline-flex items-center gap-1.5">
                    <GraduationCap className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span>{blkQuizCount > 0 ? `${blkQuizCount} Qs` : 'Browse Subjects'}</span>
                  </span>
                  <ArrowLeft className="w-4 h-4 rotate-180 text-emerald-500 shrink-0" />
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
