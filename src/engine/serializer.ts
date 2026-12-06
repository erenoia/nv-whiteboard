import { elementRegistry } from './registry';
import type { CanvasElement } from './types';

export interface SerializedBoard {
  version: 1;
  elements: Record<string, unknown>[];
}

export function serializeBoard(elements: readonly CanvasElement[]): SerializedBoard {
  const serialized: Record<string, unknown>[] = [];
  for (const el of elements) {
    const item = elementRegistry.serialize(el);
    if (item) serialized.push(item);
  }
  return {
    version: 1,
    elements: serialized,
  };
}

export function deserializeBoard(payload: unknown): CanvasElement[] {
  if (!payload || typeof payload !== 'object') return [];
  const data = payload as Partial<SerializedBoard>;
  if (!Array.isArray(data.elements)) return [];

  const result: CanvasElement[] = [];
  for (const raw of data.elements) {
    if (!raw || typeof raw !== 'object') continue;
    const item = elementRegistry.deserialize(raw as Record<string, unknown>);
    if (
      item &&
      (item.type === 'stroke' ||
        item.type === 'highlighter' ||
        item.type === 'eraser' ||
        item.type === 'sticky-note' ||
        item.type === 'text' ||
        item.type === 'shape' ||
        item.type === 'stamp' ||
        item.type === 'formula' ||
        item.type === 'graph' ||
        item.type === 'frame' ||
        item.type === 'image' ||
        item.type === 'checklist')
    ) {
      result.push(item as CanvasElement);
    }
  }
  return result;
}
