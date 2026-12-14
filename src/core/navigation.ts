import type { MindMapDocument } from "./types";
import { getOwnValue, hasOwnKey } from "./clone";

export type NavigationDirection = "up" | "down" | "left" | "right";

export type BranchDirection = "left" | "right";

export interface NavigationOptions {
  mode?: "spatial" | "outline";
  resolveBranchDirection?: (nodeId: string) => BranchDirection;
}

export function isNodeVisible<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  nodeId: string,
): boolean {
  const target = getOwnValue(doc.nodes, nodeId);
  if (!target) return false;
  if (nodeId === doc.rootId) return true;

  const visited = new Set<string>([nodeId]);
  let childId = nodeId;
  let parentId = target.parentId;

  while (parentId !== null) {
    if (visited.has(parentId)) return false;
    visited.add(parentId);
    const parent = getOwnValue(doc.nodes, parentId);
    if (!parent || parent.collapsed || !parent.childIds.includes(childId)) {
      return false;
    }
    if (parentId === doc.rootId) return true;
    childId = parentId;
    parentId = parent.parentId;
  }

  return false;
}

export function findParentId<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  nodeId: string,
): string | null {
  const node = getOwnValue(doc.nodes, nodeId);
  if (!node || nodeId === doc.rootId || !node.parentId) return null;
  return hasOwnKey(doc.nodes, node.parentId) ? node.parentId : null;
}

export function findFirstVisibleChildId<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  nodeId: string,
): string | null {
  if (!isNodeVisible(doc, nodeId)) return null;
  const node = getOwnValue(doc.nodes, nodeId);
  if (!node || node.collapsed || node.childIds.length === 0) return null;
  for (const childId of node.childIds) {
    if (hasOwnKey(doc.nodes, childId)) return childId;
  }
  return null;
}

function findSiblingByOffset<TMeta>(
  doc: MindMapDocument<TMeta>,
  nodeId: string,
  offset: -1 | 1,
  predicate?: (siblingId: string) => boolean,
): string | null {
  const node = getOwnValue(doc.nodes, nodeId);
  if (!node || nodeId === doc.rootId || !node.parentId) return null;
  const parent = getOwnValue(doc.nodes, node.parentId);
  if (!parent) return null;
  const siblings = parent.childIds.filter(
    (id) => hasOwnKey(doc.nodes, id) && (!predicate || predicate(id)),
  );
  const index = siblings.indexOf(nodeId);
  if (index === -1) return null;
  return siblings[index + offset] ?? null;
}

export function findPreviousSiblingId<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  nodeId: string,
): string | null {
  return findSiblingByOffset(doc, nodeId, -1);
}

export function findNextSiblingId<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  nodeId: string,
): string | null {
  return findSiblingByOffset(doc, nodeId, 1);
}

export function collectVisibleOutlineIds<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
): string[] {
  const ordered: string[] = [];
  const visited = new Set<string>();

  function walk(id: string): void {
    if (visited.has(id)) return;
    const node = getOwnValue(doc.nodes, id);
    if (!node) return;
    visited.add(id);
    ordered.push(id);
    if (node.collapsed) return;
    for (const childId of node.childIds) {
      walk(childId);
    }
  }

  walk(doc.rootId);
  return ordered;
}

export function findAdjacentOutlineId<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  nodeId: string,
  offset: -1 | 1,
): string | null {
  const ordered = collectVisibleOutlineIds(doc);
  const index = ordered.indexOf(nodeId);
  if (index === -1) return null;
  return ordered[index + offset] ?? null;
}

export function navigateMindMap<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  currentId: string,
  direction: NavigationDirection,
  options: NavigationOptions = {},
): string | null {
  if (!isNodeVisible(doc, currentId)) return null;

  if (options.mode === "outline") {
    if (direction === "up") return findAdjacentOutlineId(doc, currentId, -1);
    if (direction === "down") return findAdjacentOutlineId(doc, currentId, 1);
    if (direction === "left") return findParentId(doc, currentId);
    return findFirstVisibleChildId(doc, currentId);
  }

  const resolveSide = options.resolveBranchDirection;
  if (!resolveSide) {
    if (direction === "left") return findParentId(doc, currentId);
    if (direction === "right") return findFirstVisibleChildId(doc, currentId);
    if (direction === "up") return findPreviousSiblingId(doc, currentId);
    return findNextSiblingId(doc, currentId);
  }

  if (currentId === doc.rootId) {
    if (direction === "up" || direction === "down") return null;
    const root = getOwnValue(doc.nodes, doc.rootId);
    if (!root || root.collapsed) return null;
    for (const childId of root.childIds) {
      if (hasOwnKey(doc.nodes, childId) && resolveSide(childId) === direction) {
        return childId;
      }
    }
    return null;
  }

  const side = resolveSide(currentId);
  const outward: NavigationDirection = side === "left" ? "left" : "right";
  const inward: NavigationDirection = side === "left" ? "right" : "left";

  if (direction === inward) return findParentId(doc, currentId);
  if (direction === outward) return findFirstVisibleChildId(doc, currentId);

  const node = getOwnValue(doc.nodes, currentId);
  const offset = direction === "up" ? -1 : 1;
  if (node?.parentId === doc.rootId) {
    return findSiblingByOffset(
      doc,
      currentId,
      offset,
      (siblingId) => resolveSide(siblingId) === side,
    );
  }
  return findSiblingByOffset(doc, currentId, offset);
}
