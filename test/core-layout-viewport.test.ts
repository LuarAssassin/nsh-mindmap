import { expect, test } from "nsh/test";
import {
  applyMindPatchBatch,
  buildDropMoveOperations,
  computeFitToViewCamera,
  computeFocusAnchorDelta,
  createMindMap,
  cullVisibleLayout,
  hitTestDropTarget,
  importMarkdownOutline,
  layoutMindMap,
  navigateMindMap,
  resolveLayoutBranchDirection,
  screenToWorld,
  worldToScreen,
} from "../src/core";

test("lays out mindmap-balanced trees with greedy height balance, non-negative bounds, and mirror navigation", () => {
  const doc = importMarkdownOutline(
    [
      "# Core",
      "- Tall Branch",
      "  - T1",
      "  - T2",
      "  - T3",
      "  - T4",
      "- Short 1",
      "- Short 2",
      "  - S2-Child",
      "- Short 3",
    ].join("\n"),
    { id: "bal", now: "2026-12-11T00:00:00.000Z" },
  );

  const rightLayout = layoutMindMap(doc, new Map(), { mode: "logic-right" });
  const balanced = layoutMindMap(doc, new Map(), {
    mode: "mindmap-balanced",
    padding: 32,
    horizontalGap: 56,
  });

  expect(rightLayout.shape).not.toBe(balanced.shape);

  const rootChildren = doc.nodes[doc.rootId]?.childIds ?? [];
  const [tallId, s1Id, s2Id, s3Id] = rootChildren;
  if (!tallId || !s1Id || !s2Id || !s3Id) {
    throw new Error("Expected 4 root branches");
  }
  const s2ChildId = doc.nodes[s2Id]?.childIds[0] ?? "";

  expect(balanced.nodeMap.get(doc.rootId)?.side).toBe("root");
  expect(balanced.nodeMap.get(tallId)?.side).toBe("right");
  expect(balanced.nodeMap.get(s1Id)?.side).toBe("left");
  expect(balanced.nodeMap.get(s2Id)?.side).toBe("left");
  expect(balanced.nodeMap.get(s3Id)?.side).toBe("left");
  expect(balanced.nodeMap.get(s2ChildId)?.side).toBe("left");

  const rootPos = balanced.nodeMap.get(doc.rootId);
  const s2Pos = balanced.nodeMap.get(s2Id);
  const s2ChildPos = balanced.nodeMap.get(s2ChildId);
  if (!rootPos || !s2Pos || !s2ChildPos) {
    throw new Error("Missing positioned nodes");
  }

  expect(s2Pos.x + s2Pos.width).toBe(rootPos.x - 56);
  expect(s2ChildPos.x + s2ChildPos.width).toBe(s2Pos.x - 56);

  const leftEdge = balanced.edges.find(
    (edge) => edge.fromId === s2Id && edge.toId === s2ChildId,
  );
  expect(leftEdge?.side).toBe("left");
  expect(leftEdge?.x1).toBe(s2Pos.x);
  expect(leftEdge?.x2).toBe(s2ChildPos.x + s2ChildPos.width);

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  for (const item of balanced.nodes) {
    minX = Math.min(minX, item.x);
    minY = Math.min(minY, item.y);
    expect(item.x + item.width).toBeLessThanOrEqual(balanced.width - 32);
    expect(item.y + item.height).toBeLessThanOrEqual(balanced.height - 32);
  }
  expect(minX).toBe(32);
  expect(minY).toBe(32);

  const navOpts = {
    resolveBranchDirection: (id: string) =>
      resolveLayoutBranchDirection(balanced, id),
  };
  expect(navigateMindMap(doc, doc.rootId, "right", navOpts)).toBe(tallId);
  expect(navigateMindMap(doc, doc.rootId, "left", navOpts)).toBe(s1Id);
  expect(navigateMindMap(doc, s1Id, "down", navOpts)).toBe(s2Id);
  expect(navigateMindMap(doc, s2Id, "left", navOpts)).toBe(s2ChildId);
  expect(navigateMindMap(doc, s2ChildId, "right", navOpts)).toBe(s2Id);
});

test("computeFocusAnchorDelta pins the focused node screen pixel coordinates across relayouts", () => {
  const doc0 = importMarkdownOutline("# Root\n- Right Focus\n- Left Branch", {
    id: "focus",
    now: "2026-12-11T00:00:00.000Z",
  });
  const [rightId, leftId] = doc0.nodes[doc0.rootId]?.childIds ?? [];
  if (!rightId || !leftId) throw new Error("Missing branches");

  const prevLayout = layoutMindMap(doc0, new Map(), {
    mode: "mindmap-balanced",
  });
  const camera0 = { panX: 140, panY: -35, zoom: 1.75 };
  const prevFocus = prevLayout.nodeMap.get(rightId);
  if (!prevFocus) throw new Error("Missing focus node");

  const screenBefore = worldToScreen(
    {
      x: prevFocus.x + prevFocus.width / 2,
      y: prevFocus.y + prevFocus.height / 2,
    },
    camera0,
  );

  const doc1 = applyMindPatchBatch(doc0, {
    batchId: "expand-left",
    mapId: "focus",
    actor: "agent",
    reason: "grow opposite side",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [1, 2, 3, 4, 5].map((n) => ({
      type: "create_node",
      node: {
        id: `l-${String(n)}`,
        parentId: n === 1 ? leftId : `l-${String(n - 1)}`,
        title: `Deep Left ${String(n)}`,
        badges: [],
        collapsed: false,
        humanEdited: false,
        locked: false,
      },
    })),
  }).document;

  const nextLayout = layoutMindMap(doc1, new Map(), {
    mode: "mindmap-balanced",
  });
  const nextFocus = nextLayout.nodeMap.get(rightId);
  if (!nextFocus) throw new Error("Missing next focus node");
  expect(nextFocus.x).toBeGreaterThan(prevFocus.x);

  const delta = computeFocusAnchorDelta(
    prevLayout,
    nextLayout,
    rightId,
    camera0.zoom,
  );
  const camera1 = {
    panX: camera0.panX + delta.deltaPanX,
    panY: camera0.panY + delta.deltaPanY,
    zoom: camera0.zoom,
  };
  const screenAfter = worldToScreen(
    {
      x: nextFocus.x + nextFocus.width / 2,
      y: nextFocus.y + nextFocus.height / 2,
    },
    camera1,
  );

  expect(Math.abs(screenAfter.x - screenBefore.x)).toBeLessThan(1e-9);
  expect(Math.abs(screenAfter.y - screenBefore.y)).toBeLessThan(1e-9);
  expect(computeFocusAnchorDelta(prevLayout, nextLayout, "missing", 1)).toEqual(
    { deltaPanX: 0, deltaPanY: 0 },
  );
  expect(
    computeFocusAnchorDelta(prevLayout, nextLayout, rightId, Number.NaN),
  ).toEqual({ deltaPanX: 0, deltaPanY: 0 });
});

test("culls 1200-node layouts while preserving pinned nodes and viewport-spanning edges", () => {
  const base = createMindMap("big", "Big Map", "2026-12-11T00:00:00.000Z");
  const ops = [];
  for (let b = 0; b < 30; b += 1) {
    const branchId = `b-${String(b)}`;
    ops.push({
      type: "create_node" as const,
      node: {
        id: branchId,
        parentId: base.rootId,
        title: `Branch ${String(b)}`,
        badges: [],
        collapsed: false,
        humanEdited: false,
        locked: false,
      },
    });
    for (let c = 0; c < 39; c += 1) {
      ops.push({
        type: "create_node" as const,
        node: {
          id: `${branchId}-c-${String(c)}`,
          parentId: branchId,
          title: `Leaf ${String(c)}`,
          badges: [],
          collapsed: false,
          humanEdited: false,
          locked: false,
        },
      });
    }
  }

  const largeDoc = applyMindPatchBatch(base, {
    batchId: "seed-1200",
    mapId: "big",
    actor: "agent",
    reason: "bulk seed",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: ops,
  }).document;

  const layout = layoutMindMap(largeDoc, new Map(), {
    mode: "mindmap-balanced",
    horizontalGap: 160,
  });
  expect(layout.nodes).toHaveLength(1201);

  const pinnedId = "b-29-c-38";
  const culled = cullVisibleLayout(
    layout,
    { panX: 0, panY: 0, zoom: 1 },
    { width: 400, height: 300 },
    { overscanPx: 40, pinnedNodeIds: [pinnedId] },
  );
  expect(culled.nodes.length).toBeLessThan(80);
  expect(culled.nodes.some((n) => n.id === pinnedId)).toBe(true);

  const firstEdge = layout.edges[0];
  if (!firstEdge) throw new Error("Expected edges");
  const midX = (firstEdge.x1 + firstEdge.x2) / 2;
  const midY = (firstEdge.y1 + firstEdge.y2) / 2;
  const gapCamera = {
    panX: 50 - midX * 2,
    panY: 50 - midY * 2,
    zoom: 2,
  };
  const gapView = cullVisibleLayout(
    layout,
    gapCamera,
    { width: 100, height: 100 },
    { overscanPx: 0 },
  );
  expect(gapView.nodes).toHaveLength(0);
  expect(
    gapView.edges.some(
      (e) => e.fromId === firstEdge.fromId && e.toId === firstEdge.toId,
    ),
  ).toBe(true);

  const fitted = computeFitToViewCamera(layout, { width: 1280, height: 800 });
  const roundTrip = screenToWorld(
    worldToScreen({ x: 320, y: 480 }, fitted),
    fitted,
  );
  expect(Math.abs(roundTrip.x - 320)).toBeLessThan(1e-9);
  expect(Math.abs(roundTrip.y - 480)).toBeLessThan(1e-9);
});

test("hitTestDropTarget produces exact move_node indices for forward/backward sibling reorder, inside drop, and cycle prevention", () => {
  const doc = importMarkdownOutline(
    ["# Root", "- A", "  - A1", "- B", "- C", "- D"].join("\n"),
    { id: "dnd", now: "2026-12-11T00:00:00.000Z" },
  );
  const [idA, idB, idC, idD] = doc.nodes[doc.rootId]?.childIds ?? [];
  if (!idA || !idB || !idC || !idD) throw new Error("Expected A..D");
  const idA1 = doc.nodes[idA]?.childIds[0] ?? "";

  const layout = layoutMindMap(doc, new Map(), { mode: "mindmap-balanced" });
  const posRoot = layout.nodeMap.get(doc.rootId);
  const posA1 = layout.nodeMap.get(idA1);
  const posB = layout.nodeMap.get(idB);
  const posC = layout.nodeMap.get(idC);
  if (!posRoot || !posA1 || !posB || !posC) throw new Error("Missing pos");

  expect(
    hitTestDropTarget(doc, layout, { x: posRoot.x + 10, y: posRoot.y + 2 }, [
      doc.rootId,
    ]),
  ).toBeNull();

  expect(
    hitTestDropTarget(doc, layout, { x: posA1.x + 10, y: posA1.y + 10 }, [idA]),
  ).toBeNull();

  const rootLeftHit = hitTestDropTarget(
    doc,
    layout,
    { x: posRoot.x + 4, y: posRoot.y + 2 },
    [idA],
  );
  expect(rootLeftHit?.placement).toBe("inside");
  expect(rootLeftHit?.newParentId).toBe(doc.rootId);
  expect(rootLeftHit?.side).toBe("left");

  const afterCHit = hitTestDropTarget(
    doc,
    layout,
    { x: posC.x + 20, y: posC.y + posC.height - 2 },
    [idA],
  );
  if (!afterCHit) throw new Error("Expected after C hit");
  expect(afterCHit.placement).toBe("after");
  const movedForward = applyMindPatchBatch(doc, {
    batchId: "m-fwd",
    mapId: "dnd",
    actor: "human",
    reason: "drag A after C",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [
      {
        type: "move_node",
        id: idA,
        newParentId: afterCHit.newParentId,
        index: afterCHit.index,
      },
    ],
  }).document;
  expect(movedForward.nodes[doc.rootId]?.childIds).toEqual([
    idB,
    idC,
    idA,
    idD,
  ]);

  const beforeBHit = hitTestDropTarget(
    doc,
    layout,
    { x: posB.x + 20, y: posB.y + 2 },
    [idD],
  );
  if (!beforeBHit) throw new Error("Expected before B hit");
  expect(beforeBHit.placement).toBe("before");
  const movedBackward = applyMindPatchBatch(doc, {
    batchId: "m-bwd",
    mapId: "dnd",
    actor: "human",
    reason: "drag D before B",
    createdAt: "2026-12-11T00:00:02.000Z",
    operations: [
      {
        type: "move_node",
        id: idD,
        newParentId: beforeBHit.newParentId,
        index: beforeBHit.index,
      },
    ],
  }).document;
  expect(movedBackward.nodes[doc.rootId]?.childIds).toEqual([
    idA,
    idD,
    idB,
    idC,
  ]);

  const insideBHit = hitTestDropTarget(
    doc,
    layout,
    { x: posB.x + posB.width / 2, y: posB.y + posB.height / 2 },
    [idD],
  );
  expect(insideBHit?.placement).toBe("inside");
  expect(insideBHit?.newParentId).toBe(idB);
  expect(insideBHit?.index).toBe(0);

  const multiAfterCHit = hitTestDropTarget(
    doc,
    layout,
    { x: posC.x + 20, y: posC.y + posC.height - 2 },
    [idA, idB],
  );
  if (!multiAfterCHit) throw new Error("Expected multi-drop after C");
  const multiMoved = applyMindPatchBatch(doc, {
    batchId: "m-multi",
    mapId: "dnd",
    actor: "human",
    reason: "multi-drag A,B after C",
    createdAt: "2026-12-11T00:00:03.000Z",
    operations: buildDropMoveOperations(doc, [idA, idB], multiAfterCHit),
  }).document;
  expect(multiMoved.nodes[doc.rootId]?.childIds).toEqual([idC, idA, idB, idD]);
});
