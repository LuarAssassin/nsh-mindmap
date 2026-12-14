import { expect, open, test } from "nsh/test";
import { createMindMapController, worldToScreen } from "../src";

test("L2 controller supports multi-select batch lock/collapse/copy, pre-order drag normalization, target focus anchoring, and no-op drop filtering", () => {
  let tick = 0;
  const ctrl = createMindMapController({
    id: "p4c",
    title: "Root",
    initialCamera: { panX: 80, panY: 50, zoom: 1.25 },
    now: () => `2026-12-11T01:00:${String((tick += 1)).padStart(2, "0")}.000Z`,
  });

  const a = ctrl.addChild(ctrl.document().rootId, "A");
  const b = ctrl.addChild(ctrl.document().rootId, "B");
  const c = ctrl.addChild(ctrl.document().rootId, "C");
  if (!a || !b || !c) throw new Error("Expected A, B, C");
  const a1 = ctrl.addChild(a.nodeId, "A1");
  const b1 = ctrl.addChild(b.nodeId, "B1");
  if (!a1 || !b1) throw new Error("Expected A1, B1");

  ctrl.toggleLock(a.nodeId);
  expect(ctrl.document().nodes[a.nodeId]?.locked).toBe(true);
  expect(ctrl.document().nodes[c.nodeId]?.locked).toBe(false);

  ctrl.selectMany([c.nodeId, a.nodeId]);
  const undoBeforeBatchLock = ctrl.undoCount();
  ctrl.toggleLock();
  expect(ctrl.undoCount()).toBe(undoBeforeBatchLock + 1);
  expect(ctrl.document().nodes[a.nodeId]?.locked).toBe(true);
  expect(ctrl.document().nodes[c.nodeId]?.locked).toBe(true);

  expect(ctrl.setLocked(true, [a.nodeId, c.nodeId])).toBeNull();
  expect(ctrl.undoCount()).toBe(undoBeforeBatchLock + 1);

  ctrl.toggleLock();
  expect(ctrl.document().nodes[a.nodeId]?.locked).toBe(false);
  expect(ctrl.document().nodes[c.nodeId]?.locked).toBe(false);

  ctrl.selectMany([a.nodeId, b.nodeId]);
  ctrl.toggleCollapse();
  expect(ctrl.document().nodes[a.nodeId]?.collapsed).toBe(true);
  expect(ctrl.document().nodes[b.nodeId]?.collapsed).toBe(true);
  ctrl.toggleCollapse();
  expect(ctrl.document().nodes[a.nodeId]?.collapsed).toBe(false);
  expect(ctrl.document().nodes[b.nodeId]?.collapsed).toBe(false);

  ctrl.selectMany([c.nodeId, a.nodeId, a1.nodeId]);
  const copied = ctrl.copySubtrees();
  expect(copied.map((s) => s.title)).toEqual(["A", "C"]);
  expect(ctrl.hasClipboard()).toBe(true);
  ctrl.pasteSubtree(undefined, b.nodeId);
  const bTitles = (ctrl.document().nodes[b.nodeId]?.childIds ?? []).map(
    (id) => ctrl.document().nodes[id]?.title,
  );
  expect(bTitles).toEqual(["B1", "A", "C"]);
  ctrl.undo();

  expect(ctrl.startDrag(ctrl.document().rootId)).toEqual([]);

  ctrl.selectMany([ctrl.document().rootId, c.nodeId, a.nodeId]);
  const dragging = ctrl.startDrag(c.nodeId);
  expect(dragging).toEqual([a.nodeId, c.nodeId]);

  ctrl.cancelDrag();
  ctrl.toggleCollapse(b.nodeId);
  expect(ctrl.document().nodes[b.nodeId]?.collapsed).toBe(true);

  const bPosBefore = ctrl.layout().nodeMap.get(b.nodeId);
  if (!bPosBefore) throw new Error("Missing B layout");
  const bScreenBefore = worldToScreen(
    {
      x: bPosBefore.x + bPosBefore.width / 2,
      y: bPosBefore.y + bPosBefore.height / 2,
    },
    ctrl.camera(),
  );

  ctrl.selectMany([c.nodeId, a.nodeId]);
  ctrl.startDrag(a.nodeId);
  const previewInsideB = ctrl.updateDragPreview({
    x: bPosBefore.x + bPosBefore.width / 2,
    y: bPosBefore.y + bPosBefore.height / 2,
  });
  expect(previewInsideB?.placement).toBe("inside");
  expect(previewInsideB?.targetId).toBe(b.nodeId);

  const undoBeforeDrop = ctrl.undoCount();
  const dropped = ctrl.commitDrop();
  expect(dropped?.rejections).toEqual([]);
  expect(ctrl.undoCount()).toBe(undoBeforeDrop + 1);
  expect(ctrl.draggingIds()).toEqual([]);
  expect(ctrl.dropPreview()).toBeNull();
  expect(ctrl.document().nodes[b.nodeId]?.collapsed).toBe(false);
  expect(ctrl.document().nodes[b.nodeId]?.childIds).toEqual([
    b1.nodeId,
    a.nodeId,
    c.nodeId,
  ]);

  const bPosAfter = ctrl.layout().nodeMap.get(b.nodeId);
  if (!bPosAfter) throw new Error("Missing B layout after drop");
  const bScreenAfter = worldToScreen(
    {
      x: bPosAfter.x + bPosAfter.width / 2,
      y: bPosAfter.y + bPosAfter.height / 2,
    },
    ctrl.camera(),
  );
  expect(Math.abs(bScreenAfter.x - bScreenBefore.x)).toBeLessThan(1e-9);
  expect(Math.abs(bScreenAfter.y - bScreenBefore.y)).toBeLessThan(1e-9);

  ctrl.undo();
  expect(ctrl.document().nodes[b.nodeId]?.collapsed).toBe(true);
  expect(ctrl.document().nodes[ctrl.document().rootId]?.childIds).toEqual([
    a.nodeId,
    b.nodeId,
    c.nodeId,
  ]);

  const bPosRestored = ctrl.layout().nodeMap.get(b.nodeId);
  if (!bPosRestored) throw new Error("Missing B restored layout");
  ctrl.select(a.nodeId);
  ctrl.startDrag(a.nodeId);
  const noOpPreview = ctrl.updateDragPreview({
    x: bPosRestored.x + 20,
    y: bPosRestored.y + 2,
  });
  expect(noOpPreview?.placement).toBe("before");
  const undoBeforeNoOp = ctrl.undoCount();
  expect(ctrl.commitDrop()).toBeNull();
  expect(ctrl.undoCount()).toBe(undoBeforeNoOp);
});

test("L3 MindMapCanvas supports node drag-and-drop with live dashed snap preview Canvas, sibling reorder, inside reparent, and Escape cancel", async () => {
  const app = await open("./fixtures/Phase4CanvasHarness.tsx", {
    platform: "macos",
    width: 1280,
    height: 800,
  });

  const zoom = 1.2;
  expect(app.texts()).toContain("zoom:1.20");
  expect(app.texts()).toContain("rootKids:p4-a,p4-b,p4-c");
  expect(app.shows("id:mindmap-drop-preview-canvas")).toBe(false);

  const boxA0 = app.layout("id:mind-node-p4-a");
  const boxB0 = app.layout("id:mind-node-p4-b");
  if (!boxA0 || !boxB0) throw new Error("Expected node layouts");

  const dxToCenterB =
    (boxB0.x + boxB0.width / 2 - (boxA0.x + boxA0.width / 2)) * zoom;
  const dyToCenterB =
    (boxB0.y + boxB0.height / 2 - (boxA0.y + boxA0.height / 2)) * zoom;

  await app.dragAndHold("id:mind-node-p4-a", {
    x: dxToCenterB,
    y: dyToCenterB,
  });
  expect(app.shows("id:mindmap-drop-preview-canvas")).toBe(true);
  expect(app.texts()).toContain("drag:p4-a");
  expect(app.texts()).toContain("preview:inside:p4-b");
  expect(
    Math.abs((app.viewStyle("id:mind-node-p4-a")?.opacity ?? 0) - 0.45),
  ).toBeLessThan(1e-5);

  await app.drop();
  expect(app.shows("id:mindmap-drop-preview-canvas")).toBe(false);
  expect(app.texts()).toContain("rootKids:p4-b,p4-c");
  expect(app.texts()).toContain("bKids:p4-a");

  await app.keyboard.press("mod+z");
  expect(app.texts()).toContain("rootKids:p4-a,p4-b,p4-c");
  expect(app.texts()).toContain("bKids:");

  const boxA1 = app.layout("id:mind-node-p4-a");
  const boxC1 = app.layout("id:mind-node-p4-c");
  if (!boxA1 || !boxC1) throw new Error("Expected restored layouts");

  const dxToBottomC =
    (boxC1.x + boxC1.width / 2 - (boxA1.x + boxA1.width / 2)) * zoom;
  const dyToBottomC =
    (boxC1.y + boxC1.height - 3 - (boxA1.y + boxA1.height / 2)) * zoom;

  await app.dragAndHold("id:mind-node-p4-a", {
    x: dxToBottomC,
    y: dyToBottomC,
  });
  expect(app.shows("id:mindmap-drop-preview-canvas")).toBe(true);
  expect(app.texts()).toContain("preview:after:p4-c");
  await app.drop();
  expect(app.texts()).toContain("rootKids:p4-b,p4-c,p4-a");

  const boxB2 = app.layout("id:mind-node-p4-b");
  const boxC2 = app.layout("id:mind-node-p4-c");
  if (!boxB2 || !boxC2) throw new Error("Expected post-reorder layouts");

  await app.dragAndHold("id:mind-node-p4-b", {
    x: (boxC2.x + boxC2.width / 2 - (boxB2.x + boxB2.width / 2)) * zoom,
    y: (boxC2.y + boxC2.height / 2 - (boxB2.y + boxB2.height / 2)) * zoom,
  });
  expect(app.shows("id:mindmap-drop-preview-canvas")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("id:mindmap-drop-preview-canvas")).toBe(false);
  expect(app.texts()).toContain("drag:");
  await app.drop();
  expect(app.texts()).toContain("rootKids:p4-b,p4-c,p4-a");
});

test("L3 MindMapCanvas supports Shift multi-select, native Menu.popup context menus, generic host node slots, and AI batch glow markers", async () => {
  const app = await open("./fixtures/Phase4CanvasHarness.tsx", {
    platform: "macos",
    width: 1280,
    height: 800,
  });

  await app.press("id:mind-node-p4-a");
  expect(app.texts()).toContain("sel:p4-a");

  await app.keyboard.down("shift");
  await app.press("id:mind-node-p4-c");
  await app.keyboard.up("shift");
  expect(app.texts()).toContain("sel:p4-a,p4-c");

  await app.rightClick("id:mind-node-p4-c");
  const multiMenu = app.menu();
  expect(multiMenu).not.toBeNull();
  const renameEntry = multiMenu?.find((entry) => entry.label === "Rename");
  const lockEntry = multiMenu?.find((entry) => entry.label === "Lock");
  expect(renameEntry?.disabled).toBe(true);
  expect(lockEntry?.disabled).toBe(false);

  await app.chooseMenuItem("Lock");
  expect(app.shows("id:mind-lock-marker-p4-a")).toBe(true);
  expect(app.shows("id:mind-lock-marker-p4-c")).toBe(true);

  await app.rightClick("id:mind-node-p4-b");
  expect(app.texts()).toContain("sel:p4-b");
  const singleMenu = app.menu();
  expect(
    singleMenu?.some((entry) => entry.label === "Attach Demo Citation"),
  ).toBe(true);
  await app.chooseMenuItem("Attach Demo Citation");

  expect(app.shows("id:mind-ai-marker-p4-b")).toBe(true);
  expect(app.shows("id:slot-citation-p4-b")).toBe(true);
  expect(app.texts()).toContain("[cite:2]");
  expect(app.texts()).toContain("Synthesized by Agent");

  await app.press("id:slot-citation-p4-b");
  expect(app.texts()).toContain("citedClicks:1");

  await app.press("id:mind-node-p4-b");
  await app.keyboard.down("shift");
  await app.press("id:mind-node-p4-a");
  await app.keyboard.up("shift");
  expect(app.texts()).toContain("sel:p4-b,p4-a");

  const multiBoxA = app.layout("id:mind-node-p4-a");
  const multiBoxC = app.layout("id:mind-node-p4-c");
  if (!multiBoxA || !multiBoxC) throw new Error("Expected A and C boxes");
  await app.drag("id:mind-node-p4-a", {
    x:
      (multiBoxC.x +
        multiBoxC.width / 2 -
        (multiBoxA.x + multiBoxA.width / 2)) *
      1.2,
    y:
      (multiBoxC.y +
        multiBoxC.height / 2 -
        (multiBoxA.y + multiBoxA.height / 2)) *
      1.2,
  });
  expect(app.texts()).toContain("rootKids:p4-c");

  await app.rightClick("id:mindmap-backdrop");
  const backdropMenu = app.menu();
  expect(backdropMenu?.some((entry) => entry.label === "Select All")).toBe(
    true,
  );
  await app.chooseMenuItem("Select All");
  expect(app.texts()).toContain("sel:p4-root,p4-c,p4-a,p4-b");
});
