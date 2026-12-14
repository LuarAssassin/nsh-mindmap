import { expect, open, test } from "nsh/test";

test("drives MindMapCanvas and MindMapOutline simultaneously from a single createMindMapController", async () => {
  const app = await open("./fixtures/DualViewHarness.tsx", {
    width: 1280,
    height: 800,
  });

  expect(app.texts()).toContain("Dual Engine");
  expect(app.texts()).toContain("Spatial Branch");
  expect(app.texts()).toContain("Deep Leaf");
  expect(app.texts()).toContain("selected:dual-root");

  await app.press("id:outline-node-dual-n-1");
  expect(app.texts()).toContain("selected:dual-n-1");

  await app.press("id:outline-toggle-dual-n-1");
  expect(app.texts()).not.toContain("Deep Leaf");
  expect(app.texts()).toContain("+1");

  await app.press("id:mind-expand-dual-n-1");
  expect(app.texts()).toContain("Deep Leaf");

  await app.press("id:action-add-child");
  expect(app.texts()).toContain("Added Via Controller");

  await app.press("id:action-undo");
  expect(app.texts()).not.toContain("Added Via Controller");

  await app.press("id:action-redo");
  expect(app.texts()).toContain("Added Via Controller");
});
