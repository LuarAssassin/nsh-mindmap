import type { ListRef, ViewRef } from "nsh";
import type { MindMapDocument, MindNode } from "../core";
import type { CanvasClickTracker } from "./standalone-surface";
import type {
  MindMapOutlineProps,
  MindMapOutlineRowSlotContext,
} from "./types";
import { computed, effect, List, signal, Text, View } from "nsh";
import { registerEditingSurface } from "./editing-surface";
import {
  activateOutlineRow,
  bindFocusedOutlineShortcuts,
  resolveOutlineCaptureKeys,
} from "./outline-shortcuts";
import { OutlineActionBar } from "./OutlineActionBar";
import { OutlineRowEditor } from "./OutlineRowEditor";
import { commitSurfaceActiveEdit } from "./standalone-surface";
import { defaultMindMapTheme } from "./types";

export interface OutlineRow<TMeta = Record<string, unknown>> {
  id: string;
  depth: number;
  node: MindNode<TMeta>;
}

const dotBaseStyle = {
  width: 7,
  height: 7,
  borderRadius: 3.5,
  pointerEvents: "none",
} as const;

function countValidChildren<TMeta>(
  doc: MindMapDocument<TMeta>,
  node: MindNode<TMeta>,
): number {
  const seen = new Set<string>();
  let count = 0;
  for (const childId of node.childIds) {
    if (
      childId !== node.id &&
      !seen.has(childId) &&
      Object.hasOwn(doc.nodes, childId)
    ) {
      seen.add(childId);
      count += 1;
    }
  }
  return count;
}

export function flattenMindMapOutline<TMeta = Record<string, unknown>>(
  doc: MindMapDocument<TMeta>,
): OutlineRow<TMeta>[] {
  const rows: OutlineRow<TMeta>[] = [];
  const visited = new Set<string>();
  function walk(id: string, depth: number): void {
    if (visited.has(id) || !Object.hasOwn(doc.nodes, id)) return;
    const node = doc.nodes[id];
    if (!node) return;
    visited.add(id);
    rows.push({ id, depth, node });
    if (node.collapsed) return;
    for (const childId of node.childIds) {
      walk(childId, depth + 1);
    }
  }
  walk(doc.rootId, 0);
  return rows;
}

export function MindMapOutline<TMeta = Record<string, unknown>>(
  props: MindMapOutlineProps<TMeta>,
) {
  const ctrl = props.controller;
  const docAccessor = ctrl ? ctrl.document : props.document;
  if (!docAccessor) {
    throw new Error(
      "MindMapOutline requires either a controller or a document accessor",
    );
  }
  const readDoc = docAccessor;

  let rootRef: ViewRef | null = null;
  let listRef: ListRef | null = null;
  let didAutoFocus = false;
  const clickTracker: CanvasClickTracker = { lastPlainNodeId: null };
  const hasFocusWithin = signal(false);
  const isReadOnly = () => props.readOnly ?? false;
  const editingSurface = registerEditingSurface(
    ctrl,
    "outline",
    isReadOnly,
    hasFocusWithin,
  );

  const focusOutline = (): void => {
    rootRef?.focus();
  };

  const palette = computed(() => ({ ...defaultMindMapTheme, ...props.theme }));
  const rows = ctrl
    ? ctrl.outlineRows
    : computed(() => flattenMindMapOutline(readDoc()));

  const selectedSet = computed<ReadonlySet<string>>(
    () => new Set(ctrl ? ctrl.selectedIds() : []),
  );
  const activeEditingId = computed<string | null>(() =>
    editingSurface.ownsEditing() ? (ctrl?.editing()?.nodeId ?? null) : null,
  );

  const revealNodeInList = (nodeId: string): void => {
    const index = rows().findIndex((item) => item.id === nodeId);
    if (index >= 0) {
      listRef?.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
    }
  };

  effect(() => {
    if (!ctrl || !isReadOnly()) return;
    const edit = ctrl.editing();
    if (
      edit &&
      (edit.surface === editingSurface.surfaceId || edit.surface === undefined)
    ) {
      ctrl.cancelEditing();
    }
  });

  effect(() => {
    if (!ctrl || !hasFocusWithin() || !(props.keyboardShortcuts ?? true)) {
      return;
    }
    return bindFocusedOutlineShortcuts(
      ctrl,
      isReadOnly(),
      editingSurface.surfaceId,
      revealNodeInList,
    );
  });

  const showToolbar = () =>
    Boolean(ctrl) && !isReadOnly() && (props.showActionBar ?? true);

  return (
    <View
      ref={(el) => {
        rootRef = el;
        if (el && !didAutoFocus && (props.autoFocus ?? false)) {
          didAutoFocus = true;
          el.focus();
        }
      }}
      testID="mindmap-outline-container"
      focusable
      captureKeys={resolveOutlineCaptureKeys(
        Boolean(ctrl) && (props.keyboardShortcuts ?? true),
        isReadOnly(),
      )}
      onFocusIn={() => {
        hasFocusWithin.set(true);
      }}
      onFocusOut={() => {
        hasFocusWithin.set(false);
      }}
      style={{
        flex: 1,
        backgroundColor: palette().nodeBg,
      }}
    >
      <If when={showToolbar()}>
        <OutlineActionBar
          controller={ctrl!}
          surfaceId={editingSurface.surfaceId}
          palette={palette}
          onRevealNode={revealNodeInList}
          onRefocusOutline={focusOutline}
        />
      </If>
      <List
        ref={(el) => {
          listRef = el;
        }}
        testID="mindmap-outline"
        each={rows()}
        keyExtractor={(row) => row.id}
        keyboardShouldPersistTaps="handled"
        onScrollDragStart={() => {
          if (
            !isReadOnly() &&
            editingSurface.ownsEditing() &&
            ctrl?.editing()
          ) {
            ctrl.commitEditing();
            focusOutline();
          }
        }}
        style={{ flex: 1 }}
      >
        {(row) => {
          const rowId = () => row().id;
          const rowNode = () => row().node;
          const rowDepth = () => row().depth;
          const childCount = computed(() =>
            countValidChildren(readDoc(), rowNode()),
          );
          const isSelected = computed(() =>
            ctrl
              ? selectedSet().has(rowId())
              : props.selectedId?.() === rowId(),
          );
          const isEditing = computed(() => activeEditingId() === rowId());
          const isAgentNew = computed(() =>
            ctrl ? ctrl.agentHighlightIds().has(rowId()) : false,
          );

          const slotContext: MindMapOutlineRowSlotContext<TMeta> = {
            nodeId: rowId,
            node: rowNode,
            depth: rowDepth,
            selected: isSelected,
            editing: isEditing,
            agentHighlighted: isAgentNew,
          };

          return (
            <View
              testID={`outline-node-${rowId()}`}
              role="button"
              focusable={false}
              accessibilityState={{ selected: isSelected() }}
              onPress={(event) => {
                if (isEditing()) return;
                activateOutlineRow(
                  rowId(),
                  event.clickCount,
                  event.modifiers,
                  clickTracker,
                  ctrl,
                  isReadOnly(),
                  editingSurface.surfaceId,
                  props.onSelect,
                  focusOutline,
                );
              }}
              onLongPress={
                ctrl && !isReadOnly()
                  ? () => {
                      if (isEditing()) return;
                      if (ctrl.editing()) ctrl.commitEditing();
                      clickTracker.lastPlainNodeId = null;
                      ctrl.startEditing(rowId(), editingSurface.surfaceId);
                      props.onSelect?.(rowId());
                    }
                  : undefined
              }
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                paddingVertical: 10,
                paddingRight: 12,
                paddingLeft: 12 + rowDepth() * 18,
                borderLeftWidth: isSelected() ? 3 : 0,
                borderLeftColor: palette().selectedBorder,
                backgroundColor: isSelected()
                  ? palette().selectedBg
                  : isAgentNew()
                    ? palette().agentHighlightBg
                    : "transparent",
              }}
            >
              <If when={isEditing() && ctrl !== undefined}>
                <Each of={[rowId()]} key={(id) => id}>
                  {(idAccessor) => (
                    <OutlineRowEditor
                      controller={ctrl!}
                      surface={editingSurface}
                      isReadOnly={isReadOnly}
                      sessionNodeId={idAccessor()}
                      depth={rowDepth}
                      palette={palette}
                      onFinishFocus={focusOutline}
                    />
                  )}
                </Each>
              </If>
              <If when={!isEditing()}>
                <Text
                  style={{
                    flex: 1,
                    fontSize: 14,
                    fontWeight:
                      isSelected() || rowDepth() === 0 ? "600" : "400",
                    color: palette().ink,
                  }}
                >
                  {rowNode().title}
                </Text>
              </If>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <If when={isAgentNew()}>
                  <View
                    testID={`outline-ai-marker-${rowId()}`}
                    accessibilityLabel="AI updated"
                    style={{
                      ...dotBaseStyle,
                      backgroundColor: palette().agentHighlightBorder,
                    }}
                  />
                </If>
                <If when={rowNode().locked}>
                  <View
                    testID={`outline-lock-marker-${rowId()}`}
                    accessibilityLabel="Locked"
                    style={{
                      ...dotBaseStyle,
                      backgroundColor: palette().lockedBorder,
                    }}
                  />
                </If>
                {props.renderRowAccessory?.(slotContext) ?? null}
                <If when={childCount() > 0}>
                  <View
                    testID={`outline-toggle-${rowId()}`}
                    role="button"
                    focusable={false}
                    onPress={() => {
                      commitSurfaceActiveEdit(ctrl, isReadOnly());
                      ctrl?.toggleCollapse(rowId());
                      props.onToggleCollapse?.(rowId());
                      focusOutline();
                    }}
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 2,
                      borderRadius: 10,
                      backgroundColor: palette().badgeBg,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        color: palette().mutedInk,
                      }}
                    >
                      {rowNode().collapsed ? `+${String(childCount())}` : "-"}
                    </Text>
                  </View>
                </If>
              </View>
            </View>
          );
        }}
      </List>
    </View>
  );
}
