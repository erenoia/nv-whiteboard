import { BoundedLRUCache, registerEngineCacheClear } from '../cache';
import {
  clamp,
  computePointsBounds,
  distToSegmentSq,
  pointInBounds,
  quantizeCoord,
} from '../math';
import type { ElementHandler, RenderContext } from '../registry';
import type { Bounds, EraserElement, Point2D } from '../types';

const eraserPathCache = new BoundedLRUCache<EraserElement, Path2D>(400);
registerEngineCacheClear(() => eraserPathCache.clear());

export function computeEraserBounds(points: readonly Point2D[], size: number): Bounds {
  return computePointsBounds(points, size / 2 + 2);
}

/**
 * Draws a single incremental Area Eraser circle or rounded segment via `destination-out`.
 * Used for both O(1) live dragging onto working buffers and committed rebuilds.
 */
export function drawEraserSegment(
  ctx: CanvasRenderingContext2D,
  from: Point2D | null,
  to: Point2D,
  size: number
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = 1;

  if (!from || (from[0] === to[0] && from[1] === to[1])) {
    ctx.beginPath();
    ctx.arc(to[0], to[1], size / 2, 0, Math.PI * 2);
    ctx.fillStyle = '#000000';
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(from[0], from[1]);
    ctx.lineTo(to[0], to[1]);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = size;
    ctx.strokeStyle = '#000000';
    ctx.stroke();
  }

  ctx.restore();
}

function buildEraserPath(element: EraserElement): Path2D {
  const path = new Path2D();
  const pts = element.points;
  if (pts.length === 0) return path;

  if (pts.length === 1) {
    path.arc(pts[0][0], pts[0][1], element.size / 2, 0, Math.PI * 2);
    return path;
  }

  path.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 2) {
    path.lineTo(pts[1][0], pts[1][1]);
    return path;
  }

  for (let i = 1; i < pts.length - 1; i++) {
    const midX = (pts[i][0] + pts[i + 1][0]) / 2;
    const midY = (pts[i][1] + pts[i + 1][1]) / 2;
    path.quadraticCurveTo(pts[i][0], pts[i][1], midX, midY);
  }
  const last = pts[pts.length - 1];
  path.lineTo(last[0], last[1]);
  return path;
}

function getOrCreateEraserPath(element: EraserElement, isPreview?: boolean): Path2D {
  if (isPreview) {
    return buildEraserPath(element);
  }
  let cached = eraserPathCache.get(element);
  if (!cached) {
    cached = buildEraserPath(element);
    eraserPathCache.set(element, cached);
  }
  return cached;
}

export function isPointCoveredByEraser(element: EraserElement, worldPoint: Point2D): boolean {
  const pts = element.points;
  if (pts.length === 0) return false;
  if (!pointInBounds(worldPoint, element.bounds, 0)) return false;

  const r = element.size / 2;
  const rSq = r * r;
  const [px, py] = worldPoint;

  if (pts.length === 1) {
    const dx = px - pts[0][0];
    const dy = py - pts[0][1];
    return dx * dx + dy * dy <= rSq;
  }

  for (let i = 0; i < pts.length - 1; i++) {
    if (
      distToSegmentSq(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <= rSq
    ) {
      return true;
    }
  }
  return false;
}

export const eraserElementHandler: ElementHandler<EraserElement> = {
  type: 'eraser',

  render(ctx: CanvasRenderingContext2D, element: EraserElement, context: RenderContext): void {
    if (element.points.length === 0) return;

    const path = getOrCreateEraserPath(element, context.isPreview);

    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = 1;

    if (element.points.length === 1) {
      ctx.fillStyle = '#000000';
      ctx.fill(path);
    } else {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = element.size;
      ctx.strokeStyle = '#000000';
      ctx.stroke(path);
    }

    ctx.restore();
  },

  getBounds(element: EraserElement): Bounds {
    return element.bounds;
  },

  hitTest(): boolean {
    return false;
  },

  serialize(element: EraserElement): Record<string, unknown> {
    return {
      id: element.id,
      type: element.type,
      s: element.size,
      p: element.points.map(([x, y]): Point2D => [quantizeCoord(x), quantizeCoord(y)]),
    };
  },

  deserialize(raw: Record<string, unknown>): EraserElement {
    const rawPoints = Array.isArray(raw.p) ? raw.p : [];
    const points: Point2D[] = rawPoints
      .filter((item): item is number[] => Array.isArray(item) && item.length >= 2)
      .map((item) => [quantizeCoord(Number(item[0]) || 0), quantizeCoord(Number(item[1]) || 0)]);

    const size = typeof raw.s === 'number' ? clamp(raw.s, 8, 80) : 28;

    return {
      id: typeof raw.id === 'string' ? raw.id : '',
      type: 'eraser',
      size,
      points,
      bounds: computeEraserBounds(points, size),
    };
  },
};
