import type { Bounds, CameraState, Point2D } from './types';

/** Quantize a coordinate to 1 decimal place to minimize serialized payload size. */
export function quantizeCoord(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Quantize pressure cleanly to 2 decimal places within [0.05, 1]. */
export function quantizePressure(p: number): number {
  return Math.round(clamp(p, 0.05, 1) * 100) / 100;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function screenToWorld(sx: number, sy: number, camera: CameraState): Point2D {
  return [(sx - camera.x) / camera.zoom, (sy - camera.y) / camera.zoom];
}

export function worldToScreen(wx: number, wy: number, camera: CameraState): Point2D {
  return [wx * camera.zoom + camera.x, wy * camera.zoom + camera.y];
}

export function getViewportWorldBounds(
  viewportWidth: number,
  viewportHeight: number,
  camera: CameraState,
  paddingPx = 32
): Bounds {
  const [minX, minY] = screenToWorld(-paddingPx, -paddingPx, camera);
  const [maxX, maxY] = screenToWorld(viewportWidth + paddingPx, viewportHeight + paddingPx, camera);
  return [minX, minY, maxX, maxY];
}

export function boundsIntersect(a: Bounds, b: Bounds): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

export function pointInBounds(pt: Point2D, bounds: Bounds, padding = 0): boolean {
  return (
    pt[0] >= bounds[0] - padding &&
    pt[0] <= bounds[2] + padding &&
    pt[1] >= bounds[1] - padding &&
    pt[1] <= bounds[3] + padding
  );
}

export function computePointsBounds(
  points: readonly (readonly [number, number, ...unknown[]])[],
  padding: number
): Bounds {
  if (points.length === 0) {
    return [0, 0, 0, 0];
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const x = points[i][0];
    const y = points[i][1];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [
    quantizeCoord(minX - padding),
    quantizeCoord(minY - padding),
    quantizeCoord(maxX + padding),
    quantizeCoord(maxY + padding),
  ];
}

/** Squared shortest distance from point (px, py) to line segment (x1, y1)-(x2, y2). */
export function distToSegmentSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ex = px - x1;
    const ey = py - y1;
    return ex * ex + ey * ey;
  }
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  const rx = px - projX;
  const ry = py - projY;
  return rx * rx + ry * ry;
}

/** Ramer-Douglas-Peucker simplification to keep compact [x, y] paths small. */
export function simplifyPoints2D(points: readonly Point2D[], tolerance: number): Point2D[] {
  if (points.length <= 2 || tolerance <= 0) {
    return points.map(([x, y]) => [quantizeCoord(x), quantizeCoord(y)]);
  }

  const tolSq = tolerance * tolerance;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;

    const [x1, y1] = points[start];
    const [x2, y2] = points[end];
    let maxDistSq = 0;
    let maxIdx = -1;

    for (let i = start + 1; i < end; i++) {
      const dSq = distToSegmentSq(points[i][0], points[i][1], x1, y1, x2, y2);
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        maxIdx = i;
      }
    }

    if (maxDistSq > tolSq && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const result: Point2D[] = [];
  for (let i = 0; i < points.length; i++) {
    if (keep[i]) {
      result.push([quantizeCoord(points[i][0]), quantizeCoord(points[i][1])]);
    }
  }
  return result;
}

export function createElementId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().slice(0, 12);
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

const DARK_INK_NEUTRALS = new Set(['#000000', '#09090B', '#111827', '#18181B', '#1E293B']);
const LIGHT_INK_NEUTRALS = new Set(['#FFFFFF', '#F8FAFC', '#F4F4F5', '#FAFAFA']);

/**
 * Adapts neutral black/white ink so drawings, shapes, text, stamps, and formulas
 * created in Light Mode remain crisp in Dark Mode (and vice versa).
 */
export function resolveThemeColor(color: string, darkMode: boolean): string {
  const upper = color.trim().toUpperCase();
  if (darkMode && DARK_INK_NEUTRALS.has(upper)) {
    return '#F4F4F5';
  }
  if (!darkMode && LIGHT_INK_NEUTRALS.has(upper)) {
    return '#18181B';
  }
  return color;
}
