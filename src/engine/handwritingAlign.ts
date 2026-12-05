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
  slantRad: number;
  isDot: boolean;
}

function measureStroke(stroke: StrokeElement): StrokeMetrics {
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
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  // Estimate slant from top-half centroid relative to bottom-half centroid
  let topSumX = 0;
  let topSumY = 0;
  let topCount = 0;
  let botSumX = 0;
  let botSumY = 0;
  let botCount = 0;

  for (const [x, y] of stroke.points) {
    if (y <= cy) {
      topSumX += x;
      topSumY += y;
      topCount++;
    } else {
      botSumX += x;
      botSumY += y;
      botCount++;
    }
  }

  let slantRad = 0;
  if (topCount > 0 && botCount > 0 && height >= 8) {
    const dx = topSumX / topCount - botSumX / botCount;
    const dy = botSumY / botCount - topSumY / topCount;
    if (dy > 2) {
      slantRad = clamp(Math.atan2(dx, dy), -0.45, 0.45);
    }
  }

  return {
    stroke,
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    cx,
    cy,
    slantRad,
    isDot: false,
  };
}

function transformStrokePoints(
  stroke: StrokeElement,
  dx: number,
  dy: number,
  pivotX: number,
  pivotY: number,
  rotRad: number
): StrokeElement {
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);
  const nextPoints: PointTuple[] = stroke.points.map(([px, py, pr]) => {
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

/**
 * Lightweight offline handwriting mean-slant & baseline alignment:
 * 1. Separates small diacritic/dot strokes (Arabic dots, i/j dots) from main letter strokes.
 * 2. Clusters main strokes into horizontal lines and words by bounding-box proximity.
 * 3. Computes each word's weighted mean slant angle (preserving natural handwriting slant)
 *    and line baseline, gently straightening jitter toward the mean.
 * 4. Moves diacritic/dot strokes rigidly with their closest parent letter stroke.
 */
export function alignHandwritingStrokes(
  strokes: readonly StrokeElement[]
): StrokeElement[] {
  if (strokes.length < 2) return [...strokes];

  const metrics = strokes.map(measureStroke);

  // Estimate median height from upper-half heights so dots don't drag down median
  const sortedHeights = [...metrics].map((m) => m.height).sort((a, b) => a - b);
  const refIdx = Math.min(
    sortedHeights.length - 1,
    Math.floor(sortedHeights.length * 0.6)
  );
  const medianMainHeight = Math.max(12, sortedHeights[refIdx]);

  for (const m of metrics) {
    m.isDot =
      m.height < medianMainHeight * 0.38 && m.width < medianMainHeight * 0.5;
  }

  const mainStrokes = metrics.filter((m) => !m.isDot);
  const dotStrokes = metrics.filter((m) => m.isDot);
  if (mainStrokes.length < 2) return [...strokes];

  // Attach each dot/diacritic stroke to its closest main stroke
  const attachedDots = new Map<string, StrokeMetrics[]>();
  for (const dot of dotStrokes) {
    let bestMain = mainStrokes[0];
    let bestDist = Infinity;
    for (const main of mainStrokes) {
      const xGap =
        dot.cx < main.minX
          ? main.minX - dot.cx
          : dot.cx > main.maxX
            ? dot.cx - main.maxX
            : 0;
      const yDist = Math.abs(dot.cy - main.cy);
      const score = xGap * 1.5 + yDist * 0.8;
      if (score < bestDist) {
        bestDist = score;
        bestMain = main;
      }
    }
    const list = attachedDots.get(bestMain.stroke.id) ?? [];
    list.push(dot);
    attachedDots.set(bestMain.stroke.id, list);
  }

  // 1. Cluster main strokes into horizontal lines
  const sortedByY = [...mainStrokes].sort((a, b) => a.cy - b.cy);
  const lines: StrokeMetrics[][] = [];
  const lineThresholdY = Math.max(medianMainHeight * 0.65, 18);

  for (const item of sortedByY) {
    let placed = false;
    for (const line of lines) {
      const avgCy =
        line.reduce((acc, s) => acc + s.cy, 0) / Math.max(1, line.length);
      if (Math.abs(item.cy - avgCy) <= lineThresholdY) {
        line.push(item);
        placed = true;
        break;
      }
    }
    if (!placed) {
      lines.push([item]);
    }
  }

  const updatedMap = new Map<string, StrokeElement>();
  const wordGapMax = Math.max(medianMainHeight * 0.85, 22);

  for (const line of lines) {
    line.sort((a, b) => a.minX - b.minX);

    // Line mean baseline (using weighted bottomY of regular-height strokes)
    let baselineSum = 0;
    let baselineWeight = 0;
    for (const s of line) {
      const w = Math.max(1, s.width);
      baselineSum += s.maxY * w;
      baselineWeight += w;
    }
    const lineBaselineY = baselineSum / Math.max(1, baselineWeight);

    // 2. Split line into word clusters by horizontal bounding-box proximity
    const words: StrokeMetrics[][] = [];
    for (const s of line) {
      const currWord = words[words.length - 1];
      if (!currWord) {
        words.push([s]);
        continue;
      }
      const prevMaxX = currWord.reduce((mx, item) => Math.max(mx, item.maxX), -Infinity);
      if (s.minX - prevMaxX <= wordGapMax) {
        currWord.push(s);
      } else {
        words.push([s]);
      }
    }

    // 3. For each word cluster, compute mean slant and gently align strokes
    for (const word of words) {
      let slantSum = 0;
      let slantWeight = 0;
      for (const s of word) {
        if (s.height >= medianMainHeight * 0.45) {
          const weight = s.height;
          slantSum += s.slantRad * weight;
          slantWeight += weight;
        }
      }
      const meanSlantRad = slantWeight > 0 ? slantSum / slantWeight : 0;

      for (const s of word) {
        const dy = (lineBaselineY - s.maxY) * 0.72;
        const rawRot =
          s.height >= medianMainHeight * 0.45 ? (s.slantRad - meanSlantRad) * 0.55 : 0;
        const rotRad = clamp(rawRot, -0.22, 0.22);
        const pivotX = s.cx;
        const pivotY = s.maxY;

        updatedMap.set(
          s.stroke.id,
          transformStrokePoints(s.stroke, 0, dy, pivotX, pivotY, rotRad)
        );

        const dots = attachedDots.get(s.stroke.id);
        if (dots) {
          for (const dot of dots) {
            updatedMap.set(
              dot.stroke.id,
              transformStrokePoints(dot.stroke, 0, dy, pivotX, pivotY, rotRad)
            );
          }
        }
      }
    }
  }

  return strokes.map((s) => updatedMap.get(s.id) ?? s);
}
