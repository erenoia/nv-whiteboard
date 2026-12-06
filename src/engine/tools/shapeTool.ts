import { findBindingTarget, getElementAnchorPoint } from '../connectors';
import { computeShapeBounds } from '../elements/shapeElement';
import { createElementId, quantizeCoord } from '../math';
import type { Point2D, ShapeElement, ShapeKind } from '../types';
import type { ToolContext, ToolHandler, ToolInputPoint } from './types';

export class ShapeTool implements ToolHandler {
  readonly id = 'shape';
  readonly cursor = 'crosshair';

  private startWorld: Point2D | null = null;
  private startScreen: Point2D | null = null;
  private activeShape: ShapeElement | null = null;

  private buildShape(
    kind: ShapeKind,
    start: Point2D,
    curr: Point2D,
    shiftKey: boolean,
    strokeColor: string,
    id: string
  ): ShapeElement {
    if (kind === 'line' || kind === 'arrow') {
      let x2 = curr[0];
      let y2 = curr[1];
      if (shiftKey) {
        const dx = x2 - start[0];
        const dy = y2 - start[1];
        const len = Math.hypot(dx, dy);
        const snappedAngle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        x2 = start[0] + len * Math.cos(snappedAngle);
        y2 = start[1] + len * Math.sin(snappedAngle);
      }

      const sx1 = quantizeCoord(start[0]);
      const sy1 = quantizeCoord(start[1]);
      const sx2 = quantizeCoord(x2);
      const sy2 = quantizeCoord(y2);
      const el: ShapeElement = {
        id,
        type: 'shape',
        shape: kind,
        x: sx1,
        y: sy1,
        x2: sx2,
        y2: sy2,
        width: quantizeCoord(Math.abs(sx2 - sx1)),
        height: quantizeCoord(Math.abs(sy2 - sy1)),
        strokeColor,
        strokeWidth: 3,
        bounds: [0, 0, 0, 0],
      };
      el.bounds = computeShapeBounds(el);
      return el;
    }

    let dx = curr[0] - start[0];
    let dy = curr[1] - start[1];
    if (shiftKey) {
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      dx = (dx >= 0 ? 1 : -1) * side;
      dy = (dy >= 0 ? 1 : -1) * side;
    }

    const x = quantizeCoord(dx >= 0 ? start[0] : start[0] + dx);
    const y = quantizeCoord(dy >= 0 ? start[1] : start[1] + dy);
    const width = quantizeCoord(Math.abs(dx));
    const height = quantizeCoord(Math.abs(dy));

    const el: ShapeElement = {
      id,
      type: 'shape',
      shape: kind,
      x,
      y,
      width,
      height,
      strokeColor,
      strokeWidth: 3,
      fillEnabled: false,
      bounds: [0, 0, 0, 0],
    };
    el.bounds = computeShapeBounds(el);
    return el;
  }

  onPointerDown(pt: ToolInputPoint, ctx: ToolContext): void {
    const start: Point2D = [pt.worldX, pt.worldY];
    this.startWorld = start;
    this.startScreen = [pt.screenX, pt.screenY];
    const strokeColor = ctx.getTheme() === 'dark' ? '#F4F4F5' : '#111827';
    this.activeShape = this.buildShape(
      ctx.getActiveShape(),
      start,
      start,
      Boolean(pt.shiftKey),
      strokeColor,
      createElementId()
    );
    ctx.setPreviewTransformElements([this.activeShape]);
    ctx.requestRender();
  }

  onPointerMove(points: ToolInputPoint[], ctx: ToolContext): void {
    if (!this.startWorld || !this.activeShape || points.length === 0) return;
    const latest = points[points.length - 1];
    this.activeShape = this.buildShape(
      this.activeShape.shape,
      this.startWorld,
      [latest.worldX, latest.worldY],
      Boolean(latest.shiftKey),
      this.activeShape.strokeColor,
      this.activeShape.id
    );
    ctx.setPreviewTransformElements([this.activeShape]);
    ctx.requestRender();
  }

  onPointerUp(pt: ToolInputPoint, ctx: ToolContext): void {
    if (!this.startWorld || !this.startScreen || !this.activeShape) return;
    const dragDist = Math.hypot(pt.screenX - this.startScreen[0], pt.screenY - this.startScreen[1]);

    let finalShape = this.buildShape(
      this.activeShape.shape,
      this.startWorld,
      [pt.worldX, pt.worldY],
      Boolean(pt.shiftKey),
      this.activeShape.strokeColor,
      this.activeShape.id
    );

    if ((finalShape.shape === 'line' || finalShape.shape === 'arrow') && dragDist >= 4) {
      const elements = ctx.getElements();
      const endPt: Point2D = [finalShape.x2 ?? pt.worldX, finalShape.y2 ?? pt.worldY];
      const startTarget = findBindingTarget(this.startWorld, elements);
      const endTarget = findBindingTarget(endPt, elements);
      const sameElementDraw = Boolean(startTarget && endTarget && startTarget.id === endTarget.id);
      if (!sameElementDraw && (startTarget || endTarget)) {
        const distinctEnd = endTarget && endTarget.id !== startTarget?.id ? endTarget : null;
        let x1 = finalShape.x;
        let y1 = finalShape.y;
        let x2 = endPt[0];
        let y2 = endPt[1];
        if (startTarget) {
          const anchor = getElementAnchorPoint(startTarget, endPt);
          x1 = anchor[0];
          y1 = anchor[1];
        }
        if (distinctEnd) {
          const anchor = getElementAnchorPoint(distinctEnd, [x1, y1]);
          x2 = anchor[0];
          y2 = anchor[1];
        }
        finalShape = {
          ...finalShape,
          x: x1,
          y: y1,
          x2,
          y2,
          width: quantizeCoord(Math.abs(x2 - x1)),
          height: quantizeCoord(Math.abs(y2 - y1)),
          startBinding: startTarget ? { elementId: startTarget.id } : undefined,
          endBinding: distinctEnd ? { elementId: distinctEnd.id } : undefined,
          bounds: [0, 0, 0, 0],
        };
        finalShape.bounds = computeShapeBounds(finalShape);
      }
    }

    this.startWorld = null;
    this.startScreen = null;
    this.activeShape = null;
    ctx.setPreviewTransformElements(null);

    if (dragDist >= 4) {
      ctx.commitElement(finalShape);
      ctx.setSelectedIds([finalShape.id]);
      ctx.switchToTool('select');
    }
    ctx.requestRender();
  }

  onPointerCancel(ctx: ToolContext): void {
    this.startWorld = null;
    this.startScreen = null;
    this.activeShape = null;
    ctx.setPreviewTransformElements(null);
    ctx.requestRender();
  }
}
