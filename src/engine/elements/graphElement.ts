import { clamp, quantizeCoord } from '../math';
import { compileMathExpression } from '../mathEvaluator';
import { convertRawExponentsToSuperscripts } from '../../utils/mathFormat';
import type { ElementHandler, RenderContext } from '../registry';
import type {
  Bounds,
  GraphCurveSpec,
  GraphElement,
  Point2D,
  TransformSpec,
} from '../types';

export const GRAPH_CURVE_COLORS = [
  '#2563EB',
  '#DC2626',
  '#16A34A',
  '#9333EA',
  '#EA580C',
] as const;

export function computeGraphBounds(
  x: number,
  y: number,
  width: number,
  height: number
): Bounds {
  return [
    quantizeCoord(x - 4),
    quantizeCoord(y - 4),
    quantizeCoord(x + width + 4),
    quantizeCoord(y + height + 4),
  ];
}

function niceGridStep(span: number, targetLines = 6): number {
  const raw = Math.max(1e-6, span / targetLines);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  if (norm <= 1.5) return mag;
  if (norm <= 3) return 2 * mag;
  if (norm <= 7) return 5 * mag;
  return 10 * mag;
}

function formatTickValue(v: number): string {
  const clean = Math.abs(v) < 1e-9 ? 0 : v;
  return Number(clean.toPrecision(4)).toString();
}

export function renderGraphPlot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  expressions: readonly GraphCurveSpec[],
  domain: readonly [number, number],
  range: readonly [number, number],
  darkMode: boolean
): void {
  const [xMin, xMax] = domain[0] < domain[1] ? domain : [-10, 10];
  const [yMin, yMax] = range[0] < range[1] ? range : [-6, 6];
  const xSpan = xMax - xMin;
  const ySpan = yMax - yMin;

  const mapX = (wx: number) => x + ((wx - xMin) / xSpan) * width;
  const mapY = (wy: number) => y + height - ((wy - yMin) / ySpan) * height;

  ctx.save();

  // Card background & crisp border
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 10);
  ctx.fillStyle = darkMode ? '#181B22' : '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = darkMode ? '#3F3F46' : '#D4D4D8';
  ctx.stroke();

  // Clip plot contents inside card
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 10);
  ctx.clip();

  // Gridlines
  const xStep = niceGridStep(xSpan, 6);
  const yStep = niceGridStep(ySpan, 5);
  ctx.lineWidth = 1;
  ctx.strokeStyle = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
  ctx.beginPath();
  const xStart = Math.ceil(xMin / xStep) * xStep;
  for (let gx = xStart; gx <= xMax + 1e-9; gx += xStep) {
    const px = mapX(gx);
    ctx.moveTo(px, y);
    ctx.lineTo(px, y + height);
  }
  const yStart = Math.ceil(yMin / yStep) * yStep;
  for (let gy = yStart; gy <= yMax + 1e-9; gy += yStep) {
    const py = mapY(gy);
    ctx.moveTo(x, py);
    ctx.lineTo(x + width, py);
  }
  ctx.stroke();

  // Axes (X=0, Y=0)
  const axisXZero = clamp(mapX(0), x + 16, x + width - 16);
  const axisYZero = clamp(mapY(0), y + 16, y + height - 16);
  const hasYAxis = xMin <= 0 && xMax >= 0;
  const hasXAxis = yMin <= 0 && yMax >= 0;

  ctx.lineWidth = 1.5;
  ctx.strokeStyle = darkMode ? 'rgba(228,228,231,0.45)' : 'rgba(39,39,42,0.45)';
  ctx.beginPath();
  if (hasXAxis) {
    const ay = mapY(0);
    ctx.moveTo(x, ay);
    ctx.lineTo(x + width, ay);
  }
  if (hasYAxis) {
    const ax = mapX(0);
    ctx.moveTo(ax, y);
    ctx.lineTo(ax, y + height);
  }
  ctx.stroke();

  // Tick labels
  ctx.fillStyle = darkMode ? 'rgba(212,212,216,0.7)' : 'rgba(63,63,70,0.75)';
  ctx.font = '10px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let gx = xStart; gx <= xMax + 1e-9; gx += xStep) {
    if (Math.abs(gx) < 1e-9) continue;
    const px = mapX(gx);
    if (px < x + 14 || px > x + width - 14) continue;
    ctx.fillText(formatTickValue(gx), px, (hasXAxis ? axisYZero : y + height - 16) + 3);
  }

  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let gy = yStart; gy <= yMax + 1e-9; gy += yStep) {
    if (Math.abs(gy) < 1e-9) continue;
    const py = mapY(gy);
    if (py < y + 12 || py > y + height - 12) continue;
    ctx.fillText(formatTickValue(gy), (hasYAxis ? axisXZero : x + 32) - 4, py);
  }

  // Plot curves
  const sampleCount = clamp(Math.round(width * 0.9), 140, 320);
  const jumpLimit = ySpan * 1.6;

  for (let c = 0; c < expressions.length; c++) {
    const spec = expressions[c];
    const compiled = compileMathExpression(spec.expr, ['x']);
    if (!compiled.ok) continue;

    ctx.beginPath();
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = spec.color || GRAPH_CURVE_COLORS[c % GRAPH_CURVE_COLORS.length];

    let penDown = false;
    let prevY = 0;

    for (let s = 0; s <= sampleCount; s++) {
      const wx = xMin + (s / sampleCount) * xSpan;
      const wy = compiled.evaluate({ x: wx }, 'rad');
      if (!Number.isFinite(wy)) {
        penDown = false;
        continue;
      }
      if (penDown && Math.abs(wy - prevY) > jumpLimit) {
        penDown = false;
      }

      const px = mapX(wx);
      const py = mapY(wy);
      if (!penDown) {
        ctx.moveTo(px, py);
        penDown = true;
      } else {
        ctx.lineTo(px, py);
      }
      prevY = wy;
    }
    ctx.stroke();
  }

  // Compact top-left legend
  if (expressions.length > 0) {
    let ly = y + 8;
    ctx.font = '600 10.5px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    for (let c = 0; c < Math.min(expressions.length, 4); c++) {
      const spec = expressions[c];
      if (!spec.expr.trim()) continue;
      ctx.fillStyle = spec.color || GRAPH_CURVE_COLORS[c % GRAPH_CURVE_COLORS.length];
      ctx.fillText(`y = ${convertRawExponentsToSuperscripts(spec.expr)}`, x + 10, ly);
      ly += 14;
    }
  }

  ctx.restore();
  ctx.restore();
}

export const graphElementHandler: ElementHandler<GraphElement> = {
  type: 'graph',

  render(ctx: CanvasRenderingContext2D, element: GraphElement, context: RenderContext): void {
    renderGraphPlot(
      ctx,
      element.x,
      element.y,
      element.width,
      element.height,
      element.expressions,
      element.domain,
      element.range,
      context.darkMode
    );
  },

  getBounds(element: GraphElement): Bounds {
    return element.bounds;
  },

  hitTest(element: GraphElement, worldPoint: Point2D, threshold: number): boolean {
    const [px, py] = worldPoint;
    return (
      px >= element.x - threshold &&
      px <= element.x + element.width + threshold &&
      py >= element.y - threshold &&
      py <= element.y + element.height + threshold
    );
  },

  transform(element: GraphElement, spec: TransformSpec): GraphElement {
    const nx = quantizeCoord(spec.originX + (element.x - spec.originX) * spec.scaleX + spec.dx);
    const ny = quantizeCoord(spec.originY + (element.y - spec.originY) * spec.scaleY + spec.dy);
    const nw = quantizeCoord(Math.max(140, element.width * Math.abs(spec.scaleX)));
    const nh = quantizeCoord(Math.max(100, element.height * Math.abs(spec.scaleY)));
    return {
      ...element,
      x: nx,
      y: ny,
      width: nw,
      height: nh,
      bounds: computeGraphBounds(nx, ny, nw, nh),
    };
  },

  serialize(element: GraphElement): Record<string, unknown> {
    return {
      id: element.id,
      type: element.type,
      ex: element.expressions.map((c) => [c.expr, c.color]),
      dom: element.domain,
      rng: element.range,
      x: quantizeCoord(element.x),
      y: quantizeCoord(element.y),
      w: quantizeCoord(element.width),
      h: quantizeCoord(element.height),
      ...(element.locked ? { l: 1 } : {}),
    };
  },

  deserialize(raw: Record<string, unknown>): GraphElement {
    const expressions: GraphCurveSpec[] = [];
    if (Array.isArray(raw.ex)) {
      for (let i = 0; i < raw.ex.length; i++) {
        const item = raw.ex[i];
        if (Array.isArray(item) && typeof item[0] === 'string') {
          expressions.push({
            expr: item[0],
            color:
              typeof item[1] === 'string'
                ? item[1]
                : GRAPH_CURVE_COLORS[i % GRAPH_CURVE_COLORS.length],
          });
        }
      }
    }
    const dom =
      Array.isArray(raw.dom) &&
      typeof raw.dom[0] === 'number' &&
      typeof raw.dom[1] === 'number' &&
      raw.dom[0] < raw.dom[1]
        ? ([raw.dom[0], raw.dom[1]] as [number, number])
        : ([-10, 10] as [number, number]);
    const rng =
      Array.isArray(raw.rng) &&
      typeof raw.rng[0] === 'number' &&
      typeof raw.rng[1] === 'number' &&
      raw.rng[0] < raw.rng[1]
        ? ([raw.rng[0], raw.rng[1]] as [number, number])
        : ([-6, 6] as [number, number]);

    const x = quantizeCoord(typeof raw.x === 'number' ? raw.x : 0);
    const y = quantizeCoord(typeof raw.y === 'number' ? raw.y : 0);
    const width = quantizeCoord(typeof raw.w === 'number' ? Math.max(140, raw.w) : 340);
    const height = quantizeCoord(typeof raw.h === 'number' ? Math.max(100, raw.h) : 240);
    const locked = Boolean(raw.l);

    return {
      id: typeof raw.id === 'string' ? raw.id : '',
      type: 'graph',
      expressions,
      domain: dom,
      range: rng,
      x,
      y,
      width,
      height,
      ...(locked ? { locked: true } : {}),
      bounds: computeGraphBounds(x, y, width, height),
    };
  },
};
