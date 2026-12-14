import type {
  Accessor,
  AnimatedValue,
  Modifiers,
  PinchEvent,
  WheelEvent,
} from "nsh";
import type { MindMapController } from "../controller";
import type {
  CameraTransform,
  LayoutOptions,
  MindMapDocument,
  MindMapLayout,
  NodeSize,
  WorldPoint,
} from "../core";
import { computed, createAnimatedValue, signal } from "nsh";
import { layoutMindMap } from "../core";

export interface CanvasClickTracker {
  lastPlainNodeId: string | null;
}

export function commitSurfaceActiveEdit<TMeta>(
  ctrl: MindMapController<TMeta> | undefined,
  readOnly: boolean,
): void {
  if (!readOnly && ctrl?.editing()) {
    ctrl.commitEditing();
  }
}

export function recordCanvasNodeSize<TMeta>(
  ctrl: MindMapController<TMeta> | undefined,
  standalone: StandaloneSurfaceState<TMeta> | null,
  nodeId: string,
  width: number,
  height: number,
): void {
  if (ctrl) {
    ctrl.recordNodeSize(nodeId, width, height);
  } else {
    standalone?.recordSize(nodeId, width, height);
  }
}

export function toggleCanvasNodeCollapse<TMeta>(
  ctrl: MindMapController<TMeta> | undefined,
  nodeId: string,
  readOnly: boolean,
  onToggleCollapse: ((id: string) => void) | undefined,
  focusCanvas: () => void,
): void {
  commitSurfaceActiveEdit(ctrl, readOnly);
  ctrl?.toggleCollapse(nodeId);
  onToggleCollapse?.(nodeId);
  focusCanvas();
}

export function panCanvasSurface<TMeta>(
  ctrl: MindMapController<TMeta> | undefined,
  standalone: StandaloneSurfaceState<TMeta> | null,
  dx: number,
  dy: number,
): void {
  if (ctrl) {
    ctrl.panBy(dx, dy);
  } else {
    standalone?.panByDelta(dx, dy);
  }
}

export function activateCanvasNode<TMeta>(
  nodeId: string,
  clickCount: number,
  modifiers: Modifiers,
  tracker: CanvasClickTracker,
  ctrl: MindMapController<TMeta> | undefined,
  readOnly: boolean,
  surfaceId: string | undefined,
  onSelect: ((id: string) => void) | undefined,
  focusCanvas: () => void,
): void {
  if (
    !readOnly &&
    ctrl &&
    ctrl.editing() &&
    ctrl.editing()?.nodeId !== nodeId
  ) {
    ctrl.commitEditing();
  }
  const isMultiToggle =
    modifiers.shift || modifiers.platform || modifiers.control;
  if (isMultiToggle && ctrl) {
    tracker.lastPlainNodeId = null;
    ctrl.toggleSelection(nodeId);
    const nextPrimary = ctrl.selectedId();
    if (nextPrimary !== undefined) {
      onSelect?.(nextPrimary);
    }
    focusCanvas();
    return;
  }
  if (
    clickCount >= 2 &&
    tracker.lastPlainNodeId === nodeId &&
    ctrl &&
    !readOnly
  ) {
    tracker.lastPlainNodeId = null;
    const started = ctrl.startEditing(nodeId, surfaceId);
    if (started) {
      ctrl.ensureNodeVisible(nodeId, { animated: true });
    }
    onSelect?.(nodeId);
    return;
  }
  tracker.lastPlainNodeId = nodeId;
  ctrl?.select(nodeId);
  onSelect?.(nodeId);
  focusCanvas();
}

export function applyCanvasWheel<TMeta>(
  event: WheelEvent,
  ctrl: MindMapController<TMeta> | undefined,
  standalone: StandaloneSurfaceState<TMeta> | null,
  onAfterCameraChange?: () => void,
): void {
  if (event.modifiers.control || event.modifiers.platform) {
    if (event.delta.y === 0) return;
    const factor = event.delta.y < 0 ? 1.08 : 0.92;
    if (ctrl) {
      ctrl.zoomBy(factor, event.position);
    } else {
      standalone?.zoomAt(factor, event.position);
    }
    onAfterCameraChange?.();
    return;
  }
  const unit = event.deltaMode === "lines" ? 24 : 1;
  const dx = -event.delta.x * unit;
  const dy = -event.delta.y * unit;
  if (dx === 0 && dy === 0) return;
  if (ctrl) {
    ctrl.panBy(dx, dy);
  } else {
    standalone?.panByDelta(dx, dy);
  }
  onAfterCameraChange?.();
}

export function applyCanvasPinch<TMeta>(
  event: PinchEvent,
  ctrl: MindMapController<TMeta> | undefined,
  standalone: StandaloneSurfaceState<TMeta> | null,
  onAfterCameraChange?: () => void,
): void {
  if (!Number.isFinite(event.delta) || event.delta === 0) return;
  const factor = Math.exp(Math.max(-2, Math.min(2, event.delta)));
  if (ctrl) {
    ctrl.zoomBy(factor, event.position);
  } else {
    standalone?.zoomAt(factor, event.position);
  }
  onAfterCameraChange?.();
}

export interface StandaloneSurfaceState<TMeta = Record<string, unknown>> {
  readonly panX: AnimatedValue;
  readonly panY: AnimatedValue;
  readonly zoom: AnimatedValue;
  readonly layout: Accessor<MindMapLayout<TMeta>>;
  camera: () => CameraTransform;
  recordSize: (nodeId: string, width: number, height: number) => void;
  zoomAt: (factor: number, anchor?: WorldPoint) => void;
  panByDelta: (dx: number, dy: number) => void;
}

export function createStandaloneSurfaceState<TMeta = Record<string, unknown>>(
  readDoc: Accessor<MindMapDocument<TMeta>>,
  layoutOptions?: LayoutOptions,
): StandaloneSurfaceState<TMeta> {
  const panX = createAnimatedValue(0);
  const panY = createAnimatedValue(0);
  const zoom = createAnimatedValue(1);
  const measured = signal<ReadonlyMap<string, NodeSize>>(new Map());
  let scaleNow = 1;
  let offsetX = 0;
  let offsetY = 0;

  const layout = computed<MindMapLayout<TMeta>>(
    () => layoutMindMap(readDoc(), measured(), layoutOptions),
    { equals: (prev, next) => prev.shape === next.shape },
  );

  return {
    panX,
    panY,
    zoom,
    layout,
    camera: () => ({ panX: offsetX, panY: offsetY, zoom: scaleNow }),
    recordSize(nodeId, width, height) {
      if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width <= 0 ||
        height <= 0
      ) {
        return;
      }
      const roundedW = Math.ceil(width);
      const roundedH = Math.ceil(height);
      const current = measured().get(nodeId);
      if (
        current &&
        Math.abs(current.width - roundedW) < 1 &&
        Math.abs(current.height - roundedH) < 1
      ) {
        return;
      }
      const next = new Map(measured());
      next.set(nodeId, { width: roundedW, height: roundedH });
      measured.set(next);
    },
    zoomAt(factor, anchor) {
      if (!Number.isFinite(factor) || factor <= 0) return;
      const nextScale = Math.min(3, Math.max(0.25, scaleNow * factor));
      if (nextScale === scaleNow) return;
      const ax = anchor && Number.isFinite(anchor.x) ? anchor.x : 0;
      const ay = anchor && Number.isFinite(anchor.y) ? anchor.y : 0;
      const ratio = nextScale / scaleNow;
      offsetX = ax - (ax - offsetX) * ratio;
      offsetY = ay - (ay - offsetY) * ratio;
      scaleNow = nextScale;
      panX.set(offsetX);
      panY.set(offsetY);
      zoom.set(scaleNow);
    },
    panByDelta(dx, dy) {
      const safeDx = Number.isFinite(dx) ? dx : 0;
      const safeDy = Number.isFinite(dy) ? dy : 0;
      if (safeDx === 0 && safeDy === 0) return;
      offsetX += safeDx;
      offsetY += safeDy;
      panX.set(offsetX);
      panY.set(offsetY);
    },
  };
}
