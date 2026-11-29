import { MindMapColorMode, MindMapDocument, MindMapNode, MindMapNodeRole } from '../types/mindMap';

export type { MindMapColorMode };

export interface MindMapNodeColors {
  fill: string;
  stroke: string;
  text: string;
  badgeFill?: string;
  badgeStroke?: string;
  badgeText?: string;
  connectorStroke?: string;
}

export const MIND_MAP_COLOR_MODES: Array<{
  id: MindMapColorMode;
  labelAr: string;
  shortLabelAr: string;
}> = [
  { id: 'branch', labelAr: 'تلوين كل قسم / فرع', shortLabelAr: 'كل قسم' },
  { id: 'single', labelAr: 'لون واحد موحد', shortLabelAr: 'لون موحد' },
  { id: 'card', labelAr: 'تلوين كل بطاقة', shortLabelAr: 'كل بطاقة' },
  { id: 'level', labelAr: 'حسب المستوى الهرمي', shortLabelAr: 'حسب المستوى' },
  { id: 'role', labelAr: 'حسب الدور الطبي', shortLabelAr: 'الدور الطبي' }
];

export const MIND_MAP_COLOR_SWATCHES = [
  { name: 'Indigo', base: '#4338ca', shades: ['#4338ca', '#3730a3', '#312e81', '#1e1b4b'] },
  { name: 'Blue', base: '#1d4ed8', shades: ['#1d4ed8', '#1e40af', '#1e3a8a', '#172554'] },
  { name: 'Teal', base: '#0f766e', shades: ['#0f766e', '#115e59', '#134e4a', '#164e63'] },
  { name: 'Emerald', base: '#047857', shades: ['#047857', '#065f46', '#064e3b', '#022c22'] },
  { name: 'Violet', base: '#6d28d9', shades: ['#6d28d9', '#5b21b6', '#4c1d95', '#2e1065'] },
  { name: 'Rose', base: '#be123c', shades: ['#be123c', '#9f1239', '#881337', '#4c0519'] },
  { name: 'Amber', base: '#b45309', shades: ['#b45309', '#92400e', '#78350f', '#451a03'] },
  { name: 'Cyan', base: '#0e7490', shades: ['#0e7490', '#155e75', '#164e63', '#083344'] }
] as const;

/**
 * Hierarchy-level palette matching the NotebookLM reference image progression:
 * Level 0 (Root): Periwinkle / Soft Indigo
 * Level 1: Slate / Cornflower Blue
 * Level 2: Seafoam Teal / Cyan
 * Level 3: Mint / Emerald Green
 * Level 4+: Fresh Sage / Forest Green
 */
export const HIERARCHY_LEVEL_COLORS: MindMapNodeColors[] = [
  {
    // Depth 0: Root (Periwinkle Indigo)
    fill: '#363f78',
    stroke: '#818cf8',
    text: '#eef2ff',
    badgeFill: '#2d3566',
    badgeStroke: '#818cf8',
    badgeText: '#c7d2fe',
    connectorStroke: '#818cf8'
  },
  {
    // Depth 1: First-level branches (Slate / Cornflower Blue)
    fill: '#243c60',
    stroke: '#60a5fa',
    text: '#eff6ff',
    badgeFill: '#1d3150',
    badgeStroke: '#60a5fa',
    badgeText: '#bfdbfe',
    connectorStroke: '#60a5fa'
  },
  {
    // Depth 2: Second-level nodes (Seafoam Teal / Cyan)
    fill: '#174b4b',
    stroke: '#2dd4bf',
    text: '#f0fdfa',
    badgeFill: '#123d3d',
    badgeStroke: '#2dd4bf',
    badgeText: '#99f6e4',
    connectorStroke: '#2dd4bf'
  },
  {
    // Depth 3: Third-level nodes (Emerald / Mint Green)
    fill: '#154e39',
    stroke: '#34d399',
    text: '#ecfdf5',
    badgeFill: '#103e2d',
    badgeStroke: '#34d399',
    badgeText: '#a7f3d0',
    connectorStroke: '#34d399'
  },
  {
    // Depth 4+: Deeper levels (Sage / Leaf Green)
    fill: '#1a5534',
    stroke: '#4ade80',
    text: '#f0fdf4',
    badgeFill: '#144429',
    badgeStroke: '#4ade80',
    badgeText: '#bbf7d0',
    connectorStroke: '#4ade80'
  }
];

// Distinct hues are assigned per first-level branch. Descendants retain the branch hue
// while progressively darkening, so sibling branches are easy to distinguish at a glance.
const BRANCH_PALETTE = [
  '#2563eb', // blue
  '#9333ea', // violet
  '#db2777', // pink
  '#ea580c', // orange
  '#0891b2', // cyan
  '#65a30d', // lime
  '#dc2626', // red
  '#0d9488', // teal
  '#a16207', // amber
  '#4f46e5'  // indigo
] as const;

const CARD_PALETTE = [
  '#2563eb', // royal blue
  '#0d9488', // teal
  '#7c3aed', // violet
  '#db2777', // rose pink
  '#ea580c', // warm orange
  '#0284c7', // sky blue
  '#059669', // emerald
  '#9333ea', // purple
  '#d97706', // amber
  '#4f46e5', // indigo
  '#be123c', // crimson
  '#0891b2'  // cyan
] as const;

function getTopLevelBranchIndex(
  doc: Pick<MindMapDocument, 'nodes' | 'rootNodeId'>,
  node: MindMapNode
): number {
  const byId = new Map(doc.nodes.map((item) => [item.id, item]));
  const rootId = doc.rootNodeId || doc.nodes.find((item) => !item.parentId)?.id;
  if (!rootId || node.id === rootId) return -1;
  let current = node;
  const seen = new Set<string>();
  while (current.parentId && current.parentId !== rootId && !seen.has(current.id)) {
    seen.add(current.id);
    const parent = byId.get(current.parentId);
    if (!parent) break;
    current = parent;
  }
  if (current.parentId === rootId) {
    const branches = doc.nodes
      .filter((item) => item.parentId === rootId)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    return Math.max(0, branches.findIndex((item) => item.id === current.id));
  }
  return Math.max(0, doc.nodes.findIndex((item) => item.id === current.id));
}

const ROLE_COLORS: Record<MindMapNodeRole, MindMapNodeColors> = {
  root: HIERARCHY_LEVEL_COLORS[0],
  concept: HIERARCHY_LEVEL_COLORS[1],
  mechanism: HIERARCHY_LEVEL_COLORS[2],
  diagnosis: {
    fill: '#3b245e',
    stroke: '#c4b5fd',
    text: '#f5f3ff',
    badgeFill: '#2e1b4b',
    badgeStroke: '#c4b5fd',
    badgeText: '#ddd6fe',
    connectorStroke: '#a78bfa'
  },
  treatment: HIERARCHY_LEVEL_COLORS[3],
  warning: {
    fill: '#4c1424',
    stroke: '#fda4af',
    text: '#fff1f2',
    badgeFill: '#3b0f1c',
    badgeStroke: '#fda4af',
    badgeText: '#fecdd3',
    connectorStroke: '#fb7185'
  }
};

export function getNodeHierarchyDepth(
  doc: Pick<MindMapDocument, 'nodes' | 'rootNodeId'>,
  node: MindMapNode
): number {
  if (node.id === doc.rootNodeId || node.role === 'root' || !node.parentId) {
    return 0;
  }
  const byId = new Map(doc.nodes.map((item) => [item.id, item]));
  let current: MindMapNode | undefined = node;
  let depth = 0;
  const visited = new Set<string>([node.id]);
  while (current && current.parentId && !visited.has(current.parentId)) {
    visited.add(current.parentId);
    depth += 1;
    if (current.parentId === doc.rootNodeId) break;
    current = byId.get(current.parentId);
  }
  return depth;
}

function buildPaletteFromBaseHex(baseHex: string): MindMapNodeColors {
  const stroke = lightenHex(baseHex, 0.34);
  const badgeFill = darkenHex(baseHex, 0.16);
  return {
    fill: baseHex,
    stroke,
    text: '#f8fafc',
    badgeFill,
    badgeStroke: stroke,
    badgeText: '#f8fafc',
    connectorStroke: stroke
  };
}

export function getMindMapNodeColors(
  doc: Pick<MindMapDocument, 'nodes' | 'rootNodeId' | 'colorMode'>,
  node: MindMapNode,
  explicitDepth?: number
): MindMapNodeColors {
  const mode: MindMapColorMode = doc.colorMode || 'branch';

  // In single/unified color mode, use the root node's custom color (if set) or a unified deep slate-blue theme for every card
  if (mode === 'single') {
    const rootNode =
      doc.nodes.find((item) => item.id === doc.rootNodeId) ||
      doc.nodes.find((item) => !item.parentId);
    const unifiedHex =
      rootNode?.color && /^#[0-9a-f]{6}$/i.test(rootNode.color)
        ? rootNode.color
        : '#1e3a8a';
    return buildPaletteFromBaseHex(unifiedHex);
  }

  // Per-node manual color override takes precedence in non-single modes
  if (node.color && /^#[0-9a-f]{6}$/i.test(node.color)) {
    return buildPaletteFromBaseHex(node.color);
  }

  if (mode === 'role') {
    return ROLE_COLORS[node.role] || ROLE_COLORS.concept;
  }

  const depth =
    typeof explicitDepth === 'number'
      ? explicitDepth
      : getNodeHierarchyDepth(doc, node);

  if (mode === 'level') {
    return HIERARCHY_LEVEL_COLORS[
      Math.min(Math.max(0, depth), HIERARCHY_LEVEL_COLORS.length - 1)
    ];
  }

  if (mode === 'card') {
    if (depth === 0) return HIERARCHY_LEVEL_COLORS[0];
    const nodeIdx = Math.max(0, doc.nodes.findIndex((item) => item.id === node.id));
    const cardHex = CARD_PALETTE[nodeIdx % CARD_PALETTE.length] || CARD_PALETTE[0];
    return buildPaletteFromBaseHex(cardHex);
  }

  // Default: 'branch' (color each main section/branch with its own hue family)
  if (depth === 0) return HIERARCHY_LEVEL_COLORS[0];

  const branchIndex = getTopLevelBranchIndex(doc, node);
  const branchColor = BRANCH_PALETTE[branchIndex % BRANCH_PALETTE.length] || BRANCH_PALETTE[0];
  const shadeDepth = Math.min(Math.max(0, depth - 1), 3);
  const fill = shadeDepth === 0 ? branchColor : darkenHex(branchColor, 0.12 + (shadeDepth - 1) * 0.1);
  const stroke = lightenHex(branchColor, 0.32);
  const badgeFill = darkenHex(fill, 0.18);
  return {
    fill,
    stroke,
    text: '#f8fafc',
    badgeFill,
    badgeStroke: stroke,
    badgeText: '#f8fafc',
    connectorStroke: stroke
  };
}

function lightenHex(hex: string, amount: number): string {
  const value = parseInt(hex.slice(1), 16);
  const mix = (part: number) => Math.round(part + (255 - part) * amount);
  const r = mix((value >> 16) & 255);
  const g = mix((value >> 8) & 255);
  const b = mix(value & 255);
  return '#' + [r, g, b].map((part) => part.toString(16).padStart(2, '0')).join('');
}

function darkenHex(hex: string, amount: number): string {
  const value = parseInt(hex.slice(1), 16);
  const factor = 1 - amount;
  const r = Math.round(((value >> 16) & 255) * factor);
  const g = Math.round(((value >> 8) & 255) * factor);
  const b = Math.round((value & 255) * factor);
  return '#' + [r, g, b].map((part) => part.toString(16).padStart(2, '0')).join('');
}

