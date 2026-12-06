import { isLightHexColor } from '../../constants/colors';
import {
  computeHighlighterBounds,
  getHighlighterNibDimensions,
} from '../elements/highlighterElement';
import { computeShapeBounds, getTriangleVertices } from '../elements/shapeElement';
import { computeStrokeBounds } from '../elements/strokeElement';
import {
  clamp,
  createElementId,
  quantizeCoord,
  quantizePressure,
  screenToWorld,
  simplifyPoints2D,
} from '../math';
import { elementRegistry } from '../registry';
import { detectScribbleEraseTargets, looksLikeScribbleGesture } from '../scribbleErase';
import { recognizePenShape } from '../shapeRecognizer';
import type {
  CameraState,
  HighlighterElement,
  Point2D,
  PointTuple,
  ShapeElement,
  StrokeElement,
} from '../types';
import type { ToolContext, ToolHandler, ToolInputPoint } from './types';

const MIN_SCREEN_SAMPLE_DIST_SQ = 4; // 2px minimum screen-space sampling distance
const PASS_ESTABLISH_SCREEN_DIST = 14;
const REVERSAL_WINDOW_MIN_DIST = 12;
const REVERSAL_WINDOW_MAX_DIST = 18;
const REVERSAL_DOT_THRESHOLD = -0.25;

const HOLD_TO_SNAP_DELAY_MS = 450;
const HOLD_STILL_RADIUS_PX = 5;
const SNAP_PULSE_DURATION_MS = 440;

interface ScreenDelta {
  dx: number;
  dy: number;
  len: number;
}

export class InkTool implements ToolHandler {
  readonly id: string;
  readonly cursor = 'none';

  private activePenStroke: StrokeElement | null = null;
  private activeHighlighterPasses: Point2D[][] | null = null;
  private activeHighlighterColor = '#FFF200';
  private activeHighlighterSize = 24;

  private lastScreenSample: Point2D | null = null;
  private lastWorldSample: Point2D | null = null;
  private pointerScreenPt: Point2D | null = null;
  private isTouchPointer = false;

  // Ruler / Protractor edge snapping state for the active gesture
  private activeRulerEdge: 'top' | 'bottom' | null = null;
  private usedSnapGuideInStroke = false;
  private isProtractorArcSnapped = false;
  private protractorPrevAngleRad: number | null = null;
  private protractorSweptRad = 0;

  // Hold-to-snap state for active Pen stroke
  private activeCtx: ToolContext | null = null;
  private holdAnchorScreen: Point2D | null = null;
  private holdTimerId: number | null = null;
  private snappedShape: ShapeElement | null = null;
  private snapBaseShape: ShapeElement | null = null;
  private snapCenterWorld: Point2D = [0, 0];
  private snapInitialRadius = 24;
  private snapHasDraggedSinceSnap = false;
  private snapPulseShape: ShapeElement | null = null;
  private snapPulseStartedAt = 0;

  // Smoothed direction-reversal detector state for Highlighter
  private passOriginScreen: Point2D | null = null;
  private passDir: Point2D | null = null;
  private recentDeltas: ScreenDelta[] = [];
  private recentLen = 0;

  constructor(id: string) {
    this.id = id;
  }

  private clearHoldTimer(): void {
    if (this.holdTimerId !== null) {
      window.clearTimeout(this.holdTimerId);
      this.holdTimerId = null;
    }
  }

  private scheduleHoldCheck(screenPt: Point2D, ctx: ToolContext): void {
    this.clearHoldTimer();
    this.holdAnchorScreen = screenPt;
    if (!ctx.getHoldToSnapEnabled() || this.activeRulerEdge !== null || this.isProtractorArcSnapped) {
      return;
    }
    this.holdTimerId = window.setTimeout(() => {
      this.holdTimerId = null;
      this.tryTriggerHoldToSnap();
    }, HOLD_TO_SNAP_DELAY_MS);
  }

  private tryTriggerHoldToSnap(): void {
    const ctx = this.activeCtx;
    if (!ctx || !this.activePenStroke || this.snappedShape) return;
    if (!ctx.getHoldToSnapEnabled() || this.usedSnapGuideInStroke || this.activeRulerEdge !== null || this.isProtractorArcSnapped) return;
    if (looksLikeScribbleGesture(this.activePenStroke.points, this.activePenStroke.bounds, ctx.getCamera().zoom)) return;

    const recognized = recognizePenShape(
      this.activePenStroke.points,
      ctx.getCamera().zoom,
      {
        id: this.activePenStroke.id,
        color: this.activePenStroke.color,
        strokeWidth: this.activePenStroke.size,
        opacity: this.activePenStroke.opacity,
      }
    );
    if (!recognized) return;

    this.snappedShape = recognized;
    this.snapBaseShape = recognized;
    this.snapHasDraggedSinceSnap = false;

    if (recognized.shape === 'line' || recognized.shape === 'arrow') {
      const x2 = recognized.x2 ?? recognized.x + recognized.width;
      const y2 = recognized.y2 ?? recognized.y + recognized.height;
      this.snapCenterWorld = [(recognized.x + x2) / 2, (recognized.y + y2) / 2];
    } else {
      this.snapCenterWorld = [
        recognized.x + recognized.width / 2,
        recognized.y + recognized.height / 2,
      ];
    }

    const holdWorld = this.lastWorldSample ?? this.snapCenterWorld;
    this.snapInitialRadius = Math.max(
      10,
      Math.hypot(
        holdWorld[0] - this.snapCenterWorld[0],
        holdWorld[1] - this.snapCenterWorld[1]
      )
    );

    this.snapPulseShape = recognized;
    this.snapPulseStartedAt = performance.now();

    ctx.setDraftElement(null);
    ctx.setPreviewTransformElements([recognized]);
    ctx.requestRender();
  }

  private updateSnappedShapeFromPointer(pt: ToolInputPoint): void {
    if (!this.snappedShape || !this.snapBaseShape) return;
    const base = this.snapBaseShape;

    if (base.shape === 'line' || base.shape === 'arrow') {
      let x2 = pt.worldX;
      let y2 = pt.worldY;
      if (pt.shiftKey) {
        const dx = x2 - base.x;
        const dy = y2 - base.y;
        const len = Math.hypot(dx, dy);
        const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        x2 = base.x + len * Math.cos(angle);
        y2 = base.y + len * Math.sin(angle);
      }
      const qx2 = quantizeCoord(x2);
      const qy2 = quantizeCoord(y2);
      const next: ShapeElement = {
        ...base,
        x2: qx2,
        y2: qy2,
        width: quantizeCoord(Math.abs(qx2 - base.x)),
        height: quantizeCoord(Math.abs(qy2 - base.y)),
        bounds: base.bounds,
      };
      next.bounds = computeShapeBounds(next);
      this.snappedShape = next;
    } else {
      const currR = Math.hypot(
        pt.worldX - this.snapCenterWorld[0],
        pt.worldY - this.snapCenterWorld[1]
      );
      const scale = clamp(currR / this.snapInitialRadius, 0.25, 4);
      this.snappedShape = elementRegistry.transform(base, {
        dx: 0,
        dy: 0,
        originX: this.snapCenterWorld[0],
        originY: this.snapCenterWorld[1],
        scaleX: scale,
        scaleY: scale,
      });
    }

    if (this.snapPulseShape) {
      this.snapPulseShape = this.snappedShape;
    }
  }

  private applyRulerSnap(pt: ToolInputPoint, ctx: ToolContext): ToolInputPoint {
    if (ctx.snapScreenPointToRuler && !this.isProtractorArcSnapped) {
      const res = ctx.snapScreenPointToRuler(
        pt.screenX,
        pt.screenY,
        this.activeRulerEdge
      );
      this.activeRulerEdge = res.edge;
      if (res.edge !== null) {
        this.usedSnapGuideInStroke = true;
        const [worldX, worldY] = screenToWorld(res.screenX, res.screenY, ctx.getCamera());
        return {
          ...pt,
          screenX: res.screenX,
          screenY: res.screenY,
          worldX,
          worldY,
        };
      }
    }

    if (ctx.snapScreenPointToProtractor && this.activeRulerEdge === null) {
      const proRes = ctx.snapScreenPointToProtractor(
        pt.screenX,
        pt.screenY,
        this.isProtractorArcSnapped
      );
      if (proRes.snapped) {
        this.usedSnapGuideInStroke = true;
        if (!this.isProtractorArcSnapped) {
          this.isProtractorArcSnapped = true;
          this.protractorPrevAngleRad = proRes.localAngleRad;
          this.protractorSweptRad = 0;
        } else if (this.protractorPrevAngleRad !== null) {
          let delta = proRes.localAngleRad - this.protractorPrevAngleRad;
          while (delta > Math.PI) delta -= Math.PI * 2;
          while (delta < -Math.PI) delta += Math.PI * 2;
          this.protractorSweptRad += delta;
          this.protractorPrevAngleRad = proRes.localAngleRad;
        }
        const [worldX, worldY] = screenToWorld(
          proRes.screenX,
          proRes.screenY,
          ctx.getCamera()
        );
        return {
          ...pt,
          screenX: proRes.screenX,
          screenY: proRes.screenY,
          worldX,
          worldY,
        };
      }
      this.isProtractorArcSnapped = false;
      this.protractorPrevAngleRad = null;
      this.protractorSweptRad = 0;
    }

    return pt;
  }

  private toPointTuple(pt: ToolInputPoint): PointTuple {
    const pressure = pt.pointerType === 'pen' ? pt.pressure : 0.5;
    return [quantizeCoord(pt.worldX), quantizeCoord(pt.worldY), quantizePressure(pressure)];
  }

  private resetDirectionTracker(originScreen: Point2D): void {
    this.passOriginScreen = originScreen;
    this.passDir = null;
    this.recentDeltas = [];
    this.recentLen = 0;
  }

  /**
   * Tracks smoothed movement over >= 12px-14px of screen travel.
   * Returns true when pointer reverses direction by > ~105 deg (dot < -0.25).
   */
  private feedDirectionAndCheckReversal(dx: number, dy: number, currScreen: Point2D): boolean {
    const segLen = Math.hypot(dx, dy);
    if (segLen < 0.01) return false;

    if (!this.passDir) {
      if (!this.passOriginScreen) {
        this.passOriginScreen = currScreen;
        return false;
      }
      const nx = currScreen[0] - this.passOriginScreen[0];
      const ny = currScreen[1] - this.passOriginScreen[1];
      const nLen = Math.hypot(nx, ny);
      if (nLen >= PASS_ESTABLISH_SCREEN_DIST) {
        this.passDir = [nx / nLen, ny / nLen];
        this.recentDeltas = [];
        this.recentLen = 0;
      }
      return false;
    }

    this.recentDeltas.push({ dx, dy, len: segLen });
    this.recentLen += segLen;

    while (
      this.recentDeltas.length > 1 &&
      this.recentLen - this.recentDeltas[0].len >= REVERSAL_WINDOW_MAX_DIST
    ) {
      const removed = this.recentDeltas.shift()!;
      this.recentLen -= removed.len;
    }

    if (this.recentLen < REVERSAL_WINDOW_MIN_DIST) {
      return false;
    }

    let wx = 0;
    let wy = 0;
    for (let i = 0; i < this.recentDeltas.length; i++) {
      wx += this.recentDeltas[i].dx;
      wy += this.recentDeltas[i].dy;
    }
    const wLen = Math.hypot(wx, wy);
    if (wLen < REVERSAL_WINDOW_MIN_DIST * 0.6) {
      return false;
    }

    const ux = wx / wLen;
    const uy = wy / wLen;
    const dot = ux * this.passDir[0] + uy * this.passDir[1];

    if (dot < REVERSAL_DOT_THRESHOLD) {
      return true;
    }

    if (dot > 0.7) {
      const bx = this.passDir[0] * 0.92 + ux * 0.08;
      const by = this.passDir[1] * 0.92 + uy * 0.08;
      const bLen = Math.hypot(bx, by);
      if (bLen > 0.001) {
        this.passDir = [bx / bLen, by / bLen];
      }
    }

    return false;
  }

  onPointerDown(rawPt: ToolInputPoint, ctx: ToolContext): void {
    this.activeCtx = ctx;
    this.activeRulerEdge = null;
    this.usedSnapGuideInStroke = false;
    this.isProtractorArcSnapped = false;
    this.protractorPrevAngleRad = null;
    this.protractorSweptRad = 0;
    this.snappedShape = null;
    this.snapBaseShape = null;
    this.snapHasDraggedSinceSnap = false;
    this.clearHoldTimer();

    const pt = this.applyRulerSnap(rawPt, ctx);
    const ink = ctx.getActiveInk();
    this.isTouchPointer = pt.pointerType === 'touch';
    const screenPt: Point2D = [pt.screenX, pt.screenY];
    this.pointerScreenPt = screenPt;
    this.lastScreenSample = screenPt;

    if (ink.isHighlighter) {
      const worldPt: Point2D = [quantizeCoord(pt.worldX), quantizeCoord(pt.worldY)];
      this.lastWorldSample = worldPt;
      this.activeHighlighterPasses = [[worldPt]];
      this.activeHighlighterColor = ink.color;
      this.activeHighlighterSize = ink.size;
      this.resetDirectionTracker(screenPt);

      ctx.beginHighlighterDrag();
      ctx.drawHighlighterSegment(worldPt, null, ink.size, ink.color);
      ctx.requestRender();
      return;
    }

    const first = this.toPointTuple(pt);
    this.lastWorldSample = [first[0], first[1]];
    this.activePenStroke = {
      id: createElementId(),
      type: 'stroke',
      points: [first],
      color: ink.color,
      size: ink.size,
      opacity: ink.opacity,
      bounds: computeStrokeBounds([first], ink.size),
    };

    ctx.setDraftElement(this.activePenStroke);
    this.scheduleHoldCheck(screenPt, ctx);
    ctx.requestRender();
  }

  onPointerMove(points: ToolInputPoint[], ctx: ToolContext): void {
    if (points.length === 0) return;

    this.activeCtx = ctx;
    const rawLatest = points[points.length - 1];
    this.isTouchPointer = rawLatest.pointerType === 'touch';

    if (this.activeHighlighterPasses) {
      let drewAny = false;
      for (const rawPt of points) {
        const pt = this.applyRulerSnap(rawPt, ctx);
        this.pointerScreenPt = [pt.screenX, pt.screenY];

        const lastScr = this.lastScreenSample!;
        const dxScr = pt.screenX - lastScr[0];
        const dyScr = pt.screenY - lastScr[1];
        if (dxScr * dxScr + dyScr * dyScr < MIN_SCREEN_SAMPLE_DIST_SQ) {
          continue;
        }

        const currScreen: Point2D = [pt.screenX, pt.screenY];
        const prevWorld = this.lastWorldSample!;
        const nextWorld: Point2D = [quantizeCoord(pt.worldX), quantizeCoord(pt.worldY)];

        const reversed = this.feedDirectionAndCheckReversal(dxScr, dyScr, currScreen);
        if (reversed) {
          ctx.bakeHighlighterPass();
          this.activeHighlighterPasses.push([prevWorld, nextWorld]);
          this.resetDirectionTracker(lastScr);
          this.feedDirectionAndCheckReversal(dxScr, dyScr, currScreen);
        } else {
          const currentPass =
            this.activeHighlighterPasses[this.activeHighlighterPasses.length - 1];
          currentPass.push(nextWorld);
        }

        ctx.drawHighlighterSegment(
          prevWorld,
          nextWorld,
          this.activeHighlighterSize,
          this.activeHighlighterColor
        );

        this.lastScreenSample = currScreen;
        this.lastWorldSample = nextWorld;
        drewAny = true;
      }

      ctx.requestRender();
      void drewAny;
      return;
    }

    // If Hold-to-Snap already promoted this stroke to a shape, update it live until pointer-up
    if (this.snappedShape) {
      this.pointerScreenPt = [rawLatest.screenX, rawLatest.screenY];
      if (!this.snapHasDraggedSinceSnap && this.holdAnchorScreen) {
        const moveDist = Math.hypot(
          rawLatest.screenX - this.holdAnchorScreen[0],
          rawLatest.screenY - this.holdAnchorScreen[1]
        );
        if (moveDist > HOLD_STILL_RADIUS_PX) {
          this.snapHasDraggedSinceSnap = true;
        }
      }
      if (this.snapHasDraggedSinceSnap) {
        this.updateSnappedShapeFromPointer(rawLatest);
        ctx.setPreviewTransformElements([this.snappedShape]);
      }
      ctx.requestRender();
      return;
    }

    if (!this.activePenStroke) {
      const hoverPt = this.applyRulerSnap(rawLatest, ctx);
      this.pointerScreenPt = [hoverPt.screenX, hoverPt.screenY];
      ctx.requestRender();
      return;
    }

    const strokePts = this.activePenStroke.points;
    let changed = false;

    for (const rawPt of points) {
      const pt = this.applyRulerSnap(rawPt, ctx);
      this.pointerScreenPt = [pt.screenX, pt.screenY];

      if (this.activeRulerEdge !== null || this.isProtractorArcSnapped) {
        this.clearHoldTimer();
      } else if (this.holdAnchorScreen) {
        const moveFromHold = Math.hypot(
          pt.screenX - this.holdAnchorScreen[0],
          pt.screenY - this.holdAnchorScreen[1]
        );
        if (moveFromHold > HOLD_STILL_RADIUS_PX) {
          this.scheduleHoldCheck([pt.screenX, pt.screenY], ctx);
        }
      }

      const lastScr = this.lastScreenSample!;
      const dxScr = pt.screenX - lastScr[0];
      const dyScr = pt.screenY - lastScr[1];
      const prev = strokePts[strokePts.length - 1];
      const next = this.toPointTuple(pt);
      const dp = Math.abs(next[2] - prev[2]);

      if (dxScr * dxScr + dyScr * dyScr < MIN_SCREEN_SAMPLE_DIST_SQ && dp < 0.05) {
        continue;
      }

      strokePts.push(next);
      this.lastScreenSample = [pt.screenX, pt.screenY];
      this.lastWorldSample = [next[0], next[1]];
      changed = true;
    }

    if (changed) {
      this.activePenStroke.bounds = computeStrokeBounds(
        strokePts,
        this.activePenStroke.size
      );
      ctx.setDraftElement({ ...this.activePenStroke });
    }
    ctx.requestRender();
  }

  onPointerUp(rawPt: ToolInputPoint, ctx: ToolContext): void {
    this.clearHoldTimer();
    const pt = this.applyRulerSnap(rawPt, ctx);
    this.pointerScreenPt = pt.pointerType === 'touch' ? null : [pt.screenX, pt.screenY];

    if (this.activeHighlighterPasses) {
      const lastWorld = this.lastWorldSample;
      const finalWorld: Point2D = [quantizeCoord(pt.worldX), quantizeCoord(pt.worldY)];
      const currentPass =
        this.activeHighlighterPasses[this.activeHighlighterPasses.length - 1];

      if (lastWorld && (finalWorld[0] !== lastWorld[0] || finalWorld[1] !== lastWorld[1])) {
        currentPass.push(finalWorld);
        ctx.drawHighlighterSegment(
          lastWorld,
          finalWorld,
          this.activeHighlighterSize,
          this.activeHighlighterColor
        );
      }

      const simplifiedPasses = this.activeHighlighterPasses
        .map((pass) => simplifyPoints2D(pass, 0.4))
        .filter((pass) => pass.length > 0);

      const committed: HighlighterElement = {
        id: createElementId(),
        type: 'highlighter',
        passes: simplifiedPasses,
        color: this.activeHighlighterColor,
        size: this.activeHighlighterSize,
        bounds: computeHighlighterBounds(simplifiedPasses, this.activeHighlighterSize),
      };

      this.activeHighlighterPasses = null;
      this.activeRulerEdge = null;
      this.isProtractorArcSnapped = false;
      this.protractorPrevAngleRad = null;
      this.protractorSweptRad = 0;
      this.lastScreenSample = null;
      this.lastWorldSample = null;
      this.passOriginScreen = null;
      this.passDir = null;
      this.recentDeltas = [];
      this.recentLen = 0;

      ctx.endHighlighterDrag();
      ctx.commitElement(committed);
      ctx.requestRender();
      return;
    }

    if (this.snappedShape) {
      if (this.snapHasDraggedSinceSnap) {
        this.updateSnappedShapeFromPointer(rawPt);
      }
      const committedShape = this.snappedShape;
      this.snappedShape = null;
      this.snapBaseShape = null;
      this.snapHasDraggedSinceSnap = false;
      this.activePenStroke = null;
      this.activeRulerEdge = null;
      this.lastScreenSample = null;
      this.lastWorldSample = null;
      this.holdAnchorScreen = null;

      ctx.setPreviewTransformElements(null);
      ctx.setDraftElement(null);
      if (committedShape.shape === 'line') {
        const x1 = quantizeCoord(committedShape.x);
        const y1 = quantizeCoord(committedShape.y);
        const x2 = quantizeCoord(committedShape.x2 ?? committedShape.x + committedShape.width);
        const y2 = quantizeCoord(committedShape.y2 ?? committedShape.y + committedShape.height);
        const linePts: PointTuple[] = [
          [x1, y1, 0.5],
          [x2, y2, 0.5],
        ];
        const straightStroke: StrokeElement = {
          id: committedShape.id,
          type: 'stroke',
          points: linePts,
          color: committedShape.strokeColor,
          size: committedShape.strokeWidth,
          opacity: committedShape.opacity ?? 1,
          bounds: computeStrokeBounds(linePts, committedShape.strokeWidth),
        };
        ctx.commitElement(straightStroke);
      } else {
        ctx.commitElement(committedShape);
      }
      ctx.requestRender();
      return;
    }

    if (!this.activePenStroke) return;

    const last = this.toPointTuple(pt);
    const pts = this.activePenStroke.points;
    const prev = pts[pts.length - 1];
    if (pts.length === 0 || last[0] !== prev[0] || last[1] !== prev[1]) {
      pts.push(last);
    }

    const committed: StrokeElement = {
      ...this.activePenStroke,
      points: [...pts],
      bounds: computeStrokeBounds(pts, this.activePenStroke.size),
    };

    const zoom = ctx.getCamera().zoom;
    const canScribbleErase =
      !this.usedSnapGuideInStroke && this.activeRulerEdge === null && !this.isProtractorArcSnapped;
    const scribbleTargets = canScribbleErase
      ? detectScribbleEraseTargets(
          committed.points,
          ctx.getElements(),
          committed.bounds,
          Math.max(10, 12 / zoom),
          zoom
        )
      : new Set<string>();

    this.activePenStroke = null;
    this.activeRulerEdge = null;
    this.usedSnapGuideInStroke = false;
    this.isProtractorArcSnapped = false;
    this.protractorPrevAngleRad = null;
    this.protractorSweptRad = 0;
    this.lastScreenSample = null;
    this.lastWorldSample = null;
    this.holdAnchorScreen = null;
    ctx.setDraftElement(null);
    if (scribbleTargets.size > 0) {
      ctx.commitErase(scribbleTargets);
      ctx.markCommittedDirty();
    } else {
      ctx.commitElement(committed);
    }
    ctx.requestRender();
  }

  onPointerCancel(ctx: ToolContext): void {
    this.clearHoldTimer();
    if (this.activeHighlighterPasses) {
      this.activeHighlighterPasses = null;
      ctx.endHighlighterDrag();
    }
    this.activePenStroke = null;
    this.snappedShape = null;
    this.snapBaseShape = null;
    this.snapHasDraggedSinceSnap = false;
    this.activeRulerEdge = null;
    this.usedSnapGuideInStroke = false;
    this.isProtractorArcSnapped = false;
    this.protractorPrevAngleRad = null;
    this.protractorSweptRad = 0;
    this.lastScreenSample = null;
    this.lastWorldSample = null;
    this.holdAnchorScreen = null;
    this.passOriginScreen = null;
    this.passDir = null;
    this.recentDeltas = [];
    this.recentLen = 0;
    if (this.isTouchPointer) {
      this.pointerScreenPt = null;
    }
    ctx.setPreviewTransformElements(null);
    ctx.setDraftElement(null);
    ctx.requestRender();
  }

  clearCursor(): void {
    this.pointerScreenPt = null;
    this.activeRulerEdge = null;
  }

  private renderSnapPulse(
    canvasCtx: CanvasRenderingContext2D,
    camera: CameraState,
    ctx: ToolContext
  ): void {
    if (!this.snapPulseShape) return;
    const elapsed = performance.now() - this.snapPulseStartedAt;
    if (elapsed >= SNAP_PULSE_DURATION_MS) {
      this.snapPulseShape = null;
      return;
    }

    const progress = elapsed / SNAP_PULSE_DURATION_MS;
    const alpha = (1 - progress) * 0.55;
    const s = this.snapPulseShape;

    canvasCtx.save();
    canvasCtx.translate(camera.x, camera.y);
    canvasCtx.scale(camera.zoom, camera.zoom);
    canvasCtx.globalAlpha = alpha;
    canvasCtx.strokeStyle = '#3B82F6';
    canvasCtx.lineWidth = s.strokeWidth + 8 * (1 - progress * 0.45);
    canvasCtx.lineCap = 'round';
    canvasCtx.lineJoin = 'round';

    if (s.shape === 'rect') {
      canvasCtx.beginPath();
      canvasCtx.roundRect(s.x, s.y, s.width, s.height, 4);
      canvasCtx.stroke();
    } else if (s.shape === 'ellipse') {
      const rx = Math.max(1, s.width / 2);
      const ry = Math.max(1, s.height / 2);
      canvasCtx.beginPath();
      canvasCtx.ellipse(s.x + rx, s.y + ry, rx, ry, 0, 0, Math.PI * 2);
      canvasCtx.stroke();
    } else if (s.shape === 'triangle') {
      const [v0, v1, v2] = getTriangleVertices(s);
      canvasCtx.beginPath();
      canvasCtx.moveTo(v0[0], v0[1]);
      canvasCtx.lineTo(v1[0], v1[1]);
      canvasCtx.lineTo(v2[0], v2[1]);
      canvasCtx.closePath();
      canvasCtx.stroke();
    } else {
      const x2 = s.x2 ?? s.x + s.width;
      const y2 = s.y2 ?? s.y + s.height;
      canvasCtx.beginPath();
      canvasCtx.moveTo(s.x, s.y);
      canvasCtx.lineTo(x2, y2);
      canvasCtx.stroke();
    }

    canvasCtx.restore();
    ctx.requestRender();
  }

  renderOverlay(
    canvasCtx: CanvasRenderingContext2D,
    camera: CameraState,
    darkMode: boolean,
    ctx: ToolContext
  ): void {
    this.renderSnapPulse(canvasCtx, camera, ctx);

    if (!this.pointerScreenPt) return;

    const [sx, sy] = this.pointerScreenPt;
    const ink = ctx.getActiveInk();
    const lightInk = isLightHexColor(ink.color);

    const ringColor =
      !darkMode && lightInk
        ? 'rgba(15, 23, 42, 0.55)'
        : darkMode && !lightInk
          ? 'rgba(255, 255, 255, 0.65)'
          : darkMode
            ? 'rgba(255, 255, 255, 0.45)'
            : 'rgba(15, 23, 42, 0.35)';

    canvasCtx.save();

    if (ink.isHighlighter) {
      const { width, height } = getHighlighterNibDimensions(ink.size);
      const screenW = Math.max(2, width * camera.zoom);
      const screenH = Math.max(4, height * camera.zoom);
      const left = sx - screenW / 2;
      const top = sy - screenH / 2;

      canvasCtx.globalAlpha = 0.45;
      canvasCtx.fillStyle = ink.color;
      canvasCtx.fillRect(left, top, screenW, screenH);

      canvasCtx.globalAlpha = 1;
      canvasCtx.lineWidth = 1;
      canvasCtx.strokeStyle = ringColor;
      canvasCtx.strokeRect(left, top, screenW, screenH);
      canvasCtx.restore();
      return;
    }

    const radius = Math.max(1, (ink.size * camera.zoom) / 2);

    canvasCtx.beginPath();
    canvasCtx.arc(sx, sy, radius, 0, Math.PI * 2);
    canvasCtx.globalAlpha = clamp(ink.opacity, 0.1, 1);
    canvasCtx.fillStyle = ink.color;
    canvasCtx.fill();

    canvasCtx.beginPath();
    canvasCtx.arc(sx, sy, radius + 0.5, 0, Math.PI * 2);
    canvasCtx.globalAlpha = 1;
    canvasCtx.lineWidth = 1;
    canvasCtx.strokeStyle = ringColor;
    canvasCtx.stroke();

    // Live swept angle badge while snapping along the Protractor arc
    if (
      this.isProtractorArcSnapped &&
      (this.activePenStroke !== null || this.activeHighlighterPasses !== null)
    ) {
      const sweptDeg = Math.round(Math.abs((this.protractorSweptRad * 180) / Math.PI));
      const badge = `${sweptDeg}°`;
      canvasCtx.font = '700 11px "Segoe UI", system-ui, sans-serif';
      const w = canvasCtx.measureText(badge).width + 14;
      const bx = sx + 14;
      const by = sy - 28;
      canvasCtx.beginPath();
      canvasCtx.roundRect(bx, by, w, 22, 999);
      canvasCtx.fillStyle = darkMode ? 'rgba(37, 99, 235, 0.92)' : 'rgba(37, 99, 235, 0.92)';
      canvasCtx.fill();
      canvasCtx.fillStyle = '#FFFFFF';
      canvasCtx.textAlign = 'center';
      canvasCtx.textBaseline = 'middle';
      canvasCtx.fillText(badge, bx + w / 2, by + 11);
    }

    canvasCtx.restore();
  }
}
