import { computeEraserBounds, isPointCoveredByEraser } from '../elements/eraserElement';
import { createElementId, quantizeCoord, simplifyPoints2D } from '../math';
import { elementRegistry } from '../registry';
import type { CameraState, EraserElement, Point2D } from '../types';
import type { ToolContext, ToolHandler, ToolInputPoint } from './types';

const STROKE_ERASER_SCREEN_RADIUS = 12;
const MIN_SCREEN_SAMPLE_DIST_SQ = 4; // 2px minimum screen-space sampling distance
const AREA_ERASER_SIMPLIFY_TOLERANCE = 0.5;

export class EraserTool implements ToolHandler {
  readonly id = 'eraser';
  readonly cursor = 'none';

  private isErasing = false;
  private lastWorldPt: Point2D | null = null;
  private lastScreenPt: Point2D | null = null;
  private pointerScreenPt: Point2D | null = null;
  private isTouchPointer = false;

  // Stroke-eraser gesture state
  private pendingEraseIds = new Set<string>();

  // Area-eraser gesture state
  private activeEraser: EraserElement | null = null;

  private eraseStrokeAtSegment(from: Point2D, to: Point2D, ctx: ToolContext): void {
    const camera = ctx.getCamera();
    const threshold = STROKE_ERASER_SCREEN_RADIUS / camera.zoom;
    const elements = ctx.getElements();

    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const dist = Math.hypot(dx, dy);
    const step = Math.max(0.25, threshold * 0.5);
    const steps = Math.max(1, Math.ceil(dist / step));

    let added = false;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const sample: Point2D = [from[0] + dx * t, from[1] + dy * t];

      // Walk newest -> oldest so coordinates masked by a later 'eraser' element do not hit underlying strokes
      for (let i = elements.length - 1; i >= 0; i--) {
        const el = elements[i];
        if (el.type === 'eraser') {
          if (isPointCoveredByEraser(el, sample)) {
            break;
          }
          continue;
        }
        // Erase ink elements plus shapes created by Pen Hold-to-Snap (keeps manual shapes/notes/images safe)
        const erasable =
          el.type === 'stroke' ||
          el.type === 'highlighter' ||
          (el.type === 'shape' && Boolean(el.fromPen));
        if (!erasable) continue;
        if (el.locked || this.pendingEraseIds.has(el.id)) continue;
        if (elementRegistry.hitTest(el, sample, threshold)) {
          this.pendingEraseIds.add(el.id);
          added = true;
        }
      }
    }

    if (added) {
      ctx.setHiddenElementIds(new Set(this.pendingEraseIds));
      ctx.markCommittedDirty();
    }
  }

  onPointerDown(pt: ToolInputPoint, ctx: ToolContext): void {
    const { mode, size } = ctx.getEraserConfig();
    this.isErasing = true;
    this.isTouchPointer = pt.pointerType === 'touch';
    const worldPt: Point2D = [quantizeCoord(pt.worldX), quantizeCoord(pt.worldY)];
    const screenPt: Point2D = [pt.screenX, pt.screenY];
    this.lastWorldPt = worldPt;
    this.lastScreenPt = screenPt;
    this.pointerScreenPt = screenPt;

    if (mode === 'area') {
      this.activeEraser = {
        id: createElementId(),
        type: 'eraser',
        size,
        points: [worldPt],
        bounds: computeEraserBounds([worldPt], size),
      };
      ctx.beginAreaEraserDrag();
      ctx.drawAreaEraserSegment(null, worldPt, size);
    } else {
      this.pendingEraseIds.clear();
      this.eraseStrokeAtSegment([pt.worldX, pt.worldY], [pt.worldX, pt.worldY], ctx);
    }

    ctx.requestRender();
  }

  onPointerMove(points: ToolInputPoint[], ctx: ToolContext): void {
    if (points.length === 0) return;
    const latest = points[points.length - 1];
    this.isTouchPointer = latest.pointerType === 'touch';
    this.pointerScreenPt = [latest.screenX, latest.screenY];

    if (!this.isErasing) {
      ctx.requestRender();
      return;
    }

    const { mode } = ctx.getEraserConfig();
    if (mode === 'area' && this.activeEraser) {
      const pts = this.activeEraser.points;
      let drewAny = false;

      for (const pt of points) {
        const lastScr = this.lastScreenPt!;
        const dxScr = pt.screenX - lastScr[0];
        const dyScr = pt.screenY - lastScr[1];
        if (dxScr * dxScr + dyScr * dyScr < MIN_SCREEN_SAMPLE_DIST_SQ) {
          continue;
        }

        const prevWorld = this.lastWorldPt!;
        const nextWorld: Point2D = [quantizeCoord(pt.worldX), quantizeCoord(pt.worldY)];
        pts.push(nextWorld);
        ctx.drawAreaEraserSegment(prevWorld, nextWorld, this.activeEraser.size);

        this.lastWorldPt = nextWorld;
        this.lastScreenPt = [pt.screenX, pt.screenY];
        drewAny = true;
      }

      if (drewAny) {
        this.activeEraser.bounds = computeEraserBounds(pts, this.activeEraser.size);
      }
      ctx.requestRender();
      return;
    }

    for (const pt of points) {
      const nextPt: Point2D = [pt.worldX, pt.worldY];
      const prevPt = this.lastWorldPt ?? nextPt;
      this.eraseStrokeAtSegment(prevPt, nextPt, ctx);
      this.lastWorldPt = nextPt;
    }

    ctx.requestRender();
  }

  onPointerUp(pt: ToolInputPoint, ctx: ToolContext): void {
    this.pointerScreenPt = pt.pointerType === 'touch' ? null : [pt.screenX, pt.screenY];
    if (!this.isErasing) return;

    const { mode } = ctx.getEraserConfig();

    if (mode === 'area' && this.activeEraser) {
      const pts = this.activeEraser.points;
      const lastPt: Point2D = [quantizeCoord(pt.worldX), quantizeCoord(pt.worldY)];
      const prev = pts[pts.length - 1];
      if (!prev || prev[0] !== lastPt[0] || prev[1] !== lastPt[1]) {
        pts.push(lastPt);
        ctx.drawAreaEraserSegment(prev ?? null, lastPt, this.activeEraser.size);
      }

      const simplified = simplifyPoints2D(pts, AREA_ERASER_SIMPLIFY_TOLERANCE);
      const committed: EraserElement = {
        ...this.activeEraser,
        points: simplified,
        bounds: computeEraserBounds(simplified, this.activeEraser.size),
      };

      this.isErasing = false;
      this.lastWorldPt = null;
      this.lastScreenPt = null;
      this.activeEraser = null;
      ctx.endAreaEraserDrag();
      ctx.commitElement(committed);
      ctx.requestRender();
      return;
    }

    const worldPt: Point2D = [pt.worldX, pt.worldY];
    if (this.lastWorldPt) {
      this.eraseStrokeAtSegment(this.lastWorldPt, worldPt, ctx);
    }

    const toCommit = new Set(this.pendingEraseIds);
    this.isErasing = false;
    this.lastWorldPt = null;
    this.lastScreenPt = null;
    this.pendingEraseIds.clear();
    ctx.setHiddenElementIds(new Set());
    ctx.markCommittedDirty();

    if (toCommit.size > 0) {
      ctx.commitErase(toCommit);
    }
    ctx.requestRender();
  }

  onPointerCancel(ctx: ToolContext): void {
    if (this.activeEraser) {
      ctx.endAreaEraserDrag();
    }
    this.isErasing = false;
    this.lastWorldPt = null;
    this.lastScreenPt = null;
    this.activeEraser = null;
    if (this.isTouchPointer) {
      this.pointerScreenPt = null;
    }
    this.pendingEraseIds.clear();
    ctx.setHiddenElementIds(new Set());
    ctx.markCommittedDirty();
    ctx.requestRender();
  }

  clearCursor(): void {
    this.pointerScreenPt = null;
  }

  renderOverlay(
    canvasCtx: CanvasRenderingContext2D,
    camera: CameraState,
    darkMode: boolean,
    ctx: ToolContext
  ): void {
    if (!this.pointerScreenPt) return;
    const [sx, sy] = this.pointerScreenPt;
    const { mode, size } = ctx.getEraserConfig();

    const screenRadius =
      mode === 'area'
        ? Math.max(2, (size / 2) * camera.zoom)
        : STROKE_ERASER_SCREEN_RADIUS;

    canvasCtx.save();
    canvasCtx.beginPath();
    canvasCtx.arc(sx, sy, screenRadius, 0, Math.PI * 2);
    canvasCtx.fillStyle = darkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.06)';
    canvasCtx.fill();
    canvasCtx.lineWidth = 1.5;
    canvasCtx.strokeStyle = darkMode ? 'rgba(255, 255, 255, 0.7)' : 'rgba(15, 23, 42, 0.6)';
    canvasCtx.stroke();
    canvasCtx.restore();
  }
}
