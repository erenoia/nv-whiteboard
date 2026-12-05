import { clamp, quantizeCoord, resolveThemeColor } from '../math';
import type { ElementHandler, RenderContext } from '../registry';
import { layoutWrappedText, renderWrappedText } from '../textLayout';
import type { Bounds, Point2D, TextElement, TransformSpec } from '../types';

export const TEXT_SIZE_PRESETS = {
  s: 18,
  m: 26,
  l: 38,
} as const;

export const TEXT_COLOR_OPTIONS = [
  '#111827',
  '#4B5563',
  '#2563EB',
  '#16A34A',
  '#DC2626',
  '#9333EA',
  '#FFFFFF',
] as const;

export const DEFAULT_TEXT_WIDTH = 260;

export function computeTextBounds(
  x: number,
  y: number,
  width: number,
  text: string,
  fontSize: number
): { height: number; bounds: Bounds } {
  const layout = layoutWrappedText(text || ' ', width, fontSize);
  const height = quantizeCoord(Math.max(fontSize * 1.4, layout.totalHeight));
  return {
    height,
    bounds: [
      quantizeCoord(x),
      quantizeCoord(y),
      quantizeCoord(x + width),
      quantizeCoord(y + height),
    ],
  };
}

export const textElementHandler: ElementHandler<TextElement> = {
  type: 'text',

  render(ctx: CanvasRenderingContext2D, element: TextElement, context: RenderContext): void {
    if (!element.text) return;
    renderWrappedText(
      ctx,
      element.text,
      element.x,
      element.y,
      element.width,
      element.fontSize,
      resolveThemeColor(element.color, context.darkMode)
    );
  },

  getBounds(element: TextElement): Bounds {
    return element.bounds;
  },

  hitTest(element: TextElement, worldPoint: Point2D, threshold: number): boolean {
    const [px, py] = worldPoint;
    return (
      px >= element.x - threshold &&
      px <= element.x + element.width + threshold &&
      py >= element.y - threshold &&
      py <= element.y + element.height + threshold
    );
  },

  transform(element: TextElement, spec: TransformSpec): TextElement {
    const nx = quantizeCoord(spec.originX + (element.x - spec.originX) * spec.scaleX + spec.dx);
    const ny = quantizeCoord(spec.originY + (element.y - spec.originY) * spec.scaleY + spec.dy);
    const nw = quantizeCoord(Math.max(80, element.width * Math.abs(spec.scaleX)));
    const nextFontSize = clamp(
      Math.round(element.fontSize * Math.abs(spec.scaleY) * 10) / 10,
      10,
      120
    );
    const measured = computeTextBounds(nx, ny, nw, element.text, nextFontSize);
    return {
      ...element,
      x: nx,
      y: ny,
      width: nw,
      height: measured.height,
      fontSize: nextFontSize,
      bounds: measured.bounds,
    };
  },

  serialize(element: TextElement): Record<string, unknown> {
    return {
      id: element.id,
      type: element.type,
      x: quantizeCoord(element.x),
      y: quantizeCoord(element.y),
      w: quantizeCoord(element.width),
      fs: element.fontSize,
      c: element.color,
      t: element.text,
      ...(element.locked ? { l: 1 } : {}),
    };
  },

  deserialize(raw: Record<string, unknown>): TextElement {
    const x = quantizeCoord(typeof raw.x === 'number' ? raw.x : 0);
    const y = quantizeCoord(typeof raw.y === 'number' ? raw.y : 0);
    const width = quantizeCoord(
      typeof raw.w === 'number' ? Math.max(80, raw.w) : DEFAULT_TEXT_WIDTH
    );
    const fontSize =
      typeof raw.fs === 'number' ? clamp(raw.fs, 10, 120) : TEXT_SIZE_PRESETS.m;
    const color = typeof raw.c === 'string' ? raw.c : '#111827';
    const text = typeof raw.t === 'string' ? raw.t : '';
    const locked = Boolean(raw.l);
    const measured = computeTextBounds(x, y, width, text, fontSize);

    return {
      id: typeof raw.id === 'string' ? raw.id : '',
      type: 'text',
      x,
      y,
      width,
      height: measured.height,
      fontSize,
      color,
      text,
      ...(locked ? { locked: true } : {}),
      bounds: measured.bounds,
    };
  },
};
