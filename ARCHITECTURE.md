# nvn Whiteboard — Architecture (Phase 1)

`nvn Whiteboard` is a lightweight, open-source, infinite-canvas whiteboard built with React, TypeScript, Vite, Tailwind CSS, Zustand, Lucide React, and `perfect-freehand`.

## Folder Structure

```text
nvn-whiteboard/
├── ARCHITECTURE.md
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── main.tsx                     # App entry point
    ├── App.tsx                      # Root layout combining CanvasStage, HUD, and Toolbar
    ├── index.css                    # Tailwind entry & touch-action / custom slider styles
    │
    ├── i18n/
    │   ├── en.ts                    # Default English UI dictionary (strictly typed)
    │   └── index.ts                 # Lightweight `useTranslation()` hook & locale registry
    │
    ├── engine/                      # Pure TypeScript canvas engine (framework-agnostic)
    │   ├── types.ts                 # Discriminated union CanvasElement, PointTuple, Viewport
    │   ├── math.ts                  # Coordinate quantization, AABB, segment distance, transforms
    │   ├── registry.ts              # Extensible ElementRegistry (render, hitTest, bounds, serde)
    │   ├── elements/
    │   │   ├── strokeElement.ts      # 'stroke' handler (Pen)
    │   │   ├── highlighterElement.ts # 'highlighter' handler (multi-pass upright chisel nib)
    │   │   └── eraserElement.ts      # 'eraser' mask handler (destination-out + RDP simplify)
    │   ├── tools/
    │   │   ├── types.ts             # ToolHandler interface & pointer/gesture context
    │   │   ├── inkTool.ts           # Pen & Highlighter tool (coalesced pointer events)
    │   │   ├── eraserTool.ts        # Continuous stroke-eraser tool
    │   │   └── panTool.ts           # Hand / viewport drag tool
    │   ├── backgroundRenderer.ts    # World-aligned Solid / Dot Grid / Square Grid renderer
    │   └── serializer.ts            # Compact JSON board serialization/deserialization
    │
    ├── store/
    │   └── whiteboardStore.ts       # Zustand store: elements, undo/redo stacks, camera, slots, prefs
    │
    └── components/
        ├── AppLogo.tsx              # Swappable "nvn Whiteboard" brand badge
        ├── CanvasStage.tsx          # High-DPI HTML5 2D Canvas with pan/zoom/pinch & culling
        ├── FloatingToolbar.tsx      # Microsoft-Whiteboard-style bottom pill + Clear confirm
        ├── InkSettingsPopover.tsx   # Preset palette, custom HSV color wheel, size & opacity sliders
        ├── ColorWheelPicker.tsx     # Smooth Canvas HSV color wheel + hex input
        ├── TopControls.tsx          # Background style switcher & Light/Dark mode toggle
        └── ZoomControls.tsx         # Bottom-right zoom +/-/reset pill
```

---

## Extensible Element & Tool Registry (`src/engine/`)

### 1. Discriminated Element Union
Every item on the board implements `BaseElement` and carries a `type` discriminator:

```ts
export type PointTuple = [x: number, y: number, pressure: number];
export type Bounds = [minX: number, minY: number, maxX: number, maxY: number];

export interface BaseElement {
  id: string;
  type: ElementType; // 'stroke' | (future: 'sticky-note' | 'shape' | 'text' | 'image')
  bounds: Bounds;
  locked?: boolean;
}
```

Currently `'stroke'` is registered (`StrokeElement`). Points are stored as compact numeric tuples `[x, y, pressure]` with `x` and `y` quantized to 1 decimal place (`Math.round(n * 10) / 10`).

### 2. `ElementRegistry`
`src/engine/registry.ts` decouples the core canvas loop, hit-testing, and serialization from concrete element implementations. Each element type registers an `ElementHandler<T>`:

- **`render(ctx, element, renderContext)`** — Draws the element onto a transformed 2D canvas context. For `'stroke'`, `Path2D` geometry generated via `perfect-freehand` is cached by stroke identity so pan/zoom/redraws run at 60fps without tessellation overhead.
- **`getBounds(element)`** — Computes or returns the element's world-space AABB `[minX, minY, maxX, maxY]` for O(1) viewport culling.
- **`hitTest(element, worldPoint, threshold)`** — Performs fast AABB rejection followed by precise geometric hit-testing (point-to-polyline distance for strokes).
- **`serialize(element)` / `deserialize(raw)`** — Converts elements to and from compact JSON payloads.

Adding `'sticky-note'`, `'shape'`, `'text'`, or `'image'` in future phases requires only creating a new handler module in `src/engine/elements/` and registering it in `elementRegistry` — zero refactoring of `CanvasStage`, the eraser/hit-tester, or the serializer.

### 3. `ToolRegistry` & Interaction Pipeline
`CanvasStage.tsx` normalizes mouse, touch, and stylus Pointer Events (plus multi-touch pinch/pan gestures) and delegates active tool input to the registered `ToolHandler` (`ink`, `eraser`, `pan`) via a clean `ToolContext` bridge.
