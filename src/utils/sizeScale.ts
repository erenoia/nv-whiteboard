export const SIZE_PRESET_LEVELS = [1, 3, 5, 7, 10] as const;

export function levelToPx(level: number, minPx: number, maxPx: number): number {
  const clamped = Math.min(10, Math.max(1, level));
  return Math.round(minPx + ((clamped - 1) / 9) * (maxPx - minPx));
}

export function pxToLevel(px: number, minPx: number, maxPx: number): number {
  if (maxPx <= minPx) return 1;
  const raw = 1 + ((px - minPx) / (maxPx - minPx)) * 9;
  const clamped = Math.min(10, Math.max(1, raw));
  return Math.round(clamped * 2) / 2;
}
