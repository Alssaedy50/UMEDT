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
  { id: 'branch', labelAr: 'Color by Branch', shortLabelAr: 'By Branch' },
  { id: 'single', labelAr: 'Single Unified Color', shortLabelAr: 'Unified' },
  { id: 'card', labelAr: 'Color Each Card', shortLabelAr: 'Per Card' },
  { id: 'level', labelAr: 'By Hierarchy Level', shortLabelAr: 'By Level' },
  { id: 'role', labelAr: 'By Clinical Role', shortLabelAr: 'By Role' }
];

export const MIND_MAP_COLOR_SWATCHES = [
  { name: 'Indigo', base: '#4338ca', shades: ['#4338ca', '#3730a3', '#312e81', '#1e1b4b'] },
  { name: 'Royal Blue', base: '#1d4ed8', shades: ['#1d4ed8', '#1e40af', '#1e3a8a', '#172554'] },
  { name: 'Sky', base: '#0369a1', shades: ['#0369a1', '#075985', '#0c4a6e', '#082f49'] },
  { name: 'Cyan', base: '#0e7490', shades: ['#0e7490', '#155e75', '#164e63', '#083344'] },
  { name: 'Teal', base: '#0f766e', shades: ['#0f766e', '#115e59', '#134e4a', '#042f2e'] },
  { name: 'Emerald', base: '#047857', shades: ['#047857', '#065f46', '#064e3b', '#022c22'] },
  { name: 'Green', base: '#15803d', shades: ['#15803d', '#166534', '#14532d', '#052e16'] },
  { name: 'Lime', base: '#4d7c0f', shades: ['#4d7c0f', '#3f6212', '#365314', '#1a2e05'] },
  { name: 'Amber', base: '#b45309', shades: ['#b45309', '#92400e', '#78350f', '#451a03'] },
  { name: 'Orange', base: '#c2410c', shades: ['#c2410c', '#9a3412', '#7c2d12', '#431407'] },
  { name: 'Coral', base: '#b91c1c', shades: ['#b91c1c', '#991b1b', '#7f1d1d', '#450a0a'] },
  { name: 'Rose', base: '#be123c', shades: ['#be123c', '#9f1239', '#881337', '#4c0519'] },
  { name: 'Pink', base: '#be185d', shades: ['#be185d', '#9d174d', '#831843', '#500724'] },
  { name: 'Fuchsia', base: '#a21caf', shades: ['#a21caf', '#86198f', '#701a75', '#4a044e'] },
  { name: 'Purple', base: '#7e22ce', shades: ['#7e22ce', '#6b21a8', '#581c87', '#3b0764'] },
  { name: 'Violet', base: '#6d28d9', shades: ['#6d28d9', '#5b21b6', '#4c1d95', '#2e1065'] },
  { name: 'Plum', base: '#5b21b6', shades: ['#5b21b6', '#4c1d95', '#3b0764', '#270545'] },
  { name: 'Slate Blue', base: '#334155', shades: ['#334155', '#1e293b', '#0f172a', '#020617'] }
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

// Distinct hues assigned per first-level branch. Descendants retain the branch hue
// while progressively shifting shade, so sibling branches are easy to distinguish at a glance.
const BRANCH_PALETTE = [
  '#2563eb', // royal blue
  '#9333ea', // purple
  '#db2777', // rose pink
  '#ea580c', // orange
  '#0891b2', // cyan
  '#65a30d', // lime
  '#dc2626', // red
  '#0d9488', // teal
  '#ca8a04', // gold amber
  '#4f46e5', // indigo
  '#059669', // emerald
  '#c026d3', // fuchsia
  '#0284c7', // sky blue
  '#e11d48', // crimson
  '#7c3aed', // violet
  '#16a34a', // green
  '#d97706', // warm amber
  '#2dd4bf', // seafoam
  '#9f1239', // burgundy
  '#1d4ed8'  // deep blue
] as const;

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const light = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  let rPrime = 0;
  let gPrime = 0;
  let bPrime = 0;
  if (hue < 60) {
    rPrime = c;
    gPrime = x;
  } else if (hue < 120) {
    rPrime = x;
    gPrime = c;
  } else if (hue < 180) {
    gPrime = c;
    bPrime = x;
  } else if (hue < 240) {
    gPrime = x;
    bPrime = c;
  } else if (hue < 300) {
    rPrime = x;
    bPrime = c;
  } else {
    rPrime = c;
    bPrime = x;
  }
  const r = Math.round((rPrime + m) * 255);
  const g = Math.round((gPrime + m) * 255);
  const b = Math.round((bPrime + m) * 255);
  return '#' + [r, g, b].map((part) => part.toString(16).padStart(2, '0')).join('');
}

/**
 * Generates a deterministic, non-repeating, high-contrast dark-card color for every card index
 * using the Golden Angle (137.508 deg) and multi-tier saturation/lightness modulation.
 * Even on maps with 100+ nodes, every card receives a unique hex color.
 */
export function generateUniqueCardHex(index: number): string {
  const safeIndex = Math.max(0, index);
  const goldenHue = (safeIndex * 137.50776405 + 212) % 360;
  const satTiers = [74, 62, 82, 56, 70, 66, 78];
  const lightTiers = [34, 41, 29, 38, 32, 43, 36];
  const s = satTiers[safeIndex % satTiers.length];
  const l = lightTiers[Math.floor(safeIndex / 3) % lightTiers.length];
  return hslToHex(goldenHue, s, l);
}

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

export const ROLE_COLORS: Record<MindMapNodeRole, MindMapNodeColors> = {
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
  const stroke = lightenHex(baseHex, 0.36);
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

function applyNodeBorderOverride(
  palette: MindMapNodeColors,
  node: MindMapNode
): MindMapNodeColors {
  if (node.borderColor && /^#[0-9a-f]{6}$/i.test(node.borderColor)) {
    return {
      ...palette,
      stroke: node.borderColor,
      badgeStroke: node.borderColor
    };
  }
  return palette;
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
    return applyNodeBorderOverride(buildPaletteFromBaseHex(unifiedHex), node);
  }

  // Per-node manual color override takes precedence in non-single modes
  if (node.color && /^#[0-9a-f]{6}$/i.test(node.color)) {
    return applyNodeBorderOverride(buildPaletteFromBaseHex(node.color), node);
  }

  if (mode === 'role') {
    return applyNodeBorderOverride(ROLE_COLORS[node.role] || ROLE_COLORS.concept, node);
  }

  const depth =
    typeof explicitDepth === 'number'
      ? explicitDepth
      : getNodeHierarchyDepth(doc, node);

  if (mode === 'level') {
    return applyNodeBorderOverride(
      HIERARCHY_LEVEL_COLORS[
        Math.min(Math.max(0, depth), HIERARCHY_LEVEL_COLORS.length - 1)
      ],
      node
    );
  }

  if (mode === 'card') {
    const nodeIdx = Math.max(0, doc.nodes.findIndex((item) => item.id === node.id));
    const cardHex = generateUniqueCardHex(nodeIdx);
    return applyNodeBorderOverride(buildPaletteFromBaseHex(cardHex), node);
  }

  // Default: 'branch' (color each main section/branch with its own distinct hue family)
  if (depth === 0) return applyNodeBorderOverride(HIERARCHY_LEVEL_COLORS[0], node);

  const branchIndex = getTopLevelBranchIndex(doc, node);
  const branchColor =
    branchIndex < BRANCH_PALETTE.length
      ? BRANCH_PALETTE[branchIndex]
      : generateUniqueCardHex(branchIndex + 7);
  const shadeDepth = Math.min(Math.max(0, depth - 1), 3);
  const fill =
    shadeDepth === 0
      ? branchColor
      : darkenHex(branchColor, 0.11 + (shadeDepth - 1) * 0.09);
  const stroke = lightenHex(branchColor, 0.34);
  const badgeFill = darkenHex(fill, 0.18);
  return applyNodeBorderOverride(
    {
      fill,
      stroke,
      text: '#f8fafc',
      badgeFill,
      badgeStroke: stroke,
      badgeText: '#f8fafc',
      connectorStroke: stroke
    },
    node
  );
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


