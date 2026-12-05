import { computeStampBounds } from '../elements/stampElement';
import { createElementId, quantizeCoord } from '../math';
import { STAMP_MAP, type StampId } from '../stamps/stampCatalog';
import type { Point2D, StampElement } from '../types';
import type { ToolContext, ToolHandler, ToolInputPoint } from './types';

export class StampTool implements ToolHandler {
  readonly id = 'stamp';
  readonly cursor = 'crosshair';

  private startWorld: Point2D | null = null;
  private startScreen: Point2D | null = null;
  private activeStamp: StampElement | null = null;

  private buildDraggedStamp(
    stampId: StampId,
    start: Point2D,
    curr: Point2D,
    shiftKey: boolean,
    color: string,
    id: string
  ): StampElement {
    const def = STAMP_MAP.get(stampId);
    const aspect = def ? def.defaultWidth / Math.max(1, def.defaultHeight) : 1;

    let dx = curr[0] - start[0];
    let dy = curr[1] - start[1];
    if (shiftKey) {
      const signX = dx >= 0 ? 1 : -1;
      const signY = dy >= 0 ? 1 : -1;
      const absW = Math.max(Math.abs(dx), Math.abs(dy) * aspect);
      dx = signX * absW;
      dy = signY * (absW / Math.max(0.1, aspect));
    }

    const x = quantizeCoord(dx >= 0 ? start[0] : start[0] + dx);
    const y = quantizeCoord(dy >= 0 ? start[1] : start[1] + dy);
    const width = quantizeCoord(Math.max(24, Math.abs(dx)));
    const height = quantizeCoord(Math.max(24, Math.abs(dy)));

    const el: StampElement = {
      id,
      type: 'stamp',
      stampId,
      x,
      y,
      width,
      height,
      rotation: 0,
      color,
      strokeWidth: 2,
      bounds: [0, 0, 0, 0],
    };
    el.bounds = computeStampBounds(el);
    return el;
  }

  onPointerDown(pt: ToolInputPoint, ctx: ToolContext): void {
    const stampId = ctx.getActiveStamp();
    const start: Point2D = [pt.worldX, pt.worldY];
    this.startWorld = start;
    this.startScreen = [pt.screenX, pt.screenY];
    const color = ctx.getTheme() === 'dark' ? '#F4F4F5' : '#111827';
    this.activeStamp = this.buildDraggedStamp(
      stampId,
      start,
      start,
      Boolean(pt.shiftKey),
      color,
      createElementId()
    );
    ctx.setPreviewTransformElements([this.activeStamp]);
    ctx.requestRender();
  }

  onPointerMove(points: ToolInputPoint[], ctx: ToolContext): void {
    if (!this.startWorld || !this.activeStamp || points.length === 0) return;
    const latest = points[points.length - 1];
    this.activeStamp = this.buildDraggedStamp(
      this.activeStamp.stampId,
      this.startWorld,
      [latest.worldX, latest.worldY],
      Boolean(latest.shiftKey),
      this.activeStamp.color,
      this.activeStamp.id
    );
    ctx.setPreviewTransformElements([this.activeStamp]);
    ctx.requestRender();
  }

  onPointerUp(pt: ToolInputPoint, ctx: ToolContext): void {
    if (!this.startWorld || !this.startScreen || !this.activeStamp) return;
    const dragDist = Math.hypot(
      pt.screenX - this.startScreen[0],
      pt.screenY - this.startScreen[1]
    );

    let finalStamp: StampElement;
    if (dragDist < 6) {
      const def = STAMP_MAP.get(this.activeStamp.stampId);
      const w = def?.defaultWidth ?? 120;
      const h = def?.defaultHeight ?? 120;
      const x = quantizeCoord(this.startWorld[0] - w / 2);
      const y = quantizeCoord(this.startWorld[1] - h / 2);
      finalStamp = {
        ...this.activeStamp,
        x,
        y,
        width: w,
        height: h,
      };
      finalStamp.bounds = computeStampBounds(finalStamp);
    } else {
      finalStamp = this.buildDraggedStamp(
        this.activeStamp.stampId,
        this.startWorld,
        [pt.worldX, pt.worldY],
        Boolean(pt.shiftKey),
        this.activeStamp.color,
        this.activeStamp.id
      );
    }

    this.startWorld = null;
    this.startScreen = null;
    this.activeStamp = null;
    ctx.setPreviewTransformElements(null);

    ctx.commitElement(finalStamp);
    ctx.setSelectedIds([finalStamp.id]);
    ctx.switchToTool('select');
    ctx.requestRender();
  }

  onPointerCancel(ctx: ToolContext): void {
    this.startWorld = null;
    this.startScreen = null;
    this.activeStamp = null;
    ctx.setPreviewTransformElements(null);
    ctx.requestRender();
  }
}
