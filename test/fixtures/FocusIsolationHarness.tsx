import { mount, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { createMindMapController, MindMapCanvas } from "../../src";

const primary = createMindMapController({
  id: "pri",
  title: "Primary Root",
  now: () => "2026-12-11T00:00:00.000Z",
});

const secondary = createMindMapController({
  id: "sec",
  title: "Secondary Root",
  now: () => "2026-12-11T00:00:00.000Z",
});

const readOnlyMap = createMindMapController({
  id: "ro",
  title: "ReadOnly Root",
  now: () => "2026-12-11T00:00:00.000Z",
});

function FocusIsolationHarness() {
  const hostButtonClicks = signal(0);
  const hostText = signal("");

  return (
    <View style={{ flex: 1, flexDirection: "column" }}>
      <View style={{ flexDirection: "row", gap: 8, padding: 6 }}>
        <Text>{`priCount:${String(Object.keys(primary.document().nodes).length)}`}</Text>
        <Text>{`secCount:${String(Object.keys(secondary.document().nodes).length)}`}</Text>
        <Text>{`roCount:${String(Object.keys(readOnlyMap.document().nodes).length)}`}</Text>
        <Text>{`btnClicks:${String(hostButtonClicks())}`}</Text>
        <Input
          testID="host-search-input"
          value={hostText()}
          onChange={(e) => hostText.set(e.value)}
          style={{ width: 140 }}
        />
        <View
          testID="host-toolbar-button"
          role="button"
          onPress={() => hostButtonClicks.update((n) => n + 1)}
        >
          <Text>Host Action</Text>
        </View>
      </View>
      <View style={{ flex: 1, flexDirection: "row" }}>
        <MindMapCanvas controller={primary} />
        <MindMapCanvas controller={secondary} />
        <MindMapCanvas controller={readOnlyMap} readOnly />
      </View>
    </View>
  );
}

mount(() => <FocusIsolationHarness />);
