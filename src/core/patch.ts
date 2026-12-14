import type {
  MindMapDocument,
  MindNode,
  MindPatchBatch,
  MindPatchOperation,
  MindPatchRejection,
  MindPatchResult,
} from "./types";
import { cloneValue, getOwnValue, hasOwnKey } from "./clone";

type UpdateNodeOperation<TMeta> = Extract<
  MindPatchOperation<TMeta>,
  { type: "update_node" }
>;

export function createMindMap<TMeta = Record<string, unknown>>(
  id: string,
  title: string,
  now = new Date().toISOString(),
): MindMapDocument<TMeta> {
  const rootId = `${id}-root`;
  return {
    id,
    title,
    rootId,
    nodes: {
      [rootId]: {
        id: rootId,
        parentId: null,
        title,
        badges: [],
        childIds: [],
        collapsed: false,
        humanEdited: false,
        locked: false,
        createdAt: now,
        updatedAt: now,
      },
    },
    createdAt: now,
    updatedAt: now,
  };
}

function isDescendant<TMeta>(
  nodes: Record<string, MindNode<TMeta>>,
  ancestorId: string,
  candidateId: string,
): boolean {
  const visited = new Set<string>();
  let current: string | null = candidateId;
  while (current && !visited.has(current)) {
    if (current === ancestorId) return true;
    visited.add(current);
    current = getOwnValue(nodes, current)?.parentId ?? null;
  }
  return false;
}

function hasLockedInSubtree<TMeta>(
  nodes: Record<string, MindNode<TMeta>>,
  targetId: string,
  visited = new Set<string>(),
): boolean {
  if (visited.has(targetId)) return false;
  visited.add(targetId);
  const node = getOwnValue(nodes, targetId);
  if (!node) return false;
  if (node.locked) return true;
  return node.childIds.some((id) => hasLockedInSubtree(nodes, id, visited));
}

function toCreateNodePayload<TMeta>(
  node: MindNode<TMeta>,
): Omit<MindNode<TMeta>, "childIds" | "createdAt" | "updatedAt"> {
  return {
    id: node.id,
    parentId: node.parentId,
    title: node.title,
    ...(node.summary !== undefined ? { summary: node.summary } : {}),
    badges: node.badges.map((badge) => ({ ...badge })),
    ...(node.meta !== undefined ? { meta: cloneValue(node.meta) } : {}),
    collapsed: node.collapsed,
    humanEdited: node.humanEdited,
    locked: node.locked,
  };
}

function collectRecreateSubtreeOps<TMeta>(
  nodes: Record<string, MindNode<TMeta>>,
  targetId: string,
  insertIndex: number | undefined,
  out: MindPatchOperation<TMeta>[],
  visited = new Set<string>(),
): void {
  if (visited.has(targetId)) return;
  visited.add(targetId);
  const node = getOwnValue(nodes, targetId);
  if (!node) return;
  out.push({
    type: "create_node",
    node: toCreateNodePayload(node),
    ...(insertIndex !== undefined ? { index: insertIndex } : {}),
  });
  let childIndex = 0;
  for (const childId of node.childIds) {
    if (!hasOwnKey(nodes, childId)) continue;
    collectRecreateSubtreeOps(nodes, childId, childIndex, out, visited);
    childIndex += 1;
  }
}

function removeSubtree<TMeta>(
  nodes: Record<string, MindNode<TMeta>>,
  targetId: string,
  visited = new Set<string>(),
): void {
  if (visited.has(targetId)) return;
  visited.add(targetId);
  const node = getOwnValue(nodes, targetId);
  if (!node) return;
  const childIds = [...node.childIds];
  delete nodes[targetId];
  for (const childId of childIds) removeSubtree(nodes, childId, visited);
}

export function applyMindPatchBatch<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
  batch: MindPatchBatch<TMeta>,
): MindPatchResult<TMeta> {
  const nodes: Record<string, MindNode<TMeta>> = {};
  for (const [id, node] of Object.entries(doc.nodes)) {
    nodes[id] = {
      ...node,
      badges: node.badges.map((badge) => ({ ...badge })),
      ...(node.meta !== undefined ? { meta: cloneValue(node.meta) } : {}),
      childIds: [...node.childIds],
    };
  }

  const rejections: MindPatchRejection[] = [];
  const inverseSteps: MindPatchOperation<TMeta>[][] = [];
  let appliedCount = 0;
  const now = batch.createdAt;
  const reject = (
    operationIndex: number,
    nodeId: string,
    reason: MindPatchRejection["reason"],
  ): void => {
    rejections.push({ operationIndex, nodeId, reason });
  };

  batch.operations.forEach((op, index) => {
    if (op.type === "create_node") {
      const parentId = op.node.parentId;
      const parent = parentId ? getOwnValue(nodes, parentId) : undefined;
      if (!parent || hasOwnKey(nodes, op.node.id)) {
        reject(index, op.node.id, "missing-node");
        return;
      }
      nodes[op.node.id] = {
        ...toCreateNodePayload({
          ...op.node,
          childIds: [],
          createdAt: now,
          updatedAt: now,
        }),
        childIds: [],
        createdAt: now,
        updatedAt: now,
      };
      const insertAt =
        op.index === undefined
          ? parent.childIds.length
          : Math.max(0, Math.min(Math.trunc(op.index), parent.childIds.length));
      parent.childIds.splice(insertAt, 0, op.node.id);
      parent.updatedAt = now;
      inverseSteps.push([{ type: "delete_node", id: op.node.id }]);
      appliedCount += 1;
      return;
    }

    const target = getOwnValue(nodes, op.id);
    if (!target) {
      reject(index, op.id, "missing-node");
      return;
    }

    if (op.type === "update_node") {
      if (
        batch.actor === "agent" &&
        target.locked &&
        (op.title !== undefined || op.summary !== undefined)
      ) {
        reject(index, op.id, "locked-by-human");
        return;
      }
      const inverseOp: UpdateNodeOperation<TMeta> = {
        type: "update_node",
        id: op.id,
        humanEdited: target.humanEdited,
      };
      if (op.title !== undefined) {
        inverseOp.title = target.title;
        target.title = op.title;
      }
      if (op.summary !== undefined) {
        inverseOp.summary = target.summary ?? null;
        if (op.summary === null) delete target.summary;
        else target.summary = op.summary;
      }
      if (op.badges !== undefined) {
        inverseOp.badges = target.badges.map((badge) => ({ ...badge }));
        target.badges = op.badges.map((badge) => ({ ...badge }));
      }
      if (op.meta !== undefined) {
        inverseOp.meta =
          target.meta === undefined ? null : cloneValue(target.meta);
        if (op.meta === null) delete target.meta;
        else target.meta = cloneValue(op.meta);
      }
      if (batch.actor === "human") {
        target.humanEdited = op.humanEdited ?? true;
      }
      inverseSteps.push([inverseOp]);
      target.updatedAt = now;
      appliedCount += 1;
      return;
    }

    if (op.type === "move_node") {
      if (op.id === doc.rootId || target.parentId === null) {
        reject(index, op.id, "root-protected");
        return;
      }
      if (batch.actor === "agent" && hasLockedInSubtree(nodes, op.id)) {
        reject(index, op.id, "locked-by-human");
        return;
      }
      const nextParent = getOwnValue(nodes, op.newParentId);
      if (!nextParent) {
        reject(index, op.id, "missing-node");
        return;
      }
      if (isDescendant(nodes, op.id, op.newParentId)) {
        reject(index, op.id, "cycle");
        return;
      }
      const oldParentId = target.parentId;
      const prevParent = getOwnValue(nodes, oldParentId);
      const oldIndex = prevParent ? prevParent.childIds.indexOf(op.id) : -1;
      inverseSteps.push([
        {
          type: "move_node",
          id: op.id,
          newParentId: oldParentId,
          ...(oldIndex >= 0 ? { index: oldIndex } : {}),
          humanEdited: target.humanEdited,
        },
      ]);
      if (prevParent) {
        prevParent.childIds = prevParent.childIds.filter((id) => id !== op.id);
        prevParent.updatedAt = now;
      }
      const insertAt =
        op.index === undefined
          ? nextParent.childIds.length
          : Math.max(
              0,
              Math.min(Math.trunc(op.index), nextParent.childIds.length),
            );
      nextParent.childIds.splice(insertAt, 0, op.id);
      nextParent.updatedAt = now;
      target.parentId = op.newParentId;
      if (batch.actor === "human") {
        target.humanEdited = op.humanEdited ?? true;
      }
      target.updatedAt = now;
      appliedCount += 1;
      return;
    }

    if (op.type === "delete_node") {
      if (op.id === doc.rootId || target.parentId === null) {
        reject(index, op.id, "root-protected");
        return;
      }
      if (batch.actor === "agent" && hasLockedInSubtree(nodes, op.id)) {
        reject(index, op.id, "locked-by-human");
        return;
      }
      const prevParent = getOwnValue(nodes, target.parentId);
      const oldIndex = prevParent ? prevParent.childIds.indexOf(op.id) : -1;
      const recreateOps: MindPatchOperation<TMeta>[] = [];
      collectRecreateSubtreeOps(
        nodes,
        op.id,
        oldIndex >= 0 ? oldIndex : undefined,
        recreateOps,
      );
      inverseSteps.push(recreateOps);
      if (prevParent) {
        prevParent.childIds = prevParent.childIds.filter((id) => id !== op.id);
        prevParent.updatedAt = now;
      }
      removeSubtree(nodes, op.id);
      appliedCount += 1;
      return;
    }

    if (op.type === "set_collapsed") {
      inverseSteps.push([
        { type: "set_collapsed", id: op.id, collapsed: target.collapsed },
      ]);
      target.collapsed = op.collapsed;
      target.updatedAt = now;
      appliedCount += 1;
      return;
    }

    if (op.type === "lock_node") {
      if (batch.actor === "agent") {
        reject(index, op.id, "locked-by-human");
        return;
      }
      inverseSteps.push([
        { type: "lock_node", id: op.id, locked: target.locked },
      ]);
      target.locked = op.locked;
      target.updatedAt = now;
      appliedCount += 1;
    }
  });

  const rootTitle = getOwnValue(nodes, doc.rootId)?.title ?? doc.title;
  return {
    document: {
      ...doc,
      title: rootTitle,
      nodes,
      updatedAt: appliedCount > 0 ? now : doc.updatedAt,
    },
    appliedCount,
    rejections,
    inverseBatch: {
      batchId: `${batch.batchId}:inverse`,
      mapId: doc.id,
      actor: "human",
      reason: `undo:${batch.reason}`,
      ...(batch.sourceIds !== undefined
        ? { sourceIds: [...batch.sourceIds] }
        : {}),
      operations: [...inverseSteps].reverse().flat(),
      createdAt: now,
    },
  };
}
