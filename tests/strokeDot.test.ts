import { describe, expect, it } from 'vitest';
import { computeStrokeBounds, type StrokeElement } from '../src/engine';
import { exportBoardSvgString } from '../src/engine/svgExporter';

describe('Single-tap dot strokes', () => {
  it('renders a symmetric circular dot in SVG instead of a tilted polygon', () => {
    const dotStroke: StrokeElement = {
      id: 'dot-1',
      type: 'stroke',
      color: '#111827',
      size: 16,
      opacity: 1,
      points: [
        [200, 200, 0.5],
        [200.5, 200.5, 0.5],
      ],
      bounds: computeStrokeBounds(
        [
          [200, 200, 0.5],
          [200.5, 200.5, 0.5],
        ],
        16
      ),
    };

    const svg = exportBoardSvgString([dotStroke], { theme: 'light' });
    expect(svg).toBeTruthy();
    expect(svg).toContain('<circle cx="200.00" cy="200.00"');
    expect(svg).not.toContain('<path');
  });

  it('preserves true world radius for size=1 dots without inflating to 2px', () => {
    const tinyDot: StrokeElement = {
      id: 'dot-tiny',
      type: 'stroke',
      color: '#111827',
      size: 1,
      opacity: 1,
      points: [[100, 100, 0.5]],
      bounds: computeStrokeBounds([[100, 100, 0.5]], 1),
    };

    const svg = exportBoardSvgString([tinyDot], { theme: 'light' });
    expect(svg).toContain('<circle cx="100.00" cy="100.00" r="0.49"');
  });
});
