import type {
  MarkdownExportOptions,
  MindMapDocument,
  MindPatchBatch,
  MindSubtree,
} from "../core";
import type { ControllerStateStore } from "./state";
import type { ControllerTransactions } from "./transactions";
import type {
  ControllerImportMarkdownOptions,
  MindMapController,
} from "./types";
import { untracked } from "nsh";
import {
  createImportMarkdownBatch,
  createPasteSubtreeBatch,
  exportMarkdownOutline,
  extractSubtree,
  importMarkdownOutline,
  isNodeVisible,
} from "../core";
import { getDocNode, hasDocNode, pruneTopLevelTargetIds } from "./selection";

type IoCommandSlice<TMeta> = Pick<
  MindMapController<TMeta>,
  | "copySubtree"
  | "copySubtrees"
  | "pasteSubtree"
  | "exportMarkdown"
  | "importMarkdown"
>;

export function prependExpandIfCollapsed<TMeta>(
  doc: MindMapDocument<TMeta>,
  parentId: string,
  batch: MindPatchBatch<TMeta>,
): MindPatchBatch<TMeta> {
  if (batch.operations.length === 0) return batch;
  const parent = getDocNode(doc, parentId);
  if (!parent || !parent.collapsed) return batch;
  return {
    ...batch,
    operations: [
      { type: "set_collapsed", id: parentId, collapsed: false },
      ...batch.operations,
    ],
  };
}

export function createIoCommands<TMeta = Record<string, unknown>>(
  s: ControllerStateStore<TMeta>,
  tx: ControllerTransactions<TMeta>,
): IoCommandSlice<TMeta> {
  function copySubtrees(targetIds?: Iterable<string>): MindSubtree<TMeta>[] {
    const doc = untracked(() => s.docSignal());
    const fallbackIds = untracked(() => s.selectedIdsSignal());
    const candidates =
      targetIds ?? (fallbackIds.length > 0 ? fallbackIds : [doc.rootId]);
    const topIds = pruneTopLevelTargetIds(doc, candidates, {
      excludeRoot: false,
      visibleOnly: true,
    });
    if (topIds.length === 0) return [];

    const returned: MindSubtree<TMeta>[] = [];
    const stored: MindSubtree<TMeta>[] = [];
    for (const id of topIds) {
      if (!isNodeVisible(doc, id)) continue;
      const outCopy = extractSubtree(doc, id);
      const clipCopy = extractSubtree(doc, id);
      if (outCopy && clipCopy) {
        returned.push(outCopy);
        stored.push(clipCopy);
      }
    }
    if (stored.length > 0) {
      s.setClipboard(stored);
    }
    return returned;
  }

  return {
    copySubtrees,

    copySubtree(targetNodeId) {
      if (targetNodeId !== undefined) {
        return copySubtrees([targetNodeId])[0] ?? null;
      }
      const copied = copySubtrees();
      if (copied.length === 0) return null;
      const doc = untracked(() => s.docSignal());
      const primaryId = untracked(() => s.selectedId()) ?? doc.rootId;
      if (hasDocNode(doc, primaryId) && isNodeVisible(doc, primaryId)) {
        return extractSubtree(doc, primaryId);
      }
      return copied[copied.length - 1] ?? null;
    },

    pasteSubtree(
      subtree?: MindSubtree<TMeta> | readonly MindSubtree<TMeta>[],
      targetParentId?: string,
      index?: number,
    ) {
      const source = subtree ?? s.getClipboard();
      if (!source) return null;
      const doc = untracked(() => s.docSignal());
      const parentId =
        targetParentId ?? untracked(() => s.selectedId()) ?? doc.rootId;
      if (!hasDocNode(doc, parentId) || !isNodeVisible(doc, parentId)) {
        return null;
      }
      const rawBatch = createPasteSubtreeBatch(doc, source, {
        parentId,
        index,
        actor: "human",
        batchId: s.nextHumanBatchId("paste"),
        now: s.clock(),
        idFactory: () => s.allocateNodeId(doc),
      });
      if (rawBatch.operations.length === 0) return null;
      return tx.applyBatch(prependExpandIfCollapsed(doc, parentId, rawBatch), {
        anchorNodeId: parentId,
      });
    },

    exportMarkdown(exportOptions?: MarkdownExportOptions) {
      return exportMarkdownOutline(
        untracked(() => s.docSignal()),
        exportOptions,
      );
    },

    importMarkdown(
      markdown: string,
      importOptions: ControllerImportMarkdownOptions = {},
    ) {
      const doc = untracked(() => s.docSignal());
      const shouldReplace =
        importOptions.replaceDocument ?? importOptions.parentId === undefined;
      if (shouldReplace) {
        const nextDoc = importMarkdownOutline<TMeta>(markdown, {
          ...importOptions,
          id: importOptions.id ?? doc.id,
          now: importOptions.now ?? s.clock(),
        });
        tx.replaceDocument(nextDoc);
        return nextDoc;
      }
      const targetParent =
        importOptions.parentId ?? untracked(() => s.selectedId()) ?? doc.rootId;
      if (!hasDocNode(doc, targetParent) || !isNodeVisible(doc, targetParent)) {
        return doc;
      }
      const rawBatch = createImportMarkdownBatch(doc, markdown, {
        parentId: targetParent,
        index: importOptions.index,
        actor: importOptions.actor ?? "human",
        batchId: s.nextHumanBatchId("import-md"),
        now: importOptions.now ?? s.clock(),
        tabSize: importOptions.tabSize,
        idFactory: () => s.allocateNodeId(doc),
      });
      if (rawBatch.operations.length === 0) return doc;
      return tx.applyBatch(
        prependExpandIfCollapsed(doc, targetParent, rawBatch),
        { anchorNodeId: targetParent },
      ).document;
    },
  };
}
