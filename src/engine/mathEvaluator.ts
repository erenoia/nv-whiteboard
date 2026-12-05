import { expandUnicodeSuperscripts } from '../utils/mathFormat';

export type AngleMode = 'deg' | 'rad';

export interface EvalResult {
  ok: true;
  value: number;
  formatted: string;
}

export interface EvalError {
  ok: false;
  error: string;
}

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; name: string }
  | { type: 'op'; op: string }
  | { type: 'lparen' }
  | { type: 'rparen' };

type EvalNode = (vars: Record<string, number>, angleMode: AngleMode) => number;

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  π: Math.PI,
  e: Math.E,
};

const FUNCTIONS = new Set([
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'sqrt',
  'abs',
  'ln',
  'log',
  'exp',
]);

function factorial(n: number): number {
  if (!Number.isFinite(n) || n < 0 || Math.floor(n) !== n || n > 170) {
    return NaN;
  }
  let res = 1;
  for (let i = 2; i <= n; i++) res *= i;
  return res;
}

function tokenize(raw: string, allowedVars: ReadonlySet<string>): Token[] {
  const input = expandUnicodeSuperscripts(raw)
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/√/g, 'sqrt');

  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      const start = i;
      let hasDot = ch === '.';
      i++;
      while (i < input.length) {
        const c = input[i];
        if (/[0-9]/.test(c)) {
          i++;
        } else if (c === '.' && !hasDot) {
          hasDot = true;
          i++;
        } else {
          break;
        }
      }
      if (
        i < input.length &&
        (input[i] === 'e' || input[i] === 'E') &&
        i + 1 < input.length &&
        (/[0-9]/.test(input[i + 1]) ||
          ((input[i + 1] === '+' || input[i + 1] === '-') &&
            i + 2 < input.length &&
            /[0-9]/.test(input[i + 2])))
      ) {
        i++;
        if (input[i] === '+' || input[i] === '-') i++;
        while (i < input.length && /[0-9]/.test(input[i])) i++;
      }

      const value = Number(input.slice(start, i));
      if (!Number.isFinite(value)) {
        throw new Error('Invalid number');
      }
      tokens.push({ type: 'num', value });
      continue;
    }

    if (ch === 'π') {
      tokens.push({ type: 'ident', name: 'π' });
      i++;
      continue;
    }

    if (/[a-zA-Z]/.test(ch)) {
      const start = i;
      while (i < input.length && /[a-zA-Z]/.test(input[i])) {
        i++;
      }
      const name = input.slice(start, i).toLowerCase();
      if (!(name in CONSTANTS) && !FUNCTIONS.has(name) && !allowedVars.has(name)) {
        throw new Error(`Unknown identifier: ${name}`);
      }
      tokens.push({ type: 'ident', name });
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }

    if ('+-*/^!%'.includes(ch)) {
      tokens.push({ type: 'op', op: ch });
      i++;
      continue;
    }

    throw new Error(`Unexpected character: ${ch}`);
  }

  // Insert implicit multiplication (e.g. 2π, 2x, 2(x+1), (x)(x-1), 3sin(x))
  const withImplicit: Token[] = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const curr = tokens[idx];
    if (idx > 0) {
      const prev = tokens[idx - 1];
      const prevEndsValue =
        prev.type === 'num' ||
        prev.type === 'rparen' ||
        (prev.type === 'ident' && !FUNCTIONS.has(prev.name)) ||
        (prev.type === 'op' && (prev.op === '!' || prev.op === '%'));
      const currStartsValue =
        curr.type === 'num' || curr.type === 'lparen' || curr.type === 'ident';
      if (prevEndsValue && currStartsValue) {
        withImplicit.push({ type: 'op', op: '*' });
      }
    }
    withImplicit.push(curr);
  }

  return withImplicit;
}

export function formatMathNumber(value: number): string {
  if (!Number.isFinite(value)) return 'Error';
  const cleaned = Math.abs(value) < 1e-12 ? 0 : value;
  if (Math.abs(cleaned) >= 1e12 || (cleaned !== 0 && Math.abs(cleaned) < 1e-7)) {
    return cleaned.toExponential(6).replace(/\.?0+e/, 'e');
  }
  const rounded = Number(cleaned.toPrecision(12));
  return String(rounded);
}

function applyMathFunction(fn: string, arg: number, angleMode: AngleMode): number {
  const toRad = angleMode === 'deg' ? Math.PI / 180 : 1;
  const fromRad = angleMode === 'deg' ? 180 / Math.PI : 1;
  switch (fn) {
    case 'sin':
      return Math.sin(arg * toRad);
    case 'cos':
      return Math.cos(arg * toRad);
    case 'tan': {
      const rad = arg * toRad;
      if (Math.abs(Math.cos(rad)) < 1e-12) return NaN;
      return Math.tan(rad);
    }
    case 'asin':
      return Math.asin(arg) * fromRad;
    case 'acos':
      return Math.acos(arg) * fromRad;
    case 'atan':
      return Math.atan(arg) * fromRad;
    case 'sqrt':
      return arg < 0 ? NaN : Math.sqrt(arg);
    case 'abs':
      return Math.abs(arg);
    case 'ln':
      return arg <= 0 ? NaN : Math.log(arg);
    case 'log':
      return arg <= 0 ? NaN : Math.log10(arg);
    case 'exp':
      return Math.exp(arg);
    default:
      return NaN;
  }
}

/**
 * Compiles a math expression string into a safe pure-closure AST evaluator
 * supporting variables (e.g. `x`), with ZERO eval() or new Function().
 */
export function compileMathExpression(
  expression: string,
  allowedVars: readonly string[] = ['x']
): { ok: true; evaluate: EvalNode } | { ok: false; error: string } {
  const trimmed = expression.trim();
  if (!trimmed) {
    return { ok: false, error: 'Empty expression' };
  }

  try {
    const varSet = new Set(allowedVars);
    const tokens = tokenize(trimmed, varSet);
    if (tokens.length === 0) {
      return { ok: false, error: 'Empty expression' };
    }

    let pos = 0;
    const peek = (): Token | undefined => tokens[pos];
    const consume = (): Token => tokens[pos++];

    const parseExpression = (): EvalNode => {
      let left = parseTerm();
      while (true) {
        const tok = peek();
        if (tok?.type === 'op' && (tok.op === '+' || tok.op === '-')) {
          consume();
          const right = parseTerm();
          const prevLeft = left;
          left =
            tok.op === '+'
              ? (v, m) => prevLeft(v, m) + right(v, m)
              : (v, m) => prevLeft(v, m) - right(v, m);
        } else {
          break;
        }
      }
      return left;
    };

    const parseTerm = (): EvalNode => {
      let left = parseUnary();
      while (true) {
        const tok = peek();
        if (tok?.type === 'op' && (tok.op === '*' || tok.op === '/')) {
          consume();
          const right = parseUnary();
          const prevLeft = left;
          left =
            tok.op === '*'
              ? (v, m) => prevLeft(v, m) * right(v, m)
              : (v, m) => {
                  const denom = right(v, m);
                  return denom === 0 ? NaN : prevLeft(v, m) / denom;
                };
        } else {
          break;
        }
      }
      return left;
    };

    const parseUnary = (): EvalNode => {
      const tok = peek();
      if (tok?.type === 'op' && (tok.op === '+' || tok.op === '-')) {
        consume();
        const inner = parseUnary();
        return tok.op === '-' ? (v, m) => -inner(v, m) : inner;
      }
      return parsePower();
    };

    const parsePower = (): EvalNode => {
      const base = parsePostfix();
      const tok = peek();
      if (tok?.type === 'op' && tok.op === '^') {
        consume();
        const exp = parseUnary();
        return (v, m) => Math.pow(base(v, m), exp(v, m));
      }
      return base;
    };

    const parsePostfix = (): EvalNode => {
      let node = parsePrimary();
      while (true) {
        const tok = peek();
        if (tok?.type === 'op' && tok.op === '!') {
          consume();
          const inner = node;
          node = (v, m) => factorial(inner(v, m));
        } else if (tok?.type === 'op' && tok.op === '%') {
          consume();
          const inner = node;
          node = (v, m) => inner(v, m) / 100;
        } else {
          break;
        }
      }
      return node;
    };

    const parsePrimary = (): EvalNode => {
      const tok = peek();
      if (!tok) throw new Error('Unexpected end of expression');

      if (tok.type === 'num') {
        consume();
        const val = tok.value;
        return () => val;
      }

      if (tok.type === 'ident') {
        consume();
        if (tok.name in CONSTANTS) {
          const val = CONSTANTS[tok.name];
          return () => val;
        }
        if (varSet.has(tok.name)) {
          const varName = tok.name;
          return (v) => v[varName] ?? NaN;
        }
        if (FUNCTIONS.has(tok.name)) {
          const fnName = tok.name;
          const next = peek();
          if (next?.type === 'lparen') {
            consume();
            const arg = parseExpression();
            const close = consume();
            if (close?.type !== 'rparen') {
              throw new Error('Missing closing parenthesis');
            }
            return (v, m) => applyMathFunction(fnName, arg(v, m), m);
          }
          const arg = parseUnary();
          return (v, m) => applyMathFunction(fnName, arg(v, m), m);
        }
        throw new Error(`Unknown identifier: ${tok.name}`);
      }

      if (tok.type === 'lparen') {
        consume();
        const inner = parseExpression();
        const close = consume();
        if (close?.type !== 'rparen') {
          throw new Error('Missing closing parenthesis');
        }
        return inner;
      }

      throw new Error('Invalid syntax');
    };

    const ast = parseExpression();
    if (pos !== tokens.length) {
      return { ok: false, error: 'Invalid expression' };
    }

    return { ok: true, evaluate: ast };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid expression',
    };
  }
}

/**
 * Safe recursive-descent math expression evaluator (constants-only mode for Calculator).
 * Strictly avoids eval() and new Function().
 */
export function evaluateMathExpression(
  expression: string,
  angleMode: AngleMode
): EvalResult | EvalError {
  const compiled = compileMathExpression(expression, []);
  if (!compiled.ok) return compiled;

  const value = compiled.evaluate({}, angleMode);
  if (!Number.isFinite(value)) {
    return { ok: false, error: 'Math error' };
  }
  return {
    ok: true,
    value,
    formatted: formatMathNumber(value),
  };
}
