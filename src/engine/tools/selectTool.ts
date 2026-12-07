import { isPointCoveredByEraser } from '../elements/eraserElement';
import { boundsIntersect, worldToScreen } from '../math';
import { resolveBoundConnectors } from '../connectors';
import { hitTestChecklistCheckbox } from '../elements/checklistElement';
import { elementRegistry } from '../registry';
import {
  isInkLayerElement,
  type Bounds,
  type CameraState,
  type CanvasElement,
  type EraserElement,
  type Point2D,
} from '../types';
import type { ToolContext, ToolHandler, ToolInputPoint } from './types';

type CornerHandle = 'nw' | 'ne' | 'sw' | 'se';
type SelectDragMode = 'idle' | 'move' | 'resize' | 'marquee';

const HANDLE_HIT_RADIUS_PX = 13;
const HANDLE_DRAW_SIZE_PX = 8;
const DOUBLE_TAP_MS = 380;
const DOUBLE_TAP_DIST_PX = 24;
const MIN_WORLD_BOX_SIZE = 24;

export function computeUnionBounds(elements: readonly CanvasElement[]): Bounds | null {
  if (elements.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < elements.length; i++) {
    const b = elements[i].bounds;
    if (b[0] < minX) minX = b[0];
    if (b[1] < minY) minY = b[1];
    if (b[2] > maxX) maxX = b[2];
    if (b[3] > maxY) maxY = b[3];
  }
  return [minX, minY, maxX, maxY];
}

function getHandleAnchor(bounds: Bounds, handle: CornerHandle): { originX: number; originY: number } {
  const [minX, minY, maxX, maxY] = bounds;
  switch (handle) {
    case 'nw':
      return { originX: maxX, originY: maxY };
    case 'ne':
      return { originX: minX, originY: maxY };
    case 'sw':
      return { originX: maxX, originY: minY };
    case 'se':
      return { originX: minX, originY: minY };
  }
}

export class SelectTool implements ToolHandler {
  readonly id = 'select';
  readonly cursor = 'default';

  private mode: SelectDragMode = 'idle';
  private startWorld: Point2D = [0, 0];
  private startScreen: Point2D = [0, 0];
  private currentWorld: Point2D = [0, 0];

  private initialSelected: CanvasElement[] = [];
  private initialBounds: Bounds | null = null;
  private activeHandle: CornerHandle | null = null;
  private previewTransformed: CanvasElement[] | null = null;
  private didMoveOrResize = false;

  // Double-tap / double-click tracking for inline sticky-note & text editing
  private lastTapTime = 0;
  private lastTapScreen: Point2D = [0, 0];
  private lastTapId: string | null = null;

  private hitTestHandle(
    screenPt: Point2D,
    bounds: Bounds,
    camera: CameraState
  ): CornerHandle | null {
    const corners: { id: CornerHandle; wx: number; wy: number }[] = [
      { id: 'nw', wx: bounds[0], wy: bounds[1] },
      { id: 'ne', wx: bounds[2], wy: bounds[1] },
      { id: 'sw', wx: bounds[0], wy: bounds[3] },
      { id: 'se', wx: bounds[2], wy: bounds[3] },
    ];
    for (const c of corners) {
      const [sx, sy] = worldToScreen(c.wx, c.wy, camera);
      if (Math.hypot(screenPt[0] - sx, screenPt[1] - sy) <= HANDLE_HIT_RADIUS_PX) {
        return c.id;
      }
    }
    return null;
  }

  private hitTestTopElement(
    worldPt: Point2D,
    elements: readonly CanvasElement[],
    camera: CameraState
  ): CanvasElement | null {
    const threshold = 8 / camera.zoom;
    const activeErasers: EraserElement[] = [];

    // 1. Check all non-frame elements in exact z-order (newest -> oldest)
    //    while respecting later 'eraser' masks for underlying ink strokes.
    for (let i = elements.length - 1; i >= 0; i--) {
      const el = elements[i];
      if (el.type === 'frame') continue;
      if (el.type === 'eraser') {
        activeErasers.push(el);
        continue;
      }
      if (isInkLayerElement(el)) {
        let erased = false;
        for (let k = 0; k < activeErasers.length; k++) {
          if (isPointCoveredByEraser(activeErasers[k], worldPt)) {
            erased = true;
            break;
          }
        }
        if (erased) continue;
      }
      if (elementRegistry.hitTest(el, worldPt, threshold)) {
        return el;
      }
    }

    // 2. Check background A4 frames last (borders / header pill)
    for (let i = elements.length - 1; i >= 0; i--) {
      const el = elements[i];
      if (el.type !== 'frame') continue;
      if (elementRegistry.hitTest(el, worldPt, threshold)) {
        return el;
      }
    }

    return null;
  }

  private getSelectedElements(ctx: ToolContext): CanvasElement[] {
    if (this.previewTransformed && (this.mode === 'move' || this.mode === 'resize')) {
      return this.previewTransformed;
    }
    const selectedSet = new Set(ctx.getSelectedIds());
    if (selectedSet.size === 0) return [];
    return ctx.getElements().filter((el) => selectedSet.has(el.id));
  }

  private setTransformPreviewAndHide(
    transformed: readonly CanvasElement[],
    ctx: ToolContext
  ): void {
    const allElements = ctx.getElements();
    const bound = resolveBoundConnectors(transformed, allElements);
    const preview = bound.length > 0 ? [...transformed, ...bound] : transformed;
    const hidden = new Set(preview.filter((e) => !e.locked).map((e) => e.id));
    ctx.setHiddenElementIds(hidden);
    ctx.markCommittedDirty();
    ctx.setPreviewTransformElements([...preview]);
  }

  private beginTransformHide(selected: readonly CanvasElement[], ctx: ToolContext): void {
    const hidden = new Set(selected.filter((e) => !e.locked).map((e) => e.id));
    if (hidden.size > 0) {
      ctx.setHiddenElementIds(hidden);
      ctx.markCommittedDirty();
    }
  }

  onPointerDown(pt: ToolInputPoint, ctx: ToolContext): void {
    ctx.setEditingElementId(null);

    const camera = ctx.getCamera();
    const elements = ctx.getElements();
    const screenPt: Point2D = [pt.screenX, pt.screenY];
    const worldPt: Point2D = [pt.worldX, pt.worldY];
    this.startWorld = worldPt;
    this.startScreen = screenPt;
    this.currentWorld = worldPt;
    this.didMoveOrResize = false;

    const currentSelected = this.getSelectedElements(ctx);
    const currentBounds = computeUnionBounds(currentSelected);
    const hasUnlocked = currentSelected.some((e) => !e.locked);

    // 1. Check 4-corner resize handles on current selection
    if (currentBounds && hasUnlocked) {
      const handle = this.hitTestHandle(screenPt, currentBounds, camera);
      if (handle) {
        this.mode = 'resize';
        this.activeHandle = handle;
        this.initialSelected = currentSelected;
        this.initialBounds = currentBounds;
        this.previewTransformed = currentSelected;
        this.beginTransformHide(currentSelected, ctx);
        ctx.setPreviewTransformElements(currentSelected);
        ctx.requestRender();
        return;
      }
    }

    // 2. Check element hit
    const hit = this.hitTestTopElement(worldPt, elements, camera);
    if (hit) {
      const now = Date.now();
      const isDoubleTap =
        this.lastTapId === hit.id &&
        now - this.lastTapTime <= DOUBLE_TAP_MS &&
        Math.hypot(screenPt[0] - this.lastTapScreen[0], screenPt[1] - this.lastTapScreen[1]) <=
          DOUBLE_TAP_DIST_PX;

      this.lastTapTime = now;
      this.lastTapScreen = screenPt;
      this.lastTapId = hit.id;

      ctx.setSelectedIds(
        ctx.getSelectedIds().includes(hit.id) ? [...ctx.getSelectedIds()] : [hit.id]
      );

      if (hit.type === 'checklist' && !hit.locked) {
        const itemIdx = hitTestChecklistCheckbox(hit, worldPt);
        if (itemIdx >= 0) {
          this.lastTapId = null;
          const updated = {
            ...hit,
            items: hit.items.map((it, idx) => (idx === itemIdx ? { ...it, done: !it.done } : it)),
          };
          this.mode = 'idle';
          ctx.setSelectedIds([hit.id]);
          ctx.updateElements([updated]);
          ctx.requestRender();
          return;
        }
      }

      if (isDoubleTap && !hit.locked && (hit.type === 'sticky-note' || hit.type === 'text' || hit.type === 'checklist')) {
        this.mode = 'idle';
        ctx.setSelectedIds([hit.id]);
        ctx.setEditingElementId(hit.id);
        ctx.requestRender();
        return;
      }

      const activeSelection = ctx.getSelectedIds().includes(hit.id)
        ? elements.filter((e) => ctx.getSelectedIds().includes(e.id))
        : [hit];

      if (activeSelection.some((e) => !e.locked)) {
        this.mode = 'move';
        this.initialSelected = activeSelection;
        this.initialBounds = computeUnionBounds(activeSelection);
        this.previewTransformed = activeSelection;
        this.beginTransformHide(activeSelection, ctx);
        ctx.setPreviewTransformElements(activeSelection);
      } else {
        this.mode = 'idle';
      }

      ctx.requestRender();
      return;
    }

    // 3. Empty space -> Marquee box selection
    this.lastTapId = null;
    ctx.setSelectedIds([]);
    this.mode = 'marquee';
    ctx.requestRender();
  }

  onPointerMove(points: ToolInputPoint[], ctx: ToolContext): void {
    if (points.length === 0 || this.mode === 'idle') return;
    const latest = points[points.length - 1];
    this.currentWorld = [latest.worldX, latest.worldY];

    if (this.mode === 'marquee') {
      ctx.requestRender();
      return;
    }

    const screenDist = Math.hypot(
      latest.screenX - this.startScreen[0],
      latest.screenY - this.startScreen[1]
    );
    if (screenDist > 2) {
      this.didMoveOrResize = true;
    }

    if (this.mode === 'move') {
      const dx = latest.worldX - this.startWorld[0];
      const dy = latest.worldY - this.startWorld[1];
      const selectedIdSet = new Set(this.initialSelected.filter((e) => !e.locked).map((e) => e.id));
      const transformed = this.initialSelected.map((el) => {
        if (el.locked) return el;
        let next = elementRegistry.transform(el, {
          dx,
          dy,
          originX: 0,
          originY: 0,
          scaleX: 1,
          scaleY: 1,
        });
        if (next.type === 'shape' && (next.shape === 'line' || next.shape === 'arrow')) {
          const keepStart = Boolean(next.startBinding && selectedIdSet.has(next.startBinding.elementId));
          const keepEnd = Boolean(next.endBinding && selectedIdSet.has(next.endBinding.elementId));
          if ((next.startBinding && !keepStart) || (next.endBinding && !keepEnd)) {
            next = {
              ...next,
              startBinding: keepStart ? next.startBinding : undefined,
              endBinding: keepEnd ? next.endBinding : undefined,
            };
          }
        }
        return next;
      });
      this.previewTransformed = transformed;
      this.setTransformPreviewAndHide(transformed, ctx);
      ctx.requestRender();
      return;
    }

    if (this.mode === 'resize' && this.initialBounds && this.activeHandle) {
      const [minX, minY, maxX, maxY] = this.initialBounds;
      const origW = Math.max(1, maxX - minX);
      const origH = Math.max(1, maxY - minY);
      const { originX, originY } = getHandleAnchor(this.initialBounds, this.activeHandle);

      let newW =
        this.activeHandle === 'ne' || this.activeHandle === 'se'
          ? latest.worldX - originX
          : originX - latest.worldX;
      let newH =
        this.activeHandle === 'sw' || this.activeHandle === 'se'
          ? latest.worldY - originY
          : originY - latest.worldY;

      newW = Math.max(MIN_WORLD_BOX_SIZE, newW);
      newH = Math.max(MIN_WORLD_BOX_SIZE, newH);

      const scaleX = newW / origW;
      const scaleY = newH / origH;

      const selectedIdSet = new Set(this.initialSelected.filter((e) => !e.locked).map((e) => e.id));
      const transformed = this.initialSelected.map((el) => {
        if (el.locked) return el;
        let next = elementRegistry.transform(el, {
          dx: 0,
          dy: 0,
          originX,
          originY,
          scaleX,
          scaleY,
        });
        if (next.type === 'shape' && (next.shape === 'line' || next.shape === 'arrow')) {
          const keepStart = Boolean(next.startBinding && selectedIdSet.has(next.startBinding.elementId));
          const keepEnd = Boolean(next.endBinding && selectedIdSet.has(next.endBinding.elementId));
          if ((next.startBinding && !keepStart) || (next.endBinding && !keepEnd)) {
            next = {
              ...next,
              startBinding: keepStart ? next.startBinding : undefined,
              endBinding: keepEnd ? next.endBinding : undefined,
            };
          }
        }
        return next;
      });
      this.previewTransformed = transformed;
      this.setTransformPreviewAndHide(transformed, ctx);
      ctx.requestRender();
    }
  }

  onPointerUp(_pt: ToolInputPoint, ctx: ToolContext): void {
    if (this.mode === 'marquee') {
      const box: Bounds = [
        Math.min(this.startWorld[0], this.currentWorld[0]),
        Math.min(this.startWorld[1], this.currentWorld[1]),
        Math.max(this.startWorld[0], this.currentWorld[0]),
        Math.max(this.startWorld[1], this.currentWorld[1]),
      ];
      if (box[2] - box[0] > 3 || box[3] - box[1] > 3) {
        const matchedIds: string[] = [];
        const elements = ctx.getElements();
        for (let i = 0; i < elements.length; i++) {
          const el = elements[i];
          if (el.type === 'eraser' || el.type === 'frame') continue;
          if (boundsIntersect(el.bounds, box)) {
            matchedIds.push(el.id);
          }
        }
        ctx.setSelectedIds(matchedIds);
      }
      this.mode = 'idle';
      ctx.requestRender();
      return;
    }

    if (this.mode === 'move' || this.mode === 'resize') {
      const finalItems = this.previewTransformed;
      const commit = this.didMoveOrResize && finalItems && finalItems.length > 0;

      this.mode = 'idle';
      this.activeHandle = null;
      this.initialSelected = [];
      this.initialBounds = null;
      this.previewTransformed = null;
      this.didMoveOrResize = false;

      ctx.setHiddenElementIds(new Set());
      ctx.setPreviewTransformElements(null);
      ctx.markCommittedDirty();

      if (commit && finalItems) {
        const unlocked = finalItems.filter((e) => !e.locked);
        if (unlocked.length > 0) {
          ctx.updateElements(unlocked);
        }
      }
      ctx.requestRender();
    }
  }

  onPointerCancel(ctx: ToolContext): void {
    this.mode = 'idle';
    this.activeHandle = null;
    this.initialSelected = [];
    this.initialBounds = null;
    this.previewTransformed = null;
    this.didMoveOrResize = false;
    ctx.setHiddenElementIds(new Set());
    ctx.setPreviewTransformElements(null);
    ctx.markCommittedDirty();
    ctx.requestRender();
  }

  renderOverlay(
    canvasCtx: CanvasRenderingContext2D,
    camera: CameraState,
    _darkMode: boolean,
    ctx: ToolContext
  ): void {
    // 1. Marquee box
    if (this.mode === 'marquee') {
      const [sx1, sy1] = worldToScreen(this.startWorld[0], this.startWorld[1], camera);
      const [sx2, sy2] = worldToScreen(this.currentWorld[0], this.currentWorld[1], camera);
      const x = Math.min(sx1, sx2);
      const y = Math.min(sy1, sy2);
      const w = Math.abs(sx2 - sx1);
      const h = Math.abs(sy2 - sy1);

      canvasCtx.save();
      canvasCtx.fillStyle = 'rgba(37, 99, 235, 0.08)';
      canvasCtx.strokeStyle = '#2563EB';
      canvasCtx.lineWidth = 1.5;
      canvasCtx.fillRect(x, y, w, h);
      canvasCtx.strokeRect(x, y, w, h);
      canvasCtx.restore();
      return;
    }

    // 2. Selection bounding box + 4-corner handles
    const selected = this.getSelectedElements(ctx);
    const bounds = computeUnionBounds(selected);
    if (!bounds) return;

    const [sx1, sy1] = worldToScreen(bounds[0], bounds[1], camera);
    const [sx2, sy2] = worldToScreen(bounds[2], bounds[3], camera);
    const pad = 4;
    const left = sx1 - pad;
    const top = sy1 - pad;
    const width = sx2 - sx1 + pad * 2;
    const height = sy2 - sy1 + pad * 2;

    const allLocked = selected.every((e) => Boolean(e.locked));

    canvasCtx.save();
    canvasCtx.strokeStyle = allLocked ? '#F59E0B' : '#2563EB';
    canvasCtx.lineWidth = 1.5;
    if (allLocked) {
      canvasCtx.setLineDash([5, 4]);
    }
    canvasCtx.strokeRect(left, top, width, height);

    if (!allLocked) {
      const corners: Point2D[] = [
        [left, top],
        [left + width, top],
        [left, top + height],
        [left + width, top + height],
      ];
      const half = HANDLE_DRAW_SIZE_PX / 2;
      canvasCtx.fillStyle = '#FFFFFF';
      canvasCtx.strokeStyle = '#2563EB';
      canvasCtx.lineWidth = 1.75;
      for (const [cx, cy] of corners) {
        canvasCtx.fillRect(cx - half, cy - half, HANDLE_DRAW_SIZE_PX, HANDLE_DRAW_SIZE_PX);
        canvasCtx.strokeRect(cx - half, cy - half, HANDLE_DRAW_SIZE_PX, HANDLE_DRAW_SIZE_PX);
      }
    }

    canvasCtx.restore();
  }
}
