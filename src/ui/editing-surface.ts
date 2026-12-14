import type { Accessor } from "nsh";
import type { MindMapController } from "../controller";
import { cleanup, signal } from "nsh";

interface MountedSurfaceEntry {
  readonly surfaceId: string;
  readonly isReadOnly: () => boolean;
  readonly hasFocusWithin: Accessor<boolean>;
}

export interface EditingSurfaceHandle {
  readonly surfaceId: string;
  isMounted: () => boolean;
  ownsEditing: () => boolean;
}

const controllerSurfaces = new WeakMap<object, MountedSurfaceEntry[]>();
let surfaceCounter = 1;

export function registerEditingSurface<TMeta>(
  ctrl: MindMapController<TMeta> | undefined,
  prefix: string,
  isReadOnly: () => boolean,
  hasFocusWithin: Accessor<boolean>,
): EditingSurfaceHandle {
  const surfaceId = `${prefix}-${String(surfaceCounter)}`;
  surfaceCounter += 1;
  let mounted = true;
  const registryTick = signal(0);

  if (ctrl) {
    const list = controllerSurfaces.get(ctrl) ?? [];
    const entry: MountedSurfaceEntry = {
      surfaceId,
      isReadOnly,
      hasFocusWithin,
    };
    list.push(entry);
    controllerSurfaces.set(ctrl, list);
    cleanup(() => {
      mounted = false;
      const cur = controllerSurfaces.get(ctrl);
      if (cur) {
        const idx = cur.indexOf(entry);
        if (idx !== -1) cur.splice(idx, 1);
      }
      registryTick.update((n) => n + 1);
    });
  } else {
    cleanup(() => {
      mounted = false;
    });
  }

  const ownsEditing = (): boolean => {
    registryTick();
    if (!ctrl || isReadOnly()) return false;
    const edit = ctrl.editing();
    if (!edit) return false;
    if (edit.surface !== undefined) {
      return edit.surface === surfaceId;
    }
    const editableList = (controllerSurfaces.get(ctrl) ?? []).filter(
      (item) => !item.isReadOnly(),
    );
    const focusedOwner = editableList.find((item) => item.hasFocusWithin());
    if (focusedOwner) {
      return focusedOwner.surfaceId === surfaceId;
    }
    return editableList[0]?.surfaceId === surfaceId;
  };

  return {
    surfaceId,
    isMounted: () => mounted,
    ownsEditing,
  };
}
