import type {
  MindMapDocument,
  MindNode,
  MindPatchBatch,
  MindPatchRejection,
  NodeSize,
} from "../core";
import type { MindMapOutlineItem } from "./types";
import { isNodeVisible } from "../core";

export function hasDocNode<TMeta>(
  doc: MindMapDocument<TMeta>,
  nodeId: string,
): boolean {
  return Object.hasOwn(doc.nodes, nodeId);
}

export function getDocNode<TMeta>(
  doc: MindMapDocument<TMeta>,
  nodeId: string,
): MindNode<TMeta> | undefined {
  return Object.hasOwn(doc.nodes, nodeId) ? doc.nodes[nodeId] : undefined;
}

function findNearestVisibleAncestor<TMeta>(
  sourceDoc: MindMapDocument<TMeta>,
  targetDoc: MindMapDocument<TMeta>,
  startParentId: string | null,
): string | null {
  const visited = new Set<string>();
  let cursor = startParentId;
  while (cursor !== null && !visited.has(cursor)) {
    visited.add(cursor);
    if (isNodeVisible(targetDoc, cursor)) {
      return cursor;
    }
    const nextParent =
      getDocNode(targetDoc, cursor)?.parentId ??
      getDocNode(sourceDoc, cursor)?.parentId ??
      null;
    cursor = nextParent;
  }
  return isNodeVisible(targetDoc, targetDoc.rootId) ? targetDoc.rootId : null;
}

function recoverDeletedSelection<TMeta>(
  prevDoc: MindMapDocument<TMeta>,
  nextDoc: MindMapDocument<TMeta>,
  deletedId: string,
): string | null {
  let topDeletedId = deletedId;
  let topDeletedNode = getDocNode(prevDoc, topDeletedId);
  const visited = new Set<string>([topDeletedId]);

  while (
    topDeletedNode?.parentId &&
    !visited.has(topDeletedNode.parentId) &&
    !hasDocNode(nextDoc, topDeletedNode.parentId)
  ) {
    visited.add(topDeletedNode.parentId);
    topDeletedId = topDeletedNode.parentId;
    topDeletedNode = getDocNode(prevDoc, topDeletedId);
  }

  if (!topDeletedNode || !topDeletedNode.parentId) {
    return isNodeVisible(nextDoc, nextDoc.rootId) ? nextDoc.rootId : null;
  }
  const prevParent = getDocNode(prevDoc, topDeletedNode.parentId);
  if (prevParent) {
    const idx = prevParent.childIds.indexOf(topDeletedId);
    if (idx !== -1) {
      for (let i = idx + 1; i < prevParent.childIds.length; i += 1) {
        const candidate = prevParent.childIds[i];
        if (candidate && isNodeVisible(nextDoc, candidate)) {
          return candidate;
        }
      }
      for (let i = idx - 1; i >= 0; i -= 1) {
        const candidate = prevParent.childIds[i];
        if (candidate && isNodeVisible(nextDoc, candidate)) {
          return candidate;
        }
      }
    }
  }
  return findNearestVisibleAncestor(prevDoc, nextDoc, topDeletedNode.parentId);
}

export function reconcileSelection<TMeta>(
  prevDoc: MindMapDocument<TMeta>,
  nextDoc: MindMapDocument<TMeta>,
  selectedIds: readonly string[],
): string[] {
  if (selectedIds.length === 0) return [];
  const nextSelection: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (id: string | null): void => {
    if (!id || seen.has(id) || !isNodeVisible(nextDoc, id)) return;
    seen.add(id);
    nextSelection.push(id);
  };

  for (const id of selectedIds) {
    if (isNodeVisible(nextDoc, id)) {
      pushUnique(id);
      continue;
    }
    const existing = getDocNode(nextDoc, id);
    if (existing) {
      pushUnique(
        findNearestVisibleAncestor(nextDoc, nextDoc, existing.parentId),
      );
    }
  }

  if (nextSelection.length > 0) {
    return nextSelection;
  }

  const primaryDeletedId = selectedIds[selectedIds.length - 1];
  if (primaryDeletedId) {
    pushUnique(recoverDeletedSelection(prevDoc, nextDoc, primaryDeletedId));
  }

  if (nextSelection.length === 0 && isNodeVisible(nextDoc, nextDoc.rootId)) {
    return [nextDoc.rootId];
  }
  return nextSelection;
}

export function orderNodeIdsByTreePreOrder<TMeta>(
  doc: MindMapDocument<TMeta>,
  candidateIds: Iterable<string>,
  options: { excludeRoot?: boolean; visibleOnly?: boolean } = {},
): string[] {
  const excludeRoot = options.excludeRoot ?? false;
  const visibleOnly = options.visibleOnly ?? false;
  const targetSet = new Set<string>();
  for (const id of candidateIds) {
    if (excludeRoot && id === doc.rootId) continue;
    if (hasDocNode(doc, id)) {
      targetSet.add(id);
    }
  }
  if (targetSet.size === 0) return [];

  const ordered: string[] = [];
  const visited = new Set<string>();
  function walk(id: string): void {
    if (visited.has(id)) return;
    const node = getDocNode(doc, id);
    if (!node) return;
    visited.add(id);
    if (targetSet.has(id)) {
      ordered.push(id);
    }
    if (visibleOnly && node.collapsed) return;
    for (const childId of node.childIds) {
      walk(childId);
    }
  }

  walk(doc.rootId);
  return ordered;
}

export function pruneTopLevelTargetIds<TMeta>(
  doc: MindMapDocument<TMeta>,
  candidateIds: Iterable<string>,
  options: { excludeRoot?: boolean; visibleOnly?: boolean } = {},
): string[] {
  const ordered = orderNodeIdsByTreePreOrder(doc, candidateIds, options);
  if (ordered.length <= 1) return ordered;
  const validSet = new Set<string>(ordered);
  const pruned: string[] = [];

  for (const id of ordered) {
    const visited = new Set<string>([id]);
    let cursor = getDocNode(doc, id)?.parentId ?? null;
    let coveredByAncestor = false;
    while (cursor !== null && !visited.has(cursor)) {
      if (validSet.has(cursor)) {
        coveredByAncestor = true;
        break;
      }
      visited.add(cursor);
      cursor = getDocNode(doc, cursor)?.parentId ?? null;
    }
    if (!coveredByAncestor) {
      pruned.push(id);
    }
  }
  return pruned;
}

export function pruneTopLevelDeletableIds<TMeta>(
  doc: MindMapDocument<TMeta>,
  candidateIds: Iterable<string>,
): string[] {
  return pruneTopLevelTargetIds(doc, candidateIds, {
    excludeRoot: true,
    visibleOnly: false,
  });
}

export function pruneMeasuredSizes<TMeta>(
  doc: MindMapDocument<TMeta>,
  measured: ReadonlyMap<string, NodeSize>,
): ReadonlyMap<string, NodeSize> {
  let removed = false;
  for (const key of measured.keys()) {
    if (!hasDocNode(doc, key)) {
      removed = true;
      break;
    }
  }
  if (!removed) return measured;
  const next = new Map<string, NodeSize>();
  for (const [key, size] of measured.entries()) {
    if (hasDocNode(doc, key)) {
      next.set(key, size);
    }
  }
  return next;
}

export function collectAppliedAgentNodeIds<TMeta>(
  batch: MindPatchBatch<TMeta>,
  nextDoc: MindMapDocument<TMeta>,
  rejections: readonly MindPatchRejection[],
): Set<string> {
  const rejectedIndices = new Set<number>(
    rejections.map((item) => item.operationIndex),
  );
  const touched = new Set<string>();
  batch.operations.forEach((op, index) => {
    if (rejectedIndices.has(index)) return;
    if (op.type === "create_node") {
      if (hasDocNode(nextDoc, op.node.id)) touched.add(op.node.id);
      return;
    }
    if (op.type === "update_node" || op.type === "move_node") {
      if (hasDocNode(nextDoc, op.id)) touched.add(op.id);
    }
  });
  return touched;
}

export function buildOutlineItems<TMeta>(
  doc: MindMapDocument<TMeta>,
): MindMapOutlineItem<TMeta>[] {
  const items: MindMapOutlineItem<TMeta>[] = [];
  const visited = new Set<string>();

  function walk(id: string, depth: number): void {
    if (visited.has(id)) return;
    const node = getDocNode(doc, id);
    if (!node) return;
    visited.add(id);
    items.push({ id, depth, node });
    if (node.collapsed) return;
    for (const childId of node.childIds) {
      walk(childId, depth + 1);
    }
  }

  walk(doc.rootId, 0);
  return items;
}

export function sameReferenceList<T>(
  left: readonly T[],
  right: readonly T[],
): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}
