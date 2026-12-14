import type {
  DropHitTestOptions,
  DropTargetMatch,
  MindMapDocument,
  MindPatchOperation,
  MindPatchResult,
  WorldPoint,
} from "../core";
import type { ControllerStateStore } from "./state";
import type { ControllerTransactions } from "./transactions";
import type { MindMapController } from "./types";
import { batch as runBatch, untracked } from "nsh";
import {
  buildDropMoveOperations,
  hitTestDropTarget,
  isNodeVisible,
} from "../core";
import {
  getDocNode,
  hasDocNode,
  orderNodeIdsByTreePreOrder,
  sameReferenceList,
} from "./selection";

type DragCommandSlice<TMeta> = Pick<
  MindMapController<TMeta>,
  "startDrag" | "updateDragPreview" | "commitDrop" | "cancelDrag" | "dropNodes"
>;

function isNoOpMoveSequence<TMeta>(
  doc: MindMapDocument<TMeta>,
  moveOps: readonly MindPatchOperation<TMeta>[],
  newParentId: string,
  willExpandParent: boolean,
): boolean {
  if (willExpandParent || moveOps.length === 0) return false;
  const nextParent = getDocNode(doc, newParentId);
  if (!nextParent) return true;

  for (const op of moveOps) {
    if (op.type !== "move_node") return false;
    if (getDocNode(doc, op.id)?.parentId !== newParentId) {
      return false;
    }
  }

  const simulated = nextParent.childIds.filter((id) => hasDocNode(doc, id));
  const baseline = [...simulated];
  for (const op of moveOps) {
    if (op.type !== "move_node") return false;
    const prevIdx = simulated.indexOf(op.id);
    if (prevIdx !== -1) simulated.splice(prevIdx, 1);
    const insertAt =
      op.index === undefined
        ? simulated.length
        : Math.max(0, Math.min(Math.trunc(op.index), simulated.length));
    simulated.splice(insertAt, 0, op.id);
  }
  return sameReferenceList(baseline, simulated);
}

export function createDragCommands<TMeta = Record<string, unknown>>(
  s: ControllerStateStore<TMeta>,
  tx: ControllerTransactions<TMeta>,
  commitActiveEdit: () => MindPatchResult<TMeta> | null,
): DragCommandSlice<TMeta> {
  function dropNodes(
    draggedIds: Iterable<string>,
    match: DropTargetMatch,
  ): MindPatchResult<TMeta> | null {
    commitActiveEdit();
    const doc = untracked(() => s.docSignal());
    const nextParent = getDocNode(doc, match.newParentId);
    if (!nextParent) {
      s.clearDragState();
      return null;
    }

    const rawDragged: string[] = [];
    const seen = new Set<string>();
    for (const id of draggedIds) {
      if (id !== doc.rootId && hasDocNode(doc, id) && !seen.has(id)) {
        seen.add(id);
        rawDragged.push(id);
      }
    }

    const moveOps = buildDropMoveOperations(doc, rawDragged, match);
    if (moveOps.length === 0) {
      s.clearDragState();
      return null;
    }

    const willExpandParent = Boolean(nextParent.collapsed);
    if (isNoOpMoveSequence(doc, moveOps, match.newParentId, willExpandParent)) {
      s.clearDragState();
      return null;
    }

    const operations: MindPatchOperation<TMeta>[] = willExpandParent
      ? [
          {
            type: "set_collapsed",
            id: match.newParentId,
            collapsed: false,
          },
          ...moveOps,
        ]
      : moveOps;

    const currentSelected = untracked(() => s.selectedIdsSignal()).filter(
      (id) => seen.has(id),
    );
    const selectAfterDrop =
      currentSelected.length === seen.size ? currentSelected : rawDragged;

    return tx.applyBatch(
      {
        batchId: s.nextHumanBatchId("drop"),
        mapId: doc.id,
        actor: "human",
        reason: "drop-nodes",
        createdAt: s.clock(),
        operations,
      },
      {
        anchorNodeId: match.targetId,
        selectIds: selectAfterDrop,
      },
    );
  }

  return {
    startDrag(leadNodeId: string): readonly string[] {
      const initialDoc = untracked(() => s.docSignal());
      if (
        leadNodeId === initialDoc.rootId ||
        !isNodeVisible(initialDoc, leadNodeId)
      ) {
        s.clearDragState();
        return [];
      }
      commitActiveEdit();
      const doc = untracked(() => s.docSignal());
      if (leadNodeId === doc.rootId || !isNodeVisible(doc, leadNodeId)) {
        s.clearDragState();
        return [];
      }

      const currentSelected = untracked(() => s.selectedIdsSignal());
      const useSelectionGroup = currentSelected.includes(leadNodeId);
      const orderedDragged = useSelectionGroup
        ? orderNodeIdsByTreePreOrder(doc, currentSelected, {
            excludeRoot: true,
            visibleOnly: true,
          })
        : [leadNodeId];

      if (orderedDragged.length === 0) {
        s.clearDragState();
        return [];
      }

      const nextSelected = useSelectionGroup
        ? currentSelected.filter(
            (id) => id !== doc.rootId && isNodeVisible(doc, id),
          )
        : [leadNodeId];

      runBatch(() => {
        s.selectedIdsSignal.set(nextSelected);
        s.draggingIdsSignal.set(orderedDragged);
        s.dropPreviewSignal.set(null);
      });
      return orderedDragged;
    },

    updateDragPreview(
      worldPoint: WorldPoint,
      options?: DropHitTestOptions,
    ): DropTargetMatch | null {
      const dragged = untracked(() => s.draggingIdsSignal());
      if (dragged.length === 0) {
        if (untracked(() => s.dropPreviewSignal()) !== null) {
          s.dropPreviewSignal.set(null);
        }
        return null;
      }
      const match = hitTestDropTarget(
        untracked(() => s.docSignal()),
        untracked(() => s.layout()),
        worldPoint,
        dragged,
        options,
      );
      s.dropPreviewSignal.set(match);
      return match;
    },

    commitDrop(): MindPatchResult<TMeta> | null {
      const dragged = untracked(() => s.draggingIdsSignal());
      const match = untracked(() => s.dropPreviewSignal());
      if (dragged.length === 0 || !match) {
        s.clearDragState();
        return null;
      }
      return dropNodes(dragged, match);
    },

    cancelDrag(): void {
      s.clearDragState();
    },

    dropNodes,
  };
}
