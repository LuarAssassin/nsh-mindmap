import type {
  HistoryStepResult,
  MindMapDocument,
  MindPatchBatch,
  MindPatchResult,
} from "../core";
import type { ControllerStateStore } from "./state";
import type { ApplyControllerBatchOptions } from "./types";
import { batch as runBatch, untracked } from "nsh";
import {
  applyMindPatchBatch,
  computeFocusAnchorDelta,
  isNodeVisible,
} from "../core";
import {
  collectAppliedAgentNodeIds,
  hasDocNode,
  pruneMeasuredSizes,
  reconcileSelection,
} from "./selection";

export interface ControllerTransactions<TMeta = Record<string, unknown>> {
  applyBatch: (
    batch: MindPatchBatch<TMeta>,
    options?: ApplyControllerBatchOptions,
  ) => MindPatchResult<TMeta>;
  undo: () => HistoryStepResult<TMeta>;
  redo: () => HistoryStepResult<TMeta>;
  replaceDocument: (nextDocument: MindMapDocument<TMeta>) => void;
  clearAgentHighlights: () => void;
}

export function createControllerTransactions<TMeta = Record<string, unknown>>(
  s: ControllerStateStore<TMeta>,
): ControllerTransactions<TMeta> {
  function filterAliveHighlights(
    doc: MindMapDocument<TMeta>,
    source: ReadonlySet<string>,
  ): Set<string> {
    const kept = new Set<string>();
    for (const id of source) {
      if (hasDocNode(doc, id)) kept.add(id);
    }
    return kept;
  }

  function commitDocumentState(
    prevDoc: MindMapDocument<TMeta>,
    nextDoc: MindMapDocument<TMeta>,
    anchorNodeId?: string | null,
    explicitSelectIds?: readonly string[],
    closeEditing = false,
  ): void {
    const prevLayout = untracked(() => s.layout());
    const nextMeasured = pruneMeasuredSizes(
      nextDoc,
      untracked(() => s.measuredSignal()),
    );
    const cam = untracked(() => s.cameraSignal());
    const resolvedAnchor =
      anchorNodeId === null
        ? undefined
        : (anchorNodeId ?? untracked(() => s.selectedId()));

    runBatch(() => {
      s.clearDragState();
      s.measuredSignal.set(nextMeasured);
      s.docSignal.set(nextDoc);

      const nextSelected =
        explicitSelectIds !== undefined
          ? explicitSelectIds.filter((id) => isNodeVisible(nextDoc, id))
          : reconcileSelection(
              prevDoc,
              nextDoc,
              untracked(() => s.selectedIdsSignal()),
            );
      s.selectedIdsSignal.set(nextSelected);

      const currentEdit = untracked(() => s.editingSignal());
      if (
        currentEdit &&
        (closeEditing || !isNodeVisible(nextDoc, currentEdit.nodeId))
      ) {
        s.editingSignal.set(null);
      }

      if (resolvedAnchor) {
        const nextLayout = untracked(() => s.layout());
        const delta = computeFocusAnchorDelta(
          prevLayout,
          nextLayout,
          resolvedAnchor,
          cam.zoom,
        );
        if (delta.deltaPanX !== 0 || delta.deltaPanY !== 0) {
          s.writeCamera({
            panX: cam.panX + delta.deltaPanX,
            panY: cam.panY + delta.deltaPanY,
            zoom: cam.zoom,
          });
        }
      }
      s.syncHistorySignals();
    });
  }

  function applyBatch(
    patchBatch: MindPatchBatch<TMeta>,
    applyOptions: ApplyControllerBatchOptions = {},
  ): MindPatchResult<TMeta> {
    const prevDoc = untracked(() => s.docSignal());
    const recordHistory = applyOptions.recordHistory ?? true;
    const result = recordHistory
      ? s.history.apply(prevDoc, patchBatch)
      : applyMindPatchBatch(prevDoc, patchBatch);

    if (result.appliedCount === 0) {
      s.syncHistorySignals();
      return result;
    }

    let nextHighlights = untracked(() => s.agentHighlightsSignal());
    if (patchBatch.actor === "agent") {
      const touched = collectAppliedAgentNodeIds(
        patchBatch,
        result.document,
        result.rejections,
      );
      if (s.getLastAgentBatchId() === patchBatch.batchId) {
        const merged = filterAliveHighlights(result.document, nextHighlights);
        for (const id of touched) merged.add(id);
        nextHighlights = merged;
      } else {
        s.setLastAgentBatchId(patchBatch.batchId);
        nextHighlights = touched;
      }
    } else if (nextHighlights.size > 0) {
      nextHighlights = filterAliveHighlights(result.document, nextHighlights);
    }

    runBatch(() => {
      s.agentHighlightsSignal.set(nextHighlights);
      commitDocumentState(
        prevDoc,
        result.document,
        applyOptions.anchorNodeId,
        applyOptions.selectIds,
      );
    });
    return result;
  }

  function undo(): HistoryStepResult<TMeta> {
    const prevDoc = untracked(() => s.docSignal());
    const step = s.history.undo(prevDoc, s.clock());
    if (
      !step.entry ||
      !step.patchResult ||
      step.patchResult.appliedCount === 0
    ) {
      s.syncHistorySignals();
      return step;
    }
    runBatch(() => {
      if (step.entry?.actor === "agent") {
        s.setLastAgentBatchId(null);
        s.agentHighlightsSignal.set(new Set());
      } else {
        s.agentHighlightsSignal.set(
          filterAliveHighlights(
            step.document,
            untracked(() => s.agentHighlightsSignal()),
          ),
        );
      }
      commitDocumentState(prevDoc, step.document, undefined, undefined, true);
    });
    return step;
  }

  function redo(): HistoryStepResult<TMeta> {
    const prevDoc = untracked(() => s.docSignal());
    const pendingRedoBatch = s.history.peekRedo()?.redoBatch;
    const step = s.history.redo(prevDoc, s.clock());
    if (
      !step.entry ||
      !step.patchResult ||
      step.patchResult.appliedCount === 0
    ) {
      s.syncHistorySignals();
      return step;
    }
    runBatch(() => {
      if (step.entry?.actor === "agent" && pendingRedoBatch) {
        s.setLastAgentBatchId(step.entry.batchId);
        s.agentHighlightsSignal.set(
          collectAppliedAgentNodeIds(
            pendingRedoBatch,
            step.document,
            step.patchResult?.rejections ?? [],
          ),
        );
      } else {
        s.agentHighlightsSignal.set(
          filterAliveHighlights(
            step.document,
            untracked(() => s.agentHighlightsSignal()),
          ),
        );
      }
      commitDocumentState(prevDoc, step.document, undefined, undefined, true);
    });
    return step;
  }

  function replaceDocument(nextDocument: MindMapDocument<TMeta>): void {
    s.history.clear();
    s.setLastAgentBatchId(null);
    runBatch(() => {
      s.clearDragState();
      s.editingSignal.set(null);
      s.agentHighlightsSignal.set(new Set());
      s.measuredSignal.set(new Map());
      s.docSignal.set(nextDocument);
      s.selectedIdsSignal.set(
        hasDocNode(nextDocument, nextDocument.rootId)
          ? [nextDocument.rootId]
          : [],
      );
      s.syncHistorySignals();
    });
  }

  function clearAgentHighlights(): void {
    s.setLastAgentBatchId(null);
    s.agentHighlightsSignal.set(new Set());
  }

  return {
    applyBatch,
    undo,
    redo,
    replaceDocument,
    clearAgentHighlights,
  };
}
