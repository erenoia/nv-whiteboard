import { computeShapeBounds } from './elements/shapeElement';
import { quantizeCoord } from './math';
import type { Bounds, CanvasElement, Point2D, ShapeElement } from './types';

/**
 * Returns true if an element can act as an anchor target for a smart connector (`line` or `arrow`).
 */
export function isConnectorTarget(el: CanvasElement): boolean {
  if (el.type === 'stroke' || el.type === 'highlighter' || el.type === 'eraser' || el.type === 'frame') {
    return false;
  }
  if (el.type === 'image' && el.locked) {
    return false;
  }
  if (el.type === 'shape' && (el.shape === 'line' || el.shape === 'arrow')) {
    return false;
  }
  return true;
}

/**
 * Finds the topmost bindable element whose bounds (expanded by `margin`) contain `worldPt`.
 */
export function findBindingTarget(
  worldPt: Point2D,
  elements: readonly CanvasElement[],
  margin = 16
): CanvasElement | null {
  const [px, py] = worldPt;
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (!isConnectorTarget(el)) continue;
    const b = el.bounds;
    if (px >= b[0] - margin && px <= b[2] + margin && py >= b[1] - margin && py <= b[3] + margin) {
      return el;
    }
  }
  return null;
}

function getBoundsCenter(b: Bounds): Point2D {
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

/**
 * Computes the intersection point on the target element's bounding box edge
 * in the direction of `towardPt` (falls back to center if `towardPt` coincides with center).
 */
export function getElementAnchorPoint(target: CanvasElement, towardPt: Point2D): Point2D {
  const b = target.bounds;
  const [cx, cy] = getBoundsCenter(b);
  const dx = towardPt[0] - cx;
  const dy = towardPt[1] - cy;
  if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) {
    return [quantizeCoord(cx), quantizeCoord(cy)];
  }
  const hw = Math.max(1, (b[2] - b[0]) / 2);
  const hh = Math.max(1, (b[3] - b[1]) / 2);
  const scale = 1 / Math.max(Math.abs(dx) / hw, Math.abs(dy) / hh);
  return [quantizeCoord(cx + dx * scale), quantizeCoord(cy + dy * scale)];
}

/**
 * Given a list of updated elements and the full element list, returns any bound
 * connector (`line` / `arrow`) elements whose endpoints need to move to stay attached.
 */
export function resolveBoundConnectors(
  updatedElements: readonly CanvasElement[],
  allElements: readonly CanvasElement[]
): CanvasElement[] {
  if (updatedElements.length === 0) return [];
  const updatedMap = new Map(updatedElements.map((e) => [e.id, e]));
  const elementMap = new Map(allElements.map((e) => [e.id, updatedMap.get(e.id) ?? e]));
  const extraUpdates: CanvasElement[] = [];

  for (let i = 0; i < allElements.length; i++) {
    const raw = allElements[i];
    if (updatedMap.has(raw.id)) continue;
    if (raw.type !== 'shape' || (raw.shape !== 'line' && raw.shape !== 'arrow')) continue;

    const startTargetId = raw.startBinding?.elementId;
    const endTargetId = raw.endBinding?.elementId;
    const startChanged = Boolean(startTargetId && updatedMap.has(startTargetId));
    const endChanged = Boolean(endTargetId && updatedMap.has(endTargetId));
    if (!startChanged && !endChanged) continue;

    const startTarget = startTargetId ? elementMap.get(startTargetId) : undefined;
    const endTarget = endTargetId ? elementMap.get(endTargetId) : undefined;

    let x1 = raw.x;
    let y1 = raw.y;
    let x2 = raw.x2 ?? raw.x + raw.width;
    let y2 = raw.y2 ?? raw.y + raw.height;

    const endRef: Point2D = endTarget ? getBoundsCenter(endTarget.bounds) : [x2, y2];
    const startRef: Point2D = startTarget ? getBoundsCenter(startTarget.bounds) : [x1, y1];

    if (startTarget) {
      const anchor = getElementAnchorPoint(startTarget, endRef);
      x1 = anchor[0];
      y1 = anchor[1];
    }
    if (endTarget) {
      const anchor = getElementAnchorPoint(endTarget, startRef);
      x2 = anchor[0];
      y2 = anchor[1];
    }

    const nextConnector: ShapeElement = {
      ...raw,
      x: x1,
      y: y1,
      x2,
      y2,
      width: quantizeCoord(Math.abs(x2 - x1)),
      height: quantizeCoord(Math.abs(y2 - y1)),
      bounds: [0, 0, 0, 0],
    };
    nextConnector.bounds = computeShapeBounds(nextConnector);
    extraUpdates.push(nextConnector);
  }

  return extraUpdates;
}
