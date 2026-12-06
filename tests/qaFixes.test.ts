import { describe, expect, it } from 'vitest';
import {
  computeChecklistBounds,
  computeShapeBounds,
  computeStrokeBounds,
  deserializeBoard,
  elementRegistry,
  evaluateMathExpression,
  serializeBoard,
  type ChecklistElement,
  type EraserElement,
  type FormulaElement,
  type GraphElement,
  type ShapeElement,
  type StampElement,
  type StrokeElement,
} from '../src/engine';
import { exportBoardSvgString } from '../src/engine/svgExporter';
import { detectScribbleEraseTargets } from '../src/engine/scribbleErase';
import {
  mapCharInSuperscriptMode,
  normalizeLatexDelimiters,
  processSuperscriptInputChange,
} from '../src/utils/mathFormat';
import { expandUnicodeSuperscripts } from '../src/utils/mathFormat';

describe('deep QA regression fixes', () => {
  it('roundtrips checklist elements through serializeBoard and deserializeBoard', () => {
    const checklist: ChecklistElement = {
      id: 'chk-1',
      type: 'checklist',
      x: 40,
      y: 60,
      width: 240,
      height: 120,
      title: 'Study Tasks',
      items: [
        { id: 'i1', text: 'Read Chapter 1', done: true },
        { id: 'i2', text: 'Solve problems', done: false },
      ],
      bounds: computeChecklistBounds(40, 60, 240, 120),
    };

    const payload = serializeBoard([checklist]);
    const restored = deserializeBoard(payload);
    expect(restored).toHaveLength(1);
    expect(restored[0].type).toBe('checklist');
    if (restored[0].type === 'checklist') {
      expect(restored[0].title).toBe('Study Tasks');
      expect(restored[0].items).toEqual(checklist.items);
    }
  });

  it('hit-tests the interior of filled triangles and arrowhead wings', () => {
    const tri: ShapeElement = {
      id: 'tri-1',
      type: 'shape',
      shape: 'triangle',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      strokeColor: '#111827',
      strokeWidth: 3,
      fillEnabled: true,
      vertices: [
        [50, 0],
        [100, 100],
        [0, 100],
      ],
      bounds: [0, 0, 100, 100],
    };
    expect(elementRegistry.hitTest(tri, [50, 60], 4)).toBe(true);
    expect(elementRegistry.hitTest(tri, [5, 5], 2)).toBe(false);

    const arrow: ShapeElement = {
      id: 'arr-1',
      type: 'shape',
      shape: 'arrow',
      x: 0,
      y: 100,
      width: 100,
      height: 0,
      x2: 100,
      y2: 100,
      strokeColor: '#111827',
      strokeWidth: 10,
      bounds: [0, 0, 0, 0],
    };
    arrow.bounds = computeShapeBounds(arrow);
    // Arrowhead headLen = 32, wingAngle = 30 deg -> wing extends +-16px vertically around y=100
    expect(arrow.bounds[1]).toBeLessThan(100 - 16);
    expect(arrow.bounds[3]).toBeGreaterThan(100 + 16);
    const wingPtX = 100 - 32 * Math.cos(Math.PI / 6);
    const wingPtY = 100 - 32 * Math.sin(Math.PI / 6);
    expect(elementRegistry.hitTest(arrow, [wingPtX, wingPtY], 2)).toBe(true);
  });

  it('resizes rotated stamps along visual axes and keeps asymmetric formula resize anchored', () => {
    const stamp: StampElement = {
      id: 'st-1',
      type: 'stamp',
      stampId: 'number-line',
      x: 100,
      y: 100,
      width: 200,
      height: 48,
      rotation: 90,
      flipX: false,
      color: '#111827',
      strokeWidth: 2,
      bounds: [0, 0, 0, 0],
    };
    // Center is (200, 124); visual bounds at rot 90 are x:[176, 224], y:[24, 224]
    const resizedStamp = elementRegistry.transform(stamp, {
      dx: 0,
      dy: 0,
      originX: 176,
      originY: 24,
      scaleX: 1,
      scaleY: 2,
    });
    expect(resizedStamp.width).toBeCloseTo(400, 1);
    expect(resizedStamp.height).toBeCloseTo(48, 1);
    expect(resizedStamp.y + resizedStamp.height / 2 - resizedStamp.width / 2).toBeCloseTo(24, 1);

    const formula: FormulaElement = {
      id: 'fm-1',
      type: 'formula',
      latex: 'E = mc^2',
      x: 100,
      y: 100,
      width: 120,
      height: 60,
      scale: 1,
      color: '#111827',
      bounds: [100, 100, 220, 160],
    };
    // Dragging NW edge inward horizontally (origin SE = 220, 160): scaleX=0.5, scaleY=1 -> size stays 100%
    const resizedFormula = elementRegistry.transform(formula, {
      dx: 0,
      dy: 0,
      originX: 220,
      originY: 160,
      scaleX: 0.5,
      scaleY: 1,
    });
    expect(resizedFormula.x).toBe(100);
    expect(resizedFormula.width).toBe(120);
  });

  it('scales scribble-to-erase threshold by zoom so high-zoom scribbles still erase', () => {
    const stroke: StrokeElement = {
      id: 'target-highzoom',
      type: 'stroke',
      color: '#111827',
      size: 2,
      opacity: 1,
      points: [
        [100, 100, 0.5],
        [118, 100, 0.5],
      ],
      bounds: computeStrokeBounds(
        [
          [100, 100, 0.5],
          [118, 100, 0.5],
        ],
        2
      ),
    };
    // Small world-space scribble (~3.54 world units per zig-zag) valid at 800% zoom (zoom=8)
    const highZoomScribble: [number, number, number][] = [
      [102, 98.25, 0.5],
      [102.5, 101.75, 0.5],
      [103, 98.25, 0.5],
      [103.5, 101.75, 0.5],
      [104, 98.25, 0.5],
      [104.5, 101.75, 0.5],
      [105, 98.25, 0.5],
      [105.5, 101.75, 0.5],
      [106, 98.25, 0.5],
      [106.5, 101.75, 0.5],
    ];
    const bounds = computeStrokeBounds(highZoomScribble, 1);
    const hits = detectScribbleEraseTargets(highZoomScribble, [stroke], bounds, 10, 8);
    expect(Array.from(hits)).toEqual(['target-highzoom']);
    // At zoom = 1 with unscaled 6px segment threshold, tiny segments (< 6px) must NOT trigger scribble erase
    const hitsAtZoom1 = detectScribbleEraseTargets(highZoomScribble, [stroke], bounds, 10, 1);
    expect(hitsAtZoom1.size).toBe(0);
  });

  it('exports area eraser masks, graphs, and checklist checkmarks in SVG output', () => {
    const stroke: StrokeElement = {
      id: 's1',
      type: 'stroke',
      color: '#111827',
      size: 6,
      opacity: 1,
      points: [
        [0, 50, 0.5],
        [100, 50, 0.5],
      ],
      bounds: [0, 44, 100, 56],
    };
    const eraser: EraserElement = {
      id: 'er-1',
      type: 'eraser',
      size: 20,
      points: [
        [50, 30],
        [50, 70],
      ],
      bounds: [38, 18, 62, 82],
    };
    const graph: GraphElement = {
      id: 'g-1',
      type: 'graph',
      x: 120,
      y: 0,
      width: 200,
      height: 150,
      domain: [-5, 5],
      range: [-5, 5],
      expressions: [{ expr: 'x^2', color: '#2563EB' }],
      bounds: [116, -4, 324, 154],
    };
    const checklist: ChecklistElement = {
      id: 'c-1',
      type: 'checklist',
      x: 340,
      y: 0,
      width: 200,
      height: 110,
      title: 'Checklist',
      items: [{ id: 'i1', text: 'Done item', done: true }],
      bounds: [340, 0, 540, 110],
    };

    const svg = exportBoardSvgString([stroke, eraser, graph, checklist], { theme: 'light' });
    expect(svg).toBeTruthy();
    expect(svg).toContain('<mask id="ink-mask-1">');
    expect(svg).toContain('mask="url(#ink-mask-1)"');
    expect(svg).toContain('<clipPath id="graph-clip-1">');
    expect(svg).toContain('y = x²');
    expect(svg).toContain('text-decoration="line-through"');
  });

  it('handles fractional superscripts in parens, returns null cursor on normal delete, and preserves $$...$$ blocks with cases', () => {
    const mappedSlash = mapCharInSuperscriptMode('/', '9⁽¹');
    expect(mappedSlash).toEqual({ inserted: '⁄', stayInSupMode: true });
    expect(expandUnicodeSuperscripts('9⁽¹⁄²⁾')).toBe('9^((1/2))');
    expect(evaluateMathExpression('9⁽¹⁄²⁾', 'deg')).toMatchObject({ ok: true, formatted: '3' });

    const delRes = processSuperscriptInputChange({
      prevValue: 'abc',
      nextValue: 'ab',
      selectionStart: 2,
      supMode: false,
    });
    expect(delRes.nextCursor).toBeNull();

    const md = '$$f(x) = \\begin{cases}1 & x>0\\\\0 & x\\le 0\\end{cases}$$';
    const normalized = normalizeLatexDelimiters(md);
    // Must not nest $$ inside $$
    expect(normalized.match(/\$\$/g)?.length).toBe(2);
  });
});
