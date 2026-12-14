import type { MindMapLayout, PositionedNode } from "./layout";
import type { BranchDirection } from "./navigation";
import type { MindMapDocument, MindPatchOperation } from "./types";
import type { WorldPoint, WorldRect } from "./viewport";
import {
  cleanZero,
  getOwnValue,
  hasOwnKey,
  sanitizeNonNegative,
} from "./clone";

export type DropPlacement = "before" | "inside" | "after";

export interface DropHitTestOptions {
  edgeRatio?: number;
  hitPadding?: number;
}

export interface DropTargetMatch {
  targetId: string;
  placement: DropPlacement;
  newParentId: string;
  index: number;
  side: BranchDirection;
  indicatorRect: WorldRect;
}

function collectForbiddenSubtreeIds<TMeta>(
  doc: MindMapDocument<TMeta>,
  seedIds: ReadonlySet<string>,
): Set<string> {
  const forbidden = new Set<string>();
  function visit(id: string): void {
    if (forbidden.has(id)) return;
    const node = getOwnValue(doc.nodes, id);
    if (!node) return;
    forbidden.add(id);
    for (const childId of node.childIds) visit(childId);
  }
  for (const id of seedIds) visit(id);
  return forbidden;
}

export function hitTestDropTarget<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  layout: MindMapLayout<TMeta>,
  worldPoint: WorldPoint,
  draggedIds: Iterable<string>,
  options: DropHitTestOptions = {},
): DropTargetMatch | null {
  if (!Number.isFinite(worldPoint.x) || !Number.isFinite(worldPoint.y)) {
    return null;
  }

  const draggedSet = new Set<string>();
  for (const id of draggedIds) {
    if (hasOwnKey(doc.nodes, id)) draggedSet.add(id);
  }
  if (draggedSet.size === 0 || draggedSet.has(doc.rootId)) return null;

  const forbidden = collectForbiddenSubtreeIds(doc, draggedSet);
  const hitPadding = sanitizeNonNegative(options.hitPadding, 6);
  const rawRatio =
    options.edgeRatio !== undefined && Number.isFinite(options.edgeRatio)
      ? options.edgeRatio
      : 0.25;
  const edgeRatio = Math.min(0.45, Math.max(0.1, rawRatio));

  let best: PositionedNode<TMeta> | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;

  for (let i = layout.nodes.length - 1; i >= 0; i -= 1) {
    const candidate = layout.nodes[i];
    if (!candidate || forbidden.has(candidate.id)) continue;
    const dx = Math.max(
      candidate.x - worldPoint.x,
      0,
      worldPoint.x - (candidate.x + candidate.width),
    );
    const dy = Math.max(
      candidate.y - worldPoint.y,
      0,
      worldPoint.y - (candidate.y + candidate.height),
    );
    if (dx > hitPadding || dy > hitPadding) continue;
    const distSq = dx * dx + dy * dy;
    if (distSq < bestDistSq) {
      best = candidate;
      bestDistSq = distSq;
    }
  }

  if (!best) return null;
  const targetNode = getOwnValue(doc.nodes, best.id);
  if (!targetNode) return null;

  if (best.id === doc.rootId || targetNode.parentId === null) {
    const remainingChildren = targetNode.childIds.filter(
      (id) => hasOwnKey(doc.nodes, id) && !draggedSet.has(id),
    );
    const side: BranchDirection =
      layout.mode === "mindmap-balanced" &&
      worldPoint.x < best.x + best.width / 2
        ? "left"
        : "right";
    return {
      targetId: best.id,
      placement: "inside",
      newParentId: best.id,
      index: remainingChildren.length,
      side,
      indicatorRect: {
        left: best.x,
        top: best.y,
        right: best.x + best.width,
        bottom: best.y + best.height,
      },
    };
  }

  const parentNode = getOwnValue(doc.nodes, targetNode.parentId);
  if (!parentNode) return null;

  const side: BranchDirection = best.side === "left" ? "left" : "right";
  const relY = (worldPoint.y - best.y) / Math.max(1, best.height);

  if (relY <= edgeRatio || relY >= 1 - edgeRatio) {
    const placement: DropPlacement = relY <= edgeRatio ? "before" : "after";
    const remainingSiblings = parentNode.childIds.filter(
      (id) => hasOwnKey(doc.nodes, id) && !draggedSet.has(id),
    );
    const targetIndex = remainingSiblings.indexOf(best.id);
    if (targetIndex === -1) return null;
    const lineY = placement === "before" ? best.y : best.y + best.height;
    return {
      targetId: best.id,
      placement,
      newParentId: targetNode.parentId,
      index: placement === "before" ? targetIndex : targetIndex + 1,
      side,
      indicatorRect: {
        left: best.x,
        top: cleanZero(lineY - 2),
        right: best.x + best.width,
        bottom: cleanZero(lineY + 2),
      },
    };
  }

  const remainingChildren = targetNode.childIds.filter(
    (id) => hasOwnKey(doc.nodes, id) && !draggedSet.has(id),
  );
  return {
    targetId: best.id,
    placement: "inside",
    newParentId: best.id,
    index: remainingChildren.length,
    side,
    indicatorRect: {
      left: best.x,
      top: best.y,
      right: best.x + best.width,
      bottom: best.y + best.height,
    },
  };
}

export function buildDropMoveOperations<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  draggedIds: Iterable<string>,
  match: DropTargetMatch,
): MindPatchOperation<TMeta>[] {
  const nextParent = getOwnValue(doc.nodes, match.newParentId);
  if (!nextParent) return [];

  const candidateSet = new Set<string>();
  const orderedCandidates: string[] = [];
  for (const id of draggedIds) {
    if (
      id !== doc.rootId &&
      hasOwnKey(doc.nodes, id) &&
      !candidateSet.has(id)
    ) {
      candidateSet.add(id);
      orderedCandidates.push(id);
    }
  }
  if (orderedCandidates.length === 0) return [];

  const topDragged: string[] = [];
  const topDraggedSet = new Set<string>();
  for (const id of orderedCandidates) {
    const visited = new Set<string>([id]);
    let cursor = getOwnValue(doc.nodes, id)?.parentId ?? null;
    let covered = false;
    while (cursor !== null && !visited.has(cursor)) {
      if (candidateSet.has(cursor)) {
        covered = true;
        break;
      }
      visited.add(cursor);
      cursor = getOwnValue(doc.nodes, cursor)?.parentId ?? null;
    }
    if (!covered) {
      topDragged.push(id);
      topDraggedSet.add(id);
    }
  }

  if (collectForbiddenSubtreeIds(doc, topDraggedSet).has(match.newParentId)) {
    return [];
  }

  const simChildren = nextParent.childIds.filter((id) =>
    hasOwnKey(doc.nodes, id),
  );
  const remaining = simChildren.filter((id) => !topDraggedSet.has(id));
  const clampedTarget = Math.max(
    0,
    Math.min(Math.trunc(match.index), remaining.length),
  );
  const anchorId = remaining[clampedTarget];

  const operations: MindPatchOperation<TMeta>[] = [];
  for (const id of topDragged) {
    const existingIdx = simChildren.indexOf(id);
    if (existingIdx !== -1) simChildren.splice(existingIdx, 1);
    const anchorPos =
      anchorId === undefined
        ? simChildren.length
        : simChildren.indexOf(anchorId);
    const insertAt = anchorPos < 0 ? simChildren.length : anchorPos;
    simChildren.splice(insertAt, 0, id);
    operations.push({
      type: "move_node",
      id,
      newParentId: match.newParentId,
      index: insertAt,
    });
  }
  return operations;
}
