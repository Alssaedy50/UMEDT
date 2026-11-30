export type MindMapStyle = 'radial' | 'hierarchical' | 'medical_flow';
export type MindMapColorMode = 'branch' | 'single' | 'card' | 'level' | 'role';

export type MindMapNodeRole =
  | 'root'
  | 'concept'
  | 'mechanism'
  | 'diagnosis'
  | 'treatment'
  | 'warning';

export interface MindMapPoint {
  x: number;
  y: number;
}

export type MindMapNodeShape =
  | 'rounded'
  | 'pill'
  | 'diamond'
  | 'hexagon'
  | 'circle'
  | 'heart'
  | 'shield'
  | 'cloud'
  | 'cross'
  | 'octagon';

export const MIND_MAP_VALID_SHAPES: readonly MindMapNodeShape[] = [
  'rounded',
  'pill',
  'diamond',
  'hexagon',
  'circle',
  'heart',
  'shield',
  'cloud',
  'cross',
  'octagon'
] as const;

export const MIND_MAP_CARD_SHAPES: ReadonlyArray<{
  id: MindMapNodeShape;
  labelAr: string;
  shortLabelAr: string;
  category: 'geometric' | 'medical';
  icon: string;
}> = [
  { id: 'rounded', labelAr: 'مستطيل مستدير', shortLabelAr: 'مستدير', category: 'geometric', icon: '▭' },
  { id: 'pill', labelAr: 'كبسولة دوائية (بيضاوي)', shortLabelAr: 'كبسولة', category: 'geometric', icon: '💊' },
  { id: 'diamond', labelAr: 'مُعين هندسي', shortLabelAr: 'مُعين', category: 'geometric', icon: '◆' },
  { id: 'hexagon', labelAr: 'خلية سداسية', shortLabelAr: 'سداسي', category: 'geometric', icon: '⬡' },
  { id: 'circle', labelAr: 'دائري / بؤرة', shortLabelAr: 'دائري', category: 'geometric', icon: '●' },
  { id: 'heart', labelAr: 'قلب طبي (Cardio)', shortLabelAr: 'قلب طبي', category: 'medical', icon: '♥' },
  { id: 'shield', labelAr: 'درع مناعي / وقائي', shortLabelAr: 'درع مناعي', category: 'medical', icon: '🛡' },
  { id: 'cloud', labelAr: 'سحابة عصبية / دماغية', shortLabelAr: 'سحابة عصبية', category: 'medical', icon: '☁' },
  { id: 'cross', labelAr: 'شارة طبية / إسعاف', shortLabelAr: 'شارة طبية', category: 'medical', icon: '✚' },
  { id: 'octagon', labelAr: 'ثماني تحذيري / طوارئ', shortLabelAr: 'ثماني طوارئ', category: 'medical', icon: '🛑' }
] as const;

/**
 * Generates an exact, crisp SVG path `d` attribute for complex medical & geometric card shapes
 * within bounding box `[x, y, width, height]` so text remains centered and readable.
 */
export function buildMindMapShapePathD(
  shape: MindMapNodeShape,
  x: number,
  y: number,
  width: number,
  height: number
): string {
  const w = Math.max(16, width);
  const h = Math.max(16, height);
  const cx = x + w / 2;
  const cy = y + h / 2;

  if (shape === 'heart') {
    // Wide ergonomic medical heart card with generous center area for multi-line medical labels
    const topDipY = y + h * 0.17;
    const bottomTipY = y + h * 0.98;
    return [
      `M ${cx} ${topDipY}`,
      `C ${cx - w * 0.14} ${y - h * 0.04}, ${x - w * 0.04} ${y + h * 0.02}, ${x + w * 0.02} ${y + h * 0.36}`,
      `C ${x + w * 0.05} ${y + h * 0.64}, ${cx - w * 0.24} ${y + h * 0.84}, ${cx} ${bottomTipY}`,
      `C ${cx + w * 0.24} ${y + h * 0.84}, ${x + w * 0.95} ${y + h * 0.64}, ${x + w * 0.98} ${y + h * 0.36}`,
      `C ${x + w * 1.04} ${y + h * 0.02}, ${cx + w * 0.14} ${y - h * 0.04}, ${cx} ${topDipY}`,
      'Z'
    ].join(' ');
  }

  if (shape === 'shield') {
    // Smooth clinical immunity shield
    return [
      `M ${cx} ${y}`,
      `L ${x + w * 0.95} ${y + h * 0.12}`,
      `L ${x + w * 0.95} ${y + h * 0.54}`,
      `Q ${x + w * 0.95} ${y + h * 0.86} ${cx} ${y + h}`,
      `Q ${x + w * 0.05} ${y + h * 0.86} ${x + w * 0.05} ${y + h * 0.54}`,
      `L ${x + w * 0.05} ${y + h * 0.12}`,
      'Z'
    ].join(' ');
  }

  if (shape === 'cloud') {
    // Neural / thought cloud card with 8 balanced lobes around the perimeter
    return [
      `M ${x + w * 0.14} ${y + h * 0.78}`,
      `Q ${x - w * 0.02} ${y + h * 0.76} ${x + w * 0.03} ${cy}`,
      `Q ${x - w * 0.01} ${y + h * 0.22} ${x + w * 0.18} ${y + h * 0.2}`,
      `Q ${x + w * 0.26} ${y - h * 0.02} ${cx} ${y + h * 0.08}`,
      `Q ${x + w * 0.74} ${y - h * 0.02} ${x + w * 0.82} ${y + h * 0.2}`,
      `Q ${x + w * 1.01} ${y + h * 0.22} ${x + w * 0.97} ${cy}`,
      `Q ${x + w * 1.02} ${y + h * 0.76} ${x + w * 0.86} ${y + h * 0.78}`,
      `Q ${x + w * 0.76} ${y + h * 1.01} ${cx} ${y + h * 0.91}`,
      `Q ${x + w * 0.24} ${y + h * 1.01} ${x + w * 0.14} ${y + h * 0.78}`,
      'Z'
    ].join(' ');
  }

  if (shape === 'cross') {
    // Wide medical emblem / clinical plaque with notched cross corners
    const dx = Math.min(w * 0.12, 16);
    const dy = Math.min(h * 0.2, 12);
    return [
      `M ${x + dx} ${y}`,
      `L ${x + w - dx} ${y}`,
      `L ${x + w - dx} ${y + dy}`,
      `L ${x + w} ${y + dy}`,
      `L ${x + w} ${y + h - dy}`,
      `L ${x + w - dx} ${y + h - dy}`,
      `L ${x + w - dx} ${y + h}`,
      `L ${x + dx} ${y + h}`,
      `L ${x + dx} ${y + h - dy}`,
      `L ${x} ${y + h - dy}`,
      `L ${x} ${y + dy}`,
      `L ${x + dx} ${y + dy}`,
      'Z'
    ].join(' ');
  }

  if (shape === 'octagon') {
    // Emergency / high-alert octagon plaque
    const cxCut = Math.min(w * 0.15, 22);
    const cyCut = Math.min(h * 0.24, 15);
    return [
      `M ${x + cxCut} ${y}`,
      `L ${x + w - cxCut} ${y}`,
      `L ${x + w} ${y + cyCut}`,
      `L ${x + w} ${y + h - cyCut}`,
      `L ${x + w - cxCut} ${y + h}`,
      `L ${x + cxCut} ${y + h}`,
      `L ${x} ${y + h - cyCut}`,
      `L ${x} ${y + cyCut}`,
      'Z'
    ].join(' ');
  }

  if (shape === 'diamond') {
    return `M ${cx} ${y} L ${x + w} ${cy} L ${cx} ${y + h} L ${x} ${cy} Z`;
  }

  if (shape === 'hexagon') {
    return [
      `M ${x + w * 0.13} ${y}`,
      `L ${x + w * 0.87} ${y}`,
      `L ${x + w} ${cy}`,
      `L ${x + w * 0.87} ${y + h}`,
      `L ${x + w * 0.13} ${y + h}`,
      `L ${x} ${cy}`,
      'Z'
    ].join(' ');
  }

  return '';
}

export interface MindMapNode {
  id: string;
  /** Concise primary display label (kept short & clear for fast visual scanning) */
  label: string;
  /** Optional short secondary cue (e.g., Arabic translation, key value, or drug class) */
  sublabel?: string;
  /** Optional clinical note shown in a two-line card preview and fully in the inspector. */
  note?: string;
  /** Parent node ID for tree hierarchy; null/undefined for root or independent flow nodes */
  parentId: string | null;
  /** Semantic medical-academic role for dual-coded visual clarity */
  role: MindMapNodeRole;
  /** Optional sibling ordering */
  order?: number;
  /** Optional visual shape and persistent manual fill-color override for this node */
  shape?: MindMapNodeShape;
  color?: string;
  /** Optional custom border color, width (px), and stroke style for this node card */
  borderColor?: string;
  borderWidth?: number;
  borderStyle?: 'solid' | 'dashed' | 'dotted';
  /** Optional manual coordinates set when the user drags the node in the editor */
  position?: MindMapPoint;
}

export interface MindMapEdge {
  id: string;
  sourceId: string;
  targetId: string;
  /** Short relationship label (e.g. "يؤدي إلى", "يُثبّط", "First-line", "If +ve") */
  label?: string;
  /** Visual line type */
  lineStyle?: 'solid' | 'dashed';
  /** Whether to draw a directional arrowhead (defaults to true for flow & cross-links) */
  directed?: boolean;
}

export interface MindMapDocument {
  id: string;
  title: string;
  titleEn?: string;
  subtitle?: string;
  style: MindMapStyle;
  /** Automatic node palette: branch hierarchy by default, or semantic medical role. */
  colorMode?: MindMapColorMode;
  /** Dynamic arrow/connector thickness & head scale (e.g. 1 = small, 2 = medium, 3 = large, 4 = extra bold) */
  arrowSize?: number;
  /** Optional toggle to show directional arrowheads on tree/branch connectors as well */
  showTreeArrows?: boolean;
  /** Optional default border thickness and style across all cards */
  defaultBorderWidth?: number;
  defaultBorderStyle?: 'solid' | 'dashed' | 'dotted';
  rootNodeId: string;
  nodes: MindMapNode[];
  edges: MindMapEdge[];
  /** Optional local link to an in-app TopicArticle (strictly local, never synced to UMEDT-DATA) */
  linkedTopicId?: string;
  /** Optional short tags for local filtering */
  tags?: string[];
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
}

export type MindMapImportSourceFormat =
  | 'umedt-json'
  | 'tree-json'
  | 'graph-json'
  | 'markdown'
  | 'flow-text'
  | 'indented-text';

export interface MindMapImportPreviewResult {
  success: boolean;
  detectedFormat: MindMapImportSourceFormat;
  detectedFormatLabelAr: string;
  document: MindMapDocument | null;
  stats: {
    nodeCount: number;
    edgeCount: number;
    maxDepth: number;
    trimmedLongNodes: number;
  };
  warnings: string[];
  error?: string;
}

export interface PositionedMindMapNode {
  node: MindMapNode;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
  side: 'center' | 'left' | 'right';
  hasChildren: boolean;
  hiddenDescendantsCount: number;
  isCollapsed: boolean;
  lines: string[];
  sublabelLine?: string;
  noteLines?: string[];
}

export interface PositionedMindMapEdge {
  id: string;
  sourceId: string;
  targetId: string;
  path: string;
  label?: string;
  labelX: number;
  labelY: number;
  /** Exact outer-right source port for relationship origin markers. */
  sourceX?: number;
  sourceY?: number;
  isCrossLink: boolean;
  directed: boolean;
  lineStyle: 'solid' | 'dashed';
  role: MindMapNodeRole;
}

export interface MindMapLayoutResult {
  nodes: PositionedMindMapNode[];
  edges: PositionedMindMapEdge[];
  bounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    width: number;
    height: number;
  };
}
