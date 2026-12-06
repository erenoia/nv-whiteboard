import { BoundedLRUCache, registerEngineCacheClear } from '../cache';
import {
  clamp,
  computePointsBounds,
  pointInBounds,
  quantizeCoord,
} from '../math';
import type { ElementHandler, RenderContext } from '../registry';
import {
  HIGHLIGHTER_PASS_ALPHA,
  type Bounds,
  type HighlighterElement,
  type Point2D,
  type TransformSpec,
} from '../types';

const passPathsCache = new BoundedLRUCache<HighlighterElement, Path2D[]>(400);
registerEngineCacheClear(() => passPathsCache.clear());

export function getHighlighterNibDimensions(size: number): { width: number; height: number } {
  return {
    width: Math.max(4, size * 0.22),
    height: size,
  };
}

export function computeHighlighterBounds(
  passes: readonly (readonly Point2D[])[],
  size: number
): Bounds {
  const flat: Point2D[] = [];
  for (let i = 0; i < passes.length; i++) {
    const pass = passes[i];
    for (let j = 0; j < pass.length; j++) {
      flat.push(pass[j]);
    }
  }
  return computePointsBounds(flat, Math.max(4, size * 0.75));
}

function addSweptNibSegment(
  path: Path2D,
  a: Point2D,
  b: Point2D,
  hw: number,
  hh: number
): void {
  let p0 = a;
  let p1 = b;
  if (p1[0] < p0[0] || (p1[0] === p0[0] && p1[1] < p0[1])) {
    p0 = b;
    p1 = a;
  }

  const ax = p0[0];
  const ay = p0[1];
  const bx = p1[0];
  const by = p1[1];

  if (by >= ay) {
    path.moveTo(ax - hw, ay - hh);
    path.lineTo(ax + hw, ay - hh);
    path.lineTo(bx + hw, by - hh);
    path.lineTo(bx + hw, by + hh);
    path.lineTo(bx - hw, by + hh);
    path.lineTo(ax - hw, ay + hh);
    path.closePath();
  } else {
    path.moveTo(ax - hw, ay + hh);
    path.lineTo(ax - hw, ay - hh);
    path.lineTo(bx - hw, by - hh);
    path.lineTo(bx + hw, by - hh);
    path.lineTo(bx + hw, by + hh);
    path.lineTo(ax + hw, ay + hh);
    path.closePath();
  }
}

/**
 * Draws a single upright rectangular chisel-nib segment (or dot when a === b)
 * solidly at alpha = 1.0 onto an offscreen sub-pass canvas for O(1) incremental drawing.
 */
export function drawHighlighterNibSegment(
  ctx: CanvasRenderingContext2D,
  a: Point2D,
  b: Point2D | null,
  size: number,
  color: string
): void {
  const { width, height } = getHighlighterNibDimensions(size);
  const hw = width / 2;
  const hh = height / 2;

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;

  if (!b || (a[0] === b[0] && a[1] === b[1])) {
    ctx.fillRect(a[0] - hw, a[1] - hh, width, height);
    ctx.restore();
    return;
  }

  const path = new Path2D();
  addSweptNibSegment(path, a, b, hw, hh);
  ctx.fill(path, 'nonzero');
  ctx.restore();
}

export function buildHighlighterPassPaths(
  element: HighlighterElement,
  skipCache = false
): Path2D[] {
  if (!skipCache) {
    const cached = passPathsCache.get(element);
    if (cached) return cached;
  }

  const { width, height } = getHighlighterNibDimensions(element.size);
  const hw = width / 2;
  const hh = height / 2;

  const built = element.passes.map((pass) => {
    const path = new Path2D();
    if (pass.length === 0) return path;
    if (pass.length === 1) {
      path.rect(pass[0][0] - hw, pass[0][1] - hh, width, height);
      return path;
    }
    for (let i = 0; i < pass.length - 1; i++) {
      addSweptNibSegment(path, pass[i], pass[i + 1], hw, hh);
    }
    return path;
  });

  if (!skipCache) {
    passPathsCache.set(element, built);
  }
  return built;
}

function segmentIntersectsBox(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;

  const checks: [number, number][] = [
    [-dx, x1 - minX],
    [dx, maxX - x1],
    [-dy, y1 - minY],
    [dy, maxY - y1],
  ];

  for (let i = 0; i < 4; i++) {
    const p = checks[i][0];
    const q = checks[i][1];
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

export const highlighterElementHandler: ElementHandler<HighlighterElement> = {
  type: 'highlighter',

  render(
    ctx: CanvasRenderingContext2D,
    element: HighlighterElement,
    context: RenderContext
  ): void {
    // Fallback direct rendering (CanvasStage replays passes via activePassCanvas for exact compositing)
    const paths = buildHighlighterPassPaths(element, Boolean(context.isPreview));
    ctx.save();
    ctx.globalAlpha = HIGHLIGHTER_PASS_ALPHA;
    ctx.fillStyle = element.color;
    for (let i = 0; i < paths.length; i++) {
      ctx.fill(paths[i], 'nonzero');
    }
    ctx.restore();
  },

  getBounds(element: HighlighterElement): Bounds {
    return element.bounds;
  },

  hitTest(element: HighlighterElement, worldPoint: Point2D, threshold: number): boolean {
    const { width, height } = getHighlighterNibDimensions(element.size);
    const padX = width / 2 + threshold;
    const padY = height / 2 + threshold;
    if (!pointInBounds(worldPoint, element.bounds, Math.max(padX, padY))) {
      return false;
    }

    const [px, py] = worldPoint;
    const minX = px - padX;
    const maxX = px + padX;
    const minY = py - padY;
    const maxY = py + padY;

    for (let p = 0; p < element.passes.length; p++) {
      const pass = element.passes[p];
      if (pass.length === 0) continue;
      if (pass.length === 1) {
        if (pass[0][0] >= minX && pass[0][0] <= maxX && pass[0][1] >= minY && pass[0][1] <= maxY) {
          return true;
        }
        continue;
      }
      for (let i = 0; i < pass.length - 1; i++) {
        if (
          segmentIntersectsBox(
            pass[i][0],
            pass[i][1],
            pass[i + 1][0],
            pass[i + 1][1],
            minX,
            minY,
            maxX,
            maxY
          )
        ) {
          return true;
        }
      }
    }
    return false;
  },

  transform(element: HighlighterElement, spec: TransformSpec): HighlighterElement {
    const nextSize = clamp(Math.round(element.size * Math.abs(spec.scaleY) * 10) / 10, 6, 96);
    const nextPasses: Point2D[][] = element.passes.map((pass) =>
      pass.map(([px, py]) => [
        quantizeCoord(spec.originX + (px - spec.originX) * spec.scaleX + spec.dx),
        quantizeCoord(spec.originY + (py - spec.originY) * spec.scaleY + spec.dy),
      ])
    );
    return {
      ...element,
      size: nextSize,
      passes: nextPasses,
      bounds: computeHighlighterBounds(nextPasses, nextSize),
    };
  },

  serialize(element: HighlighterElement): Record<string, unknown> {
    return {
      id: element.id,
      type: element.type,
      c: element.color,
      s: element.size,
      ...(element.locked ? { l: 1 } : {}),
      passes: element.passes.map((pass) =>
        pass.map(([x, y]): Point2D => [quantizeCoord(x), quantizeCoord(y)])
      ),
    };
  },

  deserialize(raw: Record<string, unknown>): HighlighterElement {
    const rawPasses = Array.isArray(raw.passes) ? raw.passes : [];
    const passes: Point2D[][] = rawPasses
      .filter((pass): pass is unknown[] => Array.isArray(pass))
      .map((pass) =>
        pass
          .filter((item): item is number[] => Array.isArray(item) && item.length >= 2)
          .map((item): Point2D => [
            quantizeCoord(Number(item[0]) || 0),
            quantizeCoord(Number(item[1]) || 0),
          ])
      )
      .filter((pass) => pass.length > 0);

    const size = typeof raw.s === 'number' ? clamp(raw.s, 6, 96) : 24;
    const color = typeof raw.c === 'string' ? raw.c : '#FFF200';
    const locked = Boolean(raw.l);

    return {
      id: typeof raw.id === 'string' ? raw.id : '',
      type: 'highlighter',
      passes,
      color,
      size,
      ...(locked ? { locked: true } : {}),
      bounds: computeHighlighterBounds(passes, size),
    };
  },
};
