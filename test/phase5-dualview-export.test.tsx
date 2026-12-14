import type { ImageEncodeOptions } from "nsh";
import { OffscreenCanvas } from "nsh";
import { expect, open, test } from "nsh/test";
import {
  applyMindPatchBatch,
  computeMindMapExportPlan,
  createMindMap,
  createMindMapController,
  exportMindMapPng,
  MAX_EXPORT_AREA_PX,
  MAX_EXPORT_SIDE_PX,
} from "../src";

test("Dual-view MindMapCanvas + MindMapOutline isolates singleton inline editor ownership, external host Input focus, and standalone MindMapOutline", async () => {
  const app = await open("./fixtures/OutlineEdgeHarness.tsx", {
    platform: "macos",
    width: 1180,
    height: 760,
  });

  await app.press("id:outline-node-dv-a");
  await app.keyboard.press("f2");
  expect(app.count("id:outline-inline-input")).toBe(1);
  expect(app.count("id:mindmap-inline-input")).toBe(0);
  await app.clear("id:outline-inline-input");
  await app.type("id:outline-inline-input", "Alpha From Outline");
  await app.keyboard.press("enter");
  expect(app.count("id:outline-inline-input")).toBe(0);
  expect(app.texts()).toContain(
    "dv-titles:dv-root=Dual Root|dv-a=Alpha From Outline|dv-b=Beta",
  );

  await app.press("id:mind-node-dv-b");
  await app.keyboard.press("f2");
  expect(app.count("id:mindmap-inline-input")).toBe(1);
  expect(app.count("id:outline-inline-input")).toBe(0);
  await app.clear("id:mindmap-inline-input");
  await app.type("id:mindmap-inline-input", "Beta From Canvas");
  await app.keyboard.press("enter");
  expect(app.count("id:mindmap-inline-input")).toBe(0);
  expect(app.texts()).toContain(
    "dv-titles:dv-root=Dual Root|dv-a=Alpha From Outline|dv-b=Beta From Canvas",
  );

  await app.press("id:dual-prog-edit");
  expect(
    app.count("id:mindmap-inline-input") + app.count("id:outline-inline-input"),
  ).toBe(1);
  await app.keyboard.press("escape");
  expect(
    app.count("id:mindmap-inline-input") + app.count("id:outline-inline-input"),
  ).toBe(0);

  await app.type("id:host-ext-input", "query");
  await app.keyboard.press("backspace");
  expect(app.texts()).toContain("host:quer");
  expect(app.texts()).toContain(
    "dv-titles:dv-root=Dual Root|dv-a=Alpha From Outline|dv-b=Beta From Canvas",
  );

  await app.press("id:outline-node-std-a");
  expect(app.texts()).toContain("std-sel:std-a");
  await app.press("id:outline-toggle-std-root");
  expect(app.texts()).toContain("std-tog:std-root");
  expect(app.shows("id:outline-node-std-a")).toBe(false);
});

test("exportMindMapPng handles non-finite bounds, MAX_VALUE padding, scale < 1 on oversized maps, sub-pixel scale floor, and custom dark/no-highlight export", async () => {
  const base = createMindMap("ep", "Root", "2026-12-11T00:00:00.000Z");
  const doc = applyMindPatchBatch(base, {
    batchId: "ep-1",
    mapId: "ep",
    actor: "human",
    reason: "seed",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "ep-narrow",
          parentId: base.rootId,
          title: "Supercalifragilistic Narrow Card",
          badges: [{ label: "P0" }, { label: "LongBadgeTag" }],
          collapsed: true,
          humanEdited: true,
          locked: true,
        },
      },
      {
        type: "create_node",
        node: {
          id: "ep-leaf",
          parentId: "ep-narrow",
          title: "Hidden",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: false,
        },
      },
    ],
  }).document;

  const ctrl = createMindMapController({ initialDocument: doc });
  ctrl.recordNodeSize("ep-narrow", 56, 36);
  ctrl.applyBatch({
    batchId: "ep-ai",
    mapId: "ep",
    actor: "agent",
    reason: "ai-add",
    createdAt: "2026-12-11T00:00:02.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "ep-ai-node",
          parentId: base.rootId,
          title: "AI Branch",
          badges: [],
          collapsed: false,
          humanEdited: false,
          locked: false,
        },
      },
    ],
  });

  const nonFinitePlan = computeMindMapExportPlan(
    {
      ...ctrl.layout(),
      width: Number.NaN,
      height: Number.POSITIVE_INFINITY,
    },
    { padding: Number.MAX_VALUE, scale: Number.NaN },
  );
  expect(Number.isFinite(nonFinitePlan.canvasWidth)).toBe(true);
  expect(Number.isFinite(nonFinitePlan.canvasHeight)).toBe(true);
  expect(Number.isFinite(nonFinitePlan.scale)).toBe(true);
  expect(Number.isFinite(nonFinitePlan.contentZoom)).toBe(true);
  expect(nonFinitePlan.pixelWidth).toBeGreaterThanOrEqual(1);
  expect(nonFinitePlan.pixelWidth).toBeLessThanOrEqual(MAX_EXPORT_SIDE_PX);
  expect(
    nonFinitePlan.pixelWidth * nonFinitePlan.pixelHeight,
  ).toBeLessThanOrEqual(MAX_EXPORT_AREA_PX);

  const downscaledPlan = computeMindMapExportPlan(
    { ...ctrl.layout(), width: 24_000, height: 5_000 },
    { scale: 0.5 },
  );
  expect(downscaledPlan.scale).toBe(0.5);
  expect(downscaledPlan.pixelWidth).toBeLessThanOrEqual(MAX_EXPORT_SIDE_PX);

  const microScalePlan = computeMindMapExportPlan(
    { ...ctrl.layout(), width: 100, height: 100 },
    { scale: 1e-6, padding: 0 },
  );
  expect(microScalePlan.scale).toBeGreaterThanOrEqual(0.01);
  expect(
    Math.round(microScalePlan.canvasWidth * microScalePlan.scale),
  ).toBeGreaterThanOrEqual(1);

  const captured: { encodeOptions?: ImageEncodeOptions }[] = [];
  const blob = await exportMindMapPng(ctrl, {
    backgroundColor: "#0f172a",
    includeAgentHighlights: false,
    padding: 8,
    scale: 1.5,
    canvasFactory: (width, height) => {
      const real = new OffscreenCanvas(width, height);
      return {
        width,
        height,
        getContext: (id) => real.getContext(id),
        convertToBlob: async (encodeOptions) => {
          captured.push({ encodeOptions });
          return new Blob([new Uint8Array([1, 2, 3, 4])], {
            type: "image/png",
          });
        },
      };
    },
  });
  expect(blob.size).toBe(4);
  expect(captured[0]?.encodeOptions).toEqual({
    type: "image/png",
    scale: 1.5,
  });
});
