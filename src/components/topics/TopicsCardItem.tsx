import React from 'react';
import { ArrowLeft, MoreHorizontal, Network, Star } from 'lucide-react';
import { MedicalBlock, MedicalSubject, TopicArticle } from '../../types/lexicon';
import { isLatinLeadText } from '../../utils/bidiHelper';

export interface TopicsCardItemProps {
  topic: TopicArticle;
  tBlock?: MedicalBlock;
  tSubject?: MedicalSubject;
  blockShortLabel?: string;
  subjectShortLabel?: string;
  needsHierarchyAssignment: boolean;
  detectedTermsCount: number;
  quizCount: number;
  topicMapsCount: number;
  onOpenTopic: (topic: TopicArticle) => void;
  onToggleFavorite: (topicId: string, e: React.MouseEvent) => void;
  onOpenActionMenu: (topicId: string) => void;
  onEditTopic: (topic: TopicArticle, e: React.MouseEvent) => void;
  onOpenTermsPopup: (topicId: string) => void;
  onOpenQuiz: () => void;
  onOpenMindMap: (topic: TopicArticle) => void;
}

export const TopicsCardItem: React.FC<TopicsCardItemProps> = React.memo(
  ({
    topic,
    tBlock,
    tSubject,
    blockShortLabel,
    subjectShortLabel,
    needsHierarchyAssignment,
    detectedTermsCount,
    quizCount,
    topicMapsCount,
    onOpenTopic,
    onToggleFavorite,
    onOpenActionMenu,
    onEditTopic,
    onOpenTermsPopup,
    onOpenQuiz,
    onOpenMindMap
  }) => {
    const primaryTitle = (topic.titleEn || topic.title || '').trim();
    const secondaryTitle = (topic.titleAr || topic.subtitle || '').trim();
    const primaryIsLatin = isLatinLeadText(primaryTitle);

    return (
      <article
        onClick={() => onOpenTopic(topic)}
        className="umed-virtual-card group w-full rounded-2xl bg-white dark:bg-slate-900/95 border border-slate-200/80 dark:border-slate-800/80 hover:border-emerald-500/55 shadow-xs hover:shadow-md transition-all p-4 flex flex-col justify-between gap-3 cursor-pointer"
      >
        <div className="space-y-2">
          {/* Top Row: Block + Subject + Favorite & Menu */}
          <div className="flex items-start justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {tBlock && (
                <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-extrabold text-[10px] text-slate-700 dark:text-slate-300 leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                  <span dir="ltr" className="font-mono">
                    {tBlock.code}
                  </span>{' '}
                  · <span dir="auto">{blockShortLabel || tBlock.titleAr || tBlock.titleEn}</span>
                </span>
              )}
              {tSubject && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-extrabold text-[10px] leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                  <span dir="ltr" className="font-mono">
                    {tSubject.code}
                  </span>{' '}
                  ·{' '}
                  <span dir="auto">{subjectShortLabel || tSubject.titleAr || tSubject.titleEn}</span>
                </span>
              )}
              <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                · {topic.readingTimeMinutes} min
              </span>
            </div>

            <div
              className="flex items-center gap-0.5 shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={(e) => onToggleFavorite(topic.id, e)}
                className="min-h-[32px] min-w-[32px] rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-amber-400 flex items-center justify-center"
                title="Favorites"
              >
                <Star
                  className={`w-3.5 h-3.5 ${
                    topic.favorite ? 'fill-amber-400 text-amber-400' : ''
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={() => onOpenActionMenu(topic.id)}
                className="min-h-[32px] min-w-[32px] rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-white flex items-center justify-center"
                title="Options"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            dir={primaryIsLatin ? 'ltr' : 'rtl'}
            className={`space-y-1 ${primaryIsLatin ? 'text-left' : 'text-right'}`}
          >
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-300 transition-colors leading-snug line-clamp-2 break-words">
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
        </div>

        {/* Bottom Row */}
        <div className="pt-2.5 border-t border-slate-100/80 dark:border-slate-800/60 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0">
          <div
            className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full"
            onClick={(e) => e.stopPropagation()}
          >
            {needsHierarchyAssignment && (
              <button
                type="button"
                onClick={(e) => onEditTopic(topic, e)}
                className="min-h-[30px] px-2.5 py-1 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 font-bold whitespace-nowrap"
                title="Assign block & subject"
              >
                Assign
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenTermsPopup(topic.id)}
              className="min-h-[30px] px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold whitespace-nowrap"
            >
              Terms ({detectedTermsCount})
            </button>

            {quizCount > 0 && (
              <button
                type="button"
                onClick={onOpenQuiz}
                className="min-h-[30px] px-2.5 py-1 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold whitespace-nowrap"
              >
                Quiz ({quizCount})
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenMindMap(topic)}
              className={`min-h-[30px] px-2.5 py-1 rounded-xl font-bold whitespace-nowrap inline-flex items-center gap-1 transition-colors ${
                topicMapsCount > 0
                  ? 'bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300'
                  : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
              }`}
              title="Interactive Mind Map for Topic"
            >
              <Network className="w-3 h-3 shrink-0" />
              <span>Map{topicMapsCount > 0 ? ` (${topicMapsCount})` : ''}</span>
            </button>
          </div>

          <span className="text-slate-400 dark:text-slate-500 font-bold text-[11px] inline-flex items-center gap-1 tabular-nums">
            <span>{topic.sections.length} {topic.sections.length === 1 ? 'section' : 'sections'}</span>
            <ArrowLeft className="w-3.5 h-3.5 rotate-180 text-emerald-500" />
          </span>
        </div>
      </article>
    );
  }
);

TopicsCardItem.displayName = 'TopicsCardItem';
