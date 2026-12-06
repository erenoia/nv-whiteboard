import { clamp, quantizeCoord, resolveThemeColor } from '../math';
import type { ElementHandler, RenderContext } from '../registry';
import {
  renderStampGeometry,
  STAMP_MAP,
  type StampId,
} from '../stamps/stampCatalog';
import type { Bounds, Point2D, StampElement, TransformSpec } from '../types';

export function computeStampBounds(element: {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  strokeWidth: number;
}): Bounds {
  const pad = Math.max(6, element.strokeWidth / 2 + 4);
  const cx = element.x + element.width / 2;
  const cy = element.y + element.height / 2;
  const hw = element.width / 2;
  const hh = element.height / 2;
  const rad = ((element.rotation || 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const rotW = hw * cos + hh * sin;
  const rotH = hw * sin + hh * cos;

  return [
    quantizeCoord(cx - rotW - pad),
    quantizeCoord(cy - rotH - pad),
    quantizeCoord(cx + rotW + pad),
    quantizeCoord(cy + rotH + pad),
  ];
}

export const stampElementHandler: ElementHandler<StampElement> = {
  type: 'stamp',

  render(ctx: CanvasRenderingContext2D, element: StampElement, context: RenderContext): void {
    const { stampId, x, y, width, height, rotation, flipX, color, strokeWidth } = element;
    const resolvedColor = resolveThemeColor(color, context.darkMode);
    const cx = x + width / 2;
    const cy = y + height / 2;

    ctx.save();
    ctx.translate(cx, cy);
    if (rotation) {
      ctx.rotate((rotation * Math.PI) / 180);
    }
    if (flipX) {
      ctx.scale(-1, 1);
    }
    ctx.translate(-width / 2, -height / 2);

    ctx.strokeStyle = resolvedColor;
    ctx.lineWidth = strokeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    renderStampGeometry(ctx, stampId, width, height, strokeWidth);
    ctx.restore();
  },

  getBounds(element: StampElement): Bounds {
    return element.bounds;
  },

  hitTest(element: StampElement, worldPoint: Point2D, threshold: number): boolean {
    const cx = element.x + element.width / 2;
    const cy = element.y + element.height / 2;
    const dx = worldPoint[0] - cx;
    const dy = worldPoint[1] - cy;
    const rad = (-(element.rotation || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    const tol = element.strokeWidth / 2 + threshold;

    return (
      Math.abs(lx) <= element.width / 2 + tol &&
      Math.abs(ly) <= element.height / 2 + tol
    );
  },

  transform(element: StampElement, spec: TransformSpec): StampElement {
    const rad = ((element.rotation || 0) * Math.PI) / 180;
    const cosSq = Math.cos(rad) ** 2;
    const sinSq = Math.sin(rad) ** 2;
    const rawLocalScaleX = cosSq * Math.abs(spec.scaleX) + sinSq * Math.abs(spec.scaleY);
    const rawLocalScaleY = sinSq * Math.abs(spec.scaleX) + cosSq * Math.abs(spec.scaleY);

    const nw = quantizeCoord(Math.max(24, element.width * rawLocalScaleX));
    const nh = quantizeCoord(Math.max(24, element.height * rawLocalScaleY));

    const appliedLocalX = element.width > 0 ? nw / element.width : 1;
    const appliedLocalY = element.height > 0 ? nh / element.height : 1;
    const appliedWorldScaleX = cosSq * appliedLocalX + sinSq * appliedLocalY;
    const appliedWorldScaleY = sinSq * appliedLocalX + cosSq * appliedLocalY;

    const cx = element.x + element.width / 2;
    const cy = element.y + element.height / 2;
    const ncx = spec.originX + (cx - spec.originX) * appliedWorldScaleX + spec.dx;
    const ncy = spec.originY + (cy - spec.originY) * appliedWorldScaleY + spec.dy;
    const nx = quantizeCoord(ncx - nw / 2);
    const ny = quantizeCoord(ncy - nh / 2);

    const next: StampElement = {
      ...element,
      x: nx,
      y: ny,
      width: nw,
      height: nh,
      bounds: element.bounds,
    };
    next.bounds = computeStampBounds(next);
    return next;
  },

  serialize(element: StampElement): Record<string, unknown> {
    return {
      id: element.id,
      type: element.type,
      sid: element.stampId,
      x: quantizeCoord(element.x),
      y: quantizeCoord(element.y),
      w: quantizeCoord(element.width),
      h: quantizeCoord(element.height),
      ...(element.rotation ? { r: Math.round(element.rotation) } : {}),
      ...(element.flipX ? { fx: 1 } : {}),
      c: element.color,
      sw: element.strokeWidth,
      ...(element.locked ? { l: 1 } : {}),
    };
  },

  deserialize(raw: Record<string, unknown>): StampElement {
    const rawSid = typeof raw.sid === 'string' ? (raw.sid as StampId) : 'axes-4';
    const stampId: StampId = STAMP_MAP.has(rawSid) ? rawSid : 'axes-4';
    const def = STAMP_MAP.get(stampId)!;
    const x = quantizeCoord(typeof raw.x === 'number' ? raw.x : 0);
    const y = quantizeCoord(typeof raw.y === 'number' ? raw.y : 0);
    const width = quantizeCoord(
      typeof raw.w === 'number' ? Math.max(20, raw.w) : def.defaultWidth
    );
    const height = quantizeCoord(
      typeof raw.h === 'number' ? Math.max(20, raw.h) : def.defaultHeight
    );
    const rotation = typeof raw.r === 'number' && Number.isFinite(raw.r) ? raw.r % 360 : 0;
    const flipX = Boolean(raw.fx);
    const color = typeof raw.c === 'string' ? raw.c : '#111827';
    const strokeWidth = typeof raw.sw === 'number' ? clamp(raw.sw, 1, 24) : 2.5;
    const locked = Boolean(raw.l);

    const el: StampElement = {
      id: typeof raw.id === 'string' ? raw.id : '',
      type: 'stamp',
      stampId,
      x,
      y,
      width,
      height,
      rotation,
      ...(flipX ? { flipX: true } : {}),
      color,
      strokeWidth,
      ...(locked ? { locked: true } : {}),
      bounds: [0, 0, 0, 0],
    };
    el.bounds = computeStampBounds(el);
    return el;
  },
};
