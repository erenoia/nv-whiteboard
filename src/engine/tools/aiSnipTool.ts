import { worldToScreen } from '../math';
import type { Bounds, CameraState, Point2D } from '../types';
import type { ToolContext, ToolHandler, ToolInputPoint } from './types';

export class AiSnipTool implements ToolHandler {
  readonly id = 'ai-snip';
  readonly cursor = 'crosshair';

  private startWorld: Point2D | null = null;
  private startScreen: Point2D | null = null;
  private currWorld: Point2D | null = null;

  onPointerDown(pt: ToolInputPoint, ctx: ToolContext): void {
    this.startWorld = [pt.worldX, pt.worldY];
    this.startScreen = [pt.screenX, pt.screenY];
    this.currWorld = [pt.worldX, pt.worldY];
    ctx.requestRender();
  }

  onPointerMove(points: ToolInputPoint[], ctx: ToolContext): void {
    if (!this.startWorld || points.length === 0) return;
    const latest = points[points.length - 1];
    this.currWorld = [latest.worldX, latest.worldY];
    ctx.requestRender();
  }

  onPointerUp(pt: ToolInputPoint, ctx: ToolContext): void {
    if (!this.startWorld || !this.startScreen) return;
    const dragDist = Math.hypot(
      pt.screenX - this.startScreen[0],
      pt.screenY - this.startScreen[1]
    );
    const bounds: Bounds = [
      Math.min(this.startWorld[0], pt.worldX),
      Math.min(this.startWorld[1], pt.worldY),
      Math.max(this.startWorld[0], pt.worldX),
      Math.max(this.startWorld[1], pt.worldY),
    ];

    this.startWorld = null;
    this.startScreen = null;
    this.currWorld = null;

    if (dragDist >= 12) {
      ctx.onAiRegionCaptured?.(bounds);
    }
    ctx.switchToTool('select');
    ctx.requestRender();
  }

  onPointerCancel(ctx: ToolContext): void {
    this.startWorld = null;
    this.startScreen = null;
    this.currWorld = null;
    ctx.requestRender();
  }

  renderOverlay(
    canvasCtx: CanvasRenderingContext2D,
    camera: CameraState,
    _darkMode: boolean
  ): void {
    if (!this.startWorld || !this.currWorld) return;
    const [sx1, sy1] = worldToScreen(this.startWorld[0], this.startWorld[1], camera);
    const [sx2, sy2] = worldToScreen(this.currWorld[0], this.currWorld[1], camera);
    const x = Math.min(sx1, sx2);
    const y = Math.min(sy1, sy2);
    const w = Math.abs(sx2 - sx1);
    const h = Math.abs(sy2 - sy1);

    canvasCtx.save();
    canvasCtx.fillStyle = 'rgba(59, 130, 246, 0.12)';
    canvasCtx.fillRect(x, y, w, h);
    canvasCtx.strokeStyle = '#2563EB';
    canvasCtx.lineWidth = 1.75;
    canvasCtx.setLineDash([6, 4]);
    canvasCtx.strokeRect(x, y, w, h);
    canvasCtx.restore();
  }
}
