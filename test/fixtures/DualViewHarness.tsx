import { mount, Text, View } from "nsh";
import {
  createMindMapController,
  importMarkdownOutline,
  MindMapCanvas,
  MindMapOutline,
} from "../../src";

const initial = importMarkdownOutline(
  [
    "# Dual Engine",
    "- Spatial Branch",
    "  - Deep Leaf",
    "- Mobile Branch",
  ].join("\n"),
  { id: "dual", now: "2026-12-11T00:00:00.000Z" },
);

const controller = createMindMapController({
  initialDocument: initial,
  layoutOptions: { mode: "mindmap-balanced" },
  now: () => "2026-12-11T00:00:01.000Z",
});

function DualViewHarness() {
  return (
    <View style={{ flex: 1, flexDirection: "column" }}>
      <View style={{ flexDirection: "row", gap: 8, padding: 8 }}>
        <Text testID="active-selection">{`selected:${controller.selectedId() ?? "none"}`}</Text>
        <View
          testID="action-add-child"
          role="button"
          onPress={() => controller.addChild(undefined, "Added Via Controller")}
        >
          <Text>Add Child</Text>
        </View>
        <View
          testID="action-undo"
          role="button"
          onPress={() => controller.undo()}
        >
          <Text>Undo</Text>
        </View>
        <View
          testID="action-redo"
          role="button"
          onPress={() => controller.redo()}
        >
          <Text>Redo</Text>
        </View>
      </View>
      <View style={{ flex: 1, flexDirection: "row" }}>
        <MindMapCanvas controller={controller} />
        <MindMapOutline controller={controller} />
      </View>
    </View>
  );
}

mount(() => <DualViewHarness />);
