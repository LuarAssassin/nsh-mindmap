import type { Point } from "nsh";
import type { MindMapController } from "../controller";
import type { CustomContextMenuItem, MindMapContextMenuContext } from "./types";
import { Menu } from "nsh/desktop";

export interface CanvasMenuOptions<TMeta = Record<string, unknown>> {
  readOnly: boolean;
  surfaceId?: string;
  onSelect?: (nodeId: string) => void;
  onToggleCollapse?: (nodeId: string) => void;
  onFocusCanvas?: () => void;
  onCancelPointerDrag?: () => void;
  extraItems?: (
    context: MindMapContextMenuContext<TMeta>,
  ) => readonly CustomContextMenuItem[];
}

function isSeparatorItem(item: CustomContextMenuItem): boolean {
  return Boolean(item && "type" in item && item.type === "separator");
}

function appendExtraItems<TMeta>(
  baseItems: CustomContextMenuItem[],
  context: MindMapContextMenuContext<TMeta>,
  extraItems?: (
    ctx: MindMapContextMenuContext<TMeta>,
  ) => readonly CustomContextMenuItem[],
): CustomContextMenuItem[] {
  if (!extraItems) return baseItems;
  const normalized: CustomContextMenuItem[] = [];
  for (const entry of extraItems(context)) {
    if (!entry) continue;
    if (isSeparatorItem(entry)) {
      if (
        normalized.length === 0 ||
        isSeparatorItem(normalized[normalized.length - 1])
      ) {
        continue;
      }
      normalized.push(entry);
    } else {
      normalized.push(entry);
    }
  }
  while (
    normalized.length > 0 &&
    isSeparatorItem(normalized[normalized.length - 1])
  ) {
    normalized.pop();
  }
  if (normalized.length === 0) return baseItems;
  return [...baseItems, { type: "separator" }, ...normalized];
}

export function buildNodeContextMenuItems<TMeta = Record<string, unknown>>(
  ctrl: MindMapController<TMeta>,
  nodeId: string,
  options: CanvasMenuOptions<TMeta>,
): CustomContextMenuItem[] {
  const doc = ctrl.document();
  const selected = ctrl.selectedIds();
  const readOnly = options.readOnly;
  const isMulti = selected.length > 1;

  const validNodes = selected
    .filter((id) => Object.hasOwn(doc.nodes, id))
    .map((id) => doc.nodes[id]!);
  const collapsibleNodes = validNodes.filter((n) => n.childIds.length > 0);
  const anyExpanded = collapsibleNodes.some((n) => !n.collapsed);
  const collapseLabel =
    collapsibleNodes.length > 0 && !anyExpanded ? "Expand" : "Collapse";

  const anyUnlocked = validNodes.some((n) => !n.locked);
  const lockLabel = validNodes.length > 0 && !anyUnlocked ? "Unlock" : "Lock";
  const hasDeletable = selected.some(
    (id) => id !== doc.rootId && Object.hasOwn(doc.nodes, id),
  );

  const items: CustomContextMenuItem[] = [
    {
      label: "Rename",
      shortcut: "f2",
      when: "notEditing",
      disabled: readOnly || isMulti,
      onSelect: () => {
        if (ctrl.startEditing(nodeId, options.surfaceId)) {
          ctrl.ensureNodeVisible(nodeId, { animated: true });
        }
      },
    },
    {
      label: "Add Child",
      shortcut: "tab",
      when: "notEditing",
      disabled: readOnly || isMulti,
      onSelect: () => {
        const created = ctrl.addChild(nodeId);
        if (created) {
          ctrl.ensureNodeVisible(created.nodeId, { animated: true });
        }
      },
    },
    {
      label: "Add Sibling",
      shortcut: "enter",
      when: "notEditing",
      disabled: readOnly || isMulti || nodeId === doc.rootId,
      onSelect: () => {
        const created = ctrl.addSibling(nodeId);
        if (created) {
          ctrl.ensureNodeVisible(created.nodeId, { animated: true });
        }
      },
    },
    { type: "separator" },
    {
      label: collapseLabel,
      shortcut: "space",
      when: "notEditing",
      disabled: collapsibleNodes.length === 0,
      onSelect: () => {
        ctrl.toggleCollapse(selected);
        if (selected.length === 1 && selected[0]) {
          options.onToggleCollapse?.(selected[0]);
        }
      },
    },
    {
      label: lockLabel,
      shortcut: "mod+l",
      when: "notEditing",
      disabled: readOnly || validNodes.length === 0,
      onSelect: () => {
        ctrl.toggleLock(selected);
      },
    },
    { type: "separator" },
    {
      label: "Copy Subtree",
      shortcut: "mod+c",
      when: "notEditing",
      disabled: validNodes.length === 0,
      onSelect: () => {
        ctrl.copySubtrees(selected);
      },
    },
    {
      label: "Paste Subtree",
      shortcut: "mod+v",
      when: "notEditing",
      disabled: readOnly || isMulti || !ctrl.hasClipboard(),
      onSelect: () => {
        ctrl.pasteSubtree(undefined, nodeId);
      },
    },
    { type: "separator" },
    {
      label: "Delete",
      shortcut: "backspace",
      when: "notEditing",
      destructive: true,
      disabled: readOnly || !hasDeletable,
      onSelect: () => {
        ctrl.deleteNodes(selected);
      },
    },
  ];

  return appendExtraItems(
    items,
    {
      controller: ctrl,
      targetNodeId: nodeId,
      selectedIds: selected,
      readOnly,
    },
    options.extraItems,
  );
}

export function buildCanvasContextMenuItems<TMeta = Record<string, unknown>>(
  ctrl: MindMapController<TMeta>,
  options: CanvasMenuOptions<TMeta>,
): CustomContextMenuItem[] {
  const doc = ctrl.document();
  const selected = ctrl.selectedIds();
  const isMulti = selected.length > 1;
  const readOnly = options.readOnly;
  const pasteParentId = ctrl.selectedId() ?? doc.rootId;

  const items: CustomContextMenuItem[] = [
    {
      label: "Add Child to Root",
      disabled: readOnly,
      onSelect: () => {
        const created = ctrl.addChild(doc.rootId);
        if (created) {
          ctrl.ensureNodeVisible(created.nodeId, { animated: true });
        }
      },
    },
    {
      label: "Paste Subtree",
      shortcut: "mod+v",
      when: "notEditing",
      disabled: readOnly || isMulti || !ctrl.hasClipboard(),
      onSelect: () => {
        ctrl.pasteSubtree(undefined, pasteParentId);
      },
    },
    { type: "separator" },
    {
      label: "Select All",
      shortcut: "mod+a",
      when: "notEditing",
      onSelect: () => {
        ctrl.selectAllVisible();
      },
    },
    {
      label: "Fit to View",
      shortcut: "mod+0",
      when: "notEditing",
      onSelect: () => {
        ctrl.fitToView(undefined, { animated: true });
      },
    },
    { type: "separator" },
    {
      label: "Undo",
      shortcut: "mod+z",
      when: "notEditing",
      disabled: readOnly || !ctrl.canUndo(),
      onSelect: () => {
        ctrl.undo();
      },
    },
    {
      label: "Redo",
      shortcut: "mod+shift+z",
      when: "notEditing",
      disabled: readOnly || !ctrl.canRedo(),
      onSelect: () => {
        ctrl.redo();
      },
    },
  ];

  return appendExtraItems(
    items,
    {
      controller: ctrl,
      targetNodeId: null,
      selectedIds: ctrl.selectedIds(),
      readOnly,
    },
    options.extraItems,
  );
}

export function openNodeContextMenu<TMeta = Record<string, unknown>>(
  ctrl: MindMapController<TMeta>,
  nodeId: string,
  pagePosition: Point,
  options: CanvasMenuOptions<TMeta>,
): void {
  if (ctrl.draggingIds().length > 0) {
    options.onCancelPointerDrag?.();
    ctrl.cancelDrag();
  }
  if (!options.readOnly && ctrl.editing()) {
    ctrl.commitEditing();
  }
  if (!ctrl.selectedIds().includes(nodeId)) {
    ctrl.select(nodeId);
    options.onSelect?.(nodeId);
  }
  options.onFocusCanvas?.();
  const items = buildNodeContextMenuItems(ctrl, nodeId, options);
  void Menu.popup(items, pagePosition);
}

export function openCanvasContextMenu<TMeta = Record<string, unknown>>(
  ctrl: MindMapController<TMeta>,
  pagePosition: Point,
  options: CanvasMenuOptions<TMeta>,
): void {
  if (ctrl.draggingIds().length > 0) {
    options.onCancelPointerDrag?.();
    ctrl.cancelDrag();
  }
  if (!options.readOnly && ctrl.editing()) {
    ctrl.commitEditing();
  }
  options.onFocusCanvas?.();
  const items = buildCanvasContextMenuItems(ctrl, options);
  void Menu.popup(items, pagePosition);
}
