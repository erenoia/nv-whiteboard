import { clamp, quantizeCoord, resolveThemeColor, screenToWorld } from '../math';
import type { ElementHandler, RenderContext } from '../registry';
import { layoutWrappedText, renderWrappedText } from '../textLayout';
import type {
  Bounds,
  CameraState,
  CanvasElement,
  Point2D,
  TextElement,
  TransformSpec,
} from '../types';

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
export const DEFAULT_INSERT_FONT_SIZE = 24;

/**
 * Picks an insertion font size matching text already written on the board
 * (preferring text currently visible in the viewport), or falls back to
 * `DEFAULT_INSERT_FONT_SIZE` (24px) when the board has no text/formulas.
 */
export function resolveBoardInsertFontSize(
  elements: readonly CanvasElement[],
  camera: CameraState,
  viewportW = typeof window !== 'undefined' ? window.innerWidth : 1024,
  viewportH = typeof window !== 'undefined' ? window.innerHeight : 768
): number {
  const candidates: Array<{ fontSize: number; bounds: Bounds }> = [];

  for (const el of elements) {
    if (el.type === 'text' && el.text.trim().length > 0) {
      candidates.push({ fontSize: el.fontSize, bounds: el.bounds });
    }
  }

  if (candidates.length === 0) {
    for (const el of elements) {
      if (el.type === 'formula') {
        candidates.push({
          fontSize: DEFAULT_INSERT_FONT_SIZE * (el.scale || 1),
          bounds: el.bounds,
        });
      }
    }
  }

  if (candidates.length === 0) {
    return DEFAULT_INSERT_FONT_SIZE;
  }

  const [vx0, vy0] = screenToWorld(0, 0, camera);
  const [vx1, vy1] = screenToWorld(viewportW, viewportH, camera);
  const inView = candidates.filter(
    ({ bounds }) =>
      bounds[2] >= vx0 && bounds[0] <= vx1 && bounds[3] >= vy0 && bounds[1] <= vy1
  );

  const pool = inView.length > 0 ? inView : candidates;
  const sorted = pool.map((c) => c.fontSize).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const rawSize =
    sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

  return clamp(Math.round(rawSize * 2) / 2, 10, 120);
}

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
    const nw = quantizeCoord(Math.max(80, element.width * Math.abs(spec.scaleX)));
    const appliedScaleX = element.width > 0 ? nw / element.width : 1;
    const nx =
      element.x < spec.originX
        ? quantizeCoord(spec.originX - (spec.originX - element.x) * appliedScaleX + spec.dx)
        : quantizeCoord(spec.originX + (element.x - spec.originX) * spec.scaleX + spec.dx);
    const nextFontSize = clamp(
      Math.round(element.fontSize * Math.abs(spec.scaleY) * 10) / 10,
      10,
      120
    );
    const preliminaryY = quantizeCoord(
      spec.originY + (element.y - spec.originY) * spec.scaleY + spec.dy
    );
    let measured = computeTextBounds(nx, preliminaryY, nw, element.text, nextFontSize);
    let ny = preliminaryY;
    if (spec.dx === 0 && spec.dy === 0 && element.y < spec.originY) {
      const scaledHeight = element.height * Math.abs(spec.scaleY);
      if (Math.abs(measured.height - scaledHeight) > 0.5) {
        const anchorBottom =
          spec.originY - (spec.originY - (element.y + element.height)) * Math.abs(spec.scaleY);
        ny = quantizeCoord(anchorBottom - measured.height);
        measured = computeTextBounds(nx, ny, nw, element.text, nextFontSize);
      }
    }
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
