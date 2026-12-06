import { getStroke, type StrokeOptions } from 'perfect-freehand';
import { BoundedLRUCache, registerEngineCacheClear } from '../cache';
import {
  clamp,
  computePointsBounds,
  distToSegmentSq,
  pointInBounds,
  quantizeCoord,
  quantizePressure,
  resolveThemeColor,
} from '../math';
import type { ElementHandler, RenderContext } from '../registry';
import type { Bounds, Point2D, PointTuple, StrokeElement, TransformSpec } from '../types';

/** Bounded LRU cache for pen Path2D outlines, cleared on board switch. */
interface CachedStrokeGeometry {
  path: Path2D;
  mode: 'fill' | 'stroke';
}
const strokePathCache = new BoundedLRUCache<StrokeElement, CachedStrokeGeometry>(600);
registerEngineCacheClear(() => strokePathCache.clear());

function hasVariedStylusPressure(points: readonly PointTuple[]): boolean {
  if (points.length < 2) return false;
  const firstP = points[0][2];
  for (let i = 1; i < points.length; i++) {
    if (Math.abs(points[i][2] - firstP) > 0.015) {
      return true;
    }
  }
  return false;
}

function getPenStrokeOptions(element: StrokeElement): StrokeOptions {
  return {
    size: element.size,
    thinning: 0.55,
    smoothing: 0.5,
    streamline: 0.5,
    easing: (t) => t,
    simulatePressure: false,
    start: { cap: true, taper: 0 },
    end: { cap: true, taper: 0 },
  };
}

function isDotStroke(points: readonly PointTuple[], size: number): boolean {
  if (points.length === 0) return false;
  if (points.length === 1) return true;
  const [x0, y0] = points[0];
  const maxSpan = Math.max(0.2, Math.min(2, size * 0.28));
  const maxSpanSq = maxSpan * maxSpan;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i][0] - x0;
    const dy = points[i][1] - y0;
    if (dx * dx + dy * dy > maxSpanSq) {
      return false;
    }
  }
  return true;
}

function buildUniformCenterlinePath(points: readonly PointTuple[]): Path2D {
  const path = new Path2D();
  if (points.length === 0) return path;
  path.moveTo(points[0][0], points[0][1]);
  if (points.length === 2) {
    path.lineTo(points[1][0], points[1][1]);
    return path;
  }
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i][0] + points[i + 1][0]) / 2;
    const midY = (points[i][1] + points[i + 1][1]) / 2;
    path.quadraticCurveTo(points[i][0], points[i][1], midX, midY);
  }
  const last = points[points.length - 1];
  path.lineTo(last[0], last[1]);
  return path;
}

/** Convert stroke points into either a uniform-width centerline path or a variable-pressure polygon Path2D. */
export function buildStrokePath(element: StrokeElement): { path: Path2D; mode: 'fill' | 'stroke' } {
  const path = new Path2D();
  if (element.points.length === 0) {
    return { path, mode: 'fill' };
  }

  const varied = hasVariedStylusPressure(element.points);
  if (isDotStroke(element.points, element.size)) {
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < element.points.length; i++) {
      sx += element.points[i][0];
      sy += element.points[i][1];
    }
    const cx = sx / element.points.length;
    const cy = sy / element.points.length;
    const pressureFactor = varied ? clamp(element.points[0][2] + 0.3, 0.45, 1.05) : 1;
    const radius = Math.max(0.2, (element.size * pressureFactor) / 2);
    path.arc(cx, cy, radius, 0, Math.PI * 2);
    return { path, mode: 'fill' };
  }

  if (!varied) {
    return { path: buildUniformCenterlinePath(element.points), mode: 'stroke' };
  }

  const outline = getStroke(element.points, getPenStrokeOptions(element));

  if (outline.length === 0) {
    return { path, mode: 'fill' };
  }

  if (outline.length === 1) {
    const [x, y] = outline[0];
    path.arc(x, y, Math.max(0.2, element.size / 2), 0, Math.PI * 2);
    return { path, mode: 'fill' };
  }

  const len = outline.length;
  const [firstX, firstY] = outline[0];
  path.moveTo(firstX, firstY);

  for (let i = 0; i < len; i++) {
    const [x0, y0] = outline[i];
    const [x1, y1] = outline[(i + 1) % len];
    const midX = (x0 + x1) / 2;
    const midY = (y0 + y1) / 2;
    path.quadraticCurveTo(x0, y0, midX, midY);
  }

  path.closePath();
  return { path, mode: 'fill' };
}

function getOrCreateCachedPath(
  element: StrokeElement,
  isPreview?: boolean
): { path: Path2D; mode: 'fill' | 'stroke' } {
  if (isPreview) {
    return buildStrokePath(element);
  }
  let cached = strokePathCache.get(element);
  if (!cached) {
    cached = buildStrokePath(element);
    strokePathCache.set(element, cached);
  }
  return cached;
}

export function computeStrokeBounds(points: readonly PointTuple[], size: number): Bounds {
  return computePointsBounds(points, Math.max(4, size * 0.75));
}

export const strokeElementHandler: ElementHandler<StrokeElement> = {
  type: 'stroke',

  render(ctx: CanvasRenderingContext2D, element: StrokeElement, context: RenderContext): void {
    if (element.points.length === 0) return;

    const { path, mode } = getOrCreateCachedPath(element, context.isPreview);
    const prevAlpha = ctx.globalAlpha;
    const resolvedColor = resolveThemeColor(element.color, context.darkMode);

    ctx.globalAlpha = clamp(element.opacity, 0.05, 1);
    if (mode === 'stroke') {
      ctx.strokeStyle = resolvedColor;
      ctx.lineWidth = element.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(path);
    } else {
      ctx.fillStyle = resolvedColor;
      ctx.fill(path, 'nonzero');
    }

    ctx.globalAlpha = prevAlpha;
  },

  getBounds(element: StrokeElement): Bounds {
    return element.bounds;
  },

  hitTest(element: StrokeElement, worldPoint: Point2D, threshold: number): boolean {
    const pts = element.points;
    if (pts.length === 0) return false;

    const [px, py] = worldPoint;
    const hitRadius = Math.max(threshold, element.size * 0.5 + threshold * 0.5);
    if (!pointInBounds(worldPoint, element.bounds, hitRadius)) {
      return false;
    }

    const hitRadiusSq = hitRadius * hitRadius;
    if (pts.length === 1) {
      const dx = px - pts[0][0];
      const dy = py - pts[0][1];
      return dx * dx + dy * dy <= hitRadiusSq;
    }

    for (let i = 0; i < pts.length - 1; i++) {
      if (
        distToSegmentSq(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <= hitRadiusSq
      ) {
        return true;
      }
    }
    return false;
  },

  transform(element: StrokeElement, spec: TransformSpec): StrokeElement {
    const avgScale = (Math.abs(spec.scaleX) + Math.abs(spec.scaleY)) / 2;
    const nextSize = clamp(Math.round(element.size * avgScale * 10) / 10, 1, 80);
    const nextPoints: PointTuple[] = element.points.map(([px, py, pr]) => [
      quantizeCoord(spec.originX + (px - spec.originX) * spec.scaleX + spec.dx),
      quantizeCoord(spec.originY + (py - spec.originY) * spec.scaleY + spec.dy),
      pr,
    ]);
    return {
      ...element,
      size: nextSize,
      points: nextPoints,
      bounds: computeStrokeBounds(nextPoints, nextSize),
    };
  },

  serialize(element: StrokeElement): Record<string, unknown> {
    return {
      id: element.id,
      type: element.type,
      c: element.color,
      s: element.size,
      o: element.opacity,
      ...(element.locked ? { l: 1 } : {}),
      p: element.points.map(([x, y, pr]): PointTuple => [
        quantizeCoord(x),
        quantizeCoord(y),
        quantizePressure(pr),
      ]),
    };
  },

  deserialize(raw: Record<string, unknown>): StrokeElement {
    const rawPoints = Array.isArray(raw.p) ? raw.p : [];
    const points: PointTuple[] = rawPoints
      .filter((item): item is number[] => Array.isArray(item) && item.length >= 2)
      .map((item) => [
        quantizeCoord(Number(item[0]) || 0),
        quantizeCoord(Number(item[1]) || 0),
        quantizePressure(item[2] !== undefined ? Number(item[2]) : 0.5),
      ]);

    const size = typeof raw.s === 'number' ? clamp(raw.s, 1, 80) : 4;
    const opacity = typeof raw.o === 'number' ? clamp(raw.o, 0.1, 1) : 1;
    const color = typeof raw.c === 'string' ? raw.c : '#111827';
    const locked = Boolean(raw.l);

    return {
      id: typeof raw.id === 'string' ? raw.id : '',
      type: 'stroke',
      points,
      color,
      size,
      opacity,
      ...(locked ? { locked: true } : {}),
      bounds: computeStrokeBounds(points, size),
    };
  },
};
