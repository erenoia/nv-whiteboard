import { createElementId, pointInBounds, quantizeCoord } from '../math';
import type { ElementHandler, RenderContext } from '../registry';
import type { Bounds, ChecklistElement, ChecklistItem, Point2D, TransformSpec } from '../types';

export const DEFAULT_CHECKLIST_WIDTH = 260;
export const CHECKLIST_HEADER_HEIGHT = 44;
export const CHECKLIST_ROW_HEIGHT = 30;
export const CHECKLIST_PADDING_BOTTOM = 14;

export function computeChecklistHeight(itemCount: number): number {
  const rows = Math.max(1, itemCount);
  return CHECKLIST_HEADER_HEIGHT + rows * CHECKLIST_ROW_HEIGHT + CHECKLIST_PADDING_BOTTOM;
}

export function computeChecklistBounds(x: number, y: number, width: number, height: number): Bounds {
  return [
    quantizeCoord(x),
    quantizeCoord(y),
    quantizeCoord(x + width),
    quantizeCoord(y + height),
  ];
}

/**
 * Returns the index of the checklist item whose checkbox was clicked, or -1 if none.
 */
export function hitTestChecklistCheckbox(element: ChecklistElement, worldPt: Point2D): number {
  const [px, py] = worldPt;
  const cbLeft = element.x + 12;
  const cbRight = element.x + 38;
  if (px < cbLeft || px > cbRight) return -1;

  for (let i = 0; i < element.items.length; i++) {
    const rowTop = element.y + CHECKLIST_HEADER_HEIGHT + i * CHECKLIST_ROW_HEIGHT;
    const rowBottom = rowTop + CHECKLIST_ROW_HEIGHT;
    if (py >= rowTop && py <= rowBottom) {
      return i;
    }
  }
  return -1;
}

export const checklistElementHandler: ElementHandler<ChecklistElement> = {
  type: 'checklist',

  render(ctx: CanvasRenderingContext2D, element: ChecklistElement, context: RenderContext): void {
    const { x, y, width, height, title, items } = element;
    const dark = context.darkMode;

    ctx.save();
    ctx.shadowColor = dark ? 'rgba(0, 0, 0, 0.48)' : 'rgba(15, 23, 42, 0.12)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = dark ? '#1E293B' : '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 12);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(15, 23, 42, 0.12)';
    ctx.lineWidth = 1.2 / Math.max(0.5, context.zoom);
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 12);
    ctx.stroke();

    // Header
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    ctx.clip();

    const doneCount = items.filter((it) => it.done).length;
    ctx.fillStyle = dark ? '#F8FAFC' : '#0F172A';
    ctx.font = '600 14px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(title || 'Checklist', x + 14, y + 20, width - 64);

    // Progress pill
    ctx.fillStyle = dark ? '#94A3B8' : '#64748B';
    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${doneCount}/${items.length}`, x + width - 14, y + 20);
    ctx.textAlign = 'left';

    // Divider
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(15, 23, 42, 0.08)';
    ctx.beginPath();
    ctx.moveTo(x + 12, y + CHECKLIST_HEADER_HEIGHT - 4);
    ctx.lineTo(x + width - 12, y + CHECKLIST_HEADER_HEIGHT - 4);
    ctx.stroke();

    // Items
    ctx.font = '400 13px system-ui, -apple-system, sans-serif';
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const rowCenterY = y + CHECKLIST_HEADER_HEIGHT + i * CHECKLIST_ROW_HEIGHT + CHECKLIST_ROW_HEIGHT / 2;
      const boxSize = 15;
      const bx = x + 14;
      const by = rowCenterY - boxSize / 2;

      ctx.beginPath();
      ctx.roundRect(bx, by, boxSize, boxSize, 4);
      if (item.done) {
        ctx.fillStyle = '#2563EB';
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(bx + 3.5, by + 7.5);
        ctx.lineTo(bx + 6.5, by + 10.5);
        ctx.lineTo(bx + 11.5, by + 4.5);
        ctx.stroke();
      } else {
        ctx.strokeStyle = dark ? '#64748B' : '#94A3B8';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      ctx.fillStyle = item.done
        ? dark
          ? '#64748B'
          : '#94A3B8'
        : dark
          ? '#E2E8F0'
          : '#1E293B';
      const textX = bx + boxSize + 10;
      const maxTextW = Math.max(20, width - (textX - x) - 12);
      ctx.fillText(item.text, textX, rowCenterY, maxTextW);

      if (item.done && item.text.trim().length > 0) {
        const textW = Math.min(maxTextW, ctx.measureText(item.text).width);
        ctx.strokeStyle = dark ? '#64748B' : '#94A3B8';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(textX, rowCenterY);
        ctx.lineTo(textX + textW, rowCenterY);
        ctx.stroke();
      }
    }

    ctx.restore();
  },

  getBounds(element: ChecklistElement): Bounds {
    return element.bounds;
  },

  hitTest(element: ChecklistElement, worldPoint: Point2D, threshold: number): boolean {
    return pointInBounds(worldPoint, element.bounds, threshold);
  },

  transform(element: ChecklistElement, spec: TransformSpec): ChecklistElement {
    const nextW = quantizeCoord(Math.max(180, element.width * Math.abs(spec.scaleX)));
    const minH = computeChecklistHeight(element.items.length);
    const nextH = quantizeCoord(Math.max(minH, element.height * Math.abs(spec.scaleY)));
    const appliedScaleX = element.width > 0 ? nextW / element.width : 1;
    const appliedScaleY = element.height > 0 ? nextH / element.height : 1;
    const nextX =
      element.x < spec.originX
        ? quantizeCoord(spec.originX - (spec.originX - element.x) * appliedScaleX + spec.dx)
        : quantizeCoord(spec.originX + (element.x - spec.originX) * spec.scaleX + spec.dx);
    const nextY =
      element.y < spec.originY
        ? quantizeCoord(spec.originY - (spec.originY - element.y) * appliedScaleY + spec.dy)
        : quantizeCoord(spec.originY + (element.y - spec.originY) * spec.scaleY + spec.dy);
    return {
      ...element,
      x: nextX,
      y: nextY,
      width: nextW,
      height: nextH,
      bounds: computeChecklistBounds(nextX, nextY, nextW, nextH),
    };
  },

  serialize(element: ChecklistElement): Record<string, unknown> {
    return {
      id: element.id,
      type: element.type,
      x: quantizeCoord(element.x),
      y: quantizeCoord(element.y),
      w: quantizeCoord(element.width),
      h: quantizeCoord(element.height),
      title: element.title,
      items: element.items.map((it) => ({ id: it.id, text: it.text, done: it.done ? 1 : 0 })),
      ...(element.locked ? { l: 1 } : {}),
    };
  },

  deserialize(raw: Record<string, unknown>): ChecklistElement {
    const x = quantizeCoord(typeof raw.x === 'number' ? raw.x : 0);
    const y = quantizeCoord(typeof raw.y === 'number' ? raw.y : 0);
    const rawItems = Array.isArray(raw.items) ? raw.items : [];
    const items: ChecklistItem[] = rawItems
      .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
      .map((it) => ({
        id: typeof it.id === 'string' && it.id ? it.id : createElementId(),
        text: typeof it.text === 'string' ? it.text : '',
        done: Boolean(it.done),
      }));
    const width = quantizeCoord(typeof raw.w === 'number' ? Math.max(180, raw.w) : DEFAULT_CHECKLIST_WIDTH);
    const height = quantizeCoord(
      typeof raw.h === 'number' ? Math.max(computeChecklistHeight(items.length), raw.h) : computeChecklistHeight(items.length)
    );
    return {
      id: typeof raw.id === 'string' ? raw.id : '',
      type: 'checklist',
      x,
      y,
      width,
      height,
      title: typeof raw.title === 'string' ? raw.title : 'Checklist',
      items,
      ...(raw.l ? { locked: true } : {}),
      bounds: computeChecklistBounds(x, y, width, height),
    };
  },
};
