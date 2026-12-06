import { describe, expect, it, vi } from 'vitest';
import { computeStrokeBounds, EraserTool } from '../src/engine';
import type { CanvasElement, StrokeElement } from '../src/engine/types';
import type { ToolContext } from '../src/engine/tools/types';

describe('EraserTool stroke mode', () => {
  it('erases a stroke when dragged across its midpoint', () => {
    const stroke: StrokeElement = {
      id: 'stroke-1',
      type: 'stroke',
      color: '#2563eb',
      size: 4,
      opacity: 1,
      points: [
        [300, 300, 0.5],
        [450, 350, 0.5],
      ],
      bounds: computeStrokeBounds(
        [
          [300, 300, 0.5],
          [450, 350, 0.5],
        ],
        4
      ),
    };

    const elements: CanvasElement[] = [stroke];
    const commitErase = vi.fn();
    const setHiddenElementIds = vi.fn();

    const ctx = {
      getCamera: () => ({ x: 0, y: 0, zoom: 1 }),
      getElements: () => elements,
      getEraserConfig: () => ({ mode: 'stroke' as const, size: 28 }),
      setHiddenElementIds,
      markCommittedDirty: vi.fn(),
      requestRender: vi.fn(),
      commitErase,
    } as unknown as ToolContext;

    const tool = new EraserTool();
    tool.onPointerDown(
      { worldX: 375, worldY: 290, screenX: 375, screenY: 290, pressure: 0.5, pointerType: 'mouse', shiftKey: false },
      ctx
    );
    tool.onPointerMove(
      [{ worldX: 375, worldY: 360, screenX: 375, screenY: 360, pressure: 0.5, pointerType: 'mouse', shiftKey: false }],
      ctx
    );
    tool.onPointerUp(
      { worldX: 375, worldY: 360, screenX: 375, screenY: 360, pressure: 0.5, pointerType: 'mouse', shiftKey: false },
      ctx
    );

    expect(commitErase).toHaveBeenCalledTimes(1);
    expect(Array.from(commitErase.mock.calls[0][0] as Set<string>)).toEqual(['stroke-1']);
  });
});
