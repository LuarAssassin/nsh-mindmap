import type { CanvasRenderingContext2D, ImageEncodeOptions } from "nsh";
import type { MindMapController } from "../controller";
import type {
  LayoutOptions,
  MindMapDocument,
  MindMapLayout,
  MindNode,
  NodeSize,
} from "../core";
import type { MindMapTheme } from "./types";
import { OffscreenCanvas } from "nsh";
import { layoutMindMap } from "../core";
import { drawMindMapEdges } from "./canvas-draw";
import { defaultMindMapTheme } from "./types";

export const MAX_EXPORT_SIDE_PX = 16_384;
export const MAX_EXPORT_AREA_PX = 64_000_000;

export interface OffscreenCanvasLike {
  readonly width: number;
  readonly height: number;
  getContext: (contextId: "2d") => CanvasRenderingContext2D | null;
  convertToBlob: (options?: ImageEncodeOptions) => Promise<Blob>;
}

export type MindMapExportSource<TMeta = Record<string, unknown>> =
  | MindMapController<TMeta>
  | MindMapDocument<TMeta>;

export interface ExportMindMapPngOptions {
  scale?: number;
  padding?: number;
  transparentBackground?: boolean;
  backgroundColor?: string;
  includeAgentHighlights?: boolean;
  agentHighlightIds?: ReadonlySet<string>;
  measuredSizes?: ReadonlyMap<string, NodeSize>;
  layoutOptions?: LayoutOptions;
  theme?: Partial<MindMapTheme>;
  canvasFactory?: (width: number, height: number) => OffscreenCanvasLike;
}

export interface MindMapExportPlan {
  canvasWidth: number;
  canvasHeight: number;
  pixelWidth: number;
  pixelHeight: number;
  scale: number;
  contentZoom: number;
  extraPadding: number;
}

function isControllerSource<TMeta>(
  source: MindMapExportSource<TMeta>,
): source is MindMapController<TMeta> {
  return typeof (source as MindMapController<TMeta>).document === "function";
}

function traceCardRect(
  cx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const safeW = Math.max(0, width);
  const safeH = Math.max(0, height);
  const r = Math.max(0, Math.min(radius, safeW / 2, safeH / 2));
  cx.beginPath();
  cx.moveTo(x + r, y);
  cx.arcTo(x + safeW, y, x + safeW, y + safeH, r);
  cx.arcTo(x + safeW, y + safeH, x, y + safeH, r);
  cx.arcTo(x, y + safeH, x, y, r);
  cx.arcTo(x, y, x + safeW, y, r);
  cx.closePath();
}

export function computeMindMapExportPlan<TMeta>(
  layout: MindMapLayout<TMeta>,
  options: Pick<ExportMindMapPngOptions, "padding" | "scale"> = {},
): MindMapExportPlan {
  const safeLayoutWidth =
    Number.isFinite(layout.width) && layout.width > 0 ? layout.width : 1;
  const safeLayoutHeight =
    Number.isFinite(layout.height) && layout.height > 0 ? layout.height : 1;
  const extraPadding =
    options.padding !== undefined &&
    Number.isFinite(options.padding) &&
    options.padding >= 0
      ? Math.min(options.padding, MAX_EXPORT_SIDE_PX)
      : 0;
  const requestedScale =
    options.scale !== undefined &&
    Number.isFinite(options.scale) &&
    options.scale > 0
      ? options.scale
      : 2;

  const rawWidth = Math.max(1, Math.ceil(safeLayoutWidth + extraPadding * 2));
  const rawHeight = Math.max(1, Math.ceil(safeLayoutHeight + extraPadding * 2));

  const fitLogicalRatio = Math.min(
    1,
    MAX_EXPORT_SIDE_PX / rawWidth,
    MAX_EXPORT_SIDE_PX / rawHeight,
    Math.sqrt(MAX_EXPORT_AREA_PX / (rawWidth * rawHeight)),
  );

  const canvasWidth = Math.max(1, Math.floor(rawWidth * fitLogicalRatio));
  const canvasHeight = Math.max(1, Math.floor(rawHeight * fitLogicalRatio));
  const contentZoom = Math.min(
    canvasWidth / rawWidth,
    canvasHeight / rawHeight,
  );

  const minPixelScale = Math.max(1 / canvasWidth, 1 / canvasHeight);
  const maxQuotaScale = Math.min(
    MAX_EXPORT_SIDE_PX / canvasWidth,
    MAX_EXPORT_SIDE_PX / canvasHeight,
    Math.sqrt(MAX_EXPORT_AREA_PX / (canvasWidth * canvasHeight)),
  );
  const targetScale =
    fitLogicalRatio < 1 ? Math.min(requestedScale, 1) : requestedScale;

  let scale = Math.max(minPixelScale, Math.min(targetScale, maxQuotaScale));

  while (
    scale > minPixelScale &&
    (Math.ceil(canvasWidth * scale) > MAX_EXPORT_SIDE_PX ||
      Math.ceil(canvasHeight * scale) > MAX_EXPORT_SIDE_PX ||
      Math.ceil(canvasWidth * scale) * Math.ceil(canvasHeight * scale) >
        MAX_EXPORT_AREA_PX)
  ) {
    scale = Math.max(minPixelScale, scale * 0.999);
    if (scale === minPixelScale) break;
  }

  return {
    canvasWidth,
    canvasHeight,
    pixelWidth: Math.min(
      MAX_EXPORT_SIDE_PX,
      Math.max(1, Math.round(canvasWidth * scale)),
    ),
    pixelHeight: Math.min(
      MAX_EXPORT_SIDE_PX,
      Math.max(1, Math.round(canvasHeight * scale)),
    ),
    scale,
    contentZoom,
    extraPadding,
  };
}

function lookupExportNode<TMeta>(
  doc: MindMapDocument<TMeta>,
  id: string,
  fallback: MindNode<TMeta>,
): MindNode<TMeta> {
  return Object.hasOwn(doc.nodes, id) ? (doc.nodes[id] ?? fallback) : fallback;
}

export function drawMindMapExportScene<TMeta>(
  cx: CanvasRenderingContext2D,
  doc: MindMapDocument<TMeta>,
  layout: MindMapLayout<TMeta>,
  plan: MindMapExportPlan,
  options: ExportMindMapPngOptions = {},
): void {
  const palette: MindMapTheme = {
    ...defaultMindMapTheme,
    ...options.theme,
  };
  const highlights =
    options.includeAgentHighlights === false
      ? new Set<string>()
      : (options.agentHighlightIds ?? new Set<string>());

  cx.save();
  if (!options.transparentBackground) {
    cx.fillStyle = options.backgroundColor ?? palette.surface;
    cx.fillRect(0, 0, plan.canvasWidth, plan.canvasHeight);
  }

  cx.scale(plan.contentZoom, plan.contentZoom);
  cx.translate(plan.extraPadding, plan.extraPadding);

  drawMindMapEdges(cx, layout.edges, palette);

  for (const item of layout.nodes) {
    const node = lookupExportNode(doc, item.id, item.node);
    const agentNew = highlights.has(item.id);
    const hasBadges = node.badges.length > 0 && item.height >= 40;
    const headerCenterY = hasBadges ? item.y + 13 : item.y + item.height / 2;

    cx.save();
    traceCardRect(cx, item.x, item.y, item.width, item.height, 8);
    cx.fillStyle = agentNew ? palette.agentHighlightBg : palette.nodeBg;
    cx.fill();
    cx.strokeStyle = node.locked
      ? palette.lockedBorder
      : agentNew
        ? palette.agentHighlightBorder
        : palette.nodeBorder;
    cx.lineWidth = item.depth === 0 ? 1.75 : 1;
    cx.setLineDash([]);
    cx.stroke();
    cx.clip();

    const pillText =
      item.hiddenChildCount > 0 ? `+${String(item.hiddenChildCount)}` : "";
    const pillWidth = pillText.length > 0 ? 20 + pillText.length * 6 : 0;
    let trailingOffset = item.x + item.width - 10;

    if (pillWidth > 0 && trailingOffset - pillWidth >= item.x + 10) {
      const pillX = trailingOffset - pillWidth;
      const pillH = 16;
      const pillY = headerCenterY - pillH / 2;
      traceCardRect(cx, pillX, pillY, pillWidth, pillH, 8);
      cx.fillStyle = palette.badgeBg;
      cx.fill();
      cx.fillStyle = palette.mutedInk;
      cx.font = "500 11px sans-serif";
      cx.textAlign = "center";
      cx.textBaseline = "middle";
      cx.fillText(pillText, pillX + pillWidth / 2, headerCenterY);
      trailingOffset = pillX - 6;
    }

    if (node.locked && trailingOffset - 10 >= item.x + 10) {
      cx.fillStyle = palette.lockedBorder;
      cx.beginPath();
      cx.arc(trailingOffset - 4, headerCenterY, 3.5, 0, Math.PI * 2);
      cx.fill();
      trailingOffset -= 11;
    }

    if (agentNew && trailingOffset - 10 >= item.x + 10) {
      cx.fillStyle = palette.agentHighlightBorder;
      cx.beginPath();
      cx.arc(trailingOffset - 4, headerCenterY, 3.5, 0, Math.PI * 2);
      cx.fill();
      trailingOffset -= 11;
    }

    const availableTitleWidth = trailingOffset - (item.x + 12);
    if (availableTitleWidth > 4) {
      cx.fillStyle = palette.ink;
      cx.font =
        item.depth === 0 ? "600 14px sans-serif" : "500 14px sans-serif";
      cx.textAlign = "left";
      cx.textBaseline = "middle";
      cx.fillText(node.title, item.x + 12, headerCenterY, availableTitleWidth);
    }

    if (hasBadges) {
      const badgeH = 15;
      const badgeY = Math.min(item.y + 24, item.y + item.height - badgeH - 3);
      let badgeX = item.x + 12;
      cx.font = "500 10px sans-serif";
      for (const badge of node.badges) {
        const remaining = item.x + item.width - 10 - badgeX;
        if (remaining < 22) break;
        const measured = cx.measureText(badge.label).width;
        const bw = Math.min(remaining, Math.max(22, Math.ceil(measured) + 12));
        traceCardRect(cx, badgeX, badgeY, bw, badgeH, 4);
        cx.fillStyle = palette.badgeBg;
        cx.fill();
        cx.fillStyle = palette.mutedInk;
        cx.textAlign = "left";
        cx.textBaseline = "middle";
        cx.fillText(badge.label, badgeX + 6, badgeY + badgeH / 2, bw - 12);
        badgeX += bw + 4;
      }
    }

    cx.restore();
  }

  cx.restore();
}

export async function exportMindMapPng<TMeta = Record<string, unknown>>(
  source: MindMapExportSource<TMeta>,
  options: ExportMindMapPngOptions = {},
): Promise<Blob> {
  const isCtrl = isControllerSource(source);
  const doc = isCtrl ? source.document() : source;
  const layout = isCtrl
    ? options.layoutOptions || options.measuredSizes
      ? layoutMindMap(
          doc,
          options.measuredSizes ?? source.measuredSizes(),
          options.layoutOptions ?? source.layoutOptions(),
        )
      : source.layout()
    : layoutMindMap(doc, options.measuredSizes, options.layoutOptions);
  const agentHighlightIds =
    options.agentHighlightIds ??
    (isCtrl ? source.agentHighlightIds() : undefined);

  const plan = computeMindMapExportPlan(layout, options);
  const offscreen = options.canvasFactory
    ? options.canvasFactory(plan.canvasWidth, plan.canvasHeight)
    : new OffscreenCanvas(plan.canvasWidth, plan.canvasHeight);
  const cx = offscreen.getContext("2d");
  if (!cx) {
    throw new Error("Unable to acquire 2D context from OffscreenCanvas");
  }

  drawMindMapExportScene(cx, doc, layout, plan, {
    ...options,
    agentHighlightIds,
  });

  return offscreen.convertToBlob({
    type: "image/png",
    scale: plan.scale,
  });
}
