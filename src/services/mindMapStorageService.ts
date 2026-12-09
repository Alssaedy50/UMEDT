import { TopicArticle } from '../types/lexicon';
import {
  MIND_MAP_VALID_SHAPES,
  MindMapDocument,
  MindMapEdge,
  MindMapLayoutResult,
  MindMapNode,
  MindMapNodeRole,
  MindMapNodeShape,
  MindMapStyle,
  buildMindMapShapePathD
} from '../types/mindMap';
import { getMindMapNodeColors } from './mindMapColorEngine';
import { detectTextDirection } from '../utils/bidiHelper';

export const MIND_MAPS_STORAGE_KEY = 'dictengine_umd_mind_maps_v1';
export const MIND_MAPS_UPDATED_EVENT = 'umed:mindmaps-updated';

let memoryMindMapsFallback: MindMapDocument[] = [];

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

function notifyMindMapsUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MIND_MAPS_UPDATED_EVENT));
  }
}

export function normalizeMindMapDocument(raw: unknown): MindMapDocument | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
  if (!id || !Array.isArray(obj.nodes) || obj.nodes.length === 0) return null;

  const nodes: MindMapNode[] = (obj.nodes as Array<Record<string, unknown>>)
    .filter((n) => n && typeof n === 'object')
    .map((n, idx) => ({
      id: String(n.id || `n-${idx + 1}`),
      label: String(n.label || `Node ${idx + 1}`).trim() || `Node ${idx + 1}`,
      sublabel: typeof n.sublabel === 'string' && n.sublabel.trim() ? n.sublabel.trim() : undefined,
      note: typeof n.note === 'string' && n.note.trim() ? n.note.trim() : undefined,
      parentId: typeof n.parentId === 'string' && n.parentId.trim() ? n.parentId.trim() : null,
      role: (
        ['root', 'concept', 'mechanism', 'diagnosis', 'treatment', 'warning'].includes(
          String(n.role || '')
        )
          ? n.role
          : idx === 0
            ? 'root'
            : 'concept'
      ) as MindMapNodeRole,
      order: typeof n.order === 'number' ? n.order : idx,
      shape: (MIND_MAP_VALID_SHAPES as readonly string[]).includes(String(n.shape || ''))
        ? (String(n.shape) as MindMapNode['shape'])
        : undefined,
      color:
        typeof n.color === 'string' && /^#[0-9a-f]{6}$/i.test(n.color.trim())
          ? n.color.trim()
          : undefined,
      borderColor:
        typeof n.borderColor === 'string' && /^#[0-9a-f]{6}$/i.test(n.borderColor.trim())
          ? n.borderColor.trim()
          : undefined,
      borderWidth:
        typeof n.borderWidth === 'number' && Number.isFinite(n.borderWidth)
          ? Math.max(0.5, Math.min(6, Number(n.borderWidth)))
          : undefined,
      borderStyle: ['solid', 'dashed', 'dotted'].includes(String(n.borderStyle || ''))
        ? (String(n.borderStyle) as MindMapNode['borderStyle'])
        : undefined,
      position:
        n.position &&
        typeof n.position === 'object' &&
        typeof (n.position as Record<string, unknown>).x === 'number' &&
        typeof (n.position as Record<string, unknown>).y === 'number'
          ? {
              x: Number((n.position as Record<string, unknown>).x),
              y: Number((n.position as Record<string, unknown>).y)
            }
          : undefined
    }));

  if (nodes.length === 0) return null;

  const validIds = new Set(nodes.map((n) => n.id));
  const rootNodeId =
    typeof obj.rootNodeId === 'string' && validIds.has(obj.rootNodeId)
      ? obj.rootNodeId
      : nodes.find((n) => !n.parentId)?.id || nodes[0].id;

  const edges: MindMapEdge[] = Array.isArray(obj.edges)
    ? (obj.edges as Array<Record<string, unknown>>)
        .filter(
          (e) =>
            e &&
            typeof e === 'object' &&
            validIds.has(String(e.sourceId || '')) &&
            validIds.has(String(e.targetId || '')) &&
            String(e.sourceId) !== String(e.targetId)
        )
        .map((e, idx) => ({
          id: String(e.id || `e-${idx + 1}`),
          sourceId: String(e.sourceId),
          targetId: String(e.targetId),
          label: typeof e.label === 'string' && e.label.trim() ? e.label.trim() : undefined,
          lineStyle: e.lineStyle === 'dashed' ? 'dashed' : 'solid',
          directed: e.directed !== false
        }))
    : [];

  const style: MindMapStyle =
    obj.style === 'hierarchical' || obj.style === 'medical_flow' || obj.style === 'radial'
      ? obj.style
      : 'radial';

  const rawColorMode = String(obj.colorMode || '');
  const normalizedColorMode =
    rawColorMode === 'uniform'
      ? 'single'
      : ['branch', 'single', 'card', 'level', 'role'].includes(rawColorMode)
        ? rawColorMode
        : 'branch';

  const now = new Date().toISOString();
  return {
    id,
    title: typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : nodes[0].label,
    titleEn: typeof obj.titleEn === 'string' && obj.titleEn.trim() ? obj.titleEn.trim() : undefined,
    subtitle: typeof obj.subtitle === 'string' && obj.subtitle.trim() ? obj.subtitle.trim() : undefined,
    style,
    colorMode: normalizedColorMode as MindMapDocument['colorMode'],
    arrowSize:
      typeof obj.arrowSize === 'number' && Number.isFinite(obj.arrowSize)
        ? Math.max(0.8, Math.min(5, Number(obj.arrowSize)))
        : undefined,
    showTreeArrows: typeof obj.showTreeArrows === 'boolean' ? obj.showTreeArrows : undefined,
    defaultBorderWidth:
      typeof obj.defaultBorderWidth === 'number' && Number.isFinite(obj.defaultBorderWidth)
        ? Math.max(0.5, Math.min(6, Number(obj.defaultBorderWidth)))
        : undefined,
    defaultBorderStyle: ['solid', 'dashed', 'dotted'].includes(String(obj.defaultBorderStyle || ''))
      ? (String(obj.defaultBorderStyle) as MindMapDocument['defaultBorderStyle'])
      : undefined,
    rootNodeId,
    nodes,
    edges,
    linkedTopicId:
      typeof obj.linkedTopicId === 'string' && obj.linkedTopicId.trim()
        ? obj.linkedTopicId.trim()
        : undefined,
    tags: Array.isArray(obj.tags) ? obj.tags.map(String).filter(Boolean) : undefined,
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : now,
    schemaVersion: typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 1
  };
}

export function loadMindMaps(): MindMapDocument[] {
  const storage = getSafeStorage();
  if (!storage) return memoryMindMapsFallback.map((m) => ({ ...m }));
  try {
    const raw = storage.getItem(MIND_MAPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => normalizeMindMapDocument(item))
      .filter((item): item is MindMapDocument => Boolean(item));
  } catch {
    return [];
  }
}

export function saveMindMaps(maps: MindMapDocument[]): void {
  const normalized = maps
    .map((m) => normalizeMindMapDocument(m))
    .filter((m): m is MindMapDocument => Boolean(m));
  memoryMindMapsFallback = normalized;
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.setItem(MIND_MAPS_STORAGE_KEY, JSON.stringify(normalized));
    notifyMindMapsUpdated();
  } catch {
    // ignore storage quota errors
  }
}

export function upsertMindMap(doc: MindMapDocument): MindMapDocument[] {
  const current = loadMindMaps();
  const nextDoc: MindMapDocument = {
    ...doc,
    updatedAt: new Date().toISOString(),
    schemaVersion: doc.schemaVersion || 1
  };
  const exists = current.some((m) => m.id === nextDoc.id);
  const updated = exists
    ? current.map((m) => (m.id === nextDoc.id ? nextDoc : m))
    : [nextDoc, ...current];
  saveMindMaps(updated);
  return updated;
}

export function deleteMindMap(mindMapId: string): MindMapDocument[] {
  const current = loadMindMaps();
  const updated = current.filter((m) => m.id !== mindMapId);
  saveMindMaps(updated);
  return updated;
}

export function getMindMapsForTopic(
  topic: TopicArticle,
  allMaps?: MindMapDocument[]
): MindMapDocument[] {
  const source = allMaps || loadMindMaps();
  const linked = source.filter((m) => m.linkedTopicId === topic.id);
  const seenIds = new Set(linked.map((m) => m.id));

  // Include inline mind maps embedded inside topic content blocks if not already in storage
  for (const sec of topic.sections || []) {
    for (const blk of sec.contentBlocks || []) {
      if (blk.type === 'mind_map' && blk.mindMapData) {
        const normalized = normalizeMindMapDocument({
          ...blk.mindMapData,
          linkedTopicId: blk.mindMapData.linkedTopicId || topic.id
        });
        if (normalized && !seenIds.has(normalized.id)) {
          seenIds.add(normalized.id);
          linked.push(normalized);
        }
      }
    }
  }

  return linked;
}

export function createBlankMindMap(options?: {
  topic?: TopicArticle | null;
  title?: string;
  style?: MindMapStyle;
}): MindMapDocument {
  const now = new Date().toISOString();
  const topic = options?.topic;
  const rootLabel =
    options?.title?.trim() ||
    topic?.titleEn?.trim() ||
    topic?.title?.trim() ||
    'Core Medical Concept';
  const rootSublabel = topic?.titleAr?.trim() || topic?.subtitle?.trim() || undefined;
  const id = `mm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const nodes: MindMapNode[] = [
    {
      id: 'n-root',
      label: rootLabel.slice(0, 54),
      sublabel: rootSublabel && rootSublabel !== rootLabel ? rootSublabel.slice(0, 42) : undefined,
      parentId: null,
      role: 'root',
      order: 0
    },
    {
      id: 'n-mech',
      label: 'Pathophysiology',
      sublabel: 'Mechanisms & Etiology',
      parentId: 'n-root',
      role: 'mechanism',
      order: 1
    },
    {
      id: 'n-diag',
      label: 'Diagnosis & Workup',
      sublabel: 'Clinical Findings & Labs',
      parentId: 'n-root',
      role: 'diagnosis',
      order: 2
    },
    {
      id: 'n-tx',
      label: 'Management & Therapy',
      sublabel: 'Treatment Plan',
      parentId: 'n-root',
      role: 'treatment',
      order: 3
    }
  ];

  const style = options?.style || 'radial';
  const edges: MindMapEdge[] =
    style === 'medical_flow'
      ? [
          {
            id: 'e-1',
            sourceId: 'n-mech',
            targetId: 'n-diag',
            label: 'Evaluation',
            directed: true,
            lineStyle: 'dashed'
          },
          {
            id: 'e-2',
            sourceId: 'n-diag',
            targetId: 'n-tx',
            label: 'Treatment Plan',
            directed: true,
            lineStyle: 'dashed'
          }
        ]
      : [];

  return {
    id,
    title: rootLabel,
    titleEn: topic?.titleEn || undefined,
    subtitle: rootSublabel,
    style,
    rootNodeId: 'n-root',
    nodes,
    edges,
    linkedTopicId: topic?.id,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1
  };
}

function inferRoleFromHeadingOrText(text: string): MindMapNodeRole {
  const lower = text.toLowerCase();
  if (
    /\b(red flag|warning|danger|emergency|complication|toxic|contraindic|trap|pitfall|critical)\b/.test(
      lower
    ) ||
    /(تحذير|خطر|مضاعف|طوارئ|فخ|تنبيه|موانع)/.test(lower)
  ) {
    return 'warning';
  }
  if (
    /\b(treat|therap|drug|medicat|manage|antibiotic|dose|surgery|intervent|first-line|regimen|prophylaxis)\b/.test(
      lower
    ) ||
    /(علاج|دواء|أدوية|تدبير|جراحة|وقاية|جرعة)/.test(lower)
  ) {
    return 'treatment';
  }
  if (
    /\b(diagnos|test|lab|ecg|ekg|xray|ct|mri|ultrasound|biopsy|criteria|score|symptom|sign|clinical|workup|finding|present)\b/.test(
      lower
    ) ||
    /(تشخيص|فحص|تحليل|أعراض|علامات|سريري|تقييم|معايير)/.test(lower)
  ) {
    return 'diagnosis';
  }
  if (
    /\b(pathophys|mechan|etiolog|cause|pathway|cascade|life cycle|transmission|morphology|biology|defini|overview)\b/.test(
      lower
    ) ||
    /(آلية|فيزيولوج|مسبب|أسباب|دورة حياة|انتقال|تعريف|نظرة)/.test(lower)
  ) {
    return 'mechanism';
  }
  return 'concept';
}

function trimConcise(text: string, maxLen: number): { short: string; wasTrimmed: boolean } {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return { short: clean, wasTrimmed: false };
  const slice = clean.slice(0, maxLen - 1).trim();
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > maxLen * 0.55 ? slice.slice(0, lastSpace) : slice;
  return { short: `${cut}…`, wasTrimmed: true };
}

function splitCleanSubpoints(rawText: string): string[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-*•◦▪\d.)]+\s*/, '').trim())
    .filter(Boolean);

  if (lines.length > 1) {
    return lines.slice(0, 4);
  }

  // Split single paragraph into concise key sentences
  return rawText
    .split(/(?<=[.!?؟])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6)
    .slice(0, 3);
}

/**
 * Generates an organized, concise, non-bloated interactive mind map directly from a TopicArticle's
 * title, sections, content blocks (headings, clinical notes, tables, paragraphs).
 */
export function generateMindMapFromTopic(
  topic: TopicArticle,
  style: MindMapStyle = 'radial'
): MindMapDocument {
  const now = new Date().toISOString();
  const rootEn = (topic.titleEn || topic.title || 'Medical Topic').trim();
  const rootAr = (topic.titleAr || topic.subtitle || '').trim();
  const rootTrim = trimConcise(rootEn, 48);
  const subTrim =
    rootAr && rootAr !== rootEn ? trimConcise(rootAr, 38).short : undefined;

  const nodes: MindMapNode[] = [
    {
      id: 'n-root',
      label: rootTrim.short,
      sublabel: subTrim,
      note: rootTrim.wasTrimmed ? `${rootEn}${rootAr ? `\n${rootAr}` : ''}` : undefined,
      parentId: null,
      role: 'root',
      order: 0
    }
  ];
  const edges: MindMapEdge[] = [];
  let seq = 1;
  let prevSectionNodeId: string | null = null;

  const sections = topic.sections || [];
  for (let sIdx = 0; sIdx < sections.length; sIdx++) {
    const sec = sections[sIdx];
    const secHeadingEn = (sec.headingEn || sec.heading || `Section ${sIdx + 1}`)
      .replace(/^\d+[.)]\s*/, '')
      .trim();
    const secHeadingAr = (sec.headingAr || '').trim();
    const secId = `n-sec-${seq++}`;
    const secRole = inferRoleFromHeadingOrText(`${secHeadingEn} ${secHeadingAr}`);
    const secTrim = trimConcise(secHeadingEn, 42);
    const secSub =
      secHeadingAr && secHeadingAr !== secHeadingEn
        ? trimConcise(secHeadingAr, 32).short
        : undefined;

    const fullSectionNote = (sec.paragraphs || []).slice(0, 3).join('\n\n').trim() || undefined;

    nodes.push({
      id: secId,
      label: secTrim.short,
      sublabel: secSub,
      note: secTrim.wasTrimmed ? `${secHeadingEn}\n${fullSectionNote || ''}`.trim() : fullSectionNote,
      parentId: 'n-root',
      role: secRole,
      order: sIdx + 1
    });

    if (style === 'medical_flow' && prevSectionNodeId) {
      edges.push({
        id: `e-flow-${edges.length + 1}`,
        sourceId: prevSectionNodeId,
        targetId: secId,
        directed: true,
        lineStyle: 'solid'
      });
    }
    prevSectionNodeId = secId;

    // Extract concise children from contentBlocks or fallback paragraphs (cap 4 per branch to keep map scannable)
    const childCandidates: Array<{
      label: string;
      sublabel?: string;
      note?: string;
      role: MindMapNodeRole;
    }> = [];

    const blocks = (sec.contentBlocks || []).slice().sort((a, b) => a.order - b.order);
    if (blocks.length > 0) {
      for (const blk of blocks) {
        if (childCandidates.length >= 4) break;

        if (blk.type === 'heading' && (blk.titleEn || blk.titleAr)) {
          const lbl = (blk.titleEn || blk.titleAr || '').trim();
          const sub = blk.titleAr && blk.titleAr !== lbl ? blk.titleAr.trim() : undefined;
          childCandidates.push({
            label: lbl,
            sublabel: sub,
            role: inferRoleFromHeadingOrText(`${lbl} ${sub || ''}`)
          });
        } else if (blk.type === 'clinical_note' && (blk.text || blk.titleEn)) {
          const full = (blk.text || blk.titleEn || '').trim();
          const headline = (blk.titleEn || blk.titleAr || full).trim();
          childCandidates.push({
            label: headline,
            sublabel: blk.titleAr && blk.titleAr !== headline ? blk.titleAr : undefined,
            note: full,
            role: blk.noteSeverity === 'warning' || blk.noteSeverity === 'exam-trap' ? 'warning' : secRole
          });
        } else if (blk.type === 'table' && (blk.titleEn || blk.titleAr || (blk.tableHeaders && blk.tableHeaders.length > 0))) {
          const lbl = (blk.titleEn || blk.titleAr || 'Comparison Table').trim();
          const headersSummary = (blk.tableHeaders || []).join(' | ');
          childCandidates.push({
            label: lbl,
            sublabel: blk.titleAr && blk.titleAr !== lbl ? blk.titleAr : `${(blk.tableRows || []).length} rows`,
            note: headersSummary ? `Columns: ${headersSummary}` : undefined,
            role: secRole
          });
        } else if (blk.type === 'paragraph' && blk.text) {
          const points = splitCleanSubpoints(blk.text);
          for (const pt of points) {
            if (childCandidates.length >= 4) break;
            // Check for "Term: explanation" pattern
            const colonIdx = pt.indexOf(':');
            if (colonIdx > 2 && colonIdx < 36) {
              const left = pt.slice(0, colonIdx).trim();
              const right = pt.slice(colonIdx + 1).trim();
              childCandidates.push({
                label: left,
                sublabel: trimConcise(right, 28).short,
                note: pt,
                role: inferRoleFromHeadingOrText(pt)
              });
            } else {
              childCandidates.push({
                label: pt,
                note: pt.length > 44 ? pt : undefined,
                role: inferRoleFromHeadingOrText(pt)
              });
            }
          }
        }
      }
    } else {
      for (const para of sec.paragraphs || []) {
        if (childCandidates.length >= 4) break;
        const points = splitCleanSubpoints(para);
        for (const pt of points) {
          if (childCandidates.length >= 4) break;
          childCandidates.push({
            label: pt,
            note: pt.length > 44 ? pt : undefined,
            role: inferRoleFromHeadingOrText(pt)
          });
        }
      }
    }

    childCandidates.forEach((cand, cIdx) => {
      const t = trimConcise(cand.label, 42);
      nodes.push({
        id: `n-c-${seq++}`,
        label: t.short,
        sublabel: cand.sublabel ? trimConcise(cand.sublabel, 30).short : undefined,
        note: cand.note || (t.wasTrimmed ? cand.label : undefined),
        parentId: secId,
        role: cand.role === 'root' ? 'concept' : cand.role,
        order: cIdx + 1
      });
    });
  }

  return {
    id: `mm-topic-${topic.id}-${Date.now()}`,
    title: rootEn,
    titleEn: topic.titleEn || rootEn,
    subtitle: rootAr || undefined,
    style,
    rootNodeId: 'n-root',
    nodes,
    edges,
    linkedTopicId: topic.id,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1
  };
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildStandaloneMindMapSvg(
  doc: MindMapDocument,
  layout: MindMapLayoutResult,
  isDark = true
): string {
  const { minX, minY, width, height } = layout.bounds;
  const bg = isDark ? '#0b111e' : '#f8fafc';
  const edgeStroke = isDark ? '#818cf8' : '#6366f1';
  const nodeById = new Map(doc.nodes.map((node) => [node.id, node]));
  const positionedById = new Map(layout.nodes.map((pn) => [pn.node.id, pn]));
  const arrowSize =
    typeof doc.arrowSize === 'number' && Number.isFinite(doc.arrowSize)
      ? Math.max(0.8, Math.min(5, doc.arrowSize))
      : 2;
  const arrowScale = arrowSize / 2;

  const edgeElements = layout.edges
    .map((edge) => {
      const sourceNode = nodeById.get(edge.sourceId);
      const sourcePositioned = positionedById.get(edge.sourceId);
      const sourceTheme = sourceNode
        ? getMindMapNodeColors(doc, sourceNode, sourcePositioned?.depth)
        : undefined;
      const stroke = sourceTheme?.connectorStroke || sourceTheme?.stroke || edgeStroke;
      const markerId = `mm-arrow-${String(edge.id).replace(/[^a-zA-Z0-9_-]/g, '-')}`;
      const dash =
        edge.lineStyle === 'dashed' || edge.isCrossLink ? ' stroke-dasharray="5 4"' : '';
      const shouldDrawArrow =
        (edge.isCrossLink && edge.directed) ||
        (!edge.isCrossLink && (doc.showTreeArrows || doc.style === 'medical_flow'));
      const marker = shouldDrawArrow ? ` marker-end="url(#${markerId})"` : '';
      const strokeW = Number(
        ((edge.isCrossLink ? 1.65 : 1.95) * arrowScale).toFixed(2)
      );
      const markerDim = Number(Math.max(5.5, 7 * arrowScale).toFixed(2));
      const opacity = edge.isCrossLink ? 0.62 : 0.92;
      const originDot = edge.isCrossLink
        ? `<circle class="mm-edge-origin" cx="${edge.sourceX ?? 0}" cy="${edge.sourceY ?? 0}" r="${Number(
            Math.max(2.5, 3 * arrowScale).toFixed(2)
          )}" fill="${stroke}" />`
        : '';
      return `<g class="mm-edge" data-edge-id="${escapeXml(edge.id)}" data-kind="${edge.isCrossLink ? 'cross-link' : 'tree-link'}" data-cross-link="${edge.isCrossLink ? 'true' : 'false'}" data-from="${escapeXml(edge.sourceId)}" data-to="${escapeXml(edge.targetId)}">
        <defs><marker id="${markerId}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="${markerDim}" markerHeight="${markerDim}" orient="auto" markerUnits="userSpaceOnUse"><path d="M 0 1 L 9 5 L 0 9 z" fill="${stroke}" /></marker></defs>
        <path class="mm-edge-path" d="${escapeXml(edge.path)}" fill="none" stroke="${stroke}" stroke-width="${strokeW}" opacity="${opacity}" stroke-linecap="round" stroke-linejoin="round" pointer-events="stroke"${dash}${marker} />
        ${originDot}
      </g>`;
    })
    .join('\n');

  const edgeLabelElements = layout.edges
    .filter((edge) => Boolean(edge.label) && !edge.isCrossLink && doc.style === 'medical_flow')
    .map((edge) => {
      const sourceNode = nodeById.get(edge.sourceId);
      const sourcePositioned = positionedById.get(edge.sourceId);
      const accent = sourceNode
        ? getMindMapNodeColors(doc, sourceNode, sourcePositioned?.depth).stroke
        : edgeStroke;
      const rawLabel = edge.label || '';
      const labelDir = detectTextDirection(rawLabel);
      const labelWidth = Math.max(64, Math.round(rawLabel.length * 7.0 + 24));
      return `<g class="mm-edge-label" data-edge-id="${escapeXml(edge.id)}" data-kind="${edge.isCrossLink ? 'cross-link' : 'tree-link'}" data-cross-link="${edge.isCrossLink ? 'true' : 'false'}" data-from="${escapeXml(edge.sourceId)}" data-to="${escapeXml(edge.targetId)}" transform="translate(${edge.labelX}, ${edge.labelY})" role="button" tabindex="0" pointer-events="all" style="cursor:pointer">
        <rect x="${-Math.round(labelWidth / 2)}" y="-11" width="${labelWidth}" height="22" rx="11" fill="#0b1220" fill-opacity=".96" stroke="${accent}" stroke-width="1.35" />
        <text x="0" y="3.5" text-anchor="middle" dir="${labelDir}" direction="${labelDir}" unicode-bidi="isolate" style="direction:${labelDir};unicode-bidi:isolate" font-family="'IBM Plex Sans Arabic', Inter, Cairo, sans-serif" font-size="10" font-weight="800" fill="#e2e8f0">${escapeXml(rawLabel)}</text>
      </g>`;
    })
    .join('\n');

  const nodeElements = layout.nodes
    .map((pn) => {
      const colors = getMindMapNodeColors(doc, pn.node, pn.depth);
      const fill = colors.fill;
      const stroke = pn.node.borderColor || colors.stroke;
      const textColor = colors.text;
      const x = pn.x - pn.width / 2;
      const y = pn.y - pn.height / 2;
      const shape: MindMapNodeShape = pn.node.shape || 'rounded';
      const rx = shape === 'pill' ? pn.height / 2 : 9;
      const strokeW =
        typeof pn.node.borderWidth === 'number'
          ? pn.node.borderWidth
          : typeof doc.defaultBorderWidth === 'number'
            ? doc.defaultBorderWidth
            : pn.node.role === 'root'
              ? 1.9
              : 1.5;
      const borderStyle = pn.node.borderStyle || doc.defaultBorderStyle || 'solid';
      const strokeDashAttr =
        borderStyle === 'dashed'
          ? ' stroke-dasharray="6 4"'
          : borderStyle === 'dotted'
            ? ' stroke-dasharray="2.2 3.2" stroke-linecap="round"'
            : '';
      const customPathD = buildMindMapShapePathD(shape, x, y, pn.width, pn.height);
      const shapeMarkup =
        shape === 'circle'
          ? `<ellipse cx="${pn.x}" cy="${pn.y}" rx="${pn.width / 2}" ry="${pn.height / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}"${strokeDashAttr}/>`
          : shape === 'diamond'
            ? `<polygon points="${pn.x},${y} ${x + pn.width},${pn.y} ${pn.x},${y + pn.height} ${x},${pn.y}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" stroke-linejoin="round"${strokeDashAttr}/>`
            : shape === 'hexagon'
              ? `<polygon points="${x + pn.width * 0.14},${y} ${x + pn.width * 0.86},${y} ${x + pn.width},${pn.y} ${x + pn.width * 0.86},${y + pn.height} ${x + pn.width * 0.14},${y + pn.height} ${x},${pn.y}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" stroke-linejoin="round"${strokeDashAttr}/>`
              : customPathD
                ? `<path d="${customPathD}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" stroke-linejoin="round"${strokeDashAttr}/>`
                : `<rect x="${x}" y="${y}" width="${pn.width}" height="${pn.height}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}"${strokeDashAttr}/>`;

      const parentNode = pn.node.parentId ? nodeById.get(pn.node.parentId) : undefined;
      const parentLabel = parentNode?.label || '';
      const parentAttr = parentLabel
        ? ` data-parent-label="↳ ${escapeXml(parentLabel.slice(0, 28))}"`
        : '';

      const totalLines = pn.lines.length + (pn.sublabelLine ? 1 : 0);
      const lineSpacing = 15;
      const startY = pn.y - ((totalLines - 1) * lineSpacing) / 2 + 4;

      const textLines = pn.lines
        .map((line, idx) => {
          const lineDir = detectTextDirection(line);
          return `<text x="${pn.x}" y="${startY + idx * lineSpacing}" text-anchor="middle" dir="${lineDir}" direction="${lineDir}" unicode-bidi="isolate" style="direction:${lineDir};unicode-bidi:isolate" font-family="'IBM Plex Sans Arabic', Inter, Cairo, sans-serif" font-size="${
            pn.node.role === 'root' ? 12.5 : 12
          }" font-weight="700" fill="${textColor}">${escapeXml(line)}</text>`;
        })
        .join('');

      const subDir = pn.sublabelLine ? detectTextDirection(pn.sublabelLine) : 'rtl';
      const subLine = pn.sublabelLine
        ? `<text x="${pn.x}" y="${startY + pn.lines.length * lineSpacing}" text-anchor="middle" dir="${subDir}" direction="${subDir}" unicode-bidi="isolate" style="direction:${subDir};unicode-bidi:isolate" font-family="'IBM Plex Sans Arabic', Inter, Cairo, sans-serif" font-size="10.5" font-weight="600" opacity="0.86" fill="${textColor}">${escapeXml(
            pn.sublabelLine
          )}</text>`
        : '';

      const isVerticalLayout = doc.style === 'radial';
      const badgeCx = isVerticalLayout ? pn.x : x + pn.width + 15;
      const badgeCy = isVerticalLayout ? y + pn.height + 15 : pn.y;
      const badgeFill = colors.badgeFill || fill;
      const badgeStroke = colors.badgeStroke || stroke;
      const badgeText = colors.badgeText || textColor;
      const toggleSymbol = isVerticalLayout
        ? pn.isCollapsed
          ? '&#8744;'
          : '&#8743;'
        : pn.isCollapsed
          ? '&gt;'
          : '&lt;';
      const rightToggleMarkup = pn.hasChildren
        ? `<g class="mm-node-action mm-branch-toggle" data-node-id="${escapeXml(pn.node.id)}" data-toggle-node-id="${escapeXml(pn.node.id)}" role="button" tabindex="0" style="cursor:pointer" aria-label="${pn.isCollapsed ? 'Expand branch' : 'Collapse branch'}">
            <circle cx="${badgeCx}" cy="${badgeCy}" r="9.5" fill="${badgeFill}" stroke="${badgeStroke}" stroke-width="1.35" />
            <text x="${badgeCx}" y="${badgeCy + 3.5}" text-anchor="middle" font-family="Inter, monospace, sans-serif" font-size="11" font-weight="800" fill="${badgeText}">${toggleSymbol}</text>
          </g>`
        : '';

      return `<g class="mm-node" data-node-id="${escapeXml(pn.node.id)}"${parentAttr} role="button" tabindex="0" aria-label="${escapeXml(pn.node.label)}">
        ${shapeMarkup}
        ${textLines}
        ${subLine}
        ${rightToggleMarkup}
      </g>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" dir="ltr" viewBox="${minX} ${minY} ${width} ${height}" width="${Math.round(
    width
  )}" height="${Math.round(height)}">
  <title>${escapeXml(doc.title)}</title>
  <defs />
  <rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="${bg}" />
  <g class="mm-edge-layer mm-edge-layer-base">${edgeElements}</g>
  <g class="mm-edge-label-layer">${edgeLabelElements}</g>
  ${nodeElements}
  <g class="mm-active-edge-layer" pointer-events="none" aria-hidden="true"></g>
</svg>`;
}
