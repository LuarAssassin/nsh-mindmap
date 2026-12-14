import type { MindMapDocument, MindPatchOperation } from "../core";
import type { ControllerStateStore } from "./state";
import type { ControllerTransactions } from "./transactions";
import type { CreatedNodeOutcome, MindMapController } from "./types";
import { batch as runBatch, untracked } from "nsh";
import { isNodeVisible } from "../core";
import {
  getDocNode,
  orderNodeIdsByTreePreOrder,
  pruneTopLevelDeletableIds,
  pruneTopLevelTargetIds,
} from "./selection";

type NodeCommandSlice<TMeta> = Pick<
  MindMapController<TMeta>,
  | "addChild"
  | "addSibling"
  | "updateNodeTitle"
  | "deleteNodes"
  | "setCollapsed"
  | "toggleCollapse"
  | "setLocked"
  | "toggleLock"
>;

function resolveTargetIdList(
  target: string | Iterable<string> | undefined,
  fallback: readonly string[],
): string[] {
  if (target === undefined) return [...fallback];
  if (typeof target === "string") return [target];
  return Array.from(target);
}

function hasStrictAncestorInSet<TMeta>(
  doc: MindMapDocument<TMeta>,
  nodeId: string,
  ancestorSet: ReadonlySet<string>,
): boolean {
  const visited = new Set<string>([nodeId]);
  let cursor = getDocNode(doc, nodeId)?.parentId ?? null;
  while (cursor !== null && !visited.has(cursor)) {
    if (ancestorSet.has(cursor)) return true;
    visited.add(cursor);
    cursor = getDocNode(doc, cursor)?.parentId ?? null;
  }
  return false;
}

function resolveCollapseAnchor<TMeta>(
  doc: MindMapDocument<TMeta>,
  orderedTargets: readonly string[],
  collapsingIds: ReadonlySet<string>,
  preferredId: string | undefined,
): string | undefined {
  if (orderedTargets.length === 1) return orderedTargets[0];
  if (
    preferredId &&
    isNodeVisible(doc, preferredId) &&
    !hasStrictAncestorInSet(doc, preferredId, collapsingIds)
  ) {
    return preferredId;
  }
  const topTargets = pruneTopLevelTargetIds(doc, orderedTargets);
  for (const id of topTargets) {
    if (
      isNodeVisible(doc, id) &&
      !hasStrictAncestorInSet(doc, id, collapsingIds)
    ) {
      return id;
    }
  }
  return topTargets[0] ?? orderedTargets[0];
}

export function createNodeCommands<TMeta = Record<string, unknown>>(
  s: ControllerStateStore<TMeta>,
  tx: ControllerTransactions<TMeta>,
): NodeCommandSlice<TMeta> {
  return {
    addChild(
      targetParentId?: string,
      title = "",
    ): CreatedNodeOutcome<TMeta> | null {
      const doc = untracked(() => s.docSignal());
      const parentId =
        targetParentId ?? untracked(() => s.selectedId()) ?? doc.rootId;
      const parent = getDocNode(doc, parentId);
      if (!parent || !isNodeVisible(doc, parentId)) return null;
      const newNodeId = s.allocateNodeId(doc);
      const ops: MindPatchOperation<TMeta>[] = [];
      if (parent.collapsed) {
        ops.push({ type: "set_collapsed", id: parentId, collapsed: false });
      }
      ops.push({
        type: "create_node",
        node: {
          id: newNodeId,
          parentId,
          title,
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: false,
        },
      });
      const result = runBatch(() => {
        s.editingSignal.set(null);
        return tx.applyBatch(
          {
            batchId: s.nextHumanBatchId("add-child"),
            mapId: doc.id,
            actor: "human",
            reason: "add-child",
            createdAt: s.clock(),
            operations: ops,
          },
          { anchorNodeId: parentId, selectIds: [newNodeId] },
        );
      });
      if (result.appliedCount === 0) return null;
      return { nodeId: newNodeId, result };
    },

    addSibling(
      targetNodeId?: string,
      title = "",
    ): CreatedNodeOutcome<TMeta> | null {
      const doc = untracked(() => s.docSignal());
      const refId = targetNodeId ?? untracked(() => s.selectedId());
      if (!refId || refId === doc.rootId || !isNodeVisible(doc, refId)) {
        return null;
      }
      const refNode = getDocNode(doc, refId);
      if (!refNode || !refNode.parentId) return null;
      const parent = getDocNode(doc, refNode.parentId);
      if (!parent) return null;
      const siblingIndex = parent.childIds.indexOf(refId);
      const newNodeId = s.allocateNodeId(doc);
      const result = runBatch(() => {
        s.editingSignal.set(null);
        return tx.applyBatch(
          {
            batchId: s.nextHumanBatchId("add-sibling"),
            mapId: doc.id,
            actor: "human",
            reason: "add-sibling",
            createdAt: s.clock(),
            operations: [
              {
                type: "create_node",
                index: siblingIndex >= 0 ? siblingIndex + 1 : undefined,
                node: {
                  id: newNodeId,
                  parentId: refNode.parentId,
                  title,
                  badges: [],
                  collapsed: false,
                  humanEdited: true,
                  locked: false,
                },
              },
            ],
          },
          { anchorNodeId: refId, selectIds: [newNodeId] },
        );
      });
      if (result.appliedCount === 0) return null;
      return { nodeId: newNodeId, result };
    },

    updateNodeTitle(nodeId, title) {
      const doc = untracked(() => s.docSignal());
      const node = getDocNode(doc, nodeId);
      if (!node || node.title === title) return null;
      return tx.applyBatch({
        batchId: s.nextHumanBatchId("rename"),
        mapId: doc.id,
        actor: "human",
        reason: "update-title",
        createdAt: s.clock(),
        operations: [{ type: "update_node", id: nodeId, title }],
      });
    },

    deleteNodes(targetIds) {
      const doc = untracked(() => s.docSignal());
      const deletable = pruneTopLevelDeletableIds(
        doc,
        targetIds ?? untracked(() => s.selectedIdsSignal()),
      );
      if (deletable.length === 0) return null;
      return tx.applyBatch({
        batchId: s.nextHumanBatchId("delete"),
        mapId: doc.id,
        actor: "human",
        reason: "delete-nodes",
        createdAt: s.clock(),
        operations: deletable.map((id) => ({ type: "delete_node", id })),
      });
    },

    setCollapsed(collapsed, targetIds) {
      const doc = untracked(() => s.docSignal());
      const ordered = orderNodeIdsByTreePreOrder(
        doc,
        targetIds ?? untracked(() => s.selectedIdsSignal()),
      );
      const ops: MindPatchOperation<TMeta>[] = [];
      for (const id of ordered) {
        const node = getDocNode(doc, id);
        if (node && node.childIds.length > 0 && node.collapsed !== collapsed) {
          ops.push({ type: "set_collapsed", id, collapsed });
        }
      }
      if (ops.length === 0) return null;
      const collapsingSet = collapsed
        ? new Set(ops.map((op) => (op.type === "set_collapsed" ? op.id : "")))
        : new Set<string>();
      const anchor = resolveCollapseAnchor(
        doc,
        ordered,
        collapsingSet,
        untracked(() => s.selectedId()),
      );
      return tx.applyBatch(
        {
          batchId: s.nextHumanBatchId("collapse"),
          mapId: doc.id,
          actor: "human",
          reason: collapsed ? "collapse-nodes" : "expand-nodes",
          createdAt: s.clock(),
          operations: ops,
        },
        { anchorNodeId: anchor },
      );
    },

    toggleCollapse(target) {
      const doc = untracked(() => s.docSignal());
      const candidates = orderNodeIdsByTreePreOrder(
        doc,
        resolveTargetIdList(
          target,
          untracked(() => s.selectedIdsSignal()),
        ),
      );
      const collapsible = candidates.filter((id) => {
        const node = getDocNode(doc, id);
        return Boolean(node && node.childIds.length > 0);
      });
      if (collapsible.length === 0) return null;
      const shouldCollapse = collapsible.some(
        (id) => !getDocNode(doc, id)?.collapsed,
      );
      const ops: MindPatchOperation<TMeta>[] = collapsible
        .filter((id) => getDocNode(doc, id)?.collapsed !== shouldCollapse)
        .map((id) => ({
          type: "set_collapsed",
          id,
          collapsed: shouldCollapse,
        }));
      if (ops.length === 0) return null;
      const collapsingSet = shouldCollapse
        ? new Set(collapsible)
        : new Set<string>();
      const anchor = resolveCollapseAnchor(
        doc,
        collapsible,
        collapsingSet,
        untracked(() => s.selectedId()),
      );
      return tx.applyBatch(
        {
          batchId: s.nextHumanBatchId("collapse"),
          mapId: doc.id,
          actor: "human",
          reason: "toggle-collapse",
          createdAt: s.clock(),
          operations: ops,
        },
        { anchorNodeId: anchor },
      );
    },

    setLocked(locked, targetIds) {
      const doc = untracked(() => s.docSignal());
      const ordered = orderNodeIdsByTreePreOrder(
        doc,
        targetIds ?? untracked(() => s.selectedIdsSignal()),
      );
      const ops: MindPatchOperation<TMeta>[] = [];
      for (const id of ordered) {
        const node = getDocNode(doc, id);
        if (node && node.locked !== locked) {
          ops.push({ type: "lock_node", id, locked });
        }
      }
      if (ops.length === 0) return null;
      return tx.applyBatch({
        batchId: s.nextHumanBatchId("lock"),
        mapId: doc.id,
        actor: "human",
        reason: locked ? "lock-nodes" : "unlock-nodes",
        createdAt: s.clock(),
        operations: ops,
      });
    },

    toggleLock(target) {
      const doc = untracked(() => s.docSignal());
      const ordered = orderNodeIdsByTreePreOrder(
        doc,
        resolveTargetIdList(
          target,
          untracked(() => s.selectedIdsSignal()),
        ),
      );
      if (ordered.length === 0) return null;
      const shouldLock = ordered.some((id) => !getDocNode(doc, id)?.locked);
      const ops: MindPatchOperation<TMeta>[] = ordered
        .filter((id) => getDocNode(doc, id)?.locked !== shouldLock)
        .map((id) => ({
          type: "lock_node",
          id,
          locked: shouldLock,
        }));
      if (ops.length === 0) return null;
      return tx.applyBatch({
        batchId: s.nextHumanBatchId("lock"),
        mapId: doc.id,
        actor: "human",
        reason: "toggle-lock",
        createdAt: s.clock(),
        operations: ops,
      });
    },
  };
}
