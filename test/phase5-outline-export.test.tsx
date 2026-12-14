import type { ImageEncodeOptions } from "nsh";
import { OffscreenCanvas } from "nsh";
import { expect, open, test } from "nsh/test";
import {
  applyMindPatchBatch,
  computeMindMapExportPlan,
  createMindMap,
  createMindMapController,
  exportMindMapPng,
  layoutMindMap,
  MAX_EXPORT_AREA_PX,
  MAX_EXPORT_SIDE_PX,
} from "../src";

test("L2 controller indentNodes and outdentNodes handle collapsed sibling expansion, multi-select hierarchy preservation, and multi-parent outdent ordering", () => {
  let seq = 0;
  const ctrl = createMindMapController({
    id: "outl",
    title: "Root",
    now: () => `2026-12-11T03:00:${String((seq += 1)).padStart(2, "0")}.000Z`,
  });

  const rootId = ctrl.document().rootId;
  expect(ctrl.canIndent(rootId)).toBe(false);
  expect(ctrl.canOutdent(rootId)).toBe(false);

  const a = ctrl.addChild(rootId, "A");
  const b = ctrl.addChild(rootId, "B");
  const c = ctrl.addChild(rootId, "C");
  if (!a || !b || !c) throw new Error("Expected A, B, C");
  const a1 = ctrl.addChild(a.nodeId, "A1");
  if (!a1) throw new Error("Expected A1");

  expect(ctrl.canIndent(a.nodeId)).toBe(false);
  expect(ctrl.canOutdent(a.nodeId)).toBe(false);

  ctrl.toggleCollapse(a.nodeId);
  expect(ctrl.document().nodes[a.nodeId]?.collapsed).toBe(true);

  ctrl.selectMany([c.nodeId, b.nodeId]);
  expect(ctrl.canIndent()).toBe(true);
  const indented = ctrl.indentNodes();
  expect(indented?.rejections).toEqual([]);
  expect(ctrl.document().nodes[a.nodeId]?.collapsed).toBe(false);
  expect(ctrl.document().nodes[a.nodeId]?.childIds).toEqual([
    a1.nodeId,
    b.nodeId,
    c.nodeId,
  ]);
  expect(ctrl.canOutdent()).toBe(true);

  ctrl.undo();
  expect(ctrl.document().nodes[a.nodeId]?.collapsed).toBe(true);
  expect(ctrl.document().nodes[rootId]?.childIds).toEqual([
    a.nodeId,
    b.nodeId,
    c.nodeId,
  ]);

  ctrl.selectMany([a.nodeId, b.nodeId, c.nodeId]);
  expect(ctrl.canIndent()).toBe(false);
  expect(ctrl.indentNodes()).toBeNull();

  ctrl.toggleCollapse(a.nodeId);
  const b1 = ctrl.addChild(b.nodeId, "B1");
  if (!b1) throw new Error("Expected B1");
  const a2 = ctrl.addChild(a.nodeId, "A2");
  if (!a2) throw new Error("Expected A2");

  ctrl.selectMany([b1.nodeId, a1.nodeId, a2.nodeId]);
  const outdented = ctrl.outdentNodes();
  expect(outdented?.rejections).toEqual([]);
  expect(ctrl.document().nodes[rootId]?.childIds).toEqual([
    a.nodeId,
    a1.nodeId,
    a2.nodeId,
    b.nodeId,
    b1.nodeId,
    c.nodeId,
  ]);
});

test("L3 MindMapOutline delivers mobile toolbar CRUD, Chinese IME inline rename, indent/outdent, keyboard navigation, and virtualized List recycling", async () => {
  const app = await open("./fixtures/MobileOutlineHarness.tsx", {
    platform: "ios",
    width: 390,
    height: 844,
  });

  expect(app.texts()).toContain("sel:mob-root");
  expect(app.enabled("id:outline-action-add-child")).toBe(true);
  expect(app.enabled("id:outline-action-add-sibling")).toBe(false);
  expect(app.enabled("id:outline-action-indent")).toBe(false);
  expect(app.enabled("id:outline-action-outdent")).toBe(false);
  expect(app.enabled("id:outline-action-delete")).toBe(false);

  await app.press("id:outline-node-mob-b");
  expect(app.texts()).toContain("sel:mob-b");
  expect(app.enabled("id:outline-action-indent")).toBe(true);
  expect(app.enabled("id:outline-action-outdent")).toBe(false);

  await app.press("id:outline-action-indent");
  expect(app.texts()).toContain("depths:mob-root:0|mob-a:1|mob-b:2");
  expect(app.enabled("id:outline-action-outdent")).toBe(true);

  await app.press("id:outline-action-rename");
  expect(app.count("id:outline-inline-input")).toBe(1);
  await app.compose("id:outline-inline-input", "zhang jie");
  await app.keyboard.press("escape");
  expect(app.count("id:outline-inline-input")).toBe(1);
  await app.compose("id:outline-inline-input", "");
  await app.clear("id:outline-inline-input");
  await app.type("id:outline-inline-input", "第二章（已缩进）");
  await app.press("id:outline-edit-commit");
  expect(app.count("id:outline-inline-input")).toBe(0);
  expect(app.texts()).toContain("第二章（已缩进）");

  await app.longPress("id:outline-node-mob-b");
  expect(app.count("id:outline-inline-input")).toBe(1);
  await app.clear("id:outline-inline-input");
  await app.type("id:outline-inline-input", "Canceled Title");
  await app.press("id:outline-edit-cancel");
  expect(app.count("id:outline-inline-input")).toBe(0);
  expect(app.texts()).toContain("第二章（已缩进）");
  expect(app.texts()).not.toContain("Canceled Title");

  await app.press("id:outline-action-outdent");
  expect(app.texts()).toContain("depths:mob-root:0|mob-a:1|mob-b:1");

  await app.press("id:outline-action-add-sibling");
  expect(app.texts()).toContain(
    "depths:mob-root:0|mob-a:1|mob-b:1|mob-node-1:1",
  );
  await app.press("id:outline-action-delete");
  expect(app.texts()).toContain("depths:mob-root:0|mob-a:1|mob-b:1");
  await app.press("id:outline-action-undo");
  expect(app.texts()).toContain(
    "depths:mob-root:0|mob-a:1|mob-b:1|mob-node-1:1",
  );
  await app.press("id:outline-action-redo");
  expect(app.texts()).toContain("depths:mob-root:0|mob-a:1|mob-b:1");

  await app.press("id:outline-node-mob-a");
  await app.press("id:mob-agent-cite");
  expect(app.shows("id:outline-ai-marker-mob-a")).toBe(true);
  expect(app.texts()).toContain("[c:3]");

  await app.press("id:mob-toggle-ro");
  expect(app.shows("id:mindmap-outline-toolbar")).toBe(false);
  await app.longPress("id:outline-node-mob-a");
  expect(app.count("id:outline-inline-input")).toBe(0);

  await app.press("id:mob-toggle-ro");
  await app.press("id:mob-seed-many");
  await app.scroll("id:mindmap-outline", 900);
  expect(app.texts().some((line) => line.startsWith("Topic "))).toBe(true);
});

test("exportMindMapPng computes 16384px/64MP quota-safe plans, records full 2D scene on real OffscreenCanvas, and forwards scale: 2 to convertToBlob", async () => {
  const base = createMindMap("exp", "Export Root", "2026-12-11T00:00:00.000Z");
  const doc = applyMindPatchBatch(base, {
    batchId: "exp-1",
    mapId: "exp",
    actor: "human",
    reason: "seed-export",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "exp-locked",
          parentId: base.rootId,
          title: "Locked Branch",
          badges: [{ label: "P0" }, { label: "Verified" }],
          collapsed: true,
          humanEdited: true,
          locked: true,
        },
      },
      {
        type: "create_node",
        node: {
          id: "exp-hidden",
          parentId: "exp-locked",
          title: "Hidden Leaf",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: false,
        },
      },
    ],
  }).document;

  const ctrl = createMindMapController({
    initialDocument: doc,
    layoutOptions: { mode: "mindmap-balanced" },
  });
  ctrl.applyBatch({
    batchId: "exp-ai",
    mapId: "exp",
    actor: "agent",
    reason: "add-ai-branch",
    createdAt: "2026-12-11T00:00:02.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "exp-ai-1",
          parentId: base.rootId,
          title: "Agent Synthesis",
          badges: [{ label: "AI" }],
          collapsed: false,
          humanEdited: false,
          locked: false,
        },
      },
    ],
  });

  const normalPlan = computeMindMapExportPlan(ctrl.layout());
  expect(normalPlan.scale).toBe(2);
  expect(normalPlan.contentZoom).toBe(1);
  expect(normalPlan.pixelWidth).toBe(normalPlan.canvasWidth * 2);

  const hugeSidePlan = computeMindMapExportPlan(
    { ...ctrl.layout(), width: 10_000, height: 6_000 },
    { scale: 2 },
  );
  expect(hugeSidePlan.pixelWidth).toBeLessThanOrEqual(MAX_EXPORT_SIDE_PX);
  expect(
    hugeSidePlan.pixelWidth * hugeSidePlan.pixelHeight,
  ).toBeLessThanOrEqual(MAX_EXPORT_AREA_PX);

  const extremePlan = computeMindMapExportPlan(
    { ...ctrl.layout(), width: 24_000, height: 5_000 },
    { scale: 2 },
  );
  expect(extremePlan.canvasWidth).toBeLessThanOrEqual(MAX_EXPORT_SIDE_PX);
  expect(extremePlan.contentZoom).toBeLessThan(1);
  expect(extremePlan.scale).toBe(1);

  await expect(exportMindMapPng(ctrl)).rejects.toMatchObject({
    code: "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM",
  });

  const recordedCalls: {
    width: number;
    height: number;
    encodeOptions?: ImageEncodeOptions;
  }[] = [];

  const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const blobFromCtrl = await exportMindMapPng(ctrl, {
    padding: 16,
    canvasFactory: (width, height) => {
      const real = new OffscreenCanvas(width, height);
      return {
        width,
        height,
        getContext: (id) => real.getContext(id),
        convertToBlob: async (encodeOptions) => {
          recordedCalls.push({ width, height, encodeOptions });
          return new Blob([pngBytes], { type: "image/png" });
        },
      };
    },
  });

  expect(blobFromCtrl.size).toBe(8);
  expect(blobFromCtrl.type).toBe("image/png");
  expect(recordedCalls).toHaveLength(1);
  expect(recordedCalls[0]?.encodeOptions).toEqual({
    type: "image/png",
    scale: 2,
  });

  const standaloneLayout = layoutMindMap(ctrl.document());
  const blobFromDoc = await exportMindMapPng(ctrl.document(), {
    scale: 3,
    transparentBackground: true,
    canvasFactory: (width, height) => {
      const real = new OffscreenCanvas(width, height);
      return {
        width,
        height,
        getContext: (id) => real.getContext(id),
        convertToBlob: async (encodeOptions) => {
          recordedCalls.push({ width, height, encodeOptions });
          return new Blob([pngBytes], { type: "image/png" });
        },
      };
    },
  });
  expect(blobFromDoc.size).toBe(8);
  expect(recordedCalls[1]?.width).toBe(Math.ceil(standaloneLayout.width));
  expect(recordedCalls[1]?.encodeOptions).toEqual({
    type: "image/png",
    scale: 3,
  });
});
