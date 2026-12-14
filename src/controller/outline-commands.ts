import type {
  MindMapDocument,
  MindPatchOperation,
  MindPatchResult,
} from "../core";
import type { ControllerStateStore } from "./state";
import type { ControllerTransactions } from "./transactions";
import type { MindMapController } from "./types";
import { untracked } from "nsh";
import { getDocNode, hasDocNode, pruneTopLevelTargetIds } from "./selection";

type OutlineCommandSlice<TMeta> = Pick<
  MindMapController<TMeta>,
  "canIndent" | "canOutdent" | "indentNodes" | "outdentNodes"
>;

function resolveTargetCandidates(
  target: string | Iterable<string> | undefined,
  readFallback: () => readonly string[],
): string[] {
  if (target === undefined) return [...readFallback()];
  if (typeof target === "string") return [target];
  return Array.from(target);
}

interface OutlinePlanResult<TMeta> {
  operations: MindPatchOperation<TMeta>[];
  movedIds: string[];
  anchorNodeId: string | undefined;
}

function buildIndentOperations<TMeta>(
  doc: MindMapDocument<TMeta>,
  candidateIds: Iterable<string>,
): OutlinePlanResult<TMeta> {
  const topIds = pruneTopLevelTargetIds(doc, candidateIds, {
    excludeRoot: true,
    visibleOnly: true,
  });
  if (topIds.length === 0) {
    return { operations: [], movedIds: [], anchorNodeId: undefined };
  }
  const topSet = new Set<string>(topIds);
  const expandedParents = new Set<string>();
  const operations: MindPatchOperation<TMeta>[] = [];
  const movedIds: string[] = [];
  let anchorNodeId: string | undefined;

  for (const id of topIds) {
    const node = getDocNode(doc, id);
    if (!node || !node.parentId) continue;
    const parent = getDocNode(doc, node.parentId);
    if (!parent) continue;
    const idx = parent.childIds.indexOf(id);
    if (idx <= 0) continue;

    let newParentId: string | null = null;
    for (let k = idx - 1; k >= 0; k -= 1) {
      const siblingId = parent.childIds[k];
      if (siblingId && !topSet.has(siblingId) && hasDocNode(doc, siblingId)) {
        newParentId = siblingId;
        break;
      }
    }
    if (!newParentId) continue;

    const newParent = getDocNode(doc, newParentId);
    if (newParent?.collapsed && !expandedParents.has(newParentId)) {
      expandedParents.add(newParentId);
      operations.push({
        type: "set_collapsed",
        id: newParentId,
        collapsed: false,
      });
    }
    operations.push({
      type: "move_node",
      id,
      newParentId,
    });
    movedIds.push(id);
    if (anchorNodeId === undefined) {
      anchorNodeId = newParentId;
    }
  }

  return { operations, movedIds, anchorNodeId };
}

function buildOutdentOperations<TMeta>(
  doc: MindMapDocument<TMeta>,
  candidateIds: Iterable<string>,
): OutlinePlanResult<TMeta> {
  const topIds = pruneTopLevelTargetIds(doc, candidateIds, {
    excludeRoot: true,
    visibleOnly: true,
  });
  if (topIds.length === 0) {
    return { operations: [], movedIds: [], anchorNodeId: undefined };
  }

  const simChildren = new Map<string, string[]>();
  const lastInsertedForParent = new Map<string, string>();
  const operations: MindPatchOperation<TMeta>[] = [];
  const movedIds: string[] = [];
  let anchorNodeId: string | undefined;

  const getSimList = (ownerId: string): string[] | null => {
    const existing = simChildren.get(ownerId);
    if (existing) return existing;
    const ownerNode = getDocNode(doc, ownerId);
    if (!ownerNode) return null;
    const cloned = [...ownerNode.childIds];
    simChildren.set(ownerId, cloned);
    return cloned;
  };

  for (const id of topIds) {
    const node = getDocNode(doc, id);
    if (!node || !node.parentId) continue;
    const parentId = node.parentId;
    const parent = getDocNode(doc, parentId);
    if (!parent || !parent.parentId) continue;
    const grandParentId = parent.parentId;
    const grandSim = getSimList(grandParentId);
    if (!grandSim) continue;

    const parentSim = getSimList(parentId);
    if (parentSim) {
      const oldIdx = parentSim.indexOf(id);
      if (oldIdx !== -1) {
        parentSim.splice(oldIdx, 1);
      }
    }

    const afterNodeId = lastInsertedForParent.get(parentId) ?? parentId;
    const afterIdx = grandSim.indexOf(afterNodeId);
    const insertAt = afterIdx >= 0 ? afterIdx + 1 : grandSim.length;
    grandSim.splice(insertAt, 0, id);
    lastInsertedForParent.set(parentId, id);

    operations.push({
      type: "move_node",
      id,
      newParentId: grandParentId,
      index: insertAt,
    });
    movedIds.push(id);
    if (anchorNodeId === undefined) {
      anchorNodeId = parentId;
    }
  }

  return { operations, movedIds, anchorNodeId };
}

export function createOutlineCommands<TMeta = Record<string, unknown>>(
  s: ControllerStateStore<TMeta>,
  tx: ControllerTransactions<TMeta>,
  commitActiveEdit: () => MindPatchResult<TMeta> | null,
): OutlineCommandSlice<TMeta> {
  return {
    canIndent(target) {
      const doc = s.docSignal();
      const candidates = resolveTargetCandidates(target, () =>
        s.selectedIdsSignal(),
      );
      return buildIndentOperations(doc, candidates).movedIds.length > 0;
    },

    canOutdent(target) {
      const doc = s.docSignal();
      const candidates = resolveTargetCandidates(target, () =>
        s.selectedIdsSignal(),
      );
      return buildOutdentOperations(doc, candidates).movedIds.length > 0;
    },

    indentNodes(target) {
      const preDoc = untracked(() => s.docSignal());
      const preSelected = untracked(() => s.selectedIdsSignal());
      const preCandidates = resolveTargetCandidates(target, () => preSelected);
      if (buildIndentOperations(preDoc, preCandidates).movedIds.length === 0) {
        return null;
      }

      commitActiveEdit();
      const doc = untracked(() => s.docSignal());
      const currentSelected = untracked(() => s.selectedIdsSignal());
      const candidates = resolveTargetCandidates(target, () => currentSelected);
      const plan = buildIndentOperations(doc, candidates);
      if (plan.operations.length === 0 || plan.movedIds.length === 0) {
        return null;
      }

      const selectAfter =
        target === undefined ? currentSelected : plan.movedIds;

      return tx.applyBatch(
        {
          batchId: s.nextHumanBatchId("indent"),
          mapId: doc.id,
          actor: "human",
          reason: "indent-nodes",
          createdAt: s.clock(),
          operations: plan.operations,
        },
        {
          anchorNodeId: plan.anchorNodeId,
          selectIds: selectAfter,
        },
      );
    },

    outdentNodes(target) {
      const preDoc = untracked(() => s.docSignal());
      const preSelected = untracked(() => s.selectedIdsSignal());
      const preCandidates = resolveTargetCandidates(target, () => preSelected);
      if (buildOutdentOperations(preDoc, preCandidates).movedIds.length === 0) {
        return null;
      }

      commitActiveEdit();
      const doc = untracked(() => s.docSignal());
      const currentSelected = untracked(() => s.selectedIdsSignal());
      const candidates = resolveTargetCandidates(target, () => currentSelected);
      const plan = buildOutdentOperations(doc, candidates);
      if (plan.operations.length === 0 || plan.movedIds.length === 0) {
        return null;
      }

      const selectAfter =
        target === undefined ? currentSelected : plan.movedIds;

      return tx.applyBatch(
        {
          batchId: s.nextHumanBatchId("outdent"),
          mapId: doc.id,
          actor: "human",
          reason: "outdent-nodes",
          createdAt: s.clock(),
          operations: plan.operations,
        },
        {
          anchorNodeId: plan.anchorNodeId,
          selectIds: selectAfter,
        },
      );
    },
  };
}
