import type { MindMapLayout, PositionedEdge, PositionedNode } from "./layout";
import { cleanZero, sanitizeNonNegative, sanitizePositive } from "./clone";

export interface CameraTransform {
  panX: number;
  panY: number;
  zoom: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface WorldPoint {
  x: number;
  y: number;
}

export interface WorldRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface CullLayoutOptions {
  overscanPx?: number;
  pinnedNodeIds?: Iterable<string>;
}

export interface VisibleMindMapLayout<TMeta = Record<string, unknown>> {
  bounds: WorldRect;
  nodes: PositionedNode<TMeta>[];
  edges: PositionedEdge[];
}

export interface FitToViewOptions {
  insetPx?: number;
  minZoom?: number;
  maxZoom?: number;
}

export interface EnsureVisiblePanDelta {
  deltaPanX: number;
  deltaPanY: number;
}

function safeFinite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

export function screenToWorld(
  point: WorldPoint,
  camera: CameraTransform,
): WorldPoint {
  const z = sanitizePositive(camera.zoom, 1);
  const panX = safeFinite(camera.panX, 0);
  const panY = safeFinite(camera.panY, 0);
  return {
    x: cleanZero((safeFinite(point.x, 0) - panX) / z),
    y: cleanZero((safeFinite(point.y, 0) - panY) / z),
  };
}

export function worldToScreen(
  point: WorldPoint,
  camera: CameraTransform,
): WorldPoint {
  const z = sanitizePositive(camera.zoom, 1);
  const panX = safeFinite(camera.panX, 0);
  const panY = safeFinite(camera.panY, 0);
  return {
    x: cleanZero(panX + safeFinite(point.x, 0) * z),
    y: cleanZero(panY + safeFinite(point.y, 0) * z),
  };
}

export function computeViewportWorldBounds(
  camera: CameraTransform,
  viewport: ViewportSize,
  overscanPx = 120,
): WorldRect {
  const pad = sanitizeNonNegative(overscanPx, 120);
  const vw = sanitizeNonNegative(viewport.width, 0);
  const vh = sanitizeNonNegative(viewport.height, 0);
  const topLeft = screenToWorld({ x: -pad, y: -pad }, camera);
  const bottomRight = screenToWorld({ x: vw + pad, y: vh + pad }, camera);
  return {
    left: topLeft.x,
    top: topLeft.y,
    right: bottomRight.x,
    bottom: bottomRight.y,
  };
}

function rectsIntersect(a: WorldRect, b: WorldRect): boolean {
  return (
    a.right >= b.left &&
    a.left <= b.right &&
    a.bottom >= b.top &&
    a.top <= b.bottom
  );
}

export function cullVisibleLayout<TMeta = Record<string, unknown>>(
  layout: MindMapLayout<TMeta>,
  camera: CameraTransform,
  viewport: ViewportSize,
  options: CullLayoutOptions = {},
): VisibleMindMapLayout<TMeta> {
  const bounds = computeViewportWorldBounds(
    camera,
    viewport,
    options.overscanPx ?? 120,
  );
  const pinned = new Set<string>(options.pinnedNodeIds ?? []);

  const nodes = layout.nodes.filter((item) => {
    if (pinned.has(item.id)) return true;
    return rectsIntersect(
      {
        left: item.x,
        top: item.y,
        right: item.x + item.width,
        bottom: item.y + item.height,
      },
      bounds,
    );
  });

  const edges = layout.edges.filter((edge) =>
    rectsIntersect(
      {
        left: Math.min(edge.x1, edge.x2),
        top: Math.min(edge.y1, edge.y2),
        right: Math.max(edge.x1, edge.x2),
        bottom: Math.max(edge.y1, edge.y2),
      },
      bounds,
    ),
  );

  return { bounds, nodes, edges };
}

export function computeFitToViewCamera<TMeta = Record<string, unknown>>(
  layout: MindMapLayout<TMeta>,
  viewport: ViewportSize,
  options: FitToViewOptions = {},
): CameraTransform {
  const vw = sanitizePositive(viewport.width, 0);
  const vh = sanitizePositive(viewport.height, 0);
  if (vw === 0 || vh === 0 || layout.width <= 0 || layout.height <= 0) {
    return { panX: 0, panY: 0, zoom: 1 };
  }
  const inset = sanitizeNonNegative(options.insetPx, 24);
  const minZoom = sanitizePositive(options.minZoom, 0.25);
  const maxZoom = Math.max(minZoom, sanitizePositive(options.maxZoom, 2));
  const availWidth = Math.max(1, vw - inset * 2);
  const availHeight = Math.max(1, vh - inset * 2);
  const rawZoom = Math.min(
    availWidth / layout.width,
    availHeight / layout.height,
  );
  const zoom = Math.min(maxZoom, Math.max(minZoom, rawZoom));
  return {
    panX: cleanZero((vw - layout.width * zoom) / 2),
    panY: cleanZero((vh - layout.height * zoom) / 2),
    zoom: cleanZero(zoom),
  };
}

export function computeEnsureNodeVisiblePan<TMeta = Record<string, unknown>>(
  layout: MindMapLayout<TMeta>,
  nodeId: string,
  camera: CameraTransform,
  viewport: ViewportSize,
  marginPx = 48,
): EnsureVisiblePanDelta {
  const vw = sanitizePositive(viewport.width, 0);
  const vh = sanitizePositive(viewport.height, 0);
  if (vw === 0 || vh === 0) {
    return { deltaPanX: 0, deltaPanY: 0 };
  }
  const pos = layout.nodeMap.get(nodeId);
  if (!pos) {
    return { deltaPanX: 0, deltaPanY: 0 };
  }

  const topLeft = worldToScreen({ x: pos.x, y: pos.y }, camera);
  const bottomRight = worldToScreen(
    { x: pos.x + pos.width, y: pos.y + pos.height },
    camera,
  );
  const padX = Math.min(sanitizeNonNegative(marginPx, 48), vw / 2);
  const padY = Math.min(sanitizeNonNegative(marginPx, 48), vh / 2);

  let deltaPanX = 0;
  const screenW = bottomRight.x - topLeft.x;
  if (screenW > vw - padX * 2) {
    deltaPanX = vw / 2 - (topLeft.x + bottomRight.x) / 2;
  } else if (topLeft.x < padX) {
    deltaPanX = padX - topLeft.x;
  } else if (bottomRight.x > vw - padX) {
    deltaPanX = vw - padX - bottomRight.x;
  }

  let deltaPanY = 0;
  const screenH = bottomRight.y - topLeft.y;
  if (screenH > vh - padY * 2) {
    deltaPanY = vh / 2 - (topLeft.y + bottomRight.y) / 2;
  } else if (topLeft.y < padY) {
    deltaPanY = padY - topLeft.y;
  } else if (bottomRight.y > vh - padY) {
    deltaPanY = vh - padY - bottomRight.y;
  }

  return {
    deltaPanX: cleanZero(deltaPanX),
    deltaPanY: cleanZero(deltaPanY),
  };
}
