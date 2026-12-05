import {
  computeTextBounds,
  DEFAULT_TEXT_WIDTH,
  TEXT_SIZE_PRESETS,
} from '../elements/textElement';
import { createElementId, quantizeCoord } from '../math';
import type { TextElement } from '../types';
import type { ToolContext, ToolHandler, ToolInputPoint } from './types';

export class TextTool implements ToolHandler {
  readonly id = 'text';
  readonly cursor = 'text';

  onPointerDown(pt: ToolInputPoint, ctx: ToolContext): void {
    const fontSize = TEXT_SIZE_PRESETS.m;
    const x = quantizeCoord(pt.worldX);
    const y = quantizeCoord(pt.worldY - fontSize * 0.65);
    const id = createElementId();
    const measured = computeTextBounds(x, y, DEFAULT_TEXT_WIDTH, '', fontSize);
    const color = ctx.getTheme() === 'dark' ? '#F4F4F5' : '#111827';

    const textEl: TextElement = {
      id,
      type: 'text',
      x,
      y,
      width: DEFAULT_TEXT_WIDTH,
      height: measured.height,
      fontSize,
      color,
      text: '',
      bounds: measured.bounds,
    };

    ctx.commitElement(textEl);
    ctx.setSelectedIds([id]);
    ctx.switchToTool('select');
    ctx.setEditingElementId(id);
    ctx.requestRender();
  }

  onPointerMove(): void {}
  onPointerUp(): void {}
  onPointerCancel(): void {}
}
