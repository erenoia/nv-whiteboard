import { worldToScreen } from '../math';
import type { CameraState, Point2D } from '../types';
import type { ToolContext, ToolHandler, ToolInputPoint } from './types';

const LASER_FADE_MS = 1500;
const MIN_SCREEN_STEP_SQ = 4;

interface LaserPoint {
  wx: number;
  wy: number;
  t: number;
}

export class LaserTool implements ToolHandler {
  readonly id = 'laser';
  readonly cursor = 'none';

  private isDrawing = false;
  private trail: LaserPoint[] = [];
  private lastScreen: Point2D | null = null;
  private pointerScreen: Point2D | null = null;
  private isTouch = false;

  onPointerDown(pt: ToolInputPoint, ctx: ToolContext): void {
    this.isDrawing = true;
    this.isTouch = pt.pointerType === 'touch';
    this.pointerScreen = [pt.screenX, pt.screenY];
    this.lastScreen = [pt.screenX, pt.screenY];
    this.trail.push({ wx: pt.worldX, wy: pt.worldY, t: performance.now() });
    ctx.requestRender();
  }

  onPointerMove(points: ToolInputPoint[], ctx: ToolContext): void {
    if (points.length === 0) return;
    const latest = points[points.length - 1];
    this.isTouch = latest.pointerType === 'touch';
    this.pointerScreen = [latest.screenX, latest.screenY];

    if (!this.isDrawing) {
      ctx.requestRender();
      return;
    }

    const now = performance.now();
    for (const pt of points) {
      if (this.lastScreen) {
        const dx = pt.screenX - this.lastScreen[0];
        const dy = pt.screenY - this.lastScreen[1];
        if (dx * dx + dy * dy < MIN_SCREEN_STEP_SQ) continue;
      }
      this.trail.push({ wx: pt.worldX, wy: pt.worldY, t: now });
      this.lastScreen = [pt.screenX, pt.screenY];
    }
    ctx.requestRender();
  }

  onPointerUp(pt: ToolInputPoint, ctx: ToolContext): void {
    this.isDrawing = false;
    this.lastScreen = null;
    if (pt.pointerType === 'touch') {
      this.pointerScreen = null;
    } else {
      this.pointerScreen = [pt.screenX, pt.screenY];
    }
    this.trail.push({ wx: pt.worldX, wy: pt.worldY, t: performance.now() });
    ctx.requestRender();
  }

  onPointerCancel(ctx: ToolContext): void {
    this.isDrawing = false;
    this.lastScreen = null;
    if (this.isTouch) {
      this.pointerScreen = null;
    }
    ctx.requestRender();
  }

  clearCursor(): void {
    this.pointerScreen = null;
  }

  renderOverlay(
    canvasCtx: CanvasRenderingContext2D,
    camera: CameraState,
    _darkMode: boolean,
    ctx: ToolContext
  ): void {
    const now = performance.now();
    // Prune expired points older than 1.5 seconds
    let writeIdx = 0;
    for (let i = 0; i < this.trail.length; i++) {
      if (now - this.trail[i].t < LASER_FADE_MS) {
        this.trail[writeIdx++] = this.trail[i];
      }
    }
    this.trail.length = writeIdx;

    if (this.trail.length > 1) {
      canvasCtx.save();
      canvasCtx.lineCap = 'round';
      canvasCtx.lineJoin = 'round';

      for (let i = 1; i < this.trail.length; i++) {
        const a = this.trail[i - 1];
        const b = this.trail[i];
        // Break segment if gap between lifts exceeds 90ms
        if (b.t - a.t > 90) continue;

        const age = now - b.t;
        const life = Math.max(0, 1 - age / LASER_FADE_MS);
        const [ax, ay] = worldToScreen(a.wx, a.wy, camera);
        const [bx, by] = worldToScreen(b.wx, b.wy, camera);

        // Outer glowing red halo
        canvasCtx.globalAlpha = life * 0.42;
        canvasCtx.strokeStyle = '#EF4444';
        canvasCtx.lineWidth = 4 + life * 8;
        canvasCtx.beginPath();
        canvasCtx.moveTo(ax, ay);
        canvasCtx.lineTo(bx, by);
        canvasCtx.stroke();

        // Bright inner laser core
        canvasCtx.globalAlpha = life * 0.95;
        canvasCtx.strokeStyle = '#FEE2E2';
        canvasCtx.lineWidth = 1.5 + life * 2.5;
        canvasCtx.beginPath();
        canvasCtx.moveTo(ax, ay);
        canvasCtx.lineTo(bx, by);
        canvasCtx.stroke();
      }
      canvasCtx.restore();
    }

    // Active pointer dot
    if (this.pointerScreen) {
      const [sx, sy] = this.pointerScreen;
      canvasCtx.save();
      canvasCtx.beginPath();
      canvasCtx.arc(sx, sy, this.isDrawing ? 8 : 6, 0, Math.PI * 2);
      canvasCtx.fillStyle = 'rgba(239, 68, 68, 0.32)';
      canvasCtx.fill();

      canvasCtx.beginPath();
      canvasCtx.arc(sx, sy, this.isDrawing ? 4 : 3.2, 0, Math.PI * 2);
      canvasCtx.fillStyle = '#EF4444';
      canvasCtx.fill();

      canvasCtx.beginPath();
      canvasCtx.arc(sx, sy, 1.5, 0, Math.PI * 2);
      canvasCtx.fillStyle = '#FFFFFF';
      canvasCtx.fill();
      canvasCtx.restore();
    }

    // Keep animating fade cleanly via requestAnimationFrame while any trail exists
    if (this.trail.length > 0) {
      ctx.requestRender();
    }
  }
}
