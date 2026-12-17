import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  GitBranch,
  Layers,
  Maximize2,
  Minus,
  Plus,
  MoreVertical,
  X
} from 'lucide-react';
import {
  MIND_MAP_CARD_SHAPES,
  MindMapColorMode,
  MindMapDocument,
  MindMapNode,
  MindMapStyle,
  buildMindMapShapePathD
} from '../types/mindMap';
import { MIND_MAP_COLOR_MODES, MIND_MAP_COLOR_SWATCHES } from '../services/mindMapColorEngine';
import { computeMindMapLayout } from '../services/mindMapLayoutEngine';
import { buildStandaloneMindMapSvg, upsertMindMap } from '../services/mindMapStorageService';
import { buildStandaloneMindMapHtmlV2 as buildStandaloneMindMapHtml } from '../services/mindMapStandaloneExportServiceV2';
import { prepareAndDownloadFile } from '../utils/downloadHelper';
import { detectTextDirection, isLatinLeadText } from '../utils/bidiHelper';

interface MindMapFullScreenViewerProps {
  mapDocument: MindMapDocument;
  onClose: () => void;
  showToast?: (message: string, type?: string) => void;
  onChangeDocument?: (nextDoc: MindMapDocument) => void;
  onEdit?: () => void;
}

type PointerPoint = { x: number; y: number };
type SheetSnapState = 'minimized' | 'expanded';
type Gesture =
  | {
      type: 'pan';
      pointerId: number;
      startX: number;
      startY: number;
      originX: number;
      originY: number;
      nodeId?: string;
      actionNodeId?: string;
      edgeId?: string;
      moved: boolean;
    }
  | {
      type: 'pinch';
      startDistance: number;
      startScale: number;
      worldX: number;
      worldY: number;
      moved: boolean;
    }
  | null;

const STYLE_OPTIONS: Array<{ id: MindMapStyle; labelAr: string }> = [
  { id: 'hierarchical', labelAr: 'Horizontal' },
  { id: 'radial', labelAr: 'Vertical' }
];

function distance(a: PointerPoint, b: PointerPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function midpoint(a: PointerPoint, b: PointerPoint): PointerPoint {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export const MindMapFullScreenViewer: React.FC<MindMapFullScreenViewerProps> = ({
  mapDocument,
  onClose,
  showToast,
  onChangeDocument,
  onEdit
}) => {
  const headerRef = useRef<HTMLElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pointersRef = useRef<Map<number, PointerPoint>>(new Map());
  const gestureRef = useRef<Gesture>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isAnimatingTransform, setIsAnimatingTransform] = useState(false);
  const transformRef = useRef({ zoom: 1, pan: { x: 0, y: 0 } });
  const onCloseRef = useRef(onClose);
  const historyEntryRef = useRef(false);
  const editTransitionRef = useRef(false);
  const initialCameraKeyRef = useRef<string | null>(null);
  const toolsContainerRef = useRef<HTMLDivElement | null>(null);

  // Active orientation (user can switch between horizontal left-to-right and vertical top-to-bottom)
  const [activeStyle, setActiveStyle] = useState<MindMapStyle>(
    mapDocument.style === 'radial' ? 'radial' : 'hierarchical'
  );
  const [localNodes, setLocalNodes] = useState<MindMapNode[]>(() => mapDocument.nodes);
  useEffect(() => {
    setActiveStyle(mapDocument.style === 'radial' ? 'radial' : 'hierarchical');
  }, [mapDocument.id, mapDocument.style]);
  useEffect(() => {
    setLocalNodes(mapDocument.nodes);
  }, [mapDocument.id, mapDocument.nodes]);

  // Individual node show/hide control (allows hiding any main or sub-node)
  const [hiddenNodeIds, setHiddenNodeIds] = useState<Set<string>>(() => new Set());
  const [showNodesPanel, setShowNodesPanel] = useState(false);
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const [showRelationships, setShowRelationships] = useState(false);
  const [smartFocusEnabled, setSmartFocusEnabled] = useState(true);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [activeColorMode, setActiveColorMode] = useState<MindMapColorMode>(mapDocument.colorMode || 'branch');
  const [selectedSwatchColor, setSelectedSwatchColor] = useState<string>(MIND_MAP_COLOR_SWATCHES[0].base);
  const [activeArrowSize, setActiveArrowSize] = useState<number>(mapDocument.arrowSize ?? 2);
  const [activeShowTreeArrows, setActiveShowTreeArrows] = useState<boolean>(Boolean(mapDocument.showTreeArrows));
  const [activeDefaultBorderWidth, setActiveDefaultBorderWidth] = useState<number | undefined>(
    mapDocument.defaultBorderWidth
  );
  const [activeDefaultBorderStyle, setActiveDefaultBorderStyle] = useState<
    MindMapDocument['defaultBorderStyle']
  >(mapDocument.defaultBorderStyle);

  useEffect(() => {
    setActiveColorMode(mapDocument.colorMode || 'branch');
    setActiveArrowSize(mapDocument.arrowSize ?? 2);
    setActiveShowTreeArrows(Boolean(mapDocument.showTreeArrows));
    setActiveDefaultBorderWidth(mapDocument.defaultBorderWidth);
    setActiveDefaultBorderStyle(mapDocument.defaultBorderStyle);
  }, [
    mapDocument.id,
    mapDocument.colorMode,
    mapDocument.arrowSize,
    mapDocument.showTreeArrows,
    mapDocument.defaultBorderWidth,
    mapDocument.defaultBorderStyle
  ]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const overlayWindow = window as Window & { __umedtMindMapViewerOpen?: boolean };
    overlayWindow.__umedtMindMapViewerOpen = true;
    window.history.pushState(
      { ...(window.history.state || {}), umedtMindMapViewer: true },
      '',
      window.location.href
    );
    historyEntryRef.current = true;
    const handlePopState = () => {
      historyEntryRef.current = false;
      overlayWindow.__umedtMindMapViewerOpen = false;
      if (editTransitionRef.current) {
        editTransitionRef.current = false;
        return;
      }
      onCloseRef.current();
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      overlayWindow.__umedtMindMapViewerOpen = false;
    };
  }, []);

  const requestClose = useCallback(() => {
    const overlayWindow = window as Window & { __umedtMindMapViewerOpen?: boolean };
    overlayWindow.__umedtMindMapViewerOpen = false;
    if (historyEntryRef.current) {
      historyEntryRef.current = false;
      const nextHistoryState = { ...(window.history.state || {}) } as Record<string, unknown>;
      delete nextHistoryState.umedtMindMapViewer;
      window.history.replaceState(nextHistoryState, '', window.location.href);
    }
    onCloseRef.current();
  }, []);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [activeRelationshipId, setActiveRelationshipId] = useState<string | null>(null);

  useAndroidBackHandler(
    true,
    () => {
      if (showToolsMenu) {
        setShowToolsMenu(false);
        return true;
      }
      if (activeRelationshipId) {
        setActiveRelationshipId(null);
        return true;
      }
      if (selectedEdgeId) {
        setSelectedEdgeId(null);
        return true;
      }
      if (selectedNodeId) {
        setSelectedNodeId(null);
        return true;
      }
      requestClose();
      return true;
    },
    BACK_PRIORITY.POPUP
  );
  const selectedNodeIdRef = useRef<string | null>(null);
  useEffect(() => {
    selectedNodeIdRef.current = selectedNodeId;
  }, [selectedNodeId]);

  const [sheetSnap, setSheetSnap] = useState<SheetSnapState>('expanded');
  const sheetSnapRef = useRef<SheetSnapState>('expanded');
  useEffect(() => {
    sheetSnapRef.current = sheetSnap;
  }, [sheetSnap]);

  const [isSequentialMode, setIsSequentialMode] = useState(false);
  const [sequenceIndex, setSequenceIndex] = useState(0);

  const buildDefaultCollapsedSet = useCallback(
    () =>
      new Set(
        localNodes
          .filter(
            (node) =>
              node.id !== mapDocument.rootNodeId &&
              localNodes.some((child) => child.parentId === node.id)
          )
          .map((node) => node.id)
      ),
    [localNodes, mapDocument.rootNodeId]
  );

  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());

  const isDark = true;

  // Compute all nodes hidden by explicit user hide (including their descendants)
  const effectiveHiddenIds = useMemo(() => {
    if (hiddenNodeIds.size === 0) return new Set<string>();
    const hidden = new Set<string>();
    hiddenNodeIds.forEach((id) => {
      if (id !== mapDocument.rootNodeId) hidden.add(id);
    });
    let changed = true;
    while (changed) {
      changed = false;
      for (const n of localNodes) {
        if (n.parentId && hidden.has(n.parentId) && !hidden.has(n.id)) {
          hidden.add(n.id);
          changed = true;
        }
      }
    }
    return hidden;
  }, [hiddenNodeIds, localNodes, mapDocument.rootNodeId]);

  const styledDocument = useMemo<MindMapDocument>(() => {
    const styleChanged = activeStyle !== mapDocument.style;
    const filteredNodes = localNodes
      .filter((n) => !effectiveHiddenIds.has(n.id))
      .map((n) => (styleChanged ? { ...n, position: undefined } : n));
    const validIds = new Set(filteredNodes.map((n) => n.id));
    return {
      ...mapDocument,
      style: activeStyle,
      colorMode: activeColorMode,
      arrowSize: activeArrowSize,
      showTreeArrows: activeShowTreeArrows,
      defaultBorderWidth: activeDefaultBorderWidth,
      defaultBorderStyle: activeDefaultBorderStyle,
      nodes: filteredNodes,
      edges: mapDocument.edges.filter(
        (e) => validIds.has(e.sourceId) && validIds.has(e.targetId)
      )
    };
  }, [
    mapDocument,
    activeStyle,
    activeColorMode,
    activeArrowSize,
    activeShowTreeArrows,
    activeDefaultBorderWidth,
    activeDefaultBorderStyle,
    localNodes,
    effectiveHiddenIds
  ]);

  const childCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    styledDocument.nodes.forEach((n) => {
      if (n.parentId) {
        counts.set(n.parentId, (counts.get(n.parentId) || 0) + 1);
      }
    });
    return counts;
  }, [styledDocument.nodes]);

  const sequenceNodes = useMemo(() => {
    const byParent = new Map<string, typeof styledDocument.nodes>();
    styledDocument.nodes.forEach((node) => {
      const key = node.parentId || '__root__';
      byParent.set(key, [...(byParent.get(key) || []), node]);
    });
    const ordered: typeof styledDocument.nodes = [];
    const visited = new Set<string>();
    const visit = (id: string) => {
      const node = styledDocument.nodes.find((item) => item.id === id);
      if (!node || visited.has(id)) return;
      visited.add(id);
      ordered.push(node);
      (byParent.get(id) || [])
        .slice()
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .forEach((child) => visit(child.id));
    };
    visit(styledDocument.rootNodeId);
    styledDocument.nodes.forEach((node) => visit(node.id));
    return ordered;
  }, [styledDocument]);

  const sequentialVisibleIds = useMemo(() => {
    const current =
      sequenceNodes[Math.min(sequenceIndex, Math.max(0, sequenceNodes.length - 1))];
    if (!current) return new Set<string>();
    const visible = new Set<string>([current.id]);
    const nodeById = new Map(styledDocument.nodes.map((node) => [node.id, node]));
    let parentId = current.parentId;
    while (parentId && nodeById.has(parentId) && !visible.has(parentId)) {
      visible.add(parentId);
      parentId = nodeById.get(parentId)?.parentId || null;
    }
    if (current.parentId) {
      styledDocument.nodes
        .filter((node) => node.parentId === current.parentId)
        .forEach((node) => visible.add(node.id));
    }
    styledDocument.nodes
      .filter((node) => node.parentId === current.id)
      .forEach((node) => visible.add(node.id));
    return visible;
  }, [styledDocument.nodes, sequenceNodes, sequenceIndex]);

  const displayDocument = useMemo(() => {
    if (!isSequentialMode) return styledDocument;
    const nodes = styledDocument.nodes.filter((node) => sequentialVisibleIds.has(node.id));
    const visibleIds = new Set(nodes.map((node) => node.id));
    return {
      ...styledDocument,
      nodes,
      edges: styledDocument.edges.filter(
        (edge) => visibleIds.has(edge.sourceId) && visibleIds.has(edge.targetId)
      )
    };
  }, [styledDocument, isSequentialMode, sequentialVisibleIds]);

  const layout = useMemo(
    () => computeMindMapLayout(displayDocument, isSequentialMode ? new Set() : collapsedIds),
    [displayDocument, isSequentialMode, collapsedIds]
  );

  const nodeBounds = useMemo(() => {
    if (!layout.nodes.length) {
      return { width: layout.bounds.width, height: layout.bounds.height, offsetX: 0, offsetY: 0 };
    }
    const minX = Math.min(...layout.nodes.map((node) => node.x - node.width / 2));
    const minY = Math.min(...layout.nodes.map((node) => node.y - node.height / 2));
    const maxX = Math.max(...layout.nodes.map((node) => node.x + node.width / 2));
    const maxY = Math.max(...layout.nodes.map((node) => node.y + node.height / 2));
    return {
      width: Math.max(320, maxX - minX),
      height: Math.max(240, maxY - minY),
      offsetX: minX - layout.bounds.minX,
      offsetY: minY - layout.bounds.minY
    };
  }, [layout.nodes, layout.bounds]);

  const fullLayout = useMemo(
    () => computeMindMapLayout(styledDocument, new Set()),
    [styledDocument]
  );

  const svgMarkup = useMemo(
    () =>
      buildStandaloneMindMapSvg(displayDocument, layout, true).replace(
        /^<\?xml[^>]*>\s*/,
        ''
      ),
    [displayDocument, layout]
  );

  const selectedNode = useMemo(
    () => styledDocument.nodes.find((node) => node.id === selectedNodeId) || null,
    [styledDocument.nodes, selectedNodeId]
  );

  const selectedCrossRelationships = useMemo(() => {
    if (!selectedNode) return [];
    const visibleById = new Map(displayDocument.nodes.map((node) => [node.id, node]));
    return displayDocument.edges
      .filter((edge) => edge.sourceId === selectedNode.id || edge.targetId === selectedNode.id)
      .map((edge) => ({
        id: edge.id,
        relatedNode: visibleById.get(edge.sourceId === selectedNode.id ? edge.targetId : edge.sourceId),
        label: edge.label,
        sourceNode: visibleById.get(edge.sourceId),
        targetNode: visibleById.get(edge.targetId),
        outgoing: edge.sourceId === selectedNode.id
      }))
      .filter((item) => Boolean(item.relatedNode));
  }, [displayDocument.nodes, displayDocument.edges, selectedNode]);

  const selectedNodePath = useMemo(() => {
    if (!selectedNode) return [];
    const byId = new Map(styledDocument.nodes.map((node) => [node.id, node]));
    const path: typeof styledDocument.nodes = [];
    const seen = new Set<string>();
    let current: typeof selectedNode | undefined = selectedNode;
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      path.unshift(current);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    return path;
  }, [styledDocument.nodes, selectedNode]);

  const applyTransform = useCallback(
    (nextZoom: number, nextPan: { x: number; y: number }, animate = false) => {
      transformRef.current = { zoom: nextZoom, pan: nextPan };
      setIsAnimatingTransform(animate);
      setZoom(nextZoom);
      setPan(nextPan);
      if (stageRef.current) {
        stageRef.current.style.transition = animate
          ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
          : 'none';
        stageRef.current.style.transform = `translate3d(${nextPan.x}px, ${nextPan.y}px, 0) scale(${nextZoom})`;
      }
    },
    []
  );

  const getReservedBottomHeight = useCallback(
    (vh: number, hasSelected: boolean, snap: SheetSnapState, isSeq = false): number => {
      const seqHeight = isSeq ? 62 : 0;
      if (!hasSelected) return 18 + seqHeight;
      if (snap === 'minimized') return 66 + seqHeight;
      if (snap === 'expanded') return Math.min(420, Math.round(vh * 0.48)) + 18 + seqHeight;
      return 14 + seqHeight;
    },
    []
  );

  /**
   * Smart Focus: frames a target node AND its visible direct children inside the unobstructed
   * canvas area (clearing the left zoom dock, top header, and bottom detail sheet) without
   * ever clipping the selected card on mobile screens.
   */
  const focusNodeCluster = useCallback(
    (nodeId: string, includeParent = false, snapOverride?: SheetSnapState) => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const targetPositioned = layout.nodes.find((n) => n.node.id === nodeId);
      if (!targetPositioned) return;

      const clusterNodes = [targetPositioned];
      layout.nodes.forEach((n) => {
        if (n.node.parentId === nodeId) {
          clusterNodes.push(n);
        }
      });
      if ((includeParent || isSequentialMode) && targetPositioned.node.parentId) {
        const parentPositioned = layout.nodes.find(
          (n) => n.node.id === targetPositioned.node.parentId
        );
        if (parentPositioned) clusterNodes.push(parentPositioned);
      }

      const vbMinX = layout.bounds.minX;
      const vbMinY = layout.bounds.minY;
      const isVertical = activeStyle === 'radial';

      let minLocalX = Infinity;
      let minLocalY = Infinity;
      let maxLocalX = -Infinity;
      let maxLocalY = -Infinity;

      for (const pn of clusterNodes) {
        const localLeft = pn.x - pn.width / 2 - vbMinX;
        const localTop = pn.y - pn.height / 2 - vbMinY;
        const localRight =
          pn.x + pn.width / 2 + (!isVertical && pn.hasChildren ? 26 : 0) - vbMinX;
        const localBottom =
          pn.y + pn.height / 2 + (isVertical && pn.hasChildren ? 26 : 0) - vbMinY;
        if (localLeft < minLocalX) minLocalX = localLeft;
        if (localTop < minLocalY) minLocalY = localTop;
        if (localRight > maxLocalX) maxLocalX = localRight;
        if (localBottom > maxLocalY) maxLocalY = localBottom;
      }

      const padX = 28;
      const padY = 24;
      const clusterW = Math.max(160, maxLocalX - minLocalX + padX * 2);
      const clusterH = Math.max(100, maxLocalY - minLocalY + padY * 2);
      const localCenterX = (minLocalX + maxLocalX) / 2;
      const localCenterY = (minLocalY + maxLocalY) / 2;

      const leftInset = 64; // Clear the floating zoom dock on the left
      const rightInset = 14;
      const topInset = 16;
      const activeSnap = snapOverride || sheetSnapRef.current;
      const reservedBottom = getReservedBottomHeight(
        viewport.clientHeight,
        true,
        activeSnap,
        isSequentialMode
      );
      const usableWidth = Math.max(180, viewport.clientWidth - leftInset - rightInset);
      const usableHeight = Math.max(140, viewport.clientHeight - topInset - reservedBottom);

      // Guarantee the selected card itself + generous margin fits 100% inside usableWidth
      const targetCardSafeW = targetPositioned.width + 44;
      const maxSafeCardScale = usableWidth / targetCardSafeW;
      const fitScale = Math.min(usableWidth / clusterW, usableHeight / clusterH, maxSafeCardScale);
      const minReadableScale = viewport.clientWidth <= 640 ? 0.36 : 0.32;
      const nextScale = Math.max(
        minReadableScale,
        Math.min(0.88, fitScale, maxSafeCardScale)
      );

      const targetScreenX = leftInset + usableWidth / 2;
      const targetScreenY = topInset + usableHeight / 2;

      applyTransform(
        nextScale,
        {
          x: targetScreenX - localCenterX * nextScale,
          y: targetScreenY - localCenterY * nextScale
        },
        true
      );
    },
    [layout, activeStyle, isSequentialMode, applyTransform, getReservedBottomHeight]
  );

  const focusPrimaryOverview = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const width = Math.max(1, nodeBounds.width || 900);
    const height = Math.max(1, nodeBounds.height || 600);
    const topInset = 14;
    const reservedBottom = getReservedBottomHeight(
      viewport.clientHeight,
      Boolean(selectedNodeIdRef.current),
      sheetSnapRef.current,
      isSequentialMode
    );
    const usableWidth = Math.max(200, viewport.clientWidth - 16);
    const usableHeight = Math.max(150, viewport.clientHeight - topInset - reservedBottom);
    const rawFit = Math.min(usableWidth / width, usableHeight / height) * 0.95;
    const minZoomFloor = viewport.clientWidth <= 640 ? 0.22 : 0.2;
    const scale = Math.max(minZoomFloor, Math.min(1.35, rawFit));
    applyTransform(
      scale,
      {
        x: (viewport.clientWidth - width * scale) / 2 - nodeBounds.offsetX * scale,
        y: topInset + (usableHeight - height * scale) / 2 - nodeBounds.offsetY * scale
      },
      true
    );
  }, [nodeBounds, isSequentialMode, applyTransform, getReservedBottomHeight]);

  const fitToView = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const width = Math.max(1, nodeBounds.width || 900);
    const height = Math.max(1, nodeBounds.height || 600);
    const topInset = 14;
    const reservedBottom = getReservedBottomHeight(
      viewport.clientHeight,
      Boolean(selectedNodeIdRef.current),
      sheetSnapRef.current,
      isSequentialMode
    );
    const usableWidth = Math.max(200, viewport.clientWidth - 16);
    const usableHeight = Math.max(150, viewport.clientHeight - topInset - reservedBottom);
    const rawFit = Math.min(usableWidth / width, usableHeight / height) * 0.95;
    const minZoomFloor = viewport.clientWidth <= 640 ? 0.22 : 0.2;
    const scale = Math.max(minZoomFloor, Math.min(1.4, rawFit));
    applyTransform(
      scale,
      {
        x: (viewport.clientWidth - width * scale) / 2 - nodeBounds.offsetX * scale,
        y: topInset + (usableHeight - height * scale) / 2 - nodeBounds.offsetY * scale
      },
      true
    );
  }, [
    nodeBounds,
    isSequentialMode,
    applyTransform,
    getReservedBottomHeight
  ]);

  const zoomByFactor = useCallback(
    (factor: number) => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const current = transformRef.current;
      const nextZoom = Math.max(0.18, Math.min(3.2, current.zoom * factor));
      const cx = viewport.clientWidth / 2;
      const cy = viewport.clientHeight * 0.42;
      const worldX = (cx - current.pan.x) / current.zoom;
      const worldY = (cy - current.pan.y) / current.zoom;
      applyTransform(
        nextZoom,
        {
          x: cx - worldX * nextZoom,
          y: cy - worldY * nextZoom
        },
        true
      );
    },
    [applyTransform]
  );

  const selectNodeAndRevealChildren = useCallback(
    (nodeId: string) => {
      const targetId = nodeId;
      if (!isSequentialMode) {
        const byId = new Map(styledDocument.nodes.map((node) => [node.id, node]));
        const hasChildren = (childCountMap.get(targetId) || 0) > 0;
        setCollapsedIds((previous) => {
          const next = new Set(previous);
          let parentId: string | null = byId.get(targetId)?.parentId || null;
          while (parentId) {
            next.delete(parentId);
            parentId = byId.get(parentId)?.parentId || null;
          }
          if (hasChildren && next.has(targetId)) {
            next.delete(targetId);
          }
          return next;
        });
      }
      setSelectedEdgeId(null);
      setSelectedNodeId(targetId);
      setSheetSnap('expanded');
      if (isSequentialMode) {
        const index = sequenceNodes.findIndex((node) => node.id === targetId);
        if (index >= 0) setSequenceIndex(index);
      }
    },
    [styledDocument.nodes, childCountMap, isSequentialMode, sequenceNodes]
  );

  const toggleNodeBranchCollapse = useCallback(
    (nodeId: string) => {
      const hasChildren = (childCountMap.get(nodeId) || 0) > 0;
      if (!hasChildren || isSequentialMode) return;
      setCollapsedIds((previous) => {
        const next = new Set(previous);
        if (next.has(nodeId)) next.delete(nodeId);
        else next.add(nodeId);
        return next;
      });
    },
    [childCountMap, isSequentialMode]
  );

  const toggleHideNode = useCallback(
    (nodeId: string) => {
      if (nodeId === mapDocument.rootNodeId) return;
      setHiddenNodeIds((prev) => {
        const next = new Set(prev);
        if (next.has(nodeId)) {
          next.delete(nodeId);
        } else {
          next.add(nodeId);
          if (selectedNodeIdRef.current === nodeId) {
            const node = mapDocument.nodes.find((n) => n.id === nodeId);
            setSelectedNodeId(node?.parentId || null);
          }
        }
        return next;
      });
    },
    [mapDocument.rootNodeId, mapDocument.nodes]
  );

  const persistDocumentUpdate = useCallback((nextDoc: MindMapDocument) => {
    setLocalNodes(nextDoc.nodes);
    if (onChangeDocument) onChangeDocument(nextDoc);
    else upsertMindMap(nextDoc);
  }, [onChangeDocument]);

  const handleColorModeSwitch = useCallback((nextMode: MindMapColorMode) => {
    setActiveColorMode(nextMode);
    // When switching to an automatic palette mode (branch, card, level, role), clear per-node manual overrides so the chosen mode is visible across all cards
    const clearedNodes =
      nextMode === 'single'
        ? localNodes
        : localNodes.map((node) => ({ ...node, color: undefined }));
    persistDocumentUpdate({
      ...mapDocument,
      style: activeStyle,
      colorMode: nextMode,
      nodes: clearedNodes,
      updatedAt: new Date().toISOString()
    });
  }, [mapDocument, activeStyle, localNodes, persistDocumentUpdate]);

  const applyUnifiedMapColor = useCallback((color: string) => {
    setSelectedSwatchColor(color);
    setActiveColorMode('single');
    const rootId = mapDocument.rootNodeId || localNodes.find((n) => !n.parentId)?.id;
    const nextNodes = localNodes.map((node) =>
      node.id === rootId ? { ...node, color } : { ...node, color }
    );
    persistDocumentUpdate({
      ...mapDocument,
      style: activeStyle,
      colorMode: 'single',
      nodes: nextNodes,
      updatedAt: new Date().toISOString()
    });
    showToast?.('Applied unified color to all cards');
  }, [mapDocument, activeStyle, localNodes, persistDocumentUpdate, showToast]);

  const applyColorToSelectedNode = useCallback((color: string) => {
    setSelectedSwatchColor(color);
    if (activeColorMode === 'single' || !selectedNodeId) {
      applyUnifiedMapColor(color);
      return;
    }
    const nextNodes = localNodes.map((node) =>
      node.id === selectedNodeId ? { ...node, color } : node
    );
    persistDocumentUpdate({
      ...mapDocument,
      style: activeStyle,
      colorMode: activeColorMode,
      nodes: nextNodes,
      updatedAt: new Date().toISOString()
    });
  }, [mapDocument, activeStyle, activeColorMode, localNodes, selectedNodeId, applyUnifiedMapColor, persistDocumentUpdate]);

  const applyColorToSelectedBranch = useCallback(() => {
    if (!selectedNodeId) return;
    const swatch = MIND_MAP_COLOR_SWATCHES.find((item) => item.base === selectedSwatchColor) || MIND_MAP_COLOR_SWATCHES[0];
    const children = new Map<string, string[]>();
    localNodes.forEach((node) => { if (node.parentId) children.set(node.parentId, [...(children.get(node.parentId) || []), node.id]); });
    const depthById = new Map<string, number>();
    const visit = (id: string, depth: number, seen = new Set<string>()) => {
      if (seen.has(id)) return;
      seen.add(id);
      depthById.set(id, depth);
      (children.get(id) || []).forEach((childId) => visit(childId, depth + 1, seen));
    };
    visit(selectedNodeId, 0);
    const nextNodes = localNodes.map((node) =>
      depthById.has(node.id)
        ? { ...node, color: swatch.shades[Math.min(depthById.get(node.id) || 0, swatch.shades.length - 1)] }
        : node
    );
    persistDocumentUpdate({
      ...mapDocument,
      style: activeStyle,
      colorMode: activeColorMode === 'single' ? 'branch' : activeColorMode,
      nodes: nextNodes,
      updatedAt: new Date().toISOString()
    });
    if (activeColorMode === 'single') setActiveColorMode('branch');
    showToast?.('Applied color to branch and all sub-nodes');
  }, [mapDocument, activeStyle, activeColorMode, localNodes, selectedNodeId, selectedSwatchColor, persistDocumentUpdate, showToast]);

  const handleStyleSwitch = useCallback(
    (nextStyle: MindMapStyle) => {
      setActiveStyle(nextStyle);
      const updatedDoc: MindMapDocument = {
        ...mapDocument,
        style: nextStyle,
        colorMode: activeColorMode,
        arrowSize: activeArrowSize,
        showTreeArrows: activeShowTreeArrows,
        defaultBorderWidth: activeDefaultBorderWidth,
        defaultBorderStyle: activeDefaultBorderStyle,
        nodes: localNodes.map((n) => ({ ...n, position: undefined })),
        updatedAt: new Date().toISOString()
      };
      persistDocumentUpdate(updatedDoc);
    },
    [
      mapDocument,
      activeColorMode,
      activeArrowSize,
      activeShowTreeArrows,
      activeDefaultBorderWidth,
      activeDefaultBorderStyle,
      localNodes,
      persistDocumentUpdate
    ]
  );

  const handleShapeChangeInViewer = useCallback(
    (nextShape: NonNullable<MindMapNode['shape']>, applyAll = false) => {
      const targetId = selectedNodeId || mapDocument.rootNodeId;
      const nextNodes = localNodes.map((n) =>
        applyAll || n.id === targetId ? { ...n, shape: nextShape } : n
      );
      persistDocumentUpdate({
        ...mapDocument,
        style: activeStyle,
        colorMode: activeColorMode,
        arrowSize: activeArrowSize,
        showTreeArrows: activeShowTreeArrows,
        defaultBorderWidth: activeDefaultBorderWidth,
        defaultBorderStyle: activeDefaultBorderStyle,
        nodes: nextNodes,
        updatedAt: new Date().toISOString()
      });
    },
    [
      selectedNodeId,
      mapDocument,
      localNodes,
      activeStyle,
      activeColorMode,
      activeArrowSize,
      activeShowTreeArrows,
      activeDefaultBorderWidth,
      activeDefaultBorderStyle,
      persistDocumentUpdate
    ]
  );

  const handleBorderChangeInViewer = useCallback(
    (
      updates: {
        borderWidth?: number;
        borderStyle?: NonNullable<MindMapNode['borderStyle']>;
        borderColor?: string;
      },
      applyAll = false
    ) => {
      const targetId = selectedNodeId || mapDocument.rootNodeId;
      if (applyAll) {
        if (typeof updates.borderWidth === 'number') setActiveDefaultBorderWidth(updates.borderWidth);
        if (updates.borderStyle) setActiveDefaultBorderStyle(updates.borderStyle);
      }
      const nextNodes = localNodes.map((n) => {
        if (!applyAll && n.id !== targetId) return n;
        return {
          ...n,
          ...(typeof updates.borderWidth === 'number' ? { borderWidth: updates.borderWidth } : {}),
          ...(updates.borderStyle ? { borderStyle: updates.borderStyle } : {}),
          ...('borderColor' in updates
            ? { borderColor: updates.borderColor || undefined }
            : {})
        };
      });
      persistDocumentUpdate({
        ...mapDocument,
        style: activeStyle,
        colorMode: activeColorMode,
        arrowSize: activeArrowSize,
        showTreeArrows: activeShowTreeArrows,
        defaultBorderWidth:
          applyAll && typeof updates.borderWidth === 'number'
            ? updates.borderWidth
            : activeDefaultBorderWidth,
        defaultBorderStyle:
          applyAll && updates.borderStyle ? updates.borderStyle : activeDefaultBorderStyle,
        nodes: nextNodes,
        updatedAt: new Date().toISOString()
      });
    },
    [
      selectedNodeId,
      mapDocument,
      localNodes,
      activeStyle,
      activeColorMode,
      activeArrowSize,
      activeShowTreeArrows,
      activeDefaultBorderWidth,
      activeDefaultBorderStyle,
      persistDocumentUpdate
    ]
  );

  const handleArrowSizeInViewer = useCallback(
    (nextSize: number) => {
      setActiveArrowSize(nextSize);
      persistDocumentUpdate({
        ...mapDocument,
        style: activeStyle,
        colorMode: activeColorMode,
        arrowSize: nextSize,
        showTreeArrows: activeShowTreeArrows,
        defaultBorderWidth: activeDefaultBorderWidth,
        defaultBorderStyle: activeDefaultBorderStyle,
        nodes: localNodes,
        updatedAt: new Date().toISOString()
      });
    },
    [
      mapDocument,
      activeStyle,
      activeColorMode,
      activeShowTreeArrows,
      activeDefaultBorderWidth,
      activeDefaultBorderStyle,
      localNodes,
      persistDocumentUpdate
    ]
  );

  const handleToggleTreeArrowsInViewer = useCallback(() => {
    const nextVal = !activeShowTreeArrows;
    setActiveShowTreeArrows(nextVal);
    persistDocumentUpdate({
      ...mapDocument,
      style: activeStyle,
      colorMode: activeColorMode,
      arrowSize: activeArrowSize,
      showTreeArrows: nextVal,
      defaultBorderWidth: activeDefaultBorderWidth,
      defaultBorderStyle: activeDefaultBorderStyle,
      nodes: localNodes,
      updatedAt: new Date().toISOString()
    });
  }, [
    activeShowTreeArrows,
    mapDocument,
    activeStyle,
    activeColorMode,
    activeArrowSize,
    activeDefaultBorderWidth,
    activeDefaultBorderStyle,
    localNodes,
    persistDocumentUpdate
  ]);

  useEffect(() => {
    if (!stageRef.current) return;
    stageRef.current.innerHTML = svgMarkup;
    const svg = stageRef.current.querySelector('svg');
    if (!svg) return;
    svg.style.display = 'block';
    svg.style.maxWidth = 'none';
    svg.style.overflow = 'visible';

    // Highlight selected node immediately after SVG render
    if (selectedNodeIdRef.current) {
      const selected = Array.from(svg.querySelectorAll('.mm-node')).find(
        (node) => (node as SVGGElement).dataset.nodeId === selectedNodeIdRef.current
      );
      selected?.classList.add('selected');
    }

    const handleDoubleClick = (event: Event) => {
      const target = event.target as Element | null;
      const node = target?.closest?.('.mm-node[data-node-id]') as SVGGElement | null;
      const nodeId = node?.dataset.nodeId;
      if (!nodeId) return;
      event.preventDefault();
      toggleNodeBranchCollapse(nodeId);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const target = event.target as Element | null;
      const action = target?.closest?.('.mm-node-action[data-node-id]') as SVGGElement | null;
      if (action?.dataset.nodeId) {
        event.preventDefault();
        toggleNodeBranchCollapse(action.dataset.nodeId);
        return;
      }
      const node = target?.closest?.('.mm-node[data-node-id]') as SVGGElement | null;
      if (node?.dataset.nodeId) {
        event.preventDefault();
        selectNodeAndRevealChildren(node.dataset.nodeId);
      }
    };

    svg.addEventListener('dblclick', handleDoubleClick);
    svg.addEventListener('keydown', handleKeyDown);
    return () => {
      svg.removeEventListener('dblclick', handleDoubleClick);
      svg.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    svgMarkup,
    selectNodeAndRevealChildren,
    toggleNodeBranchCollapse
  ]);

  // Elevate active tree/cross links attached to the selected node into the pointer-transparent overlay
  useEffect(() => {
    const svg = stageRef.current?.querySelector('svg');
    if (!svg) return;
    const overlay = svg.querySelector('.mm-active-edge-layer') as SVGGElement | null;
    if (!overlay) return;
    overlay.replaceChildren();
    const edgeGroups = Array.from(svg.querySelectorAll<SVGGElement>('.mm-edge[data-edge-id]'));
    const labelGroups = Array.from(svg.querySelectorAll<SVGGElement>('.mm-edge-label[data-edge-id]'));
    const activeEdges = edgeGroups.filter((edge) => {
      if (edge.dataset.kind !== 'cross-link') return false;
      const from = edge.dataset.from || '';
      const to = edge.dataset.to || '';
      return selectedEdgeId
        ? edge.dataset.edgeId === selectedEdgeId
        : Boolean(selectedNodeId && (from === selectedNodeId || to === selectedNodeId));
    });
    const activeIds = new Set(activeEdges.map((edge) => edge.dataset.edgeId || ''));
    const activeNodeIds = new Set<string>();
    activeEdges.forEach((edge) => {
      if (edge.dataset.from) activeNodeIds.add(edge.dataset.from);
      if (edge.dataset.to) activeNodeIds.add(edge.dataset.to);
    });
    edgeGroups.forEach((edge) => {
      const isActive = activeIds.has(edge.dataset.edgeId || '');
      const cross = edge.dataset.kind === 'cross-link';
      edge.style.display = cross && !showRelationships && !isActive ? 'none' : '';
      edge.style.opacity = cross ? (isActive ? '1' : showRelationships ? '0.42' : '0.12') : '';
      if (isActive) {
        const clone = edge.cloneNode(true) as SVGGElement;
        clone.style.opacity = '1';
        clone.querySelectorAll<SVGPathElement>('.mm-edge-path').forEach((path) => {
          path.setAttribute('opacity', '1');
          path.setAttribute('stroke-width', '2.5');
        });
        overlay.appendChild(clone);
      }
    });
    labelGroups.forEach((label) => {
      const edgeId = label.dataset.edgeId || '';
      const relatedEdge = edgeGroups.find((edge) => edge.dataset.edgeId === edgeId);
      const cross = relatedEdge?.dataset.kind === 'cross-link' || label.dataset.crossLink === 'true';
      label.style.display = cross ? 'none' : '';
      label.style.opacity = (selectedNodeId || selectedEdgeId) && !activeIds.has(edgeId) ? '0.25' : '';
    });
    svg.querySelectorAll<SVGGElement>('.mm-node[data-node-id]').forEach((node) => {
      const id = node.dataset.nodeId || '';
      if (selectedNodeId && activeEdges.length > 0) activeNodeIds.add(selectedNodeId);
      node.style.opacity = selectedNodeId && activeEdges.length > 0 && !activeNodeIds.has(id) ? '0.38' : '';
      node.classList.toggle('relationship-focus', activeNodeIds.has(id));
    });
    overlay.setAttribute('pointer-events', 'none');
  }, [svgMarkup, selectedNodeId, selectedEdgeId, showRelationships]);

  // Update visual selection highlight without hijacking camera in manual mode
  useEffect(() => {
    const svg = stageRef.current?.querySelector('svg');
    if (!svg) return;
    svg.querySelectorAll('.mm-node').forEach((node) => node.classList.remove('selected'));
    if (selectedNodeId) {
      const selected = Array.from(svg.querySelectorAll('.mm-node')).find(
        (node) => (node as SVGGElement).dataset.nodeId === selectedNodeId
      );
      selected?.classList.add('selected');
    }
  }, [selectedNodeId, svgMarkup]);

  // Initial map load & orientation switch: fit full map to screen
  useEffect(() => {
    const cameraKey = `${mapDocument.id}::${activeStyle}`;
    if (initialCameraKeyRef.current !== cameraKey) {
      initialCameraKeyRef.current = cameraKey;
      const frame = window.requestAnimationFrame(() => {
        fitToView();
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [mapDocument.id, activeStyle, fitToView]);

  // Built-in Smart Focus: only moves camera automatically when Smart Focus or Sequential Mode is active
  useEffect(() => {
    if (!smartFocusEnabled && !isSequentialMode) return;
    if (!selectedNodeId) return;
    const frame = window.requestAnimationFrame(() => {
      focusNodeCluster(selectedNodeId, false, sheetSnap);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedNodeId, smartFocusEnabled, isSequentialMode, sheetSnap, focusNodeCluster]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const point = { x: event.clientX, y: event.clientY };
    pointersRef.current.set(event.pointerId, point);
    const currentTransform = transformRef.current;

    if (pointersRef.current.size >= 2) {
      const points = Array.from(pointersRef.current.values()).slice(0, 2);
      const center = midpoint(points[0], points[1]);
      const rect = viewportRef.current?.getBoundingClientRect();
      const localCenter = {
        x: center.x - (rect?.left || 0),
        y: center.y - (rect?.top || 0)
      };
      gestureRef.current = {
        type: 'pinch',
        startDistance: Math.max(1, distance(points[0], points[1])),
        startScale: currentTransform.zoom,
        worldX: (localCenter.x - currentTransform.pan.x) / currentTransform.zoom,
        worldY: (localCenter.y - currentTransform.pan.y) / currentTransform.zoom,
        moved: false
      };
      return;
    }

    const target = event.target as Element;
    const action = target.closest?.('.mm-node-action[data-node-id]') as SVGGElement | null;
    const edge = target.closest?.('.mm-edge[data-edge-id], .mm-edge-label[data-edge-id]') as SVGGElement | null;
    const node = target.closest?.('.mm-node[data-node-id]') as SVGGElement | null;
    gestureRef.current = {
      type: 'pan',
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: currentTransform.pan.x,
      originY: currentTransform.pan.y,
      nodeId: action ? undefined : node?.dataset.nodeId,
      actionNodeId: action?.dataset.nodeId,
      edgeId: edge?.dataset.edgeId,
      moved: false
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = Array.from(pointersRef.current.values());
    const gesture = gestureRef.current;

    if (points.length >= 2 && gesture?.type === 'pinch') {
      const center = midpoint(points[0], points[1]);
      const rect = viewportRef.current?.getBoundingClientRect();
      const localCenter = {
        x: center.x - (rect?.left || 0),
        y: center.y - (rect?.top || 0)
      };
      const nextZoom = Math.max(
        0.22,
        Math.min(
          3.2,
          (gesture.startScale * distance(points[0], points[1])) / gesture.startDistance
        )
      );
      gesture.moved = true;
      applyTransform(
        nextZoom,
        {
          x: localCenter.x - gesture.worldX * nextZoom,
          y: localCenter.y - gesture.worldY * nextZoom
        },
        false
      );
      return;
    }

    if (points.length === 1 && gesture?.type === 'pan') {
      const dx = event.clientX - gesture.startX;
      const dy = event.clientY - gesture.startY;
      if (Math.hypot(dx, dy) > 6) gesture.moved = true;
      if (gesture.moved) {
        applyTransform(
          transformRef.current.zoom,
          {
            x: gesture.originX + dx,
            y: gesture.originY + dy
          },
          false
        );
      }
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (gesture?.type === 'pan' && gesture.pointerId === event.pointerId && !gesture.moved) {
      if (gesture.actionNodeId) {
        toggleNodeBranchCollapse(gesture.actionNodeId);
      } else if (gesture.nodeId) {
        selectNodeAndRevealChildren(gesture.nodeId);
      } else if (gesture.edgeId) {
        setSelectedNodeId(null);
        setSelectedEdgeId(gesture.edgeId);
      } else {
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
      }
    }
    pointersRef.current.delete(event.pointerId);
    const remaining = Array.from(pointersRef.current.entries());
    if (remaining.length === 1) {
      const [pointerId, point] = remaining[0];
      gestureRef.current = {
        type: 'pan',
        pointerId,
        startX: point.x,
        startY: point.y,
        originX: transformRef.current.pan.x,
        originY: transformRef.current.pan.y,
        moved: true
      };
    } else {
      gestureRef.current = null;
    }
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const cursor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    const current = transformRef.current;
    const nextZoom = Math.max(
      0.22,
      Math.min(3.2, current.zoom * (event.deltaY < 0 ? 1.12 : 0.89))
    );
    const worldX = (cursor.x - current.pan.x) / current.zoom;
    const worldY = (cursor.y - current.pan.y) / current.zoom;
    applyTransform(
      nextZoom,
      {
        x: cursor.x - worldX * nextZoom,
        y: cursor.y - worldY * nextZoom
      },
      false
    );
  };

  const handleSaveInteractiveFile = async () => {
    const safeName = (styledDocument.title || 'mind-map')
      .replace(/[^\w\u0600-\u06FF-]+/g, '-')
      .slice(0, 48);
    const result = await prepareAndDownloadFile({
      filename: `${safeName || 'mind-map'}.html`,
      content: buildStandaloneMindMapHtml(styledDocument, fullLayout, isDark),
      mime: 'text/html;charset=utf-8'
    });
    showToast?.(result.initiated ? result.messageAr : result.error || 'Failed to save mind map file');
  };

  const handleExitFullscreenViewer = async () => {
    try {
      if (window.document.fullscreenElement) {
        await window.document.exitFullscreen();
      }
    } catch {
      // ignore
    }
    requestClose();
  };

  const selectedChildNodes = useMemo(() => {
    if (!selectedNode) return [];
    return styledDocument.nodes
      .filter((node) => node.parentId === selectedNode.id)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [styledDocument.nodes, selectedNode]);

  const siblingNav = useMemo(() => {
    if (!selectedNode || !selectedNode.parentId) return { prev: null, next: null };
    const siblings = styledDocument.nodes
      .filter((node) => node.parentId === selectedNode.parentId)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    if (siblings.length <= 1) return { prev: null, next: null };
    const idx = siblings.findIndex((node) => node.id === selectedNode.id);
    return {
      prev: idx > 0 ? siblings[idx - 1] : null,
      next: idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : null
    };
  }, [styledDocument.nodes, selectedNode]);

  // Hierarchy tree list for the Nodes & Branches Visibility Panel
  const treeRows = useMemo(() => {
    const byParent = new Map<string, typeof localNodes>();
    localNodes.forEach((n) => {
      const k = n.parentId || '__root__';
      byParent.set(k, [...(byParent.get(k) || []), n]);
    });
    const rows: Array<{ node: (typeof localNodes)[number]; depth: number; childCount: number }> = [];
    const seen = new Set<string>();
    const walk = (id: string, depth: number) => {
      const node = localNodes.find((n) => n.id === id);
      if (!node || seen.has(id)) return;
      seen.add(id);
      const children = (byParent.get(id) || [])
        .slice()
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      rows.push({ node, depth, childCount: children.length });
      children.forEach((c) => walk(c.id, depth + 1));
    };
    walk(mapDocument.rootNodeId, 0);
    localNodes.forEach((n) => walk(n.id, 1));
    return rows;
  }, [localNodes, mapDocument.rootNodeId]);

  const cycleSheetSnap = () => {
    setSheetSnap((prev) => prev === 'minimized' ? 'expanded' : 'minimized');
  };

  const titleIsLatin = isLatinLeadText(mapDocument.title || '');

  return (
    <div
      className={`fixed inset-0 z-[120] flex flex-col overflow-hidden ${
        isDark ? 'bg-slate-950 text-white' : 'bg-slate-50 text-slate-900'
      }`}
      dir="ltr"
    >
      <style>{`
        .mm-node { cursor: pointer; outline: none; font-family: var(--app-font-family, 'IBM Plex Sans Arabic', Inter, Cairo, sans-serif); }
        .mm-node rect, .mm-node polygon, .mm-node ellipse { filter: drop-shadow(0 3px 7px rgba(0,0,0,.22)); }
        .mm-node text { font-family: var(--app-font-family, 'IBM Plex Sans Arabic', Inter, Cairo, sans-serif); unicode-bidi: isolate; }
        .mm-edge-label { pointer-events: none; }
        .mm-node:focus rect, .mm-node.selected rect,
        .mm-node:focus polygon, .mm-node.selected polygon,
        .mm-node:focus ellipse, .mm-node.selected ellipse {
          stroke: #10b981 !important;
          stroke-width: 3.5px !important;
          filter: drop-shadow(0 4px 12px rgba(16, 185, 129, 0.32));
        }
      `}</style>
      <header
        ref={headerRef}
        className={`relative z-30 flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2 pt-[calc(env(safe-area-inset-top)+10px)] sm:px-5 ${
          isDark
            ? 'border-slate-800 bg-[#08121e] text-white'
            : 'border-slate-200 bg-white text-slate-900'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div
            dir="auto"
            style={{ unicodeBidi: 'isolate' }}
            className={`truncate text-sm font-black tracking-wide sm:text-base ${
              titleIsLatin ? 'text-left' : 'text-right'
            }`}
          >
            {mapDocument.title || 'Mind Map'}
          </div>
        </div>

        {/* Two buttons only in top header: Unified Side Drawer button + Close button */}
        <div ref={toolsContainerRef} className="relative flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setShowToolsMenu((open) => {
                const next = !open;
                if (next) {
                  setSheetSnap('minimized');
                }
                return next;
              });
            }}
            aria-expanded={showToolsMenu}
            aria-label="Map options and tools"
            className={`flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold shadow-sm ${
              showToolsMenu || hiddenNodeIds.size > 0
                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                : 'border-white/15 bg-white/5 text-white hover:bg-white/10'
            }`}
          >
            <MoreVertical className="h-4 w-4 text-emerald-400" />
            <span>Options & Tools</span>
            {hiddenNodeIds.size > 0 && (
              <span className="rounded-full bg-emerald-400 px-1.5 py-0.2 text-[10px] font-black text-slate-950">
                {hiddenNodeIds.size}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={requestClose}
            aria-label="Close mind map"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-white hover:bg-rose-500/20"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Note: dir="ltr" on the canvas viewport ensures (left: 0, top: 0) and transformOrigin: 0 0 are physically anchored to top-left */}
      <main
        ref={viewportRef}
        dir="ltr"
        className="relative z-0 min-h-0 flex-1 overflow-hidden touch-none select-none"
        style={{
          backgroundColor: '#0b111e',
          backgroundImage: 'radial-gradient(circle, rgba(148,163,184,.08) 1px, transparent 1px)',
          backgroundSize: '28px 28px'
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
      >
        <div
          ref={stageRef}
          className="absolute left-0 top-0 origin-top-left"
          style={{
            transition: isAnimatingTransform
              ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
              : 'none',
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`
          }}
        />

        {/* Floating Zoom In / Zoom Out / Fit Controls */}
        <div
          dir="ltr"
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-3 left-3 z-10 flex flex-col gap-1.5 rounded-2xl border border-slate-700/80 bg-[#0d1826] p-1.5 text-white shadow-xl"
        >
          <button
            type="button"
            onClick={() => zoomByFactor(1.22)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-transparent hover:border-emerald-400/40 hover:bg-emerald-500/10"
            title="Zoom in"
            aria-label="Zoom in"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => fitToView()}
            className="rounded-lg py-0.5 text-center font-mono text-[10px] font-bold opacity-85 hover:bg-white/10"
            title="Fit to view"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => zoomByFactor(0.82)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-transparent hover:border-emerald-400/40 hover:bg-emerald-500/10"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <Minus className="h-4 w-4" />
          </button>
        </div>

        {/* Bottom Dock: Collapsible Detail Sheet + Thumb-Friendly Sequential Step-by-Step Bar */}
        {(selectedNode || isSequentialMode) && (
          <div
            dir="ltr"
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className="pointer-events-none absolute bottom-[max(8px,env(safe-area-inset-bottom))] left-2 right-2 z-10 mx-auto flex max-w-3xl flex-col gap-1.5 sm:bottom-4"
          >
            {/* Selected-node explanation sheet: one clear show/hide control and scrollable content. */}
            {selectedNode && (
              <div
                className={`pointer-events-auto flex w-full flex-col overflow-hidden rounded-2xl border shadow-2xl transition-all duration-200 ${
                  sheetSnap === 'minimized'
                    ? 'max-h-[60px]'
                    : 'max-h-[min(48dvh,420px)]'
                } ${
                  isDark
                    ? 'border-emerald-400/35 bg-[#0b1623] text-white'
                    : 'border-slate-300 bg-white text-slate-900'
                }`}
              >
                <div className="h-1.5 shrink-0" aria-hidden="true" />

                {/* Top Action Bar */}
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-3 pb-2">
                  <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
                    {sheetSnap !== 'minimized' && selectedNodePath.length > 1 ? (
                      selectedNodePath.map((node, index) => (
                        <React.Fragment key={node.id}>
                          {index > 0 && (
                            <span aria-hidden="true" className="shrink-0 text-[10px] text-slate-400">
                              ‹
                            </span>
                          )}
                          <button
                            type="button"
                            dir="auto"
                            style={{ unicodeBidi: 'isolate' }}
                            onClick={() => selectNodeAndRevealChildren(node.id)}
                            className={`shrink-0 max-w-[140px] truncate text-[10px] ${
                              index === selectedNodePath.length - 1
                                ? 'font-black text-emerald-400'
                                : 'text-slate-400 hover:underline'
                            }`}
                          >
                            {node.label}
                          </button>
                        </React.Fragment>
                      ))
                    ) : (
                      <div
                        dir={detectTextDirection(selectedNode.label)}
                        style={{ unicodeBidi: 'isolate' }}
                        className="min-w-0 flex-1 truncate text-xs font-black text-emerald-300"
                      >
                        {selectedNode.label}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={cycleSheetSnap}
                      className={`inline-flex min-h-7 items-center gap-1 rounded-lg border px-2 text-[10px] font-extrabold ${
                        isDark
                          ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                          : 'border-emerald-600/30 bg-emerald-50 text-emerald-800'
                      }`}
                      title="Toggle details height"
                    >
                      {sheetSnap === 'minimized' ? (
                        <>
                          <ChevronUp className="h-3.5 w-3.5" />
                          <span>Show Details</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-3.5 w-3.5" />
                          <span>Hide Details</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Scrollable Full-Width Title, Explanation Note & Navigation Body */}
                {sheetSnap !== 'minimized' && (
                  <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3.5 pb-3 pt-2">
                    <div
                      dir={detectTextDirection(selectedNode.label)}
                      style={{ unicodeBidi: 'isolate' }}
                      className={`text-lg font-black leading-snug sm:text-xl ${
                        isDark ? 'text-emerald-300' : 'text-emerald-700'
                      }`}
                    >
                      {selectedNode.label}
                    </div>
                    {selectedNode.sublabel && (
                      <p
                        dir="auto"
                        style={{ unicodeBidi: 'isolate' }}
                        className={`mt-1 text-sm font-bold leading-snug ${
                          isDark ? 'text-emerald-200' : 'text-emerald-700'
                        }`}
                      >
                        {selectedNode.sublabel}
                      </p>
                    )}

                    {selectedNode.note && (
                      <p
                        dir="auto"
                        style={{ unicodeBidi: 'isolate' }}
                        className={`mt-3 whitespace-pre-wrap break-words text-[15px] sm:text-base leading-7 ${isDark ? 'text-slate-100' : 'text-slate-700'}`}
                      >
                        {selectedNode.note}
                      </p>
                    )}

                    {selectedCrossRelationships.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveRelationshipId(item.id)}
                        className="mt-2 flex w-full items-start gap-2 rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-left text-[11px] font-semibold text-amber-200 hover:bg-amber-400/15"
                      >
                        <span className="shrink-0 text-amber-400">↔</span>
                        <span className="min-w-0 flex-1 break-words" dir="auto">{item.label || 'Relationship note'}</span>
                        <span className="shrink-0 text-amber-400">View</span>
                      </button>
                    ))}

                    {/* Child branch chips */}
                    {selectedChildNodes.length > 0 && (
                      <div className="mt-2.5 flex min-w-0 max-w-full items-center gap-1.5 overflow-x-auto pb-0.5">
                        {!isSequentialMode && (
                          <button
                            type="button"
                            onClick={() => toggleNodeBranchCollapse(selectedNode.id)}
                            className={`flex shrink-0 items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-extrabold ${
                              collapsedIds.has(selectedNode.id)
                                ? 'border-emerald-400 bg-emerald-400 text-slate-950'
                                : isDark
                                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                                  : 'border-emerald-600/40 bg-emerald-50 text-emerald-800'
                            }`}
                          >
                            <GitBranch className="h-3 w-3" />
                            <span>
                              {collapsedIds.has(selectedNode.id)
                                ? `Show Branches (${selectedChildNodes.length})`
                                : `Hide Branches (${selectedChildNodes.length})`}
                            </span>
                          </button>
                        )}
                        {selectedChildNodes.map((child) => (
                          <button
                            key={child.id}
                            type="button"
                            dir="auto"
                            style={{ unicodeBidi: 'isolate' }}
                            onClick={() => selectNodeAndRevealChildren(child.id)}
                            className={`min-w-0 shrink-0 max-w-[195px] truncate rounded-xl border px-2.5 py-1 text-[11px] font-bold ${
                              isDark
                                ? 'border-white/15 bg-white/5 text-slate-100 hover:bg-white/10'
                                : 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                            }`}
                          >
                            {child.label}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Prominent Prev/Next Card Navigation inside the explanation sheet */}
                    {!isSequentialMode && sequenceNodes.length > 1 && (
                      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/10 pt-2">
                        {(() => {
                          const currSeqIdx = sequenceNodes.findIndex((n) => n.id === selectedNode.id);
                          const nextCard =
                            currSeqIdx >= 0 && currSeqIdx < sequenceNodes.length - 1
                              ? sequenceNodes[currSeqIdx + 1]
                              : siblingNav.next;
                          const prevCard =
                            currSeqIdx > 0 ? sequenceNodes[currSeqIdx - 1] : siblingNav.prev;
                          return (
                            <>
                              <button
                                type="button"
                                disabled={!prevCard}
                                onClick={() => prevCard && selectNodeAndRevealChildren(prevCard.id)}
                                className="flex min-h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-extrabold text-slate-100 hover:bg-white/10 disabled:opacity-35"
                              >
                                <span className="shrink-0 text-emerald-300">Prev:</span>
                                {prevCard && (
                                  <span
                                    dir="auto"
                                    style={{ unicodeBidi: 'isolate' }}
                                    className="min-w-0 truncate"
                                  >
                                    {prevCard.label}
                                  </span>
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={!nextCard}
                                onClick={() => nextCard && selectNodeAndRevealChildren(nextCard.id)}
                                className="flex min-h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-400 px-3 py-1.5 text-xs font-black text-slate-950 shadow-sm hover:bg-emerald-300 disabled:opacity-35"
                              >
                                <span className="shrink-0">Next:</span>
                                {nextCard && (
                                  <span
                                    dir="auto"
                                    style={{ unicodeBidi: 'isolate' }}
                                    className="min-w-0 truncate font-extrabold"
                                  >
                                    {nextCard.label}
                                  </span>
                                )}
                              </button>
                            </>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Sequential Step-by-Step Navigation Bar */}
            {isSequentialMode && (
              <div className="pointer-events-auto mx-auto flex w-full max-w-xl items-center justify-between gap-2.5 rounded-2xl border border-emerald-400/35 bg-[#0b1623] p-2.5 text-white shadow-2xl">
                <button
                  type="button"
                  disabled={sequenceIndex <= 0}
                  onClick={() => {
                    const next = Math.max(0, sequenceIndex - 1);
                    setSequenceIndex(next);
                    setSelectedNodeId(sequenceNodes[next]?.id || null);
                  }}
                  className="min-h-10 min-w-[92px] shrink-0 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-extrabold hover:bg-white/10 disabled:opacity-40"
                >
                  Previous
                </button>
                <div className="min-w-0 flex-1 text-center">
                  <div
                    dir="auto"
                    style={{ unicodeBidi: 'isolate' }}
                    className="truncate text-xs font-black"
                  >
                    {(selectedNode || sequenceNodes[sequenceIndex])?.label || ''}
                  </div>
                  <div className="mt-0.5 text-[10px] font-bold text-slate-400">
                    {sequenceIndex + 1} / {sequenceNodes.length}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={sequenceIndex >= sequenceNodes.length - 1}
                  onClick={() => {
                    const next = Math.min(sequenceNodes.length - 1, sequenceIndex + 1);
                    setSequenceIndex(next);
                    setSelectedNodeId(sequenceNodes[next]?.id || null);
                  }}
                  className="min-h-10 min-w-[92px] shrink-0 rounded-xl bg-emerald-400 px-4 text-xs font-black text-slate-950 shadow-sm hover:bg-emerald-300 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
        {activeRelationshipId && (() => {
          const relation = selectedCrossRelationships.find((item) => item.id === activeRelationshipId);
          if (!relation?.sourceNode || !relation?.targetNode) return null;
          return (
            <div className="fixed inset-0 z-[180] flex items-end justify-center bg-black/65 p-3" onClick={() => setActiveRelationshipId(null)}>
              <section dir="ltr" className="w-full max-w-lg rounded-2xl border border-amber-400/30 bg-slate-900 p-4 text-white shadow-2xl" onClick={(event) => event.stopPropagation()}>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-black text-amber-300">Linked Cards</h3>
                  <button type="button" onClick={() => setActiveRelationshipId(null)} className="rounded-lg bg-white/10 p-2" aria-label="Close"><X className="h-4 w-4" /></button>
                </div>
                <div dir="ltr" style={{ unicodeBidi: 'isolate' }} className="flex min-w-0 items-stretch gap-2">
                  <button type="button" onClick={() => { selectNodeAndRevealChildren(relation.sourceNode!.id); setActiveRelationshipId(null); }} className="min-h-20 min-w-0 flex-1 break-words rounded-xl border border-sky-400/25 bg-sky-500/10 p-3 text-center text-xs font-extrabold text-sky-100" dir="auto" style={{ unicodeBidi: 'isolate' }}>
                    {relation.sourceNode.label}
                  </button>
                  <span aria-hidden="true" className="flex shrink-0 items-center text-lg font-black text-amber-300">→</span>
                  <button type="button" onClick={() => { selectNodeAndRevealChildren(relation.targetNode!.id); setActiveRelationshipId(null); }} className="min-h-20 min-w-0 flex-1 break-words rounded-xl border border-sky-400/25 bg-sky-500/10 p-3 text-center text-xs font-extrabold text-sky-100" dir="auto" style={{ unicodeBidi: 'isolate' }}>
                    {relation.targetNode.label}
                  </button>
                </div>
                {relation.label && <p className="mt-3 rounded-lg border border-amber-400/20 bg-amber-400/10 p-3 text-xs leading-relaxed text-amber-100" dir="auto">{relation.label}</p>}
              </section>
            </div>
          );
        })()}
      </main>

      {/* Unified Centered In-Page Popup Card for Viewer Options */}
      {showToolsMenu && (
        <div
          dir="ltr"
          className="fixed inset-0 z-[190] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setShowToolsMenu(false)}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
            className="flex w-full max-w-md max-h-[86dvh] flex-col overflow-hidden rounded-3xl border border-slate-700 bg-[#0b1624] text-white shadow-2xl"
          >
            {/* Popup Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-slate-800 px-4 py-3">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-emerald-400" />
                <span className="text-sm font-black text-emerald-300">Options</span>
              </div>
              <button
                type="button"
                onClick={() => setShowToolsMenu(false)}
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/5 hover:bg-white/10"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable All-in-One Options Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3.5">
              {/* 1. Orientation */}
              <section className="space-y-1.5">
                <div className="text-[11px] font-black text-slate-300">Map Orientation</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleStyleSwitch(opt.id)}
                      className={`min-h-9 rounded-xl px-3 py-2 text-center text-xs font-extrabold ${
                        activeStyle === opt.id
                          ? 'bg-emerald-400 text-slate-950'
                          : 'border border-white/10 bg-white/5 hover:bg-white/10'
                      }`}
                    >
                      {activeStyle === opt.id ? '✓ ' : ''}
                      {opt.labelAr}
                    </button>
                  ))}
                </div>
              </section>

              {/* 2. Coloring System (5 Distinct Modes + Rich Non-Repeating Swatches) */}
              <section className="space-y-2 border-t border-slate-800 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black text-slate-300">Map Coloring Mode</span>
                  <span className="text-[10px] font-bold text-emerald-400">
                    {MIND_MAP_COLOR_MODES.find((m) => m.id === activeColorMode)?.labelAr}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {MIND_MAP_COLOR_MODES.map((cm) => (
                    <button
                      key={cm.id}
                      type="button"
                      onClick={() => handleColorModeSwitch(cm.id)}
                      className={`min-h-9 rounded-xl px-2.5 py-1.5 text-left text-[11px] font-extrabold leading-snug ${
                        activeColorMode === cm.id
                          ? 'bg-emerald-400 text-slate-950'
                          : 'border border-white/10 bg-white/5 hover:bg-white/10'
                      }`}
                    >
                      {activeColorMode === cm.id ? '✓ ' : ''}
                      {cm.labelAr}
                    </button>
                  ))}
                </div>

                {/* Color Palette Swatches */}
                <div className="space-y-2 rounded-xl border border-white/10 bg-black/25 p-2.5">
                  <div className="text-[10px] font-bold text-slate-300">
                    {activeColorMode === 'single'
                      ? 'Choose a unified map color:'
                      : 'Customize selected card or branch color:'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {MIND_MAP_COLOR_SWATCHES.map((swatch) => (
                      <button
                        key={swatch.name}
                        type="button"
                        onClick={() => applyColorToSelectedNode(swatch.base)}
                        title={swatch.name}
                        aria-label={`Color ${swatch.name}`}
                        className={`h-6 w-6 rounded-full border-2 ${
                          selectedSwatchColor === swatch.base
                            ? 'border-white ring-2 ring-emerald-400'
                            : 'border-white/25'
                        }`}
                        style={{ backgroundColor: swatch.base }}
                      />
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      disabled={!selectedNodeId}
                      onClick={applyColorToSelectedBranch}
                      className="min-h-8 rounded-xl bg-emerald-400 px-2 py-1.5 text-[11px] font-black text-slate-950 disabled:opacity-40"
                    >
                      Color Entire Branch
                    </button>
                    <button
                      type="button"
                      onClick={() => applyUnifiedMapColor(selectedSwatchColor)}
                      className="min-h-8 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-2 py-1.5 text-[11px] font-black text-emerald-300"
                    >
                      Unify Map Color
                    </button>
                  </div>
                </div>

                {/* Dynamic Card Shape, Border & Arrow Size Controls */}
                <div className="space-y-2.5 rounded-xl border border-white/10 bg-black/25 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-black text-emerald-300">
                      Card Shape, Border & Arrow Size
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleShapeChangeInViewer(
                          selectedNode?.shape || 'rounded',
                          true
                        )
                      }
                      className="text-[10px] font-extrabold text-emerald-400 hover:underline"
                    >
                      Apply Shape to All
                    </button>
                  </div>

                  <div className="grid grid-cols-5 gap-1">
                    {MIND_MAP_CARD_SHAPES.map((sh) => {
                      const activeShape = selectedNode?.shape || 'rounded';
                      const isActive = activeShape === sh.id;
                      const previewPath = buildMindMapShapePathD(sh.id, 3, 3, 44, 24);
                      return (
                        <button
                          key={sh.id}
                          type="button"
                          onClick={() => handleShapeChangeInViewer(sh.id, !selectedNodeId)}
                          title={sh.labelAr}
                          className={`flex flex-col items-center justify-center gap-1 rounded-lg border p-1.5 text-[10px] font-extrabold transition-all ${
                            isActive
                              ? 'border-emerald-400 bg-emerald-400/20 text-emerald-300 ring-1 ring-emerald-400/40'
                              : 'border-white/10 bg-white/5 hover:bg-white/10 text-slate-200'
                          }`}
                        >
                          <svg
                            viewBox="0 0 50 30"
                            className="w-8 h-4.5 overflow-visible"
                            aria-hidden="true"
                          >
                            {sh.id === 'circle' ? (
                              <ellipse
                                cx={25}
                                cy={15}
                                rx={20}
                                ry={11}
                                fill={isActive ? '#10b981' : '#1e293b'}
                                fillOpacity={isActive ? 0.45 : 0.7}
                                stroke={isActive ? '#34d399' : '#64748b'}
                                strokeWidth={1.8}
                              />
                            ) : previewPath ? (
                              <path
                                d={previewPath}
                                fill={
                                  sh.id === 'heart'
                                    ? '#e11d48'
                                    : isActive
                                      ? '#10b981'
                                      : '#1e293b'
                                }
                                fillOpacity={
                                  sh.id === 'heart'
                                    ? isActive
                                      ? 0.65
                                      : 0.4
                                    : isActive
                                      ? 0.45
                                      : 0.7
                                }
                                stroke={
                                  sh.id === 'heart'
                                    ? '#fb7185'
                                    : isActive
                                      ? '#34d399'
                                      : '#64748b'
                                }
                                strokeWidth={1.8}
                                strokeLinejoin="round"
                              />
                            ) : (
                              <rect
                                x={3}
                                y={3}
                                width={44}
                                height={24}
                                rx={sh.id === 'pill' ? 12 : 5}
                                fill={isActive ? '#10b981' : '#1e293b'}
                                fillOpacity={isActive ? 0.45 : 0.7}
                                stroke={isActive ? '#34d399' : '#64748b'}
                                strokeWidth={1.8}
                              />
                            )}
                          </svg>
                          <span className="truncate max-w-full leading-none text-[9.5px]">
                            {sh.shortLabelAr}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <div>
                      <label className="text-[10px] font-bold text-slate-300 block mb-1">
                        Border Width
                      </label>
                      <select
                        value={String(
                          selectedNode?.borderWidth ?? activeDefaultBorderWidth ?? 1.5
                        )}
                        onChange={(e) =>
                          handleBorderChangeInViewer(
                            { borderWidth: Number(e.target.value) },
                            !selectedNodeId
                          )
                        }
                        className="w-full min-h-[32px] rounded-lg border border-white/15 bg-slate-900 px-2 text-[11px] font-bold text-white"
                      >
                        <option value="1">Thin (1px)</option>
                        <option value="1.5">Standard (1.5px)</option>
                        <option value="2.2">Medium (2.2px)</option>
                        <option value="3.2">Thick (3.2px)</option>
                        <option value="4.5">Bold (4.5px)</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-300 block mb-1">
                        Border Style
                      </label>
                      <select
                        value={
                          selectedNode?.borderStyle ?? activeDefaultBorderStyle ?? 'solid'
                        }
                        onChange={(e) =>
                          handleBorderChangeInViewer(
                            {
                              borderStyle: e.target.value as NonNullable<
                                MindMapNode['borderStyle']
                              >
                            },
                            !selectedNodeId
                          )
                        }
                        className="w-full min-h-[32px] rounded-lg border border-white/15 bg-slate-900 px-2 text-[11px] font-bold text-white"
                      >
                        <option value="solid">Solid</option>
                        <option value="dashed">Dashed</option>
                        <option value="dotted">Dotted</option>
                      </select>
                    </div>
                  </div>

                  {/* Border Color Quick Swatches */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] font-bold text-slate-300">Border Color:</span>
                      {(
                        [
                          '#ffffff',
                          '#34d399',
                          '#60a5fa',
                          '#f472b6',
                          '#fbbf24',
                          '#a78bfa'
                        ] as const
                      ).map((bHex) => (
                        <button
                          key={bHex}
                          type="button"
                          onClick={() =>
                            handleBorderChangeInViewer({ borderColor: bHex }, !selectedNodeId)
                          }
                          className={`h-4.5 w-4.5 rounded-full border ${
                            selectedNode?.borderColor === bHex
                              ? 'ring-2 ring-emerald-400 border-white'
                              : 'border-white/30'
                          }`}
                          style={{ backgroundColor: bHex }}
                        />
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          handleBorderChangeInViewer({ borderColor: '' }, true)
                        }
                        className="text-[10px] font-bold text-amber-300 hover:underline px-1"
                      >
                        Auto
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleBorderChangeInViewer(
                          {
                            borderWidth:
                              selectedNode?.borderWidth ?? activeDefaultBorderWidth ?? 2.2,
                            borderStyle:
                              selectedNode?.borderStyle ?? activeDefaultBorderStyle ?? 'solid',
                            ...(selectedNode?.borderColor
                              ? { borderColor: selectedNode.borderColor }
                              : {})
                          },
                          true
                        )
                      }
                      className="text-[10px] font-extrabold text-emerald-400 hover:underline"
                    >
                      Apply Border to All
                    </button>
                  </div>

                  {/* Arrow Size Selector */}
                  <div className="space-y-1.5 border-t border-white/10 pt-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black text-slate-200">
                        Connector & Arrow Size
                      </span>
                      <button
                        type="button"
                        onClick={handleToggleTreeArrowsInViewer}
                        className={`rounded-lg px-2 py-0.5 text-[10px] font-extrabold border ${
                          activeShowTreeArrows
                            ? 'bg-emerald-400 text-slate-950 border-emerald-300'
                            : 'bg-white/5 border-white/15 text-slate-200'
                        }`}
                      >
                        {activeShowTreeArrows ? '✓ Branch Arrowheads' : 'Show Arrowheads'}
                      </button>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {(
                        [
                          { val: 1.2, label: 'Small' },
                          { val: 2, label: 'Medium' },
                          { val: 3, label: 'Large' },
                          { val: 4, label: 'Bold' }
                        ] as const
                      ).map((item) => {
                        const isCurrent = Math.abs(activeArrowSize - item.val) < 0.35;
                        return (
                          <button
                            key={item.val}
                            type="button"
                            onClick={() => handleArrowSizeInViewer(item.val)}
                            className={`min-h-7 rounded-lg px-1.5 py-1 text-[11px] font-extrabold ${
                              isCurrent
                                ? 'bg-emerald-400 text-slate-950'
                                : 'border border-white/10 bg-white/5 hover:bg-white/10'
                            }`}
                          >
                            {item.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>

              {/* 3. Camera, Sequential Mode & Layout Actions */}
              <section className="space-y-2 border-t border-slate-800 pt-3">
                <div className="text-[11px] font-black text-slate-300">Camera & Navigation</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    aria-pressed={smartFocusEnabled}
                    onClick={() => {
                      const next = !smartFocusEnabled;
                      setSmartFocusEnabled(next);
                      if (next && selectedNodeId) {
                        window.requestAnimationFrame(() =>
                          focusNodeCluster(selectedNodeId, false, sheetSnap)
                        );
                      }
                    }}
                    className={`min-h-9 rounded-xl px-2.5 py-2 text-center text-xs font-extrabold ${
                      smartFocusEnabled
                        ? 'bg-emerald-400 text-slate-950'
                        : 'border border-white/10 bg-white/5 hover:bg-white/10'
                    }`}
                  >
                    {smartFocusEnabled ? '✓ Smart Focus' : 'Free Pan Mode'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next = !isSequentialMode;
                      setIsSequentialMode(next);
                      if (next && sequenceNodes.length) {
                        setSequenceIndex(0);
                        setSelectedNodeId(sequenceNodes[0].id);
                        setSheetSnap('expanded');
                      } else {
                        setCollapsedIds(new Set());
                      }
                    }}
                    className={`min-h-9 rounded-xl px-2.5 py-2 text-center text-xs font-extrabold ${
                      isSequentialMode
                        ? 'bg-emerald-400 text-slate-950'
                        : 'border border-white/10 bg-white/5 hover:bg-white/10'
                    }`}
                  >
                    {isSequentialMode ? '✓ Step-by-Step' : 'Step-by-Step'}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setHiddenNodeIds(new Set());
                      setCollapsedIds(new Set());
                    }}
                    className="min-h-9 rounded-xl border border-white/10 bg-white/5 px-2 py-1.5 text-center text-[11px] font-extrabold hover:bg-white/10"
                  >
                    Expand All
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHiddenNodeIds(new Set());
                      setCollapsedIds(buildDefaultCollapsedSet());
                    }}
                    className="min-h-9 rounded-xl border border-white/10 bg-white/5 px-2 py-1.5 text-center text-[11px] font-extrabold hover:bg-white/10"
                  >
                    Collapse Branches
                  </button>
                  <button
                    type="button"
                    onClick={() => window.requestAnimationFrame(() => fitToView())}
                    className="min-h-9 rounded-xl border border-white/10 bg-white/5 px-2 py-1.5 text-center text-[11px] font-extrabold hover:bg-white/10"
                  >
                    Fit to Screen
                  </button>
                </div>

                {layout.edges.some((e) => e.isCrossLink) && (
                  <button
                    type="button"
                    aria-pressed={showRelationships}
                    onClick={() => setShowRelationships((visible) => !visible)}
                    className={`w-full min-h-9 rounded-xl px-3 py-2 text-center text-xs font-extrabold ${
                      showRelationships
                        ? 'bg-violet-500/20 text-violet-300 border border-violet-400/40'
                        : 'border border-white/10 bg-white/5 hover:bg-white/10'
                    }`}
                  >
                    {showRelationships ? '✓ Hide Cross-Links' : 'Show Cross-Links'}
                  </button>
                )}
              </section>

              {/* 4. Node & Branch Visibility List (Integrated directly inside the unified drawer) */}
              <section className="space-y-2 border-t border-slate-800 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black text-slate-300">
                    Show / Hide Cards ({treeRows.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowNodesPanel((v) => !v)}
                    className="rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-extrabold text-emerald-300"
                  >
                    {showNodesPanel ? 'Hide List' : 'Show Card List'}
                  </button>
                </div>

                {showNodesPanel && (
                  <div className="max-h-60 space-y-1 overflow-y-auto rounded-xl border border-white/10 bg-black/25 p-2">
                    {treeRows.map(({ node, depth, childCount }) => {
                      const isRoot = node.id === mapDocument.rootNodeId;
                      const isHidden = effectiveHiddenIds.has(node.id);
                      const isDirectHidden = hiddenNodeIds.has(node.id);
                      const isFolded = collapsedIds.has(node.id);
                      return (
                        <div
                          key={node.id}
                          style={{ marginLeft: `${Math.min(depth * 10, 40)}px` }}
                          className={`flex items-center justify-between gap-1.5 rounded-xl border px-2 py-1.5 text-xs ${
                            selectedNodeId === node.id
                              ? 'border-emerald-400 bg-emerald-500/15'
                              : 'border-white/10 bg-white/5'
                          } ${isHidden ? 'opacity-50' : ''}`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (isHidden) {
                                setHiddenNodeIds((prev) => {
                                  const next = new Set(prev);
                                  next.delete(node.id);
                                  return next;
                                });
                              }
                              selectNodeAndRevealChildren(node.id);
                            }}
                            className="min-w-0 flex-1 text-left font-bold"
                          >
                            <div
                              dir="auto"
                              style={{ unicodeBidi: 'isolate' }}
                              className="truncate text-[11px]"
                            >
                              {node.label}
                            </div>
                          </button>
                          <div className="flex shrink-0 items-center gap-1">
                            {childCount > 0 && !isRoot && !isHidden && (
                              <button
                                type="button"
                                onClick={() => toggleNodeBranchCollapse(node.id)}
                                className={`rounded-lg border px-1.5 py-0.5 text-[10px] font-extrabold ${
                                  isFolded
                                    ? 'border-emerald-400 bg-emerald-400 text-slate-950'
                                    : 'border-white/15 bg-white/5 text-emerald-300'
                                }`}
                              >
                                {isFolded ? `+${childCount}` : 'Fold'}
                              </button>
                            )}
                            {!isRoot && (
                              <button
                                type="button"
                                onClick={() => toggleHideNode(node.id)}
                                className={`flex h-7 w-7 items-center justify-center rounded-lg border ${
                                  isDirectHidden
                                    ? 'border-rose-400/50 bg-rose-500/20 text-rose-300'
                                    : 'border-white/15 bg-white/5 text-slate-200'
                                }`}
                                title={isDirectHidden ? 'Show node' : 'Hide node and branches'}
                              >
                                {isDirectHidden ? (
                                  <EyeOff className="h-3.5 w-3.5" />
                                ) : (
                                  <Eye className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 5. Export & Page Navigation Actions */}
              <section className="space-y-2 border-t border-slate-800 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowToolsMenu(false);
                    void handleSaveInteractiveFile();
                  }}
                  className="w-full min-h-10 rounded-xl bg-emerald-400 px-3 py-2 text-center text-xs font-black text-slate-950"
                >
                  Save & Share Interactive HTML File
                </button>

                {onEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowToolsMenu(false);
                      editTransitionRef.current = true;
                      if (historyEntryRef.current) {
                        historyEntryRef.current = false;
                        const nextHistoryState = { ...(window.history.state || {}) } as Record<string, unknown>;
                        delete nextHistoryState.umedtMindMapViewer;
                        window.history.replaceState(nextHistoryState, '', window.location.href);
                      }
                      onEdit();
                    }}
                    className="w-full min-h-10 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 py-2 text-center text-xs font-extrabold text-emerald-300 hover:bg-emerald-500/25"
                  >
                    Open Mind Map Editor
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setShowToolsMenu(false);
                    void handleExitFullscreenViewer();
                  }}
                  className="w-full min-h-9 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-center text-xs font-bold text-rose-300 hover:bg-rose-500/20"
                >
                  Close Mind Map
                </button>
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

