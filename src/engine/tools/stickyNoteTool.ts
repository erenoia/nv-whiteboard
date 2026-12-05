import {
  computeStickyBounds,
  DEFAULT_STICKY_SIZE,
  STICKY_NOTE_COLORS,
} from '../elements/stickyNoteElement';
import { createElementId, quantizeCoord } from '../math';
import type { StickyNoteElement } from '../types';
import type { ToolContext, ToolHandler, ToolInputPoint } from './types';

export class StickyNoteTool implements ToolHandler {
  readonly id = 'sticky-note';
  readonly cursor = 'crosshair';

  onPointerDown(pt: ToolInputPoint, ctx: ToolContext): void {
    const x = quantizeCoord(pt.worldX - DEFAULT_STICKY_SIZE / 2);
    const y = quantizeCoord(pt.worldY - DEFAULT_STICKY_SIZE / 2);
    const id = createElementId();

    const note: StickyNoteElement = {
      id,
      type: 'sticky-note',
      x,
      y,
      width: DEFAULT_STICKY_SIZE,
      height: DEFAULT_STICKY_SIZE,
      color: STICKY_NOTE_COLORS[0].hex,
      text: '',
      bounds: computeStickyBounds(x, y, DEFAULT_STICKY_SIZE, DEFAULT_STICKY_SIZE),
    };

    ctx.commitElement(note);
    ctx.setSelectedIds([id]);
    ctx.switchToTool('select');
    ctx.setEditingElementId(id);
    ctx.requestRender();
  }

  onPointerMove(): void {}
  onPointerUp(): void {}
  onPointerCancel(): void {}
}
