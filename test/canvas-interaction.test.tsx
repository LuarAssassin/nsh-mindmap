import { expect, open, test } from "nsh/test";

test("supports Xmind keyboard flow, singleton Input Chinese IME editing, node-switch blur isolation, and blank-canvas drag pan", async () => {
  const app = await open("./fixtures/DesktopCanvasHarness.tsx", {
    width: 1280,
    height: 800,
  });

  expect(app.texts()).toContain("Central Topic");
  expect(app.texts()).toContain("sel:desk-root");
  expect(app.texts()).toContain("count:4");
  expect(app.count("id:mindmap-inline-input")).toBe(0);

  await app.keyboard.press("right");
  expect(app.texts()).toContain("sel:desk-n-1");

  await app.keyboard.press("space");
  expect(app.texts()).not.toContain("Right Child");
  expect(app.texts()).toContain("+1");

  await app.keyboard.press("space");
  expect(app.texts()).toContain("Right Child");

  await app.keyboard.press("mod+l");
  expect(app.texts()).toContain("locked:true");

  await app.keyboard.press("f2");
  expect(app.count("id:mindmap-inline-input")).toBe(1);
  expect(app.value("id:mindmap-inline-input")).toBe("Right Branch");

  await app.compose("id:mindmap-inline-input", "si wei");
  await app.keyboard.press("escape");
  expect(app.count("id:mindmap-inline-input")).toBe(1);
  await app.compose("id:mindmap-inline-input", "");

  await app.clear("id:mindmap-inline-input");
  await app.type("id:mindmap-inline-input", "思维导图分支");
  await app.submit("id:mindmap-inline-input");

  expect(app.count("id:mindmap-inline-input")).toBe(0);
  expect(app.texts()).toContain("思维导图分支");

  await app.keyboard.press("f2");
  expect(app.count("id:mindmap-inline-input")).toBe(1);
  await app.clear("id:mindmap-inline-input");
  await app.type("id:mindmap-inline-input", "Discarded Draft");
  await app.keyboard.press("escape");
  expect(app.count("id:mindmap-inline-input")).toBe(0);
  expect(app.texts()).toContain("思维导图分支");
  expect(app.texts()).not.toContain("Discarded Draft");

  await app.keyboard.press("f2");
  await app.clear("id:mindmap-inline-input");
  await app.type("id:mindmap-inline-input", "切走自动保存");
  await app.press("id:switch-edit-left");
  expect(app.count("id:mindmap-inline-input")).toBe(1);
  expect(app.texts()).toContain("editing:desk-n-3");
  expect(app.texts()).toContain("切走自动保存");

  await app.clear("id:mindmap-inline-input");
  await app.type("id:mindmap-inline-input", "左侧背板收口");
  await app.press("id:mindmap-backdrop", { position: { x: 20, y: 20 } });
  expect(app.count("id:mindmap-inline-input")).toBe(0);
  expect(app.texts()).toContain("左侧背板收口");

  await app.keyboard.press("tab");
  expect(app.texts()).toContain("count:5");
  await app.keyboard.press("f2");
  await app.type("id:mindmap-inline-input", "First New");
  await app.submit("id:mindmap-inline-input");

  await app.keyboard.press("enter");
  expect(app.texts()).toContain("count:6");
  await app.keyboard.press("f2");
  await app.type("id:mindmap-inline-input", "Second Sibling");
  await app.submit("id:mindmap-inline-input");
  expect(app.texts()).toContain("Second Sibling");

  await app.keyboard.press("backspace");
  expect(app.texts()).toContain("count:5");
  expect(app.texts()).not.toContain("Second Sibling");

  await app.keyboard.press("mod+z");
  expect(app.texts()).toContain("count:6");
  expect(app.texts()).toContain("Second Sibling");

  await app.keyboard.press("mod+shift+z");
  expect(app.texts()).toContain("count:5");
  expect(app.texts()).not.toContain("Second Sibling");

  await app.drag("id:mindmap-backdrop", { x: 140, y: 80 });
  expect(app.texts()).not.toContain("pan:0,0");

  await app.keyboard.press("mod+0");
  expect(app.texts()).not.toContain("pan:140,80");
});

test("isolates focus-scoped shortcuts across multiple canvases, readOnly canvases, and external host inputs", async () => {
  const app = await open("./fixtures/FocusIsolationHarness.tsx", {
    width: 1280,
    height: 800,
  });

  expect(app.texts()).toContain("priCount:1");
  expect(app.texts()).toContain("secCount:1");
  expect(app.texts()).toContain("roCount:1");

  await app.type("id:host-search-input", "query");
  expect(app.value("id:host-search-input")).toBe("query");
  await app.keyboard.press("escape");
  expect(app.texts()).toContain("priCount:1");
  expect(app.texts()).toContain("secCount:1");

  await app.press("id:mind-node-sec-root");
  await app.keyboard.press("tab");
  expect(app.texts()).toContain("priCount:1");
  expect(app.texts()).toContain("secCount:2");

  await app.press("id:mind-node-pri-root");
  await app.keyboard.press("tab");
  expect(app.texts()).toContain("priCount:2");
  expect(app.texts()).toContain("secCount:2");

  await app.press("id:host-toolbar-button");
  expect(app.texts()).toContain("btnClicks:1");
  await app.keyboard.press("tab");
  expect(app.texts()).toContain("priCount:2");
  expect(app.texts()).toContain("secCount:2");

  await app.press("id:mind-node-ro-root");
  await app.keyboard.press("tab");
  await app.keyboard.press("f2");
  expect(app.texts()).toContain("roCount:1");
  expect(app.count("id:mindmap-inline-input")).toBe(0);
});
