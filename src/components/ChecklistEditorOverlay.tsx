import { useEffect, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import {
  computeChecklistBounds,
  computeChecklistHeight,
  createElementId,
  type ChecklistElement,
  type ChecklistItem,
} from '../engine';
import { useWhiteboardStore } from '../store/whiteboardStore';

export function ChecklistEditorOverlay() {
  const editingElementId = useWhiteboardStore((s) => s.editingElementId);
  const elements = useWhiteboardStore((s) => s.elements);
  const theme = useWhiteboardStore((s) => s.theme);
  const updateElements = useWhiteboardStore((s) => s.updateElements);
  const setEditingElementId = useWhiteboardStore((s) => s.setEditingElementId);

  const element = editingElementId
    ? elements.find((e): e is ChecklistElement => e.id === editingElementId && e.type === 'checklist')
    : undefined;

  const [title, setTitle] = useState('');
  const [items, setItems] = useState<ChecklistItem[]>([]);

  useEffect(() => {
    if (element) {
      setTitle(element.title);
      setItems(element.items.map((it) => ({ ...it })));
    }
  }, [element]);

  useEffect(() => {
    if (!element) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setEditingElementId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [element, setEditingElementId]);

  if (!element) return null;

  const darkMode = theme === 'dark';

  const commit = () => {
    const cleanedItems = items.map((it) => ({ ...it, text: it.text.trim() })).filter((it) => it.text.length > 0);
    const nextItems =
      cleanedItems.length > 0 ? cleanedItems : [{ id: createElementId(), text: 'New task', done: false }];
    const nextH = computeChecklistHeight(nextItems.length);
    const updated: ChecklistElement = {
      ...element,
      title: title.trim() || 'Checklist',
      items: nextItems,
      height: nextH,
      bounds: computeChecklistBounds(element.x, element.y, element.width, nextH),
    };
    updateElements([updated]);
    setEditingElementId(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-canvas-ui="modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) commit();
      }}
    >
      <div
        className={`w-full max-w-sm rounded-2xl border p-4 shadow-2xl ${
          darkMode
            ? 'border-zinc-700 bg-zinc-900 text-zinc-100'
            : 'border-zinc-200 bg-white text-zinc-900'
        }`}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Checklist title"
            className={`flex-1 rounded-lg border px-2.5 py-1.5 text-sm font-semibold outline-none focus:ring-2 focus:ring-blue-500/40 ${
              darkMode ? 'border-zinc-700 bg-zinc-800' : 'border-zinc-300 bg-zinc-50'
            }`}
          />
          <button
            type="button"
            onClick={commit}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-200/50 hover:text-zinc-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
          {items.map((item, idx) => (
            <div key={item.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={item.done}
                onChange={() =>
                  setItems((prev) =>
                    prev.map((it, i) => (i === idx ? { ...it, done: !it.done } : it))
                  )
                }
                className="h-4 w-4 rounded accent-blue-600"
              />
              <input
                type="text"
                value={item.text}
                onChange={(e) =>
                  setItems((prev) =>
                    prev.map((it, i) => (i === idx ? { ...it, text: e.target.value } : it))
                  )
                }
                className={`flex-1 rounded-lg border px-2 py-1 text-xs outline-none ${
                  darkMode ? 'border-zinc-700 bg-zinc-800' : 'border-zinc-300 bg-white'
                }`}
              />
              <button
                type="button"
                onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                className="rounded-lg p-1 text-zinc-400 hover:text-red-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="mt-3 flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={() =>
              setItems((prev) => [...prev, { id: createElementId(), text: '', done: false }])
            }
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue-500/10"
          >
            <Plus className="h-3.5 w-3.5" />
            Add item
          </button>
          <button
            type="button"
            onClick={commit}
            className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
