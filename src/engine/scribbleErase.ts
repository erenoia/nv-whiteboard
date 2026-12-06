import { elementRegistry } from './registry';
import type { Bounds, CanvasElement, Point2D, PointTuple } from './types';

const MIN_SEGMENT_LEN = 6;
const MIN_REVERSALS = 3;
const REVERSAL_DOT_THRESHOLD = -0.25;
const MIN_PATH_TO_DIAG_RATIO = 1.65;

/**
 * Detects whether a finished pen stroke is a back-and-forth scribble gesture
 * overlapping existing ink (`stroke` or `highlighter`) elements.
 * Returns the IDs of overlapped unlocked ink elements, or an empty Set.
 */
export function detectScribbleEraseTargets(
  points: readonly PointTuple[],
  elements: readonly CanvasElement[],
  strokeBounds: Bounds,
  hitRadius: number
): Set<string> {
  const empty = new Set<string>();
  if (points.length < 6) return empty;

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
    if (len < MIN_SEGMENT_LEN) continue;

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

  if (reversals < MIN_REVERSALS) return empty;

  const diag = Math.hypot(strokeBounds[2] - strokeBounds[0], strokeBounds[3] - strokeBounds[1]);
  if (totalLen / Math.max(20, diag) < MIN_PATH_TO_DIAG_RATIO) {
    return empty;
  }

  const targets = new Set<string>();
  const sampleStep = Math.max(1, Math.floor(points.length / 40));

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.locked) continue;
    if (el.type !== 'stroke' && el.type !== 'highlighter') continue;

    // Quick AABB overlap check
    if (
      el.bounds[2] < strokeBounds[0] - hitRadius ||
      el.bounds[0] > strokeBounds[2] + hitRadius ||
      el.bounds[3] < strokeBounds[1] - hitRadius ||
      el.bounds[1] > strokeBounds[3] + hitRadius
    ) {
      continue;
    }

    for (let p = 0; p < points.length; p += sampleStep) {
      const pt: Point2D = [points[p][0], points[p][1]];
      if (elementRegistry.hitTest(el, pt, hitRadius)) {
        targets.add(el.id);
        break;
      }
      if (p + 1 < points.length) {
        const mid: Point2D = [
          (points[p][0] + points[p + 1][0]) / 2,
          (points[p][1] + points[p + 1][1]) / 2,
        ];
        if (elementRegistry.hitTest(el, mid, hitRadius)) {
          targets.add(el.id);
          break;
        }
      }
    }
  }

  return targets;
}
