import type { MindMapDocument } from "../src/core";
import { expect, test } from "nsh/test";
import { applyMindPatchBatch, createMindMap, HistoryStack } from "../src/core";

function stripTimestamps<TMeta>(doc: MindMapDocument<TMeta>) {
  const normalizedNodes: Record<string, unknown> = {};
  for (const [id, node] of Object.entries(doc.nodes)) {
    const { createdAt: _c, updatedAt: _u, ...rest } = node;
    normalizedNodes[id] = rest;
  }
  return {
    id: doc.id,
    title: doc.title,
    rootId: doc.rootId,
    nodes: normalizedNodes,
  };
}

test("HistoryStack handles human single-step and AI multi-op or streamed batchId atomic undo/redo", () => {
  const history = new HistoryStack({ maxDepth: 10 });
  const d0 = createMindMap("h1", "Topic", "2026-12-11T00:00:00.000Z");

  const hStep1 = history.apply(d0, {
    batchId: "human-1",
    mapId: "h1",
    actor: "human",
    reason: "add user branch",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "u-1",
          parentId: d0.rootId,
          title: "User Branch",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: true,
        },
      },
    ],
  });

  const aiChunk1 = history.apply(hStep1.document, {
    batchId: "ai-tx-42",
    mapId: "h1",
    actor: "agent",
    reason: "expand research",
    sourceIds: ["msg-1"],
    createdAt: "2026-12-11T00:00:02.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "ai-1",
          parentId: d0.rootId,
          title: "AI Synthesis",
          badges: [{ label: "AI" }],
          collapsed: false,
          humanEdited: false,
          locked: false,
        },
      },
      {
        type: "create_node",
        node: {
          id: "ai-1-1",
          parentId: "ai-1",
          title: "Point 1",
          badges: [],
          collapsed: false,
          humanEdited: false,
          locked: false,
        },
      },
    ],
  });

  const aiChunk2 = history.apply(aiChunk1.document, {
    batchId: "ai-tx-42",
    mapId: "h1",
    actor: "agent",
    reason: "expand research",
    sourceIds: ["msg-2"],
    createdAt: "2026-12-11T00:00:03.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "ai-1-2",
          parentId: "ai-1",
          title: "Point 2",
          badges: [],
          collapsed: false,
          humanEdited: false,
          locked: false,
        },
      },
      {
        type: "update_node",
        id: "ai-1",
        title: "AI Synthesis (2 pts)",
      },
    ],
  });

  expect(history.undoCount).toBe(2);
  expect(history.peekUndo()?.batchId).toBe("ai-tx-42");
  expect(history.peekUndo()?.appliedCount).toBe(4);
  expect(history.peekUndo()?.sourceIds).toEqual(["msg-1", "msg-2"]);

  const undoAi = history.undo(aiChunk2.document, "2026-12-11T00:00:04.000Z");
  expect(stripTimestamps(undoAi.document)).toEqual(
    stripTimestamps(hStep1.document),
  );
  expect(history.undoCount).toBe(1);
  expect(history.redoCount).toBe(1);

  const rejectedAgent = history.apply(undoAi.document, {
    batchId: "ai-blocked",
    mapId: "h1",
    actor: "agent",
    reason: "illegal overwrite",
    createdAt: "2026-12-11T00:00:05.000Z",
    operations: [{ type: "update_node", id: "u-1", title: "Hijack" }],
  });
  expect(rejectedAgent.appliedCount).toBe(0);
  expect(history.canRedo).toBe(true);
  expect(history.undoCount).toBe(1);

  const redoAi = history.redo(undoAi.document, "2026-12-11T00:00:06.000Z");
  expect(stripTimestamps(redoAi.document)).toEqual(
    stripTimestamps(aiChunk2.document),
  );
  expect(redoAi.entry?.actor).toBe("agent");
  expect(redoAi.entry?.reason).toBe("expand research");

  const collapsedViewOnly = applyMindPatchBatch(redoAi.document, {
    batchId: "view-fold",
    mapId: "h1",
    actor: "human",
    reason: "toggle collapse outside history",
    createdAt: "2026-12-11T00:00:07.000Z",
    operations: [{ type: "set_collapsed", id: "u-1", collapsed: true }],
  }).document;

  const undoAiPreservingView = history.undo(collapsedViewOnly);
  expect(undoAiPreservingView.document.nodes["ai-1"]).toBeUndefined();
  expect(undoAiPreservingView.document.nodes["u-1"]?.collapsed).toBe(true);

  const undoHuman = history.undo(undoAiPreservingView.document);
  expect(stripTimestamps(undoHuman.document)).toEqual(stripTimestamps(d0));
  expect(history.canUndo).toBe(false);
  expect(history.undo(undoHuman.document).entry).toBeNull();
});

test("HistoryStack isolates cross-actor batchIds, validates mapId, drops stale external-conflict zombies, and sanitizes maxDepth", () => {
  const d0 = createMindMap("h2", "Root", "2026-12-11T00:00:00.000Z");
  const otherDoc = createMindMap("other", "Other", "2026-12-11T00:00:00.000Z");
  const history = new HistoryStack({ maxDepth: Number.NaN });

  const s1 = history.apply(d0, {
    batchId: "shared-id",
    mapId: "h2",
    actor: "agent",
    reason: "agent write",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "n1",
          parentId: d0.rootId,
          title: "Agent Node",
          badges: [],
          collapsed: false,
          humanEdited: false,
          locked: false,
        },
      },
    ],
  });

  const s2 = history.apply(s1.document, {
    batchId: "shared-id",
    mapId: "h2",
    actor: "human",
    reason: "human write",
    createdAt: "2026-12-11T00:00:02.000Z",
    operations: [{ type: "update_node", id: "n1", title: "Human Refine" }],
  });

  expect(history.undoCount).toBe(2);

  const peeked = history.peekUndo();
  peeked?.inverseBatch.operations.splice(0, 1);
  expect(history.peekUndo()?.inverseBatch.operations).toHaveLength(1);

  const wrongMapUndo = history.undo(otherDoc);
  expect(wrongMapUndo.entry).toBeNull();
  expect(history.undoCount).toBe(2);

  const externallyDeleted = applyMindPatchBatch(s2.document, {
    batchId: "ext-del",
    mapId: "h2",
    actor: "human",
    reason: "external delete",
    createdAt: "2026-12-11T00:00:03.000Z",
    operations: [{ type: "delete_node", id: "n1" }],
  }).document;

  const staleUndo1 = history.undo(externallyDeleted);
  expect(staleUndo1.patchResult?.appliedCount).toBe(0);
  expect(history.canRedo).toBe(false);

  const staleUndo2 = history.undo(externallyDeleted);
  expect(staleUndo2.patchResult?.appliedCount).toBe(0);
  expect(history.canRedo).toBe(false);
  expect(history.canUndo).toBe(false);

  const capped = new HistoryStack({ maxDepth: 2.9 });
  const c1 = capped.apply(d0, {
    batchId: "c1",
    mapId: "h2",
    actor: "human",
    reason: "step 1",
    createdAt: "2026-12-11T00:00:08.000Z",
    operations: [{ type: "update_node", id: d0.rootId, title: "T1" }],
  });
  const c2 = capped.apply(c1.document, {
    batchId: "c2",
    mapId: "h2",
    actor: "human",
    reason: "step 2",
    createdAt: "2026-12-11T00:00:09.000Z",
    operations: [{ type: "update_node", id: d0.rootId, title: "T2" }],
  });
  capped.apply(c2.document, {
    batchId: "c3",
    mapId: "h2",
    actor: "human",
    reason: "step 3",
    createdAt: "2026-12-11T00:00:10.000Z",
    operations: [{ type: "update_node", id: d0.rootId, title: "T3" }],
  });
  expect(capped.undoEntries.map((item) => item.batchId)).toEqual(["c2", "c3"]);
  capped.clear();
  expect(capped.canUndo).toBe(false);
});
