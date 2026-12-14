import type { Accessor, AnimatedValue } from "nsh";
import type {
  CameraTransform,
  DropHitTestOptions,
  DropTargetMatch,
  FitToViewOptions,
  HistoryStepResult,
  LayoutMode,
  LayoutOptions,
  MarkdownExportOptions,
  MarkdownImportOptions,
  MindMapDocument,
  MindMapLayout,
  MindNode,
  MindPatchBatch,
  MindPatchResult,
  MindSubtree,
  NavigationDirection,
  NodeSize,
  ViewportSize,
  VisibleMindMapLayout,
  WorldPoint,
} from "../core";

export interface MindMapEditingState {
  nodeId: string;
  draftTitle: string;
  surface?: string;
}

export interface MindMapAnimatedCamera {
  readonly panX: AnimatedValue;
  readonly panY: AnimatedValue;
  readonly zoom: AnimatedValue;
}

export interface MindMapOutlineItem<TMeta = Record<string, unknown>> {
  id: string;
  depth: number;
  node: MindNode<TMeta>;
}

export interface CameraMotionOptions {
  animated?: boolean;
}

export interface EnsureNodeVisibleOptions extends CameraMotionOptions {
  marginPx?: number;
}

export interface ApplyControllerBatchOptions {
  recordHistory?: boolean;
  anchorNodeId?: string | null;
  selectIds?: readonly string[];
}

export interface ControllerImportMarkdownOptions extends MarkdownImportOptions {
  parentId?: string;
  index?: number;
  replaceDocument?: boolean;
}

export interface CreateMindMapControllerOptions<
  TMeta = Record<string, unknown>,
> {
  initialDocument?: MindMapDocument<TMeta>;
  id?: string;
  title?: string;
  layoutOptions?: LayoutOptions;
  initialCamera?: Partial<CameraTransform>;
  initialViewportSize?: ViewportSize;
  historyMaxDepth?: number;
  overscanPx?: number;
  virtualizationThreshold?: number;
  minZoom?: number;
  maxZoom?: number;
  now?: () => string;
  idFactory?: (doc: MindMapDocument<TMeta>, sequence: number) => string;
}

export interface CreatedNodeOutcome<TMeta = Record<string, unknown>> {
  nodeId: string;
  result: MindPatchResult<TMeta>;
}

export interface MindMapController<TMeta = Record<string, unknown>> {
  readonly document: Accessor<MindMapDocument<TMeta>>;
  readonly selectedIds: Accessor<readonly string[]>;
  readonly selectedId: Accessor<string | undefined>;
  readonly editing: Accessor<MindMapEditingState | null>;
  readonly draggingIds: Accessor<readonly string[]>;
  readonly dropPreview: Accessor<DropTargetMatch | null>;
  readonly hasClipboard: Accessor<boolean>;
  readonly agentHighlightIds: Accessor<ReadonlySet<string>>;
  readonly canUndo: Accessor<boolean>;
  readonly canRedo: Accessor<boolean>;
  readonly undoCount: Accessor<number>;
  readonly redoCount: Accessor<number>;
  readonly layoutOptions: Accessor<LayoutOptions>;
  readonly layoutMode: Accessor<LayoutMode>;
  readonly measuredSizes: Accessor<ReadonlyMap<string, NodeSize>>;
  readonly camera: Accessor<CameraTransform>;
  readonly animatedCamera: MindMapAnimatedCamera;
  readonly viewportSize: Accessor<ViewportSize>;
  readonly layout: Accessor<MindMapLayout<TMeta>>;
  readonly visibleLayout: Accessor<VisibleMindMapLayout<TMeta>>;
  readonly outlineRows: Accessor<MindMapOutlineItem<TMeta>[]>;

  select: (nodeId: string | undefined) => void;
  selectMany: (nodeIds: Iterable<string>) => void;
  toggleSelection: (nodeId: string) => void;
  selectAllVisible: () => readonly string[];

  startEditing: (nodeId?: string, surface?: string) => boolean;
  setEditingDraft: (draftTitle: string) => void;
  commitEditing: () => MindPatchResult<TMeta> | null;
  cancelEditing: () => void;

  applyBatch: (
    batch: MindPatchBatch<TMeta>,
    options?: ApplyControllerBatchOptions,
  ) => MindPatchResult<TMeta>;
  undo: () => HistoryStepResult<TMeta>;
  redo: () => HistoryStepResult<TMeta>;
  replaceDocument: (nextDocument: MindMapDocument<TMeta>) => void;
  clearAgentHighlights: () => void;

  addChild: (
    parentId?: string,
    title?: string,
  ) => CreatedNodeOutcome<TMeta> | null;
  addSibling: (
    nodeId?: string,
    title?: string,
  ) => CreatedNodeOutcome<TMeta> | null;
  updateNodeTitle: (
    nodeId: string,
    title: string,
  ) => MindPatchResult<TMeta> | null;
  deleteNodes: (nodeIds?: Iterable<string>) => MindPatchResult<TMeta> | null;
  setCollapsed: (
    collapsed: boolean,
    nodeIds?: Iterable<string>,
  ) => MindPatchResult<TMeta> | null;
  toggleCollapse: (
    target?: string | Iterable<string>,
  ) => MindPatchResult<TMeta> | null;
  setLocked: (
    locked: boolean,
    nodeIds?: Iterable<string>,
  ) => MindPatchResult<TMeta> | null;
  toggleLock: (
    target?: string | Iterable<string>,
  ) => MindPatchResult<TMeta> | null;
  canIndent: (target?: string | Iterable<string>) => boolean;
  canOutdent: (target?: string | Iterable<string>) => boolean;
  indentNodes: (
    target?: string | Iterable<string>,
  ) => MindPatchResult<TMeta> | null;
  outdentNodes: (
    target?: string | Iterable<string>,
  ) => MindPatchResult<TMeta> | null;

  startDrag: (leadNodeId: string) => readonly string[];
  updateDragPreview: (
    worldPoint: WorldPoint,
    options?: DropHitTestOptions,
  ) => DropTargetMatch | null;
  commitDrop: () => MindPatchResult<TMeta> | null;
  cancelDrag: () => void;
  dropNodes: (
    draggedIds: Iterable<string>,
    match: DropTargetMatch,
  ) => MindPatchResult<TMeta> | null;

  navigate: (
    direction: NavigationDirection,
    mode?: "spatial" | "outline",
  ) => string | null;
  copySubtree: (nodeId?: string) => MindSubtree<TMeta> | null;
  copySubtrees: (nodeIds?: Iterable<string>) => MindSubtree<TMeta>[];
  pasteSubtree: (
    subtree?: MindSubtree<TMeta> | readonly MindSubtree<TMeta>[],
    parentId?: string,
    index?: number,
  ) => MindPatchResult<TMeta> | null;
  exportMarkdown: (options?: MarkdownExportOptions) => string;
  importMarkdown: (
    markdown: string,
    options?: ControllerImportMarkdownOptions,
  ) => MindMapDocument<TMeta>;

  setLayoutMode: (mode: LayoutMode) => void;
  setLayoutOptions: (options: LayoutOptions) => void;
  recordNodeSize: (nodeId: string, width: number, height: number) => void;
  setViewportSize: (size: ViewportSize) => void;
  setCamera: (camera: Partial<CameraTransform>) => void;
  panBy: (deltaScreenX: number, deltaScreenY: number) => void;
  zoomTo: (
    zoom: number,
    screenAnchor?: WorldPoint,
    options?: CameraMotionOptions,
  ) => void;
  zoomBy: (
    factor: number,
    screenAnchor?: WorldPoint,
    options?: CameraMotionOptions,
  ) => void;
  fitToView: (
    viewport?: ViewportSize,
    options?: FitToViewOptions & CameraMotionOptions,
  ) => CameraTransform;
  ensureNodeVisible: (
    nodeId?: string,
    options?: EnsureNodeVisibleOptions,
  ) => CameraTransform;
}
