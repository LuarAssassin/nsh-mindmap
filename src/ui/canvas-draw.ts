import type { CanvasNumber, CanvasRenderingContext2D } from "nsh";
import type {
  DropTargetMatch,
  MindMapLayout,
  PositionedEdge,
  WorldPoint,
} from "../core";
import type { MindMapTheme } from "./types";

export interface DragGhostState {
  worldPoint: WorldPoint;
  primaryTitle: string;
  count: number;
}

function traceRoundedRect(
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

export function drawMindMapEdges(
  cx: CanvasRenderingContext2D,
  edges: readonly PositionedEdge[],
  palette: MindMapTheme,
): void {
  cx.strokeStyle = palette.edgeStroke;
  cx.lineWidth = 1.5;
  cx.setLineDash([]);
  for (const edge of edges) {
    const midX = (edge.x1 + edge.x2) / 2;
    cx.beginPath();
    cx.moveTo(edge.x1, edge.y1);
    cx.bezierCurveTo(midX, edge.y1, midX, edge.y2, edge.x2, edge.y2);
    cx.stroke();
  }
}

export function drawDropPreviewOverlay<TMeta>(
  cx: CanvasRenderingContext2D,
  panX: CanvasNumber,
  panY: CanvasNumber,
  zoom: CanvasNumber,
  preview: DropTargetMatch | null,
  ghost: DragGhostState | null,
  layout: MindMapLayout<TMeta>,
  palette: MindMapTheme,
): void {
  cx.save();
  cx.translate(panX, panY);
  cx.scale(zoom, zoom);

  if (preview) {
    const rect = preview.indicatorRect;
    if (preview.placement === "inside") {
      const boxX = rect.left - 3;
      const boxY = rect.top - 3;
      const boxW = rect.right - rect.left + 6;
      const boxH = rect.bottom - rect.top + 6;

      traceRoundedRect(cx, boxX, boxY, boxW, boxH, 10);
      cx.fillStyle = palette.dropIndicatorFill;
      cx.fill();
      cx.strokeStyle = palette.dropIndicatorStroke;
      cx.lineWidth = 2;
      cx.setLineDash([6, 4]);
      cx.stroke();

      const dir = preview.side === "left" ? -1 : 1;
      const anchorX = preview.side === "left" ? boxX : boxX + boxW;
      const anchorY = (rect.top + rect.bottom) / 2;
      const stubEndX = anchorX + dir * 20;

      cx.beginPath();
      cx.moveTo(anchorX, anchorY);
      cx.lineTo(stubEndX, anchorY);
      cx.stroke();

      const capW = 36;
      const capH = 18;
      const capX = preview.side === "left" ? stubEndX - capW : stubEndX;
      traceRoundedRect(cx, capX, anchorY - capH / 2, capW, capH, 5);
      cx.fillStyle = palette.dropIndicatorFill;
      cx.fill();
      cx.stroke();
    } else {
      const lineY = (rect.top + rect.bottom) / 2;
      const x1 = rect.left - 4;
      const x2 = rect.right + 4;
      const parentPos = layout.nodeMap.get(preview.newParentId);

      if (parentPos) {
        const startX =
          preview.side === "left" ? parentPos.x : parentPos.x + parentPos.width;
        const startY = parentPos.y + parentPos.height / 2;
        const endX = preview.side === "left" ? x2 : x1;
        const midX = (startX + endX) / 2;
        cx.strokeStyle = palette.dropIndicatorStroke;
        cx.lineWidth = 1.5;
        cx.setLineDash([4, 4]);
        cx.beginPath();
        cx.moveTo(startX, startY);
        cx.bezierCurveTo(midX, startY, midX, lineY, endX, lineY);
        cx.stroke();
      }

      cx.strokeStyle = palette.dropIndicatorStroke;
      cx.lineWidth = 2.2;
      cx.setLineDash([6, 4]);
      cx.beginPath();
      cx.moveTo(x1, lineY);
      cx.lineTo(x2, lineY);
      cx.stroke();

      cx.setLineDash([]);
      cx.fillStyle = palette.dropIndicatorStroke;
      cx.beginPath();
      cx.arc(x1, lineY, 3.5, 0, Math.PI * 2);
      cx.fill();
      cx.beginPath();
      cx.arc(x2, lineY, 3.5, 0, Math.PI * 2);
      cx.fill();
    }
  }

  if (ghost) {
    const ghostX = ghost.worldPoint.x + 12;
    const ghostY = ghost.worldPoint.y - 14;
    const ghostW = 144;
    const ghostH = 28;
    const rawTitle =
      ghost.primaryTitle.trim().length > 0 ? ghost.primaryTitle : "Untitled";
    const label =
      ghost.count > 1 ? `${rawTitle} (+${String(ghost.count - 1)})` : rawTitle;

    cx.save();
    cx.globalAlpha = 0.92;
    traceRoundedRect(cx, ghostX, ghostY, ghostW, ghostH, 7);
    cx.fillStyle = palette.nodeBg;
    cx.fill();
    cx.strokeStyle = palette.selectedBorder;
    cx.lineWidth = 1.5;
    cx.setLineDash([4, 3]);
    cx.stroke();

    cx.setLineDash([]);
    cx.fillStyle = palette.ink;
    cx.font = "500 12px sans-serif";
    cx.textAlign = "left";
    cx.textBaseline = "middle";
    cx.fillText(label, ghostX + 10, ghostY + ghostH / 2, ghostW - 20);
    cx.restore();
  }

  cx.restore();
}
