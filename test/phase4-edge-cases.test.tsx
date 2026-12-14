import { expect, open, test } from "nsh/test";
import { createMindMapController, worldToScreen } from "../src";

test("L2 controller pins dragged/drop-preview nodes under extreme virtualization, preserves primary copySubtree return, and anchors surviving ancestor on batch collapse", () => {
  const ctrl = createMindMapController({
    id: "edge",
    title: "Root",
    virtualizationThreshold: 1,
    overscanPx: 0,
    initialViewportSize: { width: 120, height: 80 },
    initialCamera: { panX: 20, panY: 20, zoom: 1.5 },
    now: () => "2026-12-11T02:00:00.000Z",
  });

  const a = ctrl.addChild(ctrl.document().rootId, "Branch A");
  const b = ctrl.addChild(ctrl.document().rootId, "Branch B");
  if (!a || !b) throw new Error("Expected A and B");
  const a1 = ctrl.addChild(a.nodeId, "Child A1");
  if (!a1) throw new Error("Expected A1");
  const a1a = ctrl.addChild(a1.nodeId, "Grandchild A1a");
  if (!a1a) throw new Error("Expected A1a");

  ctrl.selectMany([b.nodeId, a.nodeId]);
  expect(ctrl.selectedId()).toBe(a.nodeId);
  expect(ctrl.copySubtree()?.title).toBe("Branch A");

  const aPos0 = ctrl.layout().nodeMap.get(a.nodeId);
  if (!aPos0) throw new Error("Missing A layout");
  const aScreen0 = worldToScreen(
    { x: aPos0.x + aPos0.width / 2, y: aPos0.y + aPos0.height / 2 },
    ctrl.camera(),
  );

  ctrl.selectMany([a.nodeId, a1.nodeId]);
  expect(ctrl.selectedId()).toBe(a1.nodeId);
  ctrl.toggleCollapse();
  expect(ctrl.document().nodes[a.nodeId]?.collapsed).toBe(true);
  expect(ctrl.document().nodes[a1.nodeId]?.collapsed).toBe(true);

  const aPos1 = ctrl.layout().nodeMap.get(a.nodeId);
  if (!aPos1) throw new Error("Missing A layout after batch collapse");
  const aScreen1 = worldToScreen(
    { x: aPos1.x + aPos1.width / 2, y: aPos1.y + aPos1.height / 2 },
    ctrl.camera(),
  );
  expect(Math.abs(aScreen1.x - aScreen0.x)).toBeLessThan(1e-9);
  expect(Math.abs(aScreen1.y - aScreen0.y)).toBeLessThan(1e-9);

  ctrl.setCamera({ panX: -5000, panY: -5000, zoom: 1 });
  ctrl.select(a.nodeId);
  ctrl.startDrag(a.nodeId);
  const bPos = ctrl.layout().nodeMap.get(b.nodeId);
  if (!bPos) throw new Error("Missing B layout");
  ctrl.updateDragPreview({
    x: bPos.x + bPos.width / 2,
    y: bPos.y + bPos.height / 2,
  });
  const visibleIds = ctrl.visibleLayout().nodes.map((n) => n.id);
  expect(visibleIds).toContain(a.nodeId);
  expect(visibleIds).toContain(b.nodeId);
});

test("L3 MindMapCanvas handles drag from slot children, expand-pill drag guard, multi-touch interruption, mid-drag shortcut lockout, readOnly abort, and external unmount", async () => {
  const app = await open("./fixtures/Phase4CanvasHarness.tsx", {
    platform: "macos",
    width: 1280,
    height: 800,
  });
  const zoom = 1.2;

  await app.rightClick("id:mind-node-p4-b");
  await app.chooseMenuItem("Attach Demo Citation");
  expect(app.shows("id:slot-citation-p4-b")).toBe(true);
  expect(app.shows("id:slot-note-p4-b")).toBe(true);

  const slotBoxB = app.layout("id:slot-citation-p4-b");
  const nodeBoxC = app.layout("id:mind-node-p4-c");
  if (!slotBoxB || !nodeBoxC) throw new Error("Expected slot and target boxes");

  await app.dragAndHold("id:slot-citation-p4-b", {
    x:
      (nodeBoxC.x + nodeBoxC.width / 2 - (slotBoxB.x + slotBoxB.width / 2)) *
      zoom,
    y:
      (nodeBoxC.y + nodeBoxC.height / 2 - (slotBoxB.y + slotBoxB.height / 2)) *
      zoom,
  });
  expect(app.texts()).toContain("drag:p4-b");
  expect(app.texts()).toContain("preview:inside:p4-c");
  await app.keyboard.press("backspace");
  expect(app.texts()).toContain("drag:p4-b");
  await app.drop();
  expect(app.texts()).toContain("cKids:p4-b");

  await app.rightClick("id:mind-node-p4-c");
  await app.chooseMenuItem("Collapse");
  expect(app.shows("id:mind-expand-p4-c")).toBe(true);

  await app.dragAndHold("id:mind-expand-p4-c", { x: 0, y: -60 });
  expect(app.shows("id:mindmap-drop-preview-canvas")).toBe(false);
  expect(app.texts()).toContain("drag:");
  await app.drop();

  const boxA = app.layout("id:mind-node-p4-a");
  const boxC = app.layout("id:mind-node-p4-c");
  if (!boxA || !boxC) throw new Error("Expected A and C layouts");

  await app.touch([
    {
      id: 1,
      actions: [
        { type: "down", target: "id:mind-node-p4-a" },
        {
          type: "move",
          position: {
            x: boxA.width / 2,
            y: boxA.height / 2 + 30,
          },
        },
        { type: "pause", duration: 20 },
        { type: "up" },
      ],
    },
    {
      id: 2,
      actions: [
        { type: "pause", duration: 20 },
        { type: "pause", duration: 20 },
        { type: "down", target: "id:mind-node-p4-a" },
        { type: "pause", duration: 20 },
        { type: "up" },
      ],
    },
  ]);
  expect(app.shows("id:mindmap-drop-preview-canvas")).toBe(false);
  expect(app.texts()).toContain("drag:");
  expect(app.texts()).toContain("rootKids:p4-a,p4-c");

  await app.dragAndHold("id:mind-node-p4-a", {
    x: (boxC.x + boxC.width / 2 - (boxA.x + boxA.width / 2)) * zoom,
    y: (boxC.y + boxC.height / 2 - (boxA.y + boxA.height / 2)) * zoom,
  });
  expect(app.shows("id:mindmap-drop-preview-canvas")).toBe(true);
  await app.press("id:toggle-readonly");
  expect(app.texts()).toContain("ro:true");
  expect(app.shows("id:mindmap-drop-preview-canvas")).toBe(false);
  expect(app.texts()).toContain("drag:");
  await app.drop();
  expect(app.texts()).toContain("rootKids:p4-a,p4-c");

  await app.press("id:toggle-readonly");
  expect(app.texts()).toContain("ro:false");

  await app.dragAndHold("id:mind-node-p4-a", {
    x: (boxC.x + boxC.width / 2 - (boxA.x + boxA.width / 2)) * zoom,
    y: (boxC.y + boxC.height / 2 - (boxA.y + boxA.height / 2)) * zoom,
  });
  expect(app.shows("id:mindmap-drop-preview-canvas")).toBe(true);
  await app.press("id:ext-delete-a");
  expect(app.shows("id:mindmap-drop-preview-canvas")).toBe(false);
  expect(app.texts()).toContain("drag:");
  await app.drop();
});

test("L3 MindMapCanvas enforces Shift deselection truth, Mod+A/C/V shortcuts, root/readOnly context menu guards, and contextMenu={false} host bubbling", async () => {
  const app = await open("./fixtures/Phase4CanvasHarness.tsx", {
    platform: "macos",
    width: 1280,
    height: 800,
  });

  await app.press("id:mind-node-p4-a");
  expect(app.texts()).toContain("sel:p4-a");
  expect(app.texts()).toContain("hostSel:p4-a");
  expect(app.accessibility("id:mind-node-p4-a")?.selected).toBe(true);

  await app.keyboard.down("shift");
  await app.press("id:mind-node-p4-a");
  await app.keyboard.up("shift");
  expect(app.texts()).toContain("sel:");
  expect(app.accessibility("id:mind-node-p4-a")?.selected).toBe(false);

  await app.press("id:mind-node-p4-a");
  await app.keyboard.press("mod+c");
  await app.press("id:mind-node-p4-b");
  await app.keyboard.press("mod+v");
  expect(app.texts()).toContain("bKids:p4-node-1");

  await app.keyboard.press("mod+a");
  expect(app.texts()).toContain("sel:p4-root,p4-a,p4-b,p4-node-1,p4-c");

  await app.rightClick("id:mind-node-p4-root");
  const allSelectedMenu = app.menu();
  expect(
    allSelectedMenu?.find((item) => item.label === "Delete")?.disabled,
  ).toBe(false);
  await app.closeMenu();

  await app.press("id:mind-node-p4-root");
  expect(app.texts()).toContain("sel:p4-root");
  await app.rightClick("id:mind-node-p4-root");
  const rootMenu = app.menu();
  expect(rootMenu?.find((item) => item.label === "Add Sibling")?.disabled).toBe(
    true,
  );
  expect(rootMenu?.find((item) => item.label === "Delete")?.disabled).toBe(
    true,
  );
  await app.closeMenu();

  await app.press("id:toggle-readonly");
  await app.rightClick("id:mind-node-p4-b");
  const roMenu = app.menu();
  expect(roMenu?.find((item) => item.label === "Rename")?.disabled).toBe(true);
  expect(roMenu?.find((item) => item.label === "Copy Subtree")?.disabled).toBe(
    false,
  );
  expect(roMenu?.find((item) => item.label === "Delete")?.disabled).toBe(true);
  await app.closeMenu();

  await app.press("id:toggle-ctx-menu");
  expect(app.texts()).toContain("ctx:false");
  await app.rightClick("id:mind-node-p4-b");
  expect(app.menu()).toBeNull();
  expect(app.texts()).toContain("hostCtx:1");
  await app.rightClick("id:mindmap-backdrop");
  expect(app.menu()).toBeNull();
  expect(app.texts()).toContain("hostCtx:2");
});
