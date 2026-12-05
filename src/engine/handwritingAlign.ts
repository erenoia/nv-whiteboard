import { computeStrokeBounds } from './elements/strokeElement';
import { clamp, quantizeCoord } from './math';
import type { PointTuple, StrokeElement } from './types';

interface StrokeMetrics {
  stroke: StrokeElement;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

interface StrokeGroup {
  id: string;
  strokes: StrokeMetrics[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  isFlatRule: boolean;
}

function measureStroke(stroke: StrokeElement): StrokeMetrics | null {
  if (stroke.points.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const [x, y] of stroke.points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  const width = Math.max(0.5, maxX - minX);
  const height = Math.max(0.5, maxY - minY);
  return {
    stroke,
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

function makeGroup(strokes: StrokeMetrics[]): StrokeGroup {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const s of strokes) {
    if (s.minX < minX) minX = s.minX;
    if (s.minY < minY) minY = s.minY;
    if (s.maxX > maxX) maxX = s.maxX;
    if (s.maxY > maxY) maxY = s.maxY;
  }

  const width = Math.max(0.5, maxX - minX);
  const height = Math.max(0.5, maxY - minY);
  return {
    id: strokes[0].stroke.id,
    strokes,
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    isFlatRule: height <= 12 && width >= height * 3.5,
  };
}

function medianNumber(values: readonly number[], percentile = 0.5): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = clamp(Math.floor((sorted.length - 1) * percentile), 0, sorted.length - 1);
  return sorted[idx];
}

function weightedMedian(items: readonly { value: number; weight: number }[]): number {
  if (items.length === 0) return 0;
  const sorted = [...items].sort((a, b) => a.value - b.value);
  let totalWeight = 0;
  for (const item of sorted) totalWeight += Math.max(1, item.weight);
  const half = totalWeight / 2;
  let acc = 0;
  for (const item of sorted) {
    acc += Math.max(1, item.weight);
    if (acc >= half) return item.value;
  }
  return sorted[sorted.length - 1].value;
}

/**
 * Estimates gentle baseline slope across wide multi-letter single strokes using
 * horizontal column midpoints. Returns 0 unless there is a clear, steady tilt.
 */
function estimateWideStrokeTiltRad(stroke: StrokeElement, width: number, height: number): number {
  if (width < Math.max(64, height * 2.1) || stroke.points.length < 10) return 0;

  let minX = Infinity;
  let maxX = -Infinity;
  for (const [x] of stroke.points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
  }
  const spanX = maxX - minX;
  if (spanX < 64) return 0;

  const binCount = 8;
  const binYs: number[][] = Array.from({ length: binCount }, () => []);
  for (const [x, y] of stroke.points) {
    const bin = Math.min(binCount - 1, Math.floor(((x - minX) / spanX) * binCount));
    binYs[bin].push(y);
  }

  const samples: { x: number; y: number }[] = [];
  for (let i = 0; i < binCount; i++) {
    if (binYs[i].length === 0) continue;
    const binX = minX + ((i + 0.5) / binCount) * spanX;
    samples.push({ x: binX, y: medianNumber(binYs[i], 0.5) });
  }
  if (samples.length < 4) return 0;

  let sumX = 0;
  let sumY = 0;
  for (const p of samples) {
    sumX += p.x;
    sumY += p.y;
  }
  const meanX = sumX / samples.length;
  const meanY = sumY / samples.length;

  let num = 0;
  let den = 0;
  let totY = 0;
  for (const p of samples) {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    num += dx * dy;
    den += dx * dx;
    totY += dy * dy;
  }
  if (den < 1 || totY < 1) return 0;

  const slope = num / den;
  const r2 = (num * num) / (den * totY);
  if (r2 < 0.45) return 0;

  const angleRad = Math.atan(slope);
  if (Math.abs(angleRad) < 0.035) return 0;
  // Rotating by -angleRad flattens a positive (downhill) slope cleanly in screen coords
  return clamp(-angleRad * 0.85, -0.18, 0.18);
}

function shouldMergeStrokes(a: StrokeMetrics, b: StrokeMetrics): boolean {
  const minW = Math.min(a.width, b.width);
  const maxW = Math.max(a.width, b.width);
  const minH = Math.min(a.height, b.height);

  // Guard against ultra-wide underlines gluing separate letters into one group
  if (maxW > Math.max(160, minW * 4.5) && minH <= 14) {
    return false;
  }

  const tol = 3;
  const overlapX = Math.min(a.maxX, b.maxX) + tol - Math.max(a.minX, b.minX);
  const overlapY = Math.min(a.maxY, b.maxY) + tol - Math.max(a.minY, b.minY);

  if (overlapX >= Math.max(2, minW * 0.2) && overlapY >= Math.max(2, minH * 0.18)) {
    return true;
  }

  // Group short stacked horizontal bars like '=' without merging stacked lines of writing
  if (a.height <= 16 && b.height <= 16 && maxW <= minW * 2.5) {
    const xOverlapStrict = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
    const yGap = Math.max(0, Math.max(a.minY, b.minY) - Math.min(a.maxY, b.maxY));
    if (xOverlapStrict >= minW * 0.5 && yGap <= Math.max(20, maxW * 0.7)) {
      return true;
    }
  }

  return false;
}

function groupOverlappingStrokes(metrics: StrokeMetrics[]): StrokeGroup[] {
  const n = metrics.length;
  const parent = Array.from({ length: n }, (_, i) => i);

  const find = (i: number): number => {
    let curr = i;
    while (parent[curr] !== curr) {
      parent[curr] = parent[parent[curr]];
      curr = parent[curr];
    }
    return curr;
  };

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (shouldMergeStrokes(metrics[i], metrics[j])) {
        const ri = find(i);
        const rj = find(j);
        if (ri !== rj) parent[rj] = ri;
      }
    }
  }

  const clusters = new Map<number, StrokeMetrics[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const list = clusters.get(root) ?? [];
    list.push(metrics[i]);
    clusters.set(root, list);
  }

  return Array.from(clusters.values()).map(makeGroup);
}

function estimateLocalHeight(group: StrokeGroup, groups: readonly StrokeGroup[]): number {
  const peerHeights: number[] = [];
  for (const other of groups) {
    if (other.id === group.id || other.height < 12 || other.isFlatRule) continue;
    // Use min height in radius so a giant heading on another line cannot pull itself into range
    const bandRadius = Math.max(56, Math.min(group.height, other.height) * 3);
    const overlapY = Math.min(group.maxY, other.maxY) - Math.max(group.minY, other.minY);
    if (overlapY > 0 || Math.abs(group.cy - other.cy) <= bandRadius) {
      peerHeights.push(other.height);
    }
  }

  if (peerHeights.length > 0) {
    return Math.max(14, medianNumber(peerHeights, 0.6));
  }

  const fallbackHeights = groups
    .filter((g) => g.height >= 12 && !g.isFlatRule)
    .map((g) => g.height);
  return Math.max(14, medianNumber(fallbackHeights, 0.55));
}

function findParentForDot(
  dot: StrokeGroup,
  groups: readonly StrokeGroup[],
  localHeight: number
): StrokeGroup | null {
  if (dot.isFlatRule || dot.height > 26 || dot.width > 32) return null;
  if (dot.height >= localHeight * 0.42 || dot.width >= localHeight * 0.55) return null;

  let bestParent: StrokeGroup | null = null;
  let bestScore = Infinity;

  for (const candidate of groups) {
    if (candidate.id === dot.id) continue;
    if (candidate.height < dot.height * 1.45 && candidate.width < dot.width * 1.6) continue;
    if (candidate.height < 14 && candidate.width < 18) continue;

    const xGap =
      dot.maxX < candidate.minX
        ? candidate.minX - dot.maxX
        : dot.minX > candidate.maxX
          ? dot.minX - candidate.maxX
          : 0;
    if (xGap > Math.max(12, localHeight * 0.45)) continue;

    const yGap =
      dot.maxY < candidate.minY
        ? candidate.minY - dot.maxY
        : dot.minY > candidate.maxY
          ? dot.minY - candidate.maxY
          : 0;
    if (yGap > Math.max(24, localHeight * 0.9)) continue;

    // Require dot/diacritic to sit above, below, or inside the parent rather than beside it on the baseline
    const isAbove = dot.maxY <= candidate.minY + candidate.height * 0.45;
    const isBelow = dot.minY >= candidate.maxY - candidate.height * 0.45;
    const isInside = dot.minY >= candidate.minY && dot.maxY <= candidate.maxY && dot.height <= 14;
    if (!isAbove && !isBelow && !isInside) continue;

    const score = xGap * 2 + yGap + Math.abs(dot.cx - candidate.cx) * 0.25;
    if (score < bestScore) {
      bestScore = score;
      bestParent = candidate;
    }
  }

  return bestParent;
}

function transformStrokeRigid(
  stroke: StrokeElement,
  dx: number,
  dy: number,
  pivotX: number,
  pivotY: number,
  rotRad: number
): StrokeElement {
  const hasRot = Math.abs(rotRad) > 1e-4;
  const cos = hasRot ? Math.cos(rotRad) : 1;
  const sin = hasRot ? Math.sin(rotRad) : 0;

  const nextPoints: PointTuple[] = stroke.points.map(([px, py, pr]) => {
    if (!hasRot) {
      return [quantizeCoord(px + dx), quantizeCoord(py + dy), pr];
    }
    const rx = px - pivotX;
    const ry = py - pivotY;
    const nx = quantizeCoord(pivotX + rx * cos - ry * sin + dx);
    const ny = quantizeCoord(pivotY + rx * sin + ry * cos + dy);
    return [nx, ny, pr];
  });

  return {
    ...stroke,
    points: nextPoints,
    bounds: computeStrokeBounds(nextPoints, stroke.size),
  };
}

interface LineBucket {
  groups: StrokeGroup[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  sumCy: number;
  baselineY: number;
  medianHeight: number;
}

function addGroupToLine(line: LineBucket, g: StrokeGroup): void {
  line.groups.push(g);
  line.minX = Math.min(line.minX, g.minX);
  line.maxX = Math.max(line.maxX, g.maxX);
  line.minY = Math.min(line.minY, g.minY);
  line.maxY = Math.max(line.maxY, g.maxY);
  line.sumCy += g.cy;

  const nonFlat = line.groups.filter((item) => !item.isFlatRule);
  const basis = nonFlat.length > 0 ? nonFlat : line.groups;
  line.medianHeight = Math.max(
    12,
    medianNumber(
      basis.map((item) => item.height),
      0.5
    )
  );
  line.baselineY = weightedMedian(
    basis.map((item) => ({ value: item.maxY, weight: Math.max(10, item.width) }))
  );
}

/**
 * Structure-preserving offline handwriting alignment:
 * 1. Groups overlapping / crossed strokes into rigid multi-stroke character components
 *    so letters like t, +, =, H, A, and multi-stroke Arabic forms never collapse.
 * 2. Attaches small dots/diacritics (using local height peers, immune to huge headings
 *    on other lines) rigidly to their parent character.
 * 3. Clusters character components into horizontal lines by X-aware vertical overlap.
 * 4. Levels each line rigidly to its weighted-median baseline (preserving descenders and
 *    underlines) and gently de-tilts single crooked cursive words via rigid rotation.
 */
export function alignHandwritingStrokes(
  strokes: readonly StrokeElement[]
): StrokeElement[] {
  if (strokes.length < 2) return [...strokes];

  const metrics = strokes
    .map(measureStroke)
    .filter((m): m is StrokeMetrics => m !== null);
  if (metrics.length < 2) return [...strokes];

  const groups = groupOverlappingStrokes(metrics);
  if (groups.length === 0) return [...strokes];

  const attachedDots = new Map<string, StrokeGroup[]>();
  const dotIds = new Set<string>();

  for (const g of groups) {
    const localHeight = estimateLocalHeight(g, groups);
    const parent = findParentForDot(g, groups, localHeight);
    if (parent) {
      dotIds.add(g.id);
      const list = attachedDots.get(parent.id) ?? [];
      list.push(g);
      attachedDots.set(parent.id, list);
    }
  }

  let mainGroups = groups.filter((g) => !dotIds.has(g.id));
  if (mainGroups.length === 0) {
    // Fallback if every single stroke was tiny: align all groups directly as main
    attachedDots.clear();
    dotIds.clear();
    mainGroups = groups;
  }

  // Cluster main groups into horizontal lines top-to-bottom
  const sortedByY = [...mainGroups].sort((a, b) => a.cy - b.cy);
  const lines: LineBucket[] = [];

  for (const g of sortedByY) {
    let bestLine: LineBucket | null = null;
    let bestScore = Infinity;

    for (const line of lines) {
      const lineSpanH = Math.max(12, line.maxY - line.minY);
      const lineCy = line.sumCy / line.groups.length;
      const overlapY = Math.min(g.maxY, line.maxY) - Math.max(g.minY, line.minY);
      const overlapX = Math.min(g.maxX, line.maxX) + 8 - Math.max(g.minX, line.minX);
      const minH = Math.min(g.height, lineSpanH);

      let matches = false;
      if (overlapX > 0) {
        // Vertically stacked strokes need strong Y overlap to share a line
        matches =
          overlapY >= Math.max(6, minH * 0.35) ||
          (Math.abs(g.maxY - line.baselineY) <= Math.max(12, line.medianHeight * 0.32) &&
            overlapY > 0);
      } else {
        // Horizontally adjacent words can drift slightly vertically and stay one line
        matches =
          overlapY > 0 ||
          Math.abs(g.maxY - line.baselineY) <=
            Math.max(14, Math.min(g.height, line.medianHeight) * 0.55) ||
          Math.abs(g.cy - lineCy) <=
            Math.max(16, Math.max(g.height, line.medianHeight) * 0.6);
      }

      if (matches) {
        const dist = Math.abs(g.maxY - line.baselineY);
        if (dist < bestScore) {
          bestScore = dist;
          bestLine = line;
        }
      }
    }

    if (bestLine) {
      addGroupToLine(bestLine, g);
    } else {
      const bucket: LineBucket = {
        groups: [],
        minX: g.minX,
        maxX: g.maxX,
        minY: g.minY,
        maxY: g.maxY,
        sumCy: g.cy,
        baselineY: g.maxY,
        medianHeight: Math.max(12, g.height),
      };
      addGroupToLine(bucket, g);
      lines.push(bucket);
    }
  }

  const updatedMap = new Map<string, StrokeElement>();

  for (const line of lines) {
    const nonFlat = line.groups.filter((g) => !g.isFlatRule);
    const basis = nonFlat.length > 0 ? nonFlat : line.groups;

    const lineBaselineY = weightedMedian(
      basis.map((g) => ({ value: g.maxY, weight: Math.max(10, g.width) }))
    );
    const lineMedianHeight = Math.max(
      14,
      medianNumber(
        basis.map((g) => g.height),
        0.5
      )
    );
    const lineBodyTopY = medianNumber(
      basis.map((g) => g.minY),
      0.5
    );

    for (const g of line.groups) {
      let rotRad = 0;
      if (g.strokes.length === 1 && !g.isFlatRule) {
        rotRad = estimateWideStrokeTiltRad(g.strokes[0].stroke, g.width, g.height);
      }

      let dy = (lineBaselineY - g.maxY) * 0.92;

      // Preserve underlines sitting underneath words rather than pulling them onto the baseline
      if (g.isFlatRule && nonFlat.length > 0 && g.minY >= lineBaselineY - 2) {
        dy = 0;
      } else if (
        !g.isFlatRule &&
        line.groups.length >= 3 &&
        g.maxY > lineBaselineY + Math.max(10, lineMedianHeight * 0.25) &&
        g.minY <= lineBaselineY - lineMedianHeight * 0.35
      ) {
        // Descender glyph whose upper bowl already aligns with the line: avoid launching it upward
        const topRoom = Math.max(0, g.minY - lineBodyTopY);
        dy = -Math.min(Math.abs(dy), topRoom * 0.6 + 3);
      }

      const pivotX = g.cx;
      const pivotY = g.maxY;

      for (const sm of g.strokes) {
        updatedMap.set(
          sm.stroke.id,
          transformStrokeRigid(sm.stroke, 0, dy, pivotX, pivotY, rotRad)
        );
      }

      const childDots = attachedDots.get(g.id);
      if (childDots) {
        for (const dotGroup of childDots) {
          for (const dotSm of dotGroup.strokes) {
            updatedMap.set(
              dotSm.stroke.id,
              transformStrokeRigid(dotSm.stroke, 0, dy, pivotX, pivotY, rotRad)
            );
          }
        }
      }
    }
  }

  return strokes.map((s) => updatedMap.get(s.id) ?? s);
}
