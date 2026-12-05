import {
  boundsIntersect,
  computeBoardContentBounds,
  exportBoardRegionWebPBlob,
  getViewportWorldBounds,
  type Bounds,
  type CameraState,
  type CanvasElement,
  type ThemeMode,
} from '../engine';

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
    } else if (el.type !== 'eraser') {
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

  const combined = [header, body].filter(Boolean).join('\n');
  const text =
    combined.length > MAX_CONTEXT_CHARS
      ? `${combined.slice(0, MAX_CONTEXT_CHARS - 3)}...`
      : combined;

  return { text, readableCount, visualCount };
}

/**
 * Captures a compact WebP snapshot of the active board's visible handwritten strokes,
 * diagrams, shapes, and images (prioritizing the visible viewport, falling back to full board bounds).
 */
export async function captureAutoBoardSnapshotBase64(
  elements: readonly CanvasElement[],
  camera: CameraState,
  theme: ThemeMode
): Promise<string | null> {
  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 800;
  const viewBounds = getViewportWorldBounds(viewportW, viewportH, camera);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let hasVisible = false;

  for (const el of elements) {
    if (el.type === 'eraser') continue;
    if (boundsIntersect(el.bounds, viewBounds)) {
      hasVisible = true;
      if (el.bounds[0] < minX) minX = el.bounds[0];
      if (el.bounds[1] < minY) minY = el.bounds[1];
      if (el.bounds[2] > maxX) maxX = el.bounds[2];
      if (el.bounds[3] > maxY) maxY = el.bounds[3];
    }
  }

  const rawBounds: Bounds | null = hasVisible
    ? [minX, minY, maxX, maxY]
    : computeBoardContentBounds(elements);
  if (!rawBounds) return null;

  const pad = 28;
  const targetBounds: Bounds = [
    rawBounds[0] - pad,
    rawBounds[1] - pad,
    rawBounds[2] + pad,
    rawBounds[3] + pad,
  ];

  const blob = await exportBoardRegionWebPBlob(elements, targetBounds, theme);
  if (!blob) return null;

  const dataUrl = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => resolve('');
    reader.readAsDataURL(blob);
  });

  if (!dataUrl) return null;
  return dataUrl.includes(',') ? dataUrl.split(',')[1] ?? '' : dataUrl;
}
