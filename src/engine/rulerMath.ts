import { clamp } from './math';

export const RULER_HEIGHT_PX = 72;
export const RULER_SNAP_DISTANCE_PX = 16;
export const RULER_HYSTERESIS_DISTANCE_PX = 28;
export const RULER_MAGNETIC_ANGLES = [0, 30, 45, 60, 90, 135, 180] as const;
const MAGNETIC_SNAP_THRESHOLD_DEG = 2.4;

export function getRulerLengthPx(viewportWidth: number): number {
  return Math.round(clamp(viewportWidth - 48, 260, 680));
}

/** Normalize angle into [0, 360) */
export function normalizeAngle360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Display angle in [0, 179] so labels read cleanly (e.g. 0°, 45°, 90°, 135°) */
export function getDisplayRulerAngle(deg: number): number {
  const mod = ((Math.round(deg) % 180) + 180) % 180;
  return mod;
}

/**
 * Applies gentle magnetic snapping near key angles (0°, 30°, 45°, 60°, 90°, 135°, 180°)
 * in half-turn space while preserving full 360° quadrant orientation.
 */
export function snapRulerAngleMagnetic(rawDeg: number): {
  angleDeg: number;
  snapped: boolean;
} {
  const norm = normalizeAngle360(rawDeg);
  const half = norm % 180;
  const baseQuadrant = norm - half;

  for (const target of RULER_MAGNETIC_ANGLES) {
    if (Math.abs(half - target) <= MAGNETIC_SNAP_THRESHOLD_DEG) {
      return {
        angleDeg: normalizeAngle360(baseQuadrant + target),
        snapped: true,
      };
    }
  }
  return { angleDeg: norm, snapped: false };
}

export function isAtMagneticAngle(deg: number): boolean {
  const half = normalizeAngle360(deg) % 180;
  for (const target of RULER_MAGNETIC_ANGLES) {
    if (Math.abs(half - target) <= 0.5) return true;
  }
  return false;
}

export interface RulerSnapResult {
  screenX: number;
  screenY: number;
  edge: 'top' | 'bottom' | null;
}

/**
 * Projects a screen-space pointer position onto the nearest long edge of the ruler
 * when within RULER_SNAP_DISTANCE_PX (with gentle hysteresis once locked to an edge).
 */
export function projectPointOntoRulerEdge(
  sx: number,
  sy: number,
  ruler: { cx: number; cy: number; angleDeg: number; lengthPx: number; heightPx?: number },
  currentEdge: 'top' | 'bottom' | null
): RulerSnapResult {
  const halfL = ruler.lengthPx / 2;
  const halfH = (ruler.heightPx ?? RULER_HEIGHT_PX) / 2;
  const rad = (ruler.angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const dx = sx - ruler.cx;
  const dy = sy - ruler.cy;
  const along = dx * cos + dy * sin;
  const perp = dx * -sin + dy * cos;

  let chosenEdge: 'top' | 'bottom' | null = null;
  if (currentEdge !== null) {
    const targetPerp = currentEdge === 'top' ? -halfH : halfH;
    if (
      Math.abs(along) <= halfL + 24 &&
      Math.abs(perp - targetPerp) <= RULER_HYSTERESIS_DISTANCE_PX
    ) {
      chosenEdge = currentEdge;
    }
  } else if (Math.abs(along) <= halfL + 12) {
    const distTop = Math.abs(perp + halfH);
    const distBottom = Math.abs(perp - halfH);
    const minDist = Math.min(distTop, distBottom);
    if (minDist <= RULER_SNAP_DISTANCE_PX) {
      chosenEdge = distTop <= distBottom ? 'top' : 'bottom';
    }
  }

  if (chosenEdge === null) {
    return { screenX: sx, screenY: sy, edge: null };
  }

  const targetPerp = chosenEdge === 'top' ? -halfH : halfH;
  return {
    screenX: ruler.cx + along * cos - targetPerp * sin,
    screenY: ruler.cy + along * sin + targetPerp * cos,
    edge: chosenEdge,
  };
}
