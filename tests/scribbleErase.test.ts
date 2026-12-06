import { describe, expect, it } from 'vitest';
import { computeStrokeBounds, type PointTuple, type ShapeElement, type StrokeElement } from '../src/engine';
import { detectScribbleEraseTargets } from '../src/engine/scribbleErase';

describe('detectScribbleEraseTargets', () => {
  const existingStroke: StrokeElement = {
    id: 'target-1',
    type: 'stroke',
    color: '#111827',
    size: 4,
    opacity: 1,
    points: [
      [100, 100, 0.5],
      [220, 100, 0.5],
    ],
    bounds: computeStrokeBounds(
      [
        [100, 100, 0.5],
        [220, 100, 0.5],
      ],
      4
    ),
  };

  const scribble: PointTuple[] = [
    [120, 80, 0.5],
    [140, 120, 0.5],
    [145, 80, 0.5],
    [165, 120, 0.5],
    [170, 80, 0.5],
    [190, 120, 0.5],
    [195, 80, 0.5],
    [210, 120, 0.5],
  ];

  it('detects a back-and-forth scribble over an existing stroke', () => {
    const bounds = computeStrokeBounds(scribble, 4);
    const hits = detectScribbleEraseTargets(scribble, [existingStroke], bounds, 12);
    expect(Array.from(hits)).toEqual(['target-1']);
  });

  it('erases Hold-to-Snap pen shapes (fromPen: true) on scribble-to-erase', () => {
    const penRect: ShapeElement = {
      id: 'pen-rect-1',
      type: 'shape',
      shape: 'rect',
      x: 100,
      y: 90,
      width: 120,
      height: 60,
      strokeColor: '#111827',
      strokeWidth: 4,
      fromPen: true,
      bounds: [96, 86, 224, 154],
    };
    const bounds = computeStrokeBounds(scribble, 4);
    const hits = detectScribbleEraseTargets(scribble, [penRect], bounds, 12);
    expect(Array.from(hits)).toEqual(['pen-rect-1']);
  });

  it('does not trigger on a normal straight line or writing across a stroke', () => {
    const line: PointTuple[] = [
      [100, 80, 0.5],
      [120, 90, 0.5],
      [140, 100, 0.5],
      [160, 110, 0.5],
      [180, 120, 0.5],
      [200, 130, 0.5],
    ];
    const bounds = computeStrokeBounds(line, 4);
    const hits = detectScribbleEraseTargets(line, [existingStroke], bounds, 12);
    expect(hits.size).toBe(0);
  });
});
