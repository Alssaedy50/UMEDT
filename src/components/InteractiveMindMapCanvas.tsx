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
}

export const InteractiveMindMapCanvas: React.FC<InteractiveMindMapCanvasProps> = ({
  document: doc,
  onChangeDocument,
  editable = true,
  compact = false,
  heightClassName,
  onRequestFullscreen,
  showToast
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
  const [pendingFocusNodeId, setPendingFocusNodeId] = useState<string | null>(null);

  // Editing states inside Inspector
  const [isEditingNode, setIsEditingNode] = useState<boolean>(false);
  const [editLabel, setEditLabel] = useState<string>('');
  const [editSublabel, setEditSublabel] = useState<string>('');
  const [editNote, setEditNote] = useState<string>('');
  const [editRole, setEditRole] = useState<MindMapNodeRole>('concept');
  const [editShape, setEditShape] = useState<NonNullable<MindMapNode['shape']>>('rounded');
  const [editColor, setEditColor] = useState<string>('');
  const [selectedSwatchColor, setSelectedSwatchColor] = useState<string>(MIND_MAP_COLOR_SWATCHES[0].base);

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (toolsDropdownRef.current && !toolsDropdownRef.current.contains(event.target as Node)) toolsDropdownRef.current.removeAttribute('open');
    };
    document.addEventListener('pointerdown', closeOutside, true);
    return () => document.removeEventListener('pointerdown', closeOutside, true);
  }, []);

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
      {/* Permanently Visible Quick Display & Coloring Options Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-0.5">
          {/* Compact dropdown keeps extra tools accessible */}
          <details ref={toolsDropdownRef} className="group relative z-30 shrink-0">
            <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-extrabold text-slate-800 shadow-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100">
              <span aria-hidden="true">☰</span><span>أدوات الخريطة وإعداداتها</span><span className="text-slate-400 transition-transform group-open:rotate-180">⌄</span>
            </summary>
            <div
              onClick={(event) => {
                if ((event.target as HTMLElement).closest('button'))
                  event.currentTarget.closest('details')?.removeAttribute('open');
              }}
              className="absolute right-0 top-full mt-2 flex max-h-[min(72dvh,600px)] w-[min(320px,calc(100vw-32px))] max-w-[calc(100vw-32px)] flex-col gap-2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            >
              {/* Orientation Switcher: Horizontal vs Vertical */}
              <div className="space-y-1">
                <div className="text-[10px] font-black text-slate-400 px-1">اتجاه عرض الخريطة</div>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
                  {STYLE_LABELS.map((st) => {
                    const active = localStyle === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => handleStyleChange(st.id)}
                        className={`px-2 py-2 rounded-lg text-[11px] font-extrabold transition-colors ${
                          active
                            ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-white/50 dark:hover:bg-slate-700'
                        }`}
                      >
                        {st.labelAr}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Map Coloring Modes (5 distinct modes) */}
              <div className="space-y-1">
                <div className="text-[10px] font-black text-slate-400 px-1">طريقة تلوين الخريطة</div>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
                  {MIND_MAP_COLOR_MODES.map((cm) => {
                    const active = localColorMode === cm.id;
                    return (
                      <button
                        key={cm.id}
                        type="button"
                        onClick={() => handleColorModeChange(cm.id)}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-extrabold transition-colors ${
                          active
                            ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-white/50 dark:hover:bg-slate-700'
                        }`}
                      >
                        {cm.shortLabelAr}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Camera Control Mode: Free Manual vs Smart Focus */}
              <div className="space-y-1">
                <div className="text-[10px] font-black text-slate-400 px-1">نظام الكاميرا والتركيز</div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !smartFocusEnabled;
                    setSmartFocusEnabled(next);
                    if (next && selectedNodeId) {
                      setPendingFocusNodeId(selectedNodeId);
                    }
                  }}
                  className={`w-full min-h-[34px] px-3 py-1.5 rounded-xl border text-[11px] font-extrabold text-right ${
                    smartFocusEnabled
                      ? 'bg-emerald-500 text-slate-950 border-emerald-500'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {smartFocusEnabled
                    ? '✓ العرض الذكي المدمج (مفعل)'
                    : 'تحكم يدوي حر (تفعيل العرض الذكي)'}
                </button>
              </div>

              {/* Fit, Expand/Collapse, Search & Export Controls */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={handleResetAutoLayout}
                  className="min-h-[34px] px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 hover:border-emerald-500/60"
                  title={hasCustomPositions ? 'إعادة الترتيب التلقائي وملاءمة الخريطة' : 'ملاءمة الخريطة للشاشة'}
                >
                  <RotateCcw className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{hasCustomPositions ? 'ترتيب تلقائي' : 'ملاءمة الشاشة'}</span>
                </button>

                <button
                  type="button"
                  onClick={collapsedIds.size > 0 ? handleExpandAllBranches : handleCollapseSubBranches}
                  className="min-h-[34px] px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 hover:border-emerald-500/60"
                  title={collapsedIds.size > 0 ? 'توسيع جميع الفروع' : 'طي الفروع الفرعية'}
                >
                  <GitBranch className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{collapsedIds.size > 0 ? 'توسيع الكل' : 'طي الفروع'}</span>
                </button>

                {layout.edges.some((e) => e.isCrossLink) && (
                  <button
                    type="button"
                    onClick={() => setShowRelationships((v) => !v)}
                    className={`min-h-[34px] px-2.5 py-1 rounded-xl border text-[11px] font-bold flex items-center gap-1 ${
                      showRelationships
                        ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span>{showRelationships ? 'إخفاء الروابط العرضية' : 'إظهار الروابط العرضية'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowSearch((v) => !v)}
                  className={`min-h-[34px] px-2.5 py-1 rounded-xl border text-[11px] font-bold flex items-center gap-1 ${
                    showSearch || searchTerm
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                  title="بحث داخل الخريطة"
                >
                  <Search className="w-3.5 h-3.5" />
                </button>

                {!compact && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleExportSvg()}
                      className="min-h-[34px] px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 hover:border-emerald-500/60"
                      title="تصدير صورة متجهة SVG"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-500" />
                      <span>SVG</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportJson()}
                      className="min-h-[34px] px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 hover:border-emerald-500/60"
                      title="تصدير ملف JSON"
                    >
                      <FileCode className="w-3.5 h-3.5 text-emerald-500" />
                      <span>JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportHtml()}
                      className="min-h-[34px] px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1"
                      title="تصدير صفحة HTML مستقلة تعمل دون إنترنت"
                    >
                      <FileCode className="w-3.5 h-3.5 text-sky-500" />
                      <span>حفظ HTML تفاعلي</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (onRequestFullscreen) onRequestFullscreen();
                    else setIsFullScreenViewerOpen(true);
                  }}
                  className="min-h-[34px] px-2.5 py-1 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-[11px] font-extrabold flex items-center gap-1"
                  title="فتح في الاستوديو الكامل"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>عرض الخريطة كاملة</span>
                </button>
              </div>
            </div>
          </details>

          {/* Direct Orientation Toggle Pill */}
          <div className="inline-flex shrink-0 items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5">
            <button
              type="button"
              onClick={() => handleStyleChange('hierarchical')}
              className={`min-h-[30px] rounded-lg px-2.5 text-[11px] font-extrabold transition ${
                localStyle === 'hierarchical'
                  ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              أفقي
            </button>
            <button
              type="button"
              onClick={() => handleStyleChange('radial')}
              className={`min-h-[30px] rounded-lg px-2.5 text-[11px] font-extrabold transition ${
                localStyle === 'radial'
                  ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              عمودي
            </button>
          </div>

          {/* Direct Coloring Mode Pills */}
          <div
            className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5"
            role="group"
            aria-label="طريقة تلوين الخريطة"
          >
            {MIND_MAP_COLOR_MODES.map((cm) => (
              <button
                key={cm.id}
                type="button"
                onClick={() => handleColorModeChange(cm.id)}
                className={`min-h-[30px] rounded-lg px-2 text-[10.5px] font-extrabold transition ${
                  localColorMode === cm.id
                    ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {cm.shortLabelAr}
              </button>
            ))}
          </div>

          {localColorMode === 'single' && (
            <div className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1">
              {MIND_MAP_COLOR_SWATCHES.map((sw) => (
                <button
                  key={sw.name}
                  type="button"
                  onClick={() => applyUnifiedSwatchToMap(sw.base)}
                  title={sw.name}
                  aria-label={`توحيد لون الخريطة ${sw.name}`}
                  className={`h-5 w-5 rounded-full border-2 ${
                    selectedSwatchColor === sw.base ? 'border-white ring-1 ring-emerald-400' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: sw.base }}
                />
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            if (onRequestFullscreen) onRequestFullscreen();
            else setIsFullScreenViewerOpen(true);
          }}
          className="min-h-9 shrink-0 px-3 py-1 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-xs"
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

                {/* Circular Expand/Collapse Toggle (Bottom center in Vertical mode, Right center in Horizontal mode) */}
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
            {hiddenNodeIds.size > 0 && (
              <button
                type="button"
                onClick={() => setHiddenNodeIds(new Set())}
                className="px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-extrabold"
              >
                إظهار العقد المخفية ({hiddenNodeIds.size})
              </button>
            )}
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

      {/* Collapsible Bottom Sheet Selected Node Inspector & Inline Editor */}
      {selectedNode && (
        <div
          dir="rtl"
          className={`rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg transition-all ${
            inspectorSnap === 'minimized' && !isEditingNode
              ? 'px-3 py-2'
              : inspectorSnap === 'compact' && !isEditingNode
                ? 'p-3 max-h-[34dvh] overflow-y-auto'
                : 'p-3.5 max-h-[54dvh] overflow-y-auto'
          }`}
        >
          {!isEditingNode ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-1.5">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  {(() => {
                    const rm = MIND_MAP_ROLE_META[selectedNode.role] || MIND_MAP_ROLE_META.concept;
                    const RIcon = rm.icon;
                    return (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-extrabold ${rm.badgeClass}`}
                      >
                        <RIcon className="w-3 h-3" />
                        <span>{rm.labelAr}</span>
                      </span>
                    );
                  })()}
                  {inspectorSnap === 'minimized' && (
                    <span
                      dir={detectTextDirection(selectedNode.label)}
                      style={{ unicodeBidi: 'isolate' }}
                      className="text-xs font-extrabold text-slate-900 dark:text-white truncate max-w-[160px]"
                    >
                      {selectedNode.label}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => focusNodeCluster(selectedNode.id)}
                    className="min-h-[30px] px-2 py-1 rounded-xl bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30 text-[10px] font-extrabold flex items-center gap-1"
                    title="توسيط البطاقة وفروعها في منتصف الشاشة"
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>تركيز ذكي</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setInspectorSnap((prev) =>
                        prev === 'minimized'
                          ? 'compact'
                          : prev === 'compact'
                            ? 'expanded'
                            : 'minimized'
                      )
                    }
                    className="min-h-[30px] px-2 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-extrabold flex items-center gap-1"
                    title="تغيير حجم بطاقة تفاصيل العقدة"
                  >
                    {inspectorSnap === 'minimized' ? (
                      <>
                        <ChevronUp className="w-3.5 h-3.5 text-emerald-500" />
                        <span>عرض الشرح</span>
                      </>
                    ) : inspectorSnap === 'compact' ? (
                      <>
                        <ChevronUp className="w-3.5 h-3.5 text-emerald-500" />
                        <span>الشرح الكامل</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-500" />
                        <span>تصغير</span>
                      </>
                    )}
                  </button>
                  {editable && onChangeDocument && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleAddChildNode(selectedNode.id)}
                        className="min-h-[30px] px-2.5 py-1 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-[11px] font-extrabold flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>فرع</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setInspectorSnap('expanded');
                          setIsEditingNode(true);
                        }}
                        className="min-h-[30px] px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-emerald-500" />
                        <span>تعديل</span>
                      </button>
                      {!compact && (
                        <button
                          type="button"
                          onClick={() => setLinkSourceId(selectedNode.id)}
                          className="min-h-[30px] px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold flex items-center gap-1"
                          title="ربط هذه العقدة بعقدة أخرى"
                        >
                          <Link2 className="w-3.5 h-3.5 text-emerald-500" />
                          <span>ربط</span>
                        </button>
                      )}
                      {selectedNode.id !== doc.rootNodeId && (
                        <button
                          type="button"
                          onClick={() => handleDeleteNode(selectedNode.id)}
                          className="min-h-[30px] px-2 py-1 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-bold flex items-center gap-1"
                          title="حذف العقدة وفروعها"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {inspectorSnap !== 'minimized' && (
                <div className="space-y-1.5">
                  <h4
                    dir={detectTextDirection(selectedNode.label)}
                    style={{ unicodeBidi: 'isolate' }}
                    className="text-sm font-extrabold text-slate-900 dark:text-white break-words"
                  >
                    {selectedNode.label}
                  </h4>
                  {selectedNode.sublabel && (
                    <div
                      dir="auto"
                      style={{ unicodeBidi: 'isolate' }}
                      className="text-xs font-bold text-emerald-700 dark:text-emerald-300"
                    >
                      {selectedNode.sublabel}
                    </div>
                  )}
                  {selectedNode.note && (
                    <p
                      dir="auto"
                      style={{ unicodeBidi: 'isolate' }}
                      className={`text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line bg-slate-50 dark:bg-slate-950 p-2.5 rounded-xl border border-slate-200/70 dark:border-slate-800 ${
                        inspectorSnap === 'compact' ? 'line-clamp-4' : ''
                      }`}
                    >
                      {selectedNode.note}
                    </p>
                  )}
                </div>
              )}

              {inspectorSnap === 'expanded' && editable && onChangeDocument && (
                <div className="space-y-2 rounded-xl border border-slate-200 p-2.5 dark:border-slate-700">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-black">
                    <span>ألوان العقدة والفرع</span>
                    <span className="text-[10px] text-slate-400">
                      {selectedNode.color
                        ? 'لون يدوي'
                        : (doc.colorMode || 'branch') === 'branch'
                          ? 'تلقائي حسب الفرع'
                          : 'تلقائي حسب الدور'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {MIND_MAP_COLOR_SWATCHES.map((swatch) => (
                      <button
                        key={swatch.name}
                        type="button"
                        title={swatch.name}
                        aria-label={`لون ${swatch.name}`}
                        onClick={() => applySwatchToSelectedNode(swatch.base)}
                        className={`h-6 w-6 rounded-full border-2 ${
                          selectedSwatchColor === swatch.base
                            ? 'border-white ring-2 ring-emerald-400'
                            : 'border-slate-400/40'
                        }`}
                        style={{ backgroundColor: swatch.base }}
                      />
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        onChangeDocument({
                          ...doc,
                          nodes: doc.nodes.map((node) =>
                            node.id === selectedNode.id ? { ...node, color: undefined } : node
                          ),
                          updatedAt: new Date().toISOString()
                        })
                      }
                      className="rounded-lg border border-slate-300 px-2 text-[10px] font-bold dark:border-slate-600"
                    >
                      تلقائي
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={applySwatchToSelectedBranch}
                    className="w-full rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-black text-slate-950"
                  >
                    تطبيق اللون على الفرع بالكامل
                  </button>
                </div>
              )}

              {/* Connected custom edges: readable relationship cards instead of crowded inline pills */}
              {inspectorSnap !== 'minimized' && connectedEdgesForSelected.length > 0 && (
                <section className="mt-2 space-y-2 rounded-xl border border-sky-500/20 bg-sky-500/[0.045] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-black text-sky-600 dark:text-sky-300">العلاقات مع البطاقات الأخرى</span>
                    <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-bold text-sky-600 dark:text-sky-300">{connectedEdgesForSelected.length} علاقة</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {connectedEdgesForSelected.map((ed) => (
                      <div key={ed.id} className="min-w-0 rounded-lg border border-slate-200 bg-white/80 p-2 dark:border-slate-700 dark:bg-slate-950/45">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-[11px] font-extrabold text-slate-800 dark:text-slate-100" dir="auto">{nodeTitleMap.get(ed.sourceId)}</span>
                          <span className="shrink-0 text-sky-500">⟶</span>
                          <span className="min-w-0 flex-1 truncate text-[11px] font-extrabold text-slate-800 dark:text-slate-100" dir="auto">{nodeTitleMap.get(ed.targetId)}</span>
                          {editable && onChangeDocument && (
                            <button type="button" onClick={() => handleDeleteEdge(ed.id)} className="shrink-0 rounded-md p-1 text-rose-500 hover:bg-rose-500/10" title="حذف العلاقة" aria-label="حذف العلاقة">
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        {ed.label && <p className="mt-1.5 rounded-md bg-sky-500/[0.06] px-2 py-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300" dir="auto">{ed.label}</p>}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Optional link edge settings when linkSourceId is active */}
              {linkSourceId === selectedNode.id && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <input
                    type="text"
                    dir="auto"
                    value={pendingEdgeLabel}
                    onChange={(e) => setPendingEdgeLabel(e.target.value)}
                    placeholder="تسمية العلاقة (مثلاً: يؤدي إلى / First-line)..."
                    className="flex-1 min-w-[180px] min-h-[34px] px-2.5 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                  />
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pendingEdgeDashed}
                      onChange={(e) => setPendingEdgeDashed(e.target.checked)}
                    />
                    <span>خط متقطع</span>
                  </label>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleSaveSelectedNodeEdit} className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-bold text-slate-500 block mb-1">
                    النص الرئيسي للعقدة *
                  </label>
                  <input
                    type="text"
                    dir="auto"
                    required
                    value={editLabel}
                    onChange={(e) => setEditLabel(e.target.value)}
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-500 block mb-1">
                    المؤشر الثانوي / الترجمة
                  </label>
                  <input
                    type="text"
                    dir="auto"
                    value={editSublabel}
                    onChange={(e) => setEditSublabel(e.target.value)}
                    placeholder="اختياري..."
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                  />
                </div>
              </div>

              {selectedNode.id !== doc.rootNodeId && (
                <div>
                  <label className="text-[11px] font-bold text-slate-500 block mb-1">
                    التصنيف الطبي للعقدة
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      ['concept', 'mechanism', 'diagnosis', 'treatment', 'warning'] as MindMapNodeRole[]
                    ).map((roleKey) => {
                      const rm = MIND_MAP_ROLE_META[roleKey];
                      const RIcon = rm.icon;
                      const active = editRole === roleKey;
                      return (
                        <button
                          key={roleKey}
                          type="button"
                          onClick={() => setEditRole(roleKey)}
                          className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold flex items-center gap-1 transition-colors ${
                            active
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : rm.badgeClass
                          }`}
                        >
                          <RIcon className="w-3 h-3" />
                          <span>{rm.labelAr}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-500 block mb-1">شكل العقدة</label>
                  <select value={editShape} onChange={(e) => setEditShape(e.target.value as NonNullable<MindMapNode['shape']>)} className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-800 dark:bg-slate-950">
                    <option value="rounded">مستطيل مستدير</option><option value="pill">بيضاوي</option><option value="diamond">مُعين</option><option value="hexagon">سداسي</option><option value="circle">دائري</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-500 block mb-1">لون مخصص</label>
                  <div className="flex flex-wrap items-center gap-2">{MIND_MAP_COLOR_SWATCHES.map((swatch) => <button key={swatch.name} type="button" title={swatch.name} aria-label={`لون ${swatch.name}`} onClick={() => setEditColor(swatch.base)} className={`h-7 w-7 rounded-full border-2 ${editColor === swatch.base ? 'border-white ring-2 ring-emerald-400' : 'border-slate-400/40'}`} style={{ backgroundColor: swatch.base }} />)}<button type="button" onClick={() => setEditColor('')} className="min-h-8 rounded-lg bg-slate-100 px-3 text-[10px] font-bold dark:bg-slate-800">تلقائي</button></div>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-500 block mb-1">
                  ملاحظة سريرية تفصيلية (تظهر عند النقر)
                </label>
                <textarea
                  rows={6}
                  dir="auto"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder="تفاصيل سريرية، آلية، أو تنبيه امتحاني..."
                  className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditingNode(false)}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="min-h-[36px] px-4 py-1.5 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>حفظ العقدة</span>
                </button>
              </div>
            </form>
          )}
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
