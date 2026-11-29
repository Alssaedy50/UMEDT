import React, { useMemo, useState, useRef, useEffect, useCallback } from 'react';
import {
  Maximize2,
  RotateCcw,
  Plus,
  Trash2,
  Link2,
  Download,
  Search,
  X,
  Edit3,
  Check,
  GitFork,
  GitBranch,
  Activity,
  Stethoscope,
  Pill,
  AlertTriangle,
  CircleDot,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  Sparkles,
  FileCode
} from 'lucide-react';
import {
  MindMapColorMode,
  MindMapDocument,
  MindMapEdge,
  MindMapNode,
  MindMapNodeRole,
  MindMapStyle,
  PositionedMindMapNode
} from '../types/mindMap';
import { computeMindMapLayout } from '../services/mindMapLayoutEngine';
import {
  getMindMapNodeColors,
  MIND_MAP_COLOR_MODES,
  MIND_MAP_COLOR_SWATCHES
} from '../services/mindMapColorEngine';
import { buildStandaloneMindMapSvg } from '../services/mindMapStorageService';
import { buildStandaloneMindMapHtmlV2 as buildStandaloneMindMapHtml } from '../services/mindMapStandaloneExportServiceV2';
import { MindMapFullScreenViewer } from './MindMapFullScreenViewer';
import { prepareAndDownloadFile } from '../utils/downloadHelper';
import { detectTextDirection, formatMindMapCountsAr } from '../utils/bidiHelper';

export const MIND_MAP_ROLE_META: Record<
  MindMapNodeRole,
  {
    labelAr: string;
    labelEn: string;
    icon: React.ComponentType<{ className?: string }>;
    cardClass: string;
    badgeClass: string;
    svgStroke: string;
  }
> = {
  root: {
    labelAr: 'محور رئيسي',
    labelEn: 'Root',
    icon: CircleDot,
    cardClass:
      'bg-emerald-600 text-white border-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:border-emerald-300 shadow-md',
    badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
    svgStroke: '#10b981'
  },
  concept: {
    labelAr: 'مفهوم',
    labelEn: 'Concept',
    icon: GitBranch,
    cardClass:
      'bg-white text-slate-900 border-slate-300 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-600',
    badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-300 dark:border-slate-700',
    svgStroke: '#64748b'
  },
  mechanism: {
    labelAr: 'آلية / فيزيولوجيا',
    labelEn: 'Mechanism',
    icon: Activity,
    cardClass:
      'bg-sky-50 text-sky-950 border-sky-400 dark:bg-sky-950/80 dark:text-sky-100 dark:border-sky-500/70',
    badgeClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/40',
    svgStroke: '#38bdf8'
  },
  diagnosis: {
    labelAr: 'تشخيص / فحص',
    labelEn: 'Diagnosis',
    icon: Stethoscope,
    cardClass:
      'bg-violet-50 text-violet-950 border-violet-400 dark:bg-violet-950/80 dark:text-violet-100 dark:border-violet-500/70',
    badgeClass: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/40',
    svgStroke: '#a78bfa'
  },
  treatment: {
    labelAr: 'علاج / تدبير',
    labelEn: 'Treatment',
    icon: Pill,
    cardClass:
      'bg-emerald-50 text-emerald-950 border-emerald-400 dark:bg-emerald-950/80 dark:text-emerald-100 dark:border-emerald-500/70',
    badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
    svgStroke: '#34d399'
  },
  warning: {
    labelAr: 'تحذير / مضاعفة',
    labelEn: 'Warning',
    icon: AlertTriangle,
    cardClass:
      'bg-rose-50 text-rose-950 border-rose-400 dark:bg-rose-950/80 dark:text-rose-100 dark:border-rose-500/70',
    badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40',
    svgStroke: '#fb7185'
  }
};

const STYLE_LABELS: Array<{ id: MindMapStyle; labelAr: string; labelEn: string }> = [
  { id: 'hierarchical', labelAr: 'عرض أفقي (يسار ← يمين)', labelEn: 'Horizontal' },
  { id: 'radial', labelAr: 'عرض عمودي (أعلى ↓ أسفل)', labelEn: 'Vertical' }
];

interface InteractiveMindMapCanvasProps {
  document: MindMapDocument;
  onChangeDocument?: (nextDoc: MindMapDocument) => void;
  editable?: boolean;
  compact?: boolean;
  heightClassName?: string;
  onRequestFullscreen?: () => void;
  showToast?: (msg: string, type?: string) => void;
  topics?: Array<{ id: string; title?: string; titleAr?: string; titleEn?: string }>;
  allMaps?: MindMapDocument[];
  onSelectMapId?: (id: string) => void;
  onSaveMap?: () => void;
  onDeleteMap?: () => void;
  onUnlinkTopic?: () => void;
  onEmbedInTopic?: () => void;
  onCreateNewMap?: () => void;
  onImportNewMap?: () => void;
}

export const InteractiveMindMapCanvas: React.FC<InteractiveMindMapCanvasProps> = ({
  document: doc,
  onChangeDocument,
  editable = true,
  compact = false,
  heightClassName,
  onRequestFullscreen,
  showToast,
  topics,
  allMaps,
  onSelectMapId,
  onSaveMap,
  onDeleteMap,
  onUnlinkTopic,
  onEmbedInTopic,
  onCreateNewMap,
  onImportNewMap
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const toolsDropdownRef = useRef<HTMLDetailsElement | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [hiddenNodeIds, setHiddenNodeIds] = useState<Set<string>>(() => new Set());
  const [localStyle, setLocalStyle] = useState<MindMapStyle>(
    doc.style === 'radial' ? 'radial' : 'hierarchical'
  );
  const [localColorMode, setLocalColorMode] = useState<MindMapColorMode>(
    doc.colorMode || 'branch'
  );
  useEffect(() => {
    setLocalStyle(doc.style === 'radial' ? 'radial' : 'hierarchical');
    setLocalColorMode(doc.colorMode || 'branch');
  }, [doc.id, doc.style, doc.colorMode]);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(doc.rootNodeId || null);
  const [hasExplicitNodeSelection, setHasExplicitNodeSelection] = useState(false);
  const [inspectorSnap, setInspectorSnap] = useState<'minimized' | 'compact' | 'expanded'>('compact');
  const [showRelationships, setShowRelationships] = useState<boolean>(false);
  const [smartFocusEnabled, setSmartFocusEnabled] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [showSearch, setShowSearch] = useState<boolean>(false);
  const [isFullScreenViewerOpen, setIsFullScreenViewerOpen] = useState<boolean>(false);
  const [isControlPanelOpen, setIsControlPanelOpen] = useState<boolean>(false);
  const [pendingFocusNodeId, setPendingFocusNodeId] = useState<string | null>(null);

  // Editing states inside Unified Control Panel
  const [isEditingNode, setIsEditingNode] = useState<boolean>(false);
  const [editLabel, setEditLabel] = useState<string>('');
  const [editSublabel, setEditSublabel] = useState<string>('');
  const [editNote, setEditNote] = useState<string>('');
  const [editRole, setEditRole] = useState<MindMapNodeRole>('concept');
  const [editShape, setEditShape] = useState<NonNullable<MindMapNode['shape']>>('rounded');
  const [editColor, setEditColor] = useState<string>('');
  const [selectedSwatchColor, setSelectedSwatchColor] = useState<string>(MIND_MAP_COLOR_SWATCHES[0].base);

  // Linking mode: click source -> click target to create edge
  const [linkSourceId, setLinkSourceId] = useState<string | null>(null);
  const [pendingEdgeLabel, setPendingEdgeLabel] = useState<string>('');
  const [pendingEdgeDashed, setPendingEdgeDashed] = useState<boolean>(false);

  // Pointer drag state (pan canvas, pinch zoom, OR drag node)
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{
    startDist: number;
    startZoom: number;
    worldX: number;
    worldY: number;
  } | null>(null);
  const dragStateRef = useRef<{
    kind: 'pan' | 'node';
    nodeId?: string;
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanY: number;
    origNodeX: number;
    origNodeY: number;
    moved: boolean;
  } | null>(null);
  const [dragNodeOverride, setDragNodeOverride] = useState<{
    nodeId: string;
    x: number;
    y: number;
  } | null>(null);

  const effectiveHiddenIds = useMemo(() => {
    if (hiddenNodeIds.size === 0) return new Set<string>();
    const hidden = new Set<string>();
    hiddenNodeIds.forEach((id) => {
      if (id !== doc.rootNodeId) hidden.add(id);
    });
    let changed = true;
    while (changed) {
      changed = false;
      for (const n of doc.nodes) {
        if (n.parentId && hidden.has(n.parentId) && !hidden.has(n.id)) {
          hidden.add(n.id);
          changed = true;
        }
      }
    }
    return hidden;
  }, [hiddenNodeIds, doc.nodes, doc.rootNodeId]);

  const effectiveDoc = useMemo(() => {
    const styleChanged = localStyle !== doc.style;
    const baseNodes = doc.nodes
      .filter((n) => !effectiveHiddenIds.has(n.id))
      .map((n) => {
        if (dragNodeOverride && n.id === dragNodeOverride.nodeId) {
          return { ...n, position: { x: dragNodeOverride.x, y: dragNodeOverride.y } };
        }
        return styleChanged ? { ...n, position: undefined } : n;
      });
    const validIds = new Set(baseNodes.map((n) => n.id));
    return {
      ...doc,
      style: localStyle,
      colorMode: localColorMode,
      nodes: baseNodes,
      edges: doc.edges.filter((e) => validIds.has(e.sourceId) && validIds.has(e.targetId))
    };
  }, [doc, localStyle, localColorMode, effectiveHiddenIds, dragNodeOverride]);

  const layout = useMemo(
    () => computeMindMapLayout(effectiveDoc, collapsedIds),
    [effectiveDoc, collapsedIds]
  );

  const nodeBounds = useMemo(() => {
    if (!layout.nodes.length) return layout.bounds;
    const minX = Math.min(...layout.nodes.map((node) => node.x - node.width / 2));
    const minY = Math.min(...layout.nodes.map((node) => node.y - node.height / 2));
    const maxX = Math.max(...layout.nodes.map((node) => node.x + node.width / 2));
    const maxY = Math.max(...layout.nodes.map((node) => node.y + node.height / 2));
    return {
      minX,
      minY,
      width: Math.max(320, maxX - minX),
      height: Math.max(240, maxY - minY)
    };
  }, [layout.nodes, layout.bounds]);

  const hasCustomPositions = useMemo(
    () => doc.nodes.some((n) => Boolean(n.position)),
    [doc.nodes]
  );

  const fitToView = useCallback(() => {
    const el = containerRef.current;
    if (!el) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const rect = el.getBoundingClientRect();
    const cw = Math.max(280, rect.width);
    const ch = Math.max(220, rect.height - 36);
    const { minX, minY, width, height } = nodeBounds;

    const scaleX = cw / Math.max(1, width);
    const scaleY = ch / Math.max(1, height);
    const minZoomFloor = collapsedIds.size > 0 && cw <= 640 ? 0.36 : 0.28;
    const nextZoom = Math.max(minZoomFloor, Math.min(1.18, Math.min(scaleX, scaleY) * 0.92));

    const centerX = minX + width / 2;
    const centerY = minY + height / 2;
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({
      x: cw / 2 - centerX * nextZoom,
      y: ch / 2 - centerY * nextZoom
    });
  }, [nodeBounds, collapsedIds.size]);

  const fitPrimaryOverview = useCallback(() => {
    fitToView();
  }, [fitToView]);

  /**
   * Smart Focus: frames a target node and its visible direct children inside the canvas
   * without over-zooming or clipping the card on narrow mobile viewports.
   */
  const focusNodeCluster = useCallback(
    (nodeId: string) => {
      const el = containerRef.current;
      if (!el) return;
      const target = layout.nodes.find((n) => n.node.id === nodeId);
      if (!target) return;
      const cluster = [target, ...layout.nodes.filter((n) => n.node.parentId === nodeId)];
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const pn of cluster) {
        const l = pn.x - pn.width / 2;
        const t = pn.y - pn.height / 2;
        const r = pn.x + pn.width / 2 + 24;
        const b = pn.y + pn.height / 2 + 24;
        if (l < minX) minX = l;
        if (t < minY) minY = t;
        if (r > maxX) maxX = r;
        if (b > maxY) maxY = b;
      }
      const rect = el.getBoundingClientRect();
      const cw = Math.max(240, rect.width - 28);
      const ch = Math.max(180, rect.height - 48);
      const clusterW = Math.max(160, maxX - minX + 56);
      const clusterH = Math.max(100, maxY - minY + 56);
      const maxSafeCardScale = cw / (target.width + 44);
      const fitScale = Math.min(cw / clusterW, ch / clusterH, maxSafeCardScale);
      const nextZoom = Number(
        Math.max(0.36, Math.min(0.88, fitScale, maxSafeCardScale)).toFixed(2)
      );
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      setZoom(nextZoom);
      setPan({
        x: rect.width / 2 - cx * nextZoom,
        y: ch / 2 - cy * nextZoom
      });
    },
    [layout.nodes]
  );

  useEffect(() => {
    if (!pendingFocusNodeId) return;
    const id = pendingFocusNodeId;
    setPendingFocusNodeId(null);
    const frame = window.requestAnimationFrame(() => focusNodeCluster(id));
    return () => window.cancelAnimationFrame(frame);
  }, [pendingFocusNodeId, layout, focusNodeCluster]);

  // Auto-fit on document switch or style change
  const lastFitKeyRef = useRef<string>('');
  useEffect(() => {
    const key = `${doc.id}::${localStyle}`;
    if (lastFitKeyRef.current !== key) {
      lastFitKeyRef.current = key;
      const timer = window.setTimeout(() => fitToView(), 30);
      return () => window.clearTimeout(timer);
    }
  }, [doc.id, localStyle, fitToView]);

  // Reset selected node when switching documents (keep full tree visible by default)
  useEffect(() => {
    setSelectedNodeId(doc.rootNodeId || doc.nodes[0]?.id || null);
    setHasExplicitNodeSelection(false);
    setHiddenNodeIds(new Set());
    setCollapsedIds(new Set());
    setIsEditingNode(false);
    setLinkSourceId(null);
    setDragNodeOverride(null);
  }, [doc.id, doc.rootNodeId]);

  const selectedNode = useMemo(
    () => doc.nodes.find((n) => n.id === selectedNodeId) || null,
    [doc.nodes, selectedNodeId]
  );

  const selectedCrossLinks = useMemo(
    () => layout.edges.filter((edge) => edge.isCrossLink && hasExplicitNodeSelection && selectedNodeId &&
      (edge.sourceId === selectedNodeId || edge.targetId === selectedNodeId)),
    [layout.edges, selectedNodeId, hasExplicitNodeSelection]
  );
  const crossLinkFocusNodeIds = useMemo(() => {
    const ids = new Set<string>();
    if (!selectedCrossLinks.length) return ids;
    if (selectedNodeId) ids.add(selectedNodeId);
    selectedCrossLinks.forEach((edge) => {
      ids.add(edge.sourceId);
      ids.add(edge.targetId);
    });
    return ids;
  }, [selectedCrossLinks, selectedNodeId]);

  const applySwatchToSelectedNode = (color: string) => {
    if (!selectedNode || !onChangeDocument) return;
    setSelectedSwatchColor(color);
    onChangeDocument({ ...doc, nodes: doc.nodes.map((node) => node.id === selectedNode.id ? { ...node, color } : node), updatedAt: new Date().toISOString() });
  };

  const applySwatchToSelectedBranch = () => {
    if (!selectedNode || !onChangeDocument) return;
    const swatch = MIND_MAP_COLOR_SWATCHES.find((item) => item.base === selectedSwatchColor) || MIND_MAP_COLOR_SWATCHES[0];
    const children = new Map<string, string[]>();
    doc.nodes.forEach((node) => { if (node.parentId) children.set(node.parentId, [...(children.get(node.parentId) || []), node.id]); });
    const depths = new Map<string, number>();
    const visit = (id: string, depth: number, seen = new Set<string>()) => {
      if (seen.has(id)) return;
      seen.add(id);
      depths.set(id, depth);
      (children.get(id) || []).forEach((childId) => visit(childId, depth + 1, seen));
    };
    visit(selectedNode.id, 0);
    onChangeDocument({ ...doc, nodes: doc.nodes.map((node) => depths.has(node.id) ? { ...node, color: swatch.shades[Math.min(depths.get(node.id) || 0, swatch.shades.length - 1)] } : node), updatedAt: new Date().toISOString() });
    showToast?.('تم تطبيق اللون على العقدة وجميع فروعها');
  };

  useEffect(() => {
    if (selectedNode) {
      setEditLabel(selectedNode.label);
      setEditSublabel(selectedNode.sublabel || '');
      setEditNote(selectedNode.note || '');
      setEditRole(selectedNode.role);
      setEditShape(selectedNode.shape || 'rounded');
      setEditColor(selectedNode.color || '');
    }
  }, [selectedNode]);

  const searchMatches = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return new Set<string>();
    const matched = new Set<string>();
    for (const n of doc.nodes) {
      const hay = `${n.label} ${n.sublabel || ''} ${n.note || ''}`.toLowerCase();
      if (hay.includes(q)) matched.add(n.id);
    }
    return matched;
  }, [doc.nodes, searchTerm]);

  const toggleCollapseNode = (nodeId: string, e?: React.MouseEvent | React.PointerEvent) => {
    e?.stopPropagation();
    setSelectedNodeId(nodeId);
    setHasExplicitNodeSelection(true);
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
    if (smartFocusEnabled) {
      setPendingFocusNodeId(nodeId);
    }
  };

  const handleExpandAllBranches = () => {
    setHiddenNodeIds(new Set());
    setCollapsedIds(new Set());
  };

  const handleCollapseSubBranches = () => {
    setCollapsedIds(
      new Set(
        doc.nodes
          .filter(
            (node) =>
              node.id !== doc.rootNodeId &&
              doc.nodes.some((child) => child.parentId === node.id)
          )
          .map((node) => node.id)
      )
    );
  };

  const handleStyleChange = (nextStyle: MindMapStyle) => {
    if (localStyle === nextStyle) return;
    setLocalStyle(nextStyle);
    if (onChangeDocument) {
      onChangeDocument({
        ...doc,
        style: nextStyle,
        nodes: doc.nodes.map((n) => ({ ...n, position: undefined })),
        updatedAt: new Date().toISOString()
      });
    }
  };

  const handleColorModeChange = (nextMode: MindMapColorMode) => {
    setLocalColorMode(nextMode);
    if (onChangeDocument) {
      const updatedNodes =
        nextMode === 'single'
          ? doc.nodes.map((n) =>
              n.id === doc.rootNodeId
                ? { ...n, color: selectedSwatchColor }
                : { ...n, color: undefined }
            )
          : doc.nodes.map((n) => ({ ...n, color: undefined }));
      onChangeDocument({
        ...doc,
        colorMode: nextMode,
        nodes: updatedNodes,
        updatedAt: new Date().toISOString()
      });
    }
  };

  const applyUnifiedSwatchToMap = (color: string) => {
    setSelectedSwatchColor(color);
    setLocalColorMode('single');
    if (onChangeDocument) {
      onChangeDocument({
        ...doc,
        colorMode: 'single',
        nodes: doc.nodes.map((n) =>
          n.id === doc.rootNodeId ? { ...n, color } : { ...n, color: undefined }
        ),
        updatedAt: new Date().toISOString()
      });
    }
  };

  const handleResetAutoLayout = () => {
    if (onChangeDocument && hasCustomPositions) {
      onChangeDocument({
        ...doc,
        nodes: doc.nodes.map((n) => ({ ...n, position: undefined })),
        updatedAt: new Date().toISOString()
      });
    }
    window.setTimeout(() => fitToView(), 40);
  };

  const handleAddChildNode = (parentId: string) => {
    if (!onChangeDocument) return;
    const newId = `n-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const parentNode = doc.nodes.find((n) => n.id === parentId);
    const siblingCount = doc.nodes.filter((n) => n.parentId === parentId).length;
    const newNode: MindMapNode = {
      id: newId,
      label: 'عقدة جديدة',
      sublabel: 'New Branch',
      parentId,
      role: parentNode?.role === 'root' ? 'concept' : parentNode?.role || 'concept',
      order: siblingCount + 1
    };

    // Expand parent if it was collapsed
    if (collapsedIds.has(parentId)) {
      setCollapsedIds((prev) => {
        const next = new Set(prev);
        next.delete(parentId);
        return next;
      });
    }

    onChangeDocument({
      ...doc,
      nodes: [...doc.nodes, newNode],
      updatedAt: new Date().toISOString()
    });
    setSelectedNodeId(newId);
    setIsEditingNode(true);
  };

  const handleSaveSelectedNodeEdit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!onChangeDocument || !selectedNode) return;
    const cleanLabel = editLabel.trim() || selectedNode.label;
    onChangeDocument({
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.id === selectedNode.id
          ? {
              ...n,
              label: cleanLabel,
              sublabel: editSublabel.trim() || undefined,
              note: editNote.trim() || undefined,
              role: selectedNode.id === doc.rootNodeId ? 'root' : editRole,
              shape: editShape,
              color: editColor || undefined
            }
          : n
      ),
      updatedAt: new Date().toISOString()
    });
    setIsEditingNode(false);
    showToast?.('تم تحديث العقدة بنجاح');
  };

  const handleDeleteNode = (targetId: string) => {
    if (!onChangeDocument || targetId === doc.rootNodeId) return;
    // Collect subtree
    const toRemove = new Set<string>([targetId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const n of doc.nodes) {
        if (n.parentId && toRemove.has(n.parentId) && !toRemove.has(n.id)) {
          toRemove.add(n.id);
          changed = true;
        }
      }
    }

    onChangeDocument({
      ...doc,
      nodes: doc.nodes.filter((n) => !toRemove.has(n.id)),
      edges: doc.edges.filter(
        (ed) => !toRemove.has(ed.sourceId) && !toRemove.has(ed.targetId)
      ),
      updatedAt: new Date().toISOString()
    });
    setSelectedNodeId(doc.rootNodeId);
    setIsEditingNode(false);
    showToast?.(`تم حذف ${toRemove.size} عقدة من الخريطة`);
  };

  const handleDeleteEdge = (edgeId: string) => {
    if (!onChangeDocument) return;
    onChangeDocument({
      ...doc,
      edges: doc.edges.filter((ed) => ed.id !== edgeId),
      updatedAt: new Date().toISOString()
    });
  };

  const handleNodeTap = (pNode: PositionedMindMapNode) => {
    if (linkSourceId && onChangeDocument) {
      if (linkSourceId === pNode.node.id) {
        setLinkSourceId(null);
        return;
      }
      const exists = doc.edges.some(
        (ed) => ed.sourceId === linkSourceId && ed.targetId === pNode.node.id
      );
      if (!exists) {
        const newEdge: MindMapEdge = {
          id: `e-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          sourceId: linkSourceId,
          targetId: pNode.node.id,
          label: pendingEdgeLabel.trim() || undefined,
          lineStyle: pendingEdgeDashed ? 'dashed' : 'solid',
          directed: true
        };
        onChangeDocument({
          ...doc,
          edges: [...doc.edges, newEdge],
          updatedAt: new Date().toISOString()
        });
        showToast?.('تم ربط العقدتين بعلاقة جديدة');
      }
      setLinkSourceId(null);
      setPendingEdgeLabel('');
      return;
    }

    setSelectedNodeId(pNode.node.id);
    setHasExplicitNodeSelection(true);
    if (pNode.hasChildren && pNode.isCollapsed) {
      setCollapsedIds((prev) => {
        const next = new Set(prev);
        next.delete(pNode.node.id);
        return next;
      });
    }
    if (smartFocusEnabled) {
      setPendingFocusNodeId(pNode.node.id);
    }
  };

  // Pointer handlers for smooth pan, two-finger pinch zoom & node drag
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);

    if (pointersRef.current.size >= 2) {
      const pts = Array.from(pointersRef.current.values()).slice(0, 2);
      const dist = Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
      const rect = containerRef.current?.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - (rect?.left || 0);
      const midY = (pts[0].y + pts[1].y) / 2 - (rect?.top || 0);
      pinchStateRef.current = {
        startDist: dist,
        startZoom: zoom,
        worldX: (midX - pan.x) / zoom,
        worldY: (midY - pan.y) / zoom
      };
      dragStateRef.current = null;
      return;
    }

    if ((e.target as HTMLElement).closest('[data-mm-interactive="true"]')) return;
    dragStateRef.current = {
      kind: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
      origNodeX: 0,
      origNodeY: 0,
      moved: false
    };
  };

  const handleNodePointerDown = (
    pNode: PositionedMindMapNode,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size >= 2) return;
    e.stopPropagation();
    dragStateRef.current = {
      kind: editable && onChangeDocument ? 'node' : 'pan',
      nodeId: pNode.node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
      origNodeX: pNode.x,
      origNodeY: pNode.y,
      moved: false
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pointersRef.current.size >= 2 && pinchStateRef.current) {
      const pts = Array.from(pointersRef.current.values()).slice(0, 2);
      const dist = Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
      const rect = containerRef.current?.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - (rect?.left || 0);
      const midY = (pts[0].y + pts[1].y) / 2 - (rect?.top || 0);
      const ps = pinchStateRef.current;
      const nextZoom = Number(
        Math.max(0.28, Math.min(2.6, (ps.startZoom * dist) / ps.startDist)).toFixed(2)
      );
      setZoom(nextZoom);
      setPan({
        x: midX - ps.worldX * nextZoom,
        y: midY - ps.worldY * nextZoom
      });
      return;
    }

    const st = dragStateRef.current;
    if (!st) return;
    const dx = e.clientX - st.startClientX;
    const dy = e.clientY - st.startClientY;
    if (!st.moved && Math.hypot(dx, dy) > 6) {
      st.moved = true;
    }
    if (!st.moved) return;

    if (st.kind === 'pan') {
      setPan({ x: st.origPanX + dx, y: st.origPanY + dy });
    } else if (st.kind === 'node' && st.nodeId && onChangeDocument) {
      const nextX = Math.round(st.origNodeX + dx / zoom);
      const nextY = Math.round(st.origNodeY + dy / zoom);
      setDragNodeOverride({ nodeId: st.nodeId, x: nextX, y: nextY });
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStateRef.current = null;
    }
    if (dragNodeOverride && onChangeDocument) {
      const committed = dragNodeOverride;
      setDragNodeOverride(null);
      onChangeDocument({
        ...doc,
        nodes: doc.nodes.map((n) =>
          n.id === committed.nodeId
            ? { ...n, position: { x: committed.x, y: committed.y } }
            : n
        ),
        updatedAt: new Date().toISOString()
      });
    }
    window.setTimeout(() => {
      dragStateRef.current = null;
    }, 0);
  };

  const handleWheelZoom = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey && compact) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const cursorX = e.clientX - rect.left;
    const cursorY = e.clientY - rect.top;
    const nextZoom = Number(Math.max(0.28, Math.min(2.5, zoom * (e.deltaY < 0 ? 1.1 : 0.9))).toFixed(2));
    const worldX = (cursorX - pan.x) / zoom;
    const worldY = (cursorY - pan.y) / zoom;
    setZoom(nextZoom);
    setPan({ x: cursorX - worldX * nextZoom, y: cursorY - worldY * nextZoom });
  };

  const handleExportSvg = async () => {
    const isDarkMode =
      typeof window !== 'undefined' &&
      window.document.documentElement.classList.contains('dark');
    const fullLayout = computeMindMapLayout(doc, new Set());
    const svg = buildStandaloneMindMapSvg(doc, fullLayout, isDarkMode);
    const safeName = (doc.title || 'mind-map')
      .replace(/[^\w\u0600-\u06FF-]+/g, '-')
      .slice(0, 48);
    const res = await prepareAndDownloadFile({
      filename: `${safeName || 'mind-map'}.svg`,
      content: svg,
      mime: 'image/svg+xml;charset=utf-8'
    });
    showToast?.(res.initiated ? res.messageAr : res.error || 'تعذر تنزيل SVG');
  };

  const handleExportJson = async () => {
    const safeName = (doc.title || 'mind-map')
      .replace(/[^\w\u0600-\u06FF-]+/g, '-')
      .slice(0, 48);
    const res = await prepareAndDownloadFile({
      filename: `${safeName || 'mind-map'}.json`,
      content: JSON.stringify(doc, null, 2),
      mime: 'application/json;charset=utf-8'
    });
    showToast?.(res.initiated ? res.messageAr : res.error || 'تعذر تنزيل JSON');
  };

  const createStandaloneHtml = () => {
    const dark = typeof window !== 'undefined' && window.document.documentElement.classList.contains('dark');
    const fullLayout = computeMindMapLayout(doc, new Set());
    return buildStandaloneMindMapHtml(doc, fullLayout, dark);
  };
  const getHtmlFilename = () => {
    const safe = (doc.title || 'mind-map').replace(/[^\w\u0600-\u06FF-]+/g, '-').slice(0, 48);
    return `${safe || 'mind-map'}.html`;
  };
  const handleExportHtml = async () => {
    const res = await prepareAndDownloadFile({ filename: getHtmlFilename(), content: createStandaloneHtml(), mime: 'text/html;charset=utf-8' });
    showToast?.(res.initiated ? res.messageAr : res.error || 'تعذر تصدير HTML');
  };
  const connectedEdgesForSelected = useMemo(() => {
    if (!selectedNode) return [];
    return doc.edges.filter(
      (ed) => ed.sourceId === selectedNode.id || ed.targetId === selectedNode.id
    );
  }, [doc.edges, selectedNode]);

  const nodeTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of doc.nodes) map.set(n.id, n.label);
    return map;
  }, [doc.nodes]);

  return (
    <div className="flex flex-col gap-2.5 w-full min-w-0">
      {/* Single Unified Button Bar: No duplicate horizontal option strips */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setIsControlPanelOpen(true)}
          className="min-h-10 px-3.5 py-1.5 rounded-xl bg-slate-900 text-white dark:bg-slate-800 dark:text-emerald-300 border border-slate-700 text-xs font-extrabold flex items-center gap-2 shadow-sm hover:border-emerald-400"
        >
          <span aria-hidden="true">☰</span>
          <span>لوحة الإعداد والتلوين والتعديل الشاملة</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (onRequestFullscreen) onRequestFullscreen();
            else setIsFullScreenViewerOpen(true);
          }}
          className="min-h-10 shrink-0 px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-xs"
          title="فتح الخريطة والتفاعل معها بملء الشاشة"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          <span>فتح وتفاعل كامل</span>
        </button>
      </div>

      {/* Optional Search Strip */}
      {showSearch && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <input
            type="text"
            dir="auto"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="ابحث عن عقدة أو مفهوم داخل الخريطة..."
            className="flex-1 bg-transparent text-xs font-bold text-slate-900 dark:text-white focus:outline-none"
          />
          {searchTerm && (
            <span className="text-[11px] font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {searchMatches.size} نتيجة
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setSearchTerm('');
              setShowSearch(false);
            }}
            className="text-slate-400 hover:text-slate-600"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Link Mode Banner */}
      {linkSourceId && (
        <div className="px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/50 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-extrabold text-emerald-800 dark:text-emerald-200">
            وضع الربط: انقر على العقدة الهدف لإنشاء علاقة من «{nodeTitleMap.get(linkSourceId)}»
          </span>
          <button
            type="button"
            onClick={() => setLinkSourceId(null)}
            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 text-xs font-bold border border-slate-200 dark:border-slate-700"
          >
            إلغاء الربط
          </button>
        </div>
      )}

      {/* Interactive Canvas Viewport */}
      <div
        ref={containerRef}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
        onWheel={handleWheelZoom}
        dir="ltr"
        className={`relative w-full overflow-hidden rounded-2xl border border-slate-800 select-none touch-none cursor-grab active:cursor-grabbing ${
          heightClassName || (compact ? 'h-[360px] sm:h-[420px]' : 'h-[58vh] min-h-[400px]')
        }`}
        style={{
          backgroundColor: '#0b111e',
          backgroundImage:
            'radial-gradient(circle, rgba(148,163,184,0.08) 1px, transparent 1px)',
          backgroundSize: '28px 28px'
        }}
      >
        {/* Transformed Pan/Zoom Layer */}
        <div
          className="absolute top-0 left-0 origin-top-left"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`
          }}
        >
          {/* SVG Edges Layer */}
          <svg
            className="overflow-visible pointer-events-none"
            width={1}
            height={1}
          >
            <defs>
              <marker
                id={`mm-arrow-${doc.id}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="currentColor" />
              </marker>
            </defs>

            {layout.edges
              .filter((edge) => !edge.isCrossLink || showRelationships || selectedCrossLinks.some((active) => active.id === edge.id))
              .map((edge) => {
                const isHighlighted =
                  selectedNodeId &&
                  (edge.sourceId === selectedNodeId || edge.targetId === selectedNodeId);
                const srcPositioned = layout.nodes.find((n) => n.node.id === edge.sourceId);
                const srcColors = srcPositioned
                  ? getMindMapNodeColors(effectiveDoc, srcPositioned.node, srcPositioned.depth)
                  : undefined;
                const edgeColor =
                  srcColors?.connectorStroke ||
                  srcColors?.stroke ||
                  MIND_MAP_ROLE_META[edge.role]?.svgStroke ||
                  '#818cf8';
                return (
                  <g key={edge.id} style={{ color: edgeColor }}>
                    <path
                      d={edge.path}
                      fill="none"
                      stroke={edgeColor}
                      strokeWidth={isHighlighted ? 2.5 : edge.isCrossLink ? 1.65 : 1.95}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={
                        edge.lineStyle === 'dashed' || edge.isCrossLink ? '5 4' : undefined
                      }
                      markerEnd={
                        edge.isCrossLink && edge.directed ? `url(#mm-arrow-${doc.id})` : undefined
                      }
                      opacity={
                        searchMatches.size > 0 &&
                        !searchMatches.has(edge.sourceId) &&
                        !searchMatches.has(edge.targetId)
                          ? 0.22
                          : isHighlighted
                            ? 1
                            : edge.isCrossLink
                              ? (showRelationships ? 0.42 : 0.12)
                              : 0.92
                      }
                    />
                  </g>
                );
              })}
          </svg>

          {/* Interactive HTML Nodes Positioned in Exact Layout Coordinates */}
          {layout.nodes.map((pNode) => {
            const isSelected = selectedNodeId === pNode.node.id;
            const isLinkSource = linkSourceId === pNode.node.id;
            const isSearchMatch = searchMatches.has(pNode.node.id);
            const isDimmed =
              (searchMatches.size > 0 && !isSearchMatch) ||
              (crossLinkFocusNodeIds.size > 0 && !crossLinkFocusNodeIds.has(pNode.node.id));
            const nodeColors = getMindMapNodeColors(effectiveDoc, pNode.node, pNode.depth);
            const shape = pNode.node.shape || 'rounded';
            const radiusClass =
              shape === 'pill' || shape === 'circle'
                ? 'rounded-full'
                : shape === 'diamond'
                  ? 'rounded-md'
                  : shape === 'hexagon'
                    ? 'rounded-lg'
                    : 'rounded-[9px]';
            const titleText = pNode.lines.join(' ');
            const titleDir = detectTextDirection(titleText);
            const isVertical = localStyle === 'radial';

            return (
              <div
                key={pNode.node.id}
                data-mm-interactive="true"
                onPointerDown={(e) => handleNodePointerDown(pNode, e)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (dragStateRef.current?.moved) return;
                  handleNodeTap(pNode);
                }}
                style={{
                  width: `${pNode.width}px`,
                  minHeight: `${pNode.height}px`,
                  left: `${pNode.x - pNode.width / 2}px`,
                  top: `${pNode.y - pNode.height / 2}px`,
                  backgroundColor: nodeColors.fill,
                  borderColor: nodeColors.stroke,
                  color: nodeColors.text,
                  fontFamily: "'IBM Plex Sans Arabic', Inter, Cairo, sans-serif",
                  boxShadow: isSelected
                    ? '0 0 0 2.5px rgba(52,211,153,.45), 0 8px 20px rgba(0,0,0,.35)'
                    : '0 2px 8px rgba(0,0,0,.22)'
                }}
                className={`absolute ${radiusClass} border-[1.5px] px-2.5 py-1.5 flex flex-col items-center justify-center text-center transition-shadow cursor-pointer select-none ${
                  isSelected ? 'z-20' : 'hover:brightness-110 z-10'
                } ${
                  isLinkSource ? 'ring-3 ring-amber-400 animate-pulse' : ''
                } ${
                  isSearchMatch ? 'ring-3 ring-amber-500' : ''
                } ${isDimmed ? 'opacity-30' : 'opacity-100'}`}
              >
                {/* BiDi-isolated Node Title */}
                <div className="flex items-center justify-center max-w-full">
                  <span
                    dir={titleDir}
                    style={{ unicodeBidi: 'isolate' }}
                    className="text-[11.5px] sm:text-xs font-bold leading-snug break-words"
                  >
                    {titleText}
                  </span>
                </div>

                {pNode.sublabelLine && (
                  <div
                    dir={detectTextDirection(pNode.sublabelLine)}
                    style={{ unicodeBidi: 'isolate' }}
                    className="text-[10px] font-semibold opacity-85 leading-tight mt-0.5 break-words"
                  >
                    {pNode.sublabelLine}
                  </div>
                )}

                {pNode.node.note && (
                  <span
                    className="absolute -top-1.5 -left-1 w-2 h-2 rounded-full bg-amber-400 shadow-xs"
                    title="يحتوي على ملاحظة سريرية"
                  />
                )}

                {/* Circular Expand/Collapse Toggle */}
                {pNode.hasChildren && (
                  <button
                    type="button"
                    data-mm-interactive="true"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => toggleCollapseNode(pNode.node.id, e)}
                    style={
                      isVertical
                        ? {
                            top: 'calc(100% + 5.5px)',
                            left: '50%',
                            backgroundColor: nodeColors.badgeFill || nodeColors.fill,
                            borderColor: nodeColors.badgeStroke || nodeColors.stroke,
                            color: nodeColors.badgeText || nodeColors.text
                          }
                        : {
                            left: 'calc(100% + 5.5px)',
                            top: '50%',
                            backgroundColor: nodeColors.badgeFill || nodeColors.fill,
                            borderColor: nodeColors.badgeStroke || nodeColors.stroke,
                            color: nodeColors.badgeText || nodeColors.text
                          }
                    }
                    className={`absolute ${
                      isVertical ? '-translate-x-1/2' : '-translate-y-1/2'
                    } w-[19px] h-[19px] rounded-full border-[1.35px] text-[11px] font-mono font-extrabold flex items-center justify-center shadow-xs transition-transform hover:scale-110`}
                    title={
                      pNode.isCollapsed
                        ? `توسيع الفرع (${pNode.hiddenDescendantsCount})`
                        : 'طي الفرع'
                    }
                  >
                    {isVertical
                      ? pNode.isCollapsed
                        ? '∨'
                        : '∧'
                      : pNode.isCollapsed
                        ? '>'
                        : '<'}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Bottom Canvas Info & Quick Zoom Controls */}
        <div
          dir="rtl"
          className="absolute bottom-2 right-2 left-2 pointer-events-none flex flex-wrap items-center justify-between gap-2"
        >
          <div className="px-2.5 py-1 rounded-xl bg-white/90 dark:bg-slate-900/90 backdrop-blur-xs border border-slate-200/80 dark:border-slate-800/80 text-[10px] font-bold text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-2 pointer-events-auto">
            <span
              dir="rtl"
              style={{ unicodeBidi: 'isolate' }}
              className="font-extrabold tabular-nums"
            >
              {formatMindMapCountsAr(effectiveDoc.nodes.length, effectiveDoc.edges.length)}
            </span>
          </div>
          <div
            data-mm-interactive="true"
            onPointerDown={(e) => e.stopPropagation()}
            className="flex items-center gap-1 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 p-1 shadow-sm pointer-events-auto"
          >
            <button
              type="button"
              onClick={() => setZoom((z) => Number(Math.max(0.24, z * 0.84).toFixed(2)))}
              className="w-7 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 font-black text-xs flex items-center justify-center"
              title="تصغير الشاشة"
            >
              −
            </button>
            <button
              type="button"
              onClick={fitToView}
              className="px-2 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 font-mono text-[10px] font-extrabold"
              title="ملاءمة حجم البطاقات"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Number(Math.min(2.6, z * 1.18).toFixed(2)))}
              className="w-7 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 font-black text-xs flex items-center justify-center"
              title="تكبير الشاشة"
            >
              +
            </button>
          </div>
        </div>
      </div>

      {/* Selected Card Summary Strip (Opens Unified Popup Drawer for editing/coloring/deleting without duplicating controls inline) */}
      {selectedNode && (
        <div
          dir="rtl"
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 shadow-sm flex flex-wrap items-center justify-between gap-2"
        >
          <div className="min-w-0 flex-1">
            <div
              dir={detectTextDirection(selectedNode.label)}
              style={{ unicodeBidi: 'isolate' }}
              className="text-sm font-extrabold text-slate-900 dark:text-white truncate"
            >
              {selectedNode.label}
            </div>
            {selectedNode.note && (
              <p
                dir="auto"
                style={{ unicodeBidi: 'isolate' }}
                className="mt-1 text-xs text-slate-600 dark:text-slate-300 line-clamp-2"
              >
                {selectedNode.note}
              </p>
            )}
          </div>
          {editable && onChangeDocument && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  handleAddChildNode(selectedNode.id);
                  setIsControlPanelOpen(true);
                }}
                className="min-h-9 px-3 py-1.5 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>فرع جديد</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsEditingNode(true);
                  setIsControlPanelOpen(true);
                }}
                className="min-h-9 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center gap-1"
              >
                <Edit3 className="w-3.5 h-3.5 text-emerald-500" />
                <span>تعديل وتلوين البطاقة</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Unified Popup Drawer for All Setup, Coloring, Writing, Editing, Linking & Deletion Options */}
      {isControlPanelOpen && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[190] flex justify-end bg-black/60 backdrop-blur-xs"
          onClick={() => setIsControlPanelOpen(false)}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className="flex h-full w-[min(420px,94vw)] flex-col overflow-hidden border-r border-slate-700 bg-white dark:bg-[#0b1624] pt-[calc(env(safe-area-inset-top)+10px)] pb-[calc(env(safe-area-inset-bottom)+10px)] text-slate-900 dark:text-white shadow-2xl"
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-3">
              <span className="text-sm font-black text-emerald-700 dark:text-emerald-300">
                لوحة الإعداد والتلوين والكتابة والتعديل
              </span>
              <button
                type="button"
                onClick={() => setIsControlPanelOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5"
                aria-label="إغلاق اللوحة"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3.5">
              {/* Section 0: Map Setup, Title, Topic Link, Save, Create & Delete */}
              {editable && onChangeDocument && (
                <section className="space-y-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-black text-slate-900 dark:text-white">
                      إعداد الخريطة والحفظ والحذف
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {onSaveMap && (
                        <button
                          type="button"
                          onClick={onSaveMap}
                          className="min-h-8 px-2.5 py-1 rounded-xl bg-emerald-600 text-white text-[11px] font-extrabold"
                        >
                          حفظ الخريطة
                        </button>
                      )}
                      {onCreateNewMap && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsControlPanelOpen(false);
                            onCreateNewMap();
                          }}
                          className="min-h-8 px-2.5 py-1 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold"
                        >
                          + خريطة جديدة
                        </button>
                      )}
                      {onImportNewMap && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsControlPanelOpen(false);
                            onImportNewMap();
                          }}
                          className="min-h-8 px-2.5 py-1 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-[11px] font-extrabold"
                        >
                          استيراد جديدة
                        </button>
                      )}
                    </div>
                  </div>

                  {allMaps && allMaps.length > 1 && onSelectMapId && (
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 block mb-1">
                        تبديل الخريطة النشطة ({allMaps.length})
                      </label>
                      <select
                        dir="auto"
                        value={doc.id}
                        onChange={(e) => onSelectMapId(e.target.value)}
                        className="w-full min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 text-xs font-extrabold"
                      >
                        {allMaps.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="text-[11px] font-bold text-slate-500 block mb-1">
                      عنوان الخريطة
                    </label>
                    <input
                      type="text"
                      dir="auto"
                      value={doc.title}
                      onChange={(e) =>
                        onChangeDocument({
                          ...doc,
                          title: e.target.value,
                          updatedAt: new Date().toISOString()
                        })
                      }
                      placeholder="عنوان الخريطة الذهنية..."
                      className="w-full min-h-[36px] px-3 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-extrabold"
                    />
                  </div>

                  {topics && (
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 block mb-1">
                        ربط الخريطة بموضوع
                      </label>
                      <select
                        dir="auto"
                        value={doc.linkedTopicId || ''}
                        onChange={(e) =>
                          onChangeDocument({
                            ...doc,
                            linkedTopicId: e.target.value || undefined,
                            updatedAt: new Date().toISOString()
                          })
                        }
                        className="w-full min-h-[36px] px-3 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                      >
                        <option value="">غير مرتبطة بموضوع محدد</option>
                        {topics.map((t) => (
                          <option key={t.id} value={t.id}>
                            مرتبطة بـ: {t.titleAr || t.titleEn || t.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {onEmbedInTopic && (
                      <button
                        type="button"
                        onClick={onEmbedInTopic}
                        className="min-h-8 px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-bold"
                      >
                        إدراج داخل الموضوع
                      </button>
                    )}
                    {onUnlinkTopic && (
                      <button
                        type="button"
                        onClick={onUnlinkTopic}
                        className="min-h-8 px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[11px] font-extrabold"
                      >
                        فك الربط (دون حذفها)
                      </button>
                    )}
                    {onDeleteMap && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsControlPanelOpen(false);
                          onDeleteMap();
                        }}
                        className="min-h-8 px-2.5 py-1 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 text-[11px] font-extrabold flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>حذف الخريطة</span>
                      </button>
                    )}
                  </div>
                </section>
              )}

              {/* Section 1: Selected Node Writing, Editing, Branch Addition, Linking & Deletion */}
              {selectedNode && editable && onChangeDocument && (
                <section className="space-y-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-black text-emerald-700 dark:text-emerald-300">
                      كتابة وتعديل البطاقة المحددة
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleAddChildNode(selectedNode.id)}
                        className="min-h-8 px-2.5 py-1 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-[11px] font-extrabold flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" />
                        <span>إضافة فرع</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLinkSourceId(selectedNode.id);
                          setIsControlPanelOpen(false);
                        }}
                        className="min-h-8 px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-[11px] font-bold flex items-center gap-1"
                      >
                        <Link2 className="w-3 h-3 text-emerald-500" />
                        <span>ربط</span>
                      </button>
                      {selectedNode.id !== doc.rootNodeId && (
                        <button
                          type="button"
                          onClick={() => handleDeleteNode(selectedNode.id)}
                          className="min-h-8 px-2.5 py-1 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 text-[11px] font-bold flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>حذف</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <form
                    onSubmit={(e) => {
                      handleSaveSelectedNodeEdit(e);
                    }}
                    className="space-y-2.5"
                  >
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 block mb-1">
                        عنوان البطاقة *
                      </label>
                      <input
                        type="text"
                        dir="auto"
                        required
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                        className="w-full min-h-[36px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 block mb-1">
                        الترجمة / العنوان الفرعي
                      </label>
                      <input
                        type="text"
                        dir="auto"
                        value={editSublabel}
                        onChange={(e) => setEditSublabel(e.target.value)}
                        placeholder="اختياري..."
                        className="w-full min-h-[36px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] font-bold text-slate-500 block mb-1">
                          التصنيف الطبي
                        </label>
                        <select
                          disabled={selectedNode.id === doc.rootNodeId}
                          value={editRole}
                          onChange={(e) => setEditRole(e.target.value as MindMapNodeRole)}
                          className="w-full min-h-[36px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                        >
                          {(['concept', 'mechanism', 'diagnosis', 'treatment', 'warning'] as MindMapNodeRole[]).map((rk) => (
                            <option key={rk} value={rk}>
                              {MIND_MAP_ROLE_META[rk].labelAr}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-slate-500 block mb-1">
                          شكل البطاقة
                        </label>
                        <select
                          value={editShape}
                          onChange={(e) => setEditShape(e.target.value as NonNullable<MindMapNode['shape']>)}
                          className="w-full min-h-[36px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                        >
                          <option value="rounded">مستطيل مستدير</option>
                          <option value="pill">بيضاوي</option>
                          <option value="diamond">مُعين</option>
                          <option value="hexagon">سداسي</option>
                          <option value="circle">دائري</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-500 block mb-1">
                        الشرح الطبي التفصيلي
                      </label>
                      <textarea
                        rows={4}
                        dir="auto"
                        value={editNote}
                        onChange={(e) => setEditNote(e.target.value)}
                        placeholder="اكتب الشرح الطبي للبطاقة..."
                        className="w-full p-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                      />
                    </div>

                    <button
                      type="submit"
                      className="w-full min-h-9 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>حفظ تعديلات البطاقة</span>
                    </button>
                  </form>

                  {/* Connected custom edges */}
                  {connectedEdgesForSelected.length > 0 && (
                    <div className="space-y-1.5 border-t border-slate-200 dark:border-slate-800 pt-2">
                      <div className="text-[11px] font-black text-sky-600 dark:text-sky-300">
                        العلاقات المرتبطة ({connectedEdgesForSelected.length})
                      </div>
                      {connectedEdgesForSelected.map((ed) => (
                        <div
                          key={ed.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-950/60 px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="truncate font-bold" dir="auto">
                            {nodeTitleMap.get(ed.sourceId)} ⟶ {nodeTitleMap.get(ed.targetId)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteEdge(ed.id)}
                            className="text-rose-500 hover:bg-rose-500/10 rounded p-1"
                            title="حذف العلاقة"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Section 2: Map Coloring Modes & Rich Non-Repeating Swatches */}
              <section className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black">نظام تلوين الخريطة والبطاقات</span>
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                    {MIND_MAP_COLOR_MODES.find((m) => m.id === localColorMode)?.labelAr}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {MIND_MAP_COLOR_MODES.map((cm) => (
                    <button
                      key={cm.id}
                      type="button"
                      onClick={() => handleColorModeChange(cm.id)}
                      className={`min-h-9 rounded-xl px-2.5 py-1.5 text-right text-[11px] font-extrabold ${
                        localColorMode === cm.id
                          ? 'bg-emerald-600 text-white dark:bg-emerald-400 dark:text-slate-950'
                          : 'border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5'
                      }`}
                    >
                      {localColorMode === cm.id ? '✓ ' : ''}
                      {cm.labelAr}
                    </button>
                  ))}
                </div>

                {/* 18 Color Swatches for Selected Node, Selected Branch, or Unified Map */}
                <div className="space-y-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-black/25 p-2.5">
                  <div className="text-[10px] font-bold text-slate-500 dark:text-slate-300">
                    اختر لوناً لتطبيقه على البطاقة أو الفرع أو الخريطة:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {MIND_MAP_COLOR_SWATCHES.map((swatch) => (
                      <button
                        key={swatch.name}
                        type="button"
                        title={swatch.name}
                        aria-label={`لون ${swatch.name}`}
                        onClick={() => {
                          setSelectedSwatchColor(swatch.base);
                          setEditColor(swatch.base);
                          if (localColorMode === 'single') {
                            applyUnifiedSwatchToMap(swatch.base);
                          } else {
                            applySwatchToSelectedNode(swatch.base);
                          }
                        }}
                        className={`h-6 w-6 rounded-full border-2 ${
                          selectedSwatchColor === swatch.base
                            ? 'border-white ring-2 ring-emerald-400'
                            : 'border-slate-400/35'
                        }`}
                        style={{ backgroundColor: swatch.base }}
                      />
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={applySwatchToSelectedBranch}
                      className="min-h-8 rounded-xl bg-emerald-500 px-2 py-1.5 text-[11px] font-black text-slate-950"
                    >
                      تلوين القسم بالكامل
                    </button>
                    <button
                      type="button"
                      onClick={() => applyUnifiedSwatchToMap(selectedSwatchColor)}
                      className="min-h-8 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2 py-1.5 text-[11px] font-black text-emerald-700 dark:text-emerald-300"
                    >
                      توحيد لون الخريطة
                    </button>
                  </div>
                </div>
              </section>

              {/* Section 3: Orientation, Camera, Search & Export */}
              <section className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                <div className="text-xs font-black">نمط التخطيط والعرض</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {STYLE_LABELS.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => handleStyleChange(st.id)}
                      className={`min-h-9 rounded-xl px-2.5 py-1.5 text-center text-[11px] font-extrabold ${
                        localStyle === st.id
                          ? 'bg-emerald-600 text-white dark:bg-emerald-400 dark:text-slate-950'
                          : 'border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5'
                      }`}
                    >
                      {st.labelAr}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !smartFocusEnabled;
                      setSmartFocusEnabled(next);
                      if (next && selectedNodeId) setPendingFocusNodeId(selectedNodeId);
                    }}
                    className={`min-h-9 rounded-xl px-2.5 py-1.5 text-center text-[11px] font-extrabold ${
                      smartFocusEnabled
                        ? 'bg-emerald-600 text-white dark:bg-emerald-400 dark:text-slate-950'
                        : 'border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5'
                    }`}
                  >
                    {smartFocusEnabled ? '✓ تركيز ذكي' : 'تحكم يدوي حر'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSearch((v) => !v);
                      setIsControlPanelOpen(false);
                    }}
                    className="min-h-9 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 px-2.5 py-1.5 text-center text-[11px] font-extrabold flex items-center justify-center gap-1"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>بحث في الخريطة</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={handleExpandAllBranches}
                    className="min-h-9 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 px-2 py-1.5 text-center text-[11px] font-bold"
                  >
                    توسيع الكل
                  </button>
                  <button
                    type="button"
                    onClick={handleCollapseSubBranches}
                    className="min-h-9 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 px-2 py-1.5 text-center text-[11px] font-bold"
                  >
                    طي الفروع
                  </button>
                  <button
                    type="button"
                    onClick={handleResetAutoLayout}
                    className="min-h-9 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 px-2 py-1.5 text-center text-[11px] font-bold"
                  >
                    ملاءمة
                  </button>
                </div>

                {!compact && (
                  <div className="grid grid-cols-3 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleExportHtml()}
                      className="min-h-9 rounded-xl bg-emerald-600 text-white dark:bg-emerald-400 dark:text-slate-950 px-2 py-1.5 text-center text-[11px] font-extrabold"
                    >
                      تصدير HTML
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportJson()}
                      className="min-h-9 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 px-2 py-1.5 text-center text-[11px] font-bold"
                    >
                      تصدير JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportSvg()}
                      className="min-h-9 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 px-2 py-1.5 text-center text-[11px] font-bold"
                    >
                      تصدير SVG
                    </button>
                  </div>
                )}
              </section>
            </div>
          </aside>
        </div>
      )}

      {isFullScreenViewerOpen && (
        <MindMapFullScreenViewer
          mapDocument={effectiveDoc}
          onClose={() => setIsFullScreenViewerOpen(false)}
          showToast={showToast}
          onChangeDocument={onChangeDocument}
        />
      )}
    </div>
  );
};
