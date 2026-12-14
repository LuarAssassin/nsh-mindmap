import type { Point, ViewRef } from "nsh";
import type { PositionedEdge, PositionedNode } from "../core";
import type { CanvasClickTracker } from "./standalone-surface";
import type { MindMapCanvasProps } from "./types";
import { Canvas, computed, effect, signal, View } from "nsh";
import {
  openCanvasContextMenu,
  openNodeContextMenu,
} from "./canvas-context-menu";
import { drawDropPreviewOverlay, drawMindMapEdges } from "./canvas-draw";
import {
  createBackdropPanHandlers,
  createCanvasDragSession,
} from "./canvas-gestures";
import {
  bindActiveDragEscape,
  bindFocusedCanvasShortcuts,
  resolveCanvasCaptureKeys,
} from "./canvas-shortcuts";
import { registerEditingSurface } from "./editing-surface";
import { MindMapInlineEditor } from "./MindMapInlineEditor";
import { MindMapNodeCard } from "./MindMapNodeCard";
import {
  activateCanvasNode,
  applyCanvasPinch,
  applyCanvasWheel,
  commitSurfaceActiveEdit,
  createStandaloneSurfaceState,
  panCanvasSurface,
  recordCanvasNodeSize,
  toggleCanvasNodeCollapse,
} from "./standalone-surface";
import { defaultMindMapTheme } from "./types";

export function MindMapCanvas<TMeta = Record<string, unknown>>(
  props: MindMapCanvasProps<TMeta>,
) {
  const ctrl = props.controller;
  const docAccessor = ctrl ? ctrl.document : props.document;
  if (!docAccessor) {
    throw new Error(
      "MindMapCanvas requires either a controller or a document accessor",
    );
  }
  const readDoc = docAccessor;
  const standalone = ctrl
    ? null
    : createStandaloneSurfaceState(readDoc, props.layoutOptions);

  let canvasRef: ViewRef | null = null;
  let didAutoFocus = false;
  let canvasPageOrigin: Point = { x: 0, y: 0 };
  let hasMeasuredCanvasOrigin = false;
  const clickTracker: CanvasClickTracker = { lastPlainNodeId: null };
  const hasFocusWithin = signal(false);
  const isReadOnly = () => props.readOnly ?? false;
  const editingSurface = registerEditingSurface(
    ctrl,
    "canvas",
    isReadOnly,
    hasFocusWithin,
  );

  const focusCanvas = (): void => {
    canvasRef?.focus();
  };

  const refreshCanvasOrigin = (): void => {
    void canvasRef?.measure().then((measured) => {
      if (measured) {
        canvasPageOrigin = measured.pagePosition;
        hasMeasuredCanvasOrigin = true;
      }
    });
  };

  const dragSession = createCanvasDragSession({
    controller: ctrl,
    readDoc,
    readCamera: () => (ctrl ? ctrl.camera() : standalone!.camera()),
    readCanvasOrigin: () => ({
      origin: canvasPageOrigin,
      measured: hasMeasuredCanvasOrigin,
    }),
    isReadOnly: () => props.readOnly ?? false,
    focusCanvas,
  });

  effect(() => {
    if (!ctrl || !hasFocusWithin() || !(props.keyboardShortcuts ?? true)) {
      return;
    }
    return bindFocusedCanvasShortcuts(
      ctrl,
      isReadOnly(),
      editingSurface.surfaceId,
    );
  });

  effect(() => {
    if (!ctrl) return;
    if (isReadOnly()) {
      if (ctrl.draggingIds().length > 0) {
        dragSession.reset();
        ctrl.cancelDrag();
      }
      if (ctrl.editing()?.surface === editingSurface.surfaceId) {
        ctrl.cancelEditing();
      }
      return;
    }
    if (ctrl.draggingIds().length === 0) {
      dragSession.reset();
    }
  });

  effect(() => {
    if (
      !ctrl ||
      !(props.keyboardShortcuts ?? true) ||
      !hasFocusWithin() ||
      !dragSession.isActive() ||
      ctrl.draggingIds().length === 0
    ) {
      return;
    }
    return bindActiveDragEscape(() => {
      dragSession.reset();
      ctrl.cancelDrag();
      focusCanvas();
    });
  });

  const palette = computed(() => ({ ...defaultMindMapTheme, ...props.theme }));
  const panX = ctrl ? ctrl.animatedCamera.panX : standalone!.panX;
  const panY = ctrl ? ctrl.animatedCamera.panY : standalone!.panY;
  const zoom = ctrl ? ctrl.animatedCamera.zoom : standalone!.zoom;
  const fullLayout = ctrl ? ctrl.layout : standalone!.layout;

  const selectedSet = computed<ReadonlySet<string>>(
    () => new Set(ctrl ? ctrl.selectedIds() : []),
  );
  const draggingSet = computed<ReadonlySet<string>>(
    () => new Set(ctrl ? ctrl.draggingIds() : []),
  );
  const activeEditingNodeId = computed<string | null>(() =>
    editingSurface.ownsEditing() ? (ctrl?.editing()?.nodeId ?? null) : null,
  );

  const visibleNodes = (): PositionedNode<TMeta>[] =>
    ctrl ? ctrl.visibleLayout().nodes : standalone!.layout().nodes;
  const visibleEdges = (): PositionedEdge[] =>
    ctrl ? ctrl.visibleLayout().edges : standalone!.layout().edges;

  const checkSelected = (nodeId: string): boolean =>
    ctrl ? selectedSet().has(nodeId) : props.selectedId?.() === nodeId;
  const checkDragging = (nodeId: string): boolean => draggingSet().has(nodeId);
  const checkAgentHighlight = (nodeId: string): boolean =>
    ctrl ? ctrl.agentHighlightIds().has(nodeId) : false;
  const checkEditing = (nodeId: string): boolean =>
    activeEditingNodeId() === nodeId;

  const contextMenuEnabled = () => Boolean(ctrl) && (props.contextMenu ?? true);
  const menuOptions = () => ({
    readOnly: isReadOnly(),
    surfaceId: editingSurface.surfaceId,
    onSelect: props.onSelect,
    onToggleCollapse: props.onToggleCollapse,
    onFocusCanvas: focusCanvas,
    onCancelPointerDrag: dragSession.reset,
    extraItems: props.contextMenuItems,
  });

  const backdropPan = createBackdropPanHandlers({
    onBeforeGrant: () => {
      commitSurfaceActiveEdit(ctrl, isReadOnly());
      focusCanvas();
    },
    onPanDelta: (dx, dy) => panCanvasSurface(ctrl, standalone, dx, dy),
  });

  return (
    <View
      ref={(el) => {
        canvasRef = el;
        if (el) {
          refreshCanvasOrigin();
          if (!didAutoFocus && (props.autoFocus ?? false)) {
            didAutoFocus = true;
            el.focus();
          }
        }
      }}
      testID="mindmap-canvas"
      focusable
      captureKeys={resolveCanvasCaptureKeys(
        Boolean(ctrl) && (props.keyboardShortcuts ?? true),
        props.readOnly ?? false,
      )}
      onTouchStartCapture={() => {
        refreshCanvasOrigin();
      }}
      onFocusIn={() => {
        hasFocusWithin.set(true);
      }}
      onFocusOut={() => {
        hasFocusWithin.set(false);
      }}
      onLayout={(event) => {
        ctrl?.setViewportSize({
          width: event.bounds.size.width,
          height: event.bounds.size.height,
        });
        refreshCanvasOrigin();
      }}
      onWheel={(event) => {
        canvasPageOrigin = {
          x: event.pagePosition.x - event.position.x,
          y: event.pagePosition.y - event.position.y,
        };
        hasMeasuredCanvasOrigin = true;
        applyCanvasWheel(event, ctrl, standalone, () => {
          dragSession.refreshAtLastPointer();
        });
      }}
      onPinch={(event) => {
        applyCanvasPinch(event, ctrl, standalone, () => {
          dragSession.refreshAtLastPointer();
        });
      }}
      style={{
        flex: 1,
        overflow: "hidden",
        backgroundColor: palette().surface,
      }}
    >
      <View
        testID="mindmap-backdrop"
        focusable={false}
        onPress={() => {
          commitSurfaceActiveEdit(ctrl, isReadOnly());
          focusCanvas();
        }}
        onContextMenu={
          contextMenuEnabled()
            ? (event) => {
                openCanvasContextMenu(ctrl!, event.pagePosition, menuOptions());
              }
            : undefined
        }
        {...backdropPan}
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
        }}
      />
      <View
        style={{
          position: "relative",
          width: Math.max(1, fullLayout().width),
          height: Math.max(1, fullLayout().height),
          translate: [panX, panY],
          scale: zoom,
          transformOrigin: "0 0",
          pointerEvents: "box-none",
        }}
      >
        <Canvas
          accessibilityElementsHidden
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: Math.max(1, fullLayout().width),
            height: Math.max(1, fullLayout().height),
            pointerEvents: "none",
          }}
          draw={(cx) => {
            drawMindMapEdges(cx, visibleEdges(), palette());
          }}
        />
        <Each of={visibleNodes()} key={(item) => item.id}>
          {(item) => (
            <MindMapNodeCard
              item={item}
              document={readDoc}
              palette={palette}
              canDragNode={dragSession.canDragNode}
              isSelected={checkSelected}
              isDragging={checkDragging}
              isAgentHighlighted={checkAgentHighlight}
              isEditing={checkEditing}
              captureDragOrigin={dragSession.captureOrigin}
              onActivateNode={(nodeId, clickCount, modifiers) =>
                activateCanvasNode(
                  nodeId,
                  clickCount,
                  modifiers,
                  clickTracker,
                  ctrl,
                  isReadOnly(),
                  editingSurface.surfaceId,
                  props.onSelect,
                  focusCanvas,
                )
              }
              onContextMenuNode={
                contextMenuEnabled()
                  ? (nodeId, pagePos) => {
                      openNodeContextMenu(
                        ctrl!,
                        nodeId,
                        pagePos,
                        menuOptions(),
                      );
                    }
                  : undefined
              }
              onDragStartNode={dragSession.onDragStartNode}
              onDragMoveNode={dragSession.onDragMoveNode}
              onDragEndNode={dragSession.onDragEndNode}
              onDragCancelNode={dragSession.onDragCancelNode}
              onToggleCollapse={(nodeId) =>
                toggleCanvasNodeCollapse(
                  ctrl,
                  nodeId,
                  isReadOnly(),
                  props.onToggleCollapse,
                  focusCanvas,
                )
              }
              onMeasureSize={(nodeId, w, h) =>
                recordCanvasNodeSize(ctrl, standalone, nodeId, w, h)
              }
              renderNodeAccessory={props.renderNodeAccessory}
              renderNodeFooter={props.renderNodeFooter}
            />
          )}
        </Each>
        <If when={ctrl !== undefined && !isReadOnly()}>
          <MindMapInlineEditor
            controller={ctrl!}
            ownsEditing={editingSurface.ownsEditing}
            palette={palette}
            onFinishFocus={focusCanvas}
          />
        </If>
      </View>
      <If
        when={
          ctrl !== undefined &&
          (ctrl.dropPreview() !== null || dragSession.ghost() !== null)
        }
      >
        <Canvas
          testID="mindmap-drop-preview-canvas"
          accessibilityElementsHidden
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
            pointerEvents: "none",
          }}
          draw={(cx) => {
            drawDropPreviewOverlay(
              cx,
              panX,
              panY,
              zoom,
              ctrl!.dropPreview(),
              dragSession.ghost(),
              fullLayout(),
              palette(),
            );
          }}
        />
      </If>
    </View>
  );
}
