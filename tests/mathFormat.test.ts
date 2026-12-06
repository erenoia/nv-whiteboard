import { describe, expect, it } from 'vitest';
import { formatMathForBoard, parseAiSolutionBlocks } from '../src/utils/mathFormat';

describe('mathFormat & parseAiSolutionBlocks', () => {
  it('unwraps \\boxed{...} cleanly without leaving literal LaTeX wrappers', () => {
    expect(formatMathForBoard('\\boxed{I = 2\\text{ A}}')).toBe('I = 2 A');
    expect(formatMathForBoard('Final answer: $\\boxed{\\frac{12}{6} = 2\\text{ A}}$')).toBe(
      'Final answer: 12/6 = 2 A'
    );
  });

  it('splits AI markdown replies into separate text steps and KaTeX formula blocks', () => {
    const reply = [
      '1. **Formula:**',
      '$$I = \\frac{V}{R}$$',
      '',
      '2. **Final Answer:**',
      '$$\\boxed{I = 2\\text{ A}}$$',
    ].join('\n');

    const blocks = parseAiSolutionBlocks(reply);
    expect(blocks).toEqual([
      { kind: 'text', text: '1. Formula:' },
      { kind: 'formula', latex: 'I = \\frac{V}{R}' },
      { kind: 'text', text: '2. Final Answer:' },
      { kind: 'formula', latex: '\\boxed{I = 2\\text{ A}}' },
    ]);
  });
});
