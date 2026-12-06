import { describe, expect, it } from 'vitest';
import {
  computeShapeBounds,
  findBindingTarget,
  getElementAnchorPoint,
  resolveBoundConnectors,
  type ShapeElement,
} from '../src/engine';

describe('Smart Connectors', () => {
  const boxA: ShapeElement = {
    id: 'box-a',
    type: 'shape',
    shape: 'rect',
    x: 0,
    y: 0,
    width: 100,
    height: 60,
    strokeColor: '#111827',
    strokeWidth: 3,
    bounds: [0, 0, 100, 60],
  };

  const boxB: ShapeElement = {
    id: 'box-b',
    type: 'shape',
    shape: 'rect',
    x: 300,
    y: 0,
    width: 100,
    height: 60,
    strokeColor: '#111827',
    strokeWidth: 3,
    bounds: [300, 0, 400, 60],
  };

  const arrow: ShapeElement = {
    id: 'arrow-1',
    type: 'shape',
    shape: 'arrow',
    x: 100,
    y: 30,
    x2: 300,
    y2: 30,
    width: 200,
    height: 0,
    strokeColor: '#111827',
    strokeWidth: 3,
    startBinding: { elementId: 'box-a' },
    endBinding: { elementId: 'box-b' },
    bounds: [90, 20, 310, 40],
  };

  it('finds bindable targets near endpoints and anchors to box edge', () => {
    const hit = findBindingTarget([50, 30], [boxA, boxB, arrow]);
    expect(hit?.id).toBe('box-a');
    const anchor = getElementAnchorPoint(boxA, [350, 30]);
    expect(anchor).toEqual([100, 30]);
  });

  it('updates bound arrow endpoints when a connected box moves', () => {
    const movedBoxB: ShapeElement = {
      ...boxB,
      x: 300,
      y: 200,
      bounds: [300, 200, 400, 260],
    };
    movedBoxB.bounds = computeShapeBounds(movedBoxB);

    const extras = resolveBoundConnectors([movedBoxB], [boxA, boxB, arrow]);
    expect(extras).toHaveLength(1);
    const updatedArrow = extras[0] as ShapeElement;
    expect(updatedArrow.id).toBe('arrow-1');
    expect(updatedArrow.x2).toBeGreaterThanOrEqual(294);
    expect(updatedArrow.x2).toBeLessThanOrEqual(302);
    expect(updatedArrow.y2).toBeGreaterThan(150);
  });
});
