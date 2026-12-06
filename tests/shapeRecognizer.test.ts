import { describe, expect, it } from 'vitest';
import { recognizePenShape } from '../src/engine/shapeRecognizer';
import type { PointTuple } from '../src/engine/types';

const style = { id: 'shape-1', color: '#111827', strokeWidth: 4, opacity: 1 };

function makeLinePoints(x0: number, y0: number, x1: number, y1: number, steps = 20): PointTuple[] {
  const pts: PointTuple[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 0.5]);
  }
  return pts;
}

function makeCirclePoints(cx: number, cy: number, r: number, steps = 48): PointTuple[] {
  const pts: PointTuple[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.5]);
  }
  return pts;
}

function makeRectPoints(x: number, y: number, w: number, h: number): PointTuple[] {
  return [
    ...makeLinePoints(x, y, x + w, y, 8),
    ...makeLinePoints(x + w, y, x + w, y + h, 8),
    ...makeLinePoints(x + w, y + h, x, y + h, 8),
    ...makeLinePoints(x, y + h, x, y, 8),
  ];
}

describe('shapeRecognizer', () => {
  it('recognizes a straight line', () => {
    const res = recognizePenShape(makeLinePoints(0, 0, 200, 100), 1, style);
    expect(res?.shape).toBe('line');
  });

  it('recognizes a circle/ellipse', () => {
    const res = recognizePenShape(makeCirclePoints(150, 150, 70), 1, style);
    expect(res?.shape).toBe('ellipse');
  });

  it('recognizes a rectangle', () => {
    const res = recognizePenShape(makeRectPoints(50, 50, 160, 100), 1, style);
    expect(res?.shape).toBe('rect');
  });
});
