import type { StampId } from './stamps/stampCatalog';

/** Compact numeric tuple [x, y, pressure] with coordinates quantized to 0.1px */
export type PointTuple = [x: number, y: number, pressure: number];

/** 2D world or screen coordinate pair */
export type Point2D = [x: number, y: number];

/** Axis-aligned bounding box [minX, minY, maxX, maxY] in world coordinates */
export type Bounds = [minX: number, minY: number, maxX: number, maxY: number];

/**
 * Discriminator for all canvas elements.
 */
export type ElementType =
  | 'stroke'
  | 'highlighter'
  | 'eraser'
  | 'sticky-note'
  | 'text'
  | 'shape'
  | 'stamp'
  | 'formula'
  | 'graph'
  | 'frame'
  | 'image'
  | 'checklist';

export interface BaseElement<TType extends string = string> {
  id: string;
  type: TType;
  bounds: Bounds;
  locked?: boolean;
}

export interface StrokeElement extends BaseElement<'stroke'> {
  points: PointTuple[];
  color: string;
  size: number;
  opacity: number;
}

export interface HighlighterElement extends BaseElement<'highlighter'> {
  passes: Point2D[][];
  color: string;
  size: number;
}

export interface EraserElement extends BaseElement<'eraser'> {
  size: number;
  points: Point2D[];
}

export interface StickyNoteElement extends BaseElement<'sticky-note'> {
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  text: string;
}

export interface TextElement extends BaseElement<'text'> {
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  color: string;
  text: string;
}

export type ShapeKind = 'rect' | 'ellipse' | 'line' | 'arrow' | 'triangle';

export interface ShapeElement extends BaseElement<'shape'> {
  shape: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Directional endpoints for 'line' and 'arrow' */
  x2?: number;
  y2?: number;
  /** Exact 3 vertices in world coordinates for snapped 'triangle' shapes */
  vertices?: [Point2D, Point2D, Point2D];
  strokeColor: string;
  strokeWidth: number;
  opacity?: number;
  fillEnabled?: boolean;
  /** Optional smart connector bindings for 'line' and 'arrow' endpoints */
  startBinding?: { elementId: string };
  endBinding?: { elementId: string };
  /** True when created by Hold-to-Snap Auto-Shapes from the Pen tool */
  fromPen?: boolean;
}

export interface ImageElement extends BaseElement<'image'> {
  assetId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  aspectRatio: number;
}

export interface StampElement extends BaseElement<'stamp'> {
  stampId: StampId;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  flipX?: boolean;
  color: string;
  strokeWidth: number;
}

export interface FormulaElement extends BaseElement<'formula'> {
  latex: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  color: string;
}

export interface GraphCurveSpec {
  expr: string;
  color: string;
}

export interface GraphElement extends BaseElement<'graph'> {
  expressions: GraphCurveSpec[];
  domain: [xMin: number, xMax: number];
  range: [yMin: number, yMax: number];
  x: number;
  y: number;
  width: number;
  height: number;
}

export type FrameOrientation = 'portrait' | 'landscape';

export interface FrameElement extends BaseElement<'frame'> {
  orientation: FrameOrientation;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  pageNumber: number;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface ChecklistElement extends BaseElement<'checklist'> {
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  items: ChecklistItem[];
}

export type CanvasElement =
  | StrokeElement
  | HighlighterElement
  | EraserElement
  | StickyNoteElement
  | TextElement
  | ShapeElement
  | StampElement
  | FormulaElement
  | GraphElement
  | FrameElement
  | ImageElement
  | ChecklistElement;

export interface CameraState {
  /** Screen X offset in CSS pixels */
  x: number;
  /** Screen Y offset in CSS pixels */
  y: number;
  /** Scale factor (1 = 100%) */
  zoom: number;
}

export type CanvasBackground = 'solid' | 'dots' | 'grid';
export type ThemeMode = 'light' | 'dark';

export type InkSlotId = 'pen-1' | 'pen-2' | 'pen-3' | 'highlighter';
export type ToolId =
  | InkSlotId
  | 'eraser'
  | 'pan'
  | 'select'
  | 'sticky-note'
  | 'text'
  | 'shape'
  | 'stamp'
  | 'laser'
  | 'ai-snip';
export type PopoverTarget =
  | InkSlotId
  | 'eraser'
  | 'shape'
  | 'stamps'
  | 'formulas'
  | 'a4-frame'
  | 'more-tools'
  | 'canvas-settings'
  | null;
export type EraserMode = 'stroke' | 'area';

export interface RulerState {
  visible: boolean;
  cx: number | null;
  cy: number | null;
  angleDeg: number;
}

export interface InkSlotConfig {
  id: InkSlotId;
  color: string;
  size: number;
  opacity: number;
  isHighlighter: boolean;
}

export interface TransformSpec {
  dx: number;
  dy: number;
  originX: number;
  originY: number;
  scaleX: number;
  scaleY: number;
}

export const HIGHLIGHTER_PASS_ALPHA = 0.30;
export const HIGHLIGHTER_LAYER_MAX_ALPHA = 0.85;

/**
 * Ink-layer discriminator: `'stroke'`, `'highlighter'`, and `'eraser'` live inside
 * isolated offscreen ink buffers so `destination-out` never affects background grids
 * or non-ink objects (`'sticky-note'`, `'text'`, `'shape'`, `'image'`).
 */
export function isInkLayerElement(element: BaseElement): boolean {
  return element.type === 'stroke' || element.type === 'highlighter' || element.type === 'eraser';
}
