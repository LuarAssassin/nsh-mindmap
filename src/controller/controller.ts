import type {
  CreateMindMapControllerOptions,
  MindMapController,
} from "./types";
import { createCameraCommands } from "./camera-commands";
import { createDragCommands } from "./drag-commands";
import { createIoCommands } from "./io-commands";
import { createNodeCommands } from "./node-commands";
import { createOutlineCommands } from "./outline-commands";
import { createSelectionCommands } from "./selection-commands";
import { createControllerStateStore } from "./state";
import { createControllerTransactions } from "./transactions";

export function createMindMapController<TMeta = Record<string, unknown>>(
  options: CreateMindMapControllerOptions<TMeta> = {},
): MindMapController<TMeta> {
  const store = createControllerStateStore(options);
  const tx = createControllerTransactions(store);
  const selectionCommands = createSelectionCommands(store, tx);
  const nodeCommands = createNodeCommands(store, tx);
  const outlineCommands = createOutlineCommands(
    store,
    tx,
    selectionCommands.commitEditing,
  );
  const dragCommands = createDragCommands(
    store,
    tx,
    selectionCommands.commitEditing,
  );
  const ioCommands = createIoCommands(store, tx);
  const cameraCommands = createCameraCommands(store);

  return {
    document: store.docSignal,
    selectedIds: store.selectedIdsSignal,
    selectedId: store.selectedId,
    editing: store.editingSignal,
    draggingIds: store.draggingIdsSignal,
    dropPreview: store.dropPreviewSignal,
    hasClipboard: store.hasClipboardSignal,
    agentHighlightIds: store.agentHighlightsSignal,
    canUndo: store.canUndo,
    canRedo: store.canRedo,
    undoCount: store.undoCountSignal,
    redoCount: store.redoCountSignal,
    layoutOptions: store.layoutOptsSignal,
    layoutMode: store.layoutMode,
    measuredSizes: store.measuredSignal,
    camera: store.cameraSignal,
    animatedCamera: store.animatedCamera,
    viewportSize: store.viewportSignal,
    layout: store.layout,
    visibleLayout: store.visibleLayout,
    outlineRows: store.outlineRows,
    ...tx,
    ...selectionCommands,
    ...nodeCommands,
    ...outlineCommands,
    ...dragCommands,
    ...ioCommands,
    ...cameraCommands,
  };
}
