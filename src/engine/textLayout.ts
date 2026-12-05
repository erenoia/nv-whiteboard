export const CANVAS_SYSTEM_FONT_FAMILY =
  "'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, 'Noto Sans Arabic', Tahoma, Arial, sans-serif";

export interface WrappedLine {
  text: string;
  dir: 'rtl' | 'ltr';
}

export interface WrappedTextLayout {
  lines: WrappedLine[];
  lineHeight: number;
  totalHeight: number;
}

const RTL_CHAR_REGEX =
  /[\u0591-\u07FF\u200F\u202B\u202E\uFB1D-\uFDFD\uFE70-\uFEFC]/;
const LTR_CHAR_REGEX = /[A-Za-z\u00C0-\u024F\u0370-\u052F]/;

/**
 * Unicode First-Strong direction detection matching HTML5 `dir="auto"` behavior.
 */
export function detectParagraphDirection(paragraph: string): 'rtl' | 'ltr' {
  for (let i = 0; i < paragraph.length; i++) {
    const ch = paragraph[i];
    if (RTL_CHAR_REGEX.test(ch)) return 'rtl';
    if (LTR_CHAR_REGEX.test(ch)) return 'ltr';
  }
  return 'ltr';
}

let measureCanvas: HTMLCanvasElement | null = null;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!measureCanvas) {
    measureCanvas = document.createElement('canvas');
  }
  return measureCanvas.getContext('2d');
}

function breakLongWord(
  ctx: CanvasRenderingContext2D,
  word: string,
  maxWidth: number,
  dir: 'rtl' | 'ltr',
  out: WrappedLine[]
): string {
  let current = '';
  for (let i = 0; i < word.length; i++) {
    const candidate = current + word[i];
    if (current && ctx.measureText(candidate).width > maxWidth) {
      out.push({ text: current, dir });
      current = word[i];
    } else {
      current = candidate;
    }
  }
  return current;
}

export function layoutWrappedText(
  text: string,
  maxWidth: number,
  fontSize: number,
  ctx?: CanvasRenderingContext2D | null
): WrappedTextLayout {
  const lineHeight = fontSize * 1.32;
  const effectiveCtx = ctx ?? getMeasureContext();
  const safeMaxWidth = Math.max(24, maxWidth);

  if (!text) {
    return {
      lines: [{ text: '', dir: 'ltr' }],
      lineHeight,
      totalHeight: lineHeight,
    };
  }

  if (effectiveCtx) {
    effectiveCtx.save();
    effectiveCtx.font = `${fontSize}px ${CANVAS_SYSTEM_FONT_FAMILY}`;
  }

  const paragraphs = text.split('\n');
  const lines: WrappedLine[] = [];

  for (let p = 0; p < paragraphs.length; p++) {
    const para = paragraphs[p];
    const dir = detectParagraphDirection(para);

    if (para.length === 0) {
      lines.push({ text: '', dir });
      continue;
    }

    if (!effectiveCtx) {
      lines.push({ text: para, dir });
      continue;
    }

    const tokens = para.split(/(\s+)/);
    let currentLine = '';

    for (let t = 0; t < tokens.length; t++) {
      const token = tokens[t];
      if (!token) continue;

      const candidate = currentLine + token;
      if (!currentLine && /^\s+$/.test(token)) {
        continue;
      }

      if (effectiveCtx.measureText(candidate).width <= safeMaxWidth) {
        currentLine = candidate;
      } else {
        if (currentLine.trimEnd()) {
          lines.push({ text: currentLine.trimEnd(), dir });
          currentLine = '';
        }
        if (/^\s+$/.test(token)) continue;

        if (effectiveCtx.measureText(token).width > safeMaxWidth) {
          currentLine = breakLongWord(effectiveCtx, token, safeMaxWidth, dir, lines);
        } else {
          currentLine = token;
        }
      }
    }

    if (currentLine.length > 0 || para.length === 0) {
      lines.push({ text: currentLine.trimEnd(), dir });
    }
  }

  if (effectiveCtx) {
    effectiveCtx.restore();
  }

  const count = Math.max(1, lines.length);
  return {
    lines,
    lineHeight,
    totalHeight: count * lineHeight,
  };
}

/**
 * Renders multi-line BiDi/RTL/LTR text directly onto a 2D Canvas context
 * using native system fonts and per-paragraph `ctx.direction`.
 */
export function renderWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  width: number,
  fontSize: number,
  color: string,
  maxLines?: number
): WrappedTextLayout {
  ctx.save();
  ctx.font = `${fontSize}px ${CANVAS_SYSTEM_FONT_FAMILY}`;
  ctx.fillStyle = color;
  ctx.textBaseline = 'top';

  const layout = layoutWrappedText(text, width, fontSize, ctx);
  const limit = maxLines !== undefined ? Math.min(layout.lines.length, maxLines) : layout.lines.length;

  for (let i = 0; i < limit; i++) {
    const line = layout.lines[i];
    if (!line.text) continue;

    // Set canvas direction for native BiDi/Arabic shaping & punctuation ordering
    (ctx as CanvasRenderingContext2D & { direction: string }).direction = line.dir;
    if (line.dir === 'rtl') {
      ctx.textAlign = 'right';
      ctx.fillText(line.text, x + width, y + i * layout.lineHeight);
    } else {
      ctx.textAlign = 'left';
      ctx.fillText(line.text, x, y + i * layout.lineHeight);
    }
  }

  ctx.restore();
  return layout;
}
