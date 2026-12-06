import type { TranslationDictionary } from '../../i18n/en';
import { clamp, quantizeCoord } from '../math';
import type { ElementHandler, RenderContext } from '../registry';
import { renderWrappedText } from '../textLayout';
import type { Bounds, Point2D, StickyNoteElement, TransformSpec } from '../types';

export type StickyColorKey = keyof TranslationDictionary['selection']['stickyColors'];

export const STICKY_NOTE_COLORS: readonly { key: StickyColorKey; hex: string }[] = [
  { key: 'yellow', hex: '#FEF08A' },
  { key: 'pink', hex: '#FBCFE8' },
  { key: 'blue', hex: '#BAE6FD' },
  { key: 'green', hex: '#BBF7D0' },
  { key: 'lavender', hex: '#E9D5FF' },
] as const;

export const DEFAULT_STICKY_SIZE = 200;
export const STICKY_PADDING = 16;

export function getStickyNoteFontSize(width: number, height: number): number {
  return Math.round(clamp(Math.min(width, height) * 0.088, 13, 36));
}

export function computeStickyBounds(x: number, y: number, width: number, height: number): Bounds {
  return [
    quantizeCoord(x),
    quantizeCoord(y),
    quantizeCoord(x + width),
    quantizeCoord(y + height),
  ];
}

export const stickyNoteElementHandler: ElementHandler<StickyNoteElement> = {
  type: 'sticky-note',

  render(ctx: CanvasRenderingContext2D, element: StickyNoteElement, context: RenderContext): void {
    const { x, y, width, height, color, text } = element;

    ctx.save();
    ctx.shadowColor = context.darkMode ? 'rgba(0, 0, 0, 0.48)' : 'rgba(15, 23, 42, 0.14)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 6);
    ctx.fill();
    ctx.restore();

    // Subtle crisp border
    ctx.save();
    ctx.strokeStyle = context.darkMode ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 1 / Math.max(0.5, context.zoom);
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 6);
    ctx.stroke();
    ctx.restore();

    if (text.trim().length > 0) {
      const fontSize = getStickyNoteFontSize(width, height);
      const innerW = Math.max(24, width - STICKY_PADDING * 2);
      const innerH = Math.max(20, height - STICKY_PADDING * 2);
      const maxLines = Math.max(1, Math.floor(innerH / (fontSize * 1.32)));

      ctx.save();
      ctx.beginPath();
      ctx.rect(x + STICKY_PADDING, y + STICKY_PADDING, innerW, innerH);
      ctx.clip();
      renderWrappedText(
        ctx,
        text,
        x + STICKY_PADDING,
        y + STICKY_PADDING,
        innerW,
        fontSize,
        '#1F2937',
        maxLines
      );
      ctx.restore();
    }
  },

  getBounds(element: StickyNoteElement): Bounds {
    return element.bounds;
  },

  hitTest(element: StickyNoteElement, worldPoint: Point2D, threshold: number): boolean {
    const [px, py] = worldPoint;
    return (
      px >= element.x - threshold &&
      px <= element.x + element.width + threshold &&
      py >= element.y - threshold &&
      py <= element.y + element.height + threshold
    );
  },

  transform(element: StickyNoteElement, spec: TransformSpec): StickyNoteElement {
    const nw = quantizeCoord(Math.max(80, element.width * Math.abs(spec.scaleX)));
    const nh = quantizeCoord(Math.max(80, element.height * Math.abs(spec.scaleY)));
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
      bounds: computeStickyBounds(nx, ny, nw, nh),
    };
  },

  serialize(element: StickyNoteElement): Record<string, unknown> {
    return {
      id: element.id,
      type: element.type,
      x: quantizeCoord(element.x),
      y: quantizeCoord(element.y),
      w: quantizeCoord(element.width),
      h: quantizeCoord(element.height),
      c: element.color,
      t: element.text,
      ...(element.locked ? { l: 1 } : {}),
    };
  },

  deserialize(raw: Record<string, unknown>): StickyNoteElement {
    const x = quantizeCoord(typeof raw.x === 'number' ? raw.x : 0);
    const y = quantizeCoord(typeof raw.y === 'number' ? raw.y : 0);
    const width = quantizeCoord(typeof raw.w === 'number' ? Math.max(80, raw.w) : DEFAULT_STICKY_SIZE);
    const height = quantizeCoord(
      typeof raw.h === 'number' ? Math.max(80, raw.h) : DEFAULT_STICKY_SIZE
    );
    const color = typeof raw.c === 'string' ? raw.c : STICKY_NOTE_COLORS[0].hex;
    const text = typeof raw.t === 'string' ? raw.t : '';
    const locked = Boolean(raw.l);

    return {
      id: typeof raw.id === 'string' ? raw.id : '',
      type: 'sticky-note',
      x,
      y,
      width,
      height,
      color,
      text,
      ...(locked ? { locked: true } : {}),
      bounds: computeStickyBounds(x, y, width, height),
    };
  },
};
