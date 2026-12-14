import { mount, signal, Text, View } from "nsh";
import {
  applyMindPatchBatch,
  createMindMap,
  createMindMapController,
  MindMapOutline,
} from "../../src";

interface OutlineMeta {
  citations?: number;
}

const initialDoc = applyMindPatchBatch(
  createMindMap<OutlineMeta>("mob", "Mobile Notes", "2026-12-11T00:00:00.000Z"),
  {
    batchId: "seed-mob",
    mapId: "mob",
    actor: "human",
    reason: "seed-mobile",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "mob-a",
          parentId: "mob-root",
          title: "Chapter 1",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: false,
        },
      },
      {
        type: "create_node",
        node: {
          id: "mob-b",
          parentId: "mob-root",
          title: "Chapter 2",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: false,
        },
      },
    ],
  },
).document;

const controller = createMindMapController<OutlineMeta>({
  initialDocument: initialDoc,
  now: () => "2026-12-11T00:00:02.000Z",
});

function MobileOutlineHarness() {
  const readOnly = signal(false);

  const depthSummary = () =>
    controller
      .outlineRows()
      .map((r) => `${r.id}:${String(r.depth)}`)
      .join("|");

  return (
    <View style={{ flex: 1, flexDirection: "column" }}>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 6,
          paddingHorizontal: 8,
          paddingVertical: 6,
        }}
      >
        <View
          testID="mob-toggle-ro"
          role="button"
          focusable={false}
          onPress={() => {
            readOnly.update((v) => !v);
          }}
        >
          <Text>{`ro:${String(readOnly())}`}</Text>
        </View>
        <View
          testID="mob-agent-cite"
          role="button"
          focusable={false}
          onPress={() => {
            const targetId = controller.selectedId() ?? "mob-a";
            controller.applyBatch({
              batchId: "mob-ai-1",
              mapId: "mob",
              actor: "agent",
              reason: "cite",
              createdAt: "2026-12-11T00:00:03.000Z",
              operations: [
                {
                  type: "update_node",
                  id: targetId,
                  meta: { citations: 3 },
                },
              ],
            });
          }}
        >
          <Text>AgentCite</Text>
        </View>
        <View
          testID="mob-seed-many"
          role="button"
          focusable={false}
          onPress={() => {
            const ops = [];
            for (let i = 1; i <= 45; i += 1) {
              ops.push({
                type: "create_node" as const,
                node: {
                  id: `mob-extra-${String(i)}`,
                  parentId: "mob-root",
                  title: `Topic ${String(i)}`,
                  badges: [],
                  collapsed: false,
                  humanEdited: true,
                  locked: false,
                },
              });
            }
            controller.applyBatch({
              batchId: "mob-bulk",
              mapId: "mob",
              actor: "human",
              reason: "bulk-seed",
              createdAt: "2026-12-11T00:00:04.000Z",
              operations: ops,
            });
          }}
        >
          <Text>SeedMany</Text>
        </View>
        <Text>{`sel:${controller.selectedIds().join(",")}`}</Text>
        <Text>{`depths:${depthSummary()}`}</Text>
      </View>
      <MindMapOutline
        controller={controller}
        readOnly={readOnly()}
        autoFocus
        renderRowAccessory={({ node, nodeId }) => (
          <If when={(node().meta?.citations ?? 0) > 0}>
            <Text testID={`mob-cite-${nodeId()}`} style={{ fontSize: 11 }}>
              {`[c:${String(node().meta?.citations ?? 0)}]`}
            </Text>
          </If>
        )}
      />
    </View>
  );
}

mount(() => <MobileOutlineHarness />);
