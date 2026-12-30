import {
  DictionaryTerm,
  TopicArticle,
  MedicalBlock,
  MedicalSubject,
  UnifiedQuizQuestion,
  LocalMediaRecord,
  AcademicBookResource,
  AcademicExamPackage,
  MediaAssetRecord,
  UserStudyNoteRecord,
  QuizAttemptRecord
} from '../types/lexicon';
import {
  getAllLocalMediaRecordsMap,
  detectExternalMediaKind,
  formatBytesLabel
} from './mediaStorageService';
import {
  stripBinaryMediaFromTopicsForBackup,
  redactBotTokenFromText
} from './telegramBackupService';
import { computeDeterministicFastHashHex } from './cloudLibrarySyncService';
import { resolveTermsForTopics } from './exportDownloadService';
import { base64ToUint8Array } from '../utils/downloadHelper';
import { injectPublicExportNoticeIntoHtml } from './exportNoticeService';
import type { MindMapDocument } from '../types/mindMap';
import { loadMindMaps } from './mindMapStorageService';
import { resolveSlideQuestionMeta } from '../utils/slideOcclusionUtils';

export interface StandaloneExportParams {
  scope:
    | 'single_topic'
    | 'topic'
    | 'complete_block'
    | 'block'
    | 'complete_subject'
    | 'subject';
  titleEn?: string;
  titleAr?: string;
  topic?: TopicArticle;
  block?: MedicalBlock;
  subject?: MedicalSubject;
  allSubjects?: MedicalSubject[];
  subjects?: MedicalSubject[];
  allTopics?: TopicArticle[];
  topics?: TopicArticle[];
  allTerms: DictionaryTerm[];
  allQuestions: UnifiedQuizQuestion[];
  books?: AcademicBookResource[];
  exams?: AcademicExamPackage[];
  mediaAssets?: MediaAssetRecord[];
  userNotes?: UserStudyNoteRecord[];
  includeLocalMedia: boolean;
  /**
   * When true, local media inside HTML will reference relative `media/<filename>` paths
   * for packaging inside a `.zip` archive alongside a `media/` folder.
   */
  useRelativeZipMediaPaths?: boolean;
  preloadedMediaMap?: Map<string, LocalMediaRecord>;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeSvgMarkup(rawSvg: string): string {
  const input = String(rawSvg || '').trim();
  if (!input || !/<svg[\s>]/i.test(input)) return '';
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
}

function buildCompactMindMapSvg(doc: MindMapDocument): string {
  const nodes = Array.isArray(doc?.nodes) ? doc.nodes : [];
  if (nodes.length === 0) return '';

  const roleColors: Record<string, { fill: string; stroke: string; text: string }> = {
    root: { fill: '#059669', stroke: '#047857', text: '#ffffff' },
    concept: { fill: '#2563eb', stroke: '#1d4ed8', text: '#ffffff' },
    mechanism: { fill: '#7c3aed', stroke: '#6d28d9', text: '#ffffff' },
    diagnosis: { fill: '#0891b2', stroke: '#0e7490', text: '#ffffff' },
    treatment: { fill: '#10b981', stroke: '#059669', text: '#ffffff' },
    warning: { fill: '#e11d48', stroke: '#be123c', text: '#ffffff' }
  };

  // Compute positions: use saved positions when available, otherwise clean top-down tree layout
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const childrenMap = new Map<string, string[]>();
  for (const n of nodes) {
    if (n.parentId && byId.has(n.parentId)) {
      const list = childrenMap.get(n.parentId) || [];
      list.push(n.id);
      childrenMap.set(n.parentId, list);
    }
  }

  const posMap = new Map<string, { x: number; y: number }>();
  const hasManualPos = nodes.every((n) => n.position && typeof n.position.x === 'number' && typeof n.position.y === 'number');

  if (hasManualPos) {
    for (const n of nodes) {
      posMap.set(n.id, { x: n.position!.x, y: n.position!.y });
    }
  } else {
    const rootId = (doc.rootNodeId && byId.has(doc.rootNodeId)) ? doc.rootNodeId : nodes[0].id;
    const levels: string[][] = [];
    const visited = new Set<string>();
    const queue: Array<{ id: string; depth: number }> = [{ id: rootId, depth: 0 }];
    visited.add(rootId);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (!levels[cur.depth]) levels[cur.depth] = [];
      levels[cur.depth].push(cur.id);
      for (const cid of childrenMap.get(cur.id) || []) {
        if (!visited.has(cid)) {
          visited.add(cid);
          queue.push({ id: cid, depth: cur.depth + 1 });
        }
      }
    }
    for (const n of nodes) {
      if (!visited.has(n.id)) {
        const d = levels.length;
        if (!levels[d]) levels[d] = [];
        levels[d].push(n.id);
      }
    }
    const gapX = 210;
    const gapY = 115;
    levels.forEach((lvl, depth) => {
      const totalW = (lvl.length - 1) * gapX;
      lvl.forEach((id, idx) => {
        posMap.set(id, { x: idx * gapX - totalW / 2, y: depth * gapY });
      });
    });
  }

  const cardW = 176;
  const cardH = 54;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const pt of posMap.values()) {
    minX = Math.min(minX, pt.x - cardW / 2);
    maxX = Math.max(maxX, pt.x + cardW / 2);
    minY = Math.min(minY, pt.y - cardH / 2);
    maxY = Math.max(maxY, pt.y + cardH / 2);
  }
  const pad = 36;
  const vbX = Math.floor(minX - pad);
  const vbY = Math.floor(minY - pad);
  const vbW = Math.max(320, Math.ceil(maxX - minX + pad * 2));
  const vbH = Math.max(180, Math.ceil(maxY - minY + pad * 2));

  const edgePaths: string[] = [];
  for (const n of nodes) {
    if (n.parentId && posMap.has(n.parentId) && posMap.has(n.id)) {
      const p1 = posMap.get(n.parentId)!;
      const p2 = posMap.get(n.id)!;
      const midY = (p1.y + p2.y) / 2;
      edgePaths.push(
        `<path d="M ${p1.x} ${p1.y} C ${p1.x} ${midY}, ${p2.x} ${midY}, ${p2.x} ${p2.y}" fill="none" stroke="#94a3b8" stroke-width="2" stroke-opacity="0.7" />`
      );
    }
  }
  for (const e of doc.edges || []) {
    if (posMap.has(e.sourceId) && posMap.has(e.targetId)) {
      const p1 = posMap.get(e.sourceId)!;
      const p2 = posMap.get(e.targetId)!;
      const midY = (p1.y + p2.y) / 2;
      const dash = e.lineStyle === 'dashed' ? ' stroke-dasharray="6,4"' : '';
      edgePaths.push(
        `<path d="M ${p1.x} ${p1.y} C ${p1.x} ${midY}, ${p2.x} ${midY}, ${p2.x} ${p2.y}" fill="none" stroke="#10b981" stroke-width="2"${dash} />`
      );
    }
  }

  const nodeEls: string[] = [];
  for (const n of nodes) {
    const pt = posMap.get(n.id);
    if (!pt) continue;
    const palette = roleColors[n.role] || roleColors.concept;
    const fill = n.color || palette.fill;
    const stroke = n.borderColor || palette.stroke;
    const x = pt.x - cardW / 2;
    const y = pt.y - cardH / 2;
    const label = escapeHtml((n.label || '').slice(0, 32));
    const sub = n.sublabel ? escapeHtml(n.sublabel.slice(0, 34)) : '';
    nodeEls.push(
      `<g><rect x="${x}" y="${y}" width="${cardW}" height="${cardH}" rx="12" fill="${escapeHtml(fill)}" stroke="${escapeHtml(stroke)}" stroke-width="1.5" />` +
      `<text x="${pt.x}" y="${sub ? pt.y - 4 : pt.y + 4}" text-anchor="middle" fill="${palette.text}" font-family="system-ui,sans-serif" font-size="12" font-weight="700">${label}</text>` +
      (sub ? `<text x="${pt.x}" y="${pt.y + 14}" text-anchor="middle" fill="${palette.text}" fill-opacity="0.88" font-family="system-ui,sans-serif" font-size="10">${sub}</text>` : '') +
      `</g>`
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" width="100%" style="max-height:360px;display:block;margin:0 auto;">${edgePaths.join('')}${nodeEls.join('')}</svg>`;
}

function sanitizeZipEntryName(rawName: string, fallback: string): string {
  const cleaned = String(rawName || '')
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

function extractDataUrlBytes(dataUrl: string): Uint8Array | null {
  if (!dataUrl || !dataUrl.startsWith('data:')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  try {
    if (header.includes(';base64')) {
      return base64ToUint8Array(body);
    }
    return new TextEncoder().encode(decodeURIComponent(body));
  } catch {
    return null;
  }
}

function buildZipBytesFromEntries(
  entries: Array<{ name: string; data: Uint8Array }>
): Uint8Array {
  const encoder = new TextEncoder();
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c;
  }

  const computeCrc32 = (bytes: Uint8Array): number => {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of entries) {
    const nameBytes = encoder.encode(file.name);
    const crc = computeCrc32(file.data);
    const size = file.data.byteLength;

    const localHeader = new Uint8Array(30 + nameBytes.byteLength);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // Store (0)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.byteLength, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, file.data);

    const centralHeader = new Uint8Array(46 + nameBytes.byteLength);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.byteLength, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.byteLength + size;
  }

  const centralDirSize = centralParts.reduce((s, p) => s + p.byteLength, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralDirSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralDirSize + eocd.byteLength;
  const output = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of localParts) {
    output.set(part, pos);
    pos += part.byteLength;
  }
  for (const part of centralParts) {
    output.set(part, pos);
    pos += part.byteLength;
  }
  output.set(eocd, pos);
  return output;
}

/**
 * Inspects a ZIP byte array and returns the list of entry file names inside it.
 */
export function inspectZipEntriesList(zipBytes: Uint8Array): string[] {
  const names: string[] = [];
  const decoder = new TextDecoder('utf-8');
  const view = new DataView(
    zipBytes.buffer,
    zipBytes.byteOffset,
    zipBytes.byteLength
  );
  let pos = 0;
  while (pos + 30 <= zipBytes.byteLength) {
    const sig = view.getUint32(pos, true);
    if (sig !== 0x04034b50) break;
    const compressedSize = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const nameStart = pos + 30;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > zipBytes.byteLength) break;
    names.push(decoder.decode(zipBytes.subarray(nameStart, nameEnd)));
    pos = nameEnd + extraLen + compressedSize;
  }
  return names;
}

/**
 * Generates a 100% standalone, interactive HTML document for a Topic, Subject, or Block
 * that works outside UMEDT in any desktop or mobile browser.
 */
export async function generateStandaloneHtmlDocument(
  params: StandaloneExportParams
): Promise<{
  htmlString: string;
  htmlText: string;
  recordsCount: number;
  includedLocalMediaCount: number;
  collectedZipMediaEntries: Array<{ name: string; data: Uint8Array }>;
}> {
  const mediaMap = params.preloadedMediaMap || (await getAllLocalMediaRecordsMap());
  const collectedZipMediaEntries: Array<{ name: string; data: Uint8Array }> = [];
  const addedZipPaths = new Set<string>();
  let includedLocalMediaCount = 0;

  const normalizedScope =
    params.scope === 'topic'
      ? 'single_topic'
      : params.scope === 'block'
        ? 'complete_block'
        : params.scope === 'subject'
          ? 'complete_subject'
          : params.scope;

  const allSubjects = params.allSubjects || params.subjects || [];
  const allTopics = params.allTopics || params.topics || [];

  const targetTopics: TopicArticle[] =
    normalizedScope === 'single_topic'
      ? params.topic
        ? [params.topic]
        : allTopics
      : normalizedScope === 'complete_subject' && params.subject
        ? allTopics.filter((t) => t.subjectId === params.subject!.id)
        : normalizedScope === 'complete_block' && params.block
          ? (() => {
              const blockSubjIds = new Set(
                allSubjects
                  .filter((s) => s.blockId === params.block!.id)
                  .map((s) => s.id)
              );
              const filtered = allTopics.filter(
                (t) =>
                  t.blockId === params.block!.id ||
                  (t.subjectId && blockSubjIds.has(t.subjectId))
              );
              return filtered.length > 0 ? filtered : allTopics;
            })()
          : allTopics;

  const linkedTerms = resolveTermsForTopics(targetTopics, params.allTerms);
  const topicIdSet = new Set(targetTopics.map((t) => t.id));
  const referencedBookIds = new Set<string>();
  const referencedExamIds = new Set<string>();
  for (const tp of targetTopics) {
    for (const sec of tp.sections || []) {
      for (const cb of sec.contentBlocks || []) {
        if (cb.bookId) referencedBookIds.add(cb.bookId);
        if (cb.examId) referencedExamIds.add(cb.examId);
      }
    }
  }
  const linkedBooks = (params.books || []).filter(
    (bk) =>
      referencedBookIds.has(bk.id) ||
      (bk.topicIds || []).some((tid) => topicIdSet.has(tid)) ||
      (normalizedScope === 'complete_block' && params.block && bk.blockId === params.block.id) ||
      (normalizedScope === 'complete_subject' && params.subject && bk.subjectId === params.subject.id)
  );
  const linkedExams = (params.exams || []).filter(
    (ex) =>
      referencedExamIds.has(ex.id) ||
      (ex.topicIds || []).some((tid) => topicIdSet.has(tid)) ||
      (normalizedScope === 'complete_block' && params.block && ex.blockId === params.block.id) ||
      (normalizedScope === 'complete_subject' && params.subject && ex.subjectId === params.subject.id)
  );
  const linkedQuestions = params.allQuestions.filter(
    (q) =>
      (q.topicId && topicIdSet.has(q.topicId)) ||
      (normalizedScope === 'complete_block' &&
        params.block &&
        q.blockId === params.block.id) ||
      (normalizedScope === 'complete_subject' &&
        params.subject &&
        q.subjectId === params.subject.id)
  );

  const resolveMediaUrlForStandalone = (opts: {
    rawUrl?: string;
    externalUrl?: string;
    mediaIdbKey?: string;
    fileName?: string;
    fallbackExt: string;
  }): { resolvedSrc: string; externalHref: string; isOmittedLocal: boolean } => {
    const extUrl = (opts.externalUrl || '').trim();
    const raw = (opts.rawUrl || '').trim();
    const externalHref =
      extUrl.startsWith('http://') || extUrl.startsWith('https://')
        ? extUrl
        : raw.startsWith('http://') || raw.startsWith('https://')
          ? raw
          : '';

    const idbKey = raw.startsWith('idb://')
      ? raw.slice(6)
      : opts.mediaIdbKey || '';
    const hashedExternalKey = externalHref
      ? `idb-${computeDeterministicFastHashHex(externalHref).slice(0, 16)}`
      : '';
    const record =
      (idbKey ? mediaMap.get(idbKey) : undefined) ||
      (hashedExternalKey ? mediaMap.get(hashedExternalKey) : undefined);
    const resolvedKey = record?.id || idbKey || hashedExternalKey;
    const localDataUrl =
      record?.dataUrl || (raw.startsWith('data:') ? raw : '');

    if (localDataUrl) {
      if (!params.includeLocalMedia) {
        return {
          resolvedSrc: externalHref,
          externalHref,
          isOmittedLocal: !externalHref
        };
      }
      includedLocalMediaCount += 1;
      if (params.useRelativeZipMediaPaths) {
        const baseName = sanitizeZipEntryName(
          opts.fileName || record?.fileName || `${resolvedKey || 'media'}.${opts.fallbackExt}`,
          `media_${Date.now()}.${opts.fallbackExt}`
        );
        const zipEntryPath = `media/${baseName}`;
        if (!addedZipPaths.has(zipEntryPath)) {
          const bytes = extractDataUrlBytes(localDataUrl);
          if (bytes && bytes.byteLength > 0) {
            collectedZipMediaEntries.push({ name: zipEntryPath, data: bytes });
            addedZipPaths.add(zipEntryPath);
          }
        }
        return {
          resolvedSrc: zipEntryPath,
          externalHref,
          isOmittedLocal: false
        };
      }
      return {
        resolvedSrc: localDataUrl,
        externalHref,
        isOmittedLocal: false
      };
    }

    return {
      resolvedSrc: externalHref,
      externalHref,
      isOmittedLocal: false
    };
  };

  const primaryTopic = params.topic || targetTopics[0];

  const mainTitleAr =
    params.titleAr ||
    (normalizedScope === 'single_topic' && primaryTopic
      ? primaryTopic.titleAr || primaryTopic.title
      : normalizedScope === 'complete_block' && params.block
        ? params.block.titleAr || params.block.titleEn
        : params.subject
          ? params.subject.titleAr || params.subject.titleEn
          : 'UMEDT Standalone Content');

  const mainTitleEn =
    params.titleEn ||
    (normalizedScope === 'single_topic' && primaryTopic
      ? primaryTopic.titleEn || primaryTopic.title
      : normalizedScope === 'complete_block' && params.block
        ? params.block.titleEn
        : params.subject
          ? params.subject.titleEn
          : 'UMEDT Standalone Medical Package');

  const renderSingleTopicHtml = (topic: TopicArticle, idx: number): string => {
    const subj = allSubjects.find((s) => s.id === topic.subjectId);
    const blk = params.block || undefined;

    const sectionsHtml = (topic.sections || [])
      .map((sec, sIdx) => {
        const paragraphsHtml = (sec.paragraphs || [])
          .filter(Boolean)
          .map((p) => `<p class="para" dir="auto">${escapeHtml(p)}</p>`)
          .join('\n');

        const blocksHtml = [...(sec.contentBlocks || [])]
          .sort((a, b) => a.order - b.order)
          .map((cb) => {
            if (cb.type === 'heading') {
              return `<div class="subhead"><h4 dir="ltr">${escapeHtml(cb.titleEn || cb.text || '')}</h4>${
                cb.titleAr ? `<p class="subhead-ar">${escapeHtml(cb.titleAr)}</p>` : ''
              }</div>`;
            }
            if (cb.type === 'paragraph') {
              return `<div class="para-wrap">${
                cb.text ? `<p class="para" dir="auto">${escapeHtml(cb.text)}</p>` : ''
              }${
                cb.textAr && cb.textAr !== cb.text
                  ? `<p class="para-ar">${escapeHtml(cb.textAr)}</p>`
                  : ''
              }</div>`;
            }
            if (cb.type === 'clinical_note') {
              return `<div class="clinical-note"><div class="note-head"><span dir="ltr">${escapeHtml(
                cb.titleEn || 'Clinical Note'
              )}</span><span dir="auto">${escapeHtml(cb.titleAr || '')}</span></div><p dir="auto">${escapeHtml(
                cb.text || ''
              )}</p></div>`;
            }
            if (cb.type === 'table') {
              const ths = (cb.tableHeaders || [])
                .map((h) => `<th dir="auto">${escapeHtml(h)}</th>`)
                .join('');
              const nonEmptyRows = (cb.tableRows || []).filter((row) =>
                Array.isArray(row) && row.some((c) => String(c ?? '').trim().length > 0)
              );
              const trs = nonEmptyRows
                .map(
                  (row) =>
                    `<tr>${row.map((c) => `<td dir="auto">${escapeHtml(c)}</td>`).join('')}</tr>`
                )
                .join('');
              const titleHtml = (cb.titleEn || cb.titleAr)
                ? `<div class="table-title"><strong dir="auto">${escapeHtml(cb.titleEn || cb.titleAr || '')}</strong>${cb.titleEn && cb.titleAr && cb.titleAr !== cb.titleEn ? `<span dir="auto">${escapeHtml(cb.titleAr)}</span>` : ''}</div>`
                : '';
              return `<div class="table-card">${titleHtml}<div class="table-scroll"><table dir="ltr"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div></div>`;
            }
            if (cb.type === 'image') {
              const resolved = resolveMediaUrlForStandalone({
                rawUrl: cb.mediaUrl,
                externalUrl: cb.externalUrl,
                mediaIdbKey: cb.mediaIdbKey,
                fileName: cb.mediaFileName,
                fallbackExt: 'png'
              });
              const captionText = cb.captionEn || cb.captionAr || cb.titleEn || '';
              return `<figure class="media-card media-clickable">${
                resolved.resolvedSrc
                  ? `<img src="${escapeHtml(resolved.resolvedSrc)}" alt="${escapeHtml(
                      captionText || 'Medical Figure'
                    )}" loading="lazy" onclick="openMediaLightbox(this)" />`
                  : `<div class="omitted-media">Local image not embedded (${escapeHtml(
                      cb.mediaFileName || 'Image'
                    )})</div>`
              }${
                captionText || resolved.externalHref
                  ? `<figcaption dir="auto">${escapeHtml(captionText)}${
                      resolved.externalHref
                        ? ` · <a href="${escapeHtml(
                            resolved.externalHref
                          )}" target="_blank" rel="noopener noreferrer">↗</a>`
                        : ''
                    }</figcaption>`
                  : ''
              }</figure>`;
            }
            if (cb.type === 'video' || cb.type === 'video_link') {
              const resolved = resolveMediaUrlForStandalone({
                rawUrl: cb.mediaUrl,
                externalUrl: cb.externalUrl,
                mediaIdbKey: cb.mediaIdbKey,
                fileName: cb.mediaFileName,
                fallbackExt: 'mp4'
              });
              const targetUrl = resolved.resolvedSrc || resolved.externalHref;
              const meta = detectExternalMediaKind(
                targetUrl,
                cb.mediaMimeType,
                cb.mediaFileName
              );
              return `<div class="media-card"><div class="media-header"><strong dir="ltr">${escapeHtml(
                cb.titleEn || cb.mediaFileName || 'Medical Video'
              )}</strong><span>${escapeHtml(cb.titleAr || cb.text || '')}</span></div>${
                meta.kind === 'video_embed' && meta.embedUrl
                  ? `<iframe src="${escapeHtml(
                      meta.embedUrl
                    )}" class="video-frame" allowfullscreen loading="lazy"></iframe>`
                  : targetUrl && (meta.kind === 'video_direct' || cb.type === 'video' || targetUrl.startsWith('data:video/') || targetUrl.startsWith('media/'))
                    ? `<video controls preload="metadata" src="${escapeHtml(targetUrl)}" class="video-player"></video>`
                    : ''
              }${
                resolved.externalHref
                  ? `<div class="media-actions"><a href="${escapeHtml(
                      resolved.externalHref
                    )}" target="_blank" rel="noopener noreferrer" class="ext-btn">Open External Link ↗</a></div>`
                  : resolved.isOmittedLocal
                    ? `<div class="omitted-media">Local video (${escapeHtml(
                        cb.mediaFileName || 'Video'
                      )}) — local media not embedded</div>`
                    : ''
              }</div>`;
            }
            if (cb.type === 'audio') {
              const resolved = resolveMediaUrlForStandalone({
                rawUrl: cb.mediaUrl,
                externalUrl: cb.externalUrl,
                mediaIdbKey: cb.mediaIdbKey,
                fileName: cb.mediaFileName,
                fallbackExt: 'webm'
              });
              const audioSrc = resolved.resolvedSrc || resolved.externalHref;
              return `<div class="media-card"><div class="media-header"><strong dir="ltr">${escapeHtml(
                cb.titleEn || cb.mediaFileName || 'Audio Recording'
              )}</strong><span dir="auto">${escapeHtml(cb.titleAr || 'Audio File')}</span></div>${
                audioSrc
                  ? `<audio controls preload="metadata" src="${escapeHtml(audioSrc)}" class="audio-player"></audio>`
                  : `<div class="omitted-media">Local audio file not embedded</div>`
              }${
                resolved.externalHref
                  ? `<div class="media-actions"><a href="${escapeHtml(
                      resolved.externalHref
                    )}" target="_blank" rel="noopener noreferrer" class="ext-btn">Open External Audio Link ↗</a></div>`
                  : ''
              }</div>`;
            }
            if (cb.type === 'attachment') {
              const rawMediaText = cb.mediaUrl || '';
              const isRawPlainText =
                Boolean(rawMediaText.trim()) &&
                !rawMediaText.startsWith('data:') &&
                !rawMediaText.startsWith('idb://') &&
                !rawMediaText.startsWith('media/') &&
                !/^https?:\/\//i.test(rawMediaText);

              if (isRawPlainText) {
                const txtHref = `data:text/plain;charset=utf-8,${encodeURIComponent(rawMediaText)}`;
                return `<div class="media-card"><div class="media-header"><strong dir="ltr">${escapeHtml(
                  cb.mediaFileName || cb.titleEn || 'Study Sheet'
                )}</strong><span dir="auto">${escapeHtml(
                  cb.titleAr || cb.text || 'Text Attachment'
                )}</span></div><pre dir="auto" style="white-space:pre-wrap;font-size:13px;line-height:1.7;padding:12px;border-radius:10px;background:rgba(15,23,42,0.04);max-height:300px;overflow:auto;">${escapeHtml(
                  rawMediaText
                )}</pre><div class="media-actions"><a href="${escapeHtml(
                  txtHref
                )}" download="${escapeHtml(
                  cb.mediaFileName || 'study-sheet.txt'
                )}" class="ext-btn">Download Text File ↓</a></div></div>`;
              }

              const resolved = resolveMediaUrlForStandalone({
                rawUrl: cb.mediaUrl,
                externalUrl: cb.externalUrl,
                mediaIdbKey: cb.mediaIdbKey,
                fileName: cb.mediaFileName,
                fallbackExt: 'pdf'
              });
              const fileHref = resolved.resolvedSrc || resolved.externalHref;
              return `<div class="media-card"><div class="media-header"><strong dir="ltr">${escapeHtml(
                cb.mediaFileName || cb.titleEn || 'PDF / Document'
              )}</strong><span>${escapeHtml(
                cb.mediaSizeBytes ? formatBytesLabel(cb.mediaSizeBytes) : cb.text || 'Attachment'
              )}</span></div>${
                fileHref
                  ? `<div class="media-actions"><a href="${escapeHtml(
                      fileHref
                    )}" download="${escapeHtml(
                      cb.mediaFileName || 'document.pdf'
                    )}" target="_blank" rel="noopener noreferrer" class="ext-btn">Open / Download Document ↗</a></div>`
                  : `<div class="omitted-media">Local attachment (${escapeHtml(
                      cb.mediaFileName || 'Document'
                    )})</div>`
              }</div>`;
            }
            if (cb.type === 'diagram') {
              const safeSvg = cb.diagramSvg ? sanitizeSvgMarkup(cb.diagramSvg) : '';
              const diagTitle = cb.titleEn || cb.titleAr || cb.captionEn || '';
              if (safeSvg) {
                return `<figure class="media-card media-clickable">${
                  diagTitle ? `<div class="media-top-title" dir="auto">${escapeHtml(diagTitle)}</div>` : ''
                }<div class="diagram-wrap" onclick="openMediaLightbox(this)">${safeSvg}</div></figure>`;
              }
              const resolved = resolveMediaUrlForStandalone({
                rawUrl: cb.mediaUrl,
                externalUrl: cb.externalUrl,
                mediaIdbKey: cb.mediaIdbKey,
                fileName: cb.mediaFileName,
                fallbackExt: 'svg'
              });
              return `<figure class="media-card media-clickable">${
                diagTitle ? `<div class="media-top-title" dir="auto">${escapeHtml(diagTitle)}</div>` : ''
              }${
                resolved.resolvedSrc
                  ? `<img src="${escapeHtml(resolved.resolvedSrc)}" alt="${escapeHtml(
                      diagTitle || 'Medical Diagram'
                    )}" loading="lazy" onclick="openMediaLightbox(this)" />`
                  : `<div class="omitted-media">Medical Diagram (${escapeHtml(
                      diagTitle || 'Diagram'
                    )})</div>`
              }</figure>`;
            }
            if (cb.type === 'mind_map') {
              const savedMaps = typeof window !== 'undefined' ? loadMindMaps() : [];
              const mapDoc: MindMapDocument | undefined =
                cb.mindMapData ||
                (cb.mindMapId ? savedMaps.find((m) => m.id === cb.mindMapId) : undefined);
              if (mapDoc && Array.isArray(mapDoc.nodes) && mapDoc.nodes.length > 0) {
                const mapSvg = buildCompactMindMapSvg(mapDoc);
                return `<figure class="media-card media-clickable mindmap-card"><div class="mindmap-head"><strong dir="auto">${escapeHtml(
                  mapDoc.title || cb.titleEn || 'Mind Map'
                )}</strong><span class="badge">${mapDoc.nodes.length} nodes</span></div><div class="diagram-wrap" onclick="openMediaLightbox(this)">${mapSvg}</div></figure>`;
              }
              return '';
            }
            if (cb.type === 'pdf_viewer') {
              const resolved = resolveMediaUrlForStandalone({
                rawUrl: cb.mediaUrl,
                externalUrl: cb.externalUrl,
                mediaIdbKey: cb.mediaIdbKey,
                fileName: cb.mediaFileName,
                fallbackExt: 'pdf'
              });
              const pdfHref = resolved.resolvedSrc || resolved.externalHref;
              return `<div class="media-card"><div class="media-header"><strong dir="ltr">${escapeHtml(
                cb.titleEn || cb.mediaFileName || 'PDF Document'
              )}</strong><span dir="auto">${escapeHtml(cb.titleAr || 'PDF Viewer')}</span></div>${
                pdfHref
                  ? `<iframe src="${escapeHtml(pdfHref)}" class="video-frame" title="${escapeHtml(
                      cb.titleEn || cb.mediaFileName || 'PDF Viewer'
                    )}"></iframe><div class="media-actions"><a href="${escapeHtml(
                      pdfHref
                    )}" download="${escapeHtml(
                      cb.mediaFileName || 'document.pdf'
                    )}" target="_blank" rel="noopener noreferrer" class="ext-btn">Open / Download PDF ↗</a></div>`
                  : `<div class="omitted-media">Local PDF document not embedded (${escapeHtml(
                      cb.mediaFileName || 'Document'
                    )})</div>`
              }</div>`;
            }
            if (cb.type === 'book_reference') {
              const refBook = (params.books || []).find((bk) => bk.id === cb.bookId);
              const bookPrimaryUrl = refBook?.downloadUrl || refBook?.pdfUrl || '';
              const resolvedBookPdf = bookPrimaryUrl || refBook?.mediaIdbKey
                ? resolveMediaUrlForStandalone({
                    rawUrl: bookPrimaryUrl,
                    externalUrl: bookPrimaryUrl,
                    mediaIdbKey: refBook?.mediaIdbKey,
                    fileName: `${refBook?.id || 'book'}.pdf`,
                    fallbackExt: 'pdf'
                  })
                : { resolvedSrc: cb.externalUrl || '', externalHref: cb.externalUrl || '', isOmittedLocal: false };
              const bookHref = resolvedBookPdf.resolvedSrc || resolvedBookPdf.externalHref;
              return `<div class="clinical-note"><div class="note-head"><span dir="ltr">${escapeHtml(
                refBook?.titleEn || cb.titleEn || 'Book Reference'
              )}</span><span dir="auto">${escapeHtml(
                refBook?.titleAr || cb.titleAr || ''
              )}</span></div>${
                cb.text ? `<p dir="auto">${escapeHtml(cb.text)}</p>` : ''
              }${
                bookHref
                  ? `<div class="media-actions"><a href="${escapeHtml(
                      bookHref
                    )}" target="_blank" rel="noopener noreferrer" class="ext-btn">Open Book / Reference ↗</a></div>`
                  : ''
              }</div>`;
            }
            if (cb.type === 'exam_link') {
              const refExam = (params.exams || []).find((ex) => ex.id === cb.examId);
              return `<div class="quiz-card"><div class="quiz-badge" dir="auto">${escapeHtml(
                refExam?.titleEn || cb.titleEn || 'Linked Exam'
              )}</div><p class="quiz-stem" dir="auto">${escapeHtml(
                refExam?.titleAr || cb.titleAr || ''
              )}</p>${
                cb.text ? `<p class="para" dir="auto">${escapeHtml(cb.text)}</p>` : ''
              }<a href="#standalone-quizzes" class="ext-btn">Go to Interactive Quiz ↓</a></div>`;
            }
            if (cb.type === 'question' && cb.inlineQuestion) {
              const iq = cb.inlineQuestion;
              const rightKey = (iq.correctOptionKeys || ['A'])[0];
              const optsHtml = (iq.options || [])
                .map(
                  (o) =>
                    `<button type="button" class="quiz-opt" onclick="checkQuizAnswer(this, '${escapeHtml(
                      o.key
                    )}', '${escapeHtml(rightKey)}')">${escapeHtml(o.key)}) ${escapeHtml(
                      o.textEn
                    )}</button>`
                )
                .join('');
              return `<div class="quiz-card"><div class="quiz-badge">Inline Interactive Question · Self-Check</div><p class="quiz-stem" dir="ltr">${escapeHtml(
                iq.questionEn
              )}</p><div class="quiz-opts">${optsHtml}</div><div class="quiz-exp" hidden dir="ltr">${escapeHtml(
                iq.explanationEn
              )}</div></div>`;
            }
            return '';
          })
          .join('\n');

        return `<section class="topic-section" id="sec-${escapeHtml(topic.id)}-${sIdx}">
          <div class="section-header">
            <h3 dir="ltr">${escapeHtml(sec.headingEn || sec.heading || `Section ${sIdx + 1}`)}</h3>
            ${sec.headingAr ? `<span class="section-ar">${escapeHtml(sec.headingAr)}</span>` : ''}
          </div>
          ${paragraphsHtml}
          ${blocksHtml}
        </section>`;
      })
      .join('\n');

    // Topic-level external links
    const linksHtml =
      (topic.links || []).length > 0
        ? `<div class="links-box"><h4>External Links &amp; References (${topic.links.length})</h4><ul>${topic.links
            .map(
              (lnk) =>
                `<li><a href="${escapeHtml(lnk.url)}" target="_blank" rel="noopener noreferrer" dir="auto">${escapeHtml(
                  lnk.title || lnk.url
                )} ↗</a>${lnk.description ? ` — <span dir="auto">${escapeHtml(lnk.description)}</span>` : ''}</li>`
            )
            .join('')}</ul></div>`
        : '';

    // Linked media-index assets not already rendered inside contentBlocks
    const renderedMediaKeys = new Set<string>();
    const renderedMediaUrls = new Set<string>();
    for (const sec of topic.sections || []) {
      for (const cb of sec.contentBlocks || []) {
        if (cb.mediaIdbKey) renderedMediaKeys.add(cb.mediaIdbKey);
        if (cb.mediaUrl) renderedMediaUrls.add(cb.mediaUrl.trim());
        if (cb.externalUrl) renderedMediaUrls.add(cb.externalUrl.trim());
      }
    }
    const extraTopicMedia = (params.mediaAssets || []).filter((ma) => {
      const linkedToThisTopic =
        ma.topicId === topic.id ||
        (ma.linkedEntityType === 'topic' && ma.linkedEntityId === topic.id);
      if (!linkedToThisTopic) return false;
      const maUrl = (ma.rawUrl || ma.url || '').trim();
      if (ma.mediaIdbKey && renderedMediaKeys.has(ma.mediaIdbKey)) return false;
      if (maUrl && renderedMediaUrls.has(maUrl)) return false;
      return true;
    });
    const extraMediaHtml =
      extraTopicMedia.length > 0
        ? `<section class="topic-section">
            <div class="section-header">
              <h3 dir="ltr">Linked Visual &amp; Reference Media</h3>
              <span class="section-ar">(${extraTopicMedia.length} assets)</span>
            </div>
            ${extraTopicMedia
              .map((ma) => {
                const maUrl = ma.rawUrl || ma.url || '';
                const fallbackExt =
                  ma.kind === 'svg' || ma.format === 'svg'
                    ? 'svg'
                    : ma.kind === 'audio'
                      ? 'webm'
                      : ma.kind === 'video'
                        ? 'mp4'
                        : ma.kind === 'pdf' || ma.kind === 'attachment'
                          ? 'pdf'
                          : 'png';
                const resolved = resolveMediaUrlForStandalone({
                  rawUrl: maUrl,
                  externalUrl: maUrl,
                  mediaIdbKey: ma.mediaIdbKey,
                  fileName: ma.fileName || `${ma.id}.${fallbackExt}`,
                  fallbackExt
                });
                const mediaSrc = resolved.resolvedSrc || resolved.externalHref;
                const title = ma.titleEn || ma.titleAr || ma.captionEn || ma.captionAr || ma.fileName || 'Media Asset';
                const subtitle = ma.captionEn || ma.captionAr || ma.titleAr || '';
                if (ma.kind === 'audio') {
                  return `<div class="media-card"><div class="media-header"><strong dir="ltr">${escapeHtml(
                    title
                  )}</strong><span dir="auto">${escapeHtml(subtitle || 'Audio File')}</span></div>${
                    mediaSrc
                      ? `<audio controls preload="metadata" src="${escapeHtml(mediaSrc)}" class="audio-player"></audio>`
                      : `<div class="omitted-media">Local audio file not embedded</div>`
                  }</div>`;
                }
                if (ma.kind === 'video') {
                  return `<div class="media-card"><div class="media-header"><strong dir="ltr">${escapeHtml(
                    title
                  )}</strong><span dir="auto">${escapeHtml(subtitle || 'Medical Video')}</span></div>${
                    mediaSrc
                      ? `<video controls preload="metadata" src="${escapeHtml(mediaSrc)}" class="video-player"></video>`
                      : `<div class="omitted-media">Local video not embedded</div>`
                  }</div>`;
                }
                if (ma.kind === 'pdf' || ma.kind === 'attachment' || fallbackExt === 'pdf') {
                  return `<div class="media-card"><div class="media-header"><strong dir="ltr">${escapeHtml(
                    title
                  )}</strong><span dir="auto">${escapeHtml(subtitle || 'PDF Attachment')}</span></div>${
                    mediaSrc
                      ? `<div class="media-actions"><a href="${escapeHtml(
                          mediaSrc
                        )}" download="${escapeHtml(
                          ma.fileName || `${ma.id}.pdf`
                        )}" target="_blank" rel="noopener noreferrer" class="ext-btn">Open / Download Attachment ↗</a></div>`
                      : `<div class="omitted-media">Local attachment not embedded</div>`
                  }</div>`;
                }
                return `<figure class="media-card">${
                  mediaSrc
                    ? `<img src="${escapeHtml(mediaSrc)}" alt="${escapeHtml(title)}" loading="lazy" />`
                    : `<div class="omitted-media">Local media not embedded (${escapeHtml(title)})</div>`
                }<figcaption dir="auto">${escapeHtml(subtitle ? `${title} · ${subtitle}` : title)}${
                  resolved.externalHref
                    ? ` · <a href="${escapeHtml(
                        resolved.externalHref
                      )}" target="_blank" rel="noopener noreferrer">Source ↗</a>`
                    : ''
                }</figcaption></figure>`;
              })
              .join('\n')}
          </section>`
        : '';

    const topicNotes = (params.userNotes || []).filter(
      (n) => n.entityType === 'topic' && n.entityId === topic.id && n.content?.trim()
    );
    const topicNotesHtml =
      topicNotes.length > 0
        ? `<section class="topic-section">
            <div class="section-header">
              <h3 dir="ltr">Personal Study Notes (${topicNotes.length})</h3>
            </div>
            ${topicNotes
              .map(
                (n) => `<div class="clinical-note"><div class="note-head"><span>Study Note</span><span>${escapeHtml(
                  new Date(n.updatedAt).toLocaleDateString('en-US')
                )}</span></div><p dir="auto">${escapeHtml(n.content)}</p></div>`
              )
              .join('\n')}
          </section>`
        : '';

    return `<article class="topic-article" id="topic-${escapeHtml(topic.id)}" data-search="${escapeHtml(
      `${topic.titleEn || ''} ${topic.titleAr || ''} ${topic.title || ''} ${topic.subtitle || ''}`.toLowerCase()
    )}">
      <header class="topic-header">
        <div class="topic-badges">
          <span class="badge">#${idx + 1}</span>
          ${blk ? `<span class="badge">${escapeHtml(blk.code)} · ${escapeHtml(blk.titleEn || blk.titleAr)}</span>` : ''}
          ${subj ? `<span class="badge">${escapeHtml(subj.code)} · ${escapeHtml(subj.titleEn || subj.titleAr)}</span>` : ''}
          <span class="badge">${topic.readingTimeMinutes || 5} min read</span>
        </div>
        <h2 dir="ltr" class="topic-title-en">${escapeHtml(topic.titleEn || topic.title)}</h2>
        <p class="topic-title-ar" dir="auto">${escapeHtml(topic.titleAr || topic.subtitle)}</p>
      </header>
      ${sectionsHtml}
      ${extraMediaHtml}
      ${topicNotesHtml}
      ${linksHtml}
    </article>`;
  };

  const topicsBodyHtml = targetTopics
    .map((tp, idx) => renderSingleTopicHtml(tp, idx))
    .join('\n');

  const termsGlossaryHtml = linkedTerms
    .map(
      (t) => `<div class="term-card" data-search="${escapeHtml(
        `${t.term} ${t.translation} ${t.definitionAr} ${t.definitionEn}`.toLowerCase()
      )}">
        <div class="term-top">
          <strong dir="ltr" class="term-en">${escapeHtml(t.term)}</strong>
          <span class="term-ar" dir="auto">${escapeHtml(t.translation)}</span>
        </div>
        <p class="term-def" dir="auto">${escapeHtml(t.definitionAr)}</p>
        ${
          t.definitionEn
            ? `<p class="term-def-en" dir="ltr">${escapeHtml(t.definitionEn)}</p>`
            : ''
        }
      </div>`
    )
    .join('\n');

  const questionsBankHtml = linkedQuestions
    .map((q, qIdx) => {
      const rightKey = (q.correctOptionKeys || ['A'])[0];
      const opts = (q.options || [])
        .map(
          (o) =>
            `<button type="button" class="quiz-opt" onclick="checkQuizAnswer(this, '${escapeHtml(
              o.key
            )}', '${escapeHtml(rightKey)}')">${escapeHtml(o.key)}) ${escapeHtml(o.textEn)}</button>`
        )
        .join('');
      return `<div class="quiz-card">
        <div class="quiz-badge">Question #${qIdx + 1}</div>
        <p class="quiz-stem" dir="ltr">${escapeHtml(q.questionEn)}</p>
        <div class="quiz-opts">${opts}</div>
        <div class="quiz-exp" hidden dir="ltr">${escapeHtml(q.explanationEn)}</div>
      </div>`;
    })
    .join('\n');

  const embeddedGlossaryJson = JSON.stringify(
    linkedTerms.map((t) => ({
      term: t.term || '',
      translation: t.translation || '',
      definitionEn: t.definitionEn || '',
      definitionAr: t.definitionAr || '',
      phonetic: t.phonetic || ''
    }))
  ).replace(/</g, '\\u003c');

  const rawHtml = `<!DOCTYPE html>
<html lang="en" dir="ltr" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(mainTitleAr)} — ${escapeHtml(mainTitleEn)} | UMEDT Standalone</title>
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --surface-2: #f1f5f9;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #475569;
      --accent: #059669;
      --accent-soft: rgba(5, 150, 105, 0.11);
      --zebra: #f8fafc;
    }
    html[data-theme="dark"] {
      --bg: #020617;
      --surface: #0f172a;
      --surface-2: #1e293b;
      --border: #334155;
      --text: #f8fafc;
      --muted: #94a3b8;
      --accent: #10b981;
      --accent-soft: rgba(16, 185, 129, 0.14);
      --zebra: rgba(30, 41, 59, 0.55);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: 'Cairo', 'Tajawal', system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.72;
      padding-bottom: 3.5rem;
    }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 20;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      padding: 0.45rem 0.6rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.45rem;
    }
    .brand {
      font-weight: 800;
      font-size: 0.88rem;
      color: var(--accent);
      white-space: nowrap;
    }
    .controls {
      display: flex;
      align-items: center;
      gap: 0.35rem;
      min-width: 0;
    }
    .search-input {
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--text);
      padding: 0.35rem 0.65rem;
      border-radius: 0.55rem;
      font-size: 0.8rem;
      width: 145px;
      max-width: 42vw;
    }
    .btn {
      background: var(--surface-2);
      color: var(--text);
      border: 1px solid var(--border);
      height: 32px;
      padding: 0 0.6rem;
      border-radius: 0.55rem;
      font-weight: 700;
      font-size: 0.78rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.25rem;
      flex-shrink: 0;
    }
    .icon-btn {
      width: 32px;
      height: 32px;
      padding: 0;
    }
    .btn.active {
      background: var(--accent);
      color: #fff;
      border-color: var(--accent);
    }
    .container {
      max-width: 900px;
      margin: 0.65rem auto;
      padding: 0 0.375rem;
    }
    @media (min-width: 640px) {
      .container { padding: 0 1rem; margin: 1rem auto; }
      .search-input { width: 220px; }
    }
    .hero {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 0.85rem;
      padding: 0.85rem;
      margin-bottom: 0.75rem;
    }
    .hero h1 { margin: 0 0 0.25rem 0; font-size: 1.18rem; line-height: 1.35; }
    .hero p { margin: 0; color: var(--muted); font-size: 0.84rem; }
    .toc {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
      margin-top: 0.65rem;
    }
    .toc a {
      text-decoration: none;
      background: var(--accent-soft);
      color: var(--accent);
      padding: 0.24rem 0.55rem;
      border-radius: 0.5rem;
      font-size: 0.75rem;
      font-weight: 700;
    }
    .topic-article {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 0.85rem;
      padding: 0.75rem;
      margin-bottom: 0.75rem;
    }
    @media (min-width: 640px) {
      .topic-article { padding: 1.35rem; border-radius: 1rem; }
    }
    .topic-badges { display: flex; flex-wrap: wrap; gap: 0.35rem; margin-bottom: 0.4rem; }
    .badge {
      background: var(--surface-2);
      color: var(--accent);
      padding: 0.16rem 0.5rem;
      border-radius: 0.45rem;
      font-size: 0.72rem;
      font-weight: 700;
    }
    .topic-title-en { margin: 0.15rem 0; font-size: 1.15rem; text-align: left; line-height: 1.35; }
    .topic-title-ar { margin: 0 0 0.7rem 0; color: var(--accent); font-weight: 700; font-size: 0.92rem; }
    .topic-section {
      border-top: 1px solid var(--border);
      padding-top: 0.8rem;
      margin-top: 0.8rem;
    }
    .section-header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 0.35rem;
      margin-bottom: 0.5rem;
    }
    .section-header h3 { margin: 0; font-size: 1rem; color: var(--text); }
    .section-ar { font-size: 0.82rem; color: var(--accent); font-weight: 700; }
    .para { margin: 0.45rem 0; white-space: pre-line; font-size: 0.93rem; }
    .para-ar { margin: 0.3rem 0; color: var(--muted); font-size: 0.86rem; }
    .clinical-note {
      background: rgba(245, 158, 11, 0.1);
      border: 1px solid rgba(245, 158, 11, 0.38);
      border-radius: 0.75rem;
      padding: 0.75rem;
      margin: 0.65rem 0;
    }
    .note-head { display: flex; justify-content: space-between; font-weight: 800; color: #d97706; font-size: 0.8rem; margin-bottom: 0.3rem; }
    .table-card { border: 1px solid var(--border); border-radius: 0.75rem; overflow: hidden; margin: 0.7rem 0; background: var(--surface); }
    .table-title { background: var(--surface-2); padding: 0.45rem 0.75rem; display: flex; justify-content: space-between; gap: 0.5rem; font-size: 0.8rem; border-bottom: 1px solid var(--border); }
    .table-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
    table { width: 100%; border-collapse: collapse; font-size: 0.8rem; text-align: left; }
    th, td {
      padding: 0.5rem 0.65rem;
      border: 1px solid var(--border);
      min-width: 120px;
      vertical-align: top;
      line-height: 1.5;
    }
    th { background: var(--surface-2); font-weight: 800; color: var(--text); }
    tbody tr:nth-child(even) { background: var(--zebra); }
    tbody td:first-child { font-weight: 700; color: var(--text); }
    .media-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 0.75rem;
      padding: 0.4rem;
      margin: 0.65rem 0;
      text-align: center;
    }
    .media-clickable img, .media-clickable .diagram-wrap { cursor: zoom-in; }
    .media-top-title {
      font-size: 0.78rem;
      font-weight: 800;
      color: var(--text);
      padding: 0.25rem 0.4rem 0.4rem;
      text-align: left;
    }
    .mindmap-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      padding: 0.25rem 0.45rem 0.45rem;
      font-size: 0.8rem;
    }
    .media-card img, .video-player { max-width: 100%; max-height: 440px; border-radius: 0.55rem; display: block; margin: 0 auto; }
    .media-card figcaption { font-size: 0.76rem; color: var(--muted); padding: 0.35rem 0.25rem 0.1rem; }
    .diagram-wrap { overflow-x: auto; display: flex; justify-content: center; padding: 0.25rem; background: var(--surface); border-radius: 0.55rem; }
    .diagram-wrap svg { max-width: 100%; height: auto; }
    .video-frame { width: 100%; height: 320px; border: 0; border-radius: 0.6rem; }
    .audio-player { width: 100%; margin-top: 0.4rem; }
    .media-header { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; margin-bottom: 0.4rem; font-size: 0.82rem; padding: 0 0.25rem; }
    .ext-btn {
      display: inline-block;
      margin-top: 0.35rem;
      background: var(--accent);
      color: #fff;
      text-decoration: none;
      padding: 0.35rem 0.75rem;
      border-radius: 0.55rem;
      font-size: 0.78rem;
      font-weight: 700;
    }
    .omitted-media {
      padding: 0.65rem;
      border-radius: 0.6rem;
      border: 1px dashed var(--border);
      color: var(--muted);
      font-size: 0.8rem;
    }
    .quiz-card {
      background: var(--accent-soft);
      border: 1px solid var(--accent);
      border-radius: 0.85rem;
      padding: 0.8rem;
      margin: 0.7rem 0;
    }
    .quiz-badge { font-size: 0.74rem; font-weight: 800; color: var(--accent); margin-bottom: 0.3rem; }
    .quiz-stem { font-weight: 800; margin: 0.25rem 0 0.55rem 0; text-align: left; font-size: 0.9rem; }
    .quiz-opts { display: grid; gap: 0.4rem; }
    .quiz-opt {
      text-align: left;
      direction: ltr;
      padding: 0.5rem 0.75rem;
      border-radius: 0.6rem;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      font-weight: 700;
      font-size: 0.84rem;
      cursor: pointer;
    }
    .quiz-opt.correct { background: rgba(16, 185, 129, 0.22); border-color: #10b981; }
    .quiz-opt.wrong { background: rgba(244, 63, 94, 0.22); border-color: #f43f5e; }
    .quiz-exp { margin-top: 0.55rem; padding: 0.55rem; border-radius: 0.6rem; background: var(--surface); font-size: 0.82rem; text-align: left; }
    .grid-terms { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 0.6rem; }
    .term-card { background: var(--surface); border: 1px solid var(--border); border-radius: 0.8rem; padding: 0.75rem; }
    .term-top { display: flex; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.3rem; }
    .term-en { color: var(--accent); font-size: 0.92rem; }
    .term-ar { font-weight: 800; font-size: 0.88rem; }
    .term-def { margin: 0.2rem 0; font-size: 0.8rem; color: var(--text); }
    .term-def-en { margin: 0.2rem 0 0 0; font-size: 0.75rem; color: var(--muted); }
    .zoom-reset-pill {
      position: fixed;
      bottom: 1rem;
      left: 0.75rem;
      z-index: 40;
      background: #0f172a;
      color: #ffffff;
      border: 1px solid rgba(255,255,255,0.18);
      border-radius: 999px;
      padding: 0.32rem 0.75rem;
      font-size: 0.74rem;
      font-weight: 700;
      cursor: pointer;
      display: none;
      box-shadow: 0 6px 20px rgba(0,0,0,0.28);
    }
    .lightbox-overlay {
      position: fixed;
      inset: 0;
      z-index: 100;
      background: rgba(2, 6, 23, 0.95);
      display: none;
      flex-direction: column;
    }
    .lightbox-overlay.open { display: flex; }
    .lightbox-bar {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 0.4rem;
      padding: 0.6rem 0.75rem;
      background: rgba(15, 23, 42, 0.85);
      border-bottom: 1px solid rgba(255,255,255,0.1);
    }
    .lb-btn {
      width: 32px;
      height: 32px;
      border-radius: 0.5rem;
      border: 1px solid rgba(255,255,255,0.18);
      background: rgba(255,255,255,0.08);
      color: #fff;
      font-weight: 800;
      font-size: 0.85rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .lightbox-stage {
      flex: 1;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      touch-action: none;
      position: relative;
    }
    .lightbox-content {
      transform-origin: center center;
      transition: transform 0.06s linear;
      max-width: 94vw;
      max-height: 84vh;
      background: #ffffff;
      border-radius: 0.75rem;
      padding: 0.5rem;
    }
    .lightbox-content img, .lightbox-content svg {
      max-width: 90vw;
      max-height: 80vh;
      display: block;
    }
    .dict-modal {
      position: fixed;
      inset: 0;
      z-index: 90;
      background: rgba(2, 6, 23, 0.55);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 1rem;
    }
    .dict-modal.open { display: flex; }
    .dict-card {
      width: 100%;
      max-width: 420px;
      background: var(--surface);
      border: 2px solid var(--accent);
      border-radius: 1rem;
      padding: 1rem;
      box-shadow: 0 18px 40px rgba(0,0,0,0.28);
    }
    .dict-head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.6rem; }
    .dict-actions { display: flex; align-items: center; gap: 0.3rem; }
    .standalone-toast {
      position: fixed;
      bottom: 1rem;
      left: 50%;
      transform: translateX(-50%);
      z-index: 120;
      background: #0f172a;
      color: #fff;
      padding: 0.5rem 1rem;
      border-radius: 999px;
      font-size: 0.8rem;
      font-weight: 700;
      display: none;
      box-shadow: 0 8px 24px rgba(0,0,0,0.3);
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">UMEDT</div>
    <div class="controls">
      <input type="search" id="searchInput" class="search-input" dir="auto" placeholder="Search..." oninput="filterStandaloneContent(this.value)" />
      <button type="button" class="btn icon-btn" onclick="copyStandaloneTopic()" title="Copy">📋</button>
      <button type="button" class="btn icon-btn" id="zoomCycleBtn" onclick="cycleReaderZoom()" title="Zoom">🔍</button>
      <button type="button" class="btn icon-btn" onclick="toggleStandaloneTheme()" title="Theme">◐</button>
    </div>
  </header>

  <main class="container">
    <section class="hero">
      <h1 dir="auto">${escapeHtml(mainTitleEn)}</h1>
      ${mainTitleAr && mainTitleAr !== mainTitleEn ? `<p dir="auto">${escapeHtml(mainTitleAr)}</p>` : ''}
      <p style="margin-top:0.35rem;font-size:0.78rem;">
        Topics: ${targetTopics.length} · Linked Terms: ${linkedTerms.length} · Interactive Questions: ${linkedQuestions.length}${
          linkedBooks.length > 0 ? ` · Books: ${linkedBooks.length}` : ''
        } · Local Media: ${
          params.includeLocalMedia ? 'Embedded in package' : 'External links & references only'
        }
      </p>
      <nav class="toc">
        ${targetTopics
          .map(
            (tp, i) =>
              `<a href="#topic-${escapeHtml(tp.id)}" dir="auto">${i + 1}. ${escapeHtml(
                tp.titleEn || tp.title || tp.titleAr
              )}</a>`
          )
          .join('')}
        ${linkedTerms.length > 0 ? `<a href="#standalone-glossary">Terms (${linkedTerms.length})</a>` : ''}
        ${linkedBooks.length > 0 ? `<a href="#standalone-books">Books (${linkedBooks.length})</a>` : ''}
        ${linkedQuestions.length > 0 ? `<a href="#standalone-quizzes">Quizzes (${linkedQuestions.length})</a>` : ''}
      </nav>
    </section>

    <div id="topicsContainer">
      ${topicsBodyHtml}
    </div>

    ${
      linkedTerms.length > 0
        ? `<section id="standalone-glossary" class="topic-article">
            <h2>Linked Medical Glossary (${linkedTerms.length})</h2>
            <div class="grid-terms">${termsGlossaryHtml}</div>
          </section>`
        : ''
    }

    ${
      linkedBooks.length > 0
        ? `<section id="standalone-books" class="topic-article">
            <h2>Academic Books &amp; References (${linkedBooks.length})</h2>
            <div class="grid-terms">${linkedBooks
              .map((bk) => {
                const bookPrimaryUrl = bk.downloadUrl || bk.pdfUrl || '';
                const resolvedPdf = resolveMediaUrlForStandalone({
                  rawUrl: bookPrimaryUrl,
                  externalUrl: bookPrimaryUrl,
                  mediaIdbKey: bk.mediaIdbKey,
                  fileName: `${bk.id}.${bk.format || bk.fileFormat || 'pdf'}`,
                  fallbackExt: bk.format || bk.fileFormat || 'pdf'
                });
                const bookHref = resolvedPdf.resolvedSrc || resolvedPdf.externalHref;
                return `<div class="term-card" data-search="${escapeHtml(
                  `${bk.titleEn} ${bk.titleAr} ${(bk.authors || []).join(' ')}`.toLowerCase()
                )}">
                  <div class="term-top">
                    <strong dir="ltr" class="term-en">${escapeHtml(bk.titleEn)}</strong>
                    <span class="term-ar" dir="auto">${escapeHtml(bk.titleAr)}</span>
                  </div>
                  <p class="term-def">${escapeHtml((bk.authors || []).join(' · ') || 'UMEDT Reference')}${
                    bk.pageCount ? ` · ${bk.pageCount} pages` : ''
                  }</p>
                  ${
                    bookHref
                      ? `<a href="${escapeHtml(
                          bookHref
                        )}" target="_blank" rel="noopener noreferrer" class="ext-btn">Open PDF Book ↗</a>`
                      : ''
                  }
                </div>`;
              })
              .join('\n')}</div>
          </section>`
        : ''
    }

    ${
      linkedExams.length > 0
        ? `<section id="standalone-exams" class="topic-article">
            <h2>Attached Exams (${linkedExams.length})</h2>
            <div class="grid-terms">${linkedExams
              .map(
                (ex) => `<div class="term-card">
                  <div class="term-top">
                    <strong dir="ltr" class="term-en">${escapeHtml(ex.titleEn)}</strong>
                    <span class="term-ar" dir="auto">${escapeHtml(ex.titleAr)}</span>
                  </div>
                  <p class="term-def" dir="auto">${escapeHtml(ex.descriptionAr || '')} · ${
                    (ex.questionIds || []).length
                  } questions</p>
                </div>`
              )
              .join('\n')}</div>
          </section>`
        : ''
    }

    ${
      linkedQuestions.length > 0
        ? `<section id="standalone-quizzes" class="topic-article">
            <h2>Question Bank &amp; Interactive Quizzes (${linkedQuestions.length})</h2>
            ${questionsBankHtml}
          </section>`
        : ''
    }
  </main>

  <button type="button" id="zoomResetPill" class="zoom-reset-pill" onclick="setReaderZoom(1)">100% · Reset</button>

  <div id="mediaLightbox" class="lightbox-overlay" onclick="if(event.target===this)closeMediaLightbox()">
    <div class="lightbox-bar">
      <button type="button" class="lb-btn" onclick="stepLightboxZoom(-0.35)" title="Zoom Out">−</button>
      <button type="button" class="lb-btn" onclick="stepLightboxZoom(0.35)" title="Zoom In">+</button>
      <button type="button" class="lb-btn" onclick="rotateLightbox()" title="Rotate">↻</button>
      <button type="button" class="lb-btn" onclick="resetLightboxTransform()" title="Reset">1:1</button>
      <button type="button" class="lb-btn" onclick="closeMediaLightbox()" title="Close">✕</button>
    </div>
    <div id="lightboxStage" class="lightbox-stage">
      <div id="lightboxContent" class="lightbox-content"></div>
    </div>
  </div>

  <div id="dictModal" class="dict-modal" onclick="if(event.target===this)closeDictModal()">
    <div class="dict-card">
      <div class="dict-head">
        <strong id="dictTermEn" dir="ltr" style="font-size:1.05rem;color:var(--accent);"></strong>
        <div class="dict-actions">
          <button type="button" class="btn icon-btn" onclick="speakDictTerm()" title="Pronounce">🔊</button>
          <button type="button" class="btn icon-btn" onclick="copyDictTerm()" title="Copy">📋</button>
          <button type="button" class="btn icon-btn" onclick="closeDictModal()" title="Close">✕</button>
        </div>
      </div>
      <div id="dictTermAr" dir="auto" style="font-size:1rem;font-weight:800;margin-bottom:0.4rem;"></div>
      <div id="dictDefEn" dir="ltr" style="font-size:0.82rem;color:var(--muted);margin-bottom:0.3rem;"></div>
      <div id="dictDefAr" dir="auto" style="font-size:0.82rem;color:var(--text);"></div>
    </div>
  </div>

  <div id="standaloneToast" class="standalone-toast"></div>

  <script>
    var STANDALONE_GLOSSARY = ${embeddedGlossaryJson};
    var readerZoom = 1;
    var pinchStartDist = 0;
    var pinchStartZoom = 1;
    var lastTap = { time: 0, x: 0, y: 0 };
    var activeDictEntry = null;
    var toastTimer = null;

    function showStandaloneToast(msg) {
      var el = document.getElementById('standaloneToast');
      if (!el) return;
      el.textContent = msg;
      el.style.display = 'block';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function() { el.style.display = 'none'; }, 2400);
    }

    function toggleStandaloneTheme() {
      var html = document.documentElement;
      var next = html.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      html.setAttribute('data-theme', next);
    }

    function setReaderZoom(z) {
      readerZoom = Math.min(2.5, Math.max(0.85, Number(z.toFixed(2))));
      var box = document.getElementById('topicsContainer');
      if (box) box.style.zoom = readerZoom === 1 ? '' : String(readerZoom);
      var pill = document.getElementById('zoomResetPill');
      if (pill) {
        pill.style.display = readerZoom !== 1 ? 'inline-block' : 'none';
        pill.textContent = Math.round(readerZoom * 100) + '% · Reset';
      }
      var btn = document.getElementById('zoomCycleBtn');
      if (btn) btn.classList.toggle('active', readerZoom !== 1);
    }

    function cycleReaderZoom() {
      if (readerZoom < 1.15) setReaderZoom(1.25);
      else if (readerZoom < 1.4) setReaderZoom(1.5);
      else setReaderZoom(1);
    }

    function copyStandaloneTopic() {
      var box = document.getElementById('topicsContainer');
      var txt = box ? box.innerText : document.body.innerText;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(function() { showStandaloneToast('تم نسخ نص الموضوع'); });
      }
    }

    function checkQuizAnswer(btn, chosenKey, correctKey) {
      var parent = btn.parentElement;
      var buttons = parent.querySelectorAll('.quiz-opt');
      for (var i = 0; i < buttons.length; i++) {
        buttons[i].classList.remove('correct', 'wrong');
      }
      if (chosenKey === correctKey) {
        btn.classList.add('correct');
      } else {
        btn.classList.add('wrong');
      }
      var exp = parent.parentElement.querySelector('.quiz-exp');
      if (exp) exp.hidden = false;
    }

    function filterStandaloneContent(query) {
      var q = (query || '').trim().toLowerCase();
      var items = document.querySelectorAll('[data-search]');
      for (var i = 0; i < items.length; i++) {
        var el = items[i];
        var hay = el.getAttribute('data-search') || '';
        el.style.display = !q || hay.indexOf(q) !== -1 ? '' : 'none';
      }
    }

    // Double-tap / double-click word translation against embedded glossary
    function lookupGlossaryWord(raw) {
      var clean = String(raw || '').replace(/^[.,;:!?()[\\]{}"'«»“”‘’—–-]+|[.,;:!?()[\\]{}"'«»“”‘’—–-]+$/g, '').trim();
      if (!clean || clean.length < 2) return;
      var low = clean.toLowerCase();
      var hit = null;
      for (var i = 0; i < STANDALONE_GLOSSARY.length; i++) {
        var item = STANDALONE_GLOSSARY[i];
        if ((item.term || '').toLowerCase() === low) { hit = item; break; }
      }
      if (!hit) {
        for (var j = 0; j < STANDALONE_GLOSSARY.length; j++) {
          var item2 = STANDALONE_GLOSSARY[j];
          var tLow = (item2.term || '').toLowerCase();
          if (tLow && (tLow === low.replace(/s$/, '') || tLow + 's' === low)) { hit = item2; break; }
        }
      }
      if (hit) {
        activeDictEntry = hit;
        document.getElementById('dictTermEn').textContent = hit.term;
        document.getElementById('dictTermAr').textContent = hit.translation || '';
        document.getElementById('dictDefEn').textContent = hit.definitionEn || '';
        document.getElementById('dictDefAr').textContent = hit.definitionAr || '';
        document.getElementById('dictModal').classList.add('open');
      } else {
        showStandaloneToast('"' + clean + '" غير موجودة في القاموس');
      }
    }

    function closeDictModal() {
      document.getElementById('dictModal').classList.remove('open');
    }

    function speakDictTerm() {
      if (!activeDictEntry || !window.speechSynthesis) return;
      try {
        window.speechSynthesis.cancel();
        var u = new SpeechSynthesisUtterance(activeDictEntry.term);
        u.lang = 'en-US';
        window.speechSynthesis.speak(u);
      } catch (e) {}
    }

    function copyDictTerm() {
      if (!activeDictEntry || !navigator.clipboard) return;
      navigator.clipboard.writeText(activeDictEntry.term + ' — ' + (activeDictEntry.translation || ''))
        .then(function() { showStandaloneToast('تم النسخ'); });
    }

    function extractWordAtPoint(x, y) {
      var sel = window.getSelection ? window.getSelection().toString().trim() : '';
      if (sel && sel.length >= 2 && sel.length <= 48 && sel.indexOf('\\n') === -1) return sel;
      try {
        var node = null, offset = 0;
        if (document.caretPositionFromPoint) {
          var pos = document.caretPositionFromPoint(x, y);
          if (pos) { node = pos.offsetNode; offset = pos.offset; }
        } else if (document.caretRangeFromPoint) {
          var r = document.caretRangeFromPoint(x, y);
          if (r) { node = r.startContainer; offset = r.startOffset; }
        }
        if (!node || node.nodeType !== 3) return '';
        var text = node.textContent || '';
        var isW = function(c) { return /[A-Za-z0-9\\u0600-\\u06FF'-]/.test(c); };
        var s = Math.min(offset, text.length), e = s;
        while (s > 0 && isW(text[s - 1])) s--;
        while (e < text.length && isW(text[e])) e++;
        return text.slice(s, e).trim();
      } catch (err) { return ''; }
    }

    (function initReaderGestures() {
      var box = document.getElementById('topicsContainer');
      if (!box) return;
      box.addEventListener('dblclick', function(e) {
        lookupGlossaryWord(extractWordAtPoint(e.clientX, e.clientY));
      });
      box.addEventListener('touchstart', function(e) {
        if (e.touches.length === 2) {
          pinchStartDist = Math.hypot(e.touches[1].clientX - e.touches[0].clientX, e.touches[1].clientY - e.touches[0].clientY);
          pinchStartZoom = readerZoom;
        }
      }, { passive: true });
      box.addEventListener('touchmove', function(e) {
        if (e.touches.length === 2 && pinchStartDist > 0) {
          var d = Math.hypot(e.touches[1].clientX - e.touches[0].clientX, e.touches[1].clientY - e.touches[0].clientY);
          setReaderZoom(pinchStartZoom * (d / pinchStartDist));
        }
      }, { passive: true });
      box.addEventListener('touchend', function(e) {
        if (e.touches.length < 2) pinchStartDist = 0;
        if (e.touches.length === 0 && e.changedTouches.length === 1) {
          var t = e.changedTouches[0];
          var now = Date.now();
          if (now - lastTap.time > 40 && now - lastTap.time < 320 && Math.hypot(t.clientX - lastTap.x, t.clientY - lastTap.y) < 28) {
            lastTap = { time: 0, x: 0, y: 0 };
            lookupGlossaryWord(extractWordAtPoint(t.clientX, t.clientY));
          } else {
            lastTap = { time: now, x: t.clientX, y: t.clientY };
          }
        }
      });
    })();

    // Fullscreen pinch-to-zoom / pan / rotate Lightbox for images, SVGs & mind maps
    var lbScale = 1, lbX = 0, lbY = 0, lbRot = 0;
    var lbPinchDist = 0, lbPinchScale = 1, lbDrag = null, lbLastTap = 0;

    function applyLightboxTransform() {
      var el = document.getElementById('lightboxContent');
      if (el) el.style.transform = 'translate(' + lbX + 'px,' + lbY + 'px) scale(' + lbScale + ') rotate(' + lbRot + 'deg)';
    }

    function resetLightboxTransform() {
      lbScale = 1; lbX = 0; lbY = 0; lbRot = 0;
      applyLightboxTransform();
    }

    function stepLightboxZoom(delta) {
      lbScale = Math.min(6, Math.max(0.5, Number((lbScale + delta).toFixed(2))));
      applyLightboxTransform();
    }

    function rotateLightbox() {
      lbRot = (lbRot + 90) % 360;
      applyLightboxTransform();
    }

    function openMediaLightbox(el) {
      var content = document.getElementById('lightboxContent');
      var overlay = document.getElementById('mediaLightbox');
      if (!content || !overlay) return;
      content.innerHTML = '';
      if (el.tagName === 'IMG') {
        var img = document.createElement('img');
        img.src = el.src;
        img.alt = el.alt || '';
        content.appendChild(img);
      } else {
        content.innerHTML = el.innerHTML;
      }
      resetLightboxTransform();
      overlay.classList.add('open');
    }

    function closeMediaLightbox() {
      document.getElementById('mediaLightbox').classList.remove('open');
    }

    (function initLightboxGestures() {
      var stage = document.getElementById('lightboxStage');
      if (!stage) return;
      stage.addEventListener('wheel', function(e) {
        e.preventDefault();
        stepLightboxZoom(e.deltaY < 0 ? 0.25 : -0.25);
      }, { passive: false });
      stage.addEventListener('touchstart', function(e) {
        if (e.touches.length === 2) {
          lbPinchDist = Math.hypot(e.touches[1].clientX - e.touches[0].clientX, e.touches[1].clientY - e.touches[0].clientY);
          lbPinchScale = lbScale;
          lbDrag = null;
        } else if (e.touches.length === 1) {
          var now = Date.now();
          if (now - lbLastTap < 300) {
            lbLastTap = 0;
            lbScale = lbScale > 1.2 ? 1 : 2.2;
            lbX = 0; lbY = 0;
            applyLightboxTransform();
          } else {
            lbLastTap = now;
            lbDrag = { x: e.touches[0].clientX - lbX, y: e.touches[0].clientY - lbY };
          }
        }
      }, { passive: true });
      stage.addEventListener('touchmove', function(e) {
        if (e.touches.length === 2 && lbPinchDist > 0) {
          var d = Math.hypot(e.touches[1].clientX - e.touches[0].clientX, e.touches[1].clientY - e.touches[0].clientY);
          lbScale = Math.min(6, Math.max(0.5, Number((lbPinchScale * (d / lbPinchDist)).toFixed(2))));
          applyLightboxTransform();
        } else if (e.touches.length === 1 && lbDrag) {
          lbX = e.touches[0].clientX - lbDrag.x;
          lbY = e.touches[0].clientY - lbDrag.y;
          applyLightboxTransform();
        }
      }, { passive: true });
      stage.addEventListener('touchend', function(e) {
        if (e.touches.length < 2) lbPinchDist = 0;
        if (e.touches.length === 0) lbDrag = null;
      });
    })();
  </script>
</body>
</html>`;

  const htmlString = injectPublicExportNoticeIntoHtml(redactBotTokenFromText(rawHtml), 'study');
  const recordsCount =
    targetTopics.length + linkedTerms.length + linkedQuestions.length;

  return {
    htmlString,
    htmlText: htmlString,
    recordsCount,
    includedLocalMediaCount,
    collectedZipMediaEntries
  };
}

/**
 * Generates a standalone `.zip` archive containing:
 * - `index.html`: Self-contained interactive viewer that works outside UMEDT in any browser
 * - `package-data.json` & `data.json`: Structured JSON bundle (with external URLs & metadata)
 * - `README.txt`: Instructions for opening `index.html` outside UMEDT
 * - `media/*`: Included when `includeLocalMedia === true`
 */
export async function generateStandaloneZipArchiveBytes(
  params: StandaloneExportParams
): Promise<{
  zipBytes: Uint8Array;
  recordsCount: number;
  includedMediaFilesCount: number;
  entryNames: string[];
}> {
  const { htmlString, recordsCount, collectedZipMediaEntries } =
    await generateStandaloneHtmlDocument({
      ...params,
      useRelativeZipMediaPaths: true
    });

  const normalizedScope =
    params.scope === 'topic'
      ? 'single_topic'
      : params.scope === 'block'
        ? 'complete_block'
        : params.scope === 'subject'
          ? 'complete_subject'
          : params.scope;

  const allSubjects = params.allSubjects || params.subjects || [];
  const allTopics = params.allTopics || params.topics || [];

  const targetTopics: TopicArticle[] =
    normalizedScope === 'single_topic'
      ? params.topic
        ? [params.topic]
        : allTopics
      : normalizedScope === 'complete_subject' && params.subject
        ? allTopics.filter((t) => t.subjectId === params.subject!.id)
        : normalizedScope === 'complete_block' && params.block
          ? (() => {
              const blockSubjIds = new Set(
                allSubjects
                  .filter((s) => s.blockId === params.block!.id)
                  .map((s) => s.id)
              );
              const filtered = allTopics.filter(
                (t) =>
                  t.blockId === params.block!.id ||
                  (t.subjectId && blockSubjIds.has(t.subjectId))
              );
              return filtered.length > 0 ? filtered : allTopics;
            })()
          : allTopics;

  const sanitizedTopics = stripBinaryMediaFromTopicsForBackup(targetTopics);
  const linkedTerms = resolveTermsForTopics(sanitizedTopics, params.allTerms);
  const topicIdSet = new Set(sanitizedTopics.map((t) => t.id));
  const linkedQuestions = params.allQuestions.filter(
    (q) =>
      (q.topicId && topicIdSet.has(q.topicId)) ||
      (normalizedScope === 'complete_block' &&
        params.block &&
        q.blockId === params.block.id) ||
      (normalizedScope === 'complete_subject' &&
        params.subject &&
        q.subjectId === params.subject.id)
  );

  const linkedBooks = (params.books || []).filter(
    (bk) =>
      (bk.topicIds || []).some((tid) => topicIdSet.has(tid)) ||
      (normalizedScope === 'complete_block' && params.block && bk.blockId === params.block.id) ||
      (normalizedScope === 'complete_subject' && params.subject && bk.subjectId === params.subject.id)
  );
  const linkedExams = (params.exams || []).filter(
    (ex) =>
      (ex.topicIds || []).some((tid) => topicIdSet.has(tid)) ||
      (normalizedScope === 'complete_block' && params.block && ex.blockId === params.block.id) ||
      (normalizedScope === 'complete_subject' && params.subject && ex.subjectId === params.subject.id)
  );
  const linkedMediaAssets = (params.mediaAssets || []).filter(
    (ma) =>
      (ma.topicId && topicIdSet.has(ma.topicId)) ||
      (ma.linkedEntityType === 'topic' && ma.linkedEntityId && topicIdSet.has(ma.linkedEntityId)) ||
      (normalizedScope === 'complete_block' &&
        params.block &&
        (ma.blockId === params.block.id ||
          (ma.linkedEntityType === 'block' && ma.linkedEntityId === params.block.id))) ||
      (normalizedScope === 'complete_subject' &&
        params.subject &&
        (ma.subjectId === params.subject.id ||
          (ma.linkedEntityType === 'subject' && ma.linkedEntityId === params.subject.id)))
  );
  const linkedNotes = (params.userNotes || []).filter(
    (n) => n.entityType === 'topic' && topicIdSet.has(n.entityId)
  );

  const dataJsonObject = {
    format: 'umed-granular-export-v1',
    exportType:
      normalizedScope === 'single_topic'
        ? 'UMEDT_STANDALONE_TOPIC_ZIP'
        : normalizedScope === 'complete_block'
          ? 'UMEDT_STANDALONE_BLOCK_ZIP'
          : 'UMEDT_STANDALONE_SUBJECT_ZIP',
    exportedAt: new Date().toISOString(),
    includeLocalMedia: params.includeLocalMedia,
    includedMediaFilesCount: collectedZipMediaEntries.length,
    data: {
      blocks: params.block ? [params.block] : [],
      subjects:
        normalizedScope === 'complete_block' && params.block
          ? allSubjects.filter((s) => s.blockId === params.block!.id)
          : params.subject
            ? [params.subject]
            : allSubjects,
      topics: sanitizedTopics,
      terms: linkedTerms,
      quizQuestions: linkedQuestions,
      books: linkedBooks,
      exams: linkedExams,
      mediaAssets: linkedMediaAssets,
      userNotes: linkedNotes
    }
  };

  const encoder = new TextEncoder();
  const dataJsonBytes = encoder.encode(
    redactBotTokenFromText(JSON.stringify(dataJsonObject, null, 2))
  );
  const indexHtmlBytes = encoder.encode(htmlString);
  const readmeBytes = encoder.encode(
    [
      'UMEDT Standalone Medical Content Package',
      '========================================',
      '- Open "index.html" in any browser (Mobile or Desktop) to read the full content, view media, search terms, and solve interactive quizzes without needing UMEDT installed.',
      '- Import "package-data.json" / "data.json" or this entire ".zip" file inside UMEDT if you wish to add this content to your app library.',
      params.includeLocalMedia
        ? `- Local media files included inside "media/" (${collectedZipMediaEntries.length} files).`
        : '- Local binary media files were excluded by user choice; all external media URLs and metadata references are preserved.'
    ].join('\n')
  );

  const zipEntries: Array<{ name: string; data: Uint8Array }> = [
    { name: 'index.html', data: indexHtmlBytes },
    { name: 'package-data.json', data: dataJsonBytes },
    { name: 'data.json', data: dataJsonBytes },
    { name: 'README.txt', data: readmeBytes },
    ...collectedZipMediaEntries
  ];

  const zipBytes = buildZipBytesFromEntries(zipEntries);
  return {
    zipBytes,
    recordsCount,
    includedMediaFilesCount: collectedZipMediaEntries.length,
    entryNames: zipEntries.map((e) => e.name)
  };
}

export interface StandaloneExamExportParams {
  titleAr: string;
  titleEn?: string;
  exam?: AcademicExamPackage | null;
  questions: UnifiedQuizQuestion[];
  attempts?: QuizAttemptRecord[];
  terms?: DictionaryTerm[];
  durationMinutes?: number;
  timerMode?: 'none' | 'total' | 'per_question';
  perQuestionSeconds?: number;
  questionDisplayMode?: 'single' | 'all';
  autoAdvanceOnAnswer?: boolean;
  passingScorePercent?: number;
}

/**
 * Generates a self-contained, 100% offline interactive Quiz / Exam HTML page
 * supporting single choice, multiple select, true/false, fill blank, short answer,
 * matching, and image-based clinical questions with live grading & explanations.
 */
export function generateStandaloneExamHtmlDocument(
  params: StandaloneExamExportParams
): {
  htmlString: string;
  htmlText: string;
  recordsCount: number;
} {
  const titleAr = params.titleAr || params.exam?.titleAr || 'UMEDT Interactive Medical Exam';
  const titleEn = params.titleEn || params.exam?.titleEn || 'UMEDT Interactive Medical Exam';
  const durationMinutes =
    typeof params.durationMinutes === 'number'
      ? params.durationMinutes
      : params.exam?.durationMinutes || 0;
  const questionDisplayMode: 'single' | 'all' =
    params.questionDisplayMode === 'all' ? 'all' : 'single';
  const autoAdvanceOnAnswer = Boolean(params.autoAdvanceOnAnswer) && questionDisplayMode === 'single';
  const rawTimerMode =
    params.timerMode || (durationMinutes > 0 ? 'total' : 'none');
  const timerMode =
    rawTimerMode === 'per_question' && questionDisplayMode === 'all' ? 'none' : rawTimerMode;
  const perQuestionSeconds =
    typeof params.perQuestionSeconds === 'number' && params.perQuestionSeconds > 0
      ? params.perQuestionSeconds
      : 45;
  const passingPercent =
    typeof params.passingScorePercent === 'number'
      ? params.passingScorePercent
      : params.exam?.passingScorePercent ?? params.exam?.passingPercent ?? 60;

  const targetQuestions = params.questions || [];
  const attempts = params.attempts || [];

  const embeddedQuestionsJson = JSON.stringify(
    targetQuestions.map((q) => {
      const slideMeta = resolveSlideQuestionMeta(q);
      return {
        id: q.id,
        type: q.type,
        questionEn: q.questionEn,
        questionAr: q.questionAr || '',
        imageUrl: q.imageUrl || '',
        occlusionMasks: q.occlusionMasks || [],
        slideQuestionKind: slideMeta.kind,
        targetMaskIds: slideMeta.targetMaskIds,
        targetNumbers: slideMeta.targetNumbers,
        options: q.options || [],
        correctOptionKeys: q.correctOptionKeys || [],
        acceptableAnswers: q.acceptableAnswers || [],
        matchingPairs: q.matchingPairs || [],
        explanationEn: q.explanationEn || '',
        explanationAr: q.explanationAr || ''
      };
    })
  )
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e');

  const rawHtml = `<!DOCTYPE html>
<html lang="en" dir="ltr" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>${escapeHtml(titleEn)} — UMEDT Exam</title>
  <style>
    :root {
      --bg: #020b0c;
      --surface: #07191a;
      --surface-2: #0d2628;
      --border: #173d40;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --accent: #10b981;
      --accent-strong: #059669;
      --accent-soft: rgba(16, 185, 129, 0.14);
      --danger: #f43f5e;
      --danger-soft: rgba(244, 63, 94, 0.16);
      --info: #38bdf8;
    }
    html[data-theme="light"] {
      --bg: #f8fafc;
      --surface: #ffffff;
      --surface-2: #f1f5f9;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #475569;
      --accent: #059669;
      --accent-strong: #047857;
      --accent-soft: rgba(5, 150, 105, 0.1);
      --danger: #e11d48;
      --danger-soft: rgba(225, 29, 72, 0.12);
      --info: #0284c7;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.6;
      -webkit-tap-highlight-color: transparent;
    }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 40;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      padding: 0.45rem 0.7rem;
      display: flex;
      flex-wrap: nowrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.45rem;
    }
    .brand {
      font-weight: 800;
      color: var(--accent);
      font-size: 0.85rem;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }
    .controls {
      display: flex;
      flex-wrap: nowrap;
      align-items: center;
      gap: 0.35rem;
      flex-shrink: 0;
    }
    .btn {
      background: var(--surface-2);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 0.65rem;
      padding: 0.38rem 0.65rem;
      font-weight: 700;
      font-size: 0.75rem;
      cursor: pointer;
      white-space: nowrap;
      transition: background 0.15s ease, border-color 0.15s ease;
    }
    .btn-icon {
      width: 32px;
      height: 32px;
      padding: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 0.85rem;
    }
    .btn-primary {
      background: var(--accent-strong);
      color: #ffffff;
      border-color: var(--accent-strong);
    }
    .container {
      max-width: 820px;
      margin: 0 auto;
      padding: 0.55rem 0.45rem 2rem;
    }
    @media (min-width: 640px) {
      .container { padding: 1rem 1rem 2.5rem; }
    }
    .hero {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 1rem;
      padding: 0.85rem 0.95rem;
      margin-bottom: 0.75rem;
    }
    .hero h1 { margin: 0 0 0.15rem 0; font-size: 1.05rem; line-height: 1.35; }
    .hero p { margin: 0.1rem 0; color: var(--muted); font-size: 0.8rem; }
    .status-strip {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 0.5rem;
      margin-top: 0.65rem;
      padding: 0.5rem 0.7rem;
      border-radius: 0.7rem;
      background: var(--surface-2);
      font-size: 0.78rem;
      font-weight: 700;
    }
    .q-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 1rem;
      padding: 0.85rem;
      margin-bottom: 0.75rem;
    }
    .q-card.hidden-by-filter { display: none; }
    .q-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      font-size: 0.73rem;
      color: var(--accent);
      font-weight: 800;
      margin-bottom: 0.35rem;
    }
    .q-slide-pills {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.35rem;
      margin: 0.15rem 0 0.45rem;
    }
    .q-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      padding: 0.18rem 0.52rem;
      border-radius: 999px;
      font-size: 0.7rem;
      font-weight: 800;
      line-height: 1.25;
      white-space: nowrap;
    }
    .q-pill-identify {
      background: rgba(245, 158, 11, 0.16);
      color: #fbbf24;
      border: 1px solid rgba(251, 191, 36, 0.45);
    }
    .q-pill-target {
      background: #f59e0b;
      color: #0f172a;
      border: 1px solid #fef3c7;
    }
    .q-pill-concept {
      background: rgba(56, 189, 248, 0.15);
      color: #38bdf8;
      border: 1px solid rgba(56, 189, 248, 0.4);
    }
    html[data-theme="light"] .q-pill-identify {
      background: rgba(245, 158, 11, 0.14);
      color: #b45309;
      border-color: rgba(217, 119, 6, 0.45);
    }
    html[data-theme="light"] .q-pill-concept {
      background: rgba(2, 132, 199, 0.12);
      color: #0369a1;
      border-color: rgba(2, 132, 199, 0.35);
    }
    .q-stem-en {
      font-weight: 800;
      font-size: 0.94rem;
      text-align: start;
      margin: 0.2rem 0 0.35rem;
      line-height: 1.5;
    }
    .q-stem-ar {
      color: var(--muted);
      font-size: 0.84rem;
      direction: rtl;
      text-align: right;
      margin: 0 0 0.55rem 0;
    }
    .q-img-wrap {
      margin: 0.55rem 0 0.25rem;
      padding: 6px;
      text-align: center;
      background: #020617;
      border-radius: 0.85rem;
      overflow: visible;
      border: 1px solid var(--border);
      line-height: 0;
      font-size: 0;
    }
    .q-img-frame {
      position: relative;
      display: inline-block;
      max-width: 100%;
      line-height: 0;
      font-size: 0;
      vertical-align: top;
      cursor: zoom-in;
    }
    .q-img {
      display: block;
      max-width: 100%;
      height: auto;
      max-height: 440px;
      width: auto;
      margin: 0 auto;
      border-radius: 0.5rem;
      user-select: none;
      -webkit-user-select: none;
    }
    .occ-mask {
      position: absolute;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 4px;
      border: 1.5px solid rgba(52, 211, 153, 0.82);
      background: #020617;
      padding: 0;
      margin: 0;
      cursor: pointer;
      overflow: visible;
      z-index: 2;
      transition: background 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
      -webkit-touch-callout: none;
    }
    .occ-mask.is-target {
      border: 2px solid #fbbf24;
      background: rgba(120, 53, 15, 0.94);
      box-shadow: 0 0 0 2px rgba(251, 191, 36, 0.45), 0 0 12px rgba(245, 158, 11, 0.55);
      z-index: 6;
    }
    .occ-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 17px;
      height: 15px;
      padding: 0 4px;
      border-radius: 999px;
      background: #020617;
      border: 1px solid rgba(52, 211, 153, 0.85);
      color: #6ee7b7;
      font-size: 9.5px;
      font-weight: 900;
      line-height: 1;
      white-space: nowrap;
      flex-shrink: 0;
      pointer-events: none;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.65);
    }
    .occ-mask.is-target .occ-badge {
      background: #f59e0b;
      border-color: #fef3c7;
      color: #0f172a;
      font-size: 10px;
      min-width: 19px;
      height: 16px;
      box-shadow: 0 0 6px rgba(251, 191, 36, 0.75);
    }
    .occ-mask.revealed {
      background: transparent;
      border: 1px dashed rgba(52, 211, 153, 0.45);
      box-shadow: none;
    }
    .occ-mask.is-target.revealed {
      border: 1.5px dashed rgba(251, 191, 36, 0.8);
      box-shadow: 0 0 0 1px rgba(251, 191, 36, 0.25);
    }
    .occ-mask.revealed .occ-badge {
      display: none;
    }
    .slide-mini-bar {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 0.35rem;
      margin-bottom: 0.5rem;
    }
    .slide-mini-btn {
      height: 28px;
      min-width: 28px;
      padding: 0 0.45rem;
      border-radius: 0.5rem;
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text);
      font-size: 0.72rem;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.25rem;
      cursor: pointer;
    }
    .slide-mini-btn.active {
      background: var(--accent-strong);
      border-color: var(--accent-strong);
      color: #ffffff;
    }
    .term-toast {
      display: none;
      position: fixed;
      top: max(0.85rem, env(safe-area-inset-top));
      left: 50%;
      transform: translateX(-50%);
      z-index: 10002;
      max-width: 90vw;
      padding: 0.5rem 0.9rem;
      border-radius: 0.9rem;
      background: rgba(6, 78, 59, 0.96);
      border: 1px solid rgba(52, 211, 153, 0.55);
      color: #ecfdf5;
      font-size: 0.78rem;
      font-weight: 800;
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
      text-align: center;
    }
    .term-toast.visible { display: block; }
    .slide-lb {
      display: none;
      position: fixed;
      inset: 0;
      z-index: 9999;
      background: rgba(2, 6, 23, 0.96);
      flex-direction: column;
      overflow: hidden;
      user-select: none;
      -webkit-user-select: none;
      touch-action: none;
    }
    .slide-lb.open { display: flex; }
    .slide-lb-stage {
      flex: 1;
      width: 100%;
      height: 100%;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      touch-action: none;
      cursor: grab;
    }
    .slide-lb-stage:active { cursor: grabbing; }
    .slide-lb-content {
      max-width: 100%;
      max-height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      transform-origin: center center;
      will-change: transform;
      backface-visibility: hidden;
      -webkit-backface-visibility: hidden;
    }
    .slide-lb-content img {
      max-width: 100vw;
      max-height: 88dvh;
      width: auto;
      height: auto;
      object-fit: contain;
      pointer-events: none;
      display: block;
    }
    .slide-lb-pill {
      position: fixed;
      bottom: max(1rem, env(safe-area-inset-bottom));
      left: 50%;
      transform: translateX(-50%);
      z-index: 10000;
      display: flex;
      align-items: center;
      gap: 0.4rem;
      padding: 0.35rem 0.55rem;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.92);
      border: 1px solid rgba(255, 255, 255, 0.16);
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.55);
      touch-action: manipulation;
    }
    .slide-lb-pill-btn {
      width: 32px;
      height: 32px;
      border-radius: 999px;
      border: none;
      background: rgba(255, 255, 255, 0.12);
      color: #ffffff;
      font-size: 0.9rem;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .slide-lb-pill-btn:hover { background: rgba(255, 255, 255, 0.24); }
    .slide-lb-pill-btn.close-btn { background: rgba(225, 29, 72, 0.9); }
    .slide-lb-pill-btn.close-btn:hover { background: #f43f5e; }
    .spotter-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.45rem;
      margin-top: 0.5rem;
      align-items: center;
      justify-content: flex-start;
    }
    .opts { display: grid; gap: 0.45rem; margin-top: 0.55rem; }
    .opt-btn {
      width: 100%;
      text-align: left;
      direction: ltr;
      padding: 0.6rem 0.8rem;
      border-radius: 0.75rem;
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text);
      font-weight: 700;
      font-size: 0.85rem;
      cursor: pointer;
    }
    .opt-btn.selected { border-color: var(--accent); background: var(--accent-soft); }
    .opt-btn.correct { border-color: #10b981; background: rgba(16, 185, 129, 0.22); }
    .opt-btn.wrong { border-color: #f43f5e; background: var(--danger-soft); }
    .text-input, .match-select {
      width: 100%;
      padding: 0.6rem 0.8rem;
      border-radius: 0.75rem;
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text);
      font-size: 0.86rem;
      font-weight: 600;
      outline: none;
    }
    .text-input:focus, .match-select:focus { border-color: var(--accent); }
    .match-row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; align-items: center; margin-bottom: 0.4rem; }
    .q-exp {
      margin-top: 0.65rem;
      padding: 0.75rem;
      border-radius: 0.8rem;
      background: var(--surface-2);
      border: 1px solid var(--border);
      font-size: 0.83rem;
      display: none;
    }
    .q-exp.visible { display: block; }
    .ans-primary { font-weight: 800; color: var(--accent); margin-bottom: 0.3rem; }
    .ans-chips { display: flex; flex-wrap: wrap; gap: 0.3rem; margin-bottom: 0.4rem; }
    .ans-chip {
      font-size: 0.72rem;
      font-weight: 700;
      padding: 0.16rem 0.5rem;
      border-radius: 999px;
      background: var(--surface);
      border: 1px solid var(--border);
      color: var(--muted);
    }
    .exp-wrap { display: flex; flex-direction: column; gap: 0.45rem; margin-top: 0.4rem; line-height: 1.65; }
    .exp-wrap-ar { margin-top: 0.55rem; padding-top: 0.5rem; border-top: 1px solid var(--border); color: var(--muted); }
    .exp-callout {
      padding: 0.48rem 0.65rem;
      border-radius: 0.65rem;
      background: rgba(245, 158, 11, 0.11);
      border: 1px solid rgba(245, 158, 11, 0.35);
    }
    .exp-callout-title {
      font-size: 0.76rem;
      font-weight: 800;
      color: #f59e0b;
      margin-bottom: 0.15rem;
    }
    .exp-callout-body { font-size: 0.82rem; font-weight: 600; color: var(--text); }
    .exp-diag {
      padding: 0.42rem 0.65rem;
      border-radius: 0.65rem;
      background: var(--accent-soft);
      border: 1px solid rgba(16, 185, 129, 0.38);
      font-weight: 800;
      color: var(--text);
    }
    .exp-diag-lbl { color: var(--accent); margin-inline-end: 0.35rem; text-transform: uppercase; font-size: 0.75rem; }
    .exp-section-lbl { font-weight: 800; color: #38bdf8; margin-inline-end: 0.3rem; }
    .exp-ol, .exp-ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.36rem; }
    .exp-li { display: flex; align-items: flex-start; gap: 0.45rem; }
    .exp-num {
      flex-shrink: 0;
      width: 1.25rem;
      height: 1.25rem;
      margin-top: 0.12rem;
      border-radius: 0.38rem;
      background: var(--accent-soft);
      border: 1px solid rgba(16, 185, 129, 0.4);
      color: var(--accent);
      font-size: 0.72rem;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .exp-dot {
      flex-shrink: 0;
      width: 0.38rem;
      height: 0.38rem;
      margin-top: 0.55rem;
      border-radius: 999px;
      background: var(--accent);
    }
    .exp-kw {
      font-weight: 800;
      color: var(--accent);
      background: var(--accent-soft);
      padding: 0.02rem 0.28rem;
      border-radius: 0.3rem;
    }
    .exp-paren { font-weight: 700; color: #fbbf24; }
    .result-box {
      display: none;
      margin-bottom: 0.85rem;
      padding: 0.9rem;
      border-radius: 1rem;
      border: 1px solid var(--accent);
      background: var(--accent-soft);
      text-align: center;
    }
    .result-box.visible { display: block; }
    .result-actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0.5rem;
      margin-top: 1rem;
    }
    .progress-track {
      position: sticky;
      top: 47px;
      z-index: 39;
      width: 100%;
      height: 3px;
      background: var(--surface-2);
      overflow: hidden;
    }
    .progress-fill {
      height: 100%;
      width: 0%;
      background: var(--accent);
      transition: width 0.2s ease;
    }
    .exam-counter {
      font-size: 0.76rem;
      font-weight: 800;
      color: var(--text);
      background: var(--surface-2);
      border: 1px solid var(--border);
      padding: 0.24rem 0.55rem;
      border-radius: 999px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .exam-title-sub {
      font-size: 0.75rem;
      font-weight: 700;
      color: var(--muted);
      margin: 0 0 0.5rem 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    body.has-bottombar .container {
      padding-bottom: 5.2rem;
    }
    .bottombar {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      z-index: 40;
      background: var(--surface);
      border-top: 1px solid var(--border);
      padding: 0.55rem 0.75rem max(0.55rem, env(safe-area-inset-bottom));
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
    }
    .bottombar.hidden { display: none; }
    .bottombar-inner {
      width: 100%;
      max-width: 820px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
    }
    .nav-btn {
      min-width: 92px;
      padding: 0.55rem 0.9rem;
      font-size: 0.82rem;
      border-radius: 0.75rem;
    }
    .nav-btn:disabled {
      opacity: 0.38;
      cursor: not-allowed;
    }
    .bottom-mid {
      font-size: 0.75rem;
      font-weight: 700;
      color: var(--muted);
      text-align: center;
      white-space: nowrap;
    }
    .result-panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 1.15rem;
      padding: 1.35rem 1rem;
      text-align: center;
    }
    .result-score {
      font-size: 2.35rem;
      font-weight: 900;
      line-height: 1.1;
      margin: 0.25rem 0 0.35rem;
    }
    .result-badge {
      display: inline-block;
      padding: 0.25rem 0.75rem;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 800;
      margin-bottom: 0.9rem;
    }
    .result-badge.pass { background: var(--accent-soft); color: var(--accent); border: 1px solid var(--accent); }
    .result-badge.fail { background: var(--danger-soft); color: var(--danger); border: 1px solid var(--danger); }
    .result-stats {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 0.5rem;
      margin: 0.85rem 0 0.4rem;
    }
    .stat-tile {
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 0.85rem;
      padding: 0.65rem 0.4rem;
    }
    .stat-val { font-size: 1.05rem; font-weight: 900; }
    .stat-lbl { font-size: 0.7rem; color: var(--muted); font-weight: 700; margin-top: 0.1rem; }
  </style>
</head>
<body class="has-bottombar">
  <header class="topbar">
    <div style="display:flex;align-items:center;gap:0.45rem;min-width:0;">
      <span id="topCounter" class="exam-counter">1 / ${targetQuestions.length}</span>
      <div class="brand" dir="auto">${escapeHtml(titleEn)}</div>
    </div>
    <div class="controls">
      <button type="button" id="timerBadge" class="btn" title="إيقاف / استكمال المؤقت" onclick="toggleExamTimer()">⏱ ${
          timerMode === 'per_question'
            ? `${Math.floor(perQuestionSeconds / 60)}:${String(perQuestionSeconds % 60).padStart(2, '0')}`
            : timerMode === 'total' && durationMinutes > 0
              ? `${durationMinutes}:00`
              : '00:00'
        }</button>
      <button type="button" id="themeToggleBtn" class="btn btn-icon" title="تغيير المظهر" aria-label="Toggle Theme" onclick="toggleTheme()">☀️</button>
      <button type="button" id="finishTopBtn" class="btn btn-primary" onclick="handleTopPrimaryAction()">إنهاء</button>
    </div>
  </header>
  <div class="progress-track"><div id="progressFill" class="progress-fill"></div></div>

  <main class="container">
    ${titleAr && titleAr !== titleEn ? `<p class="exam-title-sub" dir="auto">${escapeHtml(titleAr)}</p>` : ''}
    <div id="examRoot"></div>
    <section id="prevAttemptsBox" class="hero" dir="rtl" style="margin-top:0.85rem;display:none;"></section>
  </main>

  <nav id="bottomBar" class="bottombar" dir="rtl">
    <div class="bottombar-inner">
      <button type="button" id="prevBtn" class="btn nav-btn" onclick="goPrevQuestion()">السابق</button>
      <div id="bottomMid" class="bottom-mid">تمت الإجابة: 0 / ${targetQuestions.length}</div>
      <button type="button" id="nextBtn" class="btn btn-primary nav-btn" onclick="goNextQuestion()">التالي</button>
    </div>
  </nav>

  <div id="termToast" class="term-toast" dir="auto"></div>

  <div id="slideLightbox" class="slide-lb">
    <div id="slideLightboxStage" class="slide-lb-stage">
      <div id="slideLightboxContent" class="slide-lb-content">
        <div class="q-img-frame" style="cursor:grab;">
          <img id="slideLightboxImg" src="" alt="Slide" draggable="false" />
          <div id="slideLightboxMasks"></div>
        </div>
      </div>
    </div>
    <div class="slide-lb-pill">
      <button type="button" id="lbToggleMasksBtn" class="slide-lb-pill-btn" style="display:none;" title="إظهار / إخفاء أسماء الأسهم" aria-label="Toggle arrow labels" onclick="toggleAllMasksInLightbox()">👁</button>
      <button type="button" class="slide-lb-pill-btn" title="حفظ الصورة" aria-label="Save image" onclick="downloadActiveSlide()">↓</button>
      <button type="button" class="slide-lb-pill-btn" title="تدوير" aria-label="Rotate" onclick="rotateSlideLightbox()">↻</button>
      <button type="button" class="slide-lb-pill-btn" title="إعادة ضبط" aria-label="Reset" onclick="resetSlideLightbox(true)">↺</button>
      <button type="button" class="slide-lb-pill-btn close-btn" title="إغلاق" aria-label="Close" onclick="closeSlideLightbox()">✕</button>
    </div>
  </div>

  <script>
    var QUESTIONS = ${embeddedQuestionsJson};
    var PASSING = ${passingPercent};
    var DURATION_MIN = ${durationMinutes};
    var TIMER_MODE = '${timerMode}';
    var PER_Q_SEC = ${perQuestionSeconds};
    var DISPLAY_MODE = '${questionDisplayMode}';
    var AUTO_ADVANCE = ${autoAdvanceOnAnswer ? 'true' : 'false'};
    var autoAdvTimer = null;
    var timerPaused = false;
    var TYPE_LABELS = {
      single_choice: 'اختيار من متعدد',
      multiple_select: 'اختيار متعدد',
      true_false: 'صح أو خطأ',
      short_answer: 'إجابة قصيرة',
      fill_blank: 'إكمال فراغ',
      matching: 'توصيل',
      image_based: 'شريحة عملية'
    };
    var responses = {};
    var revealedMasks = {};
    var graded = false;
    var attemptRecorded = false;
    var showMistakesOnly = false;
    var viewMode = 'exam';
    var EXAM_STORAGE_KEY = (function() {
      var sig = ${JSON.stringify(titleEn)} + '|' + QUESTIONS.length + '|' + QUESTIONS.map(function(q) { return q.id; }).join(',');
      var h = 2166136261;
      for (var i = 0; i < sig.length; i++) {
        h ^= sig.charCodeAt(i);
        h = (h * 16777619) >>> 0;
      }
      return 'umedt_exam_attempts_' + h.toString(16);
    })();
    function loadLocalAttempts() {
      try {
        var raw = window.localStorage ? window.localStorage.getItem(EXAM_STORAGE_KEY) : null;
        var parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch (e) { return []; }
    }
    function saveLocalAttempt(entry) {
      try {
        if (!window.localStorage) return;
        var list = loadLocalAttempts();
        list.unshift(entry);
        if (list.length > 20) list = list.slice(0, 20);
        window.localStorage.setItem(EXAM_STORAGE_KEY, JSON.stringify(list));
      } catch (e) {}
    }
    function renderLocalAttemptsBox() {
      var box = document.getElementById('prevAttemptsBox');
      if (!box) return;
      if (viewMode !== 'results') {
        box.style.display = 'none';
        return;
      }
      var list = loadLocalAttempts();
      if (!list.length) {
        box.style.display = 'none';
        return;
      }
      var html = '<h2 style="font-size:0.88rem;margin:0 0 0.45rem 0;">محاولاتك في هذا الاختبار (' + list.length + ')</h2>';
      for (var i = 0; i < list.length; i++) {
        var a = list[i];
        var num = list.length - i;
        html += '<div style="font-size:0.78rem;padding:0.4rem 0;border-top:1px solid var(--border);display:flex;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;">' +
          '<span><strong>المحاولة #' + num + '</strong> · ' + a.pct + '% (' + a.ok + '/' + a.total + ')</span>' +
          '<span style="color:var(--muted);">⏱ ' + esc(a.elapsed) + ' · ' + esc(a.date) + '</span></div>';
      }
      box.innerHTML = html;
      box.style.display = 'block';
    }
    var currentIdx = 0;
    var reviewIndices = [];
    var reviewCursor = 0;
    var totalElapsedSec = 0;
    var remainingSec = TIMER_MODE === 'per_question' ? PER_Q_SEC : (TIMER_MODE === 'total' && DURATION_MIN > 0 ? DURATION_MIN * 60 : 0);
    var termToastTimer = null;
    var cardLongPressTimer = null;
    var cardLongPressFired = false;

    function showTermToast(text) {
      var el = document.getElementById('termToast');
      if (!el) return;
      el.textContent = text;
      el.className = 'term-toast visible';
      if (termToastTimer) clearTimeout(termToastTimer);
      termToastTimer = setTimeout(function() {
        el.className = 'term-toast';
        termToastTimer = null;
      }, 2800);
    }

    function formatMaskLabel(qIdx, maskIdx) {
      var q = QUESTIONS[qIdx];
      var m = q && q.occlusionMasks ? q.occlusionMasks[maskIdx] : null;
      if (!m) return '#' + (maskIdx + 1);
      var parts = [];
      if (m.label) parts.push(m.label);
      if (m.labelAr) parts.push(m.labelAr);
      return '#' + (maskIdx + 1) + ': ' + (parts.length ? parts.join(' — ') : ('السهم #' + (maskIdx + 1)));
    }

    var cardMaskStart = null;
    var cardMaskDragged = false;
    function onCardMaskDown(ev, qIdx, maskIdx, maskId) {
      ev.stopPropagation();
      cardLongPressFired = false;
      cardMaskDragged = false;
      cardMaskStart = { x: ev.clientX || 0, y: ev.clientY || 0 };
      if (cardLongPressTimer) clearTimeout(cardLongPressTimer);
      cardLongPressTimer = setTimeout(function() {
        if (cardMaskDragged) return;
        cardLongPressFired = true;
        try { if (navigator.vibrate) navigator.vibrate(18); } catch(e) {}
        toggleSingleMask(qIdx, maskId);
        showTermToast(formatMaskLabel(qIdx, maskIdx));
      }, 450);
    }
    function onCardMaskMove(ev) {
      if (!cardMaskStart) return;
      var dist = Math.hypot((ev.clientX || 0) - cardMaskStart.x, (ev.clientY || 0) - cardMaskStart.y);
      if (dist > 9) {
        cardMaskDragged = true;
        if (cardLongPressTimer) { clearTimeout(cardLongPressTimer); cardLongPressTimer = null; }
      }
    }
    function onCardMaskUp(ev) {
      if (ev) ev.stopPropagation();
      cardMaskStart = null;
      if (cardLongPressTimer) { clearTimeout(cardLongPressTimer); cardLongPressTimer = null; }
    }
    function onCardMaskClick(ev) {
      ev.stopPropagation();
      cardLongPressFired = false;
      cardMaskDragged = false;
    }
    function onCardMaskContext(ev, qIdx, maskIdx, maskId) {
      ev.preventDefault();
      ev.stopPropagation();
      toggleSingleMask(qIdx, maskId);
      showTermToast(formatMaskLabel(qIdx, maskIdx));
    }

    function toggleSingleMask(qIdx, maskId) {
      var q = QUESTIONS[qIdx];
      if (!q) return;
      var cur = revealedMasks[q.id] || [];
      var idx = cur.indexOf(maskId);
      revealedMasks[q.id] = idx !== -1 ? cur.filter(function(id) { return id !== maskId; }) : cur.concat([maskId]);
      updateSlideMasksOnly(qIdx);
      if (lbState.qIdx === qIdx) renderLightboxMasks();
    }

    function toggleAllMasks(qIdx) {
      var q = QUESTIONS[qIdx];
      if (!q || !q.occlusionMasks || !q.occlusionMasks.length) return;
      var cur = revealedMasks[q.id] || [];
      if (cur.length >= q.occlusionMasks.length) {
        revealedMasks[q.id] = [];
      } else {
        revealedMasks[q.id] = q.occlusionMasks.map(function(m) { return m.id; });
      }
      updateSlideMasksOnly(qIdx);
      if (lbState.qIdx === qIdx) renderLightboxMasks();
    }

    function revealAllMasksForQId(qId) {
      var qIdx = findQIndex(qId);
      if (qIdx < 0) return;
      var q = QUESTIONS[qIdx];
      if (!q || !q.occlusionMasks || !q.occlusionMasks.length) return;
      revealedMasks[q.id] = q.occlusionMasks.map(function(m) { return m.id; });
      updateSlideMasksOnly(qIdx);
      if (lbState.qIdx === qIdx) renderLightboxMasks();
    }

    function buildMasksOverlayHtml(qIdx, isLightbox) {
      var q = QUESTIONS[qIdx];
      if (!q || !q.occlusionMasks || !q.occlusionMasks.length) return '';
      var cur = revealedMasks[q.id] || [];
      var targets = q.slideQuestionKind === 'conceptual' ? [] : (q.targetMaskIds || []);
      var out = '';
      for (var mIdx = 0; mIdx < q.occlusionMasks.length; mIdx++) {
        var m = q.occlusionMasks[mIdx];
        var isRev = cur.indexOf(m.id) !== -1;
        var isTarget = targets.indexOf(m.id) !== -1;
        var cls = 'occ-mask' + (isTarget ? ' is-target' : '') + (isRev ? ' revealed' : '');
        var badgeHtml = isRev ? '' : '<span class="occ-badge">' + (mIdx + 1) + '</span>';
        var rotCss = (m.angle && Math.abs(m.angle) >= 0.5) ? ('transform:rotate(' + m.angle + 'deg);transform-origin:center center;') : '';
        if (isLightbox) {
          out += '<button type="button" data-lb-mask-id="' + esc(m.id) + '" data-lb-mask-idx="' + mIdx + '" class="' + cls + '" style="left:' + m.x + '%;top:' + m.y + '%;width:' + m.w + '%;height:' + m.h + '%;' + rotCss + '" onclick="event.stopPropagation();" oncontextmenu="onCardMaskContext(event,' + qIdx + ',' + mIdx + ',\\'' + esc(m.id) + '\\')">' + badgeHtml + '</button>';
        } else {
          out += '<button type="button" class="' + cls + '" style="left:' + m.x + '%;top:' + m.y + '%;width:' + m.w + '%;height:' + m.h + '%;' + rotCss + '" onpointerdown="onCardMaskDown(event,' + qIdx + ',' + mIdx + ',\\'' + esc(m.id) + '\\')" onpointermove="onCardMaskMove(event)" onpointerup="onCardMaskUp(event)" onpointerleave="onCardMaskUp()" onpointercancel="onCardMaskUp()" oncontextmenu="onCardMaskContext(event,' + qIdx + ',' + mIdx + ',\\'' + esc(m.id) + '\\')" onclick="onCardMaskClick(event)">' + badgeHtml + '</button>';
        }
      }
      return out;
    }

    function updateSlideMasksOnly(qIdx) {
      var q = QUESTIONS[qIdx];
      if (!q) return;
      var layer = document.getElementById('qmasks-' + qIdx);
      if (layer) layer.innerHTML = buildMasksOverlayHtml(qIdx, false);
      var eyeBtn = document.getElementById('qeye-' + qIdx);
      if (eyeBtn && q.occlusionMasks && q.occlusionMasks.length) {
        var cur = revealedMasks[q.id] || [];
        var allShown = cur.length >= q.occlusionMasks.length;
        eyeBtn.className = 'slide-mini-btn' + (allShown ? ' active' : '');
        eyeBtn.innerHTML = (allShown ? '🙈' : '👁') + ' <span>' + cur.length + '/' + q.occlusionMasks.length + '</span>';
      }
    }

    function esc(s) {
      return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    function escRegex(s) {
      return String(s || '').replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
    }

    function highlightInlineHtml(rawText, highlightTerms) {
      var safe = esc(rawText);
      var cleanTerms = [];
      var seen = {};
      for (var i = 0; i < (highlightTerms || []).length; i++) {
        var t = String(highlightTerms[i] || '').trim();
        if (t.length >= 4 && t.length <= 80 && !seen[t.toLowerCase()]) {
          seen[t.toLowerCase()] = true;
          cleanTerms.push(esc(t));
        }
      }
      cleanTerms.sort(function(a, b) { return b.length - a.length; });
      var parts = ['(\\\\*\\\\*[^*]+\\\\*\\\\*)', '(\\\\([^()]{3,60}\\\\))'];
      if (cleanTerms.length) parts.push('(' + cleanTerms.map(function(t) { var e = escRegex(t); return /^[A-Za-z0-9]/.test(t) && /[A-Za-z0-9]$/.test(t) ? ('\\\\b' + e + '\\\\b') : e; }).join('|') + ')');
      var re = new RegExp(parts.join('|'), 'gi');
      return safe.replace(re, function(m) {
        if (m.indexOf('**') === 0 && m.slice(-2) === '**') {
          return '<strong class="exp-kw">' + m.slice(2, -2) + '</strong>';
        }
        if (m.charAt(0) === '(' && m.charAt(m.length - 1) === ')') {
          return '<span class="exp-paren">' + m + '</span>';
        }
        return '<span class="exp-kw">' + m + '</span>';
      });
    }

    function formatStructuredExplanationHtml(rawText, dir, highlightTerms, isAr, primaryAnswer) {
      var cleaned = String(rawText || '').replace(/\\r\\n/g, '\\n').trim();
      if (!cleaned) return '';
      var out = [];
      var bottomCalloutHtml = '';
      var working = cleaned;

      var starM = working.match(/^★\\s*([^:\\n]+:)\\s*([\\s\\S]*)$/);
      if (starM) {
        var badge = starM[1].replace(/:$/, '').trim();
        var rest = starM[2].trim();
        var splitIdx = rest.search(/\\n|\\b(?:Description|Microscopic|Gross|Key [Ff]eatures|Diagnosis|Pathogenesis|Clinical)\\s*(?:—|:)|(?:^|\\s)1\\.\\s+/);
        var callBody = '';
        if (splitIdx > 0) {
          callBody = rest.slice(0, splitIdx).trim();
          working = rest.slice(splitIdx).trim();
        } else if (splitIdx === 0) {
          working = rest;
        } else {
          callBody = rest;
          working = '';
        }
        bottomCalloutHtml = '<div class="exp-callout"><div class="exp-callout-title">★ ' + esc(badge) + '</div>' + (callBody ? '<div class="exp-callout-body">' + highlightInlineHtml(callBody, highlightTerms) + '</div>' : '') + '</div>';
      }

      var trailingDiag = null;
      if (working) {
        var diagM = working.match(/([\\s\\S]*?)(?:\\s+|\\n|^)(Diagnosis|التشخيص)\\s*:\\s*([^\\n]+)$/i);
        if (diagM && diagM[3].trim()) {
          working = diagM[1].trim();
          trailingDiag = { label: diagM[2].trim(), body: diagM[3].trim() };
        }
      }

      function pushLineHtml(line) {
        var c = line.trim();
        if (!c) return;
        var enH = c.match(/^(Description|Microscopic(?: picture| features)?|Gross(?: picture| features)?|Key [Ff]eatures|Pathogenesis|Mechanism|Clinical(?: presentation| features)?|Differentials?|Differential diagnosis|Treatment|Management|Complications?|Pearl|Note|Summary)\\s*(?:—|:|-)\\s*([\\s\\S]*)$/);
        if (enH) {
          out.push('<div><span class="exp-section-lbl">' + esc(enH[1]) + ':</span>' + highlightInlineHtml(enH[2], highlightTerms) + '</div>');
          return;
        }
        var arH = c.match(/^(التشخيص|الوصف|السمات المجهرية|السمات العيانية|السمات الرئيسية|الآلية|العلاج|ملاحظة|التفريق التشخيصي)\\s*:\\s*([\\s\\S]*)$/);
        if (arH) {
          out.push('<div><span class="exp-section-lbl">' + esc(arH[1]) + ':</span>' + highlightInlineHtml(arH[2], highlightTerms) + '</div>');
          return;
        }
        out.push('<div>' + highlightInlineHtml(c, highlightTerms) + '</div>');
      }

      if (working) {
        var lines = working.split(/\\n+/);
        var openListType = '';
        var listHtml = '';
        function flushList() {
          if (!openListType) return;
          out.push('<' + openListType + ' class="' + (openListType === 'ol' ? 'exp-ol' : 'exp-ul') + '">' + listHtml + '</' + openListType + '>');
          openListType = '';
          listHtml = '';
        }
        for (var li = 0; li < lines.length; li++) {
          var line = lines[li].trim();
          if (!line) continue;
          if (/(?:^|[:—\\s])1\\.\\s+/.test(line) && /\\s2\\.\\s+/.test(line)) {
            flushList();
            var firstIdx = line.search(/(?:^|[:—\\s])1\\.\\s+/);
            var prefix = line.slice(0, firstIdx).trim();
            var listPart = line.slice(firstIdx).trim();
            if (prefix) pushLineHtml(prefix);
            var itemRe = /(?:^|\\s)(\\d{1,2})\\.\\s+([\\s\\S]*?)(?=(?:\\s+\\d{1,2}\\.\\s+)|$)/g;
            var im;
            var itemsStr = '';
            while ((im = itemRe.exec(listPart)) !== null) {
              var itxt = im[2].trim();
              if (itxt) {
                itemsStr += '<li class="exp-li"><span class="exp-num">' + esc(im[1]) + '</span><span>' + highlightInlineHtml(itxt, highlightTerms) + '</span></li>';
              }
            }
            if (itemsStr) {
              out.push('<ol class="exp-ol">' + itemsStr + '</ol>');
              continue;
            }
          }
          if (/^(?:[•●▪▸‣\\-*])\\s+/.test(line)) {
            if (openListType && openListType !== 'ul') flushList();
            openListType = 'ul';
            var bTxt = line.replace(/^(?:[•●▪▸‣\\-*])\\s+/, '').trim();
            listHtml += '<li class="exp-li"><span class="exp-dot"></span><span>' + highlightInlineHtml(bTxt, highlightTerms) + '</span></li>';
            continue;
          }
          var sNum = line.match(/^(\\d{1,2})[.)]\\s+(.+)$/);
          if (sNum) {
            if (openListType && openListType !== 'ol') flushList();
            openListType = 'ol';
            listHtml += '<li class="exp-li"><span class="exp-num">' + esc(sNum[1]) + '</span><span>' + highlightInlineHtml(sNum[2].trim(), highlightTerms) + '</span></li>';
            continue;
          }
          flushList();
          pushLineHtml(line);
        }
        flushList();
      }

      if (trailingDiag) {
        var normP = String(primaryAnswer || '').trim().toLowerCase();
        var normD = String(trailingDiag.body || '').trim().toLowerCase();
        if (!normP || normD !== normP) {
          out.push('<div class="exp-diag"><span class="exp-diag-lbl">' + esc(trailingDiag.label) + ':</span>' + esc(trailingDiag.body) + '</div>');
        }
      }
      if (bottomCalloutHtml) {
        out.push(bottomCalloutHtml);
      }
      return '<div class="exp-wrap' + (isAr ? ' exp-wrap-ar' : '') + '" dir="' + dir + '">' + out.join('') + '</div>';
    }

    function toggleTheme() {
      var h = document.documentElement;
      var next = h.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      h.setAttribute('data-theme', next);
      var btn = document.getElementById('themeToggleBtn');
      if (btn) btn.textContent = next === 'dark' ? '☀️' : '🌙';
    }

    /* Automatic Gesture Lightbox (Pinch-to-Zoom + Double-Tap + Pan + Wheel + Bottom Mini Pill) */
    var lbState = { scale: 1, x: 0, y: 0, rotate: 0, activeSrc: '', qIdx: -1 };
    var lbPinch = null;
    var lbPan = null;
    var lbLastTap = { time: 0, x: 0, y: 0 };
    var lbBounds = { cx: 0, cy: 0, w: 360, h: 640 };
    var lbLongPressTimer = null;
    var lbTapCandidate = null;

    function renderLightboxMasks() {
      var container = document.getElementById('slideLightboxMasks');
      var btn = document.getElementById('lbToggleMasksBtn');
      if (!container) return;
      if (lbState.qIdx < 0) {
        container.innerHTML = '';
        if (btn) btn.style.display = 'none';
        return;
      }
      var q = QUESTIONS[lbState.qIdx];
      var masks = q && q.occlusionMasks ? q.occlusionMasks : [];
      container.innerHTML = buildMasksOverlayHtml(lbState.qIdx, true);
      if (btn) {
        if (masks.length > 0) {
          var cur = revealedMasks[q.id] || [];
          var allShown = cur.length >= masks.length;
          btn.style.display = 'inline-flex';
          btn.textContent = allShown ? '🙈' : '👁';
          btn.style.background = allShown ? '#059669' : 'rgba(255,255,255,0.12)';
        } else {
          btn.style.display = 'none';
        }
      }
    }

    function toggleAllMasksInLightbox() {
      if (lbState.qIdx >= 0) toggleAllMasks(lbState.qIdx);
    }

    function refreshLbBounds() {
      var st = document.getElementById('slideLightboxStage');
      if (!st) return;
      var r = st.getBoundingClientRect();
      lbBounds = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: r.width || window.innerWidth, h: r.height || window.innerHeight };
    }
    function clampLbPan(nx, ny, sc) {
      if (sc <= 1) return { x: 0, y: 0 };
      var maxX = (lbBounds.w * (sc - 1)) / 2 + Math.min(48, (sc - 1) * 48);
      var maxY = (lbBounds.h * (sc - 1)) / 2 + Math.min(48, (sc - 1) * 48);
      return { x: Math.min(maxX, Math.max(-maxX, nx)), y: Math.min(maxY, Math.max(-maxY, ny)) };
    }
    function applyLbTransform(smooth) {
      var el = document.getElementById('slideLightboxContent');
      if (!el) return;
      el.style.transition = smooth ? 'transform 190ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
      el.style.transform = 'translate3d(' + lbState.x.toFixed(2) + 'px,' + lbState.y.toFixed(2) + 'px,0) scale(' + lbState.scale.toFixed(4) + ') rotate(' + lbState.rotate + 'deg)';
    }
    function resetSlideLightbox(smooth) {
      lbState.scale = 1; lbState.x = 0; lbState.y = 0; lbState.rotate = 0;
      applyLbTransform(!!smooth);
    }
    function rotateSlideLightbox() {
      lbState.rotate = (lbState.rotate + 90) % 360;
      applyLbTransform(true);
    }
    function downloadActiveSlide() {
      if (!lbState.activeSrc) return;
      var a = document.createElement('a');
      a.href = lbState.activeSrc;
      a.download = 'UMEDT_Slide.png';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
    function openSlideLightbox(qIdx) {
      var q = QUESTIONS[qIdx];
      if (!q || !q.imageUrl) return;
      lbState = { scale: 1, x: 0, y: 0, rotate: 0, activeSrc: q.imageUrl, qIdx: qIdx };
      lbPinch = null; lbPan = null; lbTapCandidate = null;
      var imgEl = document.getElementById('slideLightboxImg');
      imgEl.src = q.imageUrl;
      renderLightboxMasks();
      document.getElementById('slideLightbox').className = 'slide-lb open';
      document.body.style.overflow = 'hidden';
      refreshLbBounds();
      applyLbTransform(false);
    }
    function closeSlideLightbox() {
      document.getElementById('slideLightbox').className = 'slide-lb';
      document.body.style.overflow = '';
    }

    (function initLightboxGestures() {
      var stage = document.getElementById('slideLightboxStage');
      if (!stage) return;
      window.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') closeSlideLightbox();
      });
      stage.addEventListener('wheel', function(e) {
        e.preventDefault();
        var delta = e.deltaY < 0 ? 1.18 : 0.85;
        var next = Math.min(6, Math.max(1, lbState.scale * delta));
        lbState.scale = next;
        if (next <= 1.01) { lbState.x = 0; lbState.y = 0; }
        applyLbTransform(false);
      }, { passive: false });
      stage.addEventListener('touchstart', function(e) {
        refreshLbBounds();
        var el = document.getElementById('slideLightboxContent');
        if (el) el.style.transition = 'none';
        if (lbLongPressTimer) { clearTimeout(lbLongPressTimer); lbLongPressTimer = null; }
        lbTapCandidate = null;
        if (e.touches.length === 2) {
          e.preventDefault();
          var t0 = e.touches[0], t1 = e.touches[1];
          lbPinch = {
            dist: Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)),
            scale: lbState.scale, x: lbState.x, y: lbState.y,
            midX: (t0.clientX + t1.clientX) / 2 - lbBounds.cx,
            midY: (t0.clientY + t1.clientY) / 2 - lbBounds.cy
          };
          lbPan = null;
          lbLastTap = { time: 0, x: 0, y: 0 };
        } else if (e.touches.length === 1) {
          e.preventDefault();
          var t = e.touches[0], now = Date.now();
          var hitMask = e.target && e.target.closest ? e.target.closest('[data-lb-mask-id]') : null;
          if (hitMask && lbState.qIdx >= 0) {
            var mId = hitMask.getAttribute('data-lb-mask-id') || '';
            var mIdx = Number(hitMask.getAttribute('data-lb-mask-idx') || '0');
            lbTapCandidate = { maskId: mId, maskIdx: mIdx, x: t.clientX, y: t.clientY, firedLong: false };
            lbLongPressTimer = setTimeout(function() {
              if (!lbTapCandidate || lbTapCandidate.maskId !== mId) return;
              lbTapCandidate.firedLong = true;
              try { if (navigator.vibrate) navigator.vibrate(18); } catch(e) {}
              toggleSingleMask(lbState.qIdx, mId);
              showTermToast(formatMaskLabel(lbState.qIdx, mIdx));
            }, 450);
          }
          var distTap = Math.hypot(t.clientX - lbLastTap.x, t.clientY - lbLastTap.y);
          if (now - lbLastTap.time < 280 && distTap < 44) {
            lbLastTap = { time: 0, x: 0, y: 0 };
            if (lbState.scale > 1.15) {
              lbState.scale = 1; lbState.x = 0; lbState.y = 0;
            } else {
              var target = 2.5;
              var c = clampLbPan(-(t.clientX - lbBounds.cx) * (target - 1) * 0.55, -(t.clientY - lbBounds.cy) * (target - 1) * 0.55, target);
              lbState.scale = target; lbState.x = c.x; lbState.y = c.y;
            }
            applyLbTransform(true);
            lbPan = null;
          } else {
            lbLastTap = { time: now, x: t.clientX, y: t.clientY };
            lbPan = { x: t.clientX, y: t.clientY, startX: lbState.x, startY: lbState.y };
          }
        }
      }, { passive: false });
      stage.addEventListener('touchmove', function(e) {
        e.preventDefault();
        if (e.touches.length === 2 && lbPinch) {
          var t0 = e.touches[0], t1 = e.touches[1];
          var d = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
          var next = Math.min(6, Math.max(0.88, lbPinch.scale * (d / lbPinch.dist)));
          var ratio = next / lbPinch.scale;
          var cmx = (t0.clientX + t1.clientX) / 2 - lbBounds.cx;
          var cmy = (t0.clientY + t1.clientY) / 2 - lbBounds.cy;
          var rawX = cmx - (lbPinch.midX - lbPinch.x) * ratio;
          var rawY = cmy - (lbPinch.midY - lbPinch.y) * ratio;
          var c = next > 1 ? clampLbPan(rawX, rawY, next) : { x: 0, y: 0 };
          lbState.scale = next; lbState.x = c.x; lbState.y = c.y;
          applyLbTransform(false);
        } else if (e.touches.length === 1 && lbPan) {
          var t = e.touches[0];
          if (lbTapCandidate && Math.hypot(t.clientX - lbTapCandidate.x, t.clientY - lbTapCandidate.y) > 9) {
            if (lbLongPressTimer) { clearTimeout(lbLongPressTimer); lbLongPressTimer = null; }
            lbTapCandidate = null;
          }
          if (lbState.scale <= 1.01) return;
          var c = clampLbPan(lbPan.startX + (t.clientX - lbPan.x), lbPan.startY + (t.clientY - lbPan.y), lbState.scale);
          lbState.x = c.x; lbState.y = c.y;
          applyLbTransform(false);
        }
      }, { passive: false });
      stage.addEventListener('touchend', function(e) {
        if (e.touches.length < 2) lbPinch = null;
        if (e.touches.length === 1) {
          var t = e.touches[0];
          lbPan = { x: t.clientX, y: t.clientY, startX: lbState.x, startY: lbState.y };
        } else if (e.touches.length === 0) {
          if (lbLongPressTimer) { clearTimeout(lbLongPressTimer); lbLongPressTimer = null; }
          lbTapCandidate = null;
          lbPan = null;
          if (lbState.scale <= 1.03) {
            lbState.scale = 1; lbState.x = 0; lbState.y = 0;
            applyLbTransform(true);
          } else {
            var c = clampLbPan(lbState.x, lbState.y, lbState.scale);
            if (c.x !== lbState.x || c.y !== lbState.y) {
              lbState.x = c.x; lbState.y = c.y;
              applyLbTransform(true);
            }
          }
        }
      }, { passive: false });
    })();

    function isSpotterQ(q) {
      return q.type === 'fill_blank' || q.type === 'short_answer' || (q.type === 'image_based' && (!q.options || q.options.length < 2));
    }

    function isPendingSelfGrade(q, resp) {
      return isSpotterQ(q) && resp.revealed && typeof resp.selfCorrect !== 'boolean' && !(resp.text && resp.text.trim());
    }

    function normMedText(s) {
      return String(s || '')
        .trim()
        .toLowerCase()
        .replace(/[\\u064B-\\u065F\\u0670\\u0640]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/[.,;:!?'"()\\[\\]{}\\-_\\/\\\\،؛؟]+/g, ' ')
        .replace(/\\s+/g, ' ')
        .trim();
    }
    function lev1Match(a, b) {
      if (a === b) return true;
      if (b.length >= 3 && a.indexOf(b) !== -1) return true;
      if (b.length < 6 || Math.abs(a.length - b.length) > 1) return false;
      var m = a.length, n = b.length, prev = [], curr = [], i, j;
      for (j = 0; j <= n; j++) prev[j] = j;
      for (i = 1; i <= m; i++) {
        curr[0] = i;
        for (j = 1; j <= n; j++) {
          var cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
          curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
        }
        for (j = 0; j <= n; j++) prev[j] = curr[j];
      }
      return prev[n] <= 1;
    }
    function evaluateQ(q, resp) {
      resp = resp || {};
      if (isSpotterQ(q)) {
        if (typeof resp.selfCorrect === 'boolean') return resp.selfCorrect;
        var val = normMedText(resp.text || '');
        if (!val) return false;
        return (q.acceptableAnswers || []).some(function(a) {
          var acc = normMedText(a);
          return acc ? lev1Match(val, acc) : false;
        });
      }
      if (q.type === 'matching') {
        var map = resp.match || {};
        var pairs = q.matchingPairs || [];
        return pairs.length > 0 && pairs.every(function(p) { return (map[p.id] || '') === p.rightEn; });
      }
      var picked = (resp.keys || []).slice().sort();
      var truth = (q.correctOptionKeys || []).slice().sort();
      return picked.length > 0 && picked.length === truth.length && picked.every(function(k, i) { return k === truth[i]; });
    }

    function findQIndex(qId) {
      for (var i = 0; i < QUESTIONS.length; i++) {
        if (QUESTIONS[i].id === qId) return i;
      }
      return -1;
    }

    function scheduleHtmlAutoAdvance(delayMs) {
      if (!AUTO_ADVANCE || DISPLAY_MODE !== 'single' || viewMode !== 'exam' || graded) return;
      if (autoAdvTimer) clearTimeout(autoAdvTimer);
      autoAdvTimer = setTimeout(function() {
        autoAdvTimer = null;
        if (viewMode === 'exam' && !graded && currentIdx < QUESTIONS.length - 1) {
          goNextQuestion();
        }
      }, delayMs);
    }

    function setSelfGrade(qId, isCorrect) {
      if (!responses[qId]) responses[qId] = {};
      responses[qId].selfCorrect = isCorrect;
      responses[qId].revealed = true;
      updateQuestionCard(findQIndex(qId));
      updateProgress();
      scheduleHtmlAutoAdvance(600);
    }

    function selectOpt(qId, key, isMulti) {
      if (!responses[qId]) responses[qId] = { keys: [] };
      var cur = responses[qId].keys || [];
      if (isMulti) {
        responses[qId].keys = cur.indexOf(key) !== -1 ? cur.filter(function(k) { return k !== key; }) : cur.concat([key]);
      } else {
        responses[qId].keys = [key];
        responses[qId].revealed = true;
      }
      updateQuestionCard(findQIndex(qId));
      updateProgress();
      if (!isMulti) scheduleHtmlAutoAdvance(950);
    }

    function revealMulti(qId) {
      if (!responses[qId]) responses[qId] = { keys: [] };
      responses[qId].revealed = true;
      revealAllMasksForQId(qId);
      updateQuestionCard(findQIndex(qId));
      updateProgress();
    }

    function setTextResp(qId, val) {
      if (!responses[qId]) responses[qId] = {};
      responses[qId].text = val;
      updateProgress();
    }

    function setMatchResp(qId, pairId, val) {
      if (!responses[qId]) responses[qId] = { match: {} };
      if (!responses[qId].match) responses[qId].match = {};
      responses[qId].match[pairId] = val;
      updateProgress();
    }

    function countAnswered() {
      var answered = 0;
      for (var i = 0; i < QUESTIONS.length; i++) {
        var r = responses[QUESTIONS[i].id];
        if (r && ((r.keys && r.keys.length) || (r.text && r.text.trim()) || (r.match && Object.keys(r.match).length) || typeof r.selfCorrect === 'boolean')) answered++;
      }
      return answered;
    }

    function formatClock(totalSec) {
      var sec = Math.max(0, totalSec | 0);
      var m = Math.floor(sec / 60);
      var s = sec % 60;
      return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
    }

    function updateProgress() {
      var total = QUESTIONS.length;
      var counterEl = document.getElementById('topCounter');
      var fillEl = document.getElementById('progressFill');
      var midEl = document.getElementById('bottomMid');
      var prevBtn = document.getElementById('prevBtn');
      var nextBtn = document.getElementById('nextBtn');
      var finishTopBtn = document.getElementById('finishTopBtn');
      var bottomBar = document.getElementById('bottomBar');
      var prevAttemptsBox = document.getElementById('prevAttemptsBox');

      if (viewMode === 'results') {
        if (counterEl) counterEl.textContent = 'النتيجة';
        if (fillEl) fillEl.style.width = '100%';
        if (bottomBar) bottomBar.className = 'bottombar hidden';
        document.body.className = '';
        if (finishTopBtn) finishTopBtn.style.display = 'none';
        renderLocalAttemptsBox();
        return;
      }

      if (prevAttemptsBox) prevAttemptsBox.style.display = 'none';
      if (bottomBar) bottomBar.className = 'bottombar';
      document.body.className = 'has-bottombar';

      if (viewMode === 'review') {
        var rTotal = reviewIndices.length || 1;
        var pos = reviewCursor + 1;
        if (counterEl) counterEl.textContent = 'مراجعة ' + pos + ' / ' + rTotal;
        if (fillEl) fillEl.style.width = Math.round((pos / rTotal) * 100) + '%';
        if (midEl) midEl.textContent = (showMistakesOnly ? 'الأخطاء: ' : 'مراجعة: ') + pos + ' / ' + rTotal;
        if (prevBtn) prevBtn.disabled = reviewCursor <= 0;
        if (nextBtn) {
          var isLastRev = reviewCursor >= rTotal - 1;
          nextBtn.textContent = isLastRev ? 'النتيجة' : 'التالي';
        }
        if (finishTopBtn) {
          finishTopBtn.style.display = '';
          finishTopBtn.textContent = 'النتيجة';
        }
        return;
      }

      var cur = Math.min(currentIdx, Math.max(0, total - 1));
      var answered = countAnswered();
      if (counterEl) counterEl.textContent = (total ? (cur + 1) : 0) + ' / ' + total;
      if (fillEl) fillEl.style.width = (total ? Math.round(((cur + 1) / total) * 100) : 0) + '%';
      if (midEl) midEl.textContent = 'تمت الإجابة: ' + answered + ' / ' + total;
      if (DISPLAY_MODE === 'all') {
        if (counterEl) counterEl.textContent = answered + ' / ' + total;
        if (fillEl) fillEl.style.width = (total ? Math.round((answered / total) * 100) : 0) + '%';
        if (prevBtn) prevBtn.style.display = 'none';
        if (nextBtn) {
          nextBtn.style.display = '';
          nextBtn.textContent = 'إنهاء وتصحيح';
          nextBtn.onclick = function() { gradeAllExam(); };
        }
      } else {
        if (prevBtn) {
          prevBtn.style.display = '';
          prevBtn.disabled = cur <= 0;
        }
        if (nextBtn) {
          nextBtn.style.display = '';
          var isLast = cur >= total - 1;
          nextBtn.textContent = isLast ? 'إنهاء وتصحيح' : 'التالي';
          nextBtn.onclick = function() { goNextQuestion(); };
        }
      }
      if (finishTopBtn) {
        finishTopBtn.style.display = '';
        finishTopBtn.textContent = 'إنهاء';
      }
    }

    function handleTopPrimaryAction() {
      if (viewMode === 'review') {
        showResultsScreen();
      } else {
        gradeAllExam();
      }
    }

    function goPrevQuestion() {
      if (autoAdvTimer) { clearTimeout(autoAdvTimer); autoAdvTimer = null; }
      if (viewMode === 'review') {
        if (reviewCursor > 0) {
          reviewCursor--;
          renderAll();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return;
      }
      if (currentIdx > 0) {
        currentIdx--;
        if (TIMER_MODE === 'per_question') {
          remainingSec = PER_Q_SEC;
          renderTimerBadge();
        }
        renderAll();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }

    function goNextQuestion() {
      if (autoAdvTimer) { clearTimeout(autoAdvTimer); autoAdvTimer = null; }
      if (viewMode === 'review') {
        if (reviewCursor < reviewIndices.length - 1) {
          reviewCursor++;
          renderAll();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          showResultsScreen();
        }
        return;
      }
      if (currentIdx < QUESTIONS.length - 1) {
        currentIdx++;
        if (TIMER_MODE === 'per_question') {
          remainingSec = PER_Q_SEC;
          renderTimerBadge();
        }
        renderAll();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        gradeAllExam();
      }
    }

    function startReview(mistakesOnly) {
      showMistakesOnly = !!mistakesOnly;
      reviewIndices = [];
      for (var i = 0; i < QUESTIONS.length; i++) {
        var isOk = evaluateQ(QUESTIONS[i], responses[QUESTIONS[i].id]);
        if (!showMistakesOnly || !isOk) reviewIndices.push(i);
      }
      if (!reviewIndices.length) {
        showTermToast('لا توجد أخطاء للمراجعة');
        return;
      }
      reviewCursor = 0;
      viewMode = 'review';
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function showResultsScreen() {
      viewMode = 'results';
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function gradeAllExam() {
      graded = true;
      showMistakesOnly = false;
      if (!attemptRecorded && QUESTIONS.length > 0) {
        attemptRecorded = true;
        var okNow = 0;
        for (var i = 0; i < QUESTIONS.length; i++) {
          if (evaluateQ(QUESTIONS[i], responses[QUESTIONS[i].id])) okNow++;
        }
        var pctNow = Math.round((okNow / QUESTIONS.length) * 100);
        var d = new Date();
        var dateStr = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        saveLocalAttempt({
          pct: pctNow,
          ok: okNow,
          total: QUESTIONS.length,
          elapsed: formatClock(totalElapsedSec),
          date: dateStr
        });
      }
      viewMode = 'results';
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function resetExam() {
      responses = {};
      revealedMasks = {};
      graded = false;
      attemptRecorded = false;
      showMistakesOnly = false;
      viewMode = 'exam';
      currentIdx = 0;
      reviewIndices = [];
      reviewCursor = 0;
      totalElapsedSec = 0;
      timerPaused = false;
      remainingSec = TIMER_MODE === 'per_question' ? PER_Q_SEC : (TIMER_MODE === 'total' && DURATION_MIN > 0 ? DURATION_MIN * 60 : 0);
      renderTimerBadge();
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function buildQuestionInteractionHtml(q, i) {
      var resp = responses[q.id] || {};
      var isMulti = q.type === 'multiple_select';
      var showExp = graded || resp.revealed;
      var pendingSelf = !graded && isPendingSelfGrade(q, resp);
      var isOk = evaluateQ(q, resp);
      var html = '';

      if (isSpotterQ(q)) {
        html += '<input class="text-input" dir="auto" placeholder="اكتب إجابتك أو اضغط إظهار الحل..." value="' + esc(resp.text || '') + '" oninput="setTextResp(\\'' + esc(q.id) + '\\', this.value)" />';
        html += '<div class="spotter-actions" dir="ltr">';
        if (!showExp) {
          html += '<button type="button" class="btn btn-primary" onclick="revealMulti(\\'' + esc(q.id) + '\\')">إظهار الحل / Reveal Answer</button>';
        } else {
          html += '<span style="font-size:0.76rem;color:var(--muted);font-weight:700;">Self-Grade:</span>';
          html += '<button type="button" class="btn" style="' + (resp.selfCorrect === true ? 'background:#10b981;color:#fff;border-color:#10b981;' : '') + '" onclick="setSelfGrade(\\'' + esc(q.id) + '\\', true)">✓ Correct</button>';
          html += '<button type="button" class="btn" style="' + (resp.selfCorrect === false ? 'background:#f43f5e;color:#fff;border-color:#f43f5e;' : '') + '" onclick="setSelfGrade(\\'' + esc(q.id) + '\\', false)">✕ Incorrect</button>';
        }
        html += '</div>';
      } else if (q.type === 'matching') {
        var rights = (q.matchingPairs || []).map(function(p) { return p.rightEn; });
        for (var pIdx = 0; pIdx < (q.matchingPairs || []).length; pIdx++) {
          var pair = q.matchingPairs[pIdx];
          var pickedRight = (resp.match || {})[pair.id] || '';
          html += '<div class="match-row" dir="ltr"><span>' + esc(pair.leftEn) + '</span><select class="match-select" onchange="setMatchResp(\\'' + esc(q.id) + '\\', \\'' + esc(pair.id) + '\\', this.value)"><option value="">-- Select --</option>';
          for (var rIdx = 0; rIdx < rights.length; rIdx++) {
            html += '<option value="' + esc(rights[rIdx]) + '"' + (pickedRight === rights[rIdx] ? ' selected' : '') + '>' + esc(rights[rIdx]) + '</option>';
          }
          html += '</select></div>';
        }
        if (!showExp) {
          html += '<button type="button" class="btn" style="margin-top:0.45rem;" onclick="revealMulti(\\'' + esc(q.id) + '\\')">Check Matches</button>';
        }
      } else {
        html += '<div class="opts">';
        for (var oIdx = 0; oIdx < (q.options || []).length; oIdx++) {
          var opt = q.options[oIdx];
          var picked = (resp.keys || []).indexOf(opt.key) !== -1;
          var truth = (q.correctOptionKeys || []).indexOf(opt.key) !== -1;
          var cls = 'opt-btn';
          if (showExp) {
            if (truth) cls += ' correct';
            else if (picked) cls += ' wrong';
          } else if (picked) {
            cls += ' selected';
          }
          html += '<button type="button" dir="auto" style="text-align:start;" class="' + cls + '" onclick="selectOpt(\\'' + esc(q.id) + '\\', \\'' + esc(opt.key) + '\\', ' + (isMulti ? 'true' : 'false') + ')"><strong>' + esc(opt.key) + '.</strong> ' + esc(opt.textEn) + (opt.textAr ? ' — ' + esc(opt.textAr) : '') + '</button>';
        }
        html += '</div>';
        if (isMulti && !showExp) {
          html += '<button type="button" class="btn" style="margin-top:0.45rem;" onclick="revealMulti(\\'' + esc(q.id) + '\\')">Check Selections</button>';
        }
      }

      var primaryAns = (q.correctOptionKeys || []).length ? q.correctOptionKeys.join(', ') : ((q.acceptableAnswers || [])[0] || '');
      html += '<div class="q-exp' + (showExp ? ' visible' : '') + '">';
      if (primaryAns) {
        html += '<div class="ans-primary" dir="ltr"><span style="opacity:0.75;font-weight:700;">Answer: </span>' + esc(primaryAns) + '</div>';
      }
      var enTerms = (q.acceptableAnswers || []).concat((q.occlusionMasks || []).map(function(m) { return m.label || ''; }));
      var arTerms = (q.occlusionMasks || []).map(function(m) { return m.labelAr || ''; });
      if (q.explanationEn) html += formatStructuredExplanationHtml(q.explanationEn, 'ltr', enTerms, false, primaryAns);
      if (q.explanationAr && q.explanationAr !== q.explanationEn) html += formatStructuredExplanationHtml(q.explanationAr, 'rtl', arTerms, true, primaryAns);
      html += '</div>';

      var statusBadge = '';
      if (showExp) {
        if (pendingSelf) {
          statusBadge = '<span style="color:var(--info)">Pending Self-Grade</span>';
        } else {
          statusBadge = '<span style="color:' + (isOk ? '#10b981' : '#f43f5e') + '">' + (isOk ? '✓ Correct' : '✕ Wrong') + '</span>';
        }
      }
      return { bodyHtml: html, statusBadge: statusBadge, isOk: isOk };
    }

    function updateQuestionCard(i) {
      if (i < 0 || i >= QUESTIONS.length) return;
      var q = QUESTIONS[i];
      var built = buildQuestionInteractionHtml(q, i);
      var statusEl = document.getElementById('qstatus-' + i);
      if (statusEl) statusEl.innerHTML = built.statusBadge;
      var bodyEl = document.getElementById('qbody-' + i);
      if (bodyEl) bodyEl.innerHTML = built.bodyHtml;
    }

    function renderSingleQuestionCard(i) {
      var q = QUESTIONS[i];
      var built = buildQuestionInteractionHtml(q, i);
      var typeLabel = TYPE_LABELS[q.type] || q.type;
      var revealedCount = 0;
      var qMasks = q.occlusionMasks || [];
      if (revealedMasks[q.id] && revealedMasks[q.id].length) {
        for (var mIdx = 0; mIdx < qMasks.length; mIdx++) {
          if (revealedMasks[q.id].indexOf(qMasks[mIdx].id) !== -1) revealedCount++;
        }
      }
      var html = '<div id="qcard-' + i + '" class="q-card">';
      html += '<div class="q-meta" dir="ltr"><span>Q ' + (i + 1) + ' / ' + QUESTIONS.length + ' · ' + esc(typeLabel) + '</span><span id="qstatus-' + i + '">' + built.statusBadge + '</span></div>';
      if (qMasks.length > 0) {
        html += '<div class="q-slide-pills" dir="ltr">';
        if (q.slideQuestionKind === 'identify') {
          html += '<span class="q-pill q-pill-identify">🎯 Identify</span>';
          if (q.targetNumbers && q.targetNumbers.length) {
            html += '<span class="q-pill q-pill-target">Target: ' + q.targetNumbers.map(function(n) { return '#' + n; }).join(', ') + '</span>';
          }
        } else {
          html += '<span class="q-pill q-pill-concept">🧠 Conceptual</span>';
        }
        html += '</div>';
      }
      html += '<p class="q-stem-en" dir="auto">' + esc(q.questionEn) + '</p>';
      if (q.questionAr && q.questionAr !== q.questionEn) html += '<p class="q-stem-ar" dir="rtl">' + esc(q.questionAr) + '</p>';
      if (q.imageUrl && (q.imageUrl.indexOf('http') === 0 || q.imageUrl.indexOf('data:') === 0)) {
        var qMasksLen = qMasks.length;
        html += '<div class="q-img-wrap"><div class="q-img-frame" onclick="openSlideLightbox(' + i + ')">';
        html += '<img class="q-img" src="' + esc(q.imageUrl) + '" alt="Clinical slide" />';
        html += '<div id="qmasks-' + i + '">' + buildMasksOverlayHtml(i, false) + '</div>';
        html += '</div></div>';
        if (qMasksLen > 0) {
          var allRev = revealedCount === qMasksLen;
          html += '<div class="slide-mini-bar">';
          html += '<button type="button" id="qeye-' + i + '" class="slide-mini-btn' + (allRev ? ' active' : '') + '" title="إظهار / إخفاء أسماء الأسهم" onclick="toggleAllMasks(' + i + ')">👁 <span>' + revealedCount + '/' + qMasksLen + '</span></button>';
          html += '</div>';
        }
      }
      html += '<div id="qbody-' + i + '">' + built.bodyHtml + '</div>';
      html += '</div>';
      return html;
    }

    function renderResultsPanel() {
      var okCount = 0;
      for (var i = 0; i < QUESTIONS.length; i++) {
        if (evaluateQ(QUESTIONS[i], responses[QUESTIONS[i].id])) okCount++;
      }
      var wrongCount = QUESTIONS.length - okCount;
      var pct = QUESTIONS.length > 0 ? Math.round((okCount / QUESTIONS.length) * 100) : 0;
      var passed = pct >= PASSING;
      var html = '<div class="result-panel" dir="rtl">';
      html += '<div style="font-size:0.82rem;color:var(--muted);font-weight:700;">نتيجة التقييم النهائي</div>';
      html += '<div class="result-score" style="color:' + (passed ? 'var(--accent)' : 'var(--danger)') + ';">' + pct + '%</div>';
      html += '<div class="result-badge ' + (passed ? 'pass' : 'fail') + '">' + (passed ? 'ناجح · الحد الأدنى ' + PASSING + '%' : 'يحتاج مراجعة · الحد الأدنى ' + PASSING + '%') + '</div>';
      html += '<div class="result-stats">';
      html += '<div class="stat-tile"><div class="stat-val" style="color:#10b981;">' + okCount + '</div><div class="stat-lbl">إجابات صحيحة</div></div>';
      html += '<div class="stat-tile"><div class="stat-val" style="color:#f43f5e;">' + wrongCount + '</div><div class="stat-lbl">أخطاء</div></div>';
      html += '<div class="stat-tile"><div class="stat-val">' + formatClock(totalElapsedSec) + '</div><div class="stat-lbl">الوقت المستغرق</div></div>';
      html += '</div>';
      html += '<div class="result-actions">';
      if (wrongCount > 0) {
        html += '<button type="button" class="btn btn-primary" onclick="startReview(true)">مراجعة الأخطاء فقط (' + wrongCount + ')</button>';
      }
      html += '<button type="button" class="btn" onclick="startReview(false)">مراجعة كل الأسئلة</button>';
      html += '<button type="button" class="btn" onclick="resetExam()">إعادة الاختبار</button>';
      html += '</div>';
      html += '</div>';
      return html;
    }

    function renderAll() {
      var root = document.getElementById('examRoot');
      if (!QUESTIONS.length) {
        root.innerHTML = '<div class="q-card">No questions are currently available in this exam.</div>';
        updateProgress();
        return;
      }
      if (viewMode === 'results') {
        root.innerHTML = renderResultsPanel();
      } else if (viewMode === 'review') {
        var idx = reviewIndices[reviewCursor];
        root.innerHTML = typeof idx === 'number' ? renderSingleQuestionCard(idx) : renderResultsPanel();
      } else if (DISPLAY_MODE === 'all') {
        var allHtml = '';
        for (var ai = 0; ai < QUESTIONS.length; ai++) {
          allHtml += renderSingleQuestionCard(ai);
        }
        root.innerHTML = allHtml;
      } else {
        root.innerHTML = renderSingleQuestionCard(currentIdx);
      }
      updateProgress();
    }

    function renderTimerBadge() {
      var el = document.getElementById('timerBadge');
      if (!el) return;
      var sec = Math.max(0, remainingSec | 0);
      el.textContent = (timerPaused ? '⏸ ' : '⏱ ') + formatClock(sec);
      if (TIMER_MODE === 'per_question') {
        el.style.color = sec <= 5 ? '#fb7185' : sec <= 10 ? '#fbbf24' : '';
      } else if (TIMER_MODE === 'total' && DURATION_MIN > 0) {
        el.style.color = sec <= 15 ? '#fb7185' : sec <= 60 ? '#fbbf24' : '';
      } else {
        el.style.color = '';
      }
    }
    function toggleExamTimer() {
      if (viewMode !== 'exam') return;
      timerPaused = !timerPaused;
      renderTimerBadge();
    }
    document.addEventListener('keydown', function(e) {
      var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (document.getElementById('slideLightbox').className.indexOf('open') !== -1) return;
      if (viewMode === 'results') return;
      if (e.key === 'ArrowRight') goNextQuestion();
      else if (e.key === 'ArrowLeft') goPrevQuestion();
    });

    renderTimerBadge();
    setInterval(function() {
      if (graded || timerPaused || viewMode !== 'exam') return;
      totalElapsedSec++;
      if (TIMER_MODE === 'total' && DURATION_MIN > 0) {
        if (remainingSec <= 0) { gradeAllExam(); return; }
        remainingSec--;
        renderTimerBadge();
        if (remainingSec <= 0) { gradeAllExam(); }
      } else if (TIMER_MODE === 'per_question') {
        if (remainingSec > 0) remainingSec--;
        renderTimerBadge();
        if (remainingSec <= 0) {
          if (currentIdx < QUESTIONS.length - 1) {
            currentIdx++;
            remainingSec = PER_Q_SEC;
            showTermToast('انتهى وقت السؤال — تم الانتقال للسؤال التالي ⏱');
            renderTimerBadge();
            renderAll();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } else {
            showTermToast('انتهى وقت السؤال الأخير ⏱');
            gradeAllExam();
          }
        }
      } else {
        remainingSec++;
        renderTimerBadge();
      }
    }, 1000);

    renderAll();
  </script>
</body>
</html>`;

  const htmlString = injectPublicExportNoticeIntoHtml(redactBotTokenFromText(rawHtml), 'exam');
  return {
    htmlString,
    htmlText: htmlString,
    recordsCount: targetQuestions.length + attempts.length
  };
}

export function generateStandaloneExamZipArchiveBytes(
  params: StandaloneExamExportParams
): {
  zipBytes: Uint8Array;
  recordsCount: number;
  entryNames: string[];
} {
  const { htmlString, recordsCount } = generateStandaloneExamHtmlDocument(params);
  const dataJsonObject = {
    format: 'umed-granular-export-v1',
    exportType: 'UMEDT_STANDALONE_EXAM_ZIP',
    exportedAt: new Date().toISOString(),
    data: {
      exams: params.exam ? [params.exam] : [],
      quizQuestions: params.questions,
      quizAttempts: []
    }
  };

  const encoder = new TextEncoder();
  const dataJsonBytes = encoder.encode(
    redactBotTokenFromText(JSON.stringify(dataJsonObject, null, 2))
  );
  const indexHtmlBytes = encoder.encode(htmlString);
  const readmeBytes = encoder.encode(
    [
      'UMEDT Standalone Interactive Exam Package',
      '=========================================',
      '- Open "index.html" in any browser to take the interactive exam offline with instant grading and explanations.',
      '- Import "package-data.json" or this ".zip" inside UMEDT to merge the questions into your question bank.'
    ].join('\n')
  );

  const zipEntries: Array<{ name: string; data: Uint8Array }> = [
    { name: 'index.html', data: indexHtmlBytes },
    { name: 'package-data.json', data: dataJsonBytes },
    { name: 'data.json', data: dataJsonBytes },
    { name: 'README.txt', data: readmeBytes }
  ];

  const zipBytes = buildZipBytesFromEntries(zipEntries);
  return {
    zipBytes,
    recordsCount,
    entryNames: zipEntries.map((e) => e.name)
  };
}
