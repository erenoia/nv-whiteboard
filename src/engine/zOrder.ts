import { isInkLayerElement, type CanvasElement } from './types';

export interface ZOrderInkRun {
  kind: 'ink';
  elements: CanvasElement[];
  laterErasers: CanvasElement[];
}

export interface ZOrderObjectRun {
  kind: 'objects';
  elements: CanvasElement[];
}

export type ZOrderRun = ZOrderInkRun | ZOrderObjectRun;

/**
 * Partitions drawable canvas elements (excluding background A4 frames) into contiguous
 * ink vs non-ink object runs in exact array z-order, attaching any subsequent area-eraser
 * masks to prior ink runs so Bring-to-Front / Send-to-Back works across ALL element types.
 */
export function buildZOrderRuns(elements: readonly CanvasElement[]): ZOrderRun[] {
  const runs: ZOrderRun[] = [];
  const runEndIndices: number[] = [];

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.type === 'frame') continue;
    const kind: 'ink' | 'objects' = isInkLayerElement(el) ? 'ink' : 'objects';
    const last = runs[runs.length - 1];
    if (last && last.kind === kind) {
      last.elements.push(el);
      runEndIndices[runEndIndices.length - 1] = i;
    } else {
      if (kind === 'ink') {
        runs.push({ kind: 'ink', elements: [el], laterErasers: [] });
      } else {
        runs.push({ kind: 'objects', elements: [el] });
      }
      runEndIndices.push(i);
    }
  }

  for (let r = 0; r < runs.length; r++) {
    const run = runs[r];
    if (run.kind !== 'ink') continue;
    const endIdx = runEndIndices[r];
    for (let i = endIdx + 1; i < elements.length; i++) {
      if (elements[i].type === 'eraser') {
        run.laterErasers.push(elements[i]);
      }
    }
  }

  return runs;
}
