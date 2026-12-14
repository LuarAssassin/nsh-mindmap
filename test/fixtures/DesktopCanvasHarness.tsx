import { mount, Text, View } from "nsh";
import {
  createMindMapController,
  importMarkdownOutline,
  MindMapCanvas,
} from "../../src";

const initial = importMarkdownOutline(
  [
    "# Central Topic",
    "- Right Branch",
    "  - Right Child",
    "- Left Branch",
  ].join("\n"),
  { id: "desk", now: "2026-12-11T00:00:00.000Z" },
);

const controller = createMindMapController({
  initialDocument: initial,
  layoutOptions: { mode: "mindmap-balanced" },
  now: () => "2026-12-11T00:00:01.000Z",
});

function DesktopCanvasHarness() {
  const activeNode = () => {
    const id = controller.selectedId();
    return id ? controller.document().nodes[id] : undefined;
  };

  return (
    <View style={{ flex: 1, flexDirection: "column" }}>
      <View style={{ flexDirection: "row", gap: 10, padding: 6 }}>
        <Text>{`sel:${controller.selectedId() ?? "none"}`}</Text>
        <Text>{`count:${String(Object.keys(controller.document().nodes).length)}`}</Text>
        <Text>{`locked:${String(Boolean(activeNode()?.locked))}`}</Text>
        <Text>{`editing:${controller.editing()?.nodeId ?? "none"}`}</Text>
        <Text>{`pan:${String(Math.round(controller.camera().panX))},${String(Math.round(controller.camera().panY))}`}</Text>
        <Text>{`zoom:${controller.camera().zoom.toFixed(2)}`}</Text>
        <View
          testID="switch-edit-left"
          role="button"
          focusable={false}
          onPress={() => {
            controller.commitEditing();
            controller.startEditing("desk-n-3");
          }}
        >
          <Text>Edit Left</Text>
        </View>
      </View>
      <MindMapCanvas controller={controller} autoFocus />
    </View>
  );
}

mount(() => <DesktopCanvasHarness />);
