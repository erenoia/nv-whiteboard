import type { CanvasElement } from '../engine';

export interface BoardContextSummary {
  text: string;
  readableCount: number;
  visualCount: number;
}

const MAX_CONTEXT_CHARS = 1800;

/**
 * Extracts readable text, sticky notes, frames, formulas, and graphs from the active board
 * in top-to-bottom, left-to-right reading order so the AI Assistant knows the current topic & scope.
 */
export function extractBoardContext(
  elements: readonly CanvasElement[],
  boardTitle?: string
): BoardContextSummary {
  const ordered = [...elements].sort((a, b) => {
    const ay = a.bounds[1];
    const by = b.bounds[1];
    if (Math.abs(ay - by) > 28) return ay - by;
    return a.bounds[0] - b.bounds[0];
  });

  const lines: string[] = [];
  let readableCount = 0;
  let visualCount = 0;

  for (const el of ordered) {
    if (el.type === 'frame') {
      const title = el.title.trim();
      if (title) {
        lines.push(`[Section] ${title}`);
        readableCount++;
      }
    } else if (el.type === 'text') {
      const txt = el.text.replace(/\s+/g, ' ').trim();
      if (txt) {
        lines.push(txt);
        readableCount++;
      }
    } else if (el.type === 'sticky-note') {
      const txt = el.text.replace(/\s+/g, ' ').trim();
      if (txt) {
        lines.push(`[Note] ${txt}`);
        readableCount++;
      }
    } else if (el.type === 'formula') {
      const latex = el.latex.trim();
      if (latex) {
        lines.push(`[Formula] $${latex}$`);
        readableCount++;
      }
    } else if (el.type === 'graph') {
      const exprs = el.expressions
        .map((e) => e.expr.trim())
        .filter(Boolean)
        .map((e) => `y = ${e}`);
      if (exprs.length > 0) {
        lines.push(`[Graph] ${exprs.join(', ')}`);
        readableCount++;
      }
    } else {
      visualCount++;
    }
  }

  if (readableCount === 0 && visualCount === 0) {
    return { text: '', readableCount: 0, visualCount: 0 };
  }

  const header =
    boardTitle && boardTitle.trim() && boardTitle.trim() !== 'Untitled Board'
      ? `Board Title: ${boardTitle.trim()}`
      : '';
  const body = lines.join('\n');
  const visualLine =
    visualCount > 0 ? `[Board also has ${visualCount} handwritten strokes/shapes/images]` : '';

  const combined = [header, body, visualLine].filter(Boolean).join('\n');
  const text =
    combined.length > MAX_CONTEXT_CHARS
      ? `${combined.slice(0, MAX_CONTEXT_CHARS - 3)}...`
      : combined;

  return { text, readableCount, visualCount };
}
