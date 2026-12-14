import type { Accessor, Point, TouchProps } from "nsh";
import type { MindMapController } from "../controller";
import type {
  CameraTransform,
  MindMapDocument,
  PositionedNode,
  WorldPoint,
} from "../core";
import type { DragGhostState } from "./canvas-draw";
import { computed, signal, untracked } from "nsh";
import { screenToWorld, worldToScreen } from "../core";

export interface NodeDragOrigin {
  touchId: number;
  startPage: Point;
  startScreenInCanvas: Point;
}

export interface CanvasOriginSnapshot {
  origin: Point;
  measured: boolean;
}

export interface CanvasDragSessionOptions<TMeta = Record<string, unknown>> {
  controller?: MindMapController<TMeta>;
  readDoc: Accessor<MindMapDocument<TMeta>>;
  readCamera: () => CameraTransform;
  readCanvasOrigin: () => CanvasOriginSnapshot;
  isReadOnly: () => boolean;
  focusCanvas: () => void;
}

export interface CanvasDragSession<TMeta = Record<string, unknown>> {
  readonly ghost: Accessor<DragGhostState | null>;
  readonly isActive: Accessor<boolean>;
  reset: () => void;
  canDragNode: (nodeId: string) => boolean;
  captureOrigin: (
    touchId: number,
    pagePosition: Point,
    cardPos: PositionedNode<TMeta>,
    fallbackLocal?: Point,
  ) => NodeDragOrigin;
  onDragStartNode: (
    nodeId: string,
    origin: NodeDragOrigin,
    pagePosition: Point,
  ) => boolean;
  onDragMoveNode: (nodeId: string, pagePosition: Point) => void;
  onDragEndNode: (nodeId: string) => void;
  onDragCancelNode: (nodeId: string) => void;
  refreshAtLastPointer: () => void;
}

function distanceToNodeBox<TMeta>(
  point: WorldPoint,
  cardPos: PositionedNode<TMeta>,
): number {
  const dx = Math.max(
    cardPos.x - point.x,
    0,
    point.x - (cardPos.x + cardPos.width),
  );
  const dy = Math.max(
    cardPos.y - point.y,
    0,
    point.y - (cardPos.y + cardPos.height),
  );
  return Math.hypot(dx, dy);
}

function countTopLevelDraggedRoots<TMeta>(
  doc: MindMapDocument<TMeta>,
  draggedIds: readonly string[],
): number {
  if (draggedIds.length <= 1) return draggedIds.length;
  const set = new Set<string>(draggedIds);
  let count = 0;
  for (const id of draggedIds) {
    const visited = new Set<string>([id]);
    let cursor = Object.hasOwn(doc.nodes, id)
      ? (doc.nodes[id]?.parentId ?? null)
      : null;
    let covered = false;
    while (cursor !== null && !visited.has(cursor)) {
      if (set.has(cursor)) {
        covered = true;
        break;
      }
      visited.add(cursor);
      cursor = Object.hasOwn(doc.nodes, cursor)
        ? (doc.nodes[cursor]?.parentId ?? null)
        : null;
    }
    if (!covered) count += 1;
  }
  return count;
}

export function createCanvasDragSession<TMeta = Record<string, unknown>>(
  options: CanvasDragSessionOptions<TMeta>,
): CanvasDragSession<TMeta> {
  const ctrl = options.controller;
  let activeDragLeadId: string | null = null;
  let startScreenInCanvas: Point = { x: 0, y: 0 };
  let startPagePoint: Point = { x: 0, y: 0 };
  let lastPagePoint: Point = { x: 0, y: 0 };
  const ghostSignal = signal<DragGhostState | null>(null);
  const isActive = computed(() => ghostSignal() !== null);

  const reset = (): void => {
    activeDragLeadId = null;
    if (untracked(() => ghostSignal()) !== null) {
      ghostSignal.set(null);
    }
  };

  const resolveWorldPoint = (pagePosition: Point): WorldPoint => {
    const currentScreen = {
      x: startScreenInCanvas.x + (pagePosition.x - startPagePoint.x),
      y: startScreenInCanvas.y + (pagePosition.y - startPagePoint.y),
    };
    return screenToWorld(currentScreen, options.readCamera());
  };

  return {
    ghost: ghostSignal,
    isActive,
    reset,

    canDragNode(nodeId: string): boolean {
      return (
        Boolean(ctrl) &&
        !options.isReadOnly() &&
        nodeId !== options.readDoc().rootId &&
        ctrl!.editing()?.nodeId !== nodeId
      );
    },

    captureOrigin(
      touchId: number,
      pagePosition: Point,
      cardPos: PositionedNode<TMeta>,
      fallbackLocal?: Point,
    ): NodeDragOrigin {
      const camera = options.readCamera();
      const canvasSnap = options.readCanvasOrigin();

      if (canvasSnap.measured) {
        const rawInCanvas = {
          x: pagePosition.x - canvasSnap.origin.x,
          y: pagePosition.y - canvasSnap.origin.y,
        };
        const graphicalWorld = screenToWorld(rawInCanvas, camera);
        if (distanceToNodeBox(graphicalWorld, cardPos) <= 4) {
          return {
            touchId,
            startPage: pagePosition,
            startScreenInCanvas: rawInCanvas,
          };
        }
        if (distanceToNodeBox(rawInCanvas, cardPos) <= 4) {
          return {
            touchId,
            startPage: pagePosition,
            startScreenInCanvas: worldToScreen(rawInCanvas, camera),
          };
        }
        return {
          touchId,
          startPage: pagePosition,
          startScreenInCanvas: rawInCanvas,
        };
      }

      const grabX =
        fallbackLocal && Number.isFinite(fallbackLocal.x)
          ? Math.max(0, Math.min(cardPos.width, fallbackLocal.x))
          : cardPos.width / 2;
      const grabY =
        fallbackLocal && Number.isFinite(fallbackLocal.y)
          ? Math.max(0, Math.min(cardPos.height, fallbackLocal.y))
          : cardPos.height / 2;
      return {
        touchId,
        startPage: pagePosition,
        startScreenInCanvas: worldToScreen(
          { x: cardPos.x + grabX, y: cardPos.y + grabY },
          camera,
        ),
      };
    },

    onDragStartNode(
      nodeId: string,
      origin: NodeDragOrigin,
      pagePosition: Point,
    ): boolean {
      if (!ctrl || options.isReadOnly()) return false;
      const dragged = ctrl.startDrag(nodeId);
      if (dragged.length === 0) {
        reset();
        return false;
      }
      activeDragLeadId = nodeId;
      startPagePoint = origin.startPage;
      startScreenInCanvas = origin.startScreenInCanvas;
      lastPagePoint = pagePosition;
      options.focusCanvas();
      const worldPoint = resolveWorldPoint(pagePosition);
      ctrl.updateDragPreview(worldPoint);
      const doc = options.readDoc();
      const leadTitle = Object.hasOwn(doc.nodes, nodeId)
        ? (doc.nodes[nodeId]?.title ?? "")
        : "";
      ghostSignal.set({
        worldPoint,
        primaryTitle: leadTitle,
        count: countTopLevelDraggedRoots(doc, dragged),
      });
      return true;
    },

    onDragMoveNode(nodeId: string, pagePosition: Point): void {
      if (!ctrl) return;
      if (options.isReadOnly()) {
        reset();
        ctrl.cancelDrag();
        return;
      }
      if (activeDragLeadId !== nodeId || ctrl.draggingIds().length === 0) {
        return;
      }
      lastPagePoint = pagePosition;
      const worldPoint = resolveWorldPoint(pagePosition);
      ctrl.updateDragPreview(worldPoint);
      const currentGhost = untracked(() => ghostSignal());
      if (currentGhost) {
        ghostSignal.set({ ...currentGhost, worldPoint });
      }
    },

    onDragEndNode(nodeId: string): void {
      if (!ctrl || activeDragLeadId !== nodeId) return;
      reset();
      if (options.isReadOnly()) {
        ctrl.cancelDrag();
        return;
      }
      if (ctrl.draggingIds().length === 0) return;
      ctrl.commitDrop();
    },

    onDragCancelNode(nodeId: string): void {
      if (activeDragLeadId !== null && activeDragLeadId !== nodeId) return;
      reset();
      ctrl?.cancelDrag();
    },

    refreshAtLastPointer(): void {
      if (
        !ctrl ||
        options.isReadOnly() ||
        activeDragLeadId === null ||
        ctrl.draggingIds().length === 0
      ) {
        return;
      }
      const worldPoint = resolveWorldPoint(lastPagePoint);
      ctrl.updateDragPreview(worldPoint);
      const currentGhost = untracked(() => ghostSignal());
      if (currentGhost) {
        ghostSignal.set({ ...currentGhost, worldPoint });
      }
    },
  };
}

export interface BackdropPanOptions {
  onBeforeGrant: () => void;
  onPanDelta: (dx: number, dy: number) => void;
}

export function createBackdropPanHandlers(
  options: BackdropPanOptions,
): Pick<
  TouchProps,
  | "onMoveShouldSetResponder"
  | "onResponderEnd"
  | "onResponderGrant"
  | "onResponderMove"
  | "onResponderRelease"
  | "onResponderStart"
  | "onResponderTerminate"
  | "onResponderTerminationRequest"
> {
  let activeTouchId: number | null = null;
  let lastPageX = 0;
  let lastPageY = 0;

  return {
    onMoveShouldSetResponder: (event, gesture) =>
      event.touches.length === 1 &&
      gesture.numberActiveTouches === 1 &&
      (Math.abs(gesture.dx) > 2 || Math.abs(gesture.dy) > 2),
    onResponderGrant: (event) => {
      options.onBeforeGrant();
      if (event.touches.length !== 1) {
        activeTouchId = null;
        return false;
      }
      activeTouchId = event.identifier;
      lastPageX = event.pageX;
      lastPageY = event.pageY;
      return true;
    },
    onResponderStart: (event) => {
      if (event.touches.length > 1) {
        activeTouchId = null;
      }
    },
    onResponderMove: (event) => {
      if (
        activeTouchId === null ||
        event.touches.length !== 1 ||
        event.identifier !== activeTouchId
      ) {
        activeTouchId = null;
        return;
      }
      const dx = event.pageX - lastPageX;
      const dy = event.pageY - lastPageY;
      lastPageX = event.pageX;
      lastPageY = event.pageY;
      if (dx === 0 && dy === 0) return;
      options.onPanDelta(dx, dy);
    },
    onResponderEnd: (event) => {
      if (event.touches.length > 0) {
        activeTouchId = null;
      }
    },
    onResponderRelease: () => {
      activeTouchId = null;
    },
    onResponderTerminate: () => {
      activeTouchId = null;
    },
    onResponderTerminationRequest: (event) => event.touches.length > 1,
  };
}
