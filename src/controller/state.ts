import type { Accessor, Signal } from "nsh";
import type {
  CameraTransform,
  DropTargetMatch,
  HistoryStack,
  LayoutMode,
  LayoutOptions,
  MindMapDocument,
  MindMapLayout,
  MindSubtree,
  NodeSize,
  ViewportSize,
  VisibleMindMapLayout,
} from "../core";
import type {
  CameraMotionOptions,
  CreateMindMapControllerOptions,
  MindMapAnimatedCamera,
  MindMapEditingState,
  MindMapOutlineItem,
} from "./types";
import {
  computed,
  createAnimatedValue,
  batch as runBatch,
  signal,
  untracked,
} from "nsh";
import {
  computeViewportWorldBounds,
  createMindMap,
  cullVisibleLayout,
  layoutMindMap,
  HistoryStack as MindHistoryStack,
} from "../core";
import { buildOutlineItems, hasDocNode, sameReferenceList } from "./selection";

const MAX_ALLOC_ATTEMPTS = 10_000;
const CAMERA_SPRING = { stiffness: 320, damping: 32, mass: 1 } as const;

export function cleanNum(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return value === 0 ? 0 : value;
}

export interface ControllerStateStore<TMeta = Record<string, unknown>> {
  readonly minZoom: number;
  readonly maxZoom: number;
  readonly clock: () => string;
  readonly history: HistoryStack<TMeta>;
  readonly docSignal: Signal<MindMapDocument<TMeta>>;
  readonly selectedIdsSignal: Signal<readonly string[]>;
  readonly selectedId: Accessor<string | undefined>;
  readonly editingSignal: Signal<MindMapEditingState | null>;
  readonly draggingIdsSignal: Signal<readonly string[]>;
  readonly dropPreviewSignal: Signal<DropTargetMatch | null>;
  readonly hasClipboardSignal: Signal<boolean>;
  readonly agentHighlightsSignal: Signal<ReadonlySet<string>>;
  readonly undoCountSignal: Signal<number>;
  readonly redoCountSignal: Signal<number>;
  readonly canUndo: Accessor<boolean>;
  readonly canRedo: Accessor<boolean>;
  readonly layoutOptsSignal: Signal<LayoutOptions>;
  readonly layoutMode: Accessor<LayoutMode>;
  readonly measuredSignal: Signal<ReadonlyMap<string, NodeSize>>;
  readonly cameraSignal: Signal<CameraTransform>;
  readonly animatedCamera: MindMapAnimatedCamera;
  readonly viewportSignal: Signal<ViewportSize>;
  readonly layout: Accessor<MindMapLayout<TMeta>>;
  readonly visibleLayout: Accessor<VisibleMindMapLayout<TMeta>>;
  readonly outlineRows: Accessor<MindMapOutlineItem<TMeta>[]>;

  getLastAgentBatchId: () => string | null;
  setLastAgentBatchId: (batchId: string | null) => void;
  getClipboard: () => readonly MindSubtree<TMeta>[] | null;
  setClipboard: (value: readonly MindSubtree<TMeta>[] | null) => void;
  clearDragState: () => void;
  syncHistorySignals: () => void;
  clampZoom: (zoom: number) => number;
  writeCamera: (
    next: CameraTransform,
    options?: CameraMotionOptions,
  ) => CameraTransform;
  allocateNodeId: (doc: MindMapDocument<TMeta>) => string;
  nextHumanBatchId: (prefix: string) => string;
}

export function createControllerStateStore<TMeta = Record<string, unknown>>(
  options: CreateMindMapControllerOptions<TMeta> = {},
): ControllerStateStore<TMeta> {
  const clock = options.now ?? (() => new Date().toISOString());
  const minZoom =
    options.minZoom !== undefined &&
    Number.isFinite(options.minZoom) &&
    options.minZoom > 0
      ? options.minZoom
      : 0.25;
  const maxZoom = Math.max(
    minZoom,
    options.maxZoom !== undefined &&
      Number.isFinite(options.maxZoom) &&
      options.maxZoom > 0
      ? options.maxZoom
      : 3,
  );
  const overscanPx =
    options.overscanPx !== undefined &&
    Number.isFinite(options.overscanPx) &&
    options.overscanPx >= 0
      ? options.overscanPx
      : 160;
  const virtualizationThreshold =
    options.virtualizationThreshold !== undefined &&
    Number.isFinite(options.virtualizationThreshold) &&
    options.virtualizationThreshold >= 0
      ? Math.floor(options.virtualizationThreshold)
      : 0;

  const initialDoc =
    options.initialDocument ??
    createMindMap<TMeta>(
      options.id ?? "mindmap",
      options.title ?? "Mind Map",
      clock(),
    );

  const clampZoom = (z: number): number =>
    Math.min(maxZoom, Math.max(minZoom, cleanNum(z, 1)));

  const startCamera: CameraTransform = {
    panX: cleanNum(options.initialCamera?.panX ?? 0, 0),
    panY: cleanNum(options.initialCamera?.panY ?? 0, 0),
    zoom: clampZoom(options.initialCamera?.zoom ?? 1),
  };

  const history = new MindHistoryStack<TMeta>({
    maxDepth: options.historyMaxDepth ?? 100,
  });
  let nodeSequence = 1;
  let batchSequence = 1;
  let springGeneration = 0;
  let lastAgentBatchId: string | null = null;
  let clipboardSubtrees: readonly MindSubtree<TMeta>[] | null = null;

  const docSignal = signal<MindMapDocument<TMeta>>(initialDoc);
  const selectedIdsSignal = signal<readonly string[]>(
    hasDocNode(initialDoc, initialDoc.rootId) ? [initialDoc.rootId] : [],
  );
  const editingSignal = signal<MindMapEditingState | null>(null);
  const draggingIdsSignal = signal<readonly string[]>([]);
  const dropPreviewSignal = signal<DropTargetMatch | null>(null);
  const hasClipboardSignal = signal(false);
  const agentHighlightsSignal = signal<ReadonlySet<string>>(new Set());
  const undoCountSignal = signal(0);
  const redoCountSignal = signal(0);
  const layoutOptsSignal = signal<LayoutOptions>({ ...options.layoutOptions });
  const measuredSignal = signal<ReadonlyMap<string, NodeSize>>(new Map());
  const cameraSignal = signal<CameraTransform>(startCamera);
  const springOriginSignal = signal<CameraTransform | null>(null);
  const viewportSignal = signal<ViewportSize>({
    width: Math.max(0, cleanNum(options.initialViewportSize?.width ?? 0, 0)),
    height: Math.max(0, cleanNum(options.initialViewportSize?.height ?? 0, 0)),
  });

  const animatedCamera: MindMapAnimatedCamera = {
    panX: createAnimatedValue(startCamera.panX),
    panY: createAnimatedValue(startCamera.panY),
    zoom: createAnimatedValue(startCamera.zoom),
  };

  const syncHistorySignals = (): void => {
    undoCountSignal.set(history.undoCount);
    redoCountSignal.set(history.redoCount);
  };

  const clearDragState = (): void => {
    runBatch(() => {
      if (untracked(() => draggingIdsSignal()).length > 0) {
        draggingIdsSignal.set([]);
      }
      if (untracked(() => dropPreviewSignal()) !== null) {
        dropPreviewSignal.set(null);
      }
    });
  };

  const writeCamera = (
    next: CameraTransform,
    motion?: CameraMotionOptions,
  ): CameraTransform => {
    const prevCam = untracked(() => cameraSignal());
    const normalized: CameraTransform = {
      panX: cleanNum(next.panX, 0),
      panY: cleanNum(next.panY, 0),
      zoom: clampZoom(next.zoom),
    };
    springGeneration += 1;
    const currentGen = springGeneration;
    cameraSignal.set(normalized);
    if (motion?.animated) {
      springOriginSignal.set(prevCam);
      void Promise.all([
        animatedCamera.panX.spring(normalized.panX, CAMERA_SPRING),
        animatedCamera.panY.spring(normalized.panY, CAMERA_SPRING),
        animatedCamera.zoom.spring(normalized.zoom, CAMERA_SPRING),
      ]).then(() => {
        if (springGeneration === currentGen) {
          springOriginSignal.set(null);
        }
      });
    } else {
      if (untracked(() => springOriginSignal()) !== null) {
        springOriginSignal.set(null);
      }
      animatedCamera.panX.set(normalized.panX);
      animatedCamera.panY.set(normalized.panY);
      animatedCamera.zoom.set(normalized.zoom);
    }
    return normalized;
  };

  const selectedId = computed(() => {
    const list = selectedIdsSignal();
    return list[list.length - 1];
  });
  const canUndo = computed(() => undoCountSignal() > 0);
  const canRedo = computed(() => redoCountSignal() > 0);
  const layoutMode = computed<LayoutMode>(
    () => layoutOptsSignal().mode ?? "logic-right",
  );

  const layout = computed<MindMapLayout<TMeta>>(
    () => layoutMindMap(docSignal(), measuredSignal(), layoutOptsSignal()),
    { equals: (prev, next) => prev.shape === next.shape },
  );

  const visibleLayout = computed<VisibleMindMapLayout<TMeta>>(
    () => {
      const currentLayout = layout();
      const vp = viewportSignal();
      if (
        vp.width <= 0 ||
        vp.height <= 0 ||
        currentLayout.nodes.length <= virtualizationThreshold
      ) {
        return {
          bounds: {
            left: 0,
            top: 0,
            right: currentLayout.width,
            bottom: currentLayout.height,
          },
          nodes: currentLayout.nodes,
          edges: currentLayout.edges,
        };
      }
      const cam = cameraSignal();
      const originCam = springOriginSignal();
      const pinned = [...selectedIdsSignal(), ...draggingIdsSignal()];
      const edit = editingSignal();
      if (edit) pinned.push(edit.nodeId);
      const preview = dropPreviewSignal();
      if (preview) {
        pinned.push(preview.targetId, preview.newParentId);
      }
      const destCulled = cullVisibleLayout(currentLayout, cam, vp, {
        overscanPx,
        pinnedNodeIds: pinned,
      });
      if (!originCam) {
        return destCulled;
      }
      const originBounds = computeViewportWorldBounds(
        originCam,
        vp,
        overscanPx,
      );
      const unionBounds = {
        left: Math.min(destCulled.bounds.left, originBounds.left),
        top: Math.min(destCulled.bounds.top, originBounds.top),
        right: Math.max(destCulled.bounds.right, originBounds.right),
        bottom: Math.max(destCulled.bounds.bottom, originBounds.bottom),
      };
      const pinnedSet = new Set<string>(pinned);
      return {
        bounds: unionBounds,
        nodes: currentLayout.nodes.filter(
          (item) =>
            pinnedSet.has(item.id) ||
            (item.x + item.width >= unionBounds.left &&
              item.x <= unionBounds.right &&
              item.y + item.height >= unionBounds.top &&
              item.y <= unionBounds.bottom),
        ),
        edges: currentLayout.edges.filter(
          (edge) =>
            Math.max(edge.x1, edge.x2) >= unionBounds.left &&
            Math.min(edge.x1, edge.x2) <= unionBounds.right &&
            Math.max(edge.y1, edge.y2) >= unionBounds.top &&
            Math.min(edge.y1, edge.y2) <= unionBounds.bottom,
        ),
      };
    },
    {
      equals: (prev, next) =>
        sameReferenceList(prev.nodes, next.nodes) &&
        sameReferenceList(prev.edges, next.edges),
    },
  );

  const outlineRows = computed(() => buildOutlineItems(docSignal()));

  function allocateNodeId(doc: MindMapDocument<TMeta>): string {
    const tried = new Set<string>();
    for (let attempt = 0; attempt < MAX_ALLOC_ATTEMPTS; attempt += 1) {
      const candidate = options.idFactory
        ? options.idFactory(doc, nodeSequence)
        : `${doc.id}-node-${String(nodeSequence)}`;
      nodeSequence += 1;
      if (typeof candidate !== "string" || candidate.trim().length === 0) {
        throw new Error("Controller idFactory must return a non-empty id");
      }
      if (options.idFactory && tried.has(candidate)) {
        throw new Error(`Controller idFactory repeated id "${candidate}"`);
      }
      tried.add(candidate);
      if (!hasDocNode(doc, candidate)) return candidate;
    }
    throw new Error("Unable to allocate unique node id");
  }

  function nextHumanBatchId(prefix: string): string {
    const id = `${untracked(() => docSignal()).id}-${prefix}-${String(batchSequence)}`;
    batchSequence += 1;
    return id;
  }

  return {
    minZoom,
    maxZoom,
    clock,
    history,
    docSignal,
    selectedIdsSignal,
    selectedId,
    editingSignal,
    draggingIdsSignal,
    dropPreviewSignal,
    hasClipboardSignal,
    agentHighlightsSignal,
    undoCountSignal,
    redoCountSignal,
    canUndo,
    canRedo,
    layoutOptsSignal,
    layoutMode,
    measuredSignal,
    cameraSignal,
    animatedCamera,
    viewportSignal,
    layout,
    visibleLayout,
    outlineRows,
    getLastAgentBatchId: () => lastAgentBatchId,
    setLastAgentBatchId: (batchId) => {
      lastAgentBatchId = batchId;
    },
    getClipboard: () => clipboardSubtrees,
    setClipboard: (value) => {
      const normalized = value && value.length > 0 ? [...value] : null;
      clipboardSubtrees = normalized;
      hasClipboardSignal.set(normalized !== null);
    },
    clearDragState,
    syncHistorySignals,
    clampZoom,
    writeCamera,
    allocateNodeId,
    nextHumanBatchId,
  };
}
