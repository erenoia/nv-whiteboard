import { clamp } from './math';

export const PROTRACTOR_MIN_RADIUS_PX = 100;
export const PROTRACTOR_MAX_RADIUS_PX = 260;
export const PROTRACTOR_DEFAULT_RADIUS_PX = 165;
export const PROTRACTOR_ARC_SNAP_DISTANCE_PX = 16;
export const PROTRACTOR_ARC_HYSTERESIS_PX = 28;

export interface ProtractorState {
  visible: boolean;
  cx: number | null;
  cy: number | null;
  radiusPx: number;
  angleDeg: number;
  mode: '180' | '360';
}

export interface ProtractorArcSnapResult {
  screenX: number;
  screenY: number;
  snapped: boolean;
  localAngleRad: number;
}

/**
 * Checks if a screen point is within 16px (or 28px once active) of the protractor's curved arc.
 * In 180° mode, constrains snapping to the upper semicircle in the protractor's rotated frame.
 */
export function projectPointOntoProtractorArc(
  sx: number,
  sy: number,
  protractor: {
    cx: number;
    cy: number;
    radiusPx: number;
    angleDeg: number;
    mode: '180' | '360';
  },
  alreadySnapped: boolean
): ProtractorArcSnapResult {
  const dx = sx - protractor.cx;
  const dy = sy - protractor.cy;
  const dist = Math.hypot(dx, dy);
  const radialErr = Math.abs(dist - protractor.radiusPx);
  const tol = alreadySnapped ? PROTRACTOR_ARC_HYSTERESIS_PX : PROTRACTOR_ARC_SNAP_DISTANCE_PX;

  if (radialErr > tol || dist < 12) {
    return { screenX: sx, screenY: sy, snapped: false, localAngleRad: 0 };
  }

  const worldTheta = Math.atan2(dy, dx);
  const baseRad = (protractor.angleDeg * Math.PI) / 180;
  // Angle inside protractor's local coordinate system (upper arc is [-PI, 0])
  let localTheta = worldTheta - baseRad;
  while (localTheta > Math.PI) localTheta -= Math.PI * 2;
  while (localTheta < -Math.PI) localTheta += Math.PI * 2;

  if (protractor.mode === '180') {
    const endMargin = alreadySnapped ? 0.18 : 0.08;
    // Upper semicircle spans [-PI, 0]
    if (localTheta > endMargin && localTheta < Math.PI - endMargin) {
      return { screenX: sx, screenY: sy, snapped: false, localAngleRad: 0 };
    }
    if (localTheta > 0 && localTheta <= endMargin) localTheta = 0;
    if (localTheta >= Math.PI - endMargin) localTheta = -Math.PI;
  }

  const snappedWorldTheta = baseRad + localTheta;
  return {
    screenX: protractor.cx + protractor.radiusPx * Math.cos(snappedWorldTheta),
    screenY: protractor.cy + protractor.radiusPx * Math.sin(snappedWorldTheta),
    snapped: true,
    localAngleRad: localTheta,
  };
}

export function clampProtractorRadius(radius: number): number {
  return Math.round(clamp(radius, PROTRACTOR_MIN_RADIUS_PX, PROTRACTOR_MAX_RADIUS_PX));
}
