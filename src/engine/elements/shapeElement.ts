import { clamp, distToSegmentSq, quantizeCoord, resolveThemeColor } from '../math';
import type { ElementHandler, RenderContext } from '../registry';
import type { Bounds, Point2D, ShapeElement, ShapeKind, TransformSpec } from '../types';

export const SHAPE_COLOR_OPTIONS = [
  '#111827',
  '#4B5563',
  '#2563EB',
  '#16A34A',
  '#DC2626',
  '#9333EA',
  '#FFFFFF',
] as const;

export const SHAPE_WIDTH_OPTIONS = [2, 4, 8] as const;

export function getTriangleVertices(element: {
  x: number;
  y: number;
  width: number;
  height: number;
  vertices?: [Point2D, Point2D, Point2D];
}): [Point2D, Point2D, Point2D] {
  if (element.vertices && element.vertices.length === 3) {
    return element.vertices;
  }
  return [
    [element.x + element.width / 2, element.y],
    [element.x + element.width, element.y + element.height],
    [element.x, element.y + element.height],
  ];
}

function isPointInTriangle(pt: Point2D, a: Point2D, b: Point2D, c: Point2D): boolean {
  const [px, py] = pt;
  const area2 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(area2) < 1e-4) return false;
  const s =
    ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / area2;
  const t =
    ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / area2;
  const u = 1 - s - t;
  return s >= 0 && t >= 0 && u >= 0;
}

function getArrowWingPoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  strokeWidth: number
): [Point2D, Point2D] {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(10, strokeWidth * 3.2);
  const wingAngle = Math.PI / 6;
  return [
    [x2 - headLen * Math.cos(angle - wingAngle), y2 - headLen * Math.sin(angle - wingAngle)],
    [x2 - headLen * Math.cos(angle + wingAngle), y2 - headLen * Math.sin(angle + wingAngle)],
  ];
}

export function computeShapeBounds(element: {
  shape: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  x2?: number;
  y2?: number;
  vertices?: [Point2D, Point2D, Point2D];
  strokeWidth: number;
}): Bounds {
  const pad = Math.max(6, element.strokeWidth / 2 + 4);
  if (element.shape === 'line' || element.shape === 'arrow') {
    const x2 = element.x2 ?? element.x + element.width;
    const y2 = element.y2 ?? element.y + element.height;
    let minX = Math.min(element.x, x2);
    let minY = Math.min(element.y, y2);
    let maxX = Math.max(element.x, x2);
    let maxY = Math.max(element.y, y2);
    if (element.shape === 'arrow') {
      const [w1, w2] = getArrowWingPoints(element.x, element.y, x2, y2, element.strokeWidth);
      minX = Math.min(minX, w1[0], w2[0]);
      minY = Math.min(minY, w1[1], w2[1]);
      maxX = Math.max(maxX, w1[0], w2[0]);
      maxY = Math.max(maxY, w1[1], w2[1]);
    }
    return [
      quantizeCoord(minX - pad),
      quantizeCoord(minY - pad),
      quantizeCoord(maxX + pad),
      quantizeCoord(maxY + pad),
    ];
  }
  if (element.shape === 'triangle' && element.vertices) {
    const [a, b, c] = element.vertices;
    return [
      quantizeCoord(Math.min(a[0], b[0], c[0]) - pad),
      quantizeCoord(Math.min(a[1], b[1], c[1]) - pad),
      quantizeCoord(Math.max(a[0], b[0], c[0]) + pad),
      quantizeCoord(Math.max(a[1], b[1], c[1]) + pad),
    ];
  }
  return [
    quantizeCoord(element.x - pad),
    quantizeCoord(element.y - pad),
    quantizeCoord(element.x + element.width + pad),
    quantizeCoord(element.y + element.height + pad),
  ];
}

export const shapeElementHandler: ElementHandler<ShapeElement> = {
  type: 'shape',

  render(ctx: CanvasRenderingContext2D, element: ShapeElement, context: RenderContext): void {
    const { shape, x, y, width, height, strokeColor, strokeWidth, fillEnabled, opacity } = element;
    const resolvedColor = resolveThemeColor(strokeColor, context.darkMode);
    const baseOpacity = clamp(opacity ?? 1, 0.05, 1);

    ctx.save();
    ctx.globalAlpha = ctx.globalAlpha * baseOpacity;
    ctx.strokeStyle = resolvedColor;
    ctx.lineWidth = strokeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (shape === 'rect') {
      ctx.beginPath();
      ctx.roundRect(x, y, width, height, 4);
      if (fillEnabled) {
        const prevAlpha = ctx.globalAlpha;
        ctx.globalAlpha = prevAlpha * 0.14;
        ctx.fillStyle = resolvedColor;
        ctx.fill();
        ctx.globalAlpha = prevAlpha;
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (shape === 'ellipse') {
      const rx = Math.max(1, width / 2);
      const ry = Math.max(1, height / 2);
      ctx.beginPath();
      ctx.ellipse(x + rx, y + ry, rx, ry, 0, 0, Math.PI * 2);
      if (fillEnabled) {
        const prevAlpha = ctx.globalAlpha;
        ctx.globalAlpha = prevAlpha * 0.14;
        ctx.fillStyle = resolvedColor;
        ctx.fill();
        ctx.globalAlpha = prevAlpha;
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (shape === 'triangle') {
      const [v0, v1, v2] = getTriangleVertices(element);
      ctx.beginPath();
      ctx.moveTo(v0[0], v0[1]);
      ctx.lineTo(v1[0], v1[1]);
      ctx.lineTo(v2[0], v2[1]);
      ctx.closePath();
      if (fillEnabled) {
        const prevAlpha = ctx.globalAlpha;
        ctx.globalAlpha = prevAlpha * 0.14;
        ctx.fillStyle = resolvedColor;
        ctx.fill();
        ctx.globalAlpha = prevAlpha;
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    const x2 = element.x2 ?? x + width;
    const y2 = element.y2 ?? y + height;

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    if (shape === 'arrow') {
      const angle = Math.atan2(y2 - y, x2 - x);
      const headLen = Math.max(10, strokeWidth * 3.2);
      const wingAngle = Math.PI / 6;

      ctx.beginPath();
      ctx.moveTo(
        x2 - headLen * Math.cos(angle - wingAngle),
        y2 - headLen * Math.sin(angle - wingAngle)
      );
      ctx.lineTo(x2, y2);
      ctx.lineTo(
        x2 - headLen * Math.cos(angle + wingAngle),
        y2 - headLen * Math.sin(angle + wingAngle)
      );
      ctx.stroke();
    }

    ctx.restore();
  },

  getBounds(element: ShapeElement): Bounds {
    return element.bounds;
  },

  hitTest(element: ShapeElement, worldPoint: Point2D, threshold: number): boolean {
    const [px, py] = worldPoint;
    const tol = element.strokeWidth / 2 + threshold;

    if (element.shape === 'line' || element.shape === 'arrow') {
      const x2 = element.x2 ?? element.x + element.width;
      const y2 = element.y2 ?? element.y + element.height;
      const tolSq = tol * tol;
      if (distToSegmentSq(px, py, element.x, element.y, x2, y2) <= tolSq) {
        return true;
      }
      if (element.shape === 'arrow') {
        const [w1, w2] = getArrowWingPoints(element.x, element.y, x2, y2, element.strokeWidth);
        return (
          distToSegmentSq(px, py, x2, y2, w1[0], w1[1]) <= tolSq ||
          distToSegmentSq(px, py, x2, y2, w2[0], w2[1]) <= tolSq
        );
      }
      return false;
    }

    if (element.shape === 'rect') {
      const { x, y, width, height, fillEnabled } = element;
      const insideBox =
        px >= x - tol && px <= x + width + tol && py >= y - tol && py <= y + height + tol;
      if (!insideBox) return false;
      if (fillEnabled) return true;

      // Border hit-testing
      const tolSq = tol * tol;
      return (
        distToSegmentSq(px, py, x, y, x + width, y) <= tolSq ||
        distToSegmentSq(px, py, x + width, y, x + width, y + height) <= tolSq ||
        distToSegmentSq(px, py, x + width, y + height, x, y + height) <= tolSq ||
        distToSegmentSq(px, py, x, y + height, x, y) <= tolSq
      );
    }

    if (element.shape === 'triangle') {
      const [v0, v1, v2] = getTriangleVertices(element);
      const tolSq = tol * tol;
      if (element.fillEnabled && isPointInTriangle(worldPoint, v0, v1, v2)) {
        return true;
      }
      return (
        distToSegmentSq(px, py, v0[0], v0[1], v1[0], v1[1]) <= tolSq ||
        distToSegmentSq(px, py, v1[0], v1[1], v2[0], v2[1]) <= tolSq ||
        distToSegmentSq(px, py, v2[0], v2[1], v0[0], v0[1]) <= tolSq
      );
    }

    // Ellipse hit-testing
    const rx = Math.max(1, element.width / 2);
    const ry = Math.max(1, element.height / 2);
    const cx = element.x + rx;
    const cy = element.y + ry;
    const dx = px - cx;
    const dy = py - cy;
    const normDist = Math.hypot(dx / rx, dy / ry);
    const avgR = (rx + ry) / 2;

    if (element.fillEnabled) {
      return normDist <= 1 + tol / Math.max(1, avgR);
    }
    return Math.abs(normDist - 1) * avgR <= tol;
  },

  transform(element: ShapeElement, spec: TransformSpec): ShapeElement {
    if (element.shape === 'line' || element.shape === 'arrow') {
      const x1 = quantizeCoord(spec.originX + (element.x - spec.originX) * spec.scaleX + spec.dx);
      const y1 = quantizeCoord(spec.originY + (element.y - spec.originY) * spec.scaleY + spec.dy);
      const oldX2 = element.x2 ?? element.x + element.width;
      const oldY2 = element.y2 ?? element.y + element.height;
      const x2 = quantizeCoord(spec.originX + (oldX2 - spec.originX) * spec.scaleX + spec.dx);
      const y2 = quantizeCoord(spec.originY + (oldY2 - spec.originY) * spec.scaleY + spec.dy);
      const next: ShapeElement = {
        ...element,
        x: x1,
        y: y1,
        x2,
        y2,
        width: quantizeCoord(Math.abs(x2 - x1)),
        height: quantizeCoord(Math.abs(y2 - y1)),
        bounds: element.bounds,
      };
      next.bounds = computeShapeBounds(next);
      return next;
    }

    if (element.shape === 'triangle') {
      const oldVerts = getTriangleVertices(element);
      const verts = oldVerts.map(([vx, vy]) => [
        quantizeCoord(spec.originX + (vx - spec.originX) * spec.scaleX + spec.dx),
        quantizeCoord(spec.originY + (vy - spec.originY) * spec.scaleY + spec.dy),
      ]) as [Point2D, Point2D, Point2D];
      const minX = Math.min(verts[0][0], verts[1][0], verts[2][0]);
      const minY = Math.min(verts[0][1], verts[1][1], verts[2][1]);
      const maxX = Math.max(verts[0][0], verts[1][0], verts[2][0]);
      const maxY = Math.max(verts[0][1], verts[1][1], verts[2][1]);
      const next: ShapeElement = {
        ...element,
        x: quantizeCoord(minX),
        y: quantizeCoord(minY),
        width: quantizeCoord(Math.max(12, maxX - minX)),
        height: quantizeCoord(Math.max(12, maxY - minY)),
        vertices: verts,
        bounds: element.bounds,
      };
      next.bounds = computeShapeBounds(next);
      return next;
    }

    const nw = quantizeCoord(Math.max(12, element.width * Math.abs(spec.scaleX)));
    const nh = quantizeCoord(Math.max(12, element.height * Math.abs(spec.scaleY)));
    const appliedScaleX = element.width > 0 ? nw / element.width : 1;
    const appliedScaleY = element.height > 0 ? nh / element.height : 1;
    const nx =
      element.x < spec.originX
        ? quantizeCoord(spec.originX - (spec.originX - element.x) * appliedScaleX + spec.dx)
        : quantizeCoord(spec.originX + (element.x - spec.originX) * spec.scaleX + spec.dx);
    const ny =
      element.y < spec.originY
        ? quantizeCoord(spec.originY - (spec.originY - element.y) * appliedScaleY + spec.dy)
        : quantizeCoord(spec.originY + (element.y - spec.originY) * spec.scaleY + spec.dy);
    const next: ShapeElement = {
      ...element,
      x: nx,
      y: ny,
      width: nw,
      height: nh,
      bounds: element.bounds,
    };
    next.bounds = computeShapeBounds(next);
    return next;
  },

  serialize(element: ShapeElement): Record<string, unknown> {
    return {
      id: element.id,
      type: element.type,
      sh: element.shape,
      x: quantizeCoord(element.x),
      y: quantizeCoord(element.y),
      w: quantizeCoord(element.width),
      h: quantizeCoord(element.height),
      ...(element.x2 !== undefined ? { x2: quantizeCoord(element.x2) } : {}),
      ...(element.y2 !== undefined ? { y2: quantizeCoord(element.y2) } : {}),
      ...(element.vertices
        ? {
            pts: element.vertices.map(([vx, vy]) => [
              quantizeCoord(vx),
              quantizeCoord(vy),
            ]),
          }
        : {}),
      c: element.strokeColor,
      sw: element.strokeWidth,
      ...(element.opacity !== undefined && element.opacity < 1
        ? { o: Math.round(element.opacity * 100) / 100 }
        : {}),
      ...(element.fillEnabled ? { f: 1 } : {}),
      ...(element.locked ? { l: 1 } : {}),
      ...(element.startBinding ? { sb: element.startBinding.elementId } : {}),
      ...(element.endBinding ? { eb: element.endBinding.elementId } : {}),
      ...(element.fromPen ? { fp: 1 } : {}),
    };
  },

  deserialize(raw: Record<string, unknown>): ShapeElement {
    const shape: ShapeKind =
      raw.sh === 'ellipse' ||
      raw.sh === 'line' ||
      raw.sh === 'arrow' ||
      raw.sh === 'triangle'
        ? raw.sh
        : 'rect';
    const x = quantizeCoord(typeof raw.x === 'number' ? raw.x : 0);
    const y = quantizeCoord(typeof raw.y === 'number' ? raw.y : 0);
    const width = quantizeCoord(typeof raw.w === 'number' ? Math.max(0, raw.w) : 100);
    const height = quantizeCoord(typeof raw.h === 'number' ? Math.max(0, raw.h) : 100);
    const x2 = typeof raw.x2 === 'number' ? quantizeCoord(raw.x2) : undefined;
    const y2 = typeof raw.y2 === 'number' ? quantizeCoord(raw.y2) : undefined;
    let vertices: [Point2D, Point2D, Point2D] | undefined;
    if (Array.isArray(raw.pts) && raw.pts.length === 3) {
      const parsed = raw.pts
        .filter((p): p is [number, number] => Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number')
        .map(([vx, vy]): Point2D => [quantizeCoord(vx), quantizeCoord(vy)]);
      if (parsed.length === 3) {
        vertices = parsed as [Point2D, Point2D, Point2D];
      }
    }
    const strokeColor = typeof raw.c === 'string' ? raw.c : '#111827';
    const strokeWidth = typeof raw.sw === 'number' ? clamp(raw.sw, 1, 24) : 3;
    const opacity = typeof raw.o === 'number' ? clamp(raw.o, 0.05, 1) : undefined;
    const fillEnabled = Boolean(raw.f);
    const locked = Boolean(raw.l);
    const startBinding = typeof raw.sb === 'string' && raw.sb ? { elementId: raw.sb } : undefined;
    const endBinding = typeof raw.eb === 'string' && raw.eb ? { elementId: raw.eb } : undefined;
    const fromPen = Boolean(raw.fp);

    const el: ShapeElement = {
      id: typeof raw.id === 'string' ? raw.id : '',
      type: 'shape',
      shape,
      x,
      y,
      width,
      height,
      ...(x2 !== undefined ? { x2 } : {}),
      ...(y2 !== undefined ? { y2 } : {}),
      ...(vertices ? { vertices } : {}),
      strokeColor,
      strokeWidth,
      ...(opacity !== undefined && opacity < 1 ? { opacity } : {}),
      ...(fillEnabled ? { fillEnabled: true } : {}),
      ...(locked ? { locked: true } : {}),
      ...(startBinding ? { startBinding } : {}),
      ...(endBinding ? { endBinding } : {}),
      ...(fromPen ? { fromPen: true } : {}),
      bounds: [0, 0, 0, 0],
    };
    el.bounds = computeShapeBounds(el);
    return el;
  },
};
