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
  '−': '⁻',
  '(': '⁽',
  ')': '⁾',
  '=': '⁼',
  '/': '⁄',
  a: 'ᵃ',
  b: 'ᵇ',
  c: 'ᶜ',
  d: 'ᵈ',
  e: 'ᵉ',
  f: 'ᶠ',
  g: 'ᵍ',
  h: 'ʰ',
  i: 'ⁱ',
  j: 'ʲ',
  k: 'ᵏ',
  l: 'ˡ',
  m: 'ᵐ',
  n: 'ⁿ',
  o: 'ᵒ',
  p: 'ᵖ',
  r: 'ʳ',
  s: 'ˢ',
  t: 'ᵗ',
  u: 'ᵘ',
  v: 'ᵛ',
  w: 'ʷ',
  x: 'ˣ',
  y: 'ʸ',
  z: 'ᶻ',
};

const SUPERSCRIPT_REVERSE_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(SUPERSCRIPT_MAP)
    .filter(([k]) => k !== '−')
    .map(([k, v]) => [v, k])
);

const SUPERSCRIPT_CHARS_CLASS = Object.keys(SUPERSCRIPT_REVERSE_MAP)
  .map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('');

const SUPERSCRIPT_RUN_RE = new RegExp(`([${SUPERSCRIPT_CHARS_CLASS}]+)`, 'g');

export function toUnicodeSuperscript(raw: string): string | null {
  let out = '';
  for (const ch of raw) {
    const mapped = SUPERSCRIPT_MAP[ch] ?? SUPERSCRIPT_MAP[ch.toLowerCase()];
    if (!mapped) return null;
    out += mapped;
  }
  return out || null;
}

export function expandUnicodeSuperscripts(raw: string): string {
  return raw.replace(SUPERSCRIPT_RUN_RE, (run) => {
    let decoded = '';
    for (const ch of run) {
      decoded += SUPERSCRIPT_REVERSE_MAP[ch] ?? ch;
    }
    return `^(${decoded})`;
  });
}

export function convertRawExponentsToSuperscripts(input: string): string {
  let out = input;
  out = out.replace(/\^\{([^{}\n]+)\}/g, (_m, exp: string) => {
    const clean = exp.trim();
    return toUnicodeSuperscript(clean) ?? `^(${clean})`;
  });
  out = out.replace(/\^\(([^()\n]+)\)/g, (_m, exp: string) => {
    const clean = exp.trim();
    return toUnicodeSuperscript(clean) ?? `^(${clean})`;
  });
  out = out.replace(/\^([+\-−]?[0-9A-Za-z]+)/g, (_m, exp: string) => {
    return toUnicodeSuperscript(exp) ?? `^${exp}`;
  });
  return out;
}

function getTrailingSuperscriptParenDepth(beforeCursor: string): {
  hasTrailingSup: boolean;
  openParenDepth: number;
} {
  let i = beforeCursor.length - 1;
  let openCount = 0;
  let closeCount = 0;
  let count = 0;
  while (i >= 0 && SUPERSCRIPT_REVERSE_MAP[beforeCursor[i]] !== undefined) {
    if (beforeCursor[i] === '⁽') openCount++;
    else if (beforeCursor[i] === '⁾') closeCount++;
    count++;
    i--;
  }
  return {
    hasTrailingSup: count > 0,
    openParenDepth: Math.max(0, openCount - closeCount),
  };
}

export function mapCharInSuperscriptMode(
  ch: string,
  beforeCursor: string
): { inserted: string; stayInSupMode: boolean } {
  const { hasTrailingSup, openParenDepth } = getTrailingSuperscriptParenDepth(beforeCursor);
  if (ch === '+' || ch === '-' || ch === '−') {
    if (!hasTrailingSup || openParenDepth > 0) {
      return { inserted: ch === '+' ? '⁺' : '⁻', stayInSupMode: true };
    }
    return { inserted: ch, stayInSupMode: false };
  }
  if (ch === ')') {
    if (openParenDepth > 0) {
      return { inserted: '⁾', stayInSupMode: openParenDepth > 1 };
    }
    return { inserted: ')', stayInSupMode: false };
  }
  if (ch === '/') {
    if (openParenDepth > 0) {
      return { inserted: '⁄', stayInSupMode: true };
    }
    return { inserted: '/', stayInSupMode: false };
  }
  const mapped = SUPERSCRIPT_MAP[ch] ?? SUPERSCRIPT_MAP[ch.toLowerCase()];
  if (mapped && ch !== '=') {
    return { inserted: mapped, stayInSupMode: true };
  }
  return { inserted: ch, stayInSupMode: false };
}

export function processSuperscriptInputChange(params: {
  prevValue: string;
  nextValue: string;
  selectionStart: number | null;
  supMode: boolean;
}): { value: string; nextCursor: number | null; nextSupMode: boolean } {
  const { prevValue, nextValue, selectionStart, supMode } = params;
  const cursor = selectionStart ?? nextValue.length;

  // Single character insertion
  if (nextValue.length === prevValue.length + 1 && cursor > 0) {
    const insertedChar = nextValue[cursor - 1];
    const before = nextValue.slice(0, cursor - 1);
    const after = nextValue.slice(cursor);

    if (insertedChar === '^') {
      return {
        value: before + after,
        nextCursor: cursor - 1,
        nextSupMode: !supMode || before.length > 0,
      };
    }

    if (supMode) {
      const { inserted, stayInSupMode } = mapCharInSuperscriptMode(insertedChar, before);
      return {
        value: before + inserted + after,
        nextCursor: before.length + inserted.length,
        nextSupMode: stayInSupMode,
      };
    }
  }

  // Paste / multi-character replacement
  if (nextValue.length > prevValue.length + 1 && nextValue.includes('^')) {
    const converted = convertRawExponentsToSuperscripts(nextValue);
    return {
      value: converted,
      nextCursor: converted.length - (nextValue.length - cursor),
      nextSupMode: false,
    };
  }

  // Deletion or non-superscript edit
  if (supMode && cursor > 0) {
    const prevCh = nextValue[cursor - 1];
    const keep = SUPERSCRIPT_REVERSE_MAP[prevCh] !== undefined;
    return { value: nextValue, nextCursor: null, nextSupMode: keep };
  }

  return { value: nextValue, nextCursor: null, nextSupMode: false };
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
      // Odd indices are code blocks / inline code — leave fenced code untouched,
      // but turn simple inline math backticks containing exponents (e.g. `5^2`) into $...$
      if (index % 2 === 1) {
        if (
          !segment.startsWith('```') &&
          /^`[A-Za-z0-9\s+\-*/=^(){}.π]+`$/.test(segment) &&
          segment.includes('^')
        ) {
          const inner = segment
            .slice(1, -1)
            .trim()
            .replace(/\^(-\s*[A-Za-z0-9]+|\d{2,})/g, (_m, exp: string) => `^{${exp.replace(/\s+/g, '')}}`);
          return `$${inner}$`;
        }
        return segment;
      }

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

      // Wrap bare LaTeX environments (\begin{aligned}...\end{aligned}, cases, matrices) outside existing $$...$$ blocks
      text = text
        .split(/(\$\$[\s\S]*?\$\$)/g)
        .map((chunk, idx) =>
          idx % 2 === 1
            ? chunk
            : chunk.replace(
                /(\\begin\{(aligned|align\*?|cases|pmatrix|bmatrix|matrix)\}[\s\S]*?\\end\{\2\})/g,
                (_match, block: string) => `\n\n$$\n${block.trim()}\n$$\n\n`
              )
        )
        .join('');

      // Brace unbraced multi-char negative/digit exponents inside math spans (e.g. $10^-6$ -> $10^{-6}$)
      text = text.replace(/(\$[^$\n]+\$|\$\$[\s\S]*?\$\$)/g, (mathSpan) =>
        mathSpan.replace(
          /\^(-\s*[A-Za-z0-9]+|\d{2,})/g,
          (_m, exp: string) => `^{${exp.replace(/\s+/g, '')}}`
        )
      );

      // Wrap any bare base^exp outside existing $...$, $$...$$, and URLs so KaTeX renders raised exponents
      const parts = text.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]+\$|https?:\/\/\S+)/g);
      text = parts
        .map((part, pIdx) => {
          if (pIdx % 2 === 1) return part;
          return part.replace(
            /((?:\([^()\n]+\)|[A-Za-z0-9\u0370-\u03FFπ]+))\^(\{[^{}\n]+\}|\([^()\n]+\)|[+-]?[A-Za-z0-9]+)/g,
            (_m, base: string, rawExp: string) => {
              let exp = rawExp.trim();
              if (exp.startsWith('{') && exp.endsWith('}')) {
                exp = exp.slice(1, -1).trim();
              } else if (exp.startsWith('(') && exp.endsWith(')')) {
                exp = exp.slice(1, -1).trim();
              }
              return `$${base}^{${exp}}$`;
            }
          );
        })
        .join('');

      // Prevent inline math or sentences from gluing onto numbered steps (e.g. "$...$2. **Step**")
      text = text.replace(/([^\n])\s*(\d+\.\s+\*\*)/g, '$1\n\n$2');

      return text;
    })
    .join('');
}

/**
 * Unwraps a LaTeX command such as `\boxed{...}` (supporting nested braces)
 * so plain-text board blocks never retain raw `\boxed{...}` wrappers.
 */
function unwrapLatexBraceCommand(input: string, cmd: string): string {
  const needle = `\\${cmd}`;
  let out = input;
  let searchFrom = 0;

  while (true) {
    const idx = out.indexOf(needle, searchFrom);
    if (idx === -1) break;
    const afterCmd = idx + needle.length;
    if (afterCmd < out.length && /[A-Za-z]/.test(out[afterCmd])) {
      searchFrom = afterCmd;
      continue;
    }
    let braceStart = afterCmd;
    while (braceStart < out.length && /\s/.test(out[braceStart])) braceStart++;
    if (out[braceStart] !== '{') {
      searchFrom = afterCmd;
      continue;
    }
    let depth = 0;
    let braceEnd = -1;
    for (let i = braceStart; i < out.length; i++) {
      if (out[i] === '{') depth++;
      else if (out[i] === '}') {
        depth--;
        if (depth === 0) {
          braceEnd = i;
          break;
        }
      }
    }
    if (braceEnd === -1) {
      searchFrom = afterCmd;
      continue;
    }
    const inner = out.slice(braceStart + 1, braceEnd).trim();
    out = out.slice(0, idx) + inner + out.slice(braceEnd + 1);
    searchFrom = idx;
  }

  return out;
}

export type AiSolutionBlock =
  | { kind: 'text'; text: string }
  | { kind: 'formula'; latex: string };

/**
 * Splits an AI Markdown/LaTeX reply into clean prose/step text blocks and
 * standalone display-math KaTeX blocks (`$$...$$`) for multi-element board insertion.
 */
export function parseAiSolutionBlocks(rawReply: string): AiSolutionBlock[] {
  const normalized = normalizeLatexDelimiters(rawReply);
  if (!normalized.trim()) return [];

  const blocks: AiSolutionBlock[] = [];
  const parts = normalized.split(/\$\$([\s\S]*?)\$\$/g);

  for (let i = 0; i < parts.length; i++) {
    const chunk = parts[i].trim();
    if (!chunk) continue;

    if (i % 2 === 1) {
      blocks.push({ kind: 'formula', latex: chunk });
      continue;
    }

    // Split multi-paragraph prose into readable step blocks
    const paragraphs = chunk.split(/\n{2,}/);
    for (const para of paragraphs) {
      const formatted = formatMathForBoard(para);
      if (formatted) {
        blocks.push({ kind: 'text', text: formatted });
      }
    }
  }

  return blocks;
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
    .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/^---+$/gm, '');

  // Unwrap \boxed{...} and text-style LaTeX commands cleanly (even with nested braces)
  out = unwrapLatexBraceCommand(out, 'boxed');
  out = out
    .replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\([%_])/g, '$1');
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

  // Convert braced, parenthesized, and bare exponents -> Unicode superscripts
  out = convertRawExponentsToSuperscripts(out);

  // Convert remaining multiplication asterisks between tokens into ×
  out = out.replace(/(?<=\S)\s*\*\s*(?=\S)/g, ' × ');

  // Collapse excess blank lines
  out = out.replace(/\n{3,}/g, '\n\n').trim();
  return out;
}
