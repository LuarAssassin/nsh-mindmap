# nsh-mindmap

**Agent-first, zero-WebView native mindmap & collapsible outline engine for [Native Shell (`nsh.dev`)](https://nsh.dev).**

`nsh-mindmap` delivers 60–120fps spatial mindmapping, virtualized mobile outlining, and high-DPI vector PNG export natively across macOS, Windows, Linux, iOS, Android, and Web via NSH's Rust rendering pipeline—backed by a zero-dependency TypeScript `MindPatch` kernel built for **Human + AI Agent co-editing**.

## Highlights

- **100% Native NSH, Zero WebView**: Combines UI-thread `AnimatedValue` camera springs, native `<Canvas>` cubic Bézier connectors and live dashed drop-snap previews, singleton `nsh/base` `<Input>` with full Chinese/CJK IME composition protection, and desktop `nsh/desktop` `Menu.popup` context menus.
- **Agent-Native `MindPatch` Kernel (`nsh-mindmap/core`)**: Pure TypeScript with zero external or UI dependencies (runs in Bun, Node, Cloudflare Workers, and QuickJS). Produces JSON-safe `inverseBatch` patches, enforces `actor: "agent" | "human"` `locked`-subtree protection, merges streamed AI batches by `batchId` into 1-step atomic Undo/Redo in `HistoryStack`, and converts losslessly to/from Markdown & tab-indented outlines.
- **Dual-Mode Layout & Focus-Anchor Stabilization**: Supports `logic-right` and greedy height-balanced `mindmap-balanced` trees, 1,000+ node viewport bounding-box virtualization, and `computeFocusAnchorDelta` camera compensation so concurrent AI edits on one branch never jump the node the human is inspecting.
- **One Headless Controller, Two Native Surfaces**: `createMindMapController()` drives both `<MindMapCanvas />` (desktop/tablet 2D spatial canvas) and `<MindMapOutline />` (narrow-screen virtualized `<List>` with inline rename, collapse, and indent/outdent toolbar), plus `exportMindMapPng()` via native `OffscreenCanvas`.
- **Generic Host Extension Slots (`TMeta`)**: Mount domain-specific UI (such as citation pills, audio timestamps, or AI actions) through reactive `renderNodeAccessory`, `renderNodeFooter`, `renderRowAccessory`, and `contextMenuItems` without polluting the core schema.

## Install

```sh
bun add github:LuarAssassin/nsh-mindmap
```

## Entrypoints

| Import Path        | Environment                                  | Exports                                                                                                                                                                                                                                                                       |
| ------------------ | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nsh-mindmap/core` | Any JS runtime (Bun, Node, Workers, QuickJS) | `createMindMap`, `applyMindPatchBatch`, `HistoryStack`, `navigateMindMap`, `extractSubtree`, `pasteSubtree`, `importMarkdownOutline`, `exportMarkdownOutline`, `layoutMindMap`, `cullVisibleLayout`, `computeFitToViewCamera`, `hitTestDropTarget`, `buildDropMoveOperations` |
| `nsh-mindmap`      | Native Shell (`nsh.dev`)                     | Everything from `./core` + `createMindMapController`, `MindMapCanvas`, `MindMapOutline`, `exportMindMapPng`, `defaultMindMapTheme`                                                                                                                                            |

## Usage

### 1. Headless Core & AI Agent Co-Editing (`nsh-mindmap/core`)

```ts
import {
  exportMarkdownOutline,
  HistoryStack,
  importMarkdownOutline,
} from "nsh-mindmap/core";

interface NoteMeta {
  citations?: readonly string[];
}

const initial = importMarkdownOutline<NoteMeta>(
  ["# Product Architecture", "- Core Kernel", "- Native Views"].join("\n"),
  { id: "arch" },
);

const history = new HistoryStack<NoteMeta>({ maxDepth: 100 });
const coreBranchId = initial.nodes[initial.rootId]?.childIds[0] ?? "";

const lockedStep = history.apply(initial, {
  batchId: "human-lock-1",
  mapId: initial.id,
  actor: "human",
  reason: "protect curated title",
  createdAt: new Date().toISOString(),
  operations: [{ type: "lock_node", id: coreBranchId, locked: true }],
});

const agentStep = history.apply(lockedStep.document, {
  batchId: "agent-turn-42",
  mapId: initial.id,
  actor: "agent",
  reason: "compile research citations",
  createdAt: new Date().toISOString(),
  operations: [
    {
      type: "update_node",
      id: coreBranchId,
      title: "Overwritten by AI",
    },
    {
      type: "create_node",
      node: {
        id: "ai-sub-1",
        parentId: coreBranchId,
        title: "Reversible Patch Engine",
        badges: [{ label: "L0" }],
        meta: { citations: ["doc:patch-v1"] },
        collapsed: false,
        humanEdited: false,
        locked: false,
      },
    },
  ],
});

const markdown = exportMarkdownOutline(agentStep.document);
const reverted = history.undo(agentStep.document);
```

### 2. Responsive Dual-View NSH App + Host Slots + PNG Export (`nsh-mindmap`)

```tsx
import { horizontalSizeClass, mount, Text, View } from "nsh";
import {
  createMindMapController,
  exportMindMapPng,
  importMarkdownOutline,
  MindMapCanvas,
  MindMapOutline,
} from "nsh-mindmap";

interface ResearchMeta {
  citations?: readonly string[];
}

const initialDocument = importMarkdownOutline<ResearchMeta>(
  [
    "# NSH MindMap",
    "- Spatial Canvas",
    "  - Drag & Snap Preview",
    "  - Native Context Menu",
    "- Mobile Outline",
    "  - Virtualized List",
  ].join("\n"),
  { id: "demo" },
);

function App() {
  const controller = createMindMapController<ResearchMeta>({
    initialDocument,
    layoutOptions: { mode: "mindmap-balanced" },
  });

  const handleExportPng = async () => {
    const pngBlob = await exportMindMapPng(controller, {
      scale: 2,
      padding: 24,
    });
    return pngBlob;
  };

  return (
    <View style={{ flex: 1 }}>
      <If when={horizontalSizeClass() === "compact"}>
        <MindMapOutline
          controller={controller}
          renderRowAccessory={({ node }) => (
            <If when={(node().meta?.citations?.length ?? 0) > 0}>
              <Text style={{ fontSize: 11 }}>
                {`[${String(node().meta?.citations?.length ?? 0)}]`}
              </Text>
            </If>
          )}
        />
      </If>
      <If when={horizontalSizeClass() !== "compact"}>
        <MindMapCanvas
          controller={controller}
          autoFocus
          renderNodeAccessory={({ node }) => (
            <If when={(node().meta?.citations?.length ?? 0) > 0}>
              <Text style={{ fontSize: 11 }}>
                {`[${String(node().meta?.citations?.length ?? 0)}]`}
              </Text>
            </If>
          )}
          contextMenuItems={() => [
            {
              label: "Export 2x PNG",
              onSelect: () => {
                void handleExportPng();
              },
            },
          ]}
        />
      </If>
    </View>
  );
}

mount(() => <App />);
```

> On multi-window desktop apps (`nsh/desktop`), render `<App />` inside `<Window id="main" title="MindMap">...</Window>` inside `mount(...)`.

## Keyboard & Pointer Shortcuts

| Shortcut / Gesture                | `<MindMapCanvas />`                                                   | `<MindMapOutline />`                                                |
| --------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `Arrow Keys`                      | Spatial 2D navigation (mirror-aware in `mindmap-balanced`)            | Linear outline navigation + collapse/expand on `Left` / `Right`     |
| `Tab` / `Shift+Tab`               | `Tab`: add child node                                                 | `Tab`: indent node (`addChild` on root) / `Shift+Tab`: outdent node |
| `Enter`                           | Add sibling node                                                      | Add sibling node (`addChild` on root)                               |
| `F2` / `Mod+Enter` / Double-Click | Open singleton inline `<Input>` (CJK IME safe)                        | Open inline `<Input>` (`LongPress` & toolbar `Rename` on mobile)    |
| `Space`                           | Collapse / expand selected node(s)                                    | Collapse / expand selected node(s)                                  |
| `Backspace` / `Delete`            | Delete selected subtree(s)                                            | Delete selected subtree(s)                                          |
| `Shift` or `Mod` + Click          | Toggle multi-selection                                                | Toggle multi-selection                                              |
| `Mod+A` / `Mod+C` / `Mod+V`       | Select all visible / copy subtrees / paste subtrees                   | Select all visible / copy subtrees / paste subtrees                 |
| `Mod+L`                           | Lock / unlock selected node(s) against AI overwrites                  | Lock / unlock selected node(s) against AI overwrites                |
| `Mod+Z` / `Mod+Shift+Z`           | Atomic Undo / Redo (human single step or AI `batchId`)                | Atomic Undo / Redo                                                  |
| `Mod+0` / `Mod++` / `Mod+-`       | Fit to view / zoom in / zoom out (spring animated)                    | —                                                                   |
| Node Drag / `Escape`              | Reparent (`inside`) or reorder (`before` / `after`); `Escape` cancels | —                                                                   |
| Right-Click                       | Desktop native `Menu.popup` (node & canvas menus)                     | —                                                                   |

## Verification

Run the full verification gate (formatting, AST zero-comment & layer structure check, TypeScript check, ESLint, `nsh test` headless suite, guardrail unit tests, and Knip dead-code check):

```sh
bun install
bun run check
bun run dev
```

## License

[MIT](LICENSE)
