import type { MindMapController } from "../controller";
import { keymap, platform } from "nsh";

const READONLY_CAPTURE_KEYS = [
  "space",
  "up",
  "down",
  "left",
  "right",
  "mod+0",
  "mod+plus",
  "mod+minus",
  "mod+a",
  "mod+c",
] as const;

const EDITABLE_CAPTURE_KEYS = [
  ...READONLY_CAPTURE_KEYS,
  "tab",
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

export function resolveCanvasCaptureKeys(
  enabled: boolean,
  readOnly: boolean,
): "none" | readonly string[] {
  if (!enabled) return "none";
  return readOnly ? READONLY_CAPTURE_KEYS : EDITABLE_CAPTURE_KEYS;
}

export function executeCanvasCommand<TMeta>(
  ctrl: MindMapController<TMeta>,
  command: string,
  readOnly = false,
  surfaceId?: string,
): boolean {
  if (ctrl.editing() !== null) return false;
  if (
    ctrl.draggingIds().length > 0 &&
    command !== "mod+0" &&
    command !== "mod+plus" &&
    command !== "mod+minus"
  ) {
    return false;
  }

  switch (command) {
    case "up":
    case "down":
    case "left":
    case "right": {
      const nextId = ctrl.navigate(command);
      if (nextId) {
        ctrl.ensureNodeVisible(nextId, { animated: true });
      }
      return true;
    }
    case "space": {
      ctrl.toggleCollapse();
      return true;
    }
    case "mod+0": {
      ctrl.fitToView(undefined, { animated: true });
      return true;
    }
    case "mod+plus": {
      ctrl.zoomBy(1.15, undefined, { animated: true });
      return true;
    }
    case "mod+minus": {
      ctrl.zoomBy(1 / 1.15, undefined, { animated: true });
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
      const created = ctrl.addChild();
      if (created) {
        ctrl.ensureNodeVisible(created.nodeId, { animated: true });
      }
      return true;
    }
    case "enter": {
      if (readOnly) return false;
      const created = ctrl.addSibling();
      if (created) {
        ctrl.ensureNodeVisible(created.nodeId, { animated: true });
      }
      return true;
    }
    case "f2":
    case "mod+enter": {
      if (readOnly) return false;
      const started = ctrl.startEditing(undefined, surfaceId);
      if (started) {
        ctrl.ensureNodeVisible(undefined, { animated: true });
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

export function bindFocusedCanvasShortcuts<TMeta>(
  ctrl: MindMapController<TMeta>,
  readOnly: boolean,
  surfaceId?: string,
): () => void {
  const run = (cmd: string) => () => {
    executeCanvasCommand(ctrl, cmd, readOnly, surfaceId);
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

  const actionBindings: Record<string, () => void> = {
    space: run("space"),
    "mod+0": run("mod+0"),
    "mod+plus": run("mod+plus"),
    "mod+minus": run("mod+minus"),
    "mod+a": run("mod+a"),
    "mod+c": run("mod+c"),
  };

  if (!readOnly) {
    actionBindings.tab = run("tab");
    actionBindings.enter = run("enter");
    actionBindings.backspace = run("backspace");
    actionBindings.delete = run("delete");
    actionBindings.f2 = run("f2");
    actionBindings["mod+enter"] = run("mod+enter");
    actionBindings["mod+z"] = run("mod+z");
    actionBindings["mod+shift+z"] = run("mod+shift+z");
    actionBindings["mod+l"] = run("mod+l");
    actionBindings["mod+v"] = run("mod+v");
    if (platform.os !== "macos") {
      actionBindings["ctrl+y"] = run("ctrl+y");
    }
  }

  const unbindActions = keymap.bind(actionBindings, {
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

export function bindActiveDragEscape(onCancelDrag: () => void): () => void {
  return keymap.bind(
    "escape",
    () => {
      onCancelDrag();
    },
    {
      when: "notEditing",
      forFocus: true,
      overFocused: true,
    },
  );
}
