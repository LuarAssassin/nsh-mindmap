import { expect, test } from "nsh/test";
import { createMindMapController, screenToWorld, worldToScreen } from "../src";

test("createMindMapController manages CRUD, selection healing, inline editing, and measured-size cleanup", () => {
  let tick = 0;
  const ctrl = createMindMapController({
    id: "c1",
    title: "Root",
    now: () => `2026-12-11T00:00:${String((tick += 1)).padStart(2, "0")}.000Z`,
  });

  expect(ctrl.selectedId()).toBe("c1-root");
  expect(ctrl.addSibling()).toBeNull();

  const b1 = ctrl.addChild(undefined, "Branch 1");
  if (!b1) throw new Error("Expected Branch 1");
  expect(ctrl.selectedId()).toBe(b1.nodeId);

  const b2 = ctrl.addSibling(b1.nodeId, "Branch 2");
  const b3 = ctrl.addSibling(b2?.nodeId, "Branch 3");
  if (!b2 || !b3) throw new Error("Expected siblings");

  const leaf = ctrl.addChild(b1.nodeId, "Leaf 1.1");
  if (!leaf) throw new Error("Expected leaf");
  ctrl.recordNodeSize(leaf.nodeId, 220, 64);
  expect(ctrl.measuredSizes().has(leaf.nodeId)).toBe(true);

  expect(ctrl.startEditing(leaf.nodeId)).toBe(true);
  ctrl.setEditingDraft("Leaf 1.1 Edited");
  expect(ctrl.editing()?.draftTitle).toBe("Leaf 1.1 Edited");

  ctrl.toggleCollapse(b1.nodeId);
  expect(ctrl.document().nodes[b1.nodeId]?.collapsed).toBe(true);
  expect(ctrl.selectedId()).toBe(b1.nodeId);
  expect(ctrl.editing()).toBeNull();

  const autoExpandedChild = ctrl.addChild(b1.nodeId, "Leaf 1.2");
  if (!autoExpandedChild) throw new Error("Expected auto-expanded child");
  expect(ctrl.document().nodes[b1.nodeId]?.collapsed).toBe(false);
  expect(ctrl.selectedId()).toBe(autoExpandedChild.nodeId);

  ctrl.undo();
  expect(ctrl.document().nodes[b1.nodeId]?.collapsed).toBe(true);
  expect(ctrl.selectedId()).toBe(b1.nodeId);

  ctrl.toggleCollapse(b1.nodeId);
  ctrl.startEditing(b2.nodeId);
  expect(ctrl.commitEditing()).toBeNull();
  const undoBeforeRename = ctrl.undoCount();

  ctrl.startEditing(b2.nodeId);
  ctrl.setEditingDraft("Branch 2 Renamed");
  ctrl.commitEditing();
  expect(ctrl.undoCount()).toBe(undoBeforeRename + 1);
  expect(ctrl.document().nodes[b2.nodeId]?.title).toBe("Branch 2 Renamed");

  ctrl.select(b2.nodeId);
  ctrl.deleteNodes();
  expect(ctrl.selectedId()).toBe(b3.nodeId);

  ctrl.selectMany([b1.nodeId, leaf.nodeId]);
  const multiDel = ctrl.deleteNodes();
  expect(multiDel?.rejections).toEqual([]);
  expect(ctrl.measuredSizes().has(leaf.nodeId)).toBe(false);
  expect(ctrl.selectedId()).toBe(b3.nodeId);
});

test("createMindMapController anchors focus during AI co-editing, tracks non-rejected agent highlights, and zooms around cursor", () => {
  const ctrl = createMindMapController({
    id: "co",
    title: "Workspace",
    layoutOptions: { mode: "mindmap-balanced" },
    initialViewportSize: { width: 1280, height: 800 },
    initialCamera: { panX: 120, panY: 60, zoom: 1.5 },
    now: () => "2026-12-11T00:00:00.000Z",
  });

  const right = ctrl.addChild(ctrl.document().rootId, "Human Right");
  const left = ctrl.addChild(ctrl.document().rootId, "Left Anchor");
  if (!right || !left) throw new Error("Expected branches");

  ctrl.toggleLock(right.nodeId);
  ctrl.select(right.nodeId);

  const posBefore = ctrl.layout().nodeMap.get(right.nodeId);
  if (!posBefore) throw new Error("Missing posBefore");
  const screenBefore = worldToScreen(
    {
      x: posBefore.x + posBefore.width / 2,
      y: posBefore.y + posBefore.height / 2,
    },
    ctrl.camera(),
  );

  const agentResult = ctrl.applyBatch({
    batchId: "agent-stream-9",
    mapId: "co",
    actor: "agent",
    reason: "expand left research",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [
      {
        type: "update_node",
        id: right.nodeId,
        title: "Forbidden Overwrite",
      },
      {
        type: "create_node",
        node: {
          id: "ai-l1",
          parentId: left.nodeId,
          title: "AI Left 1",
          badges: [],
          collapsed: false,
          humanEdited: false,
          locked: false,
        },
      },
      {
        type: "create_node",
        node: {
          id: "ai-l2",
          parentId: "ai-l1",
          title: "AI Left 2",
          badges: [],
          collapsed: false,
          humanEdited: false,
          locked: false,
        },
      },
    ],
  });

  expect(agentResult.rejections).toHaveLength(1);
  expect(ctrl.agentHighlightIds().has(right.nodeId)).toBe(false);
  expect(ctrl.agentHighlightIds().has("ai-l1")).toBe(true);
  expect(ctrl.agentHighlightIds().has("ai-l2")).toBe(true);

  const posAfter = ctrl.layout().nodeMap.get(right.nodeId);
  if (!posAfter) throw new Error("Missing posAfter");
  const screenAfter = worldToScreen(
    {
      x: posAfter.x + posAfter.width / 2,
      y: posAfter.y + posAfter.height / 2,
    },
    ctrl.camera(),
  );
  expect(Math.abs(screenAfter.x - screenBefore.x)).toBeLessThan(1e-9);
  expect(Math.abs(screenAfter.y - screenBefore.y)).toBeLessThan(1e-9);

  expect(ctrl.navigate("left")).toBe(ctrl.document().rootId);
  expect(ctrl.navigate("left")).toBe(left.nodeId);
  expect(ctrl.navigate("left")).toBe("ai-l1");

  ctrl.undo();
  expect(ctrl.agentHighlightIds().size).toBe(0);
  expect(ctrl.selectedId()).toBe(left.nodeId);

  ctrl.redo();
  expect(ctrl.agentHighlightIds().has("ai-l1")).toBe(true);

  const cursor = { x: 420, y: 260 };
  const worldUnderCursorBefore = screenToWorld(cursor, ctrl.camera());
  ctrl.zoomBy(1.4, cursor);
  const worldUnderCursorAfter = screenToWorld(cursor, ctrl.camera());
  expect(
    Math.abs(worldUnderCursorAfter.x - worldUnderCursorBefore.x),
  ).toBeLessThan(1e-9);
  expect(
    Math.abs(worldUnderCursorAfter.y - worldUnderCursorBefore.y),
  ).toBeLessThan(1e-9);

  ctrl.copySubtree(left.nodeId);
  ctrl.toggleCollapse(right.nodeId);
  ctrl.pasteSubtree(undefined, right.nodeId);
  expect(ctrl.exportMarkdown()).toContain("AI Left 2");

  ctrl.importMarkdown("- Extra 1\n- Extra 2", { parentId: right.nodeId });
  expect(ctrl.exportMarkdown()).toContain("Extra 2");
  ctrl.undo();
  expect(ctrl.exportMarkdown()).not.toContain("Extra 2");
});

test("createMindMapController handles collapsed hiddenChildCount shape updates, empty paste/import guards, partial multi-select deletion, redo highlight pruning, and clamped fitToView centering", () => {
  const ctrl = createMindMapController({
    id: "adv",
    title: "Root Map",
    minZoom: 0.25,
    maxZoom: 3,
    now: () => "2026-12-11T00:00:00.000Z",
  });

  const a = ctrl.addChild(ctrl.document().rootId, "A");
  const b = ctrl.addChild(ctrl.document().rootId, "B");
  const c = ctrl.addChild(ctrl.document().rootId, "C");
  if (!a || !b || !c) throw new Error("Expected A, B, C");
  const aChild = ctrl.addChild(a.nodeId, "A1");
  if (!aChild) throw new Error("Expected A1");

  ctrl.toggleCollapse(a.nodeId);
  expect(ctrl.layout().nodeMap.get(a.nodeId)?.hiddenChildCount).toBe(1);

  const undoBeforeEmpty = ctrl.undoCount();
  expect(ctrl.pasteSubtree([], a.nodeId)).toBeNull();
  ctrl.importMarkdown("   \n  ", { parentId: a.nodeId });
  expect(ctrl.document().nodes[a.nodeId]?.collapsed).toBe(true);
  expect(ctrl.undoCount()).toBe(undoBeforeEmpty);

  ctrl.applyBatch({
    batchId: "ai-under-collapsed",
    mapId: "adv",
    actor: "agent",
    reason: "append under collapsed A",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "ai-hidden-2",
          parentId: a.nodeId,
          title: "A2",
          badges: [],
          collapsed: false,
          humanEdited: false,
          locked: false,
        },
      },
    ],
  });
  expect(ctrl.layout().nodeMap.get(a.nodeId)?.hiddenChildCount).toBe(2);
  expect(ctrl.agentHighlightIds().has("ai-hidden-2")).toBe(true);

  ctrl.deleteNodes(["ai-hidden-2"]);
  expect(ctrl.agentHighlightIds().has("ai-hidden-2")).toBe(false);
  ctrl.undo();
  ctrl.undo();
  ctrl.redo();
  expect(ctrl.agentHighlightIds().has("ai-hidden-2")).toBe(true);
  ctrl.redo();
  expect(ctrl.agentHighlightIds().has("ai-hidden-2")).toBe(false);

  ctrl.startEditing(b.nodeId);
  expect(ctrl.editing()?.nodeId).toBe(b.nodeId);
  ctrl.select(c.nodeId);
  expect(ctrl.editing()).toBeNull();

  ctrl.selectMany([a.nodeId, c.nodeId]);
  ctrl.deleteNodes([a.nodeId]);
  expect(ctrl.selectedIds()).toEqual([c.nodeId]);

  ctrl.select(c.nodeId);
  ctrl.setCamera({ panX: 50, panY: 30, zoom: 1.5 });
  const cPos0 = ctrl.layout().nodeMap.get(c.nodeId);
  if (!cPos0) throw new Error("Missing C pos");
  const cScreen0 = worldToScreen(
    { x: cPos0.x + cPos0.width / 2, y: cPos0.y + cPos0.height / 2 },
    ctrl.camera(),
  );
  ctrl.setLayoutOptions({ mode: "mindmap-balanced", horizontalGap: 140 });
  const cPos1 = ctrl.layout().nodeMap.get(c.nodeId);
  if (!cPos1) throw new Error("Missing C pos after options");
  const cScreen1 = worldToScreen(
    { x: cPos1.x + cPos1.width / 2, y: cPos1.y + cPos1.height / 2 },
    ctrl.camera(),
  );
  expect(Math.abs(cScreen1.x - cScreen0.x)).toBeLessThan(1e-9);
  expect(Math.abs(cScreen1.y - cScreen0.y)).toBeLessThan(1e-9);

  ctrl.setLayoutOptions({
    mode: "logic-right",
    defaultNodeWidth: 4000,
    padding: 0,
  });
  const fitted = ctrl.fitToView(
    { width: 800, height: 600 },
    { minZoom: 0.05, insetPx: 20 },
  );
  expect(fitted.zoom).toBe(0.25);
  const expectedPanX = (800 - ctrl.layout().width * 0.25) / 2;
  expect(Math.abs(fitted.panX - expectedPanX)).toBeLessThan(1e-9);

  ctrl.setViewportSize({ width: 500, height: 400 });
  ctrl.setLayoutOptions({ mode: "logic-right", defaultNodeWidth: 180 });
  ctrl.setCamera({ panX: -900, panY: -700, zoom: 1 });
  const revealed = ctrl.ensureNodeVisible(c.nodeId, {
    marginPx: 40,
    animated: true,
  });
  const cPos2 = ctrl.layout().nodeMap.get(c.nodeId);
  if (!cPos2) throw new Error("Missing C pos for ensureNodeVisible");
  const cScreenTopLeft = worldToScreen({ x: cPos2.x, y: cPos2.y }, revealed);
  expect(cScreenTopLeft.x).toBeGreaterThanOrEqual(40 - 1e-9);
  expect(cScreenTopLeft.y).toBeGreaterThanOrEqual(40 - 1e-9);
});
