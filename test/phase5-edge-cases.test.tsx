import { computed, effect, signal } from "nsh";
import { expect, open, test } from "nsh/test";
import { createMindMapController, worldToScreen } from "../src";

test("L2 outline-commands handles cross-parent multi-level outdent indices, stationary parent focus anchoring, no-op edit preservation, and lazy canIndent reactivity", () => {
  let seq = 0;
  const ctrl = createMindMapController({
    id: "oe",
    title: "Root",
    now: () => `2026-12-11T04:00:${String((seq += 1)).padStart(2, "0")}.000Z`,
  });
  ctrl.setViewportSize({ width: 900, height: 600 });

  const rootId = ctrl.document().rootId;
  const a = ctrl.addChild(rootId, "A")!;
  const b = ctrl.addChild(a.nodeId, "B")!;
  const c = ctrl.addChild(a.nodeId, "C")!;
  const d = ctrl.addChild(a.nodeId, "D")!;
  const c1 = ctrl.addChild(c.nodeId, "C1")!;

  ctrl.selectMany([b.nodeId, c1.nodeId]);
  const res1 = ctrl.outdentNodes();
  expect(res1?.rejections).toEqual([]);
  expect(ctrl.document().nodes[rootId]?.childIds).toEqual([a.nodeId, b.nodeId]);
  expect(ctrl.document().nodes[a.nodeId]?.childIds).toEqual([
    c.nodeId,
    c1.nodeId,
    d.nodeId,
  ]);

  ctrl.undo();
  const e = ctrl.addChild(a.nodeId, "E")!;
  const e1 = ctrl.addChild(e.nodeId, "E1")!;
  ctrl.applyBatch({
    batchId: "reorder-seed",
    mapId: "oe",
    actor: "human",
    reason: "seed-order",
    createdAt: "2026-12-11T04:01:00.000Z",
    operations: [
      { type: "move_node", id: c.nodeId, newParentId: a.nodeId, index: 0 },
      { type: "move_node", id: b.nodeId, newParentId: a.nodeId, index: 1 },
      { type: "move_node", id: e.nodeId, newParentId: a.nodeId, index: 2 },
      { type: "move_node", id: d.nodeId, newParentId: a.nodeId, index: 3 },
    ],
  });
  expect(ctrl.document().nodes[a.nodeId]?.childIds).toEqual([
    c.nodeId,
    b.nodeId,
    e.nodeId,
    d.nodeId,
  ]);

  ctrl.selectMany([c1.nodeId, b.nodeId, e1.nodeId]);
  const res2 = ctrl.outdentNodes();
  expect(res2?.rejections).toEqual([]);
  expect(ctrl.document().nodes[a.nodeId]?.childIds).toEqual([
    c.nodeId,
    c1.nodeId,
    e.nodeId,
    e1.nodeId,
    d.nodeId,
  ]);

  const anchorParentBeforeIndent = ctrl.layout().nodeMap.get(c.nodeId)!;
  const screenBeforeIndent = worldToScreen(
    { x: anchorParentBeforeIndent.x, y: anchorParentBeforeIndent.y },
    ctrl.camera(),
  );
  ctrl.select(c1.nodeId);
  ctrl.indentNodes();
  const anchorParentAfterIndent = ctrl.layout().nodeMap.get(c.nodeId)!;
  const screenAfterIndent = worldToScreen(
    { x: anchorParentAfterIndent.x, y: anchorParentAfterIndent.y },
    ctrl.camera(),
  );
  expect(Math.abs(screenAfterIndent.x - screenBeforeIndent.x)).toBeLessThan(
    1e-9,
  );
  expect(Math.abs(screenAfterIndent.y - screenBeforeIndent.y)).toBeLessThan(
    1e-9,
  );

  const screenBeforeOutdent = worldToScreen(
    { x: anchorParentAfterIndent.x, y: anchorParentAfterIndent.y },
    ctrl.camera(),
  );
  ctrl.outdentNodes(c1.nodeId);
  const anchorParentAfterOutdent = ctrl.layout().nodeMap.get(c.nodeId)!;
  const screenAfterOutdent = worldToScreen(
    { x: anchorParentAfterOutdent.x, y: anchorParentAfterOutdent.y },
    ctrl.camera(),
  );
  expect(Math.abs(screenAfterOutdent.x - screenBeforeOutdent.x)).toBeLessThan(
    1e-9,
  );
  expect(Math.abs(screenAfterOutdent.y - screenBeforeOutdent.y)).toBeLessThan(
    1e-9,
  );

  ctrl.startEditing(a.nodeId, "outline");
  ctrl.setEditingDraft("Keep This Draft");
  expect(ctrl.indentNodes(rootId)).toBeNull();
  expect(ctrl.outdentNodes(a.nodeId)).toBeNull();
  expect(ctrl.editing()).toEqual({
    nodeId: a.nodeId,
    draftTitle: "Keep This Draft",
    surface: "outline",
  });
  ctrl.cancelEditing();

  let indentRuns = 0;
  let outdentRuns = 0;
  const watchActive = signal(true);
  const fixedCanIndent = computed(() => {
    indentRuns += 1;
    return ctrl.canIndent(d.nodeId);
  });
  const fixedCanOutdent = computed(() => {
    outdentRuns += 1;
    return ctrl.canOutdent(d.nodeId);
  });
  effect(() => {
    if (!watchActive()) return;
    void fixedCanIndent();
    void fixedCanOutdent();
  });
  expect(indentRuns).toBe(1);
  expect(outdentRuns).toBe(1);
  ctrl.select(a.nodeId);
  ctrl.select(c.nodeId);
  ctrl.selectMany([a.nodeId, b.nodeId]);
  expect(indentRuns).toBe(1);
  expect(outdentRuns).toBe(1);
  watchActive.set(false);
});

test("L3 MindMapOutline supports full keyboard shortcut suite, multi-select+root Tab indent, readOnly mid-edit cancel, and scroll-offscreen mid-edit auto-commit", async () => {
  const app = await open("./fixtures/MobileOutlineHarness.tsx", {
    platform: "macos",
    width: 420,
    height: 760,
  });

  expect(app.texts()).toContain("sel:mob-root");
  await app.keyboard.press("down");
  expect(app.texts()).toContain("sel:mob-a");
  await app.keyboard.press("down");
  expect(app.texts()).toContain("sel:mob-b");
  await app.keyboard.press("up");
  expect(app.texts()).toContain("sel:mob-a");

  await app.keyboard.press("enter");
  expect(app.texts()).toContain("sel:mob-node-1");
  expect(app.texts()).toContain(
    "depths:mob-root:0|mob-a:1|mob-node-1:1|mob-b:1",
  );

  await app.keyboard.press("tab");
  expect(app.texts()).toContain(
    "depths:mob-root:0|mob-a:1|mob-node-1:2|mob-b:1",
  );

  await app.keyboard.press("left");
  expect(app.texts()).toContain("sel:mob-a");
  await app.keyboard.press("left");
  expect(app.texts()).toContain("depths:mob-root:0|mob-a:1|mob-b:1");
  expect(app.texts()).toContain("+1");

  await app.keyboard.press("right");
  expect(app.texts()).toContain(
    "depths:mob-root:0|mob-a:1|mob-node-1:2|mob-b:1",
  );
  await app.keyboard.press("right");
  expect(app.texts()).toContain("sel:mob-node-1");

  await app.keyboard.press("shift+tab");
  expect(app.texts()).toContain(
    "depths:mob-root:0|mob-a:1|mob-node-1:1|mob-b:1",
  );

  await app.keyboard.press("backspace");
  expect(app.texts()).toContain("depths:mob-root:0|mob-a:1|mob-b:1");

  await app.press("id:outline-node-mob-a");
  await app.keyboard.press("f2");
  expect(app.count("id:outline-inline-input")).toBe(1);
  await app.clear("id:outline-inline-input");
  await app.type("id:outline-inline-input", "Chapter One");
  await app.keyboard.press("enter");
  expect(app.count("id:outline-inline-input")).toBe(0);
  expect(app.texts()).toContain("Chapter One");

  await app.keyboard.press("cmd+l");
  expect(app.shows("id:outline-lock-marker-mob-a")).toBe(true);
  await app.keyboard.press("cmd+l");
  expect(app.shows("id:outline-lock-marker-mob-a")).toBe(false);

  await app.keyboard.press("cmd+c");
  await app.keyboard.press("cmd+v");
  expect(
    app.texts().filter((line) => line === "Chapter One").length,
  ).toBeGreaterThanOrEqual(2);
  await app.keyboard.press("cmd+z");
  expect(app.texts().filter((line) => line === "Chapter One")).toHaveLength(1);
  await app.keyboard.press("cmd+shift+z");
  expect(
    app.texts().filter((line) => line === "Chapter One").length,
  ).toBeGreaterThanOrEqual(2);
  await app.keyboard.press("cmd+z");

  await app.keyboard.press("cmd+a");
  expect(app.texts()).toContain("sel:mob-root,mob-a,mob-b");

  await app.press("id:outline-node-mob-b");
  await app.keyboard.down("shift");
  await app.press("id:outline-node-mob-root");
  await app.keyboard.up("shift");
  expect(app.texts()).toContain("sel:mob-b,mob-root");
  await app.keyboard.press("tab");
  expect(app.texts()).toContain("depths:mob-root:0|mob-a:1|mob-b:2");
  await app.press("id:outline-node-mob-b");
  await app.keyboard.press("shift+tab");
  expect(app.texts()).toContain("depths:mob-root:0|mob-a:1|mob-b:1");

  await app.press("id:outline-toggle-mob-root");
  expect(app.texts()).toContain("depths:mob-root:0");
  await app.keyboard.press("space");
  expect(app.texts()).toContain("depths:mob-root:0|mob-a:1|mob-b:1");

  await app.press("id:outline-node-mob-b");
  await app.press("id:outline-action-rename");
  expect(app.count("id:outline-inline-input")).toBe(1);
  await app.clear("id:outline-inline-input");
  await app.type("id:outline-inline-input", "Aborted By ReadOnly");
  await app.press("id:mob-toggle-ro");
  expect(app.count("id:outline-inline-input")).toBe(0);
  expect(app.texts()).not.toContain("Aborted By ReadOnly");
  expect(app.texts()).toContain("Chapter 2");
  await app.press("id:outline-node-mob-b");
  await app.keyboard.press("up");
  expect(app.texts()).toContain("sel:mob-a");
  await app.press("id:mob-toggle-ro");

  await app.press("id:mob-seed-many");
  await app.press("id:outline-node-mob-a");
  await app.press("id:outline-action-rename");
  expect(app.count("id:outline-inline-input")).toBe(1);
  await app.clear("id:outline-inline-input");
  await app.type("id:outline-inline-input", "AutoSaved Offscreen");
  await app.scroll("id:mindmap-outline", 1500);
  expect(app.count("id:outline-inline-input")).toBe(0);
  const bottomTopic = app.texts().find((line) => line.startsWith("Topic "));
  expect(bottomTopic).toBeDefined();
  const bottomNum = bottomTopic!.slice("Topic ".length);
  await app.press(`id:outline-node-mob-extra-${bottomNum}`);
  expect(app.texts()).toContain(`sel:mob-extra-${bottomNum}`);
  await app.scroll("id:mindmap-outline", -1500);
  expect(app.texts()).toContain("AutoSaved Offscreen");
  await app.press("id:outline-node-mob-root");
  await app.keyboard.press("down");
  expect(app.texts()).toContain("sel:mob-a");
});
