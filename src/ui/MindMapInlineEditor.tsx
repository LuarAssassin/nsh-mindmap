import type { Accessor } from "nsh";
import type { MindMapController } from "../controller";
import type { MindMapTheme } from "./types";
import { cleanup, computed, effect, keymap, signal, View } from "nsh";
import { Input } from "nsh/base";

export interface MindMapInlineEditorProps<TMeta = Record<string, unknown>> {
  controller: MindMapController<TMeta>;
  ownsEditing: () => boolean;
  palette: Accessor<MindMapTheme>;
  onFinishFocus?: () => void;
}

export function MindMapInlineEditor<TMeta = Record<string, unknown>>(
  props: MindMapInlineEditorProps<TMeta>,
) {
  const ctrl = props.controller;

  const activeNodeIds = computed<readonly string[]>(
    () => {
      if (!props.ownsEditing()) return [];
      const edit = ctrl.editing();
      if (!edit) return [];
      return ctrl.layout().nodeMap.has(edit.nodeId) ? [edit.nodeId] : [];
    },
    {
      equals: (prev, next) =>
        prev.length === next.length && prev[0] === next[0],
    },
  );

  return (
    <Each of={activeNodeIds()} key={(nodeId) => nodeId}>
      {(nodeId) => {
        const editingNodeId = nodeId();
        const composing = signal(false);
        const inputFocused = signal(true);
        let disposed = false;
        cleanup(() => {
          disposed = true;
        });

        effect(() => {
          if (
            !inputFocused() ||
            composing() ||
            ctrl.editing()?.nodeId !== editingNodeId
          ) {
            return;
          }
          return keymap.bind(
            "escape",
            () => {
              if (
                disposed ||
                composing() ||
                ctrl.editing()?.nodeId !== editingNodeId
              ) {
                return;
              }
              ctrl.cancelEditing();
              props.onFinishFocus?.();
            },
            { when: "always", forFocus: true },
          );
        });

        const pos = () => ctrl.layout().nodeMap.get(editingNodeId);
        const minBoxWidth = () => Math.max(140, pos()?.width ?? 140);
        const maxBoxWidth = () => Math.max(320, minBoxWidth());
        const draftValue = () => {
          const current = ctrl.editing();
          return current?.nodeId === editingNodeId ? current.draftTitle : "";
        };

        return (
          <View
            testID={`mindmap-editor-box-${editingNodeId}`}
            style={{
              position: "absolute",
              left: pos()?.x ?? 0,
              top: pos()?.y ?? 0,
              minWidth: minBoxWidth(),
              maxWidth: maxBoxWidth(),
              minHeight: pos()?.height ?? 36,
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: 8,
              borderWidth: 2,
              borderColor: props.palette().selectedBorder,
              backgroundColor: props.palette().nodeBg,
              justifyContent: "center",
            }}
          >
            <Input
              testID="mindmap-inline-input"
              autoFocus
              selectTextOnFocus
              submitBehavior="submit"
              value={draftValue()}
              onFocus={() => {
                inputFocused.set(true);
              }}
              onCompositionChange={(event) => {
                if (disposed || ctrl.editing()?.nodeId !== editingNodeId) {
                  return;
                }
                composing.set(event.composing);
              }}
              onChange={(event) => {
                if (disposed || ctrl.editing()?.nodeId !== editingNodeId) {
                  return;
                }
                ctrl.setEditingDraft(event.value);
              }}
              onSubmit={(event) => {
                if (
                  disposed ||
                  composing() ||
                  ctrl.editing()?.nodeId !== editingNodeId
                ) {
                  return;
                }
                ctrl.setEditingDraft(event.text);
                ctrl.commitEditing();
                props.onFinishFocus?.();
              }}
              onBlur={() => {
                inputFocused.set(false);
                if (disposed || ctrl.editing()?.nodeId !== editingNodeId) {
                  return;
                }
                composing.set(false);
                ctrl.commitEditing();
              }}
              style={{
                fontSize: 14,
                fontWeight: (pos()?.depth ?? 1) === 0 ? "600" : "500",
                color: props.palette().ink,
                paddingHorizontal: 2,
                paddingVertical: 2,
              }}
            />
          </View>
        );
      }}
    </Each>
  );
}
