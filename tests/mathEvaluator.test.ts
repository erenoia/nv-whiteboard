import { describe, expect, it } from 'vitest';
import { compileMathExpression, evaluateMathExpression } from '../src/engine/mathEvaluator';

describe('mathEvaluator', () => {
  it('evaluates basic arithmetic, exponents, and Unicode operators safely', () => {
    const r1 = evaluateMathExpression('2 + 3 × 4 − 1', 'deg');
    expect(r1.ok).toBe(true);
    if (r1.ok) expect(r1.value).toBe(13);

    const r2 = evaluateMathExpression('2^3 + 5²', 'deg');
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.value).toBe(33);
  });

  it('respects deg vs rad trig modes', () => {
    const degRes = evaluateMathExpression('sin(30)', 'deg');
    expect(degRes.ok).toBe(true);
    if (degRes.ok) expect(degRes.value).toBeCloseTo(0.5, 6);

    const radRes = evaluateMathExpression('cos(pi)', 'rad');
    expect(radRes.ok).toBe(true);
    if (radRes.ok) expect(radRes.value).toBeCloseTo(-1, 6);
  });

  it('compiles expressions with variables for graph plotting', () => {
    const compiled = compileMathExpression('x^2 + 2*x + 1', ['x']);
    expect(compiled.ok).toBe(true);
    if (compiled.ok) {
      expect(compiled.evaluate({ x: 3 }, 'rad')).toBe(16);
    }
  });

  it('rejects invalid syntax or division by zero', () => {
    expect(evaluateMathExpression('1 / 0', 'deg').ok).toBe(false);
    expect(evaluateMathExpression('2 + * 3', 'deg').ok).toBe(false);
  });
});
