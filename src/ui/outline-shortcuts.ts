import type { Modifiers } from "nsh";
import type { MindMapController } from "../controller";
import type { MindMapDocument, MindNode } from "../core";
import type { CanvasClickTracker } from "./standalone-surface";
import { keymap, platform } from "nsh";

export function activateOutlineRow<TMeta>(
  nodeId: string,
  clickCount: number,
  modifiers: Modifiers,
  tracker: CanvasClickTracker,
  ctrl: MindMapController<TMeta> | undefined,
  readOnly: boolean,
  surfaceId: string | undefined,
  onSelect: ((id: string) => void) | undefined,
  focusOutline: () => void,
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
    focusOutline();
    return;
  }
  if (
    clickCount >= 2 &&
    tracker.lastPlainNodeId === nodeId &&
    ctrl &&
    !readOnly
  ) {
    tracker.lastPlainNodeId = null;
    ctrl.startEditing(nodeId, surfaceId);
    onSelect?.(nodeId);
    return;
  }
  tracker.lastPlainNodeId = nodeId;
  ctrl?.select(nodeId);
  onSelect?.(nodeId);
  focusOutline();
}

const OUTLINE_READONLY_KEYS = [
  "up",
  "down",
  "left",
  "right",
  "space",
  "mod+a",
  "mod+c",
] as const;

const OUTLINE_EDITABLE_KEYS = [
  ...OUTLINE_READONLY_KEYS,
  "tab",
  "shift+tab",
  "enter",
  "backspace",
  "delete",
  "f2",
  "mod+enter",
  "mod+z",
  "mod+shift+z",
  "mod+l",
  "mod+v",
  ...(platform.os === "macos" ? [] : (["ctrl+y"] as const)),
] as const;

export function resolveOutlineCaptureKeys(
  enabled: boolean,
  readOnly: boolean,
): "none" | readonly string[] {
  if (!enabled) return "none";
  return readOnly ? OUTLINE_READONLY_KEYS : OUTLINE_EDITABLE_KEYS;
}

function hasValidChild<TMeta>(
  doc: MindMapDocument<TMeta>,
  node: MindNode<TMeta> | undefined,
): boolean {
  if (!node) return false;
  return node.childIds.some(
    (cid) => cid !== node.id && Object.hasOwn(doc.nodes, cid),
  );
}

export function executeOutlineCommand<TMeta>(
  ctrl: MindMapController<TMeta>,
  command: string,
  readOnly: boolean,
  surfaceId?: string,
  onRevealNode?: (nodeId: string) => void,
): boolean {
  if (ctrl.editing() !== null) return false;
  const doc = ctrl.document();
  const currentId = ctrl.selectedId() ?? doc.rootId;
  const currentNode = Object.hasOwn(doc.nodes, currentId)
    ? doc.nodes[currentId]
    : undefined;

  switch (command) {
    case "up":
    case "down": {
      const nextId = ctrl.navigate(command, "outline");
      if (nextId) onRevealNode?.(nextId);
      return true;
    }
    case "left": {
      if (
        currentNode &&
        hasValidChild(doc, currentNode) &&
        !currentNode.collapsed
      ) {
        ctrl.setCollapsed(true, [currentId]);
        return true;
      }
      if (currentNode?.parentId) {
        ctrl.select(currentNode.parentId);
        onRevealNode?.(currentNode.parentId);
      }
      return true;
    }
    case "right": {
      if (
        currentNode &&
        hasValidChild(doc, currentNode) &&
        currentNode.collapsed
      ) {
        ctrl.setCollapsed(false, [currentId]);
        return true;
      }
      if (hasValidChild(doc, currentNode)) {
        const nextId = ctrl.navigate("down", "outline");
        if (nextId) onRevealNode?.(nextId);
      }
      return true;
    }
    case "space": {
      ctrl.toggleCollapse();
      return true;
    }
    case "mod+a": {
      ctrl.selectAllVisible();
      return true;
    }
    case "mod+c": {
      ctrl.copySubtrees();
      return true;
    }
    case "mod+v": {
      if (readOnly) return false;
      ctrl.pasteSubtree();
      return true;
    }
    case "tab": {
      if (readOnly) return false;
      if (ctrl.selectedIds().length <= 1 && currentId === doc.rootId) {
        const created = ctrl.addChild(doc.rootId);
        if (created) onRevealNode?.(created.nodeId);
        return true;
      }
      const res = ctrl.indentNodes();
      if (res && ctrl.selectedId()) {
        onRevealNode?.(ctrl.selectedId()!);
      }
      return true;
    }
    case "shift+tab": {
      if (readOnly) return false;
      const res = ctrl.outdentNodes();
      if (res && ctrl.selectedId()) {
        onRevealNode?.(ctrl.selectedId()!);
      }
      return true;
    }
    case "enter": {
      if (readOnly) return false;
      const created =
        currentId === doc.rootId
          ? ctrl.addChild(doc.rootId)
          : ctrl.addSibling();
      if (created) onRevealNode?.(created.nodeId);
      return true;
    }
    case "f2":
    case "mod+enter": {
      if (readOnly) return false;
      const started = ctrl.startEditing(undefined, surfaceId);
      if (started && ctrl.selectedId()) {
        onRevealNode?.(ctrl.selectedId()!);
      }
      return started;
    }
    case "backspace":
    case "delete": {
      if (readOnly) return false;
      ctrl.deleteNodes();
      return true;
    }
    case "mod+z": {
      if (readOnly) return false;
      ctrl.undo();
      return true;
    }
    case "mod+shift+z":
    case "ctrl+y": {
      if (readOnly) return false;
      ctrl.redo();
      return true;
    }
    case "mod+l": {
      if (readOnly) return false;
      ctrl.toggleLock();
      return true;
    }
    default:
      return false;
  }
}

export function bindFocusedOutlineShortcuts<TMeta>(
  ctrl: MindMapController<TMeta>,
  readOnly: boolean,
  surfaceId?: string,
  onRevealNode?: (nodeId: string) => void,
): () => void {
  const run = (cmd: string) => () => {
    executeOutlineCommand(ctrl, cmd, readOnly, surfaceId, onRevealNode);
  };

  const unbindArrows = keymap.bind(
    {
      up: run("up"),
      down: run("down"),
      left: run("left"),
      right: run("right"),
    },
    {
      when: "notEditing",
      forFocus: true,
      overFocused: "pointer",
      repeat: true,
    },
  );

  const actions: Record<string, () => void> = {
    space: run("space"),
    "mod+a": run("mod+a"),
    "mod+c": run("mod+c"),
  };

  if (!readOnly) {
    actions.tab = run("tab");
    actions["shift+tab"] = run("shift+tab");
    actions.enter = run("enter");
    actions.backspace = run("backspace");
    actions.delete = run("delete");
    actions.f2 = run("f2");
    actions["mod+enter"] = run("mod+enter");
    actions["mod+z"] = run("mod+z");
    actions["mod+shift+z"] = run("mod+shift+z");
    actions["mod+l"] = run("mod+l");
    actions["mod+v"] = run("mod+v");
    if (platform.os !== "macos") {
      actions["ctrl+y"] = run("ctrl+y");
    }
  }

  const unbindActions = keymap.bind(actions, {
    when: "notEditing",
    forFocus: true,
    overFocused: "pointer",
    repeat: false,
  });

  return () => {
    unbindArrows();
    unbindActions();
  };
}
