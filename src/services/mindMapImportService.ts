import {
  MIND_MAP_VALID_SHAPES,
  MindMapColorMode,
  MindMapDocument,
  MindMapEdge,
  MindMapImportPreviewResult,
  MindMapImportSourceFormat,
  MindMapNode,
  MindMapNodeRole,
  MindMapStyle
} from '../types/mindMap';
import { upsertMindMap } from './mindMapStorageService';

const MAX_CONCISE_LABEL_LEN = 54;
const MAX_CONCISE_SUBLABEL_LEN = 42;

export const MIND_MAP_AI_PROMPTS = {
  json: `Create an academically rigorous, interactive medical mind map about: [ENTER MEDICAL TOPIC]

OUTPUT CONTRACT:
Return exactly one valid JSON object that UMEDT can import directly. Do not use Markdown fences, prefaces, commentary, or trailing text.

REQUIRED JSON STRUCTURE:
{
  "schemaVersion": 1,
  "title": "English topic title",
  "titleEn": "English topic title",
  "style": "hierarchical",
  "rootNodeId": "n1",
  "nodes": [
    {
      "id": "n1",
      "label": "Main topic",
      "note": "A concise, scientifically accurate overview in English.",
      "parentId": null,
      "role": "root",
      "order": 0
    },
    {
      "id": "n2",
      "label": "Pathophysiology",
      "note": "Explain the mechanism in clear, connected steps. Include causes, intermediate events, consequences, and clinical relevance.",
      "parentId": "n1",
      "role": "mechanism",
      "order": 1
    },
    {
      "id": "n3",
      "label": "Clinical Diagnosis",
      "note": "Explain the diagnostic approach, key findings, and relevant investigations in English.",
      "parentId": "n1",
      "role": "diagnosis",
      "order": 2
    }
  ],
  "edges": [
    {
      "id": "e1",
      "sourceId": "n2",
      "targetId": "n3",
      "label": "Leads to",
      "directed": true,
      "lineStyle": "solid"
    }
  ]
}

DATA AND CONTENT RULES:
1. Use exactly one root node. Its parentId must be null and rootNodeId must equal its id.
2. Every node and edge must have a unique id. Use short ids such as n1, n2, and e1.
3. Every non-root parentId must reference an existing node. Do not create self-parenting or cyclic hierarchies.
4. Allowed style values: radial, hierarchical, medical_flow.
5. Allowed role values: root, concept, mechanism, diagnosis, treatment, warning.
6. Keep every label concise (usually 2–6 words). Put explanations, mechanisms, examples, and clinical detail in note.
7. Write all labels, notes, edge labels, titles, and explanatory content in clear academic English.
8. Do not add Arabic translations, bilingual explanations, or duplicate Arabic text. UMEDT displays English content and handles card colors inside the app.
9. Use edges only for meaningful causal or functional relationships across branches. Do not duplicate parent-child relationships already represented by parentId.
10. Every edge sourceId and targetId must reference existing nodes and must be different.
11. Do not add unsupported fields, colors, hex codes, or styling instructions.
12. Organize the subject from foundational concepts through mechanisms, clinical features, diagnosis, treatment, and complications.
13. Keep branches logically independent and avoid repeating the same information.
14. Use medical_flow for a genuinely sequential diagnostic or therapeutic pathway; otherwise use hierarchical or radial.
15. Return the complete JSON object only.`
} as const;

export interface MindMapPromptOptions {
  topic: string;
  nodeCount?: number;
  style: MindMapStyle;
  outputFormat: 'text' | 'file';
  includeArabicTranslation?: boolean;
}

export function buildMindMapGenerationPrompt(options: MindMapPromptOptions): string {
  const topic = options.topic.trim() || '[Enter medical topic]';
  const includeArabicTranslation = options.includeArabicTranslation === true;
  const requestedCount = typeof options.nodeCount === 'number' && Number.isFinite(options.nodeCount)
    ? Math.max(3, Math.min(80, Math.round(options.nodeCount)))
    : null;
  const outputInstruction = options.outputFormat === 'file'
    ? 'Create a downloadable UTF-8 file named medical-mind-map.json containing only the JSON object. If file creation is unavailable, return the complete raw JSON text.'
    : 'Return the complete raw JSON object in the response. Do not use Markdown fences, prefaces, commentary, or trailing text.';
  const prompt = MIND_MAP_AI_PROMPTS.json
    .replace('[ENTER MEDICAL TOPIC]', topic)
    .replace('"style": "hierarchical"', `"style": "${options.style}"`)
    .replace(
      '8. Do not add Arabic translations, bilingual explanations, or duplicate Arabic text. UMEDT displays English content and handles card colors inside the app.',
      includeArabicTranslation
        ? '8. Keep ALL titles, node labels, explanatory notes, and edge labels in English. Add a brief Arabic meaning (<= 42 chars) ONLY in optional node `sublabel` where essential for comprehension; never translate or duplicate notes in Arabic.'
        : '8. Do not add Arabic translations, bilingual explanations, or duplicate Arabic text. UMEDT displays English content and handles card colors inside the app.'
    );
  const languageRules = includeArabicTranslation
    ? [
        '- Keep all titles, labels, explanatory notes, and edge labels in English.',
        '- Add a brief Arabic clarification (<= 42 characters) ONLY in optional `sublabel` where essential; never write Arabic paragraphs inside notes or cards.'
      ]
    : [
        '- English only: do not generate Arabic translations, Arabic explanations, sublabels, or bilingual duplicates.',
        '- Omit the sublabel property from every node.'
      ];
  const constraints = [
    `- Topic: ${topic}.`,
    ...(requestedCount === null
      ? ['- Choose the number of nodes needed for clear, complete coverage. Avoid padding and repetition.']
      : [`- Target ${requestedCount} nodes total, including the root node.`]),
    `- Layout style: ${options.style}.`,
    ...languageRules,
    '- Keep every node and edge within the exact JSON schema shown above. All parentId, sourceId, and targetId values must reference existing node ids.',
    '- Do not invent additional fields or unsupported formats. The result must be directly readable by the UMEDT mind-map importer.',
    '- Do not include color properties or hex codes; UMEDT assigns harmonious colors automatically.',
    outputInstruction
  ];
  return [prompt, 'MAP-SPECIFIC SETTINGS:', ...constraints].join('\n');
}

function inferMedicalRoleFromText(text: string, depth: number): MindMapNodeRole {
  if (depth === 0) return 'root';
  const lower = text.toLowerCase();
  if (
    /\b(red flag|warning|danger|emergency|complication|toxic|contraindic|shock|arrest|lethal|critical)\b/.test(
      lower
    ) ||
    /(تحذير|خطر|مضاعف|طوارئ|تسمم|موانع|صدمة|حرج)/.test(lower)
  ) {
    return 'warning';
  }
  if (
    /\b(treat|therap|drug|medicat|manage|antibiotic|dose|surgery|intervent|first-line|inhibitor|blocker|statin|insulin)\b/.test(
      lower
    ) ||
    /(علاج|دواء|أدوية|تدبير|جراحة|مثبط|حاصر|جرعة|تدخل)/.test(lower)
  ) {
    return 'treatment';
  }
  if (
    /\b(diagnos|test|lab|ecg|ekg|xray|ct|mri|ultrasound|biopsy|criteria|score|symptom|sign|present|workup|exam)\b/.test(
      lower
    ) ||
    /(تشخيص|فحص|تحليل|تخطيط|أشعة|أعراض|علامات|معايير|خزعة)/.test(lower)
  ) {
    return 'diagnosis';
  }
  if (
    /\b(pathophys|mechan|etiolog|cause|pathway|cascade|receptor|enzyme|gene|ischemi|inflam|mediat)\b/.test(
      lower
    ) ||
    /(آلية|فيزيولوج|مسبب|أسباب|مسار|مستقبل|إنزيم|التهاب|نقص تروية)/.test(lower)
  ) {
    return 'mechanism';
  }
  return 'concept';
}

function normalizeRole(raw: unknown, label: string, depth: number): MindMapNodeRole {
  const valid: MindMapNodeRole[] = [
    'root',
    'concept',
    'mechanism',
    'diagnosis',
    'treatment',
    'warning'
  ];
  if (typeof raw === 'string' && valid.includes(raw as MindMapNodeRole)) {
    return raw as MindMapNodeRole;
  }
  return inferMedicalRoleFromText(label, depth);
}

function normalizeStyle(raw: unknown, fallback: MindMapStyle): MindMapStyle {
  if (raw === 'radial' || raw === 'hierarchical' || raw === 'medical_flow') {
    return raw;
  }
  if (typeof raw === 'string') {
    const l = raw.toLowerCase();
    if (l.includes('flow') || l.includes('algo') || l.includes('pathway')) {
      return 'medical_flow';
    }
    if (l.includes('hier') || l.includes('tree') || l.includes('tax')) {
      return 'hierarchical';
    }
    if (l.includes('rad')) {
      return 'radial';
    }
  }
  return fallback;
}

function cleanMarkdownFormatting(raw: string): string {
  return String(raw || '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanMarkdownNote(raw: string): string {
  return String(raw || '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
/**
 * Keeps mind map nodes concise and scannable so they never duplicate long textbook paragraphs.
 * Splits `Term: short cue` into label + sublabel, and moves overflow prose into `note`.
 */
function condenseNodeText(
  rawLabel: string,
  existingSublabel?: string,
  existingNote?: string
): {
  label: string;
  sublabel?: string;
  note?: string;
  wasTrimmed: boolean;
} {
  let clean = cleanMarkdownFormatting(rawLabel);
  let sublabel = existingSublabel ? cleanMarkdownFormatting(existingSublabel) : undefined;
  let note = existingNote ? cleanMarkdownNote(existingNote) : undefined;
  let wasTrimmed = false;

  // Split "Main Label: Short Cue" or "Main Label — Short Cue" when no explicit sublabel exists
  if (!sublabel) {
    const colonMatch = clean.match(/^([^:–—-]{2,42})\s*[:–—]\s+(.+)$/);
    if (colonMatch) {
      const left = colonMatch[1].trim();
      const right = colonMatch[2].trim();
      if (left.length >= 2 && right.length >= 2) {
        clean = left;
        if (right.length <= MAX_CONCISE_SUBLABEL_LEN) {
          sublabel = right;
        } else {
          sublabel = `${right.slice(0, MAX_CONCISE_SUBLABEL_LEN - 1)}…`;
          note = note ? `${note}\n${right}` : right;
          wasTrimmed = true;
        }
      }
    }
  }

  if (clean.length > MAX_CONCISE_LABEL_LEN) {
    const fullText = clean;
    clean = `${clean.slice(0, MAX_CONCISE_LABEL_LEN - 1).trim()}…`;
    note = note ? `${fullText}\n${note}` : fullText;
    wasTrimmed = true;
  }

  if (sublabel && sublabel.length > MAX_CONCISE_SUBLABEL_LEN) {
    const fullSub = sublabel;
    sublabel = `${sublabel.slice(0, MAX_CONCISE_SUBLABEL_LEN - 1).trim()}…`;
    note = note ? `${note}\n${fullSub}` : fullSub;
    wasTrimmed = true;
  }

  return {
    label: clean || 'Node',
    sublabel: sublabel || undefined,
    note: note || undefined,
    wasTrimmed
  };
}

function extractJsonBlockFromText(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Direct JSON object or array
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    return trimmed;
  }

  // ChatGPT / Gemini fenced ```json ... ``` block
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced && fenced[1]) {
    const inner = fenced[1].trim();
    if (inner.startsWith('{') || inner.startsWith('[')) {
      return inner;
    }
  }

  // Fallback: locate outermost {...} if AI wrapped JSON in Arabic/English explanation
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const candidate = trimmed.slice(firstBrace, lastBrace + 1);
    try {
      JSON.parse(candidate);
      return candidate;
    } catch {
      return null;
    }
  }

  return null;
}


/** Validate the strict UMEDT unified JSON contract before any legacy/text parser runs. */
function validateUnifiedMindMapJson(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'JSON root must be an object.';
  const obj = value as Record<string, unknown>;
  if (obj.schemaVersion !== 1) return 'Unsupported schema version; schemaVersion must equal 1.';
  if (typeof obj.rootNodeId !== 'string' || !obj.rootNodeId.trim()) return 'rootNodeId is missing or invalid.';
  if (!Array.isArray(obj.nodes) || obj.nodes.length === 0) return 'nodes must contain at least one node.';
  if (!Array.isArray(obj.edges)) return 'edges must be an array, even if empty.';
  const ids = new Set<string>();
  for (const [index, item] of obj.nodes.entries()) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return `Node #${index + 1} is invalid.`;
    const node = item as Record<string, unknown>;
    if (typeof node.id !== 'string' || !node.id.trim()) return `Node #${index + 1} id is missing.`;
    if (ids.has(node.id)) return `Duplicate node id: ${node.id}.`;
    ids.add(node.id);
  }
  if (!ids.has(obj.rootNodeId)) return 'rootNodeId does not reference an existing node.';
  for (const [index, item] of obj.nodes.entries()) {
    const node = item as Record<string, unknown>;
    if (node.parentId != null && (typeof node.parentId !== 'string' || !ids.has(node.parentId))) {
      return `parentId on node ${node.id} does not reference an existing node.`;
    }
    if (node.id === obj.rootNodeId && node.parentId != null) return 'Root node parentId must be null.';
  }
  const edgeIds = new Set<string>();
  for (const [index, item] of obj.edges.entries()) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return `Edge #${index + 1} is invalid.`;
    const edge = item as Record<string, unknown>;
    if (typeof edge.id !== 'string' || !edge.id.trim()) return `Edge #${index + 1} id is missing.`;
    if (edgeIds.has(edge.id)) return `Duplicate edge id: ${edge.id}.`;
    edgeIds.add(edge.id);
    if (typeof edge.sourceId !== 'string' || !ids.has(edge.sourceId)) return `sourceId on edge ${edge.id} does not reference an existing node.`;
    if (typeof edge.targetId !== 'string' || !ids.has(edge.targetId)) return `targetId on edge ${edge.id} does not reference an existing node.`;
    if (edge.sourceId === edge.targetId) return `Edge ${edge.id} cannot connect a node to itself.`;
  }
  return null;
}

function computeMaxDepth(nodes: MindMapNode[], rootNodeId: string): number {
  const childrenMap = new Map<string, string[]>();
  for (const n of nodes) {
    if (n.parentId) {
      const list = childrenMap.get(n.parentId) || [];
      list.push(n.id);
      childrenMap.set(n.parentId, list);
    }
  }
  let maxDepth = 0;
  const visited = new Set<string>();
  const dfs = (id: string, depth: number) => {
    if (visited.has(id)) return;
    visited.add(id);
    if (depth > maxDepth) maxDepth = depth;
    for (const c of childrenMap.get(id) || []) {
      dfs(c, depth + 1);
    }
  };
  dfs(rootNodeId, 0);
  return maxDepth;
}

function finalizeDocument(params: {
  title: string;
  titleEn?: string;
  subtitle?: string;
  style: MindMapStyle;
  nodes: MindMapNode[];
  edges: MindMapEdge[];
  rootNodeId?: string;
  linkedTopicId?: string;
  detectedFormat: MindMapImportSourceFormat;
  detectedFormatLabelAr: string;
  trimmedCount: number;
  warnings: string[];
}): MindMapImportPreviewResult {
  if (params.nodes.length === 0) {
    return {
      success: false,
      detectedFormat: params.detectedFormat,
      detectedFormatLabelAr: params.detectedFormatLabelAr,
      document: null,
      stats: { nodeCount: 0, edgeCount: 0, maxDepth: 0, trimmedLongNodes: 0 },
      warnings: params.warnings,
      error: 'No valid nodes were found in the provided text or file.'
    };
  }

  const now = new Date().toISOString();
  const rootId =
    params.rootNodeId && params.nodes.some((n) => n.id === params.rootNodeId)
      ? params.rootNodeId
      : params.nodes.find((n) => !n.parentId)?.id || params.nodes[0].id;

  // Ensure root node has parentId = null and role = 'root'
  const normalizedNodes = params.nodes.map((n, idx) => ({
    ...n,
    parentId: n.id === rootId ? null : n.parentId,
    role: n.id === rootId ? ('root' as MindMapNodeRole) : n.role,
    order: n.order ?? idx
  }));

  const validIds = new Set(normalizedNodes.map((n) => n.id));
  const normalizedEdges = params.edges.filter(
    (e) =>
      validIds.has(e.sourceId) &&
      validIds.has(e.targetId) &&
      e.sourceId !== e.targetId
  );

  const doc: MindMapDocument = {
    id: `mm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: params.title.trim() || normalizedNodes[0].label,
    titleEn: params.titleEn?.trim() || undefined,
    subtitle: params.subtitle?.trim() || undefined,
    style: params.style,
    rootNodeId: rootId,
    nodes: normalizedNodes,
    edges: normalizedEdges,
    linkedTopicId: params.linkedTopicId || undefined,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1
  };

  if (params.trimmedCount > 0) {
    params.warnings.push(
      `Automatically condensed ${params.trimmedCount} long node(s) and preserved the full details inside each node's note for clarity.`
    );
  }

  return {
    success: true,
    detectedFormat: params.detectedFormat,
    detectedFormatLabelAr: params.detectedFormatLabelAr,
    document: doc,
    stats: {
      nodeCount: normalizedNodes.length,
      edgeCount: normalizedEdges.length,
      maxDepth: computeMaxDepth(normalizedNodes, rootId),
      trimmedLongNodes: params.trimmedCount
    },
    warnings: params.warnings
  };
}

function parseJsonMindMap(
  jsonText: string,
  options?: { preferredStyle?: MindMapStyle; linkedTopicId?: string }
): MindMapImportPreviewResult {
  const warnings: string[] = [];
  let trimmedCount = 0;

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return {
      success: false,
      detectedFormat: 'umedt-json',
      detectedFormatLabelAr: 'JSON File',
      document: null,
      stats: { nodeCount: 0, edgeCount: 0, maxDepth: 0, trimmedLongNodes: 0 },
      warnings: [],
      error: `Invalid JSON format: ${err instanceof Error ? err.message : 'Parse error'}`
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      success: false,
      detectedFormat: 'umedt-json',
      detectedFormatLabelAr: 'JSON File',
      document: null,
      stats: { nodeCount: 0, edgeCount: 0, maxDepth: 0, trimmedLongNodes: 0 },
      warnings: [],
      error: 'JSON content must be a valid object or node tree.'
    };
  }

  // Unwrap envelope if exported from UMEDT wrapper ({ exportType, mindMap: {...} })
  const obj =
    (parsed as Record<string, unknown>).mindMap &&
    typeof (parsed as Record<string, unknown>).mindMap === 'object'
      ? ((parsed as Record<string, unknown>).mindMap as Record<string, unknown>)
      : (parsed as Record<string, unknown>);

  // Case 1: Flat nodes (+ optional edges) format (UMEDT native or graph JSON)
  if (Array.isArray(obj.nodes)) {
    const rawNodes = obj.nodes as Array<Record<string, unknown>>;
    const rawEdges = Array.isArray(obj.edges)
      ? (obj.edges as Array<Record<string, unknown>>)
      : Array.isArray(obj.links)
        ? (obj.links as Array<Record<string, unknown>>)
        : Array.isArray(obj.connections)
          ? (obj.connections as Array<Record<string, unknown>>)
          : [];

    const nodes: MindMapNode[] = [];
    const seenIds = new Set<string>();

    rawNodes.forEach((rn, idx) => {
      const rawId = String(rn.id ?? `n-${idx + 1}`).trim() || `n-${idx + 1}`;
      const id = seenIds.has(rawId) ? `${rawId}-${idx}` : rawId;
      seenIds.add(id);

      const rawLabel = String(
        rn.label ?? rn.title ?? rn.name ?? rn.text ?? `Node ${idx + 1}`
      );
      const condensed = condenseNodeText(
        rawLabel,
        typeof rn.sublabel === 'string'
          ? rn.sublabel
          : typeof rn.subtitle === 'string'
            ? rn.subtitle
            : typeof rn.ar === 'string'
              ? rn.ar
              : undefined,
        typeof rn.note === 'string'
          ? rn.note
          : typeof rn.description === 'string'
            ? rn.description
            : undefined
      );
      if (condensed.wasTrimmed) trimmedCount += 1;

      const parentId =
        typeof rn.parentId === 'string' && rn.parentId.trim()
          ? rn.parentId.trim()
          : typeof rn.parent === 'string' && rn.parent.trim()
            ? rn.parent.trim()
            : null;

      const pos =
        rn.position &&
        typeof rn.position === 'object' &&
        typeof (rn.position as Record<string, unknown>).x === 'number' &&
        typeof (rn.position as Record<string, unknown>).y === 'number'
          ? {
              x: Number((rn.position as Record<string, unknown>).x),
              y: Number((rn.position as Record<string, unknown>).y)
            }
          : undefined;

      nodes.push({
        id,
        label: condensed.label,
        sublabel: condensed.sublabel,
        note: condensed.note,
        parentId,
        role: normalizeRole(rn.role ?? rn.type ?? rn.category, condensed.label, parentId ? 1 : 0),
        order: typeof rn.order === 'number' ? rn.order : idx,
        shape: (MIND_MAP_VALID_SHAPES as readonly string[]).includes(String(rn.shape))
          ? (String(rn.shape) as MindMapNode['shape'])
          : undefined,
        color: typeof rn.color === 'string' && /^#[0-9a-f]{6}$/i.test(rn.color) ? rn.color : undefined,
        position: pos
      });
    });

    const edges: MindMapEdge[] = rawEdges
      .map((re, idx): MindMapEdge | null => {
        const sourceId = String(re.sourceId ?? re.source ?? re.from ?? '').trim();
        const targetId = String(re.targetId ?? re.target ?? re.to ?? '').trim();
        if (!sourceId || !targetId) return null;
        return {
          id: String(re.id ?? `e-${idx + 1}`),
          sourceId,
          targetId,
          label: typeof re.label === 'string' ? re.label.trim().slice(0, 32) : undefined,
          lineStyle: re.lineStyle === 'dashed' || re.dashed === true ? 'dashed' : 'solid',
          directed: re.directed !== false
        };
      })
      .filter((e): e is MindMapEdge => Boolean(e));

    // If graph JSON provided edges but no parentIds on non-root nodes, derive parentId tree via BFS
    const hasParentLinks = nodes.some((n) => Boolean(n.parentId));
    if (!hasParentLinks && edges.length > 0 && nodes.length > 1) {
      const targetCounts = new Map<string, number>();
      for (const e of edges) {
        targetCounts.set(e.targetId, (targetCounts.get(e.targetId) || 0) + 1);
      }
      const rootCandidate =
        (typeof obj.rootNodeId === 'string' ? obj.rootNodeId : null) ||
        nodes.find((n) => !targetCounts.has(n.id))?.id ||
        nodes[0].id;
      const visited = new Set<string>([rootCandidate]);
      const queue = [rootCandidate];
      const nodeById = new Map(nodes.map((n) => [n.id, n]));
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const e of edges) {
          if (e.sourceId === cur && !visited.has(e.targetId)) {
            visited.add(e.targetId);
            const tgtNode = nodeById.get(e.targetId);
            if (tgtNode) tgtNode.parentId = cur;
            queue.push(e.targetId);
          }
        }
      }
    }

    const fallbackStyle: MindMapStyle =
      edges.length >= Math.max(2, Math.floor(nodes.length * 0.4))
        ? 'medical_flow'
        : 'radial';
    const isNative = Boolean(obj.schemaVersion || obj.rootNodeId);

    return finalizeDocument({
      title: String(obj.title ?? obj.name ?? nodes[0]?.label ?? 'Mind Map'),
      titleEn: typeof obj.titleEn === 'string' ? obj.titleEn : undefined,
      subtitle: typeof obj.subtitle === 'string' ? obj.subtitle : undefined,
      style: options?.preferredStyle || normalizeStyle(obj.style ?? obj.layout, fallbackStyle),
      nodes,
      edges,
      rootNodeId: typeof obj.rootNodeId === 'string' ? obj.rootNodeId : undefined,
      linkedTopicId:
        options?.linkedTopicId ||
        (typeof obj.linkedTopicId === 'string' ? obj.linkedTopicId : undefined),
      detectedFormat: isNative ? 'umedt-json' : 'graph-json',
      detectedFormatLabelAr: isNative ? 'UMEDT Mind Map JSON' : 'JSON (Nodes & Edges)',
      trimmedCount,
      warnings
    });
  }

  // Case 2: Nested tree JSON ({ title / name / label, children / branches / subtopics / nodes: [...] })
  const nodes: MindMapNode[] = [];
  const edges: MindMapEdge[] = [];
  let seq = 0;

  const rootObj =
    obj.root && typeof obj.root === 'object'
      ? (obj.root as Record<string, unknown>)
      : obj;

  const visitTree = (
    item: unknown,
    parentId: string | null,
    depth: number,
    order: number
  ) => {
    seq += 1;
    const id = `n-${seq}`;

    if (typeof item === 'string' || typeof item === 'number') {
      const condensed = condenseNodeText(String(item));
      if (condensed.wasTrimmed) trimmedCount += 1;
      nodes.push({
        id,
        label: condensed.label,
        sublabel: condensed.sublabel,
        note: condensed.note,
        parentId,
        role: inferMedicalRoleFromText(condensed.label, depth),
        order
      });
      return;
    }

    if (!item || typeof item !== 'object') return;
    const rec = item as Record<string, unknown>;
    const rawLabel = String(
      rec.label ?? rec.title ?? rec.name ?? rec.topic ?? rec.text ?? `Branch ${seq}`
    );
    const condensed = condenseNodeText(
      rawLabel,
      typeof rec.sublabel === 'string'
        ? rec.sublabel
        : typeof rec.subtitle === 'string'
          ? rec.subtitle
          : typeof rec.ar === 'string'
            ? rec.ar
            : undefined,
      typeof rec.note === 'string'
        ? rec.note
        : typeof rec.description === 'string'
          ? rec.description
          : undefined
    );
    if (condensed.wasTrimmed) trimmedCount += 1;

    nodes.push({
      id,
      label: condensed.label,
      sublabel: condensed.sublabel,
      note: condensed.note,
      parentId,
      role: normalizeRole(rec.role ?? rec.type, condensed.label, depth),
      order,
      shape: (MIND_MAP_VALID_SHAPES as readonly string[]).includes(String(rec.shape))
        ? (String(rec.shape) as MindMapNode['shape'])
        : undefined,
      color:
        typeof rec.color === 'string' && /^#[0-9a-f]{6}$/i.test(rec.color.trim())
          ? rec.color.trim()
          : undefined
    });

    if (parentId && typeof rec.edgeLabel === 'string' && rec.edgeLabel.trim()) {
      edges.push({
        id: `e-${parentId}-${id}`,
        sourceId: parentId,
        targetId: id,
        label: rec.edgeLabel.trim().slice(0, 32),
        directed: true,
        lineStyle: 'solid'
      });
    }

    const rawKids =
      rec.children ?? rec.branches ?? rec.subtopics ?? rec.items ?? rec.subnodes;
    if (Array.isArray(rawKids)) {
      rawKids.forEach((child, idx) => visitTree(child, id, depth + 1, idx));
    }
  };

  visitTree(rootObj, null, 0, 0);

  return finalizeDocument({
    title: String(obj.title ?? obj.name ?? nodes[0]?.label ?? 'Mind Map'),
    titleEn: typeof obj.titleEn === 'string' ? obj.titleEn : undefined,
    subtitle: typeof obj.subtitle === 'string' ? obj.subtitle : undefined,
    style: options?.preferredStyle || normalizeStyle(obj.style ?? obj.layout, 'radial'),
    nodes,
    edges,
    rootNodeId: nodes[0]?.id,
    linkedTopicId: options?.linkedTopicId,
    detectedFormat: 'tree-json',
    detectedFormatLabelAr: 'Nested Tree JSON',
    trimmedCount,
    warnings
  });
}

function parseMedicalFlowText(
  lines: string[],
  options?: { preferredStyle?: MindMapStyle; linkedTopicId?: string }
): MindMapImportPreviewResult {
  const warnings: string[] = [];
  let trimmedCount = 0;
  let explicitTitle = '';

  const nodeIdByKey = new Map<string, string>();
  const nodes: MindMapNode[] = [];
  const edges: MindMapEdge[] = [];
  const edgeKeys = new Set<string>();

  const getOrCreateNode = (rawText: string, suggestedParent: string | null): string => {
    const cleaned = cleanMarkdownFormatting(rawText);
    const key = cleaned.toLowerCase();
    const existing = nodeIdByKey.get(key);
    if (existing) return existing;

    const id = `n-${nodes.length + 1}`;
    const condensed = condenseNodeText(cleaned);
    if (condensed.wasTrimmed) trimmedCount += 1;

    nodes.push({
      id,
      label: condensed.label,
      sublabel: condensed.sublabel,
      note: condensed.note,
      parentId: nodes.length === 0 ? null : suggestedParent,
      role: inferMedicalRoleFromText(condensed.label, nodes.length === 0 ? 0 : 1),
      order: nodes.length
    });
    nodeIdByKey.set(key, id);
    return id;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('```')) continue;

    const titleMatch = line.match(/^(?:#\s*|title\s*:\s*|العنوان\s*:\s*)(.+)$/i);
    if (titleMatch && !/(->|=>|-->|→)/.test(line)) {
      if (!explicitTitle) explicitTitle = cleanMarkdownFormatting(titleMatch[1]);
      continue;
    }

    // Split chain like: "A -> [causes] B -> C" or "A --> B => C"
    const arrowRegex = /\s*(?:--+>|==+>|->|=>|→)\s*/g;
    if (!arrowRegex.test(line)) continue;

    const segments = line
      .replace(/^[-*•\d.)]+\s*/, '')
      .split(/\s*(?:--+>|==+>|->|=>|→)\s*/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (segments.length < 2) continue;

    let prevId: string | null = null;
    for (let i = 0; i < segments.length; i++) {
      let segmentText = segments[i];
      let edgeLabel: string | undefined;

      // Support inline edge label syntax: "[causes] Target" or "(if +ve) Target"
      const labelMatch = segmentText.match(/^\[([^\]]{1,36})\]\s*(.+)$/);
      if (labelMatch) {
        edgeLabel = cleanMarkdownFormatting(labelMatch[1]);
        segmentText = labelMatch[2].trim();
      }

      if (!segmentText) continue;
      const curId = getOrCreateNode(segmentText, prevId);

      if (prevId && prevId !== curId) {
        const edgeKey = `${prevId}::${curId}`;
        if (!edgeKeys.has(edgeKey)) {
          edgeKeys.add(edgeKey);
          edges.push({
            id: `e-${edges.length + 1}`,
            sourceId: prevId,
            targetId: curId,
            label: edgeLabel,
            directed: true,
            lineStyle: 'solid'
          });
        }
      }
      prevId = curId;
    }
  }

  return finalizeDocument({
    title: explicitTitle || nodes[0]?.label || 'Medical Flow Map',
    style: options?.preferredStyle || 'medical_flow',
    nodes,
    edges,
    rootNodeId: nodes[0]?.id,
    linkedTopicId: options?.linkedTopicId,
    detectedFormat: 'flow-text',
    detectedFormatLabelAr: 'Medical Flow Text (Arrows)',
    trimmedCount,
    warnings
  });
}

function parseOutlineOrMarkdown(
  rawText: string,
  options?: { preferredStyle?: MindMapStyle; linkedTopicId?: string }
): MindMapImportPreviewResult {
  const warnings: string[] = [];
  let trimmedCount = 0;

  // Strip surrounding markdown code fences if someone pasted ```markdown ... ```
  const unfenced = rawText
    .trim()
    .replace(/^```(?:markdown|md|txt|text)?\s*\n?/i, '')
    .replace(/\n?```$/i, '');

  const rawLines = unfenced.split(/\r?\n/);
  const nonEmptyLines = rawLines.filter((l) => l.trim().length > 0);

  // Detect Medical Flow text if arrows appear on multiple lines (or on the primary content lines)
  const arrowLineCount = nonEmptyLines.filter((l) =>
    /(?:--+>|==+>|->|=>|→)/.test(l)
  ).length;
  if (arrowLineCount >= 2 || (arrowLineCount === 1 && nonEmptyLines.length <= 3)) {
    const flowResult = parseMedicalFlowText(nonEmptyLines, options);
    if (flowResult.success && flowResult.document && flowResult.document.nodes.length >= 2) {
      return flowResult;
    }
  }

  let hasMarkdownSyntax = false;
  interface ParsedOutlineLine {
    level: number;
    text: string;
    isHeading: boolean;
  }

  const parsedLines: ParsedOutlineLine[] = [];
  let activeHeadingLevel = 0;

  for (const rawLine of rawLines) {
    if (!rawLine.trim()) continue;
    // Skip markdown horizontal rules or code fence lines
    if (/^\s*(?:---|===|\*\*\*|```)/.test(rawLine)) continue;

    // 1. Markdown Heading (# .. ######)
    const headingMatch = rawLine.match(/^\s*(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      hasMarkdownSyntax = true;
      const hLevel = headingMatch[1].length;
      activeHeadingLevel = hLevel;
      parsedLines.push({
        level: hLevel - 1,
        text: headingMatch[2].trim(),
        isHeading: true
      });
      continue;
    }

    // 2. ASCII tree connectors (├──, └──, │)
    const asciiMatch = rawLine.match(/^([│|\s]*)(?:├──|└──|├--|└--|\+--)\s*(.+)$/);
    if (asciiMatch) {
      const prefix = asciiMatch[1].replace(/\t/g, '    ');
      const indentDepth = Math.floor(prefix.length / 2) + 1;
      parsedLines.push({
        level: Math.max(1, indentDepth),
        text: asciiMatch[2].trim(),
        isHeading: false
      });
      continue;
    }

    // 3. Bullet list (-, *, +, •, ◦, ▪)
    const bulletMatch = rawLine.match(/^(\s*)[-*+•◦▪]\s+(.+)$/);
    if (bulletMatch) {
      hasMarkdownSyntax = true;
      const spaces = bulletMatch[1].replace(/\t/g, '  ').length;
      const indentLevel = Math.floor(spaces / 2);
      const base = activeHeadingLevel > 0 ? activeHeadingLevel : 1;
      parsedLines.push({
        level: base + indentLevel,
        text: bulletMatch[2].trim(),
        isHeading: false
      });
      continue;
    }

    // 4. Numbered hierarchy (1., 1.1, 1.2.3, A))
    const multiNumMatch = rawLine.match(/^(\s*)(\d+(?:\.\d+)+)[.)]?\s+(.+)$/);
    if (multiNumMatch) {
      const partsCount = multiNumMatch[2].split('.').length;
      parsedLines.push({
        level: Math.max(1, partsCount),
        text: multiNumMatch[3].trim(),
        isHeading: false
      });
      continue;
    }

    const numMatch = rawLine.match(/^(\s*)(?:\d+|[a-zA-Z])[.)]\s+(.+)$/);
    if (numMatch) {
      const spaces = numMatch[1].replace(/\t/g, '  ').length;
      const indentLevel = Math.floor(spaces / 2);
      const base = activeHeadingLevel > 0 ? activeHeadingLevel : 1;
      parsedLines.push({
        level: base + indentLevel,
        text: numMatch[2].trim(),
        isHeading: false
      });
      continue;
    }

    // 5. Plain indented line
    const indentMatch = rawLine.match(/^(\s*)(.+)$/);
    if (indentMatch) {
      const spaces = indentMatch[1].replace(/\t/g, '  ').length;
      const text = indentMatch[2].trim();
      if (parsedLines.length === 0 && spaces === 0) {
        parsedLines.push({ level: 0, text, isHeading: true });
        activeHeadingLevel = 1;
      } else {
        const indentLevel = Math.floor(spaces / 2);
        const level =
          spaces > 0
            ? Math.max(1, indentLevel)
            : activeHeadingLevel > 0
              ? activeHeadingLevel
              : 1;
        parsedLines.push({ level, text, isHeading: false });
      }
    }
  }

  if (parsedLines.length === 0) {
    return {
      success: false,
      detectedFormat: 'indented-text',
      detectedFormatLabelAr: 'Structured Text',
      document: null,
      stats: { nodeCount: 0, edgeCount: 0, maxDepth: 0, trimmedLongNodes: 0 },
      warnings: [],
      error: 'Text is empty or does not contain a valid mind map structure.'
    };
  }

  // Normalize levels so the root sits cleanly at level 0
  const minLevel = Math.min(...parsedLines.map((l) => l.level));
  const normalizedLines = parsedLines.map((l) => ({
    ...l,
    level: l.level - minLevel
  }));

  // If multiple level-0 items exist, synthesize a clean root wrapper
  const topLevelCount = normalizedLines.filter((l) => l.level === 0).length;
  const nodes: MindMapNode[] = [];
  const stack: Array<{ level: number; id: string }> = [];

  if (topLevelCount > 1) {
    const rootId = 'n-root';
    nodes.push({
      id: rootId,
      label: 'Medical Mind Map',
      parentId: null,
      role: 'root',
      order: 0
    });
    stack.push({ level: -1, id: rootId });
  }

  normalizedLines.forEach((line, idx) => {
    const id = `n-${nodes.length + 1}`;
    while (stack.length > 0 && stack[stack.length - 1].level >= line.level) {
      stack.pop();
    }
    const parentId = stack.length > 0 ? stack[stack.length - 1].id : null;
    const depth = stack.length;

    const condensed = condenseNodeText(line.text);
    if (condensed.wasTrimmed) trimmedCount += 1;

    nodes.push({
      id,
      label: condensed.label,
      sublabel: condensed.sublabel,
      note: condensed.note,
      parentId,
      role: inferMedicalRoleFromText(condensed.label, depth),
      order: idx
    });
    stack.push({ level: line.level, id });
  });

  const maxDepth = computeMaxDepth(nodes, nodes[0].id);
  const autoStyle: MindMapStyle = maxDepth >= 3 ? 'hierarchical' : 'radial';

  return finalizeDocument({
    title: nodes[0]?.label || 'Mind Map',
    style: options?.preferredStyle || autoStyle,
    nodes,
    edges: [],
    rootNodeId: nodes[0]?.id,
    linkedTopicId: options?.linkedTopicId,
    detectedFormat: hasMarkdownSyntax ? 'markdown' : 'indented-text',
    detectedFormatLabelAr: hasMarkdownSyntax
      ? 'Markdown (Headings & Lists)'
      : 'Hierarchical Text (TXT / ChatGPT / Gemini)',
    trimmedCount,
    warnings
  });
}

/**
 * Universal parser for Mind Map imports:
 * Accepts JSON (UMEDT native, nested tree, graph, fenced AI JSON),
 * Markdown (# headings + nested bullets), TXT outlines, ASCII trees, and Flow arrows (`A -> B`).
 */
export function parseMindMapInput(
  rawInput: string,
  options?: {
    fileName?: string;
    preferredStyle?: MindMapStyle;
    linkedTopicId?: string;
  }
): MindMapImportPreviewResult {
  const text = String(rawInput || '').trim();
  if (!text) {
    return {
      success: false,
      detectedFormat: 'indented-text',
      detectedFormatLabelAr: 'Empty Text',
      document: null,
      stats: { nodeCount: 0, edgeCount: 0, maxDepth: 0, trimmedLongNodes: 0 },
      warnings: [],
      error: 'Please paste mind map text or upload a JSON / Markdown / TXT file.'
    };
  }

  const fileLower = (options?.fileName || '').toLowerCase();
  const extractedJson = extractJsonBlockFromText(text);

  // JSON has absolute precedence. A successfully parsed JSON document is never
  // reinterpreted as TXT/Markdown, even when its schema is invalid.
  if (extractedJson) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(extractedJson);
    } catch (error) {
      return parseJsonMindMap(extractedJson, options);
    }
    const candidate =
      parsedJson && typeof parsedJson === 'object' && !Array.isArray(parsedJson)
        ? ((parsedJson as Record<string, unknown>).mindMap &&
            typeof (parsedJson as Record<string, unknown>).mindMap === 'object'
            ? (parsedJson as Record<string, unknown>).mindMap
            : parsedJson)
        : parsedJson;
    if (candidate && typeof candidate === 'object' &&
        (candidate as Record<string, unknown>).schemaVersion !== undefined) {
      const validationError = validateUnifiedMindMapJson(candidate);
      if (validationError) {
        return {
          success: false,
          detectedFormat: 'umedt-json',
          detectedFormatLabelAr: 'Unified JSON File',
          document: null,
          stats: { nodeCount: 0, edgeCount: 0, maxDepth: 0, trimmedLongNodes: 0 },
          warnings: [],
          error: validationError
        };
      }
    }
    return parseJsonMindMap(extractedJson, options);
  }

  // Explicit JSON uploads must not silently fall through to a one-node text map.
  if (fileLower.endsWith('.json') || text.startsWith('{') || text.startsWith('[') || text.startsWith('```')) {
    return {
      success: false,
      detectedFormat: 'umedt-json',
      detectedFormatLabelAr: 'JSON File',
      document: null,
      stats: { nodeCount: 0, edgeCount: 0, maxDepth: 0, trimmedLongNodes: 0 },
      warnings: [],
      error: 'No valid JSON object could be found in the file. Check the content and outer braces.'
    };
  }

  return parseOutlineOrMarkdown(text, options);
}

export interface ImportAndSaveMindMapOptions {
  fileName?: string;
  preferredStyle?: MindMapStyle;
  linkedTopicId?: string;
  colorMode?: MindMapColorMode;
}

export function importAndSaveMindMap(
  rawInput: string,
  options?: ImportAndSaveMindMapOptions
): MindMapImportPreviewResult {
  const result = parseMindMapInput(rawInput, {
    fileName: options?.fileName,
    preferredStyle: options?.preferredStyle,
    linkedTopicId: options?.linkedTopicId
  });
  if (!result.success || !result.document) {
    return result;
  }
  const normalizedDoc: MindMapDocument = {
    ...result.document,
    style: options?.preferredStyle || result.document.style,
    colorMode: options?.colorMode || result.document.colorMode || 'role',
    linkedTopicId: options?.linkedTopicId || result.document.linkedTopicId
  };
  const savedList = upsertMindMap(normalizedDoc);
  const saved = savedList.find((m) => m.id === normalizedDoc.id) || normalizedDoc;
  return {
    ...result,
    document: saved
  };
}

