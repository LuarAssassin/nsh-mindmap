import type { MindMapDocument, MindPatchBatch } from "../src/core";
import { expect, test } from "nsh/test";
import { applyMindPatchBatch, createMindMap } from "../src/core";

interface CitationMeta {
  citations: string[];
  confidence: number;
}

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

test("applyMindPatchBatch emits JSON-safe exact inverseBatch across compound ops, same-parent moves, and redo", () => {
  const base = createMindMap<CitationMeta>(
    "m1",
    "Original Root",
    "2026-12-11T00:00:00.000Z",
  );

  const beforeCompound = applyMindPatchBatch(base, {
    batchId: "seed",
    mapId: "m1",
    actor: "agent",
    reason: "initial structure",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "a",
          parentId: base.rootId,
          title: "Branch A",
          badges: [{ label: "P0", tone: "accent" }],
          collapsed: false,
          humanEdited: false,
          locked: false,
        },
      },
      {
        type: "create_node",
        node: {
          id: "b",
          parentId: base.rootId,
          title: "Branch B",
          summary: "B summary",
          badges: [{ label: "warn", tone: "warn" }],
          meta: { citations: ["src-1"], confidence: 0.9 },
          collapsed: true,
          humanEdited: false,
          locked: false,
        },
      },
      {
        type: "create_node",
        node: {
          id: "b-1",
          parentId: "b",
          title: "Deep Child 1",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: false,
        },
      },
      {
        type: "create_node",
        node: {
          id: "c",
          parentId: base.rootId,
          title: "Locked C",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: true,
        },
      },
    ],
  }).document;

  const compoundBatch: MindPatchBatch<CitationMeta> = {
    batchId: "compound-1",
    mapId: "m1",
    actor: "human",
    reason: "restructure map",
    sourceIds: ["doc-9"],
    createdAt: "2026-12-11T00:00:02.000Z",
    operations: [
      { type: "update_node", id: base.rootId, title: "Renamed Root" },
      {
        type: "create_node",
        node: {
          id: "temp",
          parentId: "a",
          title: "Ephemeral",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: false,
        },
      },
      { type: "update_node", id: "temp", title: "Ephemeral Edited" },
      { type: "move_node", id: "temp", newParentId: base.rootId, index: 0 },
      { type: "delete_node", id: "temp" },
      {
        type: "update_node",
        id: "a",
        title: "Branch A Edited",
        summary: "Added summary",
        meta: { citations: ["src-2"], confidence: 0.95 },
        badges: [{ label: "P1" }],
      },
      { type: "move_node", id: "c", newParentId: base.rootId, index: -5 },
      { type: "move_node", id: "a", newParentId: base.rootId, index: 999 },
      { type: "delete_node", id: "b" },
      { type: "set_collapsed", id: "a", collapsed: true },
      { type: "lock_node", id: "a", locked: true },
      { type: "delete_node", id: "constructor" },
    ],
  };

  const forward = applyMindPatchBatch(beforeCompound, compoundBatch);
  expect(forward.appliedCount).toBe(11);
  expect(forward.rejections).toEqual([
    { operationIndex: 11, nodeId: "constructor", reason: "missing-node" },
  ]);
  expect(forward.document.nodes[base.rootId]?.childIds).toEqual(["c", "a"]);

  const wireInverse = JSON.parse(
    JSON.stringify(forward.inverseBatch),
  ) as MindPatchBatch<CitationMeta>;
  const reverted = applyMindPatchBatch(forward.document, wireInverse);
  expect(reverted.rejections).toHaveLength(0);
  expect(stripTimestamps(reverted.document)).toEqual(
    stripTimestamps(beforeCompound),
  );
  expect("summary" in (reverted.document.nodes.a ?? {})).toBe(false);
  expect("meta" in (reverted.document.nodes.a ?? {})).toBe(false);

  const redone = applyMindPatchBatch(reverted.document, reverted.inverseBatch);
  expect(redone.rejections).toHaveLength(0);
  expect(stripTimestamps(redone.document)).toEqual(
    stripTimestamps(forward.document),
  );
});

test("blocks agent unlock, locked-subtree move/delete, locked summary erasure, and humanEdited spoofing", () => {
  const base = createMindMap("m2", "Root", "2026-12-11T00:00:00.000Z");
  const seeded = applyMindPatchBatch(base, {
    batchId: "s1",
    mapId: "m2",
    actor: "human",
    reason: "seed",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "parent-unlocked",
          parentId: base.rootId,
          title: "Unlocked Parent",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: false,
        },
      },
      {
        type: "create_node",
        node: {
          id: "other-branch",
          parentId: base.rootId,
          title: "Other",
          badges: [],
          collapsed: false,
          humanEdited: false,
          locked: false,
        },
      },
      {
        type: "create_node",
        node: {
          id: "child-locked",
          parentId: "parent-unlocked",
          title: "Human Locked Child",
          summary: "Protected summary",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: true,
        },
      },
    ],
  }).document;

  const bypassAttempt = applyMindPatchBatch(seeded, {
    batchId: "agent-bypass",
    mapId: "m2",
    actor: "agent",
    reason: "adversarial agent batch",
    createdAt: "2026-12-11T00:00:02.000Z",
    operations: [
      { type: "lock_node", id: "child-locked", locked: false },
      { type: "delete_node", id: "parent-unlocked" },
      {
        type: "move_node",
        id: "parent-unlocked",
        newParentId: "other-branch",
      },
      { type: "update_node", id: "child-locked", summary: null },
      {
        type: "update_node",
        id: "parent-unlocked",
        title: "Agent Allowed On Unlocked",
        humanEdited: false,
      },
    ],
  });

  expect(bypassAttempt.appliedCount).toBe(1);
  expect(bypassAttempt.rejections).toEqual([
    { operationIndex: 0, nodeId: "child-locked", reason: "locked-by-human" },
    { operationIndex: 1, nodeId: "parent-unlocked", reason: "locked-by-human" },
    { operationIndex: 2, nodeId: "parent-unlocked", reason: "locked-by-human" },
    { operationIndex: 3, nodeId: "child-locked", reason: "locked-by-human" },
  ]);
  expect(bypassAttempt.document.nodes["child-locked"]?.locked).toBe(true);
  expect(bypassAttempt.document.nodes["child-locked"]?.summary).toBe(
    "Protected summary",
  );
  expect(bypassAttempt.document.nodes["parent-unlocked"]?.humanEdited).toBe(
    true,
  );
});

test("isolates nested meta references across document and inverseBatch", () => {
  const base = createMindMap<CitationMeta>(
    "m3",
    "Root",
    "2026-12-11T00:00:00.000Z",
  );
  const inputMeta: CitationMeta = { citations: ["a"], confidence: 0.5 };
  const step1 = applyMindPatchBatch(base, {
    batchId: "b1",
    mapId: "m3",
    actor: "agent",
    reason: "set meta",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [{ type: "update_node", id: base.rootId, meta: inputMeta }],
  });

  inputMeta.citations.push("mutated-outside");
  expect(step1.document.nodes[base.rootId]?.meta?.citations).toEqual(["a"]);

  const nextMeta: CitationMeta = { citations: ["b"], confidence: 0.9 };
  const step2 = applyMindPatchBatch(step1.document, {
    batchId: "b2",
    mapId: "m3",
    actor: "agent",
    reason: "replace meta",
    createdAt: "2026-12-11T00:00:02.000Z",
    operations: [{ type: "update_node", id: base.rootId, meta: nextMeta }],
  });

  step1.document.nodes[base.rootId]?.meta?.citations.push("mutated-old-doc");
  const undone = applyMindPatchBatch(step2.document, step2.inverseBatch);
  expect(undone.document.nodes[base.rootId]?.meta?.citations).toEqual(["a"]);
});
