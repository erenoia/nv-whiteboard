import { describe, expect, it } from 'vitest';
import { computeStrokeBounds, type ShapeElement, type StrokeElement } from '../src/engine';
import { exportBoardSvgString } from '../src/engine/svgExporter';

describe('exportBoardSvgString', () => {
  it('exports strokes and shapes as crisp SVG vector paths', () => {
    const stroke: StrokeElement = {
      id: 's1',
      type: 'stroke',
      color: '#2563EB',
      size: 6,
      opacity: 1,
      points: [
        [10, 10, 0.5],
        [40, 20, 0.5],
        [80, 30, 0.5],
      ],
      bounds: computeStrokeBounds(
        [
          [10, 10, 0.5],
          [40, 20, 0.5],
          [80, 30, 0.5],
        ],
        6
      ),
    };
    const rect: ShapeElement = {
      id: 'r1',
      type: 'shape',
      shape: 'rect',
      x: 100,
      y: 20,
      width: 120,
      height: 60,
      strokeColor: '#111827',
      strokeWidth: 3,
      bounds: [98, 18, 222, 82],
    };

    const svg = exportBoardSvgString([stroke, rect], { theme: 'light', transparentBg: false });
    expect(svg).toBeTruthy();
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('<path d="M');
    expect(svg).toContain('<rect x="100" y="20" width="120" height="60"');
  });
});
