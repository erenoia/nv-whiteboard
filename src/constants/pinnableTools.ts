export type PinnableToolId =
  | 'ruler'
  | 'protractor'
  | 'laser'
  | 'a4-frame'
  | 'calculator'
  | 'stamps'
  | 'pdf-panel'
  | 'formulas'
  | 'graph-plotter'
  | 'pomodoro'
  | 'checklist'
  | 'ai-assistant';

export interface PinnableToolDefinition {
  id: PinnableToolId;
  kind: 'overlay' | 'panel' | 'tool';
}

/**
 * Ordered registry of optional tools surfaced in "More Tools".
 */
export const PINNABLE_TOOLS: readonly PinnableToolDefinition[] = [
  {
    id: 'ruler',
    kind: 'overlay',
  },
  {
    id: 'protractor',
    kind: 'overlay',
  },
  {
    id: 'laser',
    kind: 'tool',
  },
  {
    id: 'a4-frame',
    kind: 'tool',
  },
  {
    id: 'checklist',
    kind: 'tool',
  },
  {
    id: 'calculator',
    kind: 'panel',
  },
  {
    id: 'stamps',
    kind: 'tool',
  },
  {
    id: 'pdf-panel',
    kind: 'panel',
  },
  {
    id: 'formulas',
    kind: 'panel',
  },
  {
    id: 'graph-plotter',
    kind: 'panel',
  },
  {
    id: 'pomodoro',
    kind: 'panel',
  },
  {
    id: 'ai-assistant',
    kind: 'panel',
  },
];

export const DEFAULT_PINNED_TOOLS: readonly PinnableToolId[] = ['ruler'];

const PINNED_TOOLS_STORAGE_KEY = 'erenoia-whiteboard:pinned-tools:v1';
const VALID_PINNABLE_IDS = new Set<string>(PINNABLE_TOOLS.map((t) => t.id));

/** Responsive limit so the bottom floating pill never overflows on Android screens. */
export function getMaxPinnedTools(viewportWidth?: number): number {
  const width =
    viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1024);
  return width < 640 ? 3 : 4;
}

export function loadPinnedTools(): PinnableToolId[] {
  try {
    const raw = localStorage.getItem(PINNED_TOOLS_STORAGE_KEY);
    if (raw === null) {
      return [...DEFAULT_PINNED_TOOLS];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [...DEFAULT_PINNED_TOOLS];
    }
    const seen = new Set<PinnableToolId>();
    const result: PinnableToolId[] = [];
    for (const item of parsed) {
      if (typeof item === 'string' && VALID_PINNABLE_IDS.has(item)) {
        const id = item as PinnableToolId;
        if (!seen.has(id)) {
          seen.add(id);
          result.push(id);
        }
      }
    }
    return result;
  } catch {
    return [...DEFAULT_PINNED_TOOLS];
  }
}

export function savePinnedTools(pinned: readonly PinnableToolId[]): void {
  try {
    localStorage.setItem(PINNED_TOOLS_STORAGE_KEY, JSON.stringify(pinned));
  } catch {
    // Ignore storage quota / private mode errors gracefully
  }
}
