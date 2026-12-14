import { mount, signal, Text, View } from "nsh";
import {
  applyMindPatchBatch,
  createMindMap,
  createMindMapController,
  MindMapCanvas,
} from "../../src";

interface ResearchMeta {
  citations?: readonly string[];
  note?: string;
}

const initialDocument = applyMindPatchBatch(
  createMindMap<ResearchMeta>("p4", "Research Hub", "2026-12-11T00:00:00.000Z"),
  {
    batchId: "seed-p4",
    mapId: "p4",
    actor: "human",
    reason: "seed-phase4",
    createdAt: "2026-12-11T00:00:01.000Z",
    operations: [
      {
        type: "create_node",
        node: {
          id: "p4-a",
          parentId: "p4-root",
          title: "Alpha Topic",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: false,
        },
      },
      {
        type: "create_node",
        node: {
          id: "p4-b",
          parentId: "p4-root",
          title: "Beta Topic",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: false,
        },
      },
      {
        type: "create_node",
        node: {
          id: "p4-c",
          parentId: "p4-root",
          title: "Gamma Topic",
          badges: [],
          collapsed: false,
          humanEdited: true,
          locked: false,
        },
      },
    ],
  },
).document;

const controller = createMindMapController<ResearchMeta>({
  initialDocument,
  layoutOptions: { mode: "logic-right" },
  initialCamera: { panX: 40, panY: 30, zoom: 1.2 },
  now: () => "2026-12-11T00:00:02.000Z",
});

function Phase4CanvasHarness() {
  const citationClicks = signal(0);
  const hostCtxCount = signal(0);
  const readOnlyMode = signal(false);
  const contextMenuOn = signal(true);
  const hostMirrorSelected = signal<string | undefined>("p4-root");
  let agentSeq = 1;

  const rootChildren = () =>
    (controller.document().nodes["p4-root"]?.childIds ?? []).join(",");
  const bChildren = () =>
    (controller.document().nodes["p4-b"]?.childIds ?? []).join(",");
  const cChildren = () =>
    (controller.document().nodes["p4-c"]?.childIds ?? []).join(",");
  const previewText = () => {
    const p = controller.dropPreview();
    return p ? `${p.placement}:${p.targetId}` : "none";
  };

  return (
    <View
      onContextMenu={() => {
        hostCtxCount.update((n) => n + 1);
      }}
      style={{ flex: 1, flexDirection: "column" }}
    >
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 10,
          paddingVertical: 6,
        }}
      >
        <View
          testID="toggle-readonly"
          role="button"
          focusable={false}
          onPress={() => {
            readOnlyMode.update((v) => !v);
          }}
        >
          <Text>{`ro:${String(readOnlyMode())}`}</Text>
        </View>
        <View
          testID="toggle-ctx-menu"
          role="button"
          focusable={false}
          onPress={() => {
            contextMenuOn.update((v) => !v);
          }}
        >
          <Text>{`ctx:${String(contextMenuOn())}`}</Text>
        </View>
        <View
          testID="ext-delete-a"
          role="button"
          focusable={false}
          onPress={() => {
            controller.deleteNodes(["p4-a"]);
          }}
        >
          <Text>ExtDelA</Text>
        </View>
        <Text>{`sel:${controller.selectedIds().join(",")}`}</Text>
        <Text>{`hostSel:${hostMirrorSelected() ?? "none"}`}</Text>
        <Text>{`drag:${controller.draggingIds().join(",")}`}</Text>
        <Text>{`preview:${previewText()}`}</Text>
        <Text>{`zoom:${controller.camera().zoom.toFixed(2)}`}</Text>
        <Text>{`rootKids:${rootChildren()}`}</Text>
        <Text>{`bKids:${bChildren()}`}</Text>
        <Text>{`cKids:${cChildren()}`}</Text>
        <Text>{`undo:${String(controller.undoCount())}`}</Text>
        <Text>{`citedClicks:${String(citationClicks())}`}</Text>
        <Text>{`hostCtx:${String(hostCtxCount())}`}</Text>
      </View>
      <View style={{ flex: 1, flexDirection: "row" }}>
        <View style={{ width: 220, padding: 12 }}>
          <Text>Host Sidebar</Text>
        </View>
        <MindMapCanvas
          controller={controller}
          selectedId={hostMirrorSelected}
          onSelect={(id) => {
            hostMirrorSelected.set(id);
          }}
          readOnly={readOnlyMode()}
          contextMenu={contextMenuOn()}
          autoFocus
          renderNodeAccessory={({ node, nodeId }) => (
            <If when={(node().meta?.citations?.length ?? 0) > 0}>
              <View
                testID={`slot-citation-${nodeId}`}
                role="button"
                focusable={false}
                onPress={() => {
                  citationClicks.update((n) => n + 1);
                }}
                style={{
                  paddingHorizontal: 6,
                  paddingVertical: 1,
                  borderRadius: 8,
                  backgroundColor: "#e0f2fe",
                }}
              >
                <Text style={{ fontSize: 10, color: "#0369a1" }}>
                  {`[cite:${String(node().meta?.citations?.length ?? 0)}]`}
                </Text>
              </View>
            </If>
          )}
          renderNodeFooter={({ node, nodeId }) => (
            <If when={Boolean(node().meta?.note)}>
              <Text
                testID={`slot-note-${nodeId}`}
                style={{ fontSize: 11, color: "#475569" }}
              >
                {node().meta?.note ?? ""}
              </Text>
            </If>
          )}
          contextMenuItems={({ controller: ctrl, targetNodeId, readOnly }) => {
            if (!targetNodeId || readOnly) return [];
            return [
              { type: "separator" },
              {
                label: "Attach Demo Citation",
                onSelect: () => {
                  const seq = agentSeq;
                  agentSeq += 1;
                  ctrl.applyBatch({
                    batchId: `agent-cite-${String(seq)}`,
                    mapId: ctrl.document().id,
                    actor: "agent",
                    reason: "attach-citations",
                    createdAt: "2026-12-11T00:00:05.000Z",
                    operations: [
                      {
                        type: "update_node",
                        id: targetNodeId,
                        meta: {
                          citations: ["DOI:10.1000/nsh.1", "arXiv:2612.00042"],
                          note: "Synthesized by Agent",
                        },
                      },
                    ],
                  });
                },
              },
              { type: "separator" },
            ];
          }}
        />
      </View>
    </View>
  );
}

mount(() => <Phase4CanvasHarness />);
