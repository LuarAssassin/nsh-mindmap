import type { Accessor } from "nsh";
import type { MindMapController } from "../controller";
import type { EditingSurfaceHandle } from "./editing-surface";
import type { MindMapTheme } from "./types";
import { cleanup, effect, keymap, signal, Text, View } from "nsh";
import { Input } from "nsh/base";

export interface OutlineRowEditorProps<TMeta = Record<string, unknown>> {
  controller: MindMapController<TMeta>;
  surface: EditingSurfaceHandle;
  isReadOnly: () => boolean;
  sessionNodeId: string;
  depth: Accessor<number>;
  palette: Accessor<MindMapTheme>;
  onFinishFocus?: () => void;
}

export function OutlineRowEditor<TMeta = Record<string, unknown>>(
  props: OutlineRowEditorProps<TMeta>,
) {
  const ctrl = props.controller;
  const editingNodeId = props.sessionNodeId;
  const composing = signal(false);
  const inputFocused = signal(true);
  let disposed = false;
  let pendingAction: "none" | "cancel" | "commit" = "none";

  cleanup(() => {
    disposed = true;
    queueMicrotask(() => {
      if (
        props.surface.isMounted() &&
        !props.isReadOnly() &&
        props.surface.ownsEditing() &&
        ctrl.editing()?.nodeId === editingNodeId
      ) {
        ctrl.commitEditing();
      }
    });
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

  const draftValue = () => {
    const current = ctrl.editing();
    return current?.nodeId === editingNodeId ? current.draftTitle : "";
  };

  return (
    <View
      testID={`outline-editor-box-${editingNodeId}`}
      style={{
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
      }}
    >
      <Input
        testID="outline-inline-input"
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
          pendingAction = "none";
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
          const action = pendingAction;
          pendingAction = "none";
          if (action === "cancel") {
            ctrl.cancelEditing();
            props.onFinishFocus?.();
            return;
          }
          ctrl.commitEditing();
        }}
        style={{
          flex: 1,
          fontSize: 14,
          fontWeight: props.depth() === 0 ? "600" : "500",
          color: props.palette().ink,
          backgroundColor: props.palette().nodeBg,
          borderWidth: 1.5,
          borderColor: props.palette().selectedBorder,
          borderRadius: 6,
          paddingHorizontal: 8,
          paddingVertical: 4,
        }}
      />
      <View
        testID="outline-edit-commit"
        role="button"
        focusable={false}
        onPressDown={() => {
          pendingAction = "commit";
        }}
        onPress={() => {
          pendingAction = "none";
          if (disposed || ctrl.editing()?.nodeId !== editingNodeId) return;
          composing.set(false);
          ctrl.commitEditing();
          props.onFinishFocus?.();
        }}
        style={{
          paddingHorizontal: 8,
          paddingVertical: 4,
          borderRadius: 6,
          backgroundColor: props.palette().selectedBorder,
        }}
      >
        <Text style={{ fontSize: 12, fontWeight: "600", color: "#ffffff" }}>
          Done
        </Text>
      </View>
      <View
        testID="outline-edit-cancel"
        role="button"
        focusable={false}
        onPressDown={() => {
          pendingAction = "cancel";
        }}
        onPress={() => {
          pendingAction = "none";
          if (disposed || ctrl.editing()?.nodeId !== editingNodeId) return;
          composing.set(false);
          ctrl.cancelEditing();
          props.onFinishFocus?.();
        }}
        style={{
          paddingHorizontal: 8,
          paddingVertical: 4,
          borderRadius: 6,
          backgroundColor: props.palette().badgeBg,
        }}
      >
        <Text style={{ fontSize: 12, color: props.palette().mutedInk }}>
          Cancel
        </Text>
      </View>
    </View>
  );
}
