import type { ToolContext, ToolHandler, ToolInputPoint } from './types';

export class PanTool implements ToolHandler {
  readonly id = 'pan';
  readonly cursor = 'grab';
  private dragging = false;
  private lastScreenX = 0;
  private lastScreenY = 0;

  onPointerDown(pt: ToolInputPoint): void {
    this.dragging = true;
    this.lastScreenX = pt.screenX;
    this.lastScreenY = pt.screenY;
  }

  onPointerMove(points: ToolInputPoint[], ctx: ToolContext): void {
    if (!this.dragging || points.length === 0) return;
    const latest = points[points.length - 1];
    const dx = latest.screenX - this.lastScreenX;
    const dy = latest.screenY - this.lastScreenY;
    this.lastScreenX = latest.screenX;
    this.lastScreenY = latest.screenY;

    const cam = ctx.getCamera();
    ctx.setCamera({
      ...cam,
      x: cam.x + dx,
      y: cam.y + dy,
    });
    ctx.requestRender();
  }

  onPointerUp(): void {
    this.dragging = false;
  }

  onPointerCancel(): void {
    this.dragging = false;
  }
}
