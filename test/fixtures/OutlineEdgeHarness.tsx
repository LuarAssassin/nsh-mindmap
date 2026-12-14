import { computed, mount, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import {
  applyMindPatchBatch,
  createMindMap,
  createMindMapController,
  MindMapCanvas,
  MindMapOutline,
} from "../../src";

const sharedSeed = applyMindPatchBatch(
  createMindMap("dv", "Dual Root", "2026-12-11T00:00:00.000Z"),
  {
    batchId: "dv-seed",
    mapId: "dv",
    actor: "human",
    reason: "seed-dual",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "dv-a",
          parentId: "dv-root",
          title: "Alpha",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: false,
        },
      },
      {
        type: "create_node",
        node: {
          id: "dv-b",
          parentId: "dv-root",
          title: "Beta",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: false,
        },
      },
    ],
  },
).document;

const sharedCtrl = createMindMapController({
  initialDocument: sharedSeed,
  now: () => "2026-12-11T00:00:02.000Z",
});

const standaloneSeed = applyMindPatchBatch(
  createMindMap("std", "Standalone Root", "2026-12-11T00:00:00.000Z"),
  {
    batchId: "std-seed",
    mapId: "std",
    actor: "human",
    reason: "seed-standalone",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "std-a",
          parentId: "std-root",
          title: "Standalone Child",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: false,
        },
      },
    ],
  },
).document;

function OutlineEdgeHarness() {
  const hostText = signal("");
  const stdDoc = signal(standaloneSeed);
  const stdSelected = signal<string | undefined>("std-root");
  const stdToggled = signal("none");

  const editSummary = computed(() => {
    const active = sharedCtrl.editing();
    if (!active) return "none";
    return `${active.nodeId}@${active.surface ?? "auto"}`;
  });

  const titleSummary = computed(() =>
    sharedCtrl
      .outlineRows()
      .map((r) => `${r.id}=${r.node.title}`)
      .join("|"),
  );

  return (
    <View style={{ flex: 1, flexDirection: "column" }}>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          padding: 6,
        }}
      >
        <Input
          testID="host-ext-input"
          value={hostText()}
          placeholder="Host search"
          onChange={(e) => {
            hostText.set(e.value);
          }}
          style={{ width: 140, height: 28, fontSize: 12 }}
        />
        <View
          testID="dual-prog-edit"
          role="button"
          focusable={false}
          onPress={() => {
            sharedCtrl.startEditing("dv-a");
          }}
        >
          <Text>ProgEdit</Text>
        </View>
        <Text>{`host:${hostText()}`}</Text>
        <Text>{`dv-sel:${sharedCtrl.selectedIds().join(",")}`}</Text>
        <Text>{`dv-edit:${editSummary()}`}</Text>
        <Text>{`dv-titles:${titleSummary()}`}</Text>
        <Text>{`std-sel:${stdSelected() ?? "none"}`}</Text>
        <Text>{`std-tog:${stdToggled()}`}</Text>
      </View>
      <View style={{ flex: 1, flexDirection: "row" }}>
        <View style={{ flex: 1 }}>
          <MindMapCanvas controller={sharedCtrl} />
        </View>
        <View style={{ width: 280 }}>
          <MindMapOutline controller={sharedCtrl} />
        </View>
        <View style={{ width: 220 }}>
          <MindMapOutline
            document={stdDoc}
            selectedId={stdSelected}
            onSelect={(id) => {
              stdSelected.set(id);
            }}
            onToggleCollapse={(id) => {
              stdToggled.set(id);
              const cur = stdDoc();
              const target = cur.nodes[id];
              if (!target) return;
              stdDoc.set({
                ...cur,
                nodes: {
                  ...cur.nodes,
                  [id]: { ...target, collapsed: !target.collapsed },
                },
              });
            }}
          />
        </View>
      </View>
    </View>
  );
}

mount(() => <OutlineEdgeHarness />);
