import type { StampId } from '../stamps/stampCatalog';
import type {
  Bounds,
  CameraState,
  CanvasElement,
  EraserMode,
  InkSlotConfig,
  Point2D,
  ShapeKind,
  ThemeMode,
  ToolId,
} from '../types';

export interface ToolInputPoint {
  screenX: number;
  screenY: number;
  worldX: number;
  worldY: number;
  pressure: number;
  pointerType: string;
  shiftKey?: boolean;
}

export interface ToolContext {
  getCamera(): CameraState;
  setCamera(next: CameraState): void;
  getTheme(): ThemeMode;
  getElements(): readonly CanvasElement[];
  getSelectedIds(): readonly string[];
  setSelectedIds(ids: string[]): void;
  setEditingElementId(id: string | null): void;
  switchToTool(tool: ToolId): void;
  getActiveInk(): InkSlotConfig;
  getActiveShape(): ShapeKind;
  getActiveStamp(): StampId;
  getEraserConfig(): { mode: EraserMode; size: number };
  getHoldToSnapEnabled(): boolean;
  snapScreenPointToRuler?(
    screenX: number,
    screenY: number,
    currentEdge: 'top' | 'bottom' | null
  ): { screenX: number; screenY: number; edge: 'top' | 'bottom' | null };
  snapScreenPointToProtractor?(
    screenX: number,
    screenY: number,
    alreadySnapped: boolean
  ): { screenX: number; screenY: number; snapped: boolean; localAngleRad: number };
  commitElement(element: CanvasElement): void;
  updateElements(updated: CanvasElement[]): void;
  commitErase(ids: ReadonlySet<string>): void;
  setDraftElement(element: CanvasElement | null): void;
  setHiddenElementIds(ids: ReadonlySet<string>): void;
  setPreviewTransformElements(elements: CanvasElement[] | null): void;
  markCommittedDirty(): void;

  // O(1) incremental offscreen buffer hooks
  beginHighlighterDrag(): void;
  drawHighlighterSegment(from: Point2D, to: Point2D | null, size: number, color: string): void;
  bakeHighlighterPass(): void;
  endHighlighterDrag(): void;

  beginAreaEraserDrag(): void;
  drawAreaEraserSegment(from: Point2D | null, to: Point2D, size: number): void;
  endAreaEraserDrag(): void;

  requestRender(): void;
  getViewportSize(): { width: number; height: number };
  onAiRegionCaptured?(worldBounds: Bounds): void;
}

export interface ToolHandler {
  readonly id: string;
  readonly cursor: string;
  onPointerDown(pt: ToolInputPoint, ctx: ToolContext): void;
  onPointerMove(points: ToolInputPoint[], ctx: ToolContext): void;
  onPointerUp(pt: ToolInputPoint, ctx: ToolContext): void;
  onPointerCancel(ctx: ToolContext): void;
  clearCursor?(): void;
  renderOverlay?(
    canvasCtx: CanvasRenderingContext2D,
    camera: CameraState,
    darkMode: boolean,
    ctx: ToolContext
  ): void;
}

export type ToolFactory = () => ToolHandler;
export type { Point2D };
