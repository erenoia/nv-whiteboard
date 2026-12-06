import { getCachedImageBitmap, requestImageBitmap } from '../../storage/imageAssets';
import { quantizeCoord } from '../math';
import type { ElementHandler, RenderContext } from '../registry';
import type { Bounds, ImageElement, Point2D, TransformSpec } from '../types';

let onAsyncImageReadyCallback: (() => void) | null = null;

export function registerImageReadyCallback(cb: () => void): void {
  onAsyncImageReadyCallback = cb;
}

export function computeImageBounds(x: number, y: number, width: number, height: number): Bounds {
  return [
    quantizeCoord(x),
    quantizeCoord(y),
    quantizeCoord(x + width),
    quantizeCoord(y + height),
  ];
}

export const imageElementHandler: ElementHandler<ImageElement> = {
  type: 'image',

  render(ctx: CanvasRenderingContext2D, element: ImageElement, context: RenderContext): void {
    const { x, y, width, height, assetId } = element;
    const bitmap = context.imageBitmaps?.get(assetId) ?? getCachedImageBitmap(assetId);

    if (bitmap) {
      ctx.save();
      ctx.drawImage(bitmap, x, y, width, height);
      ctx.restore();
      return;
    }

    // Trigger async IDB / Drive asset hydration
    requestImageBitmap(assetId, () => {
      onAsyncImageReadyCallback?.();
    });

    // Clean subtle placeholder while hydrating
    ctx.save();
    ctx.fillStyle = context.darkMode ? 'rgba(39, 39, 42, 0.7)' : 'rgba(244, 244, 245, 0.85)';
    ctx.strokeStyle = context.darkMode ? 'rgba(113, 113, 122, 0.5)' : 'rgba(212, 212, 216, 0.9)';
    ctx.lineWidth = 1.5 / Math.max(0.5, context.zoom);
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 6);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  },

  getBounds(element: ImageElement): Bounds {
    return element.bounds;
  },

  hitTest(element: ImageElement, worldPoint: Point2D, threshold: number): boolean {
    const [px, py] = worldPoint;
    return (
      px >= element.x - threshold &&
      px <= element.x + element.width + threshold &&
      py >= element.y - threshold &&
      py <= element.y + element.height + threshold
    );
  },

  transform(element: ImageElement, spec: TransformSpec): ImageElement {
    const isMoveOnly = spec.scaleX === 1 && spec.scaleY === 1;
    if (isMoveOnly) {
      const nx = quantizeCoord(element.x + spec.dx);
      const ny = quantizeCoord(element.y + spec.dy);
      return {
        ...element,
        x: nx,
        y: ny,
        bounds: computeImageBounds(nx, ny, element.width, element.height),
      };
    }

    // Aspect-ratio-preserving corner resize
    const uniformScale = Math.max(
      40 / Math.max(1, element.width),
      (Math.abs(spec.scaleX) + Math.abs(spec.scaleY)) / 2
    );
    const nw = quantizeCoord(Math.max(40, element.width * uniformScale));
    const nh = quantizeCoord(Math.max(40 / Math.max(0.1, element.aspectRatio), nw / element.aspectRatio));

    const nx =
      element.x < spec.originX
        ? quantizeCoord(spec.originX - (spec.originX - element.x) * (nw / element.width))
        : quantizeCoord(spec.originX + (element.x - spec.originX) * (nw / element.width));
    const ny =
      element.y < spec.originY
        ? quantizeCoord(spec.originY - (spec.originY - element.y) * (nh / element.height))
        : quantizeCoord(spec.originY + (element.y - spec.originY) * (nh / element.height));

    return {
      ...element,
      x: nx,
      y: ny,
      width: nw,
      height: nh,
      bounds: computeImageBounds(nx, ny, nw, nh),
    };
  },

  serialize(element: ImageElement): Record<string, unknown> {
    return {
      id: element.id,
      type: element.type,
      a: element.assetId,
      x: quantizeCoord(element.x),
      y: quantizeCoord(element.y),
      w: quantizeCoord(element.width),
      h: quantizeCoord(element.height),
      ar: Math.round(element.aspectRatio * 1000) / 1000,
      ...(element.locked ? { l: 1 } : {}),
    };
  },

  deserialize(raw: Record<string, unknown>): ImageElement {
    const assetId = typeof raw.a === 'string' ? raw.a : '';
    const x = quantizeCoord(typeof raw.x === 'number' ? raw.x : 0);
    const y = quantizeCoord(typeof raw.y === 'number' ? raw.y : 0);
    const width = quantizeCoord(typeof raw.w === 'number' ? Math.max(20, raw.w) : 200);
    const height = quantizeCoord(typeof raw.h === 'number' ? Math.max(20, raw.h) : 200);
    const aspectRatio =
      typeof raw.ar === 'number' && raw.ar > 0 ? raw.ar : width / Math.max(1, height);
    const locked = Boolean(raw.l);

    return {
      id: typeof raw.id === 'string' ? raw.id : '',
      type: 'image',
      assetId,
      x,
      y,
      width,
      height,
      aspectRatio,
      ...(locked ? { locked: true } : {}),
      bounds: computeImageBounds(x, y, width, height),
    };
  },
};
