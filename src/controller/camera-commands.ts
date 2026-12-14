import type {
  CameraTransform,
  FitToViewOptions,
  LayoutMode,
  LayoutOptions,
  ViewportSize,
  WorldPoint,
} from "../core";
import type { ControllerStateStore } from "./state";
import type {
  CameraMotionOptions,
  EnsureNodeVisibleOptions,
  MindMapController,
} from "./types";
import { batch as runBatch, untracked } from "nsh";
import {
  computeEnsureNodeVisiblePan,
  computeFitToViewCamera,
  computeFocusAnchorDelta,
} from "../core";
import { hasDocNode } from "./selection";
import { cleanNum } from "./state";

type CameraCommandSlice<TMeta> = Pick<
  MindMapController<TMeta>,
  | "setLayoutMode"
  | "setLayoutOptions"
  | "recordNodeSize"
  | "setViewportSize"
  | "setCamera"
  | "panBy"
  | "zoomTo"
  | "zoomBy"
  | "fitToView"
  | "ensureNodeVisible"
>;

export function createCameraCommands<TMeta = Record<string, unknown>>(
  s: ControllerStateStore<TMeta>,
): CameraCommandSlice<TMeta> {
  function commitLayoutOptions(nextOpts: LayoutOptions): void {
    const prevLayout = untracked(() => s.layout());
    const anchor = untracked(() => s.selectedId());
    const cam = untracked(() => s.cameraSignal());
    runBatch(() => {
      s.layoutOptsSignal.set(nextOpts);
      if (anchor) {
        const nextLayout = untracked(() => s.layout());
        const delta = computeFocusAnchorDelta(
          prevLayout,
          nextLayout,
          anchor,
          cam.zoom,
        );
        if (delta.deltaPanX !== 0 || delta.deltaPanY !== 0) {
          s.writeCamera({
            panX: cam.panX + delta.deltaPanX,
            panY: cam.panY + delta.deltaPanY,
            zoom: cam.zoom,
          });
        }
      }
    });
  }

  function zoomTo(
    targetZoom: number,
    screenAnchor?: WorldPoint,
    motion?: CameraMotionOptions,
  ): void {
    const cur = untracked(() => s.cameraSignal());
    const nextZoom = s.clampZoom(targetZoom);
    if (nextZoom === cur.zoom) return;
    const vp = untracked(() => s.viewportSignal());
    const anchorX = cleanNum(screenAnchor?.x ?? vp.width / 2, 0);
    const anchorY = cleanNum(screenAnchor?.y ?? vp.height / 2, 0);
    const ratio = nextZoom / cur.zoom;
    s.writeCamera(
      {
        panX: anchorX - (anchorX - cur.panX) * ratio,
        panY: anchorY - (anchorY - cur.panY) * ratio,
        zoom: nextZoom,
      },
      motion,
    );
  }

  return {
    setLayoutMode(mode: LayoutMode) {
      commitLayoutOptions({
        ...untracked(() => s.layoutOptsSignal()),
        mode,
      });
    },

    setLayoutOptions(nextOptions: LayoutOptions) {
      commitLayoutOptions({ ...nextOptions });
    },

    recordNodeSize(nodeId, width, height) {
      const doc = untracked(() => s.docSignal());
      if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width <= 0 ||
        height <= 0 ||
        !hasDocNode(doc, nodeId)
      ) {
        return;
      }
      const measured = untracked(() => s.measuredSignal());
      const current = measured.get(nodeId);
      const roundedW = Math.ceil(width);
      const roundedH = Math.ceil(height);
      if (
        current &&
        Math.abs(current.width - roundedW) < 1 &&
        Math.abs(current.height - roundedH) < 1
      ) {
        return;
      }
      const next = new Map(measured);
      next.set(nodeId, { width: roundedW, height: roundedH });
      s.measuredSignal.set(next);
    },

    setViewportSize(size: ViewportSize) {
      const w = Math.max(0, cleanNum(size.width, 0));
      const h = Math.max(0, cleanNum(size.height, 0));
      const cur = untracked(() => s.viewportSignal());
      if (cur.width === w && cur.height === h) return;
      s.viewportSignal.set({ width: w, height: h });
    },

    setCamera(partial: Partial<CameraTransform>) {
      const cur = untracked(() => s.cameraSignal());
      s.writeCamera({
        panX: partial.panX ?? cur.panX,
        panY: partial.panY ?? cur.panY,
        zoom: partial.zoom ?? cur.zoom,
      });
    },

    panBy(deltaScreenX, deltaScreenY) {
      const cur = untracked(() => s.cameraSignal());
      s.writeCamera({
        panX: cur.panX + cleanNum(deltaScreenX, 0),
        panY: cur.panY + cleanNum(deltaScreenY, 0),
        zoom: cur.zoom,
      });
    },

    zoomTo,

    zoomBy(factor, screenAnchor, motion) {
      if (!Number.isFinite(factor) || factor <= 0) return;
      const curZoom = untracked(() => s.cameraSignal()).zoom;
      zoomTo(curZoom * factor, screenAnchor, motion);
    },

    fitToView(
      viewport?: ViewportSize,
      fitOptions?: FitToViewOptions & CameraMotionOptions,
    ) {
      const vp = viewport ?? untracked(() => s.viewportSignal());
      const currentLayout = untracked(() => s.layout());
      const effectiveMin =
        fitOptions?.minZoom !== undefined &&
        Number.isFinite(fitOptions.minZoom) &&
        fitOptions.minZoom > 0
          ? s.clampZoom(fitOptions.minZoom)
          : s.minZoom;
      const effectiveMax = Math.max(
        effectiveMin,
        fitOptions?.maxZoom !== undefined &&
          Number.isFinite(fitOptions.maxZoom) &&
          fitOptions.maxZoom > 0
          ? s.clampZoom(fitOptions.maxZoom)
          : s.maxZoom,
      );
      const fitted = computeFitToViewCamera(currentLayout, vp, {
        ...(fitOptions?.insetPx !== undefined
          ? { insetPx: fitOptions.insetPx }
          : {}),
        minZoom: effectiveMin,
        maxZoom: effectiveMax,
      });
      return s.writeCamera(fitted, { animated: fitOptions?.animated });
    },

    ensureNodeVisible(
      targetNodeId?: string,
      ensureOptions: EnsureNodeVisibleOptions = {},
    ) {
      const curCam = untracked(() => s.cameraSignal());
      const id = targetNodeId ?? untracked(() => s.selectedId());
      if (!id) return curCam;
      const vp = untracked(() => s.viewportSignal());
      const currentLayout = untracked(() => s.layout());
      const delta = computeEnsureNodeVisiblePan(
        currentLayout,
        id,
        curCam,
        vp,
        ensureOptions.marginPx ?? 48,
      );
      if (delta.deltaPanX === 0 && delta.deltaPanY === 0) {
        return curCam;
      }
      return s.writeCamera(
        {
          panX: curCam.panX + delta.deltaPanX,
          panY: curCam.panY + delta.deltaPanY,
          zoom: curCam.zoom,
        },
        { animated: ensureOptions.animated ?? true },
      );
    },
  };
}
