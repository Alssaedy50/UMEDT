import {
  MindMapDocument,
  MindMapEdge,
  MindMapLayoutResult,
  MindMapNode,
  MindMapNodeRole,
  PositionedMindMapEdge,
  PositionedMindMapNode
} from '../types/mindMap';

const MAX_LABEL_CHARS_PER_LINE = 34;
const MAX_LABEL_LINES = 2;

/**
 * Expand/collapse circle badge geometry (relative to card right edge in horizontal mode,
 * or card bottom edge in vertical mode):
 * Circle center is at cardEdge + TOGGLE_BADGE_OFFSET_X, radius TOGGLE_BADGE_RADIUS.
 * Outgoing tree connectors start at cardEdge + TOGGLE_BADGE_CONNECTOR_START_X.
 */
export const TOGGLE_BADGE_OFFSET_X = 15;
export const TOGGLE_BADGE_RADIUS = 9.5;
export const TOGGLE_BADGE_CONNECTOR_START_X = 25;

export function wrapConciseNodeLabel(label: string): string[] {
  const clean = String(label || '').replace(/\s+/g, ' ').trim();
  if (!clean) return ['عقدة'];
  if (clean.length <= MAX_LABEL_CHARS_PER_LINE) return [clean];

  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current =
        word.length > MAX_LABEL_CHARS_PER_LINE
          ? `${word.slice(0, MAX_LABEL_CHARS_PER_LINE - 1)}…`
          : word;
      continue;
    }

    if (current.length + 1 + word.length <= MAX_LABEL_CHARS_PER_LINE) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      if (lines.length >= MAX_LABEL_LINES) {
        const last = lines[MAX_LABEL_LINES - 1];
        lines[MAX_LABEL_LINES - 1] =
          last.length >= MAX_LABEL_CHARS_PER_LINE
            ? `${last.slice(0, MAX_LABEL_CHARS_PER_LINE - 1)}…`
            : `${last}…`;
        return lines;
      }
      current =
        word.length > MAX_LABEL_CHARS_PER_LINE
          ? `${word.slice(0, MAX_LABEL_CHARS_PER_LINE - 1)}…`
          : word;
    }
  }

  if (current && lines.length < MAX_LABEL_LINES) {
    lines.push(current);
  }
  return lines.length > 0 ? lines : [clean.slice(0, MAX_LABEL_CHARS_PER_LINE)];
}

export function truncateSublabel(sublabel?: string): string | undefined {
  const clean = String(sublabel || '').replace(/\s+/g, ' ').trim();
  if (!clean) return undefined;
  return clean.length > 36 ? `${clean.slice(0, 35)}…` : clean;
}

/**
 * Compact, rounded rectangular node card sizing matching the NotebookLM reference:
 * Snug width around 1-2 lines of text + optional sublabel, consistent compact height.
 */
function measureNodeBox(
  node: MindMapNode,
  isRoot: boolean
): {
  width: number;
  height: number;
  lines: string[];
  sublabelLine?: string;
  noteLines: string[];
} {
  const lines = wrapConciseNodeLabel(node.label);
  const sublabelLine = truncateSublabel(node.sublabel);
  const maxChars = Math.max(
    ...lines.map((l) => l.length),
    sublabelLine ? Math.min(sublabelLine.length, 34) : 0
  );

  const minWidth = isRoot ? 156 : 124;
  const maxWidth = isRoot ? 310 : 288;
  const estimatedWidth = Math.round(maxChars * 7.45 + 32);
  const width = Math.max(minWidth, Math.min(maxWidth, estimatedWidth));

  const baseHeight = isRoot ? 42 : 38;
  const extraLine = (lines.length - 1) * 16;
  const extraSub = sublabelLine ? 15 : 0;
  const height = baseHeight + extraLine + extraSub;

  return { width, height, lines, sublabelLine, noteLines: [] };
}

function buildChildrenMap(nodes: MindMapNode[]): Map<string, MindMapNode[]> {
  const map = new Map<string, MindMapNode[]>();
  const validIds = new Set(nodes.map((n) => n.id));
  const sourceOrder = new Map(nodes.map((node, index) => [node.id, index]));
  for (const node of nodes) {
    if (node.parentId && validIds.has(node.parentId) && node.parentId !== node.id) {
      const list = map.get(node.parentId) || [];
      list.push(node);
      map.set(node.parentId, list);
    }
  }
  for (const [parentId, list] of map.entries()) {
    list.sort(
      (a, b) =>
        (a.order ?? 0) - (b.order ?? 0) ||
        (sourceOrder.get(a.id) ?? 0) - (sourceOrder.get(b.id) ?? 0)
    );
    map.set(parentId, list);
  }
  return map;
}

function countAllDescendants(
  nodeId: string,
  childrenMap: Map<string, MindMapNode[]>,
  visited = new Set<string>()
): number {
  if (visited.has(nodeId)) return 0;
  visited.add(nodeId);
  const children = childrenMap.get(nodeId) || [];
  let total = 0;
  for (const child of children) {
    if (!visited.has(child.id)) {
      total += 1 + countAllDescendants(child.id, childrenMap, visited);
    }
  }
  return total;
}

function collectVisibleNodeIds(
  doc: MindMapDocument,
  childrenMap: Map<string, MindMapNode[]>,
  collapsedIds: Set<string>
): { visibleIds: Set<string>; depthMap: Map<string, number> } {
  const visibleIds = new Set<string>();
  const depthMap = new Map<string, number>();
  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));

  const rootId = nodeMap.has(doc.rootNodeId) ? doc.rootNodeId : doc.nodes[0]?.id;
  if (!rootId) return { visibleIds, depthMap };

  const dfs = (id: string, depth: number) => {
    if (visibleIds.has(id)) return;
    visibleIds.add(id);
    depthMap.set(id, depth);
    if (collapsedIds.has(id)) return;
    const children = childrenMap.get(id) || [];
    for (const child of children) {
      dfs(child.id, depth + 1);
    }
  };

  dfs(rootId, 0);

  // Include any unattached / independent nodes
  for (const node of doc.nodes) {
    if (!visibleIds.has(node.id)) {
      const parentExists = Boolean(node.parentId && nodeMap.has(node.parentId));
      if (!parentExists) {
        dfs(node.id, 1);
      }
    }
  }

  return { visibleIds, depthMap };
}

function computeCubicPath(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  orientation: 'horizontal' | 'vertical'
): { path: string; labelX: number; labelY: number } {
  if (orientation === 'horizontal') {
    const dx = tx - sx;
    const ctrlOffset = Math.max(28, Math.abs(dx) * 0.48);
    const c1x = sx + (dx >= 0 ? ctrlOffset : -ctrlOffset);
    const c2x = tx - (dx >= 0 ? ctrlOffset : -ctrlOffset);
    const path = `M ${sx} ${sy} C ${c1x} ${sy}, ${c2x} ${ty}, ${tx} ${ty}`;
    return {
      path,
      labelX: (sx + tx) / 2,
      labelY: (sy + ty) / 2 - 10
    };
  }
  const dy = ty - sy;
  const ctrl = Math.max(30, Math.abs(dy) * 0.48);
  const c1y = sy + (dy >= 0 ? ctrl : -ctrl);
  const c2y = ty - (dy >= 0 ? ctrl : -ctrl);
  const path = `M ${sx} ${sy} C ${sx} ${c1y}, ${tx} ${c2y}, ${tx} ${ty}`;
  return {
    path,
    labelX: (sx + tx) / 2,
    labelY: (sy + ty) / 2 - 10
  };
}

function computeAnchorPoints(
  src: PositionedMindMapNode,
  tgt: PositionedMindMapNode,
  isVerticalLayout: boolean
): { sx: number; sy: number; tx: number; ty: number; orientation: 'horizontal' | 'vertical' } {
  if (isVerticalLayout) {
    const dy = tgt.y - src.y;
    const bottomBadgeOffset = src.hasChildren ? TOGGLE_BADGE_CONNECTOR_START_X : 0;
    const sy = dy >= 0 ? src.y + src.height / 2 + bottomBadgeOffset : src.y - src.height / 2;
    const ty = dy >= 0 ? tgt.y - tgt.height / 2 : tgt.y + tgt.height / 2;
    return { sx: src.x, sy, tx: tgt.x, ty, orientation: 'vertical' };
  }

  const dx = tgt.x - src.x;
  const dy = tgt.y - src.y;

  // Primary horizontal left-to-right tree connection:
  // Starts at the right edge of the parent's expand/collapse circle badge and attaches cleanly
  // to the left edge center of the child card.
  if (dx > 0 || Math.abs(dx) >= Math.abs(dy) * 0.5) {
    const rightBadgeOffset = src.hasChildren ? TOGGLE_BADGE_CONNECTOR_START_X : 0;
    const sx = dx >= 0 ? src.x + src.width / 2 + rightBadgeOffset : src.x - src.width / 2;
    const tx = dx >= 0 ? tgt.x - tgt.width / 2 : tgt.x + tgt.width / 2;
    return { sx, sy: src.y, tx, ty: tgt.y, orientation: 'horizontal' };
  }

  const sy = dy >= 0 ? src.y + src.height / 2 : src.y - src.height / 2;
  const ty = dy >= 0 ? tgt.y - tgt.height / 2 : tgt.y + tgt.height / 2;
  return { sx: src.x, sy, tx: tgt.x, ty, orientation: 'vertical' };
}

function computeCrossLinkPath(
  src: PositionedMindMapNode,
  tgt: PositionedMindMapNode,
  laneCoord: number,
  isVerticalLayout: boolean
): { path: string; labelX: number; labelY: number; sourceX: number; sourceY: number } {
  const dx = tgt.x - src.x;
  const dy = tgt.y - src.y;
  const clearance = 4;

  if (isVerticalLayout) {
    const bottomSrcOffset = src.hasChildren ? TOGGLE_BADGE_CONNECTOR_START_X : clearance;
    const bottomTgtOffset = tgt.hasChildren ? TOGGLE_BADGE_CONNECTOR_START_X : clearance;
    const sourceX = src.x;
    const sourceY = src.y + src.height / 2 + bottomSrcOffset;
    const targetX = tgt.x;
    const targetY = tgt.y + tgt.height / 2 + bottomTgtOffset;
    const c1y = Math.max(laneCoord, sourceY + 28);
    const c2y = Math.max(laneCoord, targetY + 28);
    const path = `M ${sourceX} ${sourceY} C ${sourceX} ${c1y}, ${targetX} ${c2y}, ${targetX} ${targetY}`;
    const labelX = (sourceX + 3 * sourceX + 3 * targetX + targetX) / 8;
    const labelY = (sourceY + 3 * c1y + 3 * c2y + targetY) / 8;
    return { path, labelX, labelY, sourceX, sourceY };
  }

  if (Math.abs(dx) > (src.width + tgt.width) * 0.55) {
    const rightOffset = src.hasChildren ? TOGGLE_BADGE_CONNECTOR_START_X : clearance;
    const sourceX = dx >= 0 ? src.x + src.width / 2 + rightOffset : src.x - src.width / 2 - clearance;
    const sourceY = src.y;
    const targetX = dx >= 0 ? tgt.x - tgt.width / 2 - clearance : tgt.x + tgt.width / 2 + clearance;
    const targetY = tgt.y;
    const midX = (sourceX + targetX) / 2;
    const arcLift = dy === 0 ? -32 : dy > 0 ? -22 : 22;
    const c1x = sourceX + (midX - sourceX) * 0.55;
    const c2x = targetX - (targetX - midX) * 0.55;
    const c1y = sourceY + arcLift;
    const c2y = targetY + arcLift;
    const path = `M ${sourceX} ${sourceY} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${targetX} ${targetY}`;
    const labelX = (sourceX + 3 * c1x + 3 * c2x + targetX) / 8;
    const labelY = (sourceY + 3 * c1y + 3 * c2y + targetY) / 8;
    return { path, labelX, labelY, sourceX, sourceY };
  }

  const sourceRightOffset = src.hasChildren ? TOGGLE_BADGE_CONNECTOR_START_X : clearance;
  const targetRightOffset = tgt.hasChildren ? TOGGLE_BADGE_CONNECTOR_START_X : clearance;
  const sourceX = src.x + src.width / 2 + sourceRightOffset;
  const sourceY = src.y;
  const targetX = tgt.x + tgt.width / 2 + targetRightOffset;
  const targetY = tgt.y;
  const c1x = Math.max(laneCoord, sourceX + 28);
  const c2x = Math.max(laneCoord, targetX + 28);
  const path = `M ${sourceX} ${sourceY} C ${c1x} ${sourceY}, ${c2x} ${targetY}, ${targetX} ${targetY}`;

  const labelX = (sourceX + 3 * c1x + 3 * c2x + targetX) / 8;
  const labelY = (sourceY + 3 * sourceY + 3 * targetY + targetY) / 8;
  return { path, labelX, labelY, sourceX, sourceY };
}

function estimateEdgeLabelPillSize(label?: string): { width: number; height: number } {
  if (!label) return { width: 0, height: 0 };
  const clean = label.trim();
  if (!clean) return { width: 0, height: 0 };
  return {
    width: Math.max(64, Math.min(230, Math.round(clean.length * 7.0 + 22))),
    height: 24
  };
}

/**
 * Computes a progressive tree layout matching the NotebookLM reference in two selectable orientations:
 * - Horizontal Left-to-Right (`doc.style !== 'radial'`):
 *   Root node on the far left (depth 0), child levels aligned in progressive columns `colLeftX[d]` toward the right,
 *   parent vertically centered between first and last visible child.
 * - Vertical Top-to-Bottom (`doc.style === 'radial'`):
 *   Root node at the top (depth 0), child levels aligned in progressive rows `rowTopY[d]` toward the bottom,
 *   parent horizontally centered between first and last visible child.
 */
export function computeMindMapLayout(
  doc: MindMapDocument,
  collapsedIds: Set<string> = new Set()
): MindMapLayoutResult {
  if (!doc.nodes || doc.nodes.length === 0) {
    return {
      nodes: [],
      edges: [],
      bounds: { minX: -200, minY: -150, maxX: 200, maxY: 150, width: 400, height: 300 }
    };
  }

  const isVerticalLayout = doc.style === 'radial';
  const childrenMap = buildChildrenMap(doc.nodes);
  const { visibleIds, depthMap } = collectVisibleNodeIds(doc, childrenMap, collapsedIds);
  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const rootId = nodeMap.has(doc.rootNodeId) ? doc.rootNodeId : doc.nodes[0].id;

  const boxes = new Map<
    string,
    { width: number; height: number; lines: string[]; sublabelLine?: string; noteLines: string[] }
  >();
  for (const id of visibleIds) {
    const node = nodeMap.get(id);
    if (node) {
      boxes.set(id, measureNodeBox(node, id === rootId));
    }
  }

  const getVisibleChildren = (id: string): MindMapNode[] => {
    if (collapsedIds.has(id)) return [];
    return (childrenMap.get(id) || []).filter((c) => visibleIds.has(c.id));
  };

  let maxDepth = 0;
  const maxWidthByDepth = new Map<number, number>();
  const maxHeightByDepth = new Map<number, number>();
  for (const id of visibleIds) {
    const d = depthMap.get(id) ?? 0;
    if (d > maxDepth) maxDepth = d;
    const box = boxes.get(id);
    const w = box?.width ?? 160;
    const h = box?.height ?? 40;
    if (w > (maxWidthByDepth.get(d) ?? 0)) maxWidthByDepth.set(d, w);
    if (h > (maxHeightByDepth.get(d) ?? 0)) maxHeightByDepth.set(d, h);
  }

  const autoPositions = new Map<string, { x: number; y: number; side: 'center' | 'left' | 'right' }>();

  if (isVerticalLayout) {
    // Vertical Top-to-Bottom Progressive Tree Layout
    const levelGapY = 96;
    const rowTopY = new Map<number, number>();
    let runningTopY = 0;
    for (let d = 0; d <= maxDepth + 1; d++) {
      rowTopY.set(d, runningTopY);
      const rowH = maxHeightByDepth.get(d) ?? 42;
      runningTopY += rowH + levelGapY;
    }

    const leafGapX = 16;
    const groupGapX = 24;
    const subtreeWidthCache = new Map<string, number>();

    const getSiblingHorizontalGap = (childA: MindMapNode, childB: MindMapNode): number => {
      const aHasVisibleKids = getVisibleChildren(childA.id).length > 0;
      const bHasVisibleKids = getVisibleChildren(childB.id).length > 0;
      return aHasVisibleKids || bHasVisibleKids ? groupGapX : leafGapX;
    };

    const measureSubtreeWidthSpan = (id: string, seen = new Set<string>()): number => {
      if (subtreeWidthCache.has(id)) return subtreeWidthCache.get(id)!;
      if (seen.has(id)) return 160;
      seen.add(id);

      const box = boxes.get(id) || { width: 160, height: 40 };
      const kids = getVisibleChildren(id);
      if (kids.length === 0) {
        subtreeWidthCache.set(id, box.width);
        return box.width;
      }

      let childrenSpan = 0;
      for (let i = 0; i < kids.length; i++) {
        childrenSpan += measureSubtreeWidthSpan(kids[i].id, seen);
        if (i < kids.length - 1) {
          childrenSpan += getSiblingHorizontalGap(kids[i], kids[i + 1]);
        }
      }

      const totalSpan = Math.max(box.width, childrenSpan);
      subtreeWidthCache.set(id, totalSpan);
      return totalSpan;
    };

    const placeVerticalSubtree = (
      id: string,
      leftX: number,
      seen = new Set<string>()
    ) => {
      if (seen.has(id)) return;
      seen.add(id);

      const depth = depthMap.get(id) ?? 0;
      const box = boxes.get(id) || { width: 160, height: 40 };
      const topY = rowTopY.get(depth) ?? depth * 136;
      const centerY = topY + box.height / 2;
      const totalSpan = measureSubtreeWidthSpan(id);
      const kids = getVisibleChildren(id);

      if (kids.length === 0) {
        const centerX = leftX + totalSpan / 2;
        autoPositions.set(id, {
          x: centerX,
          y: centerY,
          side: 'center'
        });
        return;
      }

      let childrenSpan = 0;
      for (let i = 0; i < kids.length; i++) {
        childrenSpan += measureSubtreeWidthSpan(kids[i].id);
        if (i < kids.length - 1) {
          childrenSpan += getSiblingHorizontalGap(kids[i], kids[i + 1]);
        }
      }

      let childCursorX = leftX + Math.max(0, (totalSpan - childrenSpan) / 2);
      for (let i = 0; i < kids.length; i++) {
        const kid = kids[i];
        const kidSpan = measureSubtreeWidthSpan(kid.id);
        placeVerticalSubtree(kid.id, childCursorX, seen);
        if (i < kids.length - 1) {
          childCursorX += kidSpan + getSiblingHorizontalGap(kids[i], kids[i + 1]);
        }
      }

      // Compact direct leaf siblings adjacent to a wide branch so there is no empty gap between direct siblings
      const shiftSubtreeX = (nodeId: string, dx: number, visitedShift = new Set<string>()) => {
        if (visitedShift.has(nodeId) || dx === 0) return;
        visitedShift.add(nodeId);
        const pos = autoPositions.get(nodeId);
        if (pos) autoPositions.set(nodeId, { ...pos, x: pos.x + dx });
        for (const c of getVisibleChildren(nodeId)) {
          shiftSubtreeX(c.id, dx, visitedShift);
        }
      };

      const collectBoundsByDepthX = (
        nodeId: string,
        mapByDepth: Map<number, { min: number; max: number }>,
        visitedBounds = new Set<string>()
      ) => {
        if (visitedBounds.has(nodeId)) return;
        visitedBounds.add(nodeId);
        const pos = autoPositions.get(nodeId);
        const b = boxes.get(nodeId) || { width: 160, height: 40 };
        const d = depthMap.get(nodeId) ?? 0;
        if (pos) {
          const left = pos.x - b.width / 2;
          const right = pos.x + b.width / 2;
          const prev = mapByDepth.get(d);
          mapByDepth.set(d, {
            min: prev ? Math.min(prev.min, left) : left,
            max: prev ? Math.max(prev.max, right) : right
          });
        }
        for (const c of getVisibleChildren(nodeId)) {
          collectBoundsByDepthX(c.id, mapByDepth, visitedBounds);
        }
      };

      if (kids.length > 1) {
        const placedEnvelope = new Map<number, { min: number; max: number }>();
        collectBoundsByDepthX(kids[0].id, placedEnvelope);
        for (let i = 1; i < kids.length; i++) {
          const curBounds = new Map<number, { min: number; max: number }>();
          collectBoundsByDepthX(kids[i].id, curBounds);
          const gap = getSiblingHorizontalGap(kids[i - 1], kids[i]);
          let maxAllowedLeftShift = Infinity;
          for (const [d, cur] of curBounds.entries()) {
            const prev = placedEnvelope.get(d);
            if (prev) {
              const allowed = cur.min - (prev.max + gap);
              if (allowed < maxAllowedLeftShift) maxAllowedLeftShift = allowed;
            }
          }
          if (Number.isFinite(maxAllowedLeftShift) && maxAllowedLeftShift > 1) {
            shiftSubtreeX(kids[i].id, -maxAllowedLeftShift);
            curBounds.clear();
            collectBoundsByDepthX(kids[i].id, curBounds);
          }
          for (const [d, cur] of curBounds.entries()) {
            const prev = placedEnvelope.get(d);
            placedEnvelope.set(d, {
              min: prev ? Math.min(prev.min, cur.min) : cur.min,
              max: prev ? Math.max(prev.max, cur.max) : cur.max
            });
          }
        }
      }

      const firstChildPos = autoPositions.get(kids[0].id);
      const lastChildPos = autoPositions.get(kids[kids.length - 1].id);
      const centerX =
        firstChildPos && lastChildPos
          ? (firstChildPos.x + lastChildPos.x) / 2
          : leftX + totalSpan / 2;

      autoPositions.set(id, {
        x: centerX,
        y: centerY,
        side: 'center'
      });
    };

    const rootWidthSpan = measureSubtreeWidthSpan(rootId);
    placeVerticalSubtree(rootId, -rootWidthSpan / 2);

    let extraCursorX = rootWidthSpan / 2 + groupGapX * 1.5;
    for (const id of visibleIds) {
      if (!autoPositions.has(id)) {
        const span = measureSubtreeWidthSpan(id);
        placeVerticalSubtree(id, extraCursorX);
        extraCursorX += span + groupGapX;
      }
    }
  } else {
    // Horizontal Left-to-Right Progressive Tree Layout
    const levelGapX = doc.style === 'medical_flow' ? 112 : 98;
    const colLeftX = new Map<number, number>();
    let runningLeftX = 0;
    for (let d = 0; d <= maxDepth + 1; d++) {
      colLeftX.set(d, runningLeftX);
      const colW = maxWidthByDepth.get(d) ?? 180;
      runningLeftX += colW + levelGapX;
    }

    const leafGapY = 14;
    const groupGapY = 22;
    const subtreeSpanCache = new Map<string, number>();

    const getSiblingVerticalGap = (childA: MindMapNode, childB: MindMapNode): number => {
      const aHasVisibleKids = getVisibleChildren(childA.id).length > 0;
      const bHasVisibleKids = getVisibleChildren(childB.id).length > 0;
      return aHasVisibleKids || bHasVisibleKids ? groupGapY : leafGapY;
    };

    const measureSubtreeSpan = (id: string, seen = new Set<string>()): number => {
      if (subtreeSpanCache.has(id)) return subtreeSpanCache.get(id)!;
      if (seen.has(id)) return 42;
      seen.add(id);

      const box = boxes.get(id) || { width: 160, height: 40 };
      const kids = getVisibleChildren(id);
      if (kids.length === 0) {
        subtreeSpanCache.set(id, box.height);
        return box.height;
      }

      let childrenSpan = 0;
      for (let i = 0; i < kids.length; i++) {
        childrenSpan += measureSubtreeSpan(kids[i].id, seen);
        if (i < kids.length - 1) {
          childrenSpan += getSiblingVerticalGap(kids[i], kids[i + 1]);
        }
      }

      const totalSpan = Math.max(box.height, childrenSpan);
      subtreeSpanCache.set(id, totalSpan);
      return totalSpan;
    };

    const placeHorizontalSubtree = (
      id: string,
      topY: number,
      seen = new Set<string>()
    ) => {
      if (seen.has(id)) return;
      seen.add(id);

      const depth = depthMap.get(id) ?? 0;
      const box = boxes.get(id) || { width: 160, height: 40 };
      const leftX = colLeftX.get(depth) ?? depth * 280;
      const centerX = leftX + box.width / 2;
      const totalSpan = measureSubtreeSpan(id);
      const kids = getVisibleChildren(id);

      if (kids.length === 0) {
        const centerY = topY + totalSpan / 2;
        autoPositions.set(id, {
          x: centerX,
          y: centerY,
          side: depth === 0 ? 'center' : 'right'
        });
        return;
      }

      let childrenSpan = 0;
      for (let i = 0; i < kids.length; i++) {
        childrenSpan += measureSubtreeSpan(kids[i].id);
        if (i < kids.length - 1) {
          childrenSpan += getSiblingVerticalGap(kids[i], kids[i + 1]);
        }
      }

      let childCursorY = topY + Math.max(0, (totalSpan - childrenSpan) / 2);
      for (let i = 0; i < kids.length; i++) {
        const kid = kids[i];
        const kidSpan = measureSubtreeSpan(kid.id);
        placeHorizontalSubtree(kid.id, childCursorY, seen);
        if (i < kids.length - 1) {
          childCursorY += kidSpan + getSiblingVerticalGap(kids[i], kids[i + 1]);
        }
      }

      // Contour-based vertical compaction: pull sibling subtrees together at each depth so leaf cards
      // directly below a deep branch don't have huge empty vertical gaps
      const shiftSubtreeY = (nodeId: string, dy: number, visitedShift = new Set<string>()) => {
        if (visitedShift.has(nodeId) || dy === 0) return;
        visitedShift.add(nodeId);
        const pos = autoPositions.get(nodeId);
        if (pos) autoPositions.set(nodeId, { ...pos, y: pos.y + dy });
        for (const c of getVisibleChildren(nodeId)) {
          shiftSubtreeY(c.id, dy, visitedShift);
        }
      };

      const collectBoundsByDepthY = (
        nodeId: string,
        mapByDepth: Map<number, { min: number; max: number }>,
        visitedBounds = new Set<string>()
      ) => {
        if (visitedBounds.has(nodeId)) return;
        visitedBounds.add(nodeId);
        const pos = autoPositions.get(nodeId);
        const b = boxes.get(nodeId) || { width: 160, height: 40 };
        const d = depthMap.get(nodeId) ?? 0;
        if (pos) {
          const top = pos.y - b.height / 2;
          const bottom = pos.y + b.height / 2;
          const prev = mapByDepth.get(d);
          mapByDepth.set(d, {
            min: prev ? Math.min(prev.min, top) : top,
            max: prev ? Math.max(prev.max, bottom) : bottom
          });
        }
        for (const c of getVisibleChildren(nodeId)) {
          collectBoundsByDepthY(c.id, mapByDepth, visitedBounds);
        }
      };

      if (kids.length > 1) {
        const placedEnvelope = new Map<number, { min: number; max: number }>();
        collectBoundsByDepthY(kids[0].id, placedEnvelope);
        for (let i = 1; i < kids.length; i++) {
          const curBounds = new Map<number, { min: number; max: number }>();
          collectBoundsByDepthY(kids[i].id, curBounds);
          const gap = getSiblingVerticalGap(kids[i - 1], kids[i]);
          let maxAllowedUpShift = Infinity;
          for (const [d, cur] of curBounds.entries()) {
            const prev = placedEnvelope.get(d);
            if (prev) {
              const allowed = cur.min - (prev.max + gap);
              if (allowed < maxAllowedUpShift) maxAllowedUpShift = allowed;
            }
          }
          if (Number.isFinite(maxAllowedUpShift) && maxAllowedUpShift > 1) {
            shiftSubtreeY(kids[i].id, -maxAllowedUpShift);
            curBounds.clear();
            collectBoundsByDepthY(kids[i].id, curBounds);
          }
          for (const [d, cur] of curBounds.entries()) {
            const prev = placedEnvelope.get(d);
            placedEnvelope.set(d, {
              min: prev ? Math.min(prev.min, cur.min) : cur.min,
              max: prev ? Math.max(prev.max, cur.max) : cur.max
            });
          }
        }
      }

      const firstChildPos = autoPositions.get(kids[0].id);
      const lastChildPos = autoPositions.get(kids[kids.length - 1].id);
      const centerY =
        firstChildPos && lastChildPos
          ? (firstChildPos.y + lastChildPos.y) / 2
          : topY + totalSpan / 2;

      autoPositions.set(id, {
        x: centerX,
        y: centerY,
        side: depth === 0 ? 'center' : 'right'
      });
    };

    const rootTotalSpan = measureSubtreeSpan(rootId);
    placeHorizontalSubtree(rootId, -rootTotalSpan / 2);

    let extraCursorY = rootTotalSpan / 2 + groupGapY * 1.5;
    for (const id of visibleIds) {
      if (!autoPositions.has(id)) {
        const span = measureSubtreeSpan(id);
        placeHorizontalSubtree(id, extraCursorY);
        extraCursorY += span + groupGapY;
      }
    }
  }

  // Check if manual positions are degenerate (e.g. multiple nodes stacked at 0,0)
  const nodesWithPosition = Array.from(visibleIds)
    .map((id) => nodeMap.get(id))
    .filter((n): n is MindMapNode => Boolean(n && typeof n.position?.x === 'number' && typeof n.position?.y === 'number'));
  const allAtOrigin =
    nodesWithPosition.length > 1 &&
    nodesWithPosition.every((n) => n.position!.x === 0 && n.position!.y === 0);

  const positionedNodes: PositionedMindMapNode[] = [];
  const positionedMap = new Map<string, PositionedMindMapNode>();

  for (const id of visibleIds) {
    const node = nodeMap.get(id);
    if (!node) continue;
    const box = boxes.get(id)!;
    const auto = autoPositions.get(id) || { x: 0, y: 0, side: 'right' as const };
    const useManualPos =
      !allAtOrigin &&
      typeof node.position?.x === 'number' &&
      Number.isFinite(node.position.x) &&
      typeof node.position?.y === 'number' &&
      Number.isFinite(node.position.y);

    const x = useManualPos ? node.position!.x : auto.x;
    const y = useManualPos ? node.position!.y : auto.y;

    const allChildren = childrenMap.get(id) || [];
    const isCollapsed = collapsedIds.has(id) && allChildren.length > 0;
    const hiddenDescendantsCount = isCollapsed ? countAllDescendants(id, childrenMap) : 0;

    const pNode: PositionedMindMapNode = {
      node,
      x,
      y,
      width: box.width,
      height: box.height,
      depth: depthMap.get(id) ?? 0,
      side: auto.side,
      hasChildren: allChildren.length > 0,
      hiddenDescendantsCount,
      isCollapsed,
      lines: box.lines,
      sublabelLine: box.sublabelLine,
      noteLines: box.noteLines
    };
    positionedNodes.push(pNode);
    positionedMap.set(id, pNode);
  }

  // Resolve any remaining manual coordinate collisions before drawing connectors
  const positionedById = new Map(positionedNodes.map((node) => [node.node.id, node]));
  const orderedForCollision = [...positionedNodes].sort(
    (a, b) => a.depth - b.depth || a.y - b.y || a.x - b.x
  );
  const placedForCollision: PositionedMindMapNode[] = [];
  for (const current of orderedForCollision) {
    const branchIds = new Set<string>();
    const collectBranch = (id: string) => {
      if (branchIds.has(id)) return;
      branchIds.add(id);
      (childrenMap.get(id) || []).forEach((child) => collectBranch(child.id));
    };
    collectBranch(current.node.id);

    let shiftY = 0;
    let attempts = 0;
    while (attempts++ < positionedNodes.length + 2) {
      const top = current.y + shiftY - current.height / 2;
      const bottom = current.y + shiftY + current.height / 2;
      const collision = placedForCollision.find((placed) => {
        if (branchIds.has(placed.node.id)) return false;
        const horizontalOverlap =
          Math.abs(current.x - placed.x) < (current.width + placed.width) / 2 + 16;
        const verticalOverlap =
          top < placed.y + placed.height / 2 + 18 &&
          bottom > placed.y - placed.height / 2 - 18;
        return horizontalOverlap && verticalOverlap;
      });
      if (!collision) break;
      const requiredTop = collision.y + collision.height / 2 + 20;
      shiftY = Math.max(shiftY, requiredTop - (current.y - current.height / 2));
    }

    if (shiftY > 0) {
      branchIds.forEach((id) => {
        const branchNode = positionedById.get(id);
        if (branchNode) branchNode.y += shiftY;
      });
    }
    placedForCollision.push(current);
  }

  // Assemble Edges (Parent-Child tree connectors + custom labeled relationships)
  const positionedEdges: PositionedMindMapEdge[] = [];
  const existingEdgeLookup = new Map<string, MindMapEdge>();
  for (const edge of doc.edges || []) {
    existingEdgeLookup.set(`${edge.sourceId}::${edge.targetId}`, edge);
  }
  const renderedEdgePairs = new Set<string>();

  for (const pNode of positionedNodes) {
    const parentId = pNode.node.parentId;
    if (!parentId) continue;
    const pParent = positionedMap.get(parentId);
    if (!pParent) continue;

    const pairKey = `${parentId}::${pNode.node.id}`;
    renderedEdgePairs.add(pairKey);
    const matchingCustomEdge = existingEdgeLookup.get(pairKey);

    const anchor = computeAnchorPoints(pParent, pNode, isVerticalLayout);
    const curve = computeCubicPath(
      anchor.sx,
      anchor.sy,
      anchor.tx,
      anchor.ty,
      anchor.orientation
    );

    positionedEdges.push({
      id: matchingCustomEdge?.id || `tree-${parentId}-${pNode.node.id}`,
      sourceId: parentId,
      targetId: pNode.node.id,
      path: curve.path,
      label: matchingCustomEdge?.label,
      labelX: curve.labelX,
      labelY: curve.labelY,
      isCrossLink: false,
      directed: false,
      lineStyle: matchingCustomEdge?.lineStyle || 'solid',
      role: pNode.node.role as MindMapNodeRole
    });
  }

  const crossEdges = (doc.edges || []).filter((edge) => {
    const pairKey = `${edge.sourceId}::${edge.targetId}`;
    return (
      !renderedEdgePairs.has(pairKey) &&
      positionedMap.has(edge.sourceId) &&
      positionedMap.has(edge.targetId) &&
      edge.sourceId !== edge.targetId
    );
  });
  const rightmostCardEdge = Math.max(
    ...positionedNodes.map((node) => node.x + node.width / 2),
    0
  );
  const bottommostCardEdge = Math.max(
    ...positionedNodes.map((node) => node.y + node.height / 2),
    0
  );
  const laneIntervals: Array<Array<[number, number]>> = [];
  const edgeLane = new Map<string, number>();
  const sortedCrossEdges = [...crossEdges].sort((a, b) => {
    const aSrc = positionedMap.get(a.sourceId)!;
    const aTgt = positionedMap.get(a.targetId)!;
    const bSrc = positionedMap.get(b.sourceId)!;
    const bTgt = positionedMap.get(b.targetId)!;
    return isVerticalLayout
      ? Math.min(aSrc.x, aTgt.x) - Math.min(bSrc.x, bTgt.x)
      : Math.min(aSrc.y, aTgt.y) - Math.min(bSrc.y, bTgt.y);
  });
  for (const edge of sortedCrossEdges) {
    const src = positionedMap.get(edge.sourceId)!;
    const tgt = positionedMap.get(edge.targetId)!;
    const start = (isVerticalLayout ? Math.min(src.x, tgt.x) : Math.min(src.y, tgt.y)) - 18;
    const end = (isVerticalLayout ? Math.max(src.x, tgt.x) : Math.max(src.y, tgt.y)) + 18;
    let lane = laneIntervals.findIndex((intervals) =>
      intervals.every(([a, b]) => end < a || start > b)
    );
    if (lane < 0) lane = laneIntervals.length;
    if (!laneIntervals[lane]) laneIntervals[lane] = [];
    laneIntervals[lane].push([start, end]);
    edgeLane.set(edge.id, lane);
  }

  for (const edge of crossEdges) {
    const pSrc = positionedMap.get(edge.sourceId)!;
    const pTgt = positionedMap.get(edge.targetId)!;
    const laneIndex = edgeLane.get(edge.id) || 0;
    const laneCoord =
      (isVerticalLayout ? bottommostCardEdge : rightmostCardEdge) + 38 + laneIndex * 32;
    const curve = computeCrossLinkPath(pSrc, pTgt, laneCoord, isVerticalLayout);
    positionedEdges.push({
      id: edge.id,
      sourceId: edge.sourceId,
      targetId: edge.targetId,
      path: curve.path,
      label: edge.label,
      labelX: curve.labelX,
      labelY: curve.labelY,
      sourceX: curve.sourceX,
      sourceY: curve.sourceY,
      isCrossLink: true,
      directed: edge.directed ?? true,
      lineStyle: edge.lineStyle || 'dashed',
      role: pTgt.node.role
    });
  }

  // Edge Label Collision Avoidance & Viewport Bounds Inclusion
  const occupiedRects: Array<{ minX: number; minY: number; maxX: number; maxY: number }> =
    positionedNodes.map((pn) => ({
      minX: pn.x - pn.width / 2 - 6,
      minY: pn.y - pn.height / 2 - 6,
      maxX: pn.x + pn.width / 2 + 6,
      maxY: pn.y + pn.height / 2 + 6
    }));

  const candidateOffsets: Array<[number, number]> = [
    [0, 0],
    [0, -24],
    [0, 24],
    [-28, -22],
    [-28, 22],
    [0, -48],
    [0, 48],
    [-44, 0],
    [28, -24],
    [28, 24],
    [0, -72],
    [0, 72]
  ];

  for (const edge of positionedEdges) {
    if (!edge.label) continue;
    const pill = estimateEdgeLabelPillSize(edge.label);
    if (pill.width <= 0) continue;

    let bestX = edge.labelX;
    let bestY = edge.labelY;

    if (!isVerticalLayout && edge.isCrossLink && bestX > rightmostCardEdge + 12) {
      bestX = Math.min(bestX, rightmostCardEdge + 24);
    }

    for (const [dx, dy] of candidateOffsets) {
      const cx = bestX + dx;
      const cy = bestY + dy;
      const rect = {
        minX: cx - pill.width / 2 - 4,
        minY: cy - pill.height / 2 - 3,
        maxX: cx + pill.width / 2 + 4,
        maxY: cy + pill.height / 2 + 3
      };
      const collides = occupiedRects.some(
        (r) =>
          rect.minX < r.maxX &&
          rect.maxX > r.minX &&
          rect.minY < r.maxY &&
          rect.maxY > r.minY
      );
      if (!collides) {
        bestX = cx;
        bestY = cy;
        break;
      }
    }

    edge.labelX = Math.round(bestX);
    edge.labelY = Math.round(bestY);
    occupiedRects.push({
      minX: edge.labelX - pill.width / 2 - 4,
      minY: edge.labelY - pill.height / 2 - 3,
      maxX: edge.labelX + pill.width / 2 + 4,
      maxY: edge.labelY + pill.height / 2 + 3
    });
  }

  // Compute overall bounding box including both node cards and edge label pills
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const pn of positionedNodes) {
    minX = Math.min(minX, pn.x - pn.width / 2);
    maxX = Math.max(
      maxX,
      pn.x +
        pn.width / 2 +
        (!isVerticalLayout && pn.hasChildren ? TOGGLE_BADGE_CONNECTOR_START_X + 4 : 0)
    );
    minY = Math.min(minY, pn.y - pn.height / 2);
    maxY = Math.max(
      maxY,
      pn.y +
        pn.height / 2 +
        (isVerticalLayout && pn.hasChildren ? TOGGLE_BADGE_CONNECTOR_START_X + 4 : 0)
    );
  }

  for (const edge of positionedEdges) {
    if (edge.label) {
      const pill = estimateEdgeLabelPillSize(edge.label);
      minX = Math.min(minX, edge.labelX - pill.width / 2 - 8);
      maxX = Math.max(maxX, edge.labelX + pill.width / 2 + 8);
      minY = Math.min(minY, edge.labelY - pill.height / 2 - 8);
      maxY = Math.max(maxY, edge.labelY + pill.height / 2 + 8);
    }
  }

  if (!Number.isFinite(minX)) {
    minX = -200;
    maxX = 200;
    minY = -150;
    maxY = 150;
  }

  const outerLaneCount = Math.max(1, ...Array.from(edgeLane.values(), (lane) => lane + 1));
  const outerLaneExtent = crossEdges.length ? 36 + outerLaneCount * 24 : 0;
  const padding = 52;
  minX -= padding;
  maxX += isVerticalLayout ? padding : Math.max(padding, outerLaneExtent);
  minY -= padding;
  maxY += isVerticalLayout ? Math.max(padding, outerLaneExtent) : padding;

  return {
    nodes: positionedNodes,
    edges: positionedEdges,
    bounds: {
      minX,
      minY,
      maxX,
      maxY,
      width: Math.max(320, maxX - minX),
      height: Math.max(240, maxY - minY)
    }
  };
}
