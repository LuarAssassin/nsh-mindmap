import type { MindPatchResult, NavigationDirection } from "../core";
import type { ControllerStateStore } from "./state";
import type { ControllerTransactions } from "./transactions";
import type { MindMapController } from "./types";
import { batch as runBatch, untracked } from "nsh";
import {
  isNodeVisible,
  navigateMindMap,
  resolveLayoutBranchDirection,
} from "../core";
import { getDocNode } from "./selection";

type SelectionCommandSlice<TMeta> = Pick<
  MindMapController<TMeta>,
  | "select"
  | "selectMany"
  | "toggleSelection"
  | "selectAllVisible"
  | "startEditing"
  | "setEditingDraft"
  | "commitEditing"
  | "cancelEditing"
  | "navigate"
>;

export function createSelectionCommands<TMeta = Record<string, unknown>>(
  s: ControllerStateStore<TMeta>,
  tx: ControllerTransactions<TMeta>,
): SelectionCommandSlice<TMeta> {
  function closeEditingIfFocusLeft(nextSelected: readonly string[]): void {
    const activeEdit = untracked(() => s.editingSignal());
    if (!activeEdit) return;
    if (nextSelected.length !== 1 || nextSelected[0] !== activeEdit.nodeId) {
      s.editingSignal.set(null);
    }
  }

  return {
    select(nodeId) {
      const doc = untracked(() => s.docSignal());
      if (nodeId === undefined) {
        runBatch(() => {
          s.clearDragState();
          s.editingSignal.set(null);
          s.selectedIdsSignal.set([]);
        });
        return;
      }
      if (!isNodeVisible(doc, nodeId)) return;
      runBatch(() => {
        s.clearDragState();
        closeEditingIfFocusLeft([nodeId]);
        s.selectedIdsSignal.set([nodeId]);
      });
    },

    selectMany(nodeIds) {
      const doc = untracked(() => s.docSignal());
      const unique: string[] = [];
      const seen = new Set<string>();
      for (const id of nodeIds) {
        if (!seen.has(id) && isNodeVisible(doc, id)) {
          seen.add(id);
          unique.push(id);
        }
      }
      runBatch(() => {
        s.clearDragState();
        closeEditingIfFocusLeft(unique);
        s.selectedIdsSignal.set(unique);
      });
    },

    toggleSelection(nodeId) {
      const doc = untracked(() => s.docSignal());
      if (!isNodeVisible(doc, nodeId)) return;
      const current = untracked(() => s.selectedIdsSignal());
      const next = current.includes(nodeId)
        ? current.filter((id) => id !== nodeId)
        : [...current, nodeId];
      runBatch(() => {
        s.clearDragState();
        closeEditingIfFocusLeft(next);
        s.selectedIdsSignal.set(next);
      });
    },

    selectAllVisible() {
      const visibleIds = untracked(() => s.outlineRows()).map((row) => row.id);
      runBatch(() => {
        s.clearDragState();
        closeEditingIfFocusLeft(visibleIds);
        s.selectedIdsSignal.set(visibleIds);
      });
      return visibleIds;
    },

    startEditing(targetNodeId, surface) {
      const doc = untracked(() => s.docSignal());
      const id = targetNodeId ?? untracked(() => s.selectedId());
      if (!id || !isNodeVisible(doc, id)) return false;
      const node = getDocNode(doc, id);
      if (!node) return false;
      runBatch(() => {
        s.clearDragState();
        s.selectedIdsSignal.set([id]);
        s.editingSignal.set({
          nodeId: id,
          draftTitle: node.title,
          ...(surface !== undefined ? { surface } : {}),
        });
      });
      return true;
    },

    setEditingDraft(draftTitle) {
      const current = untracked(() => s.editingSignal());
      if (!current) return;
      s.editingSignal.set({ ...current, draftTitle });
    },

    commitEditing(): MindPatchResult<TMeta> | null {
      const current = untracked(() => s.editingSignal());
      if (!current) return null;
      const doc = untracked(() => s.docSignal());
      const node = getDocNode(doc, current.nodeId);
      if (!node || node.title === current.draftTitle) {
        s.editingSignal.set(null);
        return null;
      }
      return runBatch(() => {
        s.editingSignal.set(null);
        return tx.applyBatch({
          batchId: s.nextHumanBatchId("edit"),
          mapId: doc.id,
          actor: "human",
          reason: "edit-node-title",
          createdAt: s.clock(),
          operations: [
            {
              type: "update_node",
              id: current.nodeId,
              title: current.draftTitle,
            },
          ],
        });
      });
    },

    cancelEditing() {
      s.editingSignal.set(null);
    },

    navigate(direction: NavigationDirection, mode = "spatial") {
      const doc = untracked(() => s.docSignal());
      const current = untracked(() => s.selectedId()) ?? doc.rootId;
      const resolveSide =
        mode === "spatial"
          ? (() => {
              const currentLayout = untracked(() => s.layout());
              return (id: string) =>
                resolveLayoutBranchDirection(currentLayout, id);
            })()
          : undefined;
      const nextId = navigateMindMap(doc, current, direction, {
        mode,
        resolveBranchDirection: resolveSide,
      });
      if (nextId) {
        runBatch(() => {
          s.clearDragState();
          closeEditingIfFocusLeft([nextId]);
          s.selectedIdsSignal.set([nextId]);
        });
      }
      return nextId;
    },
  };
}
