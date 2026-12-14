import { expect, test } from "nsh/test";
import {
  applyMindPatchBatch,
  collectVisibleOutlineIds,
  createImportMarkdownBatch,
  createMindMap,
  createPasteSubtreeBatch,
  exportMarkdownOutline,
  extractSubtree,
  findAdjacentOutlineId,
  findFirstVisibleChildId,
  findNextSiblingId,
  findParentId,
  findPreviousSiblingId,
  HistoryStack,
  importMarkdownOutline,
  isNodeVisible,
  navigateMindMap,
  parseMarkdownOutline,
  pasteSubtree,
  serializeSubtreeToMarkdown,
} from "../src/core";

test("navigates spatial right-trees, balanced left/right trees, and collapsed ancestor subtrees deterministically", () => {
  const markdown = [
    "# Product Engine",
    "- Right A",
    "  - A1",
    "    - A1-deep",
    "  - A2",
    "- Right B",
    "- Left C",
    "  - C1",
    "- Left D",
  ].join("\n");

  const imported = importMarkdownOutline(markdown, {
    id: "nav",
    now: "2026-12-11T00:00:00.000Z",
  });
  const root = imported.nodes[imported.rootId];
  expect(root?.childIds).toHaveLength(4);
  expect(root?.humanEdited).toBe(true);

  const [rightA, rightB, leftC, leftD] = root?.childIds ?? [];
  if (!rightA || !rightB || !leftC || !leftD) {
    throw new Error("Expected 4 top-level branches");
  }
  const a1 = imported.nodes[rightA]?.childIds[0] ?? "";
  const a2 = imported.nodes[rightA]?.childIds[1] ?? "";
  const a1Deep = imported.nodes[a1]?.childIds[0] ?? "";
  const c1 = imported.nodes[leftC]?.childIds[0] ?? "";

  expect(findParentId(imported, imported.rootId)).toBeNull();
  expect(findParentId(imported, a1)).toBe(rightA);
  expect(findFirstVisibleChildId(imported, a1)).toBe(a1Deep);
  expect(findNextSiblingId(imported, a1)).toBe(a2);
  expect(findPreviousSiblingId(imported, a2)).toBe(a1);
  expect(findPreviousSiblingId(imported, a1)).toBeNull();

  expect(navigateMindMap(imported, imported.rootId, "right")).toBe(rightA);
  expect(navigateMindMap(imported, rightA, "down")).toBe(rightB);
  expect(navigateMindMap(imported, rightA, "right")).toBe(a1);
  expect(navigateMindMap(imported, a1, "left")).toBe(rightA);

  const sideOf = (nodeId: string): "left" | "right" => {
    let cursor: string | null = nodeId;
    while (cursor) {
      if (cursor === leftC || cursor === leftD) return "left";
      cursor = imported.nodes[cursor]?.parentId ?? null;
    }
    return "right";
  };

  expect(
    navigateMindMap(imported, imported.rootId, "left", {
      resolveBranchDirection: sideOf,
    }),
  ).toBe(leftC);
  expect(
    navigateMindMap(imported, leftC, "left", {
      resolveBranchDirection: sideOf,
    }),
  ).toBe(c1);
  expect(
    navigateMindMap(imported, c1, "right", {
      resolveBranchDirection: sideOf,
    }),
  ).toBe(leftC);
  expect(
    navigateMindMap(imported, leftC, "down", {
      resolveBranchDirection: sideOf,
    }),
  ).toBe(leftD);
  expect(
    navigateMindMap(imported, rightB, "down", {
      resolveBranchDirection: sideOf,
    }),
  ).toBeNull();

  const collapsed = applyMindPatchBatch(imported, {
    batchId: "fold-a",
    mapId: "nav",
    actor: "human",
    reason: "collapse Right A",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [{ type: "set_collapsed", id: rightA, collapsed: true }],
  }).document;

  expect(isNodeVisible(collapsed, rightA)).toBe(true);
  expect(isNodeVisible(collapsed, a1)).toBe(false);
  expect(isNodeVisible(collapsed, a1Deep)).toBe(false);
  expect(findFirstVisibleChildId(collapsed, rightA)).toBeNull();
  expect(findFirstVisibleChildId(collapsed, a1)).toBeNull();
  expect(navigateMindMap(collapsed, a1, "down")).toBeNull();
  expect(collectVisibleOutlineIds(collapsed)).toEqual([
    collapsed.rootId,
    rightA,
    rightB,
    leftC,
    c1,
    leftD,
  ]);
  expect(navigateMindMap(collapsed, rightA, "down", { mode: "outline" })).toBe(
    rightB,
  );
  expect(navigateMindMap(collapsed, c1, "down", { mode: "outline" })).toBe(
    leftD,
  );
  expect(findAdjacentOutlineId(collapsed, leftD, -1)).toBe(c1);
  expect(findAdjacentOutlineId(collapsed, leftD, 1)).toBeNull();
});

test("handles interleaved headings and bullets, negative multi-paste index, meta isolation, and custom idFactory guards", () => {
  expect(parseMarkdownOutline("- Intro\n## Section\n- Item")).toEqual([
    { title: "Intro", children: [] },
    { title: "Section", children: [{ title: "Item", children: [] }] },
  ]);

  expect(
    parseMarkdownOutline("# Root\n- Bullet\n### Skipped Sub\n- SubItem"),
  ).toEqual([
    {
      title: "Root",
      children: [
        { title: "Bullet", children: [] },
        {
          title: "Skipped Sub",
          children: [{ title: "SubItem", children: [] }],
        },
      ],
    },
  ]);

  expect(parseMarkdownOutline("#\n-\n  -\n    # literal-four-space")).toEqual([
    {
      title: "",
      children: [
        {
          title: "",
          children: [
            {
              title: "",
              children: [{ title: "# literal-four-space", children: [] }],
            },
          ],
        },
      ],
    },
  ]);

  const mixedInput = [
    "# Architecture",
    "## L0 Data Kernel",
    "- MindPatchBatch",
    "  - -100 latency budget",
    "  - 3.14 ratio",
    "- HistoryStack",
    "## L1 Layout",
    "1. logic-right",
    "2. mindmap-balanced",
  ].join("\n");

  const doc = importMarkdownOutline(mixedInput, {
    id: "arch",
    now: "2026-12-11T00:00:00.000Z",
  });
  const exported = exportMarkdownOutline(doc);
  expect(exportMarkdownOutline(importMarkdownOutline(exported))).toBe(exported);

  const tabOutline = "Root\n\tChild 1\n\t\tGrandchild\n\tChild 2";
  expect(parseMarkdownOutline(tabOutline)).toEqual([
    {
      title: "Root",
      children: [
        { title: "Child 1", children: [{ title: "Grandchild", children: [] }] },
        { title: "Child 2", children: [] },
      ],
    },
  ]);

  const base = createMindMap<{ tags: string[] }>(
    "p",
    "Root",
    "2026-12-11T00:00:00.000Z",
  );
  const negPaste = pasteSubtree(
    base,
    [
      { title: "First", children: [] },
      { title: "Second", children: [] },
      { title: "Third", children: [] },
    ],
    { index: -5 },
  );
  expect(
    negPaste.document.nodes[base.rootId]?.childIds.map(
      (id) => negPaste.document.nodes[id]?.title,
    ),
  ).toEqual(["First", "Second", "Third"]);

  const history = new HistoryStack<{ tags: string[] }>();
  let customCounter = 0;
  const subWithMeta = {
    title: "Cloned",
    meta: { tags: ["v1"] },
    children: [],
  };
  const p1 = history.apply(
    base,
    createPasteSubtreeBatch(base, subWithMeta, {
      idFactory: () => `custom-${String((customCounter += 1))}`,
      now: "2026-12-11T00:00:01.000Z",
    }),
  );
  const p2 = history.apply(
    p1.document,
    createPasteSubtreeBatch(p1.document, subWithMeta, {
      idFactory: () => `custom-${String((customCounter += 1))}`,
      now: "2026-12-11T00:00:01.000Z",
    }),
  );
  expect(history.undoCount).toBe(2);
  p2.document.nodes["custom-1"]?.meta?.tags.push("mutated");
  expect(p2.document.nodes["custom-2"]?.meta?.tags).toEqual(["v1"]);

  expect(() =>
    createPasteSubtreeBatch(base, [subWithMeta, subWithMeta], {
      idFactory: () => "constant-id",
    }),
  ).toThrow();
  expect(() =>
    createPasteSubtreeBatch(base, subWithMeta, {
      idFactory: () => base.rootId,
    }),
  ).toThrow();
  expect(() =>
    createPasteSubtreeBatch(base, subWithMeta, {
      idFactory: () => "   ",
    }),
  ).toThrow();

  const afterUndo2 = history.undo(p2.document);
  const afterUndo1 = history.undo(afterUndo2.document);
  expect(afterUndo1.document.nodes[base.rootId]?.childIds).toEqual([]);

  const collapsedPaste = pasteSubtree(doc, {
    title: "Collapsed Branch",
    collapsed: true,
    children: [{ title: "Hidden Detail", children: [] }],
  });
  expect(
    serializeSubtreeToMarkdown(
      extractSubtree(collapsedPaste.document) ?? { title: "", children: [] },
      { includeCollapsedChildren: false, bullet: "*" },
    ),
  ).not.toContain("Hidden Detail");

  const markdownPaste = createImportMarkdownBatch(doc, "- A\n- B");
  expect(markdownPaste.operations).toHaveLength(2);
});
