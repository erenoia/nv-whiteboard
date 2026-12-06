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

function shouldMergeStrokes(a: StrokeMetrics, b: StrokeMetrics): boolean {
  const minW = Math.min(a.width, b.width);
  const maxW = Math.max(a.width, b.width);
  const minH = Math.min(a.height, b.height);
  const maxH = Math.max(a.height, b.height);

  // Never let wide underlines or horizontal dividers weld adjacent characters together
  if (maxW > Math.max(140, minW * 4) && minH <= 14) {
    return false;
  }

  // Guard against welding two vertically stacked lines whose ascenders/descenders barely touch
  const combinedH = Math.max(a.maxY, b.maxY) - Math.min(a.minY, b.minY);
  if (combinedH > Math.max(16, maxH * 1.42)) {
    return false;
  }

  const tol = 1.5;
  const overlapX = Math.min(a.maxX, b.maxX) + tol - Math.max(a.minX, b.minX);
  const overlapY = Math.min(a.maxY, b.maxY) + tol - Math.max(a.minY, b.minY);

  if (overlapX >= Math.max(2, minW * 0.3) && overlapY >= Math.max(2, minH * 0.25)) {
    return true;
  }

  // Merge paired equal bars ('=') without merging adjacent lines of writing
  if (a.height <= 12 && b.height <= 12 && maxW <= minW * 1.75) {
    const xOverlapStrict = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
    const yGap = Math.max(0, Math.max(a.minY, b.minY) - Math.min(a.maxY, b.maxY));
    if (
      xOverlapStrict >= minW * 0.55 &&
      Math.abs(a.cx - b.cx) <= maxW * 0.35 &&
      yGap <= 16
    ) {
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
    return Math.max(14, medianNumber(peerHeights, 0.55));
  }

  const fallbackHeights = groups
    .filter((g) => g.height >= 12 && !g.isFlatRule)
    .map((g) => g.height);
  return Math.max(14, medianNumber(fallbackHeights, 0.5));
}

function findParentForDot(
  dot: StrokeGroup,
  groups: readonly StrokeGroup[],
  localHeight: number
): StrokeGroup | null {
  if (dot.isFlatRule || dot.height > 18 || dot.width > 18) return null;
  if (dot.height >= localHeight * 0.36 || dot.width >= localHeight * 0.42) return null;

  let bestParent: StrokeGroup | null = null;
  let bestScore = Infinity;

  for (const candidate of groups) {
    if (candidate.id === dot.id) continue;
    if (Math.max(candidate.height, candidate.width) < Math.max(dot.height, dot.width) * 1.8) {
      continue;
    }

    // Require dot center X to fall cleanly inside (or within 6px of) parent letter X-span
    if (dot.cx < candidate.minX - 6 || dot.cx > candidate.maxX + 6) continue;

    const yGap =
      dot.maxY < candidate.minY
        ? candidate.minY - dot.maxY
        : dot.minY > candidate.maxY
          ? dot.minY - candidate.maxY
          : 0;
    if (yGap > Math.max(18, localHeight * 0.65)) continue;

    // Require dot/diacritic to sit above, below, or nested inside the parent letter
    const isAbove = dot.maxY <= candidate.minY + candidate.height * 0.4;
    const isBelow = dot.minY >= candidate.maxY - candidate.height * 0.4;
    const isInside = dot.minY >= candidate.minY && dot.maxY <= candidate.maxY && dot.height <= 12;
    if (!isAbove && !isBelow && !isInside) continue;

    const score = yGap + Math.abs(dot.cx - candidate.cx) * 0.35;
    if (score < bestScore) {
      bestScore = score;
      bestParent = candidate;
    }
  }

  return bestParent;
}

function translateStroke(stroke: StrokeElement, dy: number): StrokeElement {
  if (Math.abs(dy) < 0.05) return stroke;
  const nextPoints: PointTuple[] = stroke.points.map(([px, py, pr]) => [
    px,
    quantizeCoord(py + dy),
    pr,
  ]);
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
  coreTopY: number;
  coreBottomY: number;
  medianCy: number;
  baselineY: number;
  medianHeight: number;
}

function addGroupToLine(line: LineBucket, g: StrokeGroup): void {
  line.groups.push(g);
  line.minX = Math.min(line.minX, g.minX);
  line.maxX = Math.max(line.maxX, g.maxX);

  const nonFlat = line.groups.filter((item) => !item.isFlatRule);
  const basis = nonFlat.length > 0 ? nonFlat : line.groups;
  line.medianHeight = Math.max(
    12,
    medianNumber(
      basis.map((item) => item.height),
      0.5
    )
  );
  line.coreTopY = medianNumber(
    basis.map((item) => item.minY),
    0.5
  );
  line.coreBottomY = medianNumber(
    basis.map((item) => item.maxY),
    0.5
  );
  line.medianCy = medianNumber(
    basis.map((item) => item.cy),
    0.5
  );
  line.baselineY = weightedMedian(
    basis.map((item) => ({ value: item.maxY, weight: Math.max(10, item.width) }))
  );
}

/**
 * Structure-preserving, strictly idempotent offline handwriting baseline alignment:
 * 1. Groups strictly overlapping/crossed multi-stroke glyphs cleanly without bridging lines.
 * 2. Attaches genuine dots/diacritics (never short real words) rigidly to their parent glyph.
 * 3. Segments dense multi-line writing using core-median bands rather than growing bounds,
 *    preventing distinct lines from swallowing one another.
 * 4. Translates each glyph component cleanly onto its line's weighted-median baseline with
 *    zero shape-warping rotation, making repeat clicks 100% stable and idempotent.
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
    attachedDots.clear();
    dotIds.clear();
    mainGroups = groups;
  }

  // Cluster main groups into horizontal lines using core-median bands (immune to tail drift)
  const sortedByCy = [...mainGroups].sort((a, b) => a.cy - b.cy);
  const lines: LineBucket[] = [];

  for (const g of sortedByCy) {
    let bestLine: LineBucket | null = null;
    let bestScore = Infinity;

    for (const line of lines) {
      const coreSpanH = Math.max(12, line.coreBottomY - line.coreTopY);
      const overlapCoreY =
        Math.min(g.maxY, line.coreBottomY) - Math.max(g.minY, line.coreTopY);
      const overlapX = Math.min(g.maxX, line.maxX) + 6 - Math.max(g.minX, line.minX);
      const minH = Math.min(g.height, coreSpanH);

      let matches: boolean;
      if (overlapX > 0) {
        // Vertically stacked strokes need clear core Y-band or baseline overlap to share one line
        matches =
          overlapCoreY >= Math.max(6, minH * 0.45) &&
          Math.abs(g.cy - line.medianCy) <= Math.max(18, line.medianHeight * 0.68);
      } else {
        // Side-by-side words/glyphs stay on the same line within modest baseline/center drift
        matches =
          overlapCoreY >= Math.max(4, minH * 0.25) ||
          Math.abs(g.maxY - line.baselineY) <=
            Math.max(14, Math.min(g.height, line.medianHeight) * 0.5) ||
          Math.abs(g.cy - line.medianCy) <=
            Math.max(16, Math.min(g.height, line.medianHeight) * 0.58);
      }

      if (matches) {
        const dist = Math.abs(g.cy - line.medianCy) + Math.abs(g.maxY - line.baselineY);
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
        coreTopY: g.minY,
        coreBottomY: g.maxY,
        medianCy: g.cy,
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

    const lineBaselineY = quantizeCoord(
      weightedMedian(
        basis.map((g) => ({ value: g.maxY, weight: Math.max(10, g.width) }))
      )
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

    // Prevent runaway shifts across unrelated heights
    const maxShift = Math.max(28, lineMedianHeight * 0.85);

    for (const g of line.groups) {
      let dy = clamp(lineBaselineY - g.maxY, -maxShift, maxShift);

      // Keep underlines below text untouched
      if (g.isFlatRule && nonFlat.length > 0 && g.minY >= lineBaselineY - 2) {
        dy = 0;
      } else if (
        !g.isFlatRule &&
        line.groups.length >= 3 &&
        g.maxY > lineBaselineY + Math.max(10, lineMedianHeight * 0.3) &&
        g.minY <= lineBodyTopY + lineMedianHeight * 0.25 &&
        g.minY <= lineBaselineY - lineMedianHeight * 0.35
      ) {
        // Preserve descenders whose upper body is already aligned with the line
        dy = 0;
      }

      if (Math.abs(dy) < 0.25) {
        dy = 0;
      } else {
        dy = quantizeCoord(dy);
      }

      for (const sm of g.strokes) {
        updatedMap.set(sm.stroke.id, translateStroke(sm.stroke, dy));
      }

      const childDots = attachedDots.get(g.id);
      if (childDots) {
        for (const dotGroup of childDots) {
          for (const dotSm of dotGroup.strokes) {
            updatedMap.set(dotSm.stroke.id, translateStroke(dotSm.stroke, dy));
          }
        }
      }
    }
  }

  return strokes.map((s) => updatedMap.get(s.id) ?? s);
}
