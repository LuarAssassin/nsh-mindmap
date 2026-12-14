import { expect, open, test } from "nsh/test";
import { applyMindPatchBatch, createMindMap, layoutMindMap } from "../src/core";

test("protects human-locked nodes from agent overwrites while allowing child additions", () => {
  const base = createMindMap("m1", "Root", "2026-12-11T00:00:00.000Z");
  const seeded = applyMindPatchBatch(base, {
    batchId: "b1",
    mapId: "m1",
    actor: "human",
    reason: "create locked branch",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "branch-1",
          parentId: "m1-root",
          title: "My Curated Title",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: true,
        },
      },
    ],
  });
  expect(seeded.appliedCount).toBe(1);

  const agentAttempt = applyMindPatchBatch(seeded.document, {
    batchId: "b2",
    mapId: "m1",
    actor: "agent",
    reason: "compile new chat",
    createdAt: "2026-12-11T00:00:02.000Z",
    operations: [
      {
        type: "update_node",
        id: "branch-1",
        title: "Agent Overwrite",
      },
      {
        type: "create_node",
        node: {
          id: "leaf-1",
          parentId: "branch-1",
          title: "Compiled Child",
          badges: [{ label: "L1" }],
          collapsed: false,
          humanEdited: false,
          locked: false,
        },
      },
    ],
  });

  expect(agentAttempt.rejections).toHaveLength(1);
  expect(agentAttempt.rejections[0]?.reason).toBe("locked-by-human");
  expect(agentAttempt.document.nodes["branch-1"]?.title).toBe(
    "My Curated Title",
  );
  expect(agentAttempt.document.nodes["leaf-1"]?.parentId).toBe("branch-1");

  const laidOut = layoutMindMap(agentAttempt.document);
  expect(laidOut.nodes).toHaveLength(3);
  expect(laidOut.edges).toHaveLength(2);
});

test("mounts MindMapCanvas natively with nodes and badges", async () => {
  const app = await open("../App.tsx", {
    width: 1280,
    height: 800,
  });
  expect(app.texts()).toContain("NSH MindMap");
  expect(app.texts()).toContain("Carbon Nanotube");
  expect(app.texts()).toContain("100 GPa");
  expect(app.texts()).toContain("Space Elevator");
  await app.press("id:mind-node-n-1");
});
