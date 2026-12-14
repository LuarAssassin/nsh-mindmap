import type { Accessor } from "nsh";
import type { MindMapController } from "../controller";
import type { MindMapTheme } from "./types";
import { computed, Scroll, Text, View } from "nsh";

export interface OutlineActionBarProps<TMeta = Record<string, unknown>> {
  controller: MindMapController<TMeta>;
  surfaceId: string;
  palette: Accessor<MindMapTheme>;
  onRevealNode?: (nodeId: string) => void;
  onRefocusOutline?: () => void;
}

interface ActionButtonSpec {
  id: string;
  label: string;
  disabled: () => boolean;
  onRun: () => void;
}

export function OutlineActionBar<TMeta = Record<string, unknown>>(
  props: OutlineActionBarProps<TMeta>,
) {
  const ctrl = props.controller;

  const hasSelection = computed(() => ctrl.selectedIds().length > 0);
  const isSingleSelection = computed(() => ctrl.selectedIds().length === 1);
  const canAddSibling = computed(() => {
    const id = ctrl.selectedId();
    return Boolean(id && id !== ctrl.document().rootId && isSingleSelection());
  });
  const canDelete = computed(() => {
    const doc = ctrl.document();
    return ctrl
      .selectedIds()
      .some((id) => id !== doc.rootId && Object.hasOwn(doc.nodes, id));
  });

  const commitIfEditing = (): void => {
    if (ctrl.editing()) {
      ctrl.commitEditing();
    }
  };

  const actions: readonly ActionButtonSpec[] = [
    {
      id: "outline-action-add-child",
      label: "+ Child",
      disabled: () => !hasSelection(),
      onRun: () => {
        commitIfEditing();
        const created = ctrl.addChild();
        if (created) props.onRevealNode?.(created.nodeId);
        props.onRefocusOutline?.();
      },
    },
    {
      id: "outline-action-add-sibling",
      label: "+ Sibling",
      disabled: () => !canAddSibling(),
      onRun: () => {
        commitIfEditing();
        const created = ctrl.addSibling();
        if (created) props.onRevealNode?.(created.nodeId);
        props.onRefocusOutline?.();
      },
    },
    {
      id: "outline-action-rename",
      label: "Rename",
      disabled: () => !isSingleSelection(),
      onRun: () => {
        commitIfEditing();
        const started = ctrl.startEditing(undefined, props.surfaceId);
        if (started && ctrl.selectedId()) {
          props.onRevealNode?.(ctrl.selectedId()!);
        }
      },
    },
    {
      id: "outline-action-indent",
      label: "Indent",
      disabled: () => !ctrl.canIndent(),
      onRun: () => {
        commitIfEditing();
        ctrl.indentNodes();
        if (ctrl.selectedId()) props.onRevealNode?.(ctrl.selectedId()!);
        props.onRefocusOutline?.();
      },
    },
    {
      id: "outline-action-outdent",
      label: "Outdent",
      disabled: () => !ctrl.canOutdent(),
      onRun: () => {
        commitIfEditing();
        ctrl.outdentNodes();
        if (ctrl.selectedId()) props.onRevealNode?.(ctrl.selectedId()!);
        props.onRefocusOutline?.();
      },
    },
    {
      id: "outline-action-delete",
      label: "Delete",
      disabled: () => !canDelete(),
      onRun: () => {
        commitIfEditing();
        ctrl.deleteNodes();
        props.onRefocusOutline?.();
      },
    },
    {
      id: "outline-action-undo",
      label: "Undo",
      disabled: () => !ctrl.canUndo(),
      onRun: () => {
        commitIfEditing();
        ctrl.undo();
        props.onRefocusOutline?.();
      },
    },
    {
      id: "outline-action-redo",
      label: "Redo",
      disabled: () => !ctrl.canRedo(),
      onRun: () => {
        commitIfEditing();
        ctrl.redo();
        props.onRefocusOutline?.();
      },
    },
  ];

  return (
    <View
      testID="mindmap-outline-toolbar"
      style={{
        borderBottomWidth: 1,
        borderBottomColor: props.palette().nodeBorder,
        backgroundColor: props.palette().surface,
      }}
    >
      <Scroll
        horizontal
        scrollbar={false}
        keyboardShouldPersistTaps="always"
        contentStyle={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 10,
          paddingVertical: 8,
        }}
      >
        <Each of={actions} key={(spec) => spec.id}>
          {(spec) => {
            const action = spec();
            const isDisabled = () => action.disabled();
            return (
              <View
                testID={action.id}
                role="button"
                focusable={false}
                disabled={isDisabled()}
                onPress={() => {
                  if (isDisabled()) return;
                  action.onRun();
                }}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: props.palette().nodeBorder,
                  backgroundColor: props.palette().nodeBg,
                  opacity: isDisabled() ? 0.45 : 1,
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "500",
                    color: props.palette().ink,
                  }}
                >
                  {action.label}
                </Text>
              </View>
            );
          }}
        </Each>
      </Scroll>
    </View>
  );
}
