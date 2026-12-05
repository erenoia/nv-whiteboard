const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '(': '⁽',
  ')': '⁾',
  n: 'ⁿ',
  i: 'ⁱ',
};

function toUnicodeSuperscript(raw: string): string | null {
  let out = '';
  for (const ch of raw) {
    const mapped = SUPERSCRIPT_MAP[ch];
    if (!mapped) return null;
    out += mapped;
  }
  return out || null;
}

/**
 * Normalizes LaTeX delimiters in AI markdown replies before remark-math parses them,
 * skipping fenced code blocks and inline code spans.
 */
export function normalizeLatexDelimiters(markdown: string): string {
  if (!markdown) return '';

  // Split by fenced code blocks (```...```) and inline code (`...`)
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);

  return segments
    .map((segment, index) => {
      // Odd indices are code blocks / inline code — leave untouched
      if (index % 2 === 1) return segment;

      let text = segment;

      // Normalize \( ... \) inline math -> $...$ (no inner edge spaces so remark-math matches)
      text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_match, inner: string) => {
        const trimmed = inner.trim().replace(/\s*\n\s*/g, ' ');
        return trimmed ? `$${trimmed}$` : '';
      });

      // Trim single-line accidental spaces inside single $ ... $ WITHOUT touching $$ blocks or crossing newlines
      text = text.replace(/(?<!\$)\$[ \t]+([^\n$]+?)[ \t]+\$(?!\$)/g, (_match, inner: string) => {
        const trimmed = inner.trim();
        return trimmed ? `$${trimmed}$` : '';
      });

      // Normalize \[ ... \] display math -> standalone $$ ... $$ block
      text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_match, inner: string) => {
        const trimmed = inner.trim();
        return trimmed ? `\n\n$$\n${trimmed}\n$$\n\n` : '';
      });

      // Format $$ ... $$ LAST so nothing modifies the standalone block boundaries afterward
      text = text.replace(/\$\$([\s\S]*?)\$\$/g, (_match, inner: string) => {
        const trimmed = inner.trim();
        return trimmed ? `\n\n$$\n${trimmed}\n$$\n\n` : '';
      });

      // Wrap bare LaTeX environments (\begin{aligned}...\end{aligned}, cases, matrices) if not already in $$
      text = text.replace(
        /(?<!\$\$\s*)(\\begin\{(aligned|align\*?|cases|pmatrix|bmatrix|matrix)\}[\s\S]*?\\end\{\2\})(?!\s*\$\$)/g,
        (_match, block: string) => `\n\n$$\n${block.trim()}\n$$\n\n`
      );

      // Prevent inline math or sentences from gluing onto numbered steps (e.g. "$...$2. **Step**")
      text = text.replace(/([^\n])\s*(\d+\.\s+\*\*)/g, '$1\n\n$2');
      text = text.replace(/(\$(?!\$)[^\n$]+\$)(?=\*\*)/g, '$1\n\n');

      return text;
    })
    .join('');
}

/**
 * Formats plain-text mathematical expressions (from AI answers or the Calculator)
 * into clean Unicode typography for insertion onto the whiteboard.
 */
export function formatMathForBoard(input: string): string {
  let out = input.trim();
  if (!out) return '';

  // Strip LaTeX delimiters & Markdown noise if inserting an AI answer as plain text
  out = out
    .replace(/\\\[|\\\]|\\\(|\\\)/g, '')
    .replace(/\$\$/g, '')
    .replace(/\$/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/^---+$/gm, '');

  // Convert common LaTeX fractions/roots/operators/functions cleanly
  out = out.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\s*\{([^{}]*)\}/g, '$1');
  out = out.replace(/\\d?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, (_m, num: string, den: string) => {
    const n = num.trim();
    const d = den.trim();
    const nSafe = /^[A-Za-z0-9\\]+$/.test(n) ? n : `(${n})`;
    const dSafe = /^[A-Za-z0-9\\]+$/.test(d) ? d : `(${d})`;
    return `${nSafe}/${dSafe}`;
  });
  out = out.replace(/\\sqrt\s*\{([^{}]+)\}/g, '√($1)');
  out = out.replace(/\\sqrt\b/g, '√');
  out = out.replace(/\bsqrt\s*\(/gi, '√(');
  out = out.replace(/\\((?:arc)?(?:sin|cos|tan|csc|sec|cot)h?|ln|log|exp|lim|max|min)\b/g, '$1');
  out = out.replace(/\\q?quad\b|\\[,;!]/g, ' ');

  // Convert Greek letters, constants, and math/physics operators (LaTeX or raw words)
  const symbolReplacements: Array<[RegExp, string]> = [
    [/\\times\b/g, '×'],
    [/\\cdot\b/g, '·'],
    [/\\div\b/g, '÷'],
    [/\\pm\b/g, '±'],
    [/\\approx\b/g, '≈'],
    [/\\neq\b/g, '≠'],
    [/\\leq\b/g, '≤'],
    [/\\geq\b/g, '≥'],
    [/\\to\b|\\rightarrow\b/g, '→'],
    [/\\pi\b|\bpi\b/gi, 'π'],
    [/\\theta\b|\btheta\b/gi, 'θ'],
    [/\\alpha\b|\balpha\b/gi, 'α'],
    [/\\beta\b|\bbeta\b/gi, 'β'],
    [/\\gamma\b|\bgamma\b/gi, 'γ'],
    [/\\Delta\b/g, 'Δ'],
    [/\\delta\b/g, 'δ'],
    [/\\Omega\b/g, 'Ω'],
    [/\\omega\b/g, 'ω'],
    [/\\mu\b/g, 'μ'],
    [/\\lambda\b/g, 'λ'],
    [/\\sigma\b/g, 'σ'],
    [/\\phi\b/g, 'φ'],
    [/\\infty\b/g, '∞'],
    [/\^\{\s*\\circ\s*\}|\^\\circ|\\deg\b|\bdeg\b/gi, '°'],
    [/\\left|\\right/g, ''],
  ];
  for (const [pattern, replacement] of symbolReplacements) {
    out = out.replace(pattern, replacement);
  }

  // Convert braced exponents ^{...} and simple exponents ^2, ^-3, ^n -> Unicode superscripts
  out = out.replace(/\^\{([^{}]+)\}/g, (_m, exp: string) => {
    const clean = exp.trim();
    return toUnicodeSuperscript(clean) ?? `^(${clean})`;
  });
  out = out.replace(/\^([+\-]?[0-9n]+|\([0-9+\-n]+\))/g, (_m, exp: string) => {
    const clean = exp.startsWith('(') && exp.endsWith(')') ? exp.slice(1, -1) : exp;
    return toUnicodeSuperscript(clean) ?? `^${exp}`;
  });

  // Convert remaining multiplication asterisks between tokens into ×
  out = out.replace(/(?<=\S)\s*\*\s*(?=\S)/g, ' × ');

  // Collapse excess blank lines
  out = out.replace(/\n{3,}/g, '\n\n').trim();
  return out;
}
