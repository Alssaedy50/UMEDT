import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowUp,
  ArrowDown,
  Trash2,
  Plus,
  Type,
  AlignLeft,
  Table as TableIcon,
  Image as ImageIcon,
  Video,
  Mic,
  Paperclip,
  HelpCircle,
  AlertCircle,
  ExternalLink,
  Download,
  Upload,
  CheckCircle2,
  XCircle,
  GitBranch,
  FileText,
  BookOpen,
  GraduationCap,
  Globe,
  Eye,
  RefreshCw,
  RotateCw,
  ZoomIn,
  ZoomOut,
  Network,
  Check,
  X
} from 'lucide-react';
import {
  TopicContentBlock,
  ContentBlockType,
  UnifiedQuizQuestion
} from '../types/lexicon';
import { MindMapDocument } from '../types/mindMap';
import { VoiceRecorderBlock } from './VoiceRecorderBlock';
import { PdfDocumentReader } from './PdfDocumentReader';
import { InteractiveMindMapCanvas } from './InteractiveMindMapCanvas';
import { loadMindMaps } from '../services/mindMapStorageService';
import {
  saveLocalMediaRecord,
  getLocalMediaRecord,
  deleteLocalMediaRecord,
  formatBytesLabel,
  detectExternalMediaKind,
  downloadRemoteMediaToOfflineCache,
  openMediaInExternalApp,
  isDownloadableMediaUrl,
  normalizeMediaMimeType
} from '../services/mediaStorageService';
import { loadAcademicBooks, loadAcademicExams } from '../services/learningHierarchyService';
import {
  prepareAndDownloadFile,
  base64ToUint8Array
} from '../utils/downloadHelper';
import { MobileSafeInput, MobileSafeTextarea } from './MobileSafeInput';

const TableBlockEditorFields: React.FC<{
  blk: TopicContentBlock;
  onUpdate: (patch: Partial<TopicContentBlock>) => void;
}> = ({ blk, onUpdate }) => {
  const initialHeaders =
    blk.tableHeaders && blk.tableHeaders.length > 0
      ? blk.tableHeaders
      : ['Column 1', 'Column 2'];
  const initialRows =
    blk.tableRows && blk.tableRows.length > 0
      ? blk.tableRows.map((r) => {
          const copy = [...r];
          while (copy.length < initialHeaders.length) copy.push('');
          return copy.slice(0, initialHeaders.length);
        })
      : [initialHeaders.map(() => ''), initialHeaders.map(() => '')];

  const [headers, setHeaders] = useState<string[]>(initialHeaders);
  const [rows, setRows] = useState<string[][]>(initialRows);

  const commit = (nextHeaders: string[], nextRows: string[][]) => {
    setHeaders(nextHeaders);
    setRows(nextRows);
    onUpdate({ tableHeaders: nextHeaders, tableRows: nextRows });
  };

  const handleHeaderChange = (colIdx: number, val: string) => {
    const next = headers.map((h, i) => (i === colIdx ? val : h));
    commit(next, rows);
  };

  const handleCellChange = (rowIdx: number, colIdx: number, val: string) => {
    const next = rows.map((r, ri) =>
      ri === rowIdx ? r.map((c, ci) => (ci === colIdx ? val : c)) : r
    );
    commit(headers, next);
  };

  const handleAddColumn = () => {
    const nextHeaders = [...headers, `Column ${headers.length + 1}`];
    const nextRows = rows.map((r) => [...r, '']);
    commit(nextHeaders, nextRows);
  };

  const handleRemoveColumn = (colIdx: number) => {
    if (headers.length <= 1) return;
    const nextHeaders = headers.filter((_, i) => i !== colIdx);
    const nextRows = rows.map((r) => r.filter((_, i) => i !== colIdx));
    commit(nextHeaders, nextRows);
  };

  const handleAddRow = () => {
    const nextRows = [...rows, headers.map(() => '')];
    commit(headers, nextRows);
  };

  const handleRemoveRow = (rowIdx: number) => {
    if (rows.length <= 1) return;
    const nextRows = rows.filter((_, i) => i !== rowIdx);
    commit(headers, nextRows);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 flex-wrap">
        <MobileSafeInput
          type="text"
          dir="auto"
          value={blk.titleEn || blk.titleAr || ''}
          onValueChange={(val) => onUpdate({ titleEn: val, titleAr: '' })}
          placeholder="Title..."
          className="flex-1 min-w-[140px] min-h-[36px] px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold"
        />
        <button
          type="button"
          onClick={handleAddRow}
          className="h-9 px-2.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Row</span>
        </button>
        <button
          type="button"
          onClick={handleAddColumn}
          className="h-9 px-2.5 rounded-xl bg-slate-200/70 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Column</span>
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="bg-emerald-500/10 border-b border-slate-200 dark:border-slate-800">
              {headers.map((header, colIdx) => (
                <th key={`h-${colIdx}`} className="p-1 min-w-[110px] border-r last:border-r-0 border-slate-200/70 dark:border-slate-800">
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      dir="auto"
                      value={header}
                      onChange={(e) => handleHeaderChange(colIdx, e.target.value)}
                      placeholder={`Col ${colIdx + 1}`}
                      className="w-full min-w-0 px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-950/70 text-xs font-extrabold text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                    {headers.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveColumn(colIdx)}
                        aria-label="Remove column"
                        className="h-6 w-6 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 flex items-center justify-center shrink-0"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </th>
              ))}
              <th className="w-8 p-1" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
            {rows.map((row, rowIdx) => (
              <tr key={`r-${rowIdx}`}>
                {headers.map((_, colIdx) => (
                  <td key={`c-${rowIdx}-${colIdx}`} className="p-1 border-r last:border-r-0 border-slate-200/70 dark:border-slate-800">
                    <input
                      type="text"
                      dir="auto"
                      value={row[colIdx] ?? ''}
                      onChange={(e) => handleCellChange(rowIdx, colIdx, e.target.value)}
                      placeholder="..."
                      className="w-full min-w-0 px-2 py-1.5 rounded-lg bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </td>
                ))}
                <td className="p-1 text-center">
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveRow(rowIdx)}
                      aria-label="Remove row"
                      className="h-7 w-7 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 inline-flex items-center justify-center"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const MindMapBlockEditorFields: React.FC<{
  blk: TopicContentBlock;
  topicId?: string;
  onUpdate: (patch: Partial<TopicContentBlock>) => void;
  showToast: (msg: string, type?: string) => void;
}> = ({ blk, topicId, onUpdate }) => {
  const savedMaps = loadMindMaps();
  const sortedMaps = [...savedMaps].sort((a, b) => {
    const aLinked = topicId && a.linkedTopicId === topicId ? 1 : 0;
    const bLinked = topicId && b.linkedTopicId === topicId ? 1 : 0;
    return bLinked - aLinked;
  });

  const selectedMap: MindMapDocument | undefined =
    (blk.mindMapId ? savedMaps.find((m) => m.id === blk.mindMapId) : undefined) ||
    blk.mindMapData;

  return (
    <div className="space-y-2">
      {sortedMaps.length === 0 && !selectedMap ? (
        <div className="px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          No saved maps yet. Create a map in Maps first, then select it here.
        </div>
      ) : (
        <>
          <select
            dir="auto"
            value={selectedMap?.id || ''}
            onChange={(e) => {
              const found = sortedMaps.find((m) => m.id === e.target.value);
              if (found) {
                onUpdate({
                  titleEn: found.title,
                  titleAr: '',
                  mindMapId: found.id,
                  mindMapData: found
                });
              } else {
                onUpdate({
                  titleEn: '',
                  titleAr: '',
                  mindMapId: undefined,
                  mindMapData: undefined
                });
              }
            }}
            className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white"
          >
            <option value="">Select a saved map...</option>
            {sortedMaps.map((m) => (
              <option key={m.id} value={m.id}>
                {topicId && m.linkedTopicId === topicId ? '★ ' : ''}
                {m.title} ({m.nodes.length})
              </option>
            ))}
          </select>

          {selectedMap && (
            <div className="px-3 py-2 rounded-xl bg-emerald-500/8 border border-emerald-500/25 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Network className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span dir="auto" className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                  {selectedMap.title}
                </span>
                <span className="text-[11px] font-mono text-slate-500 shrink-0">
                  ({selectedMap.nodes.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdate({
                    titleEn: '',
                    titleAr: '',
                    mindMapId: undefined,
                    mindMapData: undefined
                  })
                }
                aria-label="Unlink map"
                className="h-7 w-7 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 flex items-center justify-center shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export function sanitizeSvgMarkup(rawSvg: string): string {
  if (!rawSvg || typeof rawSvg !== 'string') return '';
  return rawSvg
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?>[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[\s\S]*?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/data\s*:\s*text\/html/gi, '');
}

function extractInlineSvgFromDataUrl(dataUrl?: string): string {
  if (!dataUrl || !dataUrl.startsWith('data:image/svg+xml')) return '';
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return '';
    const meta = dataUrl.slice(0, commaIdx).toLowerCase();
    const payload = dataUrl.slice(commaIdx + 1);
    if (meta.includes(';base64')) {
      const bytes = base64ToUint8Array(payload);
      const decoded = new TextDecoder().decode(bytes);
      return sanitizeSvgMarkup(decoded);
    }
    return sanitizeSvgMarkup(decodeURIComponent(payload));
  } catch {
    return '';
  }
}

const CONTENT_BLOCK_TYPE_META: Record<
  ContentBlockType,
  {
    labelEn: string;
    labelAr: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  heading: {
    labelEn: 'Heading',
    labelAr: 'Heading',
    icon: Type
  },
  paragraph: {
    labelEn: 'Text',
    labelAr: 'Text',
    icon: AlignLeft
  },
  clinical_note: {
    labelEn: 'Note',
    labelAr: 'Note',
    icon: AlertCircle
  },
  table: {
    labelEn: 'Table',
    labelAr: 'Table',
    icon: TableIcon
  },
  image: {
    labelEn: 'Image',
    labelAr: 'Image',
    icon: ImageIcon
  },
  diagram: {
    labelEn: 'Diagram',
    labelAr: 'Diagram',
    icon: GitBranch
  },
  mind_map: {
    labelEn: 'Map',
    labelAr: 'Map',
    icon: Network
  },
  audio: {
    labelEn: 'Audio',
    labelAr: 'Audio',
    icon: Mic
  },
  video: {
    labelEn: 'Video',
    labelAr: 'Video',
    icon: Video
  },
  video_link: {
    labelEn: 'Video',
    labelAr: 'Video',
    icon: Video
  },
  attachment: {
    labelEn: 'File',
    labelAr: 'File',
    icon: Paperclip
  },
  pdf_viewer: {
    labelEn: 'PDF',
    labelAr: 'PDF',
    icon: FileText
  },
  question: {
    labelEn: 'Quiz',
    labelAr: 'Quiz',
    icon: HelpCircle
  },
  book_reference: {
    labelEn: 'Book',
    labelAr: 'Book',
    icon: BookOpen
  },
  exam_link: {
    labelEn: 'Exam',
    labelAr: 'Exam',
    icon: GraduationCap
  }
};

// Deduplicated picker order (video supports both file & URL; attachment supports both PDF & documents)
const PICKER_CONTENT_BLOCK_TYPES: ContentBlockType[] = [
  'heading',
  'paragraph',
  'clinical_note',
  'table',
  'image',
  'diagram',
  'mind_map',
  'audio',
  'video',
  'attachment',
  'question',
  'book_reference',
  'exam_link'
];

// ============================================================================
// 1. INLINE READER COMPONENT (Renders ContentBlocks in exact pedagogical order)
// ============================================================================

interface SectionContentBlocksRendererProps {
  topicId: string;
  sectionId: string;
  blocks: TopicContentBlock[];
  showToast: (msg: string, type?: string) => void;
  onOpenExamOrQuiz?: (examId?: string, topicId?: string) => void;
  onOpenMindMapStudio?: (mindMapId?: string, mindMapDoc?: MindMapDocument) => void;
}

export const SectionContentBlocksRenderer: React.FC<
  SectionContentBlocksRendererProps
> = ({ topicId, sectionId, blocks, showToast, onOpenExamOrQuiz, onOpenMindMapStudio }) => {
  const [inlineQuizAnswers, setInlineQuizAnswers] = useState<
    Record<string, string>
  >({});
  const [resolvedMediaUrls, setResolvedMediaUrls] = useState<
    Record<string, string>
  >({});
  const [downloadingBlockId, setDownloadingBlockId] = useState<string | null>(
    null
  );
  const [zoomedImage, setZoomedImage] = useState<{
    src: string;
    svgHtml?: string;
    caption: string;
  } | null>(null);
  const [lbScale, setLbScale] = useState(1);
  const [lbPan, setLbPan] = useState({ x: 0, y: 0 });
  const [lbRotate, setLbRotate] = useState(0);
  const lbPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const lbPinchStartDistRef = useRef(0);
  const lbPinchStartScaleRef = useRef(1);
  const lbDragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const lbLastTapRef = useRef(0);

  const openLightbox = (payload: { src: string; svgHtml?: string; caption: string }) => {
    setLbScale(1);
    setLbPan({ x: 0, y: 0 });
    setLbRotate(0);
    lbPointersRef.current.clear();
    setZoomedImage(payload);
  };
  const [inlinePdfModal, setInlinePdfModal] = useState<{
    url: string;
    title: string;
    mimeType?: string;
  } | null>(null);
  const [inlineTextModal, setInlineTextModal] = useState<{
    title: string;
    content: string;
    fileName: string;
    mimeType: string;
  } | null>(null);
  const [failedBlockImages, setFailedBlockImages] = useState<
    Record<string, boolean>
  >({});

  const sortedBlocks = [...blocks].sort((a, b) => a.order - b.order);

  useEffect(() => {
    let cancelled = false;
    const resolveStoredMedia = async () => {
      const nextMap: Record<string, string> = {};
      for (const blk of blocks) {
        const rawUrl = blk.mediaUrl || '';
        const idbKey = rawUrl.startsWith('idb://')
          ? rawUrl.slice(6)
          : blk.mediaIdbKey || '';
        if (idbKey) {
          const rec = await getLocalMediaRecord(idbKey);
          if (rec?.dataUrl && !cancelled) {
            const recMime = (rec.mimeType || '').toLowerCase();
            const isHtmlPolluted =
              recMime === 'text/html' ||
              recMime === 'application/xhtml+xml' ||
              rec.dataUrl.startsWith('data:text/html');
            const isNonDownloadableLinkBlock =
              blk.type === 'video_link' &&
              Boolean(blk.externalUrl) &&
              !isDownloadableMediaUrl(
                blk.externalUrl!,
                blk.mediaMimeType,
                blk.mediaFileName
              );
            const isOctetPollutedLink =
              isNonDownloadableLinkBlock &&
              rec.dataUrl.startsWith('data:application/octet-stream');

            if (isHtmlPolluted || isOctetPollutedLink) {
              await deleteLocalMediaRecord(idbKey);
            } else {
              nextMap[blk.id] = rec.dataUrl;
            }
          }
        }
      }
      if (!cancelled && Object.keys(nextMap).length > 0) {
        setResolvedMediaUrls((prev) => ({ ...prev, ...nextMap }));
      }
    };
    void resolveStoredMedia();
    return () => {
      cancelled = true;
    };
  }, [blocks]);

  const handleCacheExternalMediaOffline = async (
    blk: TopicContentBlock,
    externalUrl: string
  ) => {
    if (!externalUrl || !/^https?:\/\//i.test(externalUrl)) {
      showToast('Invalid URL for direct download.', 'info');
      return;
    }
    setDownloadingBlockId(blk.id);
    try {
      const res = await downloadRemoteMediaToOfflineCache({
        remoteUrl: externalUrl,
        topicId,
        sectionId,
        blockId: blk.id,
        preferredFileName: blk.mediaFileName || blk.titleEn,
        preferredMimeType: blk.mediaMimeType
      });
      if (res.success && res.dataUrl) {
        setResolvedMediaUrls((prev) => ({ ...prev, [blk.id]: res.dataUrl! }));
        setFailedBlockImages((prev) => {
          if (!prev[blk.id]) return prev;
          const copy = { ...prev };
          delete copy[blk.id];
          return copy;
        });
      }
      showToast(res.messageAr, res.success ? 'success' : 'info');
    } finally {
      setDownloadingBlockId(null);
    }
  };

  const handleOpenInExternalApp = async (
    blk: TopicContentBlock,
    fallbackUrl?: string
  ) => {
    const detectedLink =
      blk.externalUrl && /^https?:\/\//i.test(blk.externalUrl)
        ? detectExternalMediaKind(
            blk.externalUrl,
            blk.mediaMimeType,
            blk.mediaFileName
          )
        : null;
    const preferExternalWebUrl =
      blk.type === 'video_link' &&
      Boolean(blk.externalUrl && /^https?:\/\//i.test(blk.externalUrl)) &&
      (!detectedLink ||
        detectedLink.kind === 'link' ||
        detectedLink.kind === 'video_embed');

    const targetUrl = preferExternalWebUrl
      ? blk.externalUrl!
      : resolvedMediaUrls[blk.id] ||
        (blk.mediaUrl && !blk.mediaUrl.startsWith('idb://') ? blk.mediaUrl : '') ||
        blk.externalUrl ||
        fallbackUrl ||
        '';

    const resolvedMime = /^https?:\/\//i.test(targetUrl)
      ? ''
      : normalizeMediaMimeType(
          blk.mediaMimeType,
          blk.mediaFileName,
          targetUrl
        );

    const res = await openMediaInExternalApp(
      targetUrl,
      blk.mediaFileName || blk.titleEn || 'UMEDT_Media',
      resolvedMime
    );
    showToast(res.messageAr, res.opened ? 'success' : 'info');
  };

  const handleDownloadInlineAttachment = async (blk: TopicContentBlock) => {
    const fileName = blk.mediaFileName || blk.titleEn || 'Attachment.pdf';
    let contentOrUrl =
      resolvedMediaUrls[blk.id] ||
      (blk.mediaUrl && !blk.mediaUrl.startsWith('idb://') ? blk.mediaUrl : '') ||
      blk.externalUrl ||
      blk.text ||
      '';

    if (contentOrUrl.startsWith('idb://') || (!contentOrUrl && blk.mediaIdbKey)) {
      const key = contentOrUrl.startsWith('idb://')
        ? contentOrUrl.slice(6)
        : blk.mediaIdbKey || '';
      const rec = key ? await getLocalMediaRecord(key) : null;
      contentOrUrl = rec?.dataUrl || '';
    }

    if (!contentOrUrl) {
      showToast('Attached file is empty or could not be found in local storage.', 'info');
      return;
    }

    if (/^https?:\/\//i.test(contentOrUrl)) {
      await handleCacheExternalMediaOffline(blk, contentOrUrl);
      return;
    }

    if (contentOrUrl.startsWith('data:')) {
      const commaIdx = contentOrUrl.indexOf(',');
      const header = commaIdx !== -1 ? contentOrUrl.slice(5, commaIdx) : '';
      const dataPart = commaIdx !== -1 ? contentOrUrl.slice(commaIdx + 1) : '';
      const mime = normalizeMediaMimeType(
        header.split(';')[0] || blk.mediaMimeType,
        fileName,
        contentOrUrl
      );
      const payload = header.includes('base64')
        ? base64ToUint8Array(dataPart)
        : decodeURIComponent(dataPart);
      const res = await prepareAndDownloadFile({
        filename: fileName,
        content: payload,
        mime
      });
      if (res.initiated) {
        showToast(res.messageAr);
      } else {
        showToast(res.error || 'Could not save the attached file.', 'info');
      }
      return;
    }

    const normalizedMime = normalizeMediaMimeType(
      blk.mediaMimeType,
      fileName,
      contentOrUrl
    );
    const textMime =
      normalizedMime === 'application/octet-stream'
        ? 'text/plain;charset=utf-8'
        : normalizedMime.startsWith('text/') || normalizedMime === 'application/json'
          ? `${normalizedMime};charset=utf-8`
          : normalizedMime;

    const res = await prepareAndDownloadFile({
      filename: fileName,
      content: contentOrUrl,
      mime: textMime
    });
    if (res.initiated) {
      showToast(res.messageAr, 'success');
    } else {
      showToast(res.error || 'Could not download the attached file.', 'info');
    }
  };

  const handlePreviewTextAttachment = async (
    blk: TopicContentBlock,
    resolvedSrc: string
  ) => {
    const fileName = blk.mediaFileName || blk.titleEn || 'Study_Sheet.txt';
    const mimeType = normalizeMediaMimeType(
      blk.mediaMimeType,
      fileName,
      resolvedSrc
    );
    let textContent = '';

    if (resolvedSrc.startsWith('data:')) {
      const commaIdx = resolvedSrc.indexOf(',');
      const header = commaIdx !== -1 ? resolvedSrc.slice(5, commaIdx) : '';
      const dataPart = commaIdx !== -1 ? resolvedSrc.slice(commaIdx + 1) : '';
      if (header.includes('base64')) {
        textContent = new TextDecoder('utf-8', { fatal: false }).decode(
          base64ToUint8Array(dataPart)
        );
      } else {
        try {
          textContent = decodeURIComponent(dataPart);
        } catch {
          textContent = dataPart;
        }
      }
    } else if (/^https?:\/\//i.test(resolvedSrc)) {
      const cached = await downloadRemoteMediaToOfflineCache({
        remoteUrl: resolvedSrc,
        topicId,
        sectionId,
        blockId: blk.id,
        preferredFileName: fileName,
        preferredMimeType: mimeType
      });
      if (cached.success && cached.dataUrl) {
        setResolvedMediaUrls((prev) => ({ ...prev, [blk.id]: cached.dataUrl }));
        const commaIdx = cached.dataUrl.indexOf(',');
        const dataPart = commaIdx !== -1 ? cached.dataUrl.slice(commaIdx + 1) : '';
        textContent = new TextDecoder('utf-8', { fatal: false }).decode(
          base64ToUint8Array(dataPart)
        );
      } else {
        showToast(cached.messageAr, 'info');
        return;
      }
    } else {
      textContent = resolvedSrc || blk.text || '';
    }

    setInlineTextModal({
      title: fileName,
      content: textContent,
      fileName,
      mimeType
    });
  };

  return (
    <div className="space-y-4">
      {sortedBlocks.map((blk) => {
        if (blk.type === 'heading') {
          return (
            <div key={blk.id} className="pt-2 space-y-0.5">
              <h3
                dir="ltr"
                className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white text-left"
              >
                {blk.titleEn || blk.text}
              </h3>
              {blk.titleAr && blk.titleAr !== blk.titleEn && (
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  {blk.titleAr}
                </p>
              )}
            </div>
          );
        }

        if (blk.type === 'paragraph') {
          return (
            <div key={blk.id} className="space-y-1.5">
              {blk.text && (
                <p
                  dir="auto"
                  className="text-sm sm:text-[15px] leading-[1.85] text-slate-800 dark:text-slate-200 whitespace-pre-line"
                >
                  {blk.text}
                </p>
              )}
              {blk.textAr && blk.textAr !== blk.text && (
                <p className="text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-400 whitespace-pre-line">
                  {blk.textAr}
                </p>
              )}
            </div>
          );
        }

        if (blk.type === 'clinical_note') {
          return (
            <div
              key={blk.id}
              className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold text-amber-800 dark:text-amber-300">
                <span dir="auto" className="break-words">{blk.titleEn || 'Clinical Correlation & High-Yield Note'}</span>
                {blk.titleAr && blk.titleAr !== blk.titleEn && <span dir="auto">{blk.titleAr}</span>}
              </div>
              <p
                dir="auto"
                className="text-xs sm:text-sm leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-line"
              >
                {blk.text}
              </p>
            </div>
          );
        }

        if (blk.type === 'table') {
          const headers = blk.tableHeaders || [];
          const visibleRows = (blk.tableRows || []).filter((r) =>
            r.some((cell) => String(cell ?? '').trim().length > 0)
          );
          const colCount = Math.max(
            headers.length,
            visibleRows.reduce((max, r) => Math.max(max, r.length), 0)
          );
          const cellWidthClass =
            colCount >= 3 ? 'min-w-[125px] max-w-[240px]' : 'min-w-[100px]';

          return (
            <div
              key={blk.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900 my-1"
            >
              {(blk.titleEn || blk.titleAr) && (
                <div className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <span dir="auto" className="text-xs font-extrabold text-slate-900 dark:text-white break-words">
                    {blk.titleEn || blk.titleAr}
                  </span>
                  {blk.titleEn && blk.titleAr && blk.titleAr !== blk.titleEn && (
                    <span className="text-xs text-slate-500">{blk.titleAr}</span>
                  )}
                </div>
              )}
              <div className="w-full max-w-full overflow-x-auto">
                <table className="w-full text-xs leading-snug text-left border-collapse" dir="ltr">
                  {headers.length > 0 && (
                    <thead>
                      <tr className="bg-slate-100/90 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700">
                        {headers.map((h, hIdx) => (
                          <th
                            key={hIdx}
                            dir="auto"
                            className={`px-2.5 py-2 font-extrabold text-slate-900 dark:text-slate-100 border-r last:border-r-0 border-slate-200/80 dark:border-slate-700/80 align-bottom ${cellWidthClass}`}
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {visibleRows.map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className="odd:bg-white even:bg-slate-50/60 dark:odd:bg-slate-900 dark:even:bg-slate-950/50"
                      >
                        {Array.from({ length: colCount }).map((_, cIdx) => (
                          <td
                            key={cIdx}
                            dir="auto"
                            className={`px-2.5 py-2 text-slate-700 dark:text-slate-300 align-top break-words whitespace-pre-line border-r last:border-r-0 border-slate-200/70 dark:border-slate-800/70 first:font-bold first:text-slate-900 dark:first:text-slate-100 ${cellWidthClass}`}
                          >
                            {row[cIdx] ?? ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        }

        if (blk.type === 'image') {
          const remoteUrl =
            blk.externalUrl ||
            (blk.mediaUrl && /^https?:\/\//i.test(blk.mediaUrl) ? blk.mediaUrl : '');
          const imgSrc =
            resolvedMediaUrls[blk.id] ||
            (blk.mediaUrl && !blk.mediaUrl.startsWith('idb://') ? blk.mediaUrl : '') ||
            remoteUrl;
          if (!imgSrc) return null;
          const isCachedLocally = Boolean(
            resolvedMediaUrls[blk.id] || imgSrc.startsWith('data:')
          );
          const hasImageError = Boolean(failedBlockImages[blk.id]);
          const isSvgImg =
            imgSrc.startsWith('data:image/svg') ||
            imgSrc.toLowerCase().includes('.svg') ||
            (blk.mediaMimeType || '').includes('svg') ||
            (blk.mediaFileName || '').toLowerCase().endsWith('.svg');

          return (
            <figure
              key={blk.id}
              className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 my-2 max-w-full"
            >
              {!hasImageError ? (
                <img
                  src={imgSrc}
                  alt={blk.captionEn || blk.captionAr || 'Medical diagram'}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onClick={() =>
                    setZoomedImage({
                      src: imgSrc,
                      caption: blk.captionEn || blk.captionAr || ''
                    })
                  }
                  onLoad={() => {
                    if (failedBlockImages[blk.id]) {
                      setFailedBlockImages((prev) => {
                        const copy = { ...prev };
                        delete copy[blk.id];
                        return copy;
                      });
                    }
                  }}
                  onError={() => {
                    setFailedBlockImages((prev) => ({ ...prev, [blk.id]: true }));
                  }}
                  className={`w-full max-w-full h-auto max-h-[420px] object-contain mx-auto cursor-zoom-in ${
                    isSvgImg ? 'bg-white dark:bg-slate-900 p-2' : 'bg-slate-950'
                  }`}
                />
              ) : (
                <div className="min-h-[140px] flex flex-col items-center justify-center p-5 text-center space-y-2.5 bg-slate-100 dark:bg-slate-900">
                  <ImageIcon className="w-7 h-7 text-slate-400" />
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Unable to load image from URL — try caching offline or opening externally.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setFailedBlockImages((prev) => {
                          const copy = { ...prev };
                          delete copy[blk.id];
                          return copy;
                        })
                      }
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center gap-1"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry</span>
                    </button>
                    {remoteUrl && isDownloadableMediaUrl(remoteUrl, blk.mediaMimeType, blk.mediaFileName) && (
                      <button
                        type="button"
                        disabled={downloadingBlockId === blk.id}
                        onClick={() => void handleCacheExternalMediaOffline(blk, remoteUrl)}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{downloadingBlockId === blk.id ? 'Fetching...' : 'Fetch Offline'}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
              <figcaption className="p-3 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 text-xs flex flex-wrap items-center justify-between gap-2">
                <span dir="auto" className="leading-relaxed break-words">
                  {blk.captionEn || blk.captionAr || blk.mediaFileName || 'Illustration'}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {remoteUrl &&
                    !isCachedLocally &&
                    isDownloadableMediaUrl(remoteUrl, blk.mediaMimeType, blk.mediaFileName) && (
                      <button
                        type="button"
                        disabled={downloadingBlockId === blk.id}
                        onClick={() => void handleCacheExternalMediaOffline(blk, remoteUrl)}
                        className="min-h-[36px] px-2.5 py-1 rounded-xl bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" />
                        <span>
                          {downloadingBlockId === blk.id ? 'Saving...' : 'Download Offline'}
                        </span>
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => void handleOpenInExternalApp(blk, imgSrc)}
                    className="min-h-[36px] px-2.5 py-1 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-[11px] font-bold flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Open Externally</span>
                  </button>
                </div>
              </figcaption>
            </figure>
          );
        }

        if (blk.type === 'video' || blk.type === 'video_link') {
          const remoteUrl =
            blk.externalUrl ||
            (blk.mediaUrl && /^https?:\/\//i.test(blk.mediaUrl) ? blk.mediaUrl : '');
          const localOrDirectSrc =
            resolvedMediaUrls[blk.id] ||
            (blk.mediaUrl && !blk.mediaUrl.startsWith('idb://') ? blk.mediaUrl : '') ||
            remoteUrl;
          if (!localOrDirectSrc) return null;

          const detected = detectExternalMediaKind(
            remoteUrl || localOrDirectSrc,
            blk.mediaMimeType,
            blk.mediaFileName
          );
          const canCacheOffline =
            Boolean(remoteUrl) &&
            isDownloadableMediaUrl(remoteUrl, blk.mediaMimeType, blk.mediaFileName);
          const isPlayableVideoFile =
            detected.kind === 'video_direct' ||
            localOrDirectSrc.startsWith('data:video/') ||
            (blk.type === 'video' &&
              detected.kind !== 'link' &&
              detected.kind !== 'video_embed');
          const isAudioLink =
            detected.kind === 'audio' ||
            localOrDirectSrc.startsWith('data:audio/');
          const isCachedLocally = Boolean(
            resolvedMediaUrls[blk.id] ||
              localOrDirectSrc.startsWith('data:video/') ||
              localOrDirectSrc.startsWith('data:audio/')
          );
          const domainLabel = (() => {
            try {
              if (/^https?:\/\//i.test(remoteUrl)) {
                return new URL(remoteUrl).hostname.replace(/^www\./, '');
              }
            } catch {
              // ignore
            }
            return '';
          })();

          return (
            <div
              key={blk.id}
              className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 min-w-0">
                    {detected.kind === 'video_embed' || isPlayableVideoFile ? (
                      <Video className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <Globe className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    )}
                    <p
                      dir="ltr"
                      className="text-xs sm:text-sm font-extrabold text-emerald-700 dark:text-emerald-400 break-words text-left"
                    >
                      {blk.titleEn || blk.mediaFileName || remoteUrl || 'Medical Resource'}
                    </p>
                  </div>
                  {(blk.titleAr || blk.text) && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                      {blk.titleAr || blk.text}
                    </p>
                  )}
                  {domainLabel && (
                    <p className="text-[11px] font-mono text-slate-400" dir="ltr">
                      {domainLabel}
                      {detected.kind === 'video_embed'
                        ? ' · Embedded Video'
                        : detected.kind === 'link'
                          ? ' · External Reference'
                          : ''}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {canCacheOffline && !isCachedLocally && (
                    <button
                      type="button"
                      disabled={downloadingBlockId === blk.id}
                      onClick={() => void handleCacheExternalMediaOffline(blk, remoteUrl)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        {downloadingBlockId === blk.id ? 'Downloading...' : 'Save Offline'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleOpenInExternalApp(blk, remoteUrl || localOrDirectSrc)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                      detected.kind === 'link'
                        ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>
                      {detected.kind === 'link'
                        ? 'Open Link in Browser'
                        : detected.kind === 'video_embed'
                          ? 'Open in YouTube / Browser'
                          : 'Open in External App'}
                    </span>
                  </button>
                </div>
              </div>

              {isPlayableVideoFile ? (
                <video
                  controls
                  playsInline
                  preload="metadata"
                  src={localOrDirectSrc}
                  className="w-full max-h-[380px] rounded-xl bg-black"
                />
              ) : isAudioLink ? (
                <audio
                  controls
                  preload="metadata"
                  src={localOrDirectSrc}
                  className="w-full"
                />
              ) : detected.kind === 'video_embed' && detected.embedUrl ? (
                typeof navigator !== 'undefined' && navigator.onLine === false ? (
                  <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 text-center space-y-1">
                    <p className="font-bold">Embedded YouTube video requires an internet connection to play.</p>
                    <p dir="ltr" className="text-[11px] font-mono text-slate-400 break-all">
                      {remoteUrl}
                    </p>
                  </div>
                ) : (
                  <div className="w-full aspect-video rounded-xl overflow-hidden bg-black border border-slate-800">
                    <iframe
                      src={detected.embedUrl}
                      title={blk.titleEn || 'Embedded Video'}
                      referrerPolicy="strict-origin-when-cross-origin"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      className="w-full h-full border-0"
                    />
                  </div>
                )
              ) : null}
            </div>
          );
        }

        if (blk.type === 'audio') {
          const remoteAudioUrl =
            blk.externalUrl ||
            (blk.mediaUrl && /^https?:\/\//i.test(blk.mediaUrl) ? blk.mediaUrl : '');
          const activeAudioSrc =
            resolvedMediaUrls[blk.id] ||
            (blk.mediaUrl && !blk.mediaUrl.startsWith('idb://') ? blk.mediaUrl : '') ||
            remoteAudioUrl;
          const isCachedLocally = Boolean(
            resolvedMediaUrls[blk.id] ||
              (activeAudioSrc && activeAudioSrc.startsWith('data:'))
          );

          return (
            <div key={blk.id} className="space-y-2">
              <VoiceRecorderBlock
                topicId={topicId}
                sectionId={sectionId}
                blockId={blk.id}
                initialAudioUrl={activeAudioSrc || blk.mediaUrl}
                initialMediaIdbKey={blk.mediaIdbKey}
                initialDurationSeconds={blk.mediaDurationSeconds}
                initialTitleEn={blk.titleEn}
                initialTitleAr={blk.titleAr}
                readOnly={true}
                showToast={showToast}
              />
              {(remoteAudioUrl || activeAudioSrc) && (
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {remoteAudioUrl && !isCachedLocally && (
                    <button
                      type="button"
                      disabled={downloadingBlockId === blk.id}
                      onClick={() =>
                        void handleCacheExternalMediaOffline(blk, remoteAudioUrl)
                      }
                      className="min-h-[32px] px-2.5 py-1 rounded-xl bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1"
                    >
                      <Download className="w-3 h-3" />
                      <span>
                        {downloadingBlockId === blk.id
                          ? 'Downloading...'
                          : 'Download Audio Offline'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleOpenInExternalApp(blk, activeAudioSrc)}
                    className="min-h-[32px] px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Open in External Player</span>
                  </button>
                </div>
              )}
            </div>
          );
        }

        if (blk.type === 'attachment') {
          const remoteUrl =
            blk.externalUrl ||
            (blk.mediaUrl && /^https?:\/\//i.test(blk.mediaUrl) ? blk.mediaUrl : '');
          const resolvedSrc =
            resolvedMediaUrls[blk.id] ||
            (blk.mediaUrl && !blk.mediaUrl.startsWith('idb://') ? blk.mediaUrl : '') ||
            remoteUrl;
          const normalizedMime = normalizeMediaMimeType(
            blk.mediaMimeType,
            blk.mediaFileName,
            resolvedSrc
          );
          const isPdf =
            normalizedMime.includes('pdf') ||
            (blk.mediaFileName || '').toLowerCase().endsWith('.pdf') ||
            resolvedSrc.toLowerCase().includes('.pdf') ||
            resolvedSrc.startsWith('data:application/pdf');
          const isInlinePlainText =
            Boolean(resolvedSrc) &&
            !resolvedSrc.startsWith('data:') &&
            !resolvedSrc.startsWith('idb://') &&
            !/^https?:\/\//i.test(resolvedSrc);
          const isTextDoc =
            !isPdf &&
            (isInlinePlainText ||
              normalizedMime.startsWith('text/') ||
              normalizedMime === 'application/json' ||
              /\.(txt|json|md|csv)$/i.test(blk.mediaFileName || blk.titleEn || ''));
          const canCacheOffline =
            Boolean(remoteUrl) &&
            isDownloadableMediaUrl(remoteUrl, normalizedMime, blk.mediaFileName);
          const isCachedLocally = Boolean(
            resolvedMediaUrls[blk.id] ||
              resolvedSrc.startsWith('data:') ||
              isInlinePlainText
          );

          return (
            <div
              key={blk.id}
              className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <Paperclip className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p
                    dir="auto"
                    className="text-xs font-extrabold text-slate-900 dark:text-white truncate text-left"
                  >
                    {blk.mediaFileName || blk.titleEn || 'Attached Medical Document'}
                  </p>
                  <p dir="auto" className="text-[11px] text-slate-500 break-words">
                    {blk.titleAr || normalizedMime} ·{' '}
                    {blk.mediaSizeBytes
                      ? formatBytesLabel(blk.mediaSizeBytes)
                      : blk.text || (isCachedLocally ? 'Saved Offline' : 'External Link')}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {isPdf && resolvedSrc && (
                  <button
                    type="button"
                    onClick={() =>
                      setInlinePdfModal({
                        url: resolvedSrc,
                        title: blk.mediaFileName || blk.titleEn || 'PDF Viewer',
                        mimeType: normalizedMime || 'application/pdf'
                      })
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 text-white dark:bg-slate-800 text-xs font-bold flex items-center gap-1.5"
                  >
                    <span>Preview PDF</span>
                  </button>
                )}
                {isTextDoc && resolvedSrc && (
                  <button
                    type="button"
                    onClick={() => void handlePreviewTextAttachment(blk, resolvedSrc)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 text-white dark:bg-slate-800 text-xs font-bold flex items-center gap-1.5"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Preview Text</span>
                  </button>
                )}
                {canCacheOffline && !isCachedLocally && (
                  <button
                    type="button"
                    disabled={downloadingBlockId === blk.id}
                    onClick={() => void handleCacheExternalMediaOffline(blk, remoteUrl)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {downloadingBlockId === blk.id ? 'Downloading...' : 'Save Offline'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDownloadInlineAttachment(blk)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenInExternalApp(blk, resolvedSrc)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>External App</span>
                </button>
              </div>
            </div>
          );
        }

        if (blk.type === 'question' && blk.inlineQuestion) {
          const iq = blk.inlineQuestion;
          const chosenKey = inlineQuizAnswers[blk.id] || '';
          const isCorrect =
            chosenKey && iq.correctOptionKeys.includes(chosenKey.toUpperCase());

          return (
            <div
              key={blk.id}
              className="p-4 rounded-2xl bg-emerald-500/5 border border-emerald-500/30 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                <span dir="ltr">Inline Self-Check Question</span>
              </div>
              <p
                dir="ltr"
                className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white text-left"
              >
                {iq.questionEn}
              </p>
              <div className="space-y-1.5">
                {iq.options.map((opt) => {
                  const selected = chosenKey === opt.key;
                  const right = iq.correctOptionKeys.includes(opt.key);
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() =>
                        setInlineQuizAnswers((prev) => ({
                          ...prev,
                          [blk.id]: opt.key
                        }))
                      }
                      className={`w-full min-h-[42px] px-3 py-2 rounded-xl border text-left text-xs font-bold flex items-center justify-between ${
                        chosenKey
                          ? right
                            ? 'bg-emerald-500/15 border-emerald-500 text-emerald-900 dark:text-emerald-200'
                            : selected
                              ? 'bg-rose-500/15 border-rose-500 text-rose-900 dark:text-rose-200'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-emerald-500'
                      }`}
                    >
                      <span dir="ltr">
                        {opt.key}) {opt.textEn}
                      </span>
                      {chosenKey && right && (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                      )}
                      {chosenKey && selected && !right && (
                        <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
              {chosenKey && (
                <p
                  dir="ltr"
                  className={`text-xs p-2.5 rounded-xl ${
                    isCorrect
                      ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                      : 'bg-rose-500/10 text-rose-800 dark:text-rose-200'
                  }`}
                >
                  {iq.explanationEn}
                </p>
              )}
            </div>
          );
        }

        if (blk.type === 'diagram') {
          const remoteUrl =
            blk.externalUrl ||
            (blk.mediaUrl && /^https?:\/\//i.test(blk.mediaUrl) ? blk.mediaUrl : '');
          const resolvedUrlForBlock = resolvedMediaUrls[blk.id] || '';
          const rawSvg = blk.diagramSvg
            ? sanitizeSvgMarkup(blk.diagramSvg)
            : extractInlineSvgFromDataUrl(resolvedUrlForBlock);
          const imgSrc =
            resolvedUrlForBlock ||
            (blk.mediaUrl && !blk.mediaUrl.startsWith('idb://') ? blk.mediaUrl : '') ||
            remoteUrl;
          const svgDataUri = rawSvg
            ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(rawSvg)}`
            : '';
          const isCachedLocally = Boolean(
            rawSvg || resolvedUrlForBlock || (imgSrc && imgSrc.startsWith('data:'))
          );

          return (
            <figure
              key={blk.id}
              className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 my-2 max-w-full"
            >
              {(blk.titleEn || blk.titleAr) && (
                <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <span dir="ltr" className="text-xs font-extrabold text-slate-900 dark:text-white">
                    {blk.titleEn || 'Medical Diagram'}
                  </span>
                  {blk.titleAr && (
                    <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                      {blk.titleAr}
                    </span>
                  )}
                </div>
              )}

              {rawSvg ? (
                <div
                  onClick={() =>
                    openLightbox({
                      src: svgDataUri,
                      svgHtml: rawSvg,
                      caption: blk.captionEn || blk.captionAr || blk.titleEn || blk.titleAr || ''
                    })
                  }
                  className="p-1.5 bg-white dark:bg-slate-950 flex justify-center overflow-x-auto cursor-zoom-in [&>svg]:w-full [&>svg]:max-w-full [&>svg]:h-auto"
                  dangerouslySetInnerHTML={{ __html: rawSvg }}
                />
              ) : imgSrc && !failedBlockImages[blk.id] ? (
                <img
                  src={imgSrc}
                  alt={blk.captionEn || blk.titleEn || 'Medical diagram'}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onClick={() =>
                    openLightbox({
                      src: imgSrc,
                      caption: blk.captionEn || blk.captionAr || blk.titleEn || blk.titleAr || ''
                    })
                  }
                  onError={() => {
                    setFailedBlockImages((prev) => ({ ...prev, [blk.id]: true }));
                  }}
                  className="w-full max-w-full h-auto max-h-[420px] object-contain mx-auto bg-white dark:bg-slate-900 p-1.5 cursor-zoom-in"
                />
              ) : (
                <div className="p-4 text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line text-center space-y-2">
                  <p dir="auto">{blk.text || blk.captionEn || blk.captionAr || 'Unable to load diagram from URL'}</p>
                  {failedBlockImages[blk.id] && (
                    <button
                      type="button"
                      onClick={() =>
                        setFailedBlockImages((prev) => {
                          const copy = { ...prev };
                          delete copy[blk.id];
                          return copy;
                        })
                      }
                      className="min-h-[34px] px-3 py-1 rounded-xl bg-slate-200 dark:bg-slate-800 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              )}

              {(blk.captionEn || blk.captionAr || (remoteUrl && !isCachedLocally)) && (
                <figcaption className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-[11px] flex items-center justify-between gap-2">
                  {(blk.captionEn || blk.captionAr) ? (
                    <span dir="auto" className="text-slate-600 dark:text-slate-300 break-words">
                      {blk.captionEn || blk.captionAr}
                    </span>
                  ) : <span />}
                  {remoteUrl && !isCachedLocally && (
                    <button
                      type="button"
                      disabled={downloadingBlockId === blk.id}
                      onClick={() => void handleCacheExternalMediaOffline(blk, remoteUrl)}
                      className="h-7 px-2 rounded-lg bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3 h-3" />
                      <span>{downloadingBlockId === blk.id ? '...' : 'Save'}</span>
                    </button>
                  )}
                </figcaption>
              )}
            </figure>
          );
        }

        if (blk.type === 'mind_map') {
          const resolvedMindMap =
            blk.mindMapData ||
            (blk.mindMapId
              ? loadMindMaps().find((m) => m.id === blk.mindMapId)
              : undefined);

          if (!resolvedMindMap) return null;

          return (
            <div
              key={blk.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900 my-1"
            >
              <div className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Network className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <p
                    dir="auto"
                    className="text-xs font-extrabold text-slate-900 dark:text-white truncate"
                  >
                    {blk.titleAr || blk.titleEn || resolvedMindMap.title}
                  </p>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  {resolvedMindMap.nodes.length}
                </span>
              </div>

              <InteractiveMindMapCanvas
                document={resolvedMindMap}
                editable={false}
                compact={true}
                heightClassName="h-[190px] sm:h-[240px]"
                showToast={showToast}
              />
            </div>
          );
        }

        if (blk.type === 'pdf_viewer') {
          const remoteUrl =
            blk.externalUrl ||
            (blk.mediaUrl && /^https?:\/\//i.test(blk.mediaUrl) ? blk.mediaUrl : '');
          const resolvedSrc =
            resolvedMediaUrls[blk.id] ||
            (blk.mediaUrl && !blk.mediaUrl.startsWith('idb://') ? blk.mediaUrl : '') ||
            remoteUrl;
          const isCachedLocally = Boolean(
            resolvedMediaUrls[blk.id] || resolvedSrc.startsWith('data:')
          );

          return (
            <div
              key={blk.id}
              className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <FileText className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p dir="auto" className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                    {blk.titleEn || blk.titleAr || blk.mediaFileName || 'PDF Document'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums break-words">
                    {blk.mediaFileName || 'PDF'} ·{' '}
                    {blk.mediaSizeBytes
                      ? formatBytesLabel(blk.mediaSizeBytes)
                      : blk.text || (isCachedLocally ? 'Available offline' : 'Cloud link')}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {resolvedSrc && (
                  <button
                    type="button"
                    onClick={() =>
                      setInlinePdfModal({
                        url: resolvedSrc,
                        title: blk.titleEn || blk.titleAr || blk.mediaFileName || 'PDF',
                        mimeType: blk.mediaMimeType || 'application/pdf'
                      })
                    }
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-extrabold whitespace-nowrap shrink-0"
                  >
                    Preview PDF
                  </button>
                )}
                {remoteUrl && !isCachedLocally && (
                  <button
                    type="button"
                    disabled={downloadingBlockId === blk.id}
                    onClick={() => void handleCacheExternalMediaOffline(blk, remoteUrl)}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{downloadingBlockId === blk.id ? 'Downloading...' : 'Save Offline'}</span>
                  </button>
                )}
                {resolvedSrc && (
                  <button
                    type="button"
                    onClick={() => void handleOpenInExternalApp(blk, resolvedSrc)}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open</span>
                  </button>
                )}
              </div>
            </div>
          );
        }

        if (blk.type === 'book_reference') {
          const matchedBook = blk.bookId
            ? loadAcademicBooks().find((b) => b.id === blk.bookId)
            : undefined;
          const bookTitle =
            blk.titleEn ||
            matchedBook?.titleEn ||
            blk.titleAr ||
            matchedBook?.titleAr ||
            'Medical Book Reference';
          const bookPdfUrl =
            resolvedMediaUrls[blk.id] ||
            (blk.mediaUrl && !blk.mediaUrl.startsWith('idb://') ? blk.mediaUrl : '') ||
            blk.externalUrl ||
            matchedBook?.pdfUrl ||
            matchedBook?.mediaUrl ||
            matchedBook?.externalUrl ||
            '';

          const handleOpenBook = async () => {
            if (matchedBook?.mediaIdbKey) {
              const rec = await getLocalMediaRecord(matchedBook.mediaIdbKey);
              if (rec?.dataUrl) {
                setInlinePdfModal({
                  url: rec.dataUrl,
                  title: bookTitle,
                  mimeType: rec.mimeType || 'application/pdf'
                });
                return;
              }
            }
            if (bookPdfUrl) {
              setInlinePdfModal({
                url: bookPdfUrl,
                title: bookTitle,
                mimeType: 'application/pdf'
              });
              return;
            }
            showToast('This reference is not linked to a locally viewable PDF file yet', 'info');
          };

          return (
            <div
              key={blk.id}
              className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <BookOpen className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p dir="auto" className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white break-words">
                    {bookTitle}
                  </p>
                  <p dir="auto" className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                    {blk.text || blk.captionEn || blk.captionAr || (matchedBook ? `${matchedBook.authors?.join(', ') || 'Academic Reference'} · ${(matchedBook.fileFormat || 'pdf').toUpperCase()}` : blk.bookId || 'Scientific Reference')}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleOpenBook()}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold whitespace-nowrap shrink-0"
                >
                  Open Book
                </button>
                {bookPdfUrl && /^https?:\/\//i.test(bookPdfUrl) && !resolvedMediaUrls[blk.id] && (
                  <button
                    type="button"
                    disabled={downloadingBlockId === blk.id}
                    onClick={() => void handleCacheExternalMediaOffline(blk, bookPdfUrl)}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{downloadingBlockId === blk.id ? 'Downloading...' : 'Offline'}</span>
                  </button>
                )}
              </div>
            </div>
          );
        }

        if (blk.type === 'exam_link') {
          const matchedExam = blk.examId
            ? loadAcademicExams().find((ex) => ex.id === blk.examId)
            : undefined;
          const examTitle =
            blk.titleEn ||
            matchedExam?.titleEn ||
            blk.titleAr ||
            matchedExam?.titleAr ||
            'Self-Assessment Exam';
          const qCount = matchedExam?.questionIds?.length || matchedExam?.questions?.length;

          return (
            <div
              key={blk.id}
              className="p-3.5 sm:p-4 rounded-2xl bg-emerald-500/5 border border-emerald-500/30 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <GraduationCap className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p dir="auto" className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white break-words">
                    {examTitle}
                  </p>
                  <p dir="auto" className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                    {blk.text ||
                      (matchedExam
                        ? `${qCount || 0} questions · ${matchedExam.durationMinutes || 15} min`
                        : 'Practice exam linked to this topic')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (onOpenExamOrQuiz) {
                    onOpenExamOrQuiz(blk.examId, topicId);
                  } else {
                    showToast('You can open this exam from the quizzes bar above', 'info');
                  }
                }}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold whitespace-nowrap shrink-0"
              >
                Start Exam
              </button>
            </div>
          );
        }

        return (
          <div
            key={blk.id}
            className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1"
          >
            {(blk.titleEn || blk.titleAr) && (
              <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                {blk.titleAr || blk.titleEn}
              </p>
            )}
            {blk.text && (
              <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line">
                {blk.text}
              </p>
            )}
          </div>
        );
      })}

      {/* Fullscreen Interactive Pinch-to-Zoom & Pan Lightbox */}
      {zoomedImage && (
        <div
          className="fixed inset-0 z-[200] bg-slate-950/95 flex flex-col select-none"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-900/95 border-b border-slate-800 shrink-0">
            <span dir="auto" className="text-xs font-bold text-slate-100 truncate min-w-0 flex-1">
              {zoomedImage.caption || 'Preview'}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setLbScale((s) => Math.max(1, Number((s - 0.5).toFixed(2))))}
                className="h-8 w-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center"
                title="Zoom Out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setLbScale(1);
                  setLbPan({ x: 0, y: 0 });
                  setLbRotate(0);
                }}
                className="h-8 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 text-[11px] font-mono font-bold"
                title="Reset"
              >
                {Math.round(lbScale * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setLbScale((s) => Math.min(5, Number((s + 0.5).toFixed(2))))}
                className="h-8 w-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center"
                title="Zoom In"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setLbRotate((r) => (r + 90) % 360)}
                className="h-8 w-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center"
                title="Rotate"
              >
                <RotateCw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoomedImage(null)}
                className="h-8 w-8 rounded-lg bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center ml-1"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="flex-1 w-full h-full overflow-hidden flex items-center justify-center touch-none cursor-grab active:cursor-grabbing p-2"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              lbPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              if (lbPointersRef.current.size === 2) {
                const pts = Array.from(lbPointersRef.current.values());
                lbPinchStartDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
                lbPinchStartScaleRef.current = lbScale;
                lbDragStartRef.current = null;
              } else if (lbPointersRef.current.size === 1) {
                const now = Date.now();
                if (now - lbLastTapRef.current < 280) {
                  lbLastTapRef.current = 0;
                  setLbScale((s) => {
                    if (s > 1.2) {
                      setLbPan({ x: 0, y: 0 });
                      return 1;
                    }
                    return 2.5;
                  });
                } else {
                  lbLastTapRef.current = now;
                  lbDragStartRef.current = { x: e.clientX, y: e.clientY, panX: lbPan.x, panY: lbPan.y };
                }
              }
            }}
            onPointerMove={(e) => {
              if (!lbPointersRef.current.has(e.pointerId)) return;
              lbPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              if (lbPointersRef.current.size === 2 && lbPinchStartDistRef.current > 0) {
                const pts = Array.from(lbPointersRef.current.values());
                const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
                const nextScale = Math.min(5, Math.max(1, lbPinchStartScaleRef.current * (dist / lbPinchStartDistRef.current)));
                setLbScale(nextScale);
              } else if (lbPointersRef.current.size === 1 && lbDragStartRef.current) {
                const dx = e.clientX - lbDragStartRef.current.x;
                const dy = e.clientY - lbDragStartRef.current.y;
                setLbPan({ x: lbDragStartRef.current.panX + dx, y: lbDragStartRef.current.panY + dy });
              }
            }}
            onPointerUp={(e) => {
              lbPointersRef.current.delete(e.pointerId);
              if (lbPointersRef.current.size < 2) lbPinchStartDistRef.current = 0;
              if (lbPointersRef.current.size === 0) lbDragStartRef.current = null;
            }}
            onPointerCancel={(e) => {
              lbPointersRef.current.delete(e.pointerId);
              lbPinchStartDistRef.current = 0;
              lbDragStartRef.current = null;
            }}
            onWheel={(e) => {
              e.preventDefault();
              setLbScale((s) => Math.min(5, Math.max(1, Number((s + (e.deltaY < 0 ? 0.25 : -0.25)).toFixed(2)))));
            }}
          >
            <div
              style={{
                transform: `translate3d(${lbPan.x}px, ${lbPan.y}px, 0) scale(${lbScale}) rotate(${lbRotate}deg)`,
                transformOrigin: 'center center'
              }}
              className="transition-transform duration-75 ease-out max-w-full max-h-full flex items-center justify-center"
            >
              {zoomedImage.svgHtml ? (
                <div
                  className="bg-white rounded-xl p-2 shadow-2xl w-[94vw] max-w-[1000px] [&>svg]:w-full [&>svg]:h-auto"
                  dangerouslySetInnerHTML={{ __html: zoomedImage.svgHtml }}
                />
              ) : (
                <img
                  src={zoomedImage.src}
                  alt={zoomedImage.caption || 'Zoomed image'}
                  draggable={false}
                  className="max-h-[86dvh] max-w-[96vw] w-auto object-contain rounded-xl bg-white shadow-2xl"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Inline PDF Viewer Modal */}
      {inlinePdfModal && (
        <div
          onClick={() => setInlinePdfModal(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl h-[85dvh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <span
                dir="auto"
                className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate"
              >
                {inlinePdfModal.title}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const r = openMediaInExternalApp(
                      inlinePdfModal.url,
                      inlinePdfModal.title,
                      inlinePdfModal.mimeType || 'application/pdf'
                    );
                    showToast(r.messageAr);
                  }}
                  className="min-h-[34px] px-3 py-1 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open in External App</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInlinePdfModal(null)}
                  className="min-h-[34px] px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="w-full flex-1 min-h-0 overflow-hidden">
              <PdfDocumentReader
                source={inlinePdfModal.url}
                title={inlinePdfModal.title}
              />
            </div>
          </div>
        </div>
      )}

      {/* Inline Text / Study Sheet Viewer Modal */}
      {inlineTextModal && (
        <div
          onClick={() => setInlineTextModal(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[85dvh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <span
                dir="auto"
                className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate"
              >
                {inlineTextModal.title}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    void prepareAndDownloadFile({
                      filename: inlineTextModal.fileName,
                      content: inlineTextModal.content,
                      mime:
                        inlineTextModal.mimeType === 'application/octet-stream'
                          ? 'text/plain;charset=utf-8'
                          : `${inlineTextModal.mimeType};charset=utf-8`
                    }).then((r) => {
                      if (r.initiated) showToast(r.messageAr, 'success');
                    });
                  }}
                  className="min-h-[36px] px-3 py-1 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInlineTextModal(null)}
                  className="min-h-[36px] px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-bold"
                >
                  Close
                </button>
              </div>
            </div>
            <pre
              dir="auto"
              className="p-4 sm:p-5 overflow-y-auto text-xs sm:text-sm leading-relaxed font-sans whitespace-pre-wrap text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-950"
            >
              {inlineTextModal.content}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 2. REORDERABLE CONTENT BLOCKS EDITOR (Supports all 10 ContentBlock types)
// ============================================================================

interface SectionContentBlocksEditorProps {
  topicId?: string;
  sectionId: string;
  blocks: TopicContentBlock[];
  onChangeBlocks: (nextBlocks: TopicContentBlock[]) => void;
  showToast: (msg: string, type?: string) => void;
}

export const SectionContentBlocksEditor: React.FC<
  SectionContentBlocksEditorProps
> = ({ topicId, sectionId, blocks, onChangeBlocks, showToast }) => {
  const [showAddBlockPicker, setShowAddBlockPicker] = useState<boolean>(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);
  const [activeUploadBlockId, setActiveUploadBlockId] = useState<string | null>(
    null
  );

  const sortedBlocks = [...blocks].sort((a, b) => a.order - b.order);

  const updateBlockById = (
    blockId: string,
    patch: Partial<TopicContentBlock>
  ) => {
    const updated = sortedBlocks.map((b) =>
      b.id === blockId ? { ...b, ...patch } : b
    );
    onChangeBlocks(updated);
  };

  const moveBlock = (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= sortedBlocks.length) return;
    const copy = [...sortedBlocks];
    const [removed] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, removed);
    const reordered = copy.map((b, i) => ({ ...b, order: i + 1 }));
    onChangeBlocks(reordered);
  };

  const deleteBlock = (blockId: string) => {
    const target = sortedBlocks.find((b) => b.id === blockId);
    if (target?.mediaIdbKey) {
      void deleteLocalMediaRecord(target.mediaIdbKey);
    }
    const filtered = sortedBlocks
      .filter((b) => b.id !== blockId)
      .map((b, i) => ({ ...b, order: i + 1 }));
    onChangeBlocks(filtered);
  };

  const addNewContentBlock = (type: ContentBlockType) => {
    const newId = `cblk-${sectionId}-${Date.now()}`;
    const nextOrder = sortedBlocks.length + 1;
    let newBlock: TopicContentBlock = {
      id: newId,
      type,
      order: nextOrder
    };

    if (type === 'heading') {
      newBlock = {
        ...newBlock,
        titleEn: 'New Academic Subheading',
        titleAr: ''
      };
    } else if (type === 'paragraph') {
      newBlock = {
        ...newBlock,
        text: ''
      };
    } else if (type === 'clinical_note') {
      newBlock = {
        ...newBlock,
        titleEn: 'Clinical Correlation & High-Yield Note',
        titleAr: '',
        text: '',
        noteSeverity: 'high-yield'
      };
    } else if (type === 'table') {
      newBlock = {
        ...newBlock,
        titleEn: 'Diagnostic Comparison Table',
        titleAr: '',
        tableHeaders: ['Feature / Parameter', 'Condition A', 'Condition B'],
        tableRows: [
          ['Key Morphology', '', ''],
          ['Diagnostic Test', '', '']
        ]
      };
    } else if (type === 'image') {
      newBlock = {
        ...newBlock,
        mediaUrl: '',
        captionEn: '',
        captionAr: ''
      };
    } else if (type === 'video' || type === 'video_link') {
      newBlock = {
        ...newBlock,
        titleEn: '',
        titleAr: '',
        externalUrl: '',
        mediaUrl: ''
      };
    } else if (type === 'audio') {
      newBlock = {
        ...newBlock,
        titleEn: 'Clinical Audio / Voice Recording',
        titleAr: '',
        mediaUrl: '',
        externalUrl: ''
      };
    } else if (type === 'attachment') {
      newBlock = {
        ...newBlock,
        titleEn: '',
        mediaFileName: '',
        mediaUrl: '',
        externalUrl: ''
      };
    } else if (type === 'question') {
      const inlineQ: UnifiedQuizQuestion = {
        id: `inl-q-${Date.now()}`,
        type: 'single_choice',
        questionEn: '',
        options: [
          { key: 'A', textEn: '' },
          { key: 'B', textEn: '' },
          { key: 'C', textEn: '' },
          { key: 'D', textEn: '' }
        ],
        correctOptionKeys: ['A'],
        explanationEn: '',
        linkedTermIds: [],
        createdAt: new Date().toISOString()
      };
      newBlock = {
        ...newBlock,
        inlineQuestion: inlineQ
      };
    } else if (type === 'diagram') {
      newBlock = {
        ...newBlock,
        titleEn: 'Medical Concept Diagram',
        titleAr: '',
        diagramSvg: '',
        captionAr: '',
        externalUrl: ''
      };
    } else if (type === 'mind_map') {
      newBlock = {
        ...newBlock,
        titleEn: '',
        titleAr: '',
        mindMapId: undefined,
        mindMapData: undefined
      };
    } else if (type === 'pdf_viewer') {
      newBlock = {
        ...newBlock,
        titleEn: 'Reference PDF Viewer',
        titleAr: '',
        externalUrl: '',
        mediaFileName: 'reference.pdf'
      };
    } else if (type === 'book_reference') {
      newBlock = {
        ...newBlock,
        titleEn: 'Academic Textbook Chapter',
        titleAr: '',
        bookId: '',
        externalUrl: '',
        text: 'Chapter 1 · Pages 1-18'
      };
    } else if (type === 'exam_link') {
      newBlock = {
        ...newBlock,
        titleEn: 'Topic Assessment Exam',
        titleAr: '',
        examId: '',
        text: 'Comprehensive assessment exam for this topic'
      };
    }

    onChangeBlocks([...sortedBlocks, newBlock]);
    setShowAddBlockPicker(false);
  };

  const handleUploadInlineImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeUploadBlockId) return;
    const prevBlock = sortedBlocks.find((b) => b.id === activeUploadBlockId);
    const prevKey = prevBlock?.mediaIdbKey;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const idbKey = `img-${activeUploadBlockId}-${Date.now()}`;
      const saved = await saveLocalMediaRecord({
        id: idbKey,
        topicId,
        sectionId,
        blockId: activeUploadBlockId,
        mediaType: 'image',
        fileName: file.name,
        mimeType: file.type || 'image/png',
        sizeBytes: file.size,
        dataUrl,
        createdAt: new Date().toISOString()
      });
      if (!saved.success || !saved.verifiedInIdb) {
        showToast(saved.errorAr || 'Image is too large or could not be saved in IndexedDB', 'info');
        return;
      }
      if (prevKey && prevKey !== idbKey) {
        void deleteLocalMediaRecord(prevKey);
      }
      updateBlockById(activeUploadBlockId, {
        mediaUrl: dataUrl,
        mediaIdbKey: idbKey,
        mediaFileName: file.name,
        mediaMimeType: file.type || 'image/png',
        mediaSizeBytes: file.size,
        captionEn: file.name.replace(/\.[^/.]+$/, '')
      });
      showToast(`Image "${file.name}" saved in IndexedDB and inserted into the section`);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleUploadInlineVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeUploadBlockId) return;
    const prevBlock = sortedBlocks.find((b) => b.id === activeUploadBlockId);
    const prevKey = prevBlock?.mediaIdbKey;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const idbKey = `vid-${activeUploadBlockId}-${Date.now()}`;
      const saved = await saveLocalMediaRecord({
        id: idbKey,
        topicId,
        sectionId,
        blockId: activeUploadBlockId,
        mediaType: 'video_file',
        fileName: file.name,
        mimeType: file.type || 'video/mp4',
        sizeBytes: file.size,
        dataUrl,
        createdAt: new Date().toISOString()
      });
      if (!saved.success || !saved.verifiedInIdb) {
        showToast(saved.errorAr || 'Video exceeds the allowed size limit or could not be saved locally', 'info');
        return;
      }
      if (prevKey && prevKey !== idbKey) {
        void deleteLocalMediaRecord(prevKey);
      }
      updateBlockById(activeUploadBlockId, {
        mediaUrl: dataUrl,
        mediaIdbKey: idbKey,
        mediaFileName: file.name,
        mediaMimeType: file.type || 'video/mp4',
        mediaSizeBytes: file.size,
        titleEn: prevBlock?.titleEn || file.name,
        text: formatBytesLabel(file.size)
      });
      showToast(`Video "${file.name}" (${formatBytesLabel(file.size)}) uploaded and saved locally`);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleUploadInlineAttachment = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file || !activeUploadBlockId) return;
    const prevBlock = sortedBlocks.find((b) => b.id === activeUploadBlockId);
    const prevKey = prevBlock?.mediaIdbKey;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const idbKey = `att-${activeUploadBlockId}-${Date.now()}`;
      const saved = await saveLocalMediaRecord({
        id: idbKey,
        topicId,
        sectionId,
        blockId: activeUploadBlockId,
        mediaType: 'pdf_document',
        fileName: file.name,
        mimeType: file.type || 'application/pdf',
        sizeBytes: file.size,
        dataUrl,
        createdAt: new Date().toISOString()
      });
      if (!saved.success || !saved.verifiedInIdb) {
        showToast(saved.errorAr || 'File exceeds the safe limit or could not be saved in IndexedDB', 'info');
        return;
      }
      if (prevKey && prevKey !== idbKey) {
        void deleteLocalMediaRecord(prevKey);
      }
      updateBlockById(activeUploadBlockId, {
        mediaUrl: dataUrl,
        mediaIdbKey: idbKey,
        mediaFileName: file.name,
        mediaMimeType: file.type || 'application/pdf',
        mediaSizeBytes: file.size,
        titleEn: file.name,
        text: formatBytesLabel(file.size)
      });
      showToast(`File "${file.name}" (${formatBytesLabel(file.size)}) saved and attached to this section`);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-3">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        onChange={handleUploadInlineImage}
        className="hidden"
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        onChange={handleUploadInlineVideo}
        className="hidden"
      />
      <input
        ref={attachmentInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.txt,.md,.json,.csv,application/pdf"
        onChange={handleUploadInlineAttachment}
        className="hidden"
      />

      {sortedBlocks.map((blk, idx) => {
        const meta = CONTENT_BLOCK_TYPE_META[blk.type] || CONTENT_BLOCK_TYPE_META.paragraph;
        const IconComp = meta.icon;

        return (
          <div
            key={blk.id}
            className="w-full max-w-full min-w-0 p-2.5 rounded-xl bg-slate-50/75 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800/80 space-y-2 box-border"
          >
            {/* Block Header & Reorder Controls */}
            <div className="flex items-center justify-between gap-2 pb-1">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-700 dark:text-slate-300 min-w-0">
                <IconComp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="truncate">
                  {idx + 1}. {meta.labelEn}
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveBlock(idx, 'up')}
                  className="h-8 w-8 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 disabled:opacity-30 flex items-center justify-center"
                  title="Up"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === sortedBlocks.length - 1}
                  onClick={() => moveBlock(idx, 'down')}
                  className="h-8 w-8 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 disabled:opacity-30 flex items-center justify-center"
                  title="Down"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => deleteBlock(blk.id)}
                  className="h-8 w-8 rounded-lg text-rose-500 hover:bg-rose-500/10 flex items-center justify-center"
                  title="Delete"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Type-Specific Editor Fields */}
            {blk.type === 'heading' && (
              <MobileSafeInput
                type="text"
                dir="auto"
                value={blk.titleEn || blk.titleAr || ''}
                onValueChange={(val) =>
                  updateBlockById(blk.id, { titleEn: val, titleAr: '' })
                }
                placeholder="Subheading..."
                className="w-full min-w-0 min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
              />
            )}

            {(blk.type === 'paragraph' || blk.type === 'clinical_note') && (
              <div className="space-y-2">
                {blk.type === 'clinical_note' && (
                  <MobileSafeInput
                    type="text"
                    dir="auto"
                    value={blk.titleEn || blk.titleAr || ''}
                    onValueChange={(val) =>
                      updateBlockById(blk.id, { titleEn: val, titleAr: '' })
                    }
                    placeholder="Clinical Note Title..."
                    className="w-full min-w-0 min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                  />
                )}
                <MobileSafeTextarea
                  rows={4}
                  dir="auto"
                  value={blk.text || ''}
                  onValueChange={(val) =>
                    updateBlockById(blk.id, { text: val })
                  }
                  placeholder="Write here..."
                  className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs leading-relaxed"
                />
              </div>
            )}

            {blk.type === 'table' && (
              <TableBlockEditorFields
                blk={blk}
                onUpdate={(patch) => updateBlockById(blk.id, patch)}
              />
            )}

            {blk.type === 'image' && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveUploadBlockId(blk.id);
                      imageInputRef.current?.click();
                    }}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                  </button>
                  <MobileSafeInput
                    type="text"
                    dir="ltr"
                    value={
                      blk.externalUrl ||
                      (blk.mediaUrl && !blk.mediaUrl.startsWith('data:') && !blk.mediaUrl.startsWith('idb://')
                        ? blk.mediaUrl
                        : '')
                    }
                    onValueChange={(val) =>
                      updateBlockById(blk.id, {
                        externalUrl: val,
                        mediaUrl: val
                      })
                    }
                    placeholder="Image link..."
                    className="w-full sm:w-auto sm:flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                  />
                </div>
                <MobileSafeInput
                  type="text"
                  dir="auto"
                  value={blk.captionEn || ''}
                  onValueChange={(val) =>
                    updateBlockById(blk.id, {
                      captionEn: val,
                      captionAr: val
                    })
                  }
                  placeholder="Caption..."
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                />
                {blk.mediaUrl && !blk.mediaUrl.startsWith('idb://') && (
                  <img
                    src={blk.mediaUrl}
                    alt={blk.captionEn || 'Preview'}
                    loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                    className="max-w-full max-h-40 rounded-xl object-contain border border-slate-200 dark:border-slate-800"
                  />
                )}
              </div>
            )}

            {(blk.type === 'video' || blk.type === 'video_link') && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveUploadBlockId(blk.id);
                      videoInputRef.current?.click();
                    }}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                  </button>
                  <MobileSafeInput
                    type="url"
                    dir="ltr"
                    value={blk.externalUrl || ''}
                    onValueChange={(val) =>
                      updateBlockById(blk.id, { externalUrl: val })
                    }
                    placeholder="Video link..."
                    className="w-full sm:w-auto sm:flex-1 min-w-0 min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <MobileSafeInput
                    type="text"
                    dir="auto"
                    value={blk.titleEn || ''}
                    onValueChange={(val) =>
                      updateBlockById(blk.id, { titleEn: val })
                    }
                    placeholder="Title..."
                    className="w-full min-w-0 min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                  />
                  <MobileSafeInput
                    type="text"
                    dir="auto"
                    value={blk.titleAr || ''}
                    onValueChange={(val) =>
                      updateBlockById(blk.id, {
                        titleAr: val,
                        text: val
                      })
                    }
                    placeholder="Description..."
                    className="w-full min-w-0 min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                  />
                </div>
                {blk.mediaFileName && (
                  <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    Attached video file: {blk.mediaFileName} ({blk.text})
                  </p>
                )}
              </div>
            )}

            {blk.type === 'audio' && (
              <div className="space-y-2">
                <VoiceRecorderBlock
                  topicId={topicId}
                  sectionId={sectionId}
                  blockId={blk.id}
                  initialAudioUrl={blk.mediaUrl}
                  initialMediaIdbKey={blk.mediaIdbKey}
                  initialDurationSeconds={blk.mediaDurationSeconds}
                  initialTitleEn={blk.titleEn}
                  initialTitleAr={blk.titleAr}
                  readOnly={false}
                  onChange={(updated) => updateBlockById(blk.id, updated)}
                  showToast={showToast}
                />
                <MobileSafeInput
                  type="url"
                  dir="ltr"
                  value={blk.externalUrl || ''}
                  onValueChange={(val) =>
                    updateBlockById(blk.id, {
                      externalUrl: val,
                      mediaUrl: val || blk.mediaUrl
                    })
                  }
                  placeholder="Audio link..."
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                />
              </div>
            )}

            {blk.type === 'attachment' && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveUploadBlockId(blk.id);
                      attachmentInputRef.current?.click();
                    }}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                  </button>
                  <MobileSafeInput
                    type="url"
                    dir="ltr"
                    value={blk.externalUrl || ''}
                    onValueChange={(val) =>
                      updateBlockById(blk.id, {
                        externalUrl: val,
                        mediaUrl: val || blk.mediaUrl
                      })
                    }
                    placeholder="File link..."
                    className="w-full sm:w-auto sm:flex-1 min-w-0 min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                  />
                </div>
                <MobileSafeInput
                  type="text"
                  dir="auto"
                  value={blk.titleEn || blk.mediaFileName || ''}
                  onValueChange={(val) =>
                    updateBlockById(blk.id, {
                      titleEn: val,
                      mediaFileName: val
                    })
                  }
                  placeholder="Title..."
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                />
                {blk.mediaFileName && (
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                    Attached: {blk.mediaFileName} {blk.text ? `(${blk.text})` : ''}
                  </span>
                )}
              </div>
            )}

            {blk.type === 'question' && blk.inlineQuestion && (
              <div className="space-y-2">
                <MobileSafeInput
                  type="text"
                  dir="auto"
                  value={blk.inlineQuestion.questionEn}
                  onValueChange={(val) =>
                    updateBlockById(blk.id, {
                      inlineQuestion: {
                        ...blk.inlineQuestion!,
                        questionEn: val
                      }
                    })
                  }
                  placeholder="Question..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {blk.inlineQuestion.options.map((opt, oIdx) => {
                    const isRight = blk.inlineQuestion!.correctOptionKeys.includes(
                      opt.key
                    );
                    return (
                      <div key={opt.key} className="flex items-center gap-1.5 min-w-0 w-full">
                        <button
                          type="button"
                          onClick={() =>
                            updateBlockById(blk.id, {
                              inlineQuestion: {
                                ...blk.inlineQuestion!,
                                correctOptionKeys: [opt.key]
                              }
                            })
                          }
                          className={`min-h-[44px] min-w-[44px] rounded-xl font-mono text-xs font-bold border shrink-0 ${
                            isRight
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          {opt.key}
                        </button>
                        <MobileSafeInput
                          type="text"
                          dir="auto"
                          value={opt.textEn}
                          onValueChange={(val) => {
                            const nextOpts = blk.inlineQuestion!.options.map(
                              (item, i) =>
                                i === oIdx ? { ...item, textEn: val } : item
                            );
                            updateBlockById(blk.id, {
                              inlineQuestion: {
                                ...blk.inlineQuestion!,
                                options: nextOpts
                              }
                            });
                          }}
                          placeholder={`Option ${opt.key}...`}
                          className="flex-1 min-w-0 w-full min-h-[44px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                        />
                      </div>
                    );
                  })}
                </div>
                <MobileSafeInput
                  type="text"
                  dir="auto"
                  value={blk.inlineQuestion.explanationEn}
                  onValueChange={(val) =>
                    updateBlockById(blk.id, {
                      inlineQuestion: {
                        ...blk.inlineQuestion!,
                        explanationEn: val
                      }
                    })
                  }
                  placeholder="Explanation..."
                  className="w-full px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                />
              </div>
            )}

            {blk.type === 'diagram' && (
              <div className="space-y-2">
                <MobileSafeInput
                  type="text"
                  dir="auto"
                  value={blk.titleEn || blk.titleAr || ''}
                  onValueChange={(val) => updateBlockById(blk.id, { titleEn: val, titleAr: '' })}
                  placeholder="Diagram Title..."
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                />
                <MobileSafeTextarea
                  rows={3}
                  dir="ltr"
                  value={blk.diagramSvg || ''}
                  onValueChange={(val) => updateBlockById(blk.id, { diagramSvg: val })}
                  placeholder="Diagram code (optional)..."
                  className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono"
                />
                <MobileSafeInput
                  type="url"
                  dir="ltr"
                  value={blk.externalUrl || ''}
                  onValueChange={(val) =>
                    updateBlockById(blk.id, {
                      externalUrl: val,
                      mediaUrl: val
                    })
                  }
                  placeholder="Image link..."
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                />
              </div>
            )}

            {blk.type === 'mind_map' && (
              <MindMapBlockEditorFields
                blk={blk}
                topicId={topicId}
                onUpdate={(patch) => updateBlockById(blk.id, patch)}
                showToast={showToast}
              />
            )}

            {blk.type === 'pdf_viewer' && (
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <MobileSafeInput
                    type="text"
                    dir="auto"
                    value={blk.titleEn || blk.titleAr || ''}
                    onValueChange={(val) => updateBlockById(blk.id, { titleEn: val, titleAr: val })}
                    placeholder="Title..."
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                  />
                  <MobileSafeInput
                    type="text"
                    dir="ltr"
                    value={blk.mediaFileName || ''}
                    onValueChange={(val) => updateBlockById(blk.id, { mediaFileName: val })}
                    placeholder="File name..."
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono"
                  />
                </div>
                <MobileSafeInput
                  type="url"
                  dir="ltr"
                  value={blk.externalUrl || ''}
                  onValueChange={(val) =>
                    updateBlockById(blk.id, {
                      externalUrl: val,
                      mediaUrl: val
                    })
                  }
                  placeholder="PDF link..."
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                />
              </div>
            )}

            {blk.type === 'book_reference' && (
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <MobileSafeInput
                    type="text"
                    dir="auto"
                    value={blk.titleEn || blk.titleAr || ''}
                    onValueChange={(val) => updateBlockById(blk.id, { titleEn: val, titleAr: val })}
                    placeholder="Book title..."
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                  />
                  <MobileSafeInput
                    type="text"
                    dir="ltr"
                    value={blk.bookId || ''}
                    onValueChange={(val) => updateBlockById(blk.id, { bookId: val })}
                    placeholder="Book ID..."
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono"
                  />
                </div>
                <MobileSafeInput
                  type="url"
                  dir="ltr"
                  value={blk.externalUrl || ''}
                  onValueChange={(val) => updateBlockById(blk.id, { externalUrl: val })}
                  placeholder="Book link..."
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                />
              </div>
            )}

            {blk.type === 'exam_link' && (
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <MobileSafeInput
                    type="text"
                    dir="auto"
                    value={blk.titleEn || blk.titleAr || ''}
                    onValueChange={(val) => updateBlockById(blk.id, { titleEn: val, titleAr: val })}
                    placeholder="Exam title..."
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                  />
                  <MobileSafeInput
                    type="text"
                    dir="ltr"
                    value={blk.examId || ''}
                    onValueChange={(val) => updateBlockById(blk.id, { examId: val })}
                    placeholder="Exam ID..."
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono"
                  />
                </div>
                <MobileSafeInput
                  type="text"
                  dir="auto"
                  value={blk.text || ''}
                  onValueChange={(val) => updateBlockById(blk.id, { text: val })}
                  placeholder="Description..."
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                />
              </div>
            )}
          </div>
        );
      })}

      {/* Add Content Block Trigger & Bottom Sheet Picker */}
      <div className="pt-1">
        {!showAddBlockPicker ? (
          <button
            type="button"
            onClick={() => setShowAddBlockPicker(true)}
            className="min-h-[38px] px-3.5 py-2 rounded-xl border border-dashed border-emerald-500/50 bg-emerald-500/5 hover:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        ) : (
          <div className="p-3 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                Add
              </span>
              <button
                type="button"
                onClick={() => setShowAddBlockPicker(false)}
                aria-label="Close"
                className="h-7 w-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5">
              {PICKER_CONTENT_BLOCK_TYPES.map((bType) => {
                const meta = CONTENT_BLOCK_TYPE_META[bType];
                const IconComp = meta.icon;
                return (
                  <button
                    key={bType}
                    type="button"
                    onClick={() => addNewContentBlock(bType)}
                    className="min-h-[50px] p-1.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 flex flex-col items-center justify-center gap-1 transition-colors"
                  >
                    <IconComp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="text-[11px] font-bold leading-none truncate max-w-full">
                      {meta.labelEn}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
