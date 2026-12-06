import { elementRegistry } from './registry';
import type { Bounds, CanvasElement, Point2D, PointTuple } from './types';

const MIN_SEGMENT_LEN = 6;
const MIN_REVERSALS = 3;
const REVERSAL_DOT_THRESHOLD = -0.25;
const MIN_PATH_TO_DIAG_RATIO = 1.65;

/**
 * Returns true if the pen stroke points look like a back-and-forth scribble gesture.
 */
export function looksLikeScribbleGesture(
  points: readonly PointTuple[],
  strokeBounds: Bounds,
  zoom = 1
): boolean {
  if (points.length < 5) return false;

  const safeZoom = Math.max(0.1, zoom);
  const minSegLen = MIN_SEGMENT_LEN / safeZoom;
  const minDiag = 20 / safeZoom;

  let totalLen = 0;
  let prevDir: Point2D | null = null;
  let lastAnchor: Point2D = [points[0][0], points[0][1]];
  let reversals = 0;

  for (let i = 1; i < points.length; i++) {
    const px = points[i][0];
    const py = points[i][1];
    const segDx = px - points[i - 1][0];
    const segDy = py - points[i - 1][1];
    totalLen += Math.hypot(segDx, segDy);

    const dx = px - lastAnchor[0];
    const dy = py - lastAnchor[1];
    const len = Math.hypot(dx, dy);
    if (len < minSegLen) continue;

    const dir: Point2D = [dx / len, dy / len];
    if (prevDir) {
      const dot = prevDir[0] * dir[0] + prevDir[1] * dir[1];
      if (dot <= REVERSAL_DOT_THRESHOLD) {
        reversals++;
      }
    }
    prevDir = dir;
    lastAnchor = [px, py];
  }

  if (reversals < MIN_REVERSALS) return false;

  const diag = Math.hypot(strokeBounds[2] - strokeBounds[0], strokeBounds[3] - strokeBounds[1]);
  return totalLen / Math.max(minDiag, diag) >= MIN_PATH_TO_DIAG_RATIO;
}

/**
 * Detects whether a finished pen stroke is a back-and-forth scribble gesture
 * overlapping existing ink (`stroke`, `highlighter`, or pen-snapped `shape`) elements.
 * Returns the IDs of overlapped unlocked elements, or an empty Set.
 */
export function detectScribbleEraseTargets(
  points: readonly PointTuple[],
  elements: readonly CanvasElement[],
  strokeBounds: Bounds,
  hitRadius: number,
  zoom = 1
): Set<string> {
  const empty = new Set<string>();
  if (!looksLikeScribbleGesture(points, strokeBounds, zoom)) return empty;

  const targets = new Set<string>();
  const sampleStep = Math.max(1, Math.floor(points.length / 40));
  const subStepDist = Math.max(2, hitRadius * 0.6);

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.locked) continue;
    const isInkOrPenShape =
      el.type === 'stroke' ||
      el.type === 'highlighter' ||
      (el.type === 'shape' && Boolean(el.fromPen));
    if (!isInkOrPenShape) continue;

    if (
      el.bounds[2] < strokeBounds[0] - hitRadius ||
      el.bounds[0] > strokeBounds[2] + hitRadius ||
      el.bounds[3] < strokeBounds[1] - hitRadius ||
      el.bounds[1] > strokeBounds[3] + hitRadius
    ) {
      continue;
    }

    let hit = false;
    for (let p = 0; p < points.length && !hit; p += sampleStep) {
      const pt: Point2D = [points[p][0], points[p][1]];
      if (elementRegistry.hitTest(el, pt, hitRadius)) {
        hit = true;
        break;
      }
      const nextIdx = Math.min(points.length - 1, p + sampleStep);
      if (nextIdx > p) {
        const dx = points[nextIdx][0] - pt[0];
        const dy = points[nextIdx][1] - pt[1];
        const dist = Math.hypot(dx, dy);
        const segSteps = Math.min(12, Math.max(1, Math.ceil(dist / subStepDist)));
        for (let s = 1; s < segSteps; s++) {
          const t = s / segSteps;
          if (elementRegistry.hitTest(el, [pt[0] + dx * t, pt[1] + dy * t], hitRadius)) {
            hit = true;
            break;
          }
        }
      }
    }
    if (hit) {
      targets.add(el.id);
    }
  }

  return targets;
}
