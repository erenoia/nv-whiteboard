import { computeShapeBounds } from './elements/shapeElement';
import { clamp, distToSegmentSq, quantizeCoord, simplifyPoints2D } from './math';
import type { Point2D, PointTuple, ShapeElement } from './types';

export interface ShapeRecognitionStyle {
  id: string;
  color: string;
  strokeWidth: number;
  opacity: number;
}

function resamplePoints(pts: readonly Point2D[], count: number): Point2D[] {
  if (pts.length === 0) return [];
  if (pts.length === 1) return Array.from({ length: count }, () => pts[0]);

  const cumLen = new Float64Array(pts.length);
  for (let i = 1; i < pts.length; i++) {
    cumLen[i] =
      cumLen[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  const totalLen = cumLen[pts.length - 1];
  if (totalLen < 1e-3) {
    return Array.from({ length: count }, () => pts[0]);
  }

  const out: Point2D[] = [pts[0]];
  let segIdx = 0;
  for (let k = 1; k < count - 1; k++) {
    const target = (k / (count - 1)) * totalLen;
    while (segIdx < pts.length - 2 && cumLen[segIdx + 1] < target) {
      segIdx++;
    }
    const segStart = cumLen[segIdx];
    const segEnd = cumLen[segIdx + 1];
    const denom = segEnd - segStart;
    const t = denom > 1e-6 ? (target - segStart) / denom : 0;
    out.push([
      pts[segIdx][0] + (pts[segIdx + 1][0] - pts[segIdx][0]) * t,
      pts[segIdx][1] + (pts[segIdx + 1][1] - pts[segIdx][1]) * t,
    ]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function getBounds2D(pts: readonly Point2D[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

function pathLength2D(pts: readonly Point2D[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return len;
}

function polygonArea(verts: readonly Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < verts.length; i++) {
    const [x1, y1] = verts[i];
    const [x2, y2] = verts[(i + 1) % verts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) * 0.5;
}

function mergeClosedPolygonVertices(verts: Point2D[], minEdgeLen: number): Point2D[] {
  const current = [...verts];
  let changed = true;

  while (changed && current.length > 3) {
    changed = false;

    // 1. Merge very short adjacent edges
    for (let i = 0; i < current.length; i++) {
      const nextIdx = (i + 1) % current.length;
      const d = Math.hypot(
        current[nextIdx][0] - current[i][0],
        current[nextIdx][1] - current[i][1]
      );
      if (d < minEdgeLen) {
        const mid: Point2D = [
          (current[i][0] + current[nextIdx][0]) / 2,
          (current[i][1] + current[nextIdx][1]) / 2,
        ];
        if (nextIdx === 0) {
          current[0] = mid;
          current.pop();
        } else {
          current.splice(i, 2, mid);
        }
        changed = true;
        break;
      }
    }
    if (changed) continue;

    // 2. Remove nearly collinear vertices (interior angle > 152 deg)
    for (let i = 0; i < current.length; i++) {
      const prev = current[(i - 1 + current.length) % current.length];
      const curr = current[i];
      const next = current[(i + 1) % current.length];
      const v1x = prev[0] - curr[0];
      const v1y = prev[1] - curr[1];
      const v2x = next[0] - curr[0];
      const v2y = next[1] - curr[1];
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 > 1e-4 && l2 > 1e-4) {
        const dot = clamp((v1x * v2x + v1y * v2y) / (l1 * l2), -1, 1);
        if (dot < -0.88) {
          current.splice(i, 1);
          changed = true;
          break;
        }
      }
    }
  }

  return current;
}

function trySnapAxisEndpoint(start: Point2D, end: Point2D): Point2D {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return end;
  const sinThreshold = Math.sin((3 * Math.PI) / 180);
  if (Math.abs(dy) / len <= sinThreshold) {
    return [end[0], start[1]];
  }
  if (Math.abs(dx) / len <= sinThreshold) {
    return [start[0], end[1]];
  }
  return end;
}

function buildLineOrArrowShape(
  kind: 'line' | 'arrow',
  p1: Point2D,
  p2: Point2D,
  style: ShapeRecognitionStyle
): ShapeElement {
  const snappedEnd = trySnapAxisEndpoint(p1, p2);
  const x1 = quantizeCoord(p1[0]);
  const y1 = quantizeCoord(p1[1]);
  const x2 = quantizeCoord(snappedEnd[0]);
  const y2 = quantizeCoord(snappedEnd[1]);
  const el: ShapeElement = {
    id: style.id,
    type: 'shape',
    shape: kind,
    x: x1,
    y: y1,
    x2,
    y2,
    width: quantizeCoord(Math.abs(x2 - x1)),
    height: quantizeCoord(Math.abs(y2 - y1)),
    strokeColor: style.color,
    strokeWidth: style.strokeWidth,
    ...(style.opacity < 1 ? { opacity: style.opacity } : {}),
    fromPen: true,
    bounds: [0, 0, 0, 0],
  };
  el.bounds = computeShapeBounds(el);
  return el;
}

/**
 * Lightweight, offline geometry recognizer for Hold-to-Snap Auto-Shapes.
 * Recognizes Straight Line, Arrow (single continuous stroke with barb tip),
 * Circle / Ellipse, Rectangle / Square, and Triangle with high-confidence thresholds.
 */
export function recognizePenShape(
  points: readonly PointTuple[],
  zoom: number,
  style: ShapeRecognitionStyle
): ShapeElement | null {
  if (points.length < 4) return null;

  const raw2D: Point2D[] = points.map((p) => [p[0], p[1]]);
  const totalLen = pathLength2D(raw2D);
  const { minX, minY, maxX, maxY, w, h } = getBounds2D(raw2D);
  const diag = Math.hypot(w, h);

  // Ignore tiny scribbles / punctuation / taps
  if (totalLen * zoom < 34 || diag * zoom < 22) {
    return null;
  }

  const start = raw2D[0];
  const end = raw2D[raw2D.length - 1];
  const startToEnd = Math.hypot(end[0] - start[0], end[1] - start[1]);

  // 1. Straight Line (open path with high straightness)
  if (startToEnd * zoom >= 28 && startToEnd / totalLen >= 0.91) {
    let maxDev = 0;
    for (let i = 1; i < raw2D.length - 1; i++) {
      const d = Math.sqrt(
        distToSegmentSq(raw2D[i][0], raw2D[i][1], start[0], start[1], end[0], end[1])
      );
      if (d > maxDev) maxDev = d;
    }
    if (maxDev / startToEnd <= 0.085 && maxDev * zoom <= 22) {
      return buildLineOrArrowShape('line', start, end, style);
    }
  }

  // 2. Single-Stroke Arrow (straight shaft ending in a quick barb/arrowhead hook)
  const samples = resamplePoints(raw2D, 64);
  if (startToEnd * zoom >= 22) {
    let bestTipIdx = -1;
    let bestTipDist = 0;
    for (let i = Math.floor(samples.length * 0.48); i < samples.length - 3; i++) {
      const d = Math.hypot(samples[i][0] - start[0], samples[i][1] - start[1]);
      if (d > bestTipDist) {
        bestTipDist = d;
        bestTipIdx = i;
      }
    }

    if (bestTipIdx >= 20 && bestTipDist * zoom >= 30) {
      const tip = samples[bestTipIdx];
      const shaftPts = samples.slice(0, bestTipIdx + 1);
      const shaftPathLen = pathLength2D(shaftPts);
      const shaftDirect = bestTipDist;

      let shaftMaxDev = 0;
      for (let i = 1; i < shaftPts.length - 1; i++) {
        const d = Math.sqrt(
          distToSegmentSq(
            shaftPts[i][0],
            shaftPts[i][1],
            start[0],
            start[1],
            tip[0],
            tip[1]
          )
        );
        if (d > shaftMaxDev) shaftMaxDev = d;
      }

      const tailPts = samples.slice(bestTipIdx);
      const tailLen = pathLength2D(tailPts);
      const ux = (tip[0] - start[0]) / shaftDirect;
      const uy = (tip[1] - start[1]) / shaftDirect;

      let maxBarbReach = 0;
      let hasBackwardBarb = false;
      let hasLateralWing = false;
      for (let i = 1; i < tailPts.length; i++) {
        const dx = tailPts[i][0] - tip[0];
        const dy = tailPts[i][1] - tip[1];
        const distFromTip = Math.hypot(dx, dy);
        if (distFromTip > maxBarbReach) maxBarbReach = distFromTip;
        const projAlong = dx * ux + dy * uy;
        const projPerp = Math.abs(dx * -uy + dy * ux);
        if (projAlong <= -0.05 * shaftDirect) hasBackwardBarb = true;
        if (projPerp >= 0.04 * shaftDirect) hasLateralWing = true;
      }

      if (
        shaftDirect / shaftPathLen >= 0.9 &&
        shaftMaxDev / shaftDirect <= 0.095 &&
        tailLen >= 0.08 * shaftDirect &&
        tailLen <= 0.78 * shaftDirect &&
        maxBarbReach <= 0.42 * shaftDirect &&
        startToEnd >= 0.45 * shaftDirect &&
        hasBackwardBarb &&
        hasLateralWing
      ) {
        return buildLineOrArrowShape('arrow', start, tip, style);
      }
    }
  }

  // 3. Closed shapes: Circle/Ellipse, Triangle, Rectangle/Square
  const closeThreshold = Math.max(40 / zoom, 0.38 * diag);
  if (startToEnd > closeThreshold || totalLen < 2.2 * diag || w * zoom < 18 || h * zoom < 18) {
    return null;
  }

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = Math.max(1, w / 2);
  const ry = Math.max(1, h / 2);

  // Evaluate Circle / Ellipse fit
  let radErrSum = 0;
  let maxRadErr = 0;
  let octantMask = 0;
  for (let i = 0; i < samples.length; i++) {
    const dx = samples[i][0] - cx;
    const dy = samples[i][1] - cy;
    const r = Math.hypot(dx / rx, dy / ry);
    const err = Math.abs(r - 1);
    radErrSum += err;
    if (err > maxRadErr) maxRadErr = err;

    const ang = Math.atan2(dy, dx);
    const oct = Math.floor((((ang + Math.PI) / (2 * Math.PI)) * 8)) & 7;
    octantMask |= 1 << oct;
  }
  const meanRadErr = radErrSum / samples.length;
  let coveredOctants = 0;
  for (let b = 0; b < 8; b++) {
    if (octantMask & (1 << b)) coveredOctants++;
  }
  const ellipseOk = coveredOctants >= 7 && meanRadErr <= 0.115 && maxRadErr <= 0.28;

  // Evaluate Box (Rectangle / Square) fit against [minX, minY, maxX, maxY]
  let boxDistSum = 0;
  let boxDistMax = 0;
  for (let i = 0; i < samples.length; i++) {
    const [px, py] = samples[i];
    const dSq = Math.min(
      distToSegmentSq(px, py, minX, minY, maxX, minY),
      distToSegmentSq(px, py, maxX, minY, maxX, maxY),
      distToSegmentSq(px, py, maxX, maxY, minX, maxY),
      distToSegmentSq(px, py, minX, maxY, minX, minY)
    );
    const d = Math.sqrt(dSq);
    boxDistSum += d;
    if (d > boxDistMax) boxDistMax = d;
  }
  const meanBoxErr = boxDistSum / samples.length / diag;
  const maxBoxErr = boxDistMax / diag;

  // Polygon simplification for corner-count discrimination (Triangle vs Rectangle)
  const closedRing: Point2D[] = [...samples, samples[0]];
  const rdpTol = clamp(totalLen * 0.032, 4 / zoom, 16 / zoom);
  const simplified = simplifyPoints2D(closedRing, rdpTol);
  if (simplified.length > 1) {
    simplified.pop();
  }
  const polyVerts = mergeClosedPolygonVertices(simplified, totalLen * 0.11);

  let rectCandidate = false;
  if (polyVerts.length === 4 && meanBoxErr <= 0.058 && maxBoxErr <= 0.145) {
    let anglesOk = true;
    for (let i = 0; i < 4; i++) {
      const prev = polyVerts[(i + 3) % 4];
      const curr = polyVerts[i];
      const next = polyVerts[(i + 1) % 4];
      const v1x = prev[0] - curr[0];
      const v1y = prev[1] - curr[1];
      const v2x = next[0] - curr[0];
      const v2y = next[1] - curr[1];
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 < 1e-3 || l2 < 1e-3) {
        anglesOk = false;
        break;
      }
      const deg = (Math.acos(clamp((v1x * v2x + v1y * v2y) / (l1 * l2), -1, 1)) * 180) / Math.PI;
      if (deg < 56 || deg > 124) {
        anglesOk = false;
        break;
      }
    }
    rectCandidate = anglesOk;
  }

  let triErr = Infinity;
  let triCandidate = false;
  if (polyVerts.length === 3) {
    const area = polygonArea(polyVerts);
    if (area >= 0.14 * w * h) {
      let triSum = 0;
      let triMax = 0;
      const [a, b, c] = polyVerts;
      for (let i = 0; i < samples.length; i++) {
        const [px, py] = samples[i];
        const dSq = Math.min(
          distToSegmentSq(px, py, a[0], a[1], b[0], b[1]),
          distToSegmentSq(px, py, b[0], b[1], c[0], c[1]),
          distToSegmentSq(px, py, c[0], c[1], a[0], a[1])
        );
        const d = Math.sqrt(dSq);
        triSum += d;
        if (d > triMax) triMax = d;
      }
      triErr = triSum / samples.length / diag;
      if (triErr <= 0.056 && triMax / diag <= 0.145) {
        triCandidate = true;
      }
    }
  }

  // Decide highest-confidence shape
  if (triCandidate && (!rectCandidate || triErr <= meanBoxErr)) {
    const verts = polyVerts.map(([vx, vy]): Point2D => [
      quantizeCoord(vx),
      quantizeCoord(vy),
    ]) as [Point2D, Point2D, Point2D];
    const tb = getBounds2D(verts);
    const el: ShapeElement = {
      id: style.id,
      type: 'shape',
      shape: 'triangle',
      x: quantizeCoord(tb.minX),
      y: quantizeCoord(tb.minY),
      width: quantizeCoord(Math.max(12, tb.w)),
      height: quantizeCoord(Math.max(12, tb.h)),
      vertices: verts,
      strokeColor: style.color,
      strokeWidth: style.strokeWidth,
      ...(style.opacity < 1 ? { opacity: style.opacity } : {}),
      fillEnabled: false,
      fromPen: true,
      bounds: [0, 0, 0, 0],
    };
    el.bounds = computeShapeBounds(el);
    return el;
  }

  if (rectCandidate && (!ellipseOk || meanBoxErr < meanRadErr * 0.85)) {
    const isSquare = Math.min(w, h) / Math.max(w, h) >= 0.86;
    const finalW = quantizeCoord(isSquare ? (w + h) / 2 : w);
    const finalH = quantizeCoord(isSquare ? finalW : h);
    const el: ShapeElement = {
      id: style.id,
      type: 'shape',
      shape: 'rect',
      x: quantizeCoord(cx - finalW / 2),
      y: quantizeCoord(cy - finalH / 2),
      width: finalW,
      height: finalH,
      strokeColor: style.color,
      strokeWidth: style.strokeWidth,
      ...(style.opacity < 1 ? { opacity: style.opacity } : {}),
      fillEnabled: false,
      fromPen: true,
      bounds: [0, 0, 0, 0],
    };
    el.bounds = computeShapeBounds(el);
    return el;
  }

  if (ellipseOk) {
    const isCircle = Math.min(w, h) / Math.max(w, h) >= 0.84;
    const finalW = quantizeCoord(isCircle ? (w + h) / 2 : w);
    const finalH = quantizeCoord(isCircle ? finalW : h);
    const el: ShapeElement = {
      id: style.id,
      type: 'shape',
      shape: 'ellipse',
      x: quantizeCoord(cx - finalW / 2),
      y: quantizeCoord(cy - finalH / 2),
      width: finalW,
      height: finalH,
      strokeColor: style.color,
      strokeWidth: style.strokeWidth,
      ...(style.opacity < 1 ? { opacity: style.opacity } : {}),
      fillEnabled: false,
      fromPen: true,
      bounds: [0, 0, 0, 0],
    };
    el.bounds = computeShapeBounds(el);
    return el;
  }

  return null;
}
