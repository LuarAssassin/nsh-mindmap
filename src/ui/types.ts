import type { Accessor, JSX } from "nsh";
import type { MenuItem } from "nsh/desktop";
import type { MindMapController } from "../controller";
import type {
  LayoutOptions,
  MindMapDocument,
  MindNode,
  PositionedNode,
} from "../core";

export interface MindMapTheme {
  surface: string;
  nodeBg: string;
  nodeBorder: string;
  selectedBg: string;
  selectedBorder: string;
  lockedBorder: string;
  agentHighlightBg: string;
  agentHighlightBorder: string;
  agentHighlightGlow: string;
  dropIndicatorStroke: string;
  dropIndicatorFill: string;
  edgeStroke: string;
  ink: string;
  mutedInk: string;
  badgeBg: string;
}

export const defaultMindMapTheme: MindMapTheme = {
  surface: "#f8fafc",
  nodeBg: "#ffffff",
  nodeBorder: "#cbd5e1",
  selectedBg: "#eff6ff",
  selectedBorder: "#2563eb",
  lockedBorder: "#d97706",
  agentHighlightBg: "#ecfeff",
  agentHighlightBorder: "#0891b2",
  agentHighlightGlow: "#06b6d438",
  dropIndicatorStroke: "#2563eb",
  dropIndicatorFill: "#2563eb14",
  edgeStroke: "#94a3b8",
  ink: "#0f172a",
  mutedInk: "#64748b",
  badgeBg: "#f1f5f9",
};

export interface MindMapNodeSlotContext<TMeta = Record<string, unknown>> {
  readonly nodeId: string;
  readonly node: Accessor<MindNode<TMeta>>;
  readonly layoutNode: Accessor<PositionedNode<TMeta>>;
  readonly selected: Accessor<boolean>;
  readonly editing: Accessor<boolean>;
  readonly dragging: Accessor<boolean>;
  readonly agentHighlighted: Accessor<boolean>;
}

export interface MindMapContextMenuContext<TMeta = Record<string, unknown>> {
  readonly controller: MindMapController<TMeta>;
  readonly targetNodeId: string | null;
  readonly selectedIds: readonly string[];
  readonly readOnly: boolean;
}

export type CustomContextMenuItem = MenuItem | null | undefined | false;

export interface MindMapCanvasProps<TMeta = Record<string, unknown>> {
  controller?: MindMapController<TMeta>;
  document?: Accessor<MindMapDocument<TMeta>>;
  selectedId?: Accessor<string | undefined>;
  onSelect?: (nodeId: string) => void;
  onToggleCollapse?: (nodeId: string) => void;
  renderNodeAccessory?: (context: MindMapNodeSlotContext<TMeta>) => JSX.Element;
  renderNodeFooter?: (context: MindMapNodeSlotContext<TMeta>) => JSX.Element;
  contextMenu?: boolean;
  contextMenuItems?: (
    context: MindMapContextMenuContext<TMeta>,
  ) => readonly CustomContextMenuItem[];
  layoutOptions?: LayoutOptions;
  theme?: Partial<MindMapTheme>;
  readOnly?: boolean;
  keyboardShortcuts?: boolean;
  autoFocus?: boolean;
}

export interface MindMapOutlineRowSlotContext<TMeta = Record<string, unknown>> {
  readonly nodeId: Accessor<string>;
  readonly node: Accessor<MindNode<TMeta>>;
  readonly depth: Accessor<number>;
  readonly selected: Accessor<boolean>;
  readonly editing: Accessor<boolean>;
  readonly agentHighlighted: Accessor<boolean>;
}

export interface MindMapOutlineProps<TMeta = Record<string, unknown>> {
  controller?: MindMapController<TMeta>;
  document?: Accessor<MindMapDocument<TMeta>>;
  selectedId?: Accessor<string | undefined>;
  onSelect?: (nodeId: string) => void;
  onToggleCollapse?: (nodeId: string) => void;
  renderRowAccessory?: (
    context: MindMapOutlineRowSlotContext<TMeta>,
  ) => JSX.Element;
  theme?: Partial<MindMapTheme>;
  readOnly?: boolean;
  showActionBar?: boolean;
  keyboardShortcuts?: boolean;
  autoFocus?: boolean;
}
