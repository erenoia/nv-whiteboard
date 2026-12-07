import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  boundsIntersect,
  buildHighlighterPassPaths,
  buildZOrderRuns,
  clamp,
  drawEraserSegment,
  drawHighlighterNibSegment,
  elementRegistry,
  getRulerLengthPx,
  getViewportWorldBounds,
  HIGHLIGHTER_LAYER_MAX_ALPHA,
  HIGHLIGHTER_PASS_ALPHA,
  isInkLayerElement,
  projectPointOntoProtractorArc,
  projectPointOntoRulerEdge,
  PROTRACTOR_DEFAULT_RADIUS_PX,
  registerFormulaReadyCallback,
  registerImageReadyCallback,
  renderCanvasBackground,
  RULER_HEIGHT_PX,
  screenToWorld,
  toolRegistry,
  type CameraState,
  type CanvasElement,
  type HighlighterElement,
  type Point2D,
  type StrokeElement,
  type ToolContext,
  type ToolId,
  type ToolInputPoint,
} from '../engine';
import { useTranslation } from '../i18n';
import {
  isInkSlotId,
  MAX_ZOOM,
  MIN_ZOOM,
  useWhiteboardStore,
} from '../store/whiteboardStore';
import { PomodoroPill } from './PomodoroPill';
import { ProtractorOverlay } from './ProtractorOverlay';
import { RulerOverlay } from './RulerOverlay';

const PDF_PAGE_DRAG_MIME = 'application/x-erenoia-pdf-page';

const LazyAiAssistantDrawer = lazy(() =>
  import('./AiAssistantDrawer').then((m) => ({ default: m.AiAssistantDrawer }))
);
const LazyCalculatorCard = lazy(() =>
  import('./CalculatorCard').then((m) => ({ default: m.CalculatorCard }))
);
const LazyFormulasPanel = lazy(() =>
  import('./FormulasPanel').then((m) => ({ default: m.FormulasPanel }))
);
const LazyPdfSidebar = lazy(() =>
  import('./PdfSidebar').then((m) => ({ default: m.PdfSidebar }))
);

const PALM_REJECTION_COOLDOWN_MS = 500;

type GestureMode = 'idle' | 'tool' | 'pan' | 'pinch' | 'wait-release';

interface TrackedPointer {
  x: number;
  y: number;
  pointerType: string;
}

function ensureOffscreenCanvas(
  ref: React.MutableRefObject<HTMLCanvasElement | null>,
  widthPx: number,
  heightPx: number
): HTMLCanvasElement {
  if (!ref.current) {
    ref.current = document.createElement('canvas');
  }
  const c = ref.current;
  if (c.width !== widthPx || c.height !== heightPx) {
    c.width = widthPx;
    c.height = heightPx;
  }
  return c;
}

function clearOffscreen(c: HTMLCanvasElement | null): void {
  if (!c) return;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
  }
}

type CachedStageRun =
  | {
      kind: 'ink';
      penCanvas: HTMLCanvasElement | null;
      hlCanvas: HTMLCanvasElement | null;
    }
  | {
      kind: 'objects';
      items: CanvasElement[];
    };

function ensurePooledCanvas(
  pool: HTMLCanvasElement[],
  idx: number,
  widthPx: number,
  heightPx: number
): HTMLCanvasElement {
  let c = pool[idx];
  if (!c) {
    c = document.createElement('canvas');
    pool[idx] = c;
  }
  if (c.width !== widthPx || c.height !== heightPx) {
    c.width = widthPx;
    c.height = heightPx;
  }
  return c;
}

export function CanvasStage() {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Persistent offscreen layer caches (z-order interleaved ink runs + object runs)
  const layerRunsRef = useRef<CachedStageRun[]>([]);
  const penPoolRef = useRef<HTMLCanvasElement[]>([]);
  const hlPoolRef = useRef<HTMLCanvasElement[]>([]);
  const workingEraserPenPoolRef = useRef<HTMLCanvasElement[]>([]);
  const workingEraserHlPoolRef = useRef<HTMLCanvasElement[]>([]);
  const workingHighlighterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activePassCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const compositeHighlighterCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const hasCommittedFramesRef = useRef(false);
  const committedDirtyRef = useRef(true);
  const isHighlighterDraggingRef = useRef(false);
  const isAreaEraserDraggingRef = useRef(false);
  const lastPenActiveAtRef = useRef(0);

  const activeTool = useWhiteboardStore((s) => s.activeTool);
  const calculatorOpen = useWhiteboardStore((s) => s.calculatorOpen);
  const pdfPanelOpen = useWhiteboardStore((s) => s.pdfPanelOpen);
  const formulasPanelOpen = useWhiteboardStore((s) => s.formulasPanelOpen);
  const aiPanelOpen = useWhiteboardStore((s) => s.aiPanelOpen);
  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanDragging, setIsPanDragging] = useState(false);
  const [viewportSize, setViewportSize] = useState({ width: 1024, height: 768 });

  // Mutable engine refs for zero-overhead 60fps rendering
  const viewportRef = useRef({ width: 0, height: 0, dpr: 1 });
  const draftElementRef = useRef<CanvasElement | null>(null);
  const previewTransformElementsRef = useRef<CanvasElement[] | null>(null);
  const hiddenIdsRef = useRef<ReadonlySet<string>>(new Set());
  const rafIdRef = useRef<number | null>(null);
  const dirtyRef = useRef(true);

  // Pointer & multi-touch gesture refs
  const activePointersRef = useRef<Map<number, TrackedPointer>>(new Map());
  const gestureModeRef = useRef<GestureMode>('idle');
  const activeToolPointerIdRef = useRef<number | null>(null);
  const activeDragToolIdRef = useRef<ToolId | null>(null);
  const panLastRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const pinchPrevRef = useRef<{ midX: number; midY: number; dist: number } | null>(null);
  const spacePressedRef = useRef(false);

  const rebuildCommittedLayers = useCallback(() => {
    const mainCanvas = canvasRef.current;
    if (!mainCanvas || mainCanvas.width === 0 || mainCanvas.height === 0) return;

    committedDirtyRef.current = false;

    const { width, height, dpr } = viewportRef.current;
    const state = useWhiteboardStore.getState();
    const { camera, elements, theme } = state;
    const darkMode = theme === 'dark';
    const hiddenIds = hiddenIdsRef.current;
    const viewBounds = getViewportWorldBounds(width, height, camera, 48);

    const visibleElements: CanvasElement[] = [];
    let hasFrames = false;

    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (hiddenIds.has(el.id)) continue;
      if (!boundsIntersect(el.bounds, viewBounds)) continue;
      visibleElements.push(el);
      if (el.type === 'frame') hasFrames = true;
    }

    hasCommittedFramesRef.current = hasFrames;

    const wPx = mainCanvas.width;
    const hPx = mainCanvas.height;
    const zRuns = buildZOrderRuns(visibleElements);
    const nextRuns: CachedStageRun[] = [];
    let inkPoolIdx = 0;

    for (let r = 0; r < zRuns.length; r++) {
      const run = zRuns[r];
      if (run.kind === 'objects') {
        nextRuns.push({ kind: 'objects', items: run.elements });
        continue;
      }

      let runHasPen = false;
      let runHasHl = false;
      for (let i = 0; i < run.elements.length; i++) {
        if (run.elements[i].type === 'stroke') runHasPen = true;
        else if (run.elements[i].type === 'highlighter') runHasHl = true;
      }

      let penCanvas: HTMLCanvasElement | null = null;
      if (runHasPen) {
        penCanvas = ensurePooledCanvas(penPoolRef.current, inkPoolIdx, wPx, hPx);
        const penCtx = penCanvas.getContext('2d');
        if (penCtx) {
          penCtx.setTransform(1, 0, 0, 1, 0, 0);
          penCtx.clearRect(0, 0, wPx, hPx);
          penCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          penCtx.translate(camera.x, camera.y);
          penCtx.scale(camera.zoom, camera.zoom);

          for (let i = 0; i < run.elements.length; i++) {
            const el = run.elements[i];
            if (el.type === 'stroke' || el.type === 'eraser') {
              elementRegistry.render(penCtx, el, { zoom: camera.zoom, darkMode });
            }
          }
          for (let i = 0; i < run.laterErasers.length; i++) {
            elementRegistry.render(penCtx, run.laterErasers[i], { zoom: camera.zoom, darkMode });
          }
        }
      }

      let hlCanvas: HTMLCanvasElement | null = null;
      if (runHasHl) {
        hlCanvas = ensurePooledCanvas(hlPoolRef.current, inkPoolIdx, wPx, hPx);
        const passCanvas = ensureOffscreenCanvas(activePassCanvasRef, wPx, hPx);
        const hlCtx = hlCanvas.getContext('2d');
        const passCtx = passCanvas.getContext('2d');

        if (hlCtx && passCtx) {
          hlCtx.setTransform(1, 0, 0, 1, 0, 0);
          hlCtx.clearRect(0, 0, wPx, hPx);

          for (let i = 0; i < run.elements.length; i++) {
            const el = run.elements[i];
            if (el.type === 'highlighter') {
              const passPaths = buildHighlighterPassPaths(el);
              for (let p = 0; p < passPaths.length; p++) {
                passCtx.setTransform(1, 0, 0, 1, 0, 0);
                passCtx.clearRect(0, 0, wPx, hPx);
                passCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
                passCtx.translate(camera.x, camera.y);
                passCtx.scale(camera.zoom, camera.zoom);
                passCtx.globalCompositeOperation = 'source-over';
                passCtx.globalAlpha = 1;
                passCtx.fillStyle = el.color;
                passCtx.fill(passPaths[p], 'nonzero');

                hlCtx.save();
                hlCtx.setTransform(1, 0, 0, 1, 0, 0);
                hlCtx.globalCompositeOperation = 'source-over';
                hlCtx.globalAlpha = HIGHLIGHTER_PASS_ALPHA;
                hlCtx.drawImage(passCanvas, 0, 0);
                hlCtx.restore();
              }
            } else if (el.type === 'eraser') {
              hlCtx.save();
              hlCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
              hlCtx.translate(camera.x, camera.y);
              hlCtx.scale(camera.zoom, camera.zoom);
              elementRegistry.render(hlCtx, el, { zoom: camera.zoom, darkMode });
              hlCtx.restore();
            }
          }

          if (run.laterErasers.length > 0) {
            hlCtx.save();
            hlCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
            hlCtx.translate(camera.x, camera.y);
            hlCtx.scale(camera.zoom, camera.zoom);
            for (let i = 0; i < run.laterErasers.length; i++) {
              elementRegistry.render(hlCtx, run.laterErasers[i], { zoom: camera.zoom, darkMode });
            }
            hlCtx.restore();
          }

          clearOffscreen(passCanvas);
        }
      }

      if (penCanvas || hlCanvas) {
        nextRuns.push({ kind: 'ink', penCanvas, hlCanvas });
        inkPoolIdx++;
      }
    }

    layerRunsRef.current = nextRuns;
  }, []);

  const renderFrame = useCallback(() => {
    rafIdRef.current = null;
    if (!dirtyRef.current) return;
    dirtyRef.current = false;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const { width, height, dpr } = viewportRef.current;
    if (width === 0 || height === 0) return;

    if (
      committedDirtyRef.current &&
      !isHighlighterDraggingRef.current &&
      !isAreaEraserDraggingRef.current
    ) {
      rebuildCommittedLayers();
    }

    const state = useWhiteboardStore.getState();
    const {
      camera,
      background,
      theme,
      activeTool: currentTool,
      editingElementId,
    } = state;
    const darkMode = theme === 'dark';

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderCanvasBackground(ctx, width, height, camera, background, theme);

    const previewItems = previewTransformElementsRef.current;
    const previewFrames = previewItems
      ? previewItems.filter((e) => e.type === 'frame')
      : [];

    // Render printable A4 frames softly behind all ink & objects
    if (hasCommittedFramesRef.current || previewFrames.length > 0) {
      const viewBounds = getViewportWorldBounds(width, height, camera, 48);
      const hiddenIds = hiddenIdsRef.current;
      const elements = state.elements;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(camera.x, camera.y);
      ctx.scale(camera.zoom, camera.zoom);

      for (let i = 0; i < elements.length; i++) {
        const el = elements[i];
        if (el.type !== 'frame' || hiddenIds.has(el.id)) continue;
        if (!boundsIntersect(el.bounds, viewBounds)) continue;
        elementRegistry.render(ctx, el, { zoom: camera.zoom, darkMode });
      }
      for (const pf of previewFrames) {
        elementRegistry.render(ctx, pf, { zoom: camera.zoom, darkMode, isPreview: true });
      }
      ctx.restore();
    }

    const draft = draftElementRef.current;
    const draftPen = draft && draft.type === 'stroke' ? (draft as StrokeElement) : null;
    const previewPens = previewItems
      ? previewItems.filter((e): e is StrokeElement => e.type === 'stroke')
      : [];
    const previewHighlighters = previewItems
      ? previewItems.filter((e): e is HighlighterElement => e.type === 'highlighter')
      : [];
    const previewObjects = previewItems
      ? previewItems.filter((e) => !isInkLayerElement(e) && e.type !== 'frame')
      : [];

    // Render committed runs in exact z-order (ink <-> objects)
    const runs = layerRunsRef.current;
    let inkRunIdx = 0;
    for (let r = 0; r < runs.length; r++) {
      const run = runs[r];
      if (run.kind === 'objects') {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.translate(camera.x, camera.y);
        ctx.scale(camera.zoom, camera.zoom);
        for (let i = 0; i < run.items.length; i++) {
          const el = run.items[i];
          const renderEl =
            el.id === editingElementId && (el.type === 'sticky-note' || el.type === 'text')
              ? { ...el, text: '' }
              : el;
          elementRegistry.render(ctx, renderEl, { zoom: camera.zoom, darkMode });
        }
        ctx.restore();
        continue;
      }

      const penSrc = isAreaEraserDraggingRef.current
        ? run.penCanvas
          ? workingEraserPenPoolRef.current[inkRunIdx] ?? null
          : null
        : run.penCanvas;
      const hlSrc = isAreaEraserDraggingRef.current
        ? run.hlCanvas
          ? workingEraserHlPoolRef.current[inkRunIdx] ?? null
          : null
        : run.hlCanvas;
      inkRunIdx++;

      const drawRunPen = () => {
        if (!penSrc) return;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.drawImage(penSrc, 0, 0);
        ctx.restore();
      };

      const drawRunHl = () => {
        if (!hlSrc) return;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = darkMode ? 'source-over' : 'multiply';
        ctx.globalAlpha = HIGHLIGHTER_LAYER_MAX_ALPHA;
        ctx.drawImage(hlSrc, 0, 0);
        ctx.restore();
      };

      if (darkMode) {
        drawRunHl();
        drawRunPen();
      } else {
        drawRunPen();
        drawRunHl();
      }
    }

    // Active live highlighter drag overlay on top
    if (isHighlighterDraggingRef.current) {
      const comp = ensureOffscreenCanvas(
        compositeHighlighterCanvasRef,
        canvas.width,
        canvas.height
      );
      const compCtx = comp.getContext('2d');
      if (compCtx) {
        compCtx.setTransform(1, 0, 0, 1, 0, 0);
        compCtx.clearRect(0, 0, comp.width, comp.height);
        if (workingHighlighterCanvasRef.current) {
          compCtx.globalCompositeOperation = 'source-over';
          compCtx.globalAlpha = 1;
          compCtx.drawImage(workingHighlighterCanvasRef.current, 0, 0);
        }
        if (activePassCanvasRef.current) {
          compCtx.globalCompositeOperation = 'source-over';
          compCtx.globalAlpha = HIGHLIGHTER_PASS_ALPHA;
          compCtx.drawImage(activePassCanvasRef.current, 0, 0);
        }
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = darkMode ? 'source-over' : 'multiply';
        ctx.globalAlpha = HIGHLIGHTER_LAYER_MAX_ALPHA;
        ctx.drawImage(comp, 0, 0);
        ctx.restore();
      }
    }

    // Active draft pen & transform previews (move/resize) rendered cleanly on top
    if (
      draftPen ||
      previewPens.length > 0 ||
      previewHighlighters.length > 0 ||
      previewObjects.length > 0
    ) {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(camera.x, camera.y);
      ctx.scale(camera.zoom, camera.zoom);
      if (draftPen) {
        elementRegistry.render(ctx, draftPen, {
          zoom: camera.zoom,
          darkMode,
          isPreview: true,
        });
      }
      for (const pEl of previewPens) {
        elementRegistry.render(ctx, pEl, { zoom: camera.zoom, darkMode, isPreview: true });
      }
      if (previewHighlighters.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = darkMode ? 'source-over' : 'multiply';
        for (const hl of previewHighlighters) {
          elementRegistry.render(ctx, hl, { zoom: camera.zoom, darkMode, isPreview: true });
        }
        ctx.restore();
      }
      for (const obj of previewObjects) {
        elementRegistry.render(ctx, obj, { zoom: camera.zoom, darkMode, isPreview: true });
      }
      ctx.restore();
    }

    // Screen-space tool cursor / selection overlay
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (
      !spacePressedRef.current &&
      gestureModeRef.current !== 'pan' &&
      gestureModeRef.current !== 'pinch'
    ) {
      const handler = toolRegistry.get(currentTool);
      handler?.renderOverlay?.(ctx, camera, darkMode, toolContextRef.current);
    }
  }, [rebuildCommittedLayers]);

  const scheduleRender = useCallback(() => {
    dirtyRef.current = true;
    if (rafIdRef.current === null) {
      rafIdRef.current = window.requestAnimationFrame(renderFrame);
    }
  }, [renderFrame]);

  // ToolContext bridge passed to ToolRegistry handlers
  const toolContextRef = useRef<ToolContext>({
    getCamera: () => useWhiteboardStore.getState().camera,
    setCamera: (next: CameraState) => useWhiteboardStore.getState().setCamera(next),
    getTheme: () => useWhiteboardStore.getState().theme,
    getElements: () => useWhiteboardStore.getState().elements,
    getSelectedIds: () => useWhiteboardStore.getState().selectedIds,
    setSelectedIds: (ids: string[]) => useWhiteboardStore.getState().setSelectedIds(ids),
    setEditingElementId: (id: string | null) =>
      useWhiteboardStore.getState().setEditingElementId(id),
    switchToTool: (tool) => useWhiteboardStore.getState().selectTool(tool),
    getActiveInk: () => {
      const state = useWhiteboardStore.getState();
      const slotId = isInkSlotId(state.activeTool) ? state.activeTool : 'pen-1';
      return state.inkSlots[slotId];
    },
    getActiveShape: () => useWhiteboardStore.getState().activeShapeKind,
    getActiveStamp: () => useWhiteboardStore.getState().activeStampId,
    getEraserConfig: () => {
      const state = useWhiteboardStore.getState();
      return { mode: state.eraserMode, size: state.eraserSize };
    },
    getHoldToSnapEnabled: () => useWhiteboardStore.getState().holdToSnap,
    snapScreenPointToRuler: (screenX, screenY, currentEdge) => {
      const state = useWhiteboardStore.getState();
      if (!state.ruler.visible) {
        return { screenX, screenY, edge: null };
      }
      const vw = viewportRef.current.width || 1024;
      const vh = viewportRef.current.height || 768;
      const lengthPx = getRulerLengthPx(vw);
      const cx = clamp(state.ruler.cx ?? vw / 2, 40, Math.max(40, vw - 40));
      const cy = clamp(state.ruler.cy ?? vh / 2, 40, Math.max(40, vh - 40));
      return projectPointOntoRulerEdge(
        screenX,
        screenY,
        {
          cx,
          cy,
          angleDeg: state.ruler.angleDeg,
          lengthPx,
          heightPx: RULER_HEIGHT_PX,
        },
        currentEdge
      );
    },
    snapScreenPointToProtractor: (screenX, screenY, alreadySnapped) => {
      const state = useWhiteboardStore.getState();
      if (!state.protractor.visible) {
        return { screenX, screenY, snapped: false, localAngleRad: 0 };
      }
      const vw = viewportRef.current.width || 1024;
      const vh = viewportRef.current.height || 768;
      const cx = clamp(state.protractor.cx ?? vw / 2, 40, Math.max(40, vw - 40));
      const cy = clamp(state.protractor.cy ?? vh / 2, 40, Math.max(40, vh - 40));
      return projectPointOntoProtractorArc(
        screenX,
        screenY,
        {
          cx,
          cy,
          radiusPx: state.protractor.radiusPx || PROTRACTOR_DEFAULT_RADIUS_PX,
          angleDeg: state.protractor.angleDeg,
          mode: state.protractor.mode,
        },
        alreadySnapped
      );
    },
    commitElement: (el) => useWhiteboardStore.getState().addElement(el),
    updateElements: (updated) => useWhiteboardStore.getState().updateElements(updated),
    commitErase: (ids) => useWhiteboardStore.getState().eraseElements(ids),
    setDraftElement: (el) => {
      draftElementRef.current = el;
    },
    setHiddenElementIds: (ids) => {
      hiddenIdsRef.current = ids;
    },
    setPreviewTransformElements: (elements) => {
      previewTransformElementsRef.current = elements;
    },
    markCommittedDirty: () => {
      committedDirtyRef.current = true;
    },

    beginHighlighterDrag: () => {
      const mainCanvas = canvasRef.current;
      if (!mainCanvas) return;
      if (committedDirtyRef.current) {
        rebuildCommittedLayers();
      }
      isHighlighterDraggingRef.current = true;
      const working = ensureOffscreenCanvas(
        workingHighlighterCanvasRef,
        mainCanvas.width,
        mainCanvas.height
      );
      clearOffscreen(working);
      const passCanvas = ensureOffscreenCanvas(
        activePassCanvasRef,
        mainCanvas.width,
        mainCanvas.height
      );
      clearOffscreen(passCanvas);
    },

    drawHighlighterSegment: (from: Point2D, to: Point2D | null, size: number, color: string) => {
      const mainCanvas = canvasRef.current;
      if (!mainCanvas) return;
      const passCanvas = ensureOffscreenCanvas(
        activePassCanvasRef,
        mainCanvas.width,
        mainCanvas.height
      );
      const passCtx = passCanvas.getContext('2d');
      if (!passCtx) return;

      const { dpr } = viewportRef.current;
      const camera = useWhiteboardStore.getState().camera;
      passCtx.save();
      passCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      passCtx.translate(camera.x, camera.y);
      passCtx.scale(camera.zoom, camera.zoom);
      drawHighlighterNibSegment(passCtx, from, to, size, color);
      passCtx.restore();
    },

    bakeHighlighterPass: () => {
      const working = workingHighlighterCanvasRef.current;
      const passCanvas = activePassCanvasRef.current;
      if (!working || !passCanvas) return;
      const wCtx = working.getContext('2d');
      if (!wCtx) return;

      wCtx.save();
      wCtx.setTransform(1, 0, 0, 1, 0, 0);
      wCtx.globalCompositeOperation = 'source-over';
      wCtx.globalAlpha = HIGHLIGHTER_PASS_ALPHA;
      wCtx.drawImage(passCanvas, 0, 0);
      wCtx.restore();

      clearOffscreen(passCanvas);
    },

    endHighlighterDrag: () => {
      isHighlighterDraggingRef.current = false;
      clearOffscreen(activePassCanvasRef.current);
      clearOffscreen(workingHighlighterCanvasRef.current);
    },

    beginAreaEraserDrag: () => {
      const mainCanvas = canvasRef.current;
      if (!mainCanvas) return;
      if (committedDirtyRef.current) {
        rebuildCommittedLayers();
      }
      isAreaEraserDraggingRef.current = true;

      const runs = layerRunsRef.current;
      let inkIdx = 0;
      for (let r = 0; r < runs.length; r++) {
        const run = runs[r];
        if (run.kind !== 'ink') continue;
        if (run.penCanvas) {
          const wPen = ensurePooledCanvas(
            workingEraserPenPoolRef.current,
            inkIdx,
            mainCanvas.width,
            mainCanvas.height
          );
          clearOffscreen(wPen);
          wPen.getContext('2d')?.drawImage(run.penCanvas, 0, 0);
        }
        if (run.hlCanvas) {
          const wHl = ensurePooledCanvas(
            workingEraserHlPoolRef.current,
            inkIdx,
            mainCanvas.width,
            mainCanvas.height
          );
          clearOffscreen(wHl);
          wHl.getContext('2d')?.drawImage(run.hlCanvas, 0, 0);
        }
        inkIdx++;
      }
    },

    drawAreaEraserSegment: (from: Point2D | null, to: Point2D, size: number) => {
      const { dpr } = viewportRef.current;
      const camera = useWhiteboardStore.getState().camera;

      const eraseOnCanvas = (c: HTMLCanvasElement | null) => {
        if (!c) return;
        const eCtx = c.getContext('2d');
        if (!eCtx) return;
        eCtx.save();
        eCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        eCtx.translate(camera.x, camera.y);
        eCtx.scale(camera.zoom, camera.zoom);
        drawEraserSegment(eCtx, from, to, size);
        eCtx.restore();
      };

      const runs = layerRunsRef.current;
      let inkIdx = 0;
      for (let r = 0; r < runs.length; r++) {
        const run = runs[r];
        if (run.kind !== 'ink') continue;
        if (run.penCanvas) eraseOnCanvas(workingEraserPenPoolRef.current[inkIdx] ?? null);
        if (run.hlCanvas) eraseOnCanvas(workingEraserHlPoolRef.current[inkIdx] ?? null);
        inkIdx++;
      }
    },

    endAreaEraserDrag: () => {
      isAreaEraserDraggingRef.current = false;
      for (const c of workingEraserPenPoolRef.current) clearOffscreen(c);
      for (const c of workingEraserHlPoolRef.current) clearOffscreen(c);
    },

    requestRender: scheduleRender,
    getViewportSize: () => ({
      width: viewportRef.current.width,
      height: viewportRef.current.height,
    }),
    onAiRegionCaptured: (worldBounds) => {
      void useWhiteboardStore.getState().captureAiRegion(worldBounds);
    },
  });

  // Subscribe to store mutations & async image hydration
  useEffect(() => {
    const refreshReady = () => {
      committedDirtyRef.current = true;
      scheduleRender();
    };
    registerImageReadyCallback(refreshReady);
    registerFormulaReadyCallback(refreshReady);
    const cancelActiveToolGesture = (fallbackTool?: ToolId) => {
      if (gestureModeRef.current === 'tool') {
        const dragTool =
          activeDragToolIdRef.current ?? fallbackTool ?? useWhiteboardStore.getState().activeTool;
        toolRegistry.get(dragTool)?.onPointerCancel(toolContextRef.current);
        activeDragToolIdRef.current = null;
        activeToolPointerIdRef.current = null;
        gestureModeRef.current = 'idle';
        setIsPanDragging(false);
      }
      isHighlighterDraggingRef.current = false;
      isAreaEraserDraggingRef.current = false;
    };

    const unsub = useWhiteboardStore.subscribe((state, prevState) => {
      if (state.activeTool !== prevState.activeTool) {
        cancelActiveToolGesture(prevState.activeTool);
        toolRegistry.get(prevState.activeTool)?.clearCursor?.();
      }
      if (
        state.elements !== prevState.elements ||
        state.camera !== prevState.camera ||
        state.theme !== prevState.theme ||
        state.editingElementId !== prevState.editingElementId
      ) {
        committedDirtyRef.current = true;
      }
      scheduleRender();
    });
    scheduleRender();
    return () => {
      unsub();
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [renderFrame]);

  // Keep high-DPI canvas sized accurately with ResizeObserver
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));

      viewportRef.current = { width, height, dpr };
      setViewportSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height }
      );
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      committedDirtyRef.current = true;
      dirtyRef.current = true;
      renderFrame();
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    window.addEventListener('resize', updateSize);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, [renderFrame]);

  // Keyboard shortcuts (Space to pan, Undo/Redo, Duplicate, Delete, Tool hotkeys)
  useEffect(() => {
    const cancelDragForShortcut = () => {
      if (gestureModeRef.current === 'tool') {
        const dragTool = activeDragToolIdRef.current ?? useWhiteboardStore.getState().activeTool;
        toolRegistry.get(dragTool)?.onPointerCancel(toolContextRef.current);
        activeDragToolIdRef.current = null;
        activeToolPointerIdRef.current = null;
        gestureModeRef.current = 'idle';
        setIsPanDragging(false);
      }
      isHighlighterDraggingRef.current = false;
      isAreaEraserDraggingRef.current = false;
    };

    const isBlockingShortcutTarget = (target: EventTarget | null): boolean => {
      if (useWhiteboardStore.getState().editingElementId !== null) return true;
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target.isContentEditable
      ) {
        return true;
      }
      return Boolean(target.closest('[role="dialog"], [aria-modal="true"], [data-canvas-ui="modal"]'));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const store = useWhiteboardStore.getState();
        if (store.zenMode) {
          e.preventDefault();
          store.setZenMode(false);
          return;
        }
      }

      if (isBlockingShortcutTarget(e.target)) return;

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        spacePressedRef.current = true;
        setSpacePressed(true);
        scheduleRender();
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'z') {
        e.preventDefault();
        cancelDragForShortcut();
        if (e.shiftKey) {
          useWhiteboardStore.getState().redo();
        } else {
          useWhiteboardStore.getState().undo();
        }
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        cancelDragForShortcut();
        useWhiteboardStore.getState().redo();
        return;
      }
      if (mod && key === 'd') {
        e.preventDefault();
        useWhiteboardStore.getState().duplicateSelected();
        return;
      }
      if (mod && key === '0') {
        e.preventDefault();
        const { width, height } = viewportRef.current;
        useWhiteboardStore.getState().resetZoom(width, height);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const store = useWhiteboardStore.getState();
        if (store.selectedIds.length > 0) {
          e.preventDefault();
          cancelDragForShortcut();
          store.deleteSelected();
        }
        return;
      }

      if (!mod && !e.altKey) {
        const store = useWhiteboardStore.getState();
        if (key === 'v') {
          cancelDragForShortcut();
          store.selectTool('select');
        } else if (key === '1') {
          cancelDragForShortcut();
          store.selectTool('pen-1');
        } else if (key === '2') {
          cancelDragForShortcut();
          store.selectTool('pen-2');
        } else if (key === '3') {
          cancelDragForShortcut();
          store.selectTool('pen-3');
        } else if (key === '4') {
          cancelDragForShortcut();
          store.selectTool('highlighter');
        } else if (key === 'e') {
          cancelDragForShortcut();
          store.selectTool('eraser');
        } else if (key === 'n') {
          cancelDragForShortcut();
          store.selectTool('sticky-note');
        } else if (key === 't') {
          cancelDragForShortcut();
          store.selectTool('text');
        } else if (key === 'h') {
          cancelDragForShortcut();
          store.selectTool('pan');
        } else if (key === 'f') {
          e.preventDefault();
          const { width, height } = viewportRef.current;
          store.fitToContent(width, height);
        } else if (e.key === '\\') {
          e.preventDefault();
          store.toggleZenMode();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spacePressedRef.current = false;
        setSpacePressed(false);
        scheduleRender();
      }
    };

    const onWindowBlur = () => {
      spacePressedRef.current = false;
      setSpacePressed(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [renderFrame]);

  // Non-passive wheel listener: zoom at pointer by default (Shift+wheel pans horizontally)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (isHighlighterDraggingRef.current || isAreaEraserDraggingRef.current) return;
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      let deltaX = e.deltaX;
      let deltaY = e.deltaY;
      if (e.deltaMode === 1) {
        deltaX *= 16;
        deltaY *= 16;
      } else if (e.deltaMode === 2) {
        deltaX *= 100;
        deltaY *= 100;
      }

      const state = useWhiteboardStore.getState();
      if (e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const panDx = deltaX !== 0 ? deltaX : deltaY;
        state.setCamera({
          ...state.camera,
          x: state.camera.x - panDx,
        });
        return;
      }

      if (deltaY !== 0) {
        const factor = Math.exp(-clamp(deltaY, -240, 240) * 0.0018);
        state.zoomAtScreenPoint(state.camera.zoom * factor, sx, sy);
        return;
      }

      if (deltaX !== 0) {
        state.setCamera({
          ...state.camera,
          x: state.camera.x - deltaX,
        });
      }
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  // Clipboard image paste (Ctrl/Cmd+V)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.isContentEditable)
      ) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void useWhiteboardStore.getState().insertImageFile(blob);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const toToolInput = (
    clientX: number,
    clientY: number,
    pressure: number,
    pointerType: string,
    shiftKey = false
  ): ToolInputPoint => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const screenX = clientX - rect.left;
    const screenY = clientY - rect.top;
    const camera = useWhiteboardStore.getState().camera;
    const [worldX, worldY] = screenToWorld(screenX, screenY, camera);
    return {
      screenX,
      screenY,
      worldX,
      worldY,
      pressure: pressure || 0.5,
      pointerType,
      shiftKey,
    };
  };

  const getPinchMetrics = () => {
    const pts = Array.from(activePointersRef.current.values()).filter(
      (p) => p.pointerType === 'touch'
    );
    if (pts.length < 2) return null;
    const [a, b] = pts;
    return {
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
      dist: Math.hypot(b.x - a.x, b.y - a.y),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const hadOpenMenu =
      useWhiteboardStore.getState().openPopover !== null ||
      document.querySelector('[data-dismiss-on-canvas-click="true"]') !== null;
    useWhiteboardStore.getState().closePopover();
    if (hadOpenMenu) {
      window.dispatchEvent(new CustomEvent('erenoia-dismiss-menus'));
      const rect = canvas.getBoundingClientRect();
      activePointersRef.current.set(e.pointerId, {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        pointerType: e.pointerType,
      });
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Some synthetic events may not support capture
      }
      gestureModeRef.current = 'wait-release';
      return;
    }

    if (e.pointerType === 'pen') {
      lastPenActiveAtRef.current = Date.now();
    }

    const hasActivePen = Array.from(activePointersRef.current.values()).some(
      (p) => p.pointerType === 'pen'
    );
    if (
      e.pointerType === 'touch' &&
      (hasActivePen ||
        (activePointersRef.current.size === 0 &&
          Date.now() - lastPenActiveAtRef.current < PALM_REJECTION_COOLDOWN_MS))
    ) {
      return;
    }

    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    activePointersRef.current.set(e.pointerId, {
      x: sx,
      y: sy,
      pointerType: e.pointerType,
    });

    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Some synthetic events may not support capture
    }

    const touchCount = Array.from(activePointersRef.current.values()).filter(
      (p) => p.pointerType === 'touch'
    ).length;

    // Two or more simultaneous touches -> two-finger pan & pinch-to-zoom (always allowed)
    if (touchCount >= 2) {
      if (gestureModeRef.current === 'tool') {
        const dragTool = activeDragToolIdRef.current ?? useWhiteboardStore.getState().activeTool;
        toolRegistry.get(dragTool)?.onPointerCancel(toolContextRef.current);
        activeDragToolIdRef.current = null;
        activeToolPointerIdRef.current = null;
        isHighlighterDraggingRef.current = false;
        isAreaEraserDraggingRef.current = false;
      }
      gestureModeRef.current = 'pinch';
      pinchPrevRef.current = getPinchMetrics();
      setIsPanDragging(false);
      scheduleRender();
      return;
    }

    // Pen-Only palm rejection: single-finger touch always pans instead of drawing accidental ink
    if (e.pointerType === 'touch' && useWhiteboardStore.getState().stylusOnly) {
      gestureModeRef.current = 'pan';
      panLastRef.current = { x: sx, y: sy };
      setIsPanDragging(true);
      return;
    }

    const isMiddleMouse = e.button === 1;
    const isSpacePan = spacePressedRef.current && e.button === 0;
    if (isMiddleMouse || isSpacePan) {
      e.preventDefault();
      if (gestureModeRef.current === 'tool') {
        const dragTool = activeDragToolIdRef.current ?? useWhiteboardStore.getState().activeTool;
        toolRegistry.get(dragTool)?.onPointerCancel(toolContextRef.current);
        activeDragToolIdRef.current = null;
        activeToolPointerIdRef.current = null;
        isHighlighterDraggingRef.current = false;
        isAreaEraserDraggingRef.current = false;
      }
      gestureModeRef.current = 'pan';
      panLastRef.current = { x: sx, y: sy };
      setIsPanDragging(true);
      return;
    }

    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }

    const currentToolId = useWhiteboardStore.getState().activeTool;
    const handler = toolRegistry.get(currentToolId);
    if (!handler) return;

    gestureModeRef.current = 'tool';
    activeToolPointerIdRef.current = e.pointerId;
    activeDragToolIdRef.current = currentToolId;
    if (currentToolId === 'pan') {
      setIsPanDragging(true);
    }

    const pt = toToolInput(e.clientX, e.clientY, e.pressure, e.pointerType, e.shiftKey);
    handler.onPointerDown(pt, toolContextRef.current);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (e.pointerType === 'pen') {
      lastPenActiveAtRef.current = Date.now();
    }

    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, {
        x: sx,
        y: sy,
        pointerType: e.pointerType,
      });
    }

    const mode = gestureModeRef.current;

    if (mode === 'pinch') {
      const next = getPinchMetrics();
      const prev = pinchPrevRef.current;
      if (next && prev) {
        const cam = useWhiteboardStore.getState().camera;
        const scale = prev.dist > 6 && next.dist > 6 ? next.dist / prev.dist : 1;
        const nextZoom = clamp(cam.zoom * scale, MIN_ZOOM, MAX_ZOOM);

        const worldX = (prev.midX - cam.x) / cam.zoom;
        const worldY = (prev.midY - cam.y) / cam.zoom;
        useWhiteboardStore.getState().setCamera({
          x: next.midX - worldX * nextZoom,
          y: next.midY - worldY * nextZoom,
          zoom: nextZoom,
        });
        pinchPrevRef.current = next;
      }
      return;
    }

    if (mode === 'pan') {
      const dx = sx - panLastRef.current.x;
      const dy = sy - panLastRef.current.y;
      panLastRef.current = { x: sx, y: sy };
      const cam = useWhiteboardStore.getState().camera;
      useWhiteboardStore.getState().setCamera({
        ...cam,
        x: cam.x + dx,
        y: cam.y + dy,
      });
      return;
    }

    if (mode === 'wait-release') return;

    const currentToolId = useWhiteboardStore.getState().activeTool;
    const handler = toolRegistry.get(currentToolId);
    if (!handler) return;

    if (mode === 'tool') {
      if (activeToolPointerIdRef.current !== e.pointerId) return;
      const dragHandler = toolRegistry.get(activeDragToolIdRef.current ?? currentToolId);
      if (!dragHandler) return;
      const coalesced = e.nativeEvent.getCoalescedEvents?.();
      const events = coalesced && coalesced.length > 0 ? coalesced : [e.nativeEvent];
      const mapped = events.map((ev) =>
        toToolInput(ev.clientX, ev.clientY, ev.pressure, ev.pointerType, e.shiftKey)
      );
      dragHandler.onPointerMove(mapped, toolContextRef.current);
      return;
    }

    if (e.pointerType !== 'touch') {
      handler.onPointerMove(
        [toToolInput(e.clientX, e.clientY, e.pressure, e.pointerType)],
        toolContextRef.current
      );
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    if (e.pointerType === 'pen') {
      lastPenActiveAtRef.current = Date.now();
    }
    const canvas = canvasRef.current;
    activePointersRef.current.delete(e.pointerId);

    if (canvas) {
      try {
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    }

    const mode = gestureModeRef.current;

    if (mode === 'pinch') {
      pinchPrevRef.current = null;
      gestureModeRef.current = activePointersRef.current.size > 0 ? 'wait-release' : 'idle';
      return;
    }

    if (mode === 'wait-release') {
      if (activePointersRef.current.size === 0) {
        gestureModeRef.current = 'idle';
      }
      return;
    }

    if (mode === 'pan') {
      if (activePointersRef.current.size === 0) {
        gestureModeRef.current = 'idle';
        setIsPanDragging(false);
      }
      return;
    }

    if (mode === 'tool' && activeToolPointerIdRef.current === e.pointerId) {
      const targetToolId = activeDragToolIdRef.current ?? useWhiteboardStore.getState().activeTool;
      const handler = toolRegistry.get(targetToolId);
      if (handler) {
        if (cancelled) {
          handler.onPointerCancel(toolContextRef.current);
        } else {
          handler.onPointerUp(
            toToolInput(e.clientX, e.clientY, e.pressure, e.pointerType, e.shiftKey),
            toolContextRef.current
          );
        }
      }
      activeDragToolIdRef.current = null;
      activeToolPointerIdRef.current = null;
      gestureModeRef.current = 'idle';
      setIsPanDragging(false);
    }
  };

  const handlePointerLeave = () => {
    const currentToolId = useWhiteboardStore.getState().activeTool;
    toolRegistry.get(currentToolId)?.clearCursor?.();
    scheduleRender();
  };

  let cursorClass = 'cursor-none';
  if (isPanDragging) {
    cursorClass = 'cursor-grabbing';
  } else if (spacePressed || activeTool === 'pan') {
    cursorClass = 'cursor-grab';
  } else if (activeTool === 'select') {
    cursorClass = 'cursor-default';
  } else if (
    activeTool === 'sticky-note' ||
    activeTool === 'shape' ||
    activeTool === 'stamp' ||
    activeTool === 'ai-snip'
  ) {
    cursorClass = 'cursor-crosshair';
  } else if (activeTool === 'text') {
    cursorClass = 'cursor-text';
  }

  return (
    <div
      ref={containerRef}
      dir="ltr"
      className="relative h-full w-full overflow-hidden"
      onDragOver={(e) => {
        if (
          e.dataTransfer?.types.includes('Files') ||
          e.dataTransfer?.types.includes(PDF_PAGE_DRAG_MIME)
        ) {
          e.preventDefault();
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const camera = useWhiteboardStore.getState().camera;
        const dropWorld = screenToWorld(e.clientX - rect.left, e.clientY - rect.top, camera);

        const pdfPageRaw = e.dataTransfer?.getData(PDF_PAGE_DRAG_MIME);
        if (pdfPageRaw) {
          const pageNum = Number(pdfPageRaw);
          if (Number.isInteger(pageNum) && pageNum >= 1) {
            void useWhiteboardStore.getState().insertPdfPage(pageNum, dropWorld);
            return;
          }
        }

        const files = e.dataTransfer?.files;
        if (!files || files.length === 0) return;
        for (const file of files) {
          if (file.type.startsWith('image/')) {
            void useWhiteboardStore.getState().insertImageFile(file, dropWorld);
            break;
          }
        }
      }}
    >
      <canvas
        ref={canvasRef}
        data-canvas-surface="true"
        aria-label={t.aria.canvas}
        style={{ touchAction: 'none' }}
        className={`block h-full w-full touch-none select-none ${cursorClass}`}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishPointer(e, false)}
        onPointerCancel={(e) => finishPointer(e, true)}
        onPointerLeave={handlePointerLeave}
      />
      <RulerOverlay viewportWidth={viewportSize.width} viewportHeight={viewportSize.height} />
      <ProtractorOverlay viewportWidth={viewportSize.width} viewportHeight={viewportSize.height} />
      {calculatorOpen && (
        <Suspense fallback={null}>
          <LazyCalculatorCard viewportWidth={viewportSize.width} viewportHeight={viewportSize.height} />
        </Suspense>
      )}
      {pdfPanelOpen && (
        <Suspense fallback={null}>
          <LazyPdfSidebar />
        </Suspense>
      )}
      {formulasPanelOpen && (
        <Suspense fallback={null}>
          <LazyFormulasPanel />
        </Suspense>
      )}
      <PomodoroPill />
      {aiPanelOpen && (
        <Suspense fallback={null}>
          <LazyAiAssistantDrawer />
        </Suspense>
      )}
    </div>
  );
}
