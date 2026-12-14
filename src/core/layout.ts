import type { BranchDirection } from "./navigation";
import type { MindMapDocument, MindNode } from "./types";
import {
  cleanZero,
  getOwnValue,
  hasOwnKey,
  sanitizeNonNegative,
  sanitizePositive,
} from "./clone";

export type LayoutMode = "logic-right" | "mindmap-balanced";
export type LayoutSide = "root" | "left" | "right";
export type FocusAnchorOrigin = "center" | "top-left";

export interface NodeSize {
  width: number;
  height: number;
}

export interface LayoutOptions {
  mode?: LayoutMode;
  defaultNodeWidth?: number;
  defaultNodeHeight?: number;
  horizontalGap?: number;
  verticalGap?: number;
  padding?: number;
}

export interface PositionedNode<TMeta = Record<string, unknown>> {
  id: string;
  node: MindNode<TMeta>;
  depth: number;
  side: LayoutSide;
  x: number;
  y: number;
  width: number;
  height: number;
  hiddenChildCount: number;
}

export interface PositionedEdge {
  fromId: string;
  toId: string;
  side: BranchDirection;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface MindMapLayout<TMeta = Record<string, unknown>> {
  mode: LayoutMode;
  width: number;
  height: number;
  nodes: PositionedNode<TMeta>[];
  nodeMap: ReadonlyMap<string, PositionedNode<TMeta>>;
  edges: PositionedEdge[];
  shape: string;
}

export interface FocusAnchorDelta {
  deltaPanX: number;
  deltaPanY: number;
}

function stackHeight(
  ids: readonly string[],
  spans: ReadonlyMap<string, number>,
  defaultHeight: number,
  vGap: number,
): number {
  let total = 0;
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    if (i > 0) total += vGap;
    total += (id ? spans.get(id) : undefined) ?? defaultHeight;
  }
  return total;
}

export function layoutMindMap<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  sizes: ReadonlyMap<string, NodeSize> = new Map(),
  options: LayoutOptions = {},
): MindMapLayout<TMeta> {
  const mode: LayoutMode = options.mode ?? "logic-right";
  const defaultWidth = sanitizePositive(options.defaultNodeWidth, 188);
  const defaultHeight = sanitizePositive(options.defaultNodeHeight, 44);
  const hGap = sanitizeNonNegative(options.horizontalGap, 56);
  const vGap = sanitizeNonNegative(options.verticalGap, 16);
  const padding = sanitizeNonNegative(options.padding, 32);

  const root = getOwnValue(doc.nodes, doc.rootId);
  if (!root) {
    return {
      mode,
      width: 0,
      height: 0,
      nodes: [],
      nodeMap: new Map(),
      edges: [],
      shape: `empty:${mode}`,
    };
  }

  const sizeOf = (id: string): NodeSize => {
    const raw = sizes.get(id);
    return raw
      ? {
          width: sanitizePositive(raw.width, defaultWidth),
          height: sanitizePositive(raw.height, defaultHeight),
        }
      : { width: defaultWidth, height: defaultHeight };
  };

  const subtreeSpan = new Map<string, number>();
  const treeChildren = new Map<string, string[]>();
  const hiddenCounts = new Map<string, number>();
  const claimed = new Set<string>([doc.rootId]);

  function measureSpan(id: string): number {
    const node = getOwnValue(doc.nodes, id);
    const own = sizeOf(id).height;
    if (!node) {
      subtreeSpan.set(id, own);
      treeChildren.set(id, []);
      hiddenCounts.set(id, 0);
      return own;
    }

    const seenLocal = new Set<string>();
    const uniqueExisting = node.childIds.filter((childId) => {
      if (
        childId === id ||
        seenLocal.has(childId) ||
        !hasOwnKey(doc.nodes, childId)
      ) {
        return false;
      }
      seenLocal.add(childId);
      return true;
    });

    const unclaimedExisting = uniqueExisting.filter(
      (childId) => !claimed.has(childId),
    );

    if (node.collapsed || unclaimedExisting.length === 0) {
      subtreeSpan.set(id, own);
      treeChildren.set(id, []);
      hiddenCounts.set(id, node.collapsed ? unclaimedExisting.length : 0);
      return own;
    }

    for (const childId of unclaimedExisting) {
      claimed.add(childId);
    }
    const activeChildren = unclaimedExisting;
    treeChildren.set(id, activeChildren);
    hiddenCounts.set(id, 0);

    let childrenTotal = 0;
    for (let i = 0; i < activeChildren.length; i += 1) {
      const childId = activeChildren[i];
      if (!childId) continue;
      if (i > 0) childrenTotal += vGap;
      childrenTotal += measureSpan(childId);
    }
    const span = Math.max(own, childrenTotal);
    subtreeSpan.set(id, span);
    return span;
  }

  measureSpan(doc.rootId);

  const positioned = new Map<string, PositionedNode<TMeta>>();
  const ordered: PositionedNode<TMeta>[] = [];
  const edges: PositionedEdge[] = [];

  function placeBranch(
    id: string,
    depth: number,
    side: BranchDirection,
    anchorX: number,
    topY: number,
  ): void {
    const node = getOwnValue(doc.nodes, id);
    if (!node) return;
    const { width, height } = sizeOf(id);
    const span = subtreeSpan.get(id) ?? height;
    const nodeX = side === "right" ? anchorX : anchorX - width;
    const nodeY = topY + (span - height) / 2;
    const entry: PositionedNode<TMeta> = {
      id,
      node,
      depth,
      side,
      x: nodeX,
      y: nodeY,
      width,
      height,
      hiddenChildCount: hiddenCounts.get(id) ?? 0,
    };
    positioned.set(id, entry);
    ordered.push(entry);

    const visibleChildren = treeChildren.get(id) ?? [];
    if (visibleChildren.length === 0) return;

    const totalSpan = stackHeight(
      visibleChildren,
      subtreeSpan,
      defaultHeight,
      vGap,
    );
    let cursorY = topY + (span - totalSpan) / 2;
    const nextAnchorX = side === "right" ? nodeX + width + hGap : nodeX - hGap;

    for (const childId of visibleChildren) {
      const childSpan = subtreeSpan.get(childId) ?? defaultHeight;
      placeBranch(childId, depth + 1, side, nextAnchorX, cursorY);
      const childPos = positioned.get(childId);
      if (childPos) {
        edges.push({
          fromId: id,
          toId: childId,
          side,
          x1: side === "right" ? nodeX + width : nodeX,
          y1: nodeY + height / 2,
          x2: side === "right" ? childPos.x : childPos.x + childPos.width,
          y2: childPos.y + childPos.height / 2,
        });
      }
      cursorY += childSpan + vGap;
    }
  }

  const rootSize = sizeOf(doc.rootId);
  const rootEntry: PositionedNode<TMeta> = {
    id: doc.rootId,
    node: root,
    depth: 0,
    side: "root",
    x: 0,
    y: -rootSize.height / 2,
    width: rootSize.width,
    height: rootSize.height,
    hiddenChildCount: hiddenCounts.get(doc.rootId) ?? 0,
  };
  positioned.set(doc.rootId, rootEntry);
  ordered.push(rootEntry);

  const rootChildren = treeChildren.get(doc.rootId) ?? [];
  const rightChildren: string[] = [];
  const leftChildren: string[] = [];

  if (mode === "logic-right") {
    rightChildren.push(...rootChildren);
  } else {
    let rightHeight = 0;
    let leftHeight = 0;
    for (const childId of rootChildren) {
      const span = subtreeSpan.get(childId) ?? defaultHeight;
      if (rightHeight <= leftHeight) {
        rightHeight =
          rightChildren.length === 0 ? span : rightHeight + vGap + span;
        rightChildren.push(childId);
      } else {
        leftHeight =
          leftChildren.length === 0 ? span : leftHeight + vGap + span;
        leftChildren.push(childId);
      }
    }
  }

  function placeRootSide(children: readonly string[], side: BranchDirection) {
    const total = stackHeight(children, subtreeSpan, defaultHeight, vGap);
    let cursorY = -total / 2;
    const anchorX = side === "right" ? rootSize.width + hGap : -hGap;
    const rootEdgeX = side === "right" ? rootSize.width : 0;
    for (const childId of children) {
      const childSpan = subtreeSpan.get(childId) ?? defaultHeight;
      placeBranch(childId, 1, side, anchorX, cursorY);
      const childPos = positioned.get(childId);
      if (childPos) {
        edges.push({
          fromId: doc.rootId,
          toId: childId,
          side,
          x1: rootEdgeX,
          y1: 0,
          x2: side === "right" ? childPos.x : childPos.x + childPos.width,
          y2: childPos.y + childPos.height / 2,
        });
      }
      cursorY += childSpan + vGap;
    }
  }

  placeRootSide(rightChildren, "right");
  placeRootSide(leftChildren, "left");

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  for (const item of ordered) {
    minX = Math.min(minX, item.x);
    minY = Math.min(minY, item.y);
  }

  const shiftX = padding - minX;
  const shiftY = padding - minY;
  let maxRight = 0;
  let maxBottom = 0;
  const shapeTokens: string[] = [mode];

  for (const item of ordered) {
    item.x = cleanZero(item.x + shiftX);
    item.y = cleanZero(item.y + shiftY);
    maxRight = Math.max(maxRight, item.x + item.width);
    maxBottom = Math.max(maxBottom, item.y + item.height);
    shapeTokens.push(
      `N:${JSON.stringify(item.id)}@${String(item.x)},${String(item.y)},${String(item.width)}x${String(item.height)}:${String(Number(item.node.collapsed))}:${String(item.hiddenChildCount)}:${item.side}`,
    );
  }

  for (const edge of edges) {
    edge.x1 = cleanZero(edge.x1 + shiftX);
    edge.y1 = cleanZero(edge.y1 + shiftY);
    edge.x2 = cleanZero(edge.x2 + shiftX);
    edge.y2 = cleanZero(edge.y2 + shiftY);
    shapeTokens.push(
      `E:${JSON.stringify(edge.fromId)}->${JSON.stringify(edge.toId)}:${edge.side}`,
    );
  }

  const canvasWidth = cleanZero(maxRight + padding);
  const canvasHeight = cleanZero(maxBottom + padding);
  shapeTokens[0] = `${mode}:${String(canvasWidth)}x${String(canvasHeight)}`;

  return {
    mode,
    width: canvasWidth,
    height: canvasHeight,
    nodes: ordered,
    nodeMap: positioned,
    edges,
    shape: shapeTokens.join("|"),
  };
}

export function resolveLayoutBranchDirection<TMeta = Record<string, unknown>>(
  layout: MindMapLayout<TMeta>,
  nodeId: string,
): BranchDirection {
  return layout.nodeMap.get(nodeId)?.side === "left" ? "left" : "right";
}

export function computeFocusAnchorDelta<TMeta = Record<string, unknown>>(
  prevLayout: MindMapLayout<TMeta>,
  nextLayout: MindMapLayout<TMeta>,
  anchorNodeId: string,
  zoom = 1,
  origin: FocusAnchorOrigin = "center",
): FocusAnchorDelta {
  if (!Number.isFinite(zoom) || zoom <= 0) {
    return { deltaPanX: 0, deltaPanY: 0 };
  }
  const prev = prevLayout.nodeMap.get(anchorNodeId);
  const next = nextLayout.nodeMap.get(anchorNodeId);
  if (!prev || !next) {
    return { deltaPanX: 0, deltaPanY: 0 };
  }
  const prevX = origin === "center" ? prev.x + prev.width / 2 : prev.x;
  const prevY = origin === "center" ? prev.y + prev.height / 2 : prev.y;
  const nextX = origin === "center" ? next.x + next.width / 2 : next.x;
  const nextY = origin === "center" ? next.y + next.height / 2 : next.y;

  return {
    deltaPanX: cleanZero((prevX - nextX) * zoom),
    deltaPanY: cleanZero((prevY - nextY) * zoom),
  };
}
