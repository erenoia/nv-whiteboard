import { distToSegmentSq, quantizeCoord } from '../math';
import type { ElementHandler, RenderContext } from '../registry';
import type {
  Bounds,
  FrameElement,
  FrameOrientation,
  Point2D,
  TransformSpec,
} from '../types';

export const A4_PORTRAIT_WIDTH = 794;
export const A4_PORTRAIT_HEIGHT = 1123;
export const A4_LANDSCAPE_WIDTH = 1123;
export const A4_LANDSCAPE_HEIGHT = 794;

export function getA4Dimensions(orientation: FrameOrientation): {
  width: number;
  height: number;
} {
  return orientation === 'landscape'
    ? { width: A4_LANDSCAPE_WIDTH, height: A4_LANDSCAPE_HEIGHT }
    : { width: A4_PORTRAIT_WIDTH, height: A4_PORTRAIT_HEIGHT };
}

export function computeFrameBounds(
  x: number,
  y: number,
  width: number,
  height: number
): Bounds {
  return [
    quantizeCoord(x - 6),
    quantizeCoord(y - 28),
    quantizeCoord(x + width + 6),
    quantizeCoord(y + height + 6),
  ];
}

export const frameElementHandler: ElementHandler<FrameElement> = {
  type: 'frame',

  render(ctx: CanvasRenderingContext2D, element: FrameElement, context: RenderContext): void {
    const { x, y, width, height, pageNumber, title } = element;
    const { darkMode } = context;

    ctx.save();

    // Soft A4 page backdrop
    ctx.fillStyle = darkMode ? 'rgba(30, 34, 44, 0.55)' : 'rgba(255, 255, 255, 0.72)';
    ctx.fillRect(x, y, width, height);

    // Subtle dashed printable boundary
    ctx.strokeStyle = darkMode ? 'rgba(148, 163, 184, 0.45)' : 'rgba(100, 116, 139, 0.45)';
    ctx.lineWidth = Math.max(1.2, 1.5 / Math.max(0.25, context.zoom));
    ctx.setLineDash([8 / Math.max(0.25, context.zoom), 6 / Math.max(0.25, context.zoom)]);
    ctx.strokeRect(x, y, width, height);
    ctx.setLineDash([]);

    // Page header pill just above top-left corner
    const label = title ? `Page ${pageNumber} · ${title}` : `Page ${pageNumber} · A4`;
    const fontPx = 12;
    ctx.font = `600 ${fontPx}px "Segoe UI", system-ui, sans-serif`;
    const textW = ctx.measureText(label).width;
    const pillW = textW + 16;
    const pillH = 22;
    const pillY = y - pillH - 4;

    ctx.beginPath();
    ctx.roundRect(x, pillY, pillW, pillH, 6);
    ctx.fillStyle = darkMode ? 'rgba(39, 39, 42, 0.9)' : 'rgba(241, 245, 249, 0.95)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = darkMode ? 'rgba(82, 82, 91, 0.8)' : 'rgba(203, 213, 225, 0.9)';
    ctx.stroke();

    ctx.fillStyle = darkMode ? '#E4E4E7' : '#334155';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 8, pillY + pillH / 2);

    ctx.restore();
  },

  getBounds(element: FrameElement): Bounds {
    return element.bounds;
  },

  hitTest(element: FrameElement, worldPoint: Point2D, threshold: number): boolean {
    const [px, py] = worldPoint;
    const { x, y, width, height } = element;
    const tol = Math.max(10, threshold);

    // Header pill hit region
    if (px >= x - 4 && px <= x + 220 && py >= y - 28 && py <= y + 4) {
      return true;
    }

    // Frame perimeter border hit region (keeps inside free for tapping strokes/objects!)
    const tolSq = tol * tol;
    return (
      distToSegmentSq(px, py, x, y, x + width, y) <= tolSq ||
      distToSegmentSq(px, py, x + width, y, x + width, y + height) <= tolSq ||
      distToSegmentSq(px, py, x + width, y + height, x, y + height) <= tolSq ||
      distToSegmentSq(px, py, x, y + height, x, y) <= tolSq
    );
  },

  transform(element: FrameElement, spec: TransformSpec): FrameElement {
    const nw = quantizeCoord(Math.max(200, element.width * Math.abs(spec.scaleX)));
    const nh = quantizeCoord(Math.max(200, element.height * Math.abs(spec.scaleY)));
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
    return {
      ...element,
      x: nx,
      y: ny,
      width: nw,
      height: nh,
      bounds: computeFrameBounds(nx, ny, nw, nh),
    };
  },

  serialize(element: FrameElement): Record<string, unknown> {
    return {
      id: element.id,
      type: element.type,
      or: element.orientation === 'landscape' ? 'l' : 'p',
      x: quantizeCoord(element.x),
      y: quantizeCoord(element.y),
      w: quantizeCoord(element.width),
      h: quantizeCoord(element.height),
      pg: element.pageNumber,
      ...(element.title ? { t: element.title } : {}),
      ...(element.locked ? { l: 1 } : {}),
    };
  },

  deserialize(raw: Record<string, unknown>): FrameElement {
    const orientation: FrameOrientation = raw.or === 'l' ? 'landscape' : 'portrait';
    const def = getA4Dimensions(orientation);
    const x = quantizeCoord(typeof raw.x === 'number' ? raw.x : 0);
    const y = quantizeCoord(typeof raw.y === 'number' ? raw.y : 0);
    const width = quantizeCoord(
      typeof raw.w === 'number' && Number.isFinite(raw.w) ? Math.max(200, raw.w) : def.width
    );
    const height = quantizeCoord(
      typeof raw.h === 'number' && Number.isFinite(raw.h) ? Math.max(200, raw.h) : def.height
    );
    const pageNumber =
      typeof raw.pg === 'number' && Number.isFinite(raw.pg) ? Math.max(1, Math.round(raw.pg)) : 1;
    const title = typeof raw.t === 'string' ? raw.t : '';
    const locked = Boolean(raw.l);

    return {
      id: typeof raw.id === 'string' ? raw.id : '',
      type: 'frame',
      orientation,
      x,
      y,
      width,
      height,
      pageNumber,
      title,
      ...(locked ? { locked: true } : {}),
      bounds: computeFrameBounds(x, y, width, height),
    };
  },
};
