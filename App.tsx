import { mount } from "nsh";
import {
  applyMindPatchBatch,
  createMindMap,
  createMindMapController,
  MindMapCanvas,
} from "./src";

const initial = applyMindPatchBatch(
  createMindMap("demo", "NSH MindMap", "2026-12-11T00:00:00.000Z"),
  {
    batchId: "b1",
    mapId: "demo",
    actor: "agent",
    reason: "seed",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "n-1",
          parentId: "demo-root",
          title: "Carbon Nanotube",
          badges: [{ label: "100 GPa" }],
          collapsed: false,
          humanEdited: false,
          locked: false,
        },
      },
      {
        type: "create_node",
        node: {
          id: "n-2",
          parentId: "demo-root",
          title: "Space Elevator",
          badges: [{ label: "35,786 km" }],
          collapsed: false,
          humanEdited: false,
          locked: false,
        },
      },
    ],
  },
).document;

function DemoApp() {
  const controller = createMindMapController({
    initialDocument: initial,
    layoutOptions: { mode: "mindmap-balanced" },
  });
  return <MindMapCanvas controller={controller} autoFocus />;
}

mount(() => <DemoApp />);
