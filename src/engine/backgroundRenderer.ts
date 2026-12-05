import type { CameraState, CanvasBackground, ThemeMode } from './types';

export function getCanvasBackgroundColor(theme: ThemeMode): string {
  return theme === 'dark' ? '#141519' : '#FFFFFF';
}

/**
 * Renders world-aligned Solid, Dot Grid, or Square Grid backgrounds across the infinite canvas.
 * Automatically scales grid spacing at low zoom levels to avoid visual clutter/moiré.
 */
export function renderCanvasBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: CameraState,
  background: CanvasBackground,
  theme: ThemeMode
): void {
  ctx.fillStyle = getCanvasBackgroundColor(theme);
  ctx.fillRect(0, 0, width, height);

  if (background === 'solid') return;

  const baseWorldStep = background === 'dots' ? 24 : 32;
  let worldStep = baseWorldStep;
  while (worldStep * camera.zoom < 14) {
    worldStep *= 2;
  }
  while (worldStep * camera.zoom > 160 && worldStep > baseWorldStep / 2) {
    worldStep /= 2;
  }

  const screenStep = worldStep * camera.zoom;
  const offsetX = ((camera.x % screenStep) + screenStep) % screenStep;
  const offsetY = ((camera.y % screenStep) + screenStep) % screenStep;

  if (background === 'dots') {
    const radius = Math.max(0.8, Math.min(1.6, 1.15 * Math.sqrt(camera.zoom)));
    ctx.fillStyle = theme === 'dark' ? 'rgba(255, 255, 255, 0.16)' : 'rgba(15, 23, 42, 0.18)';

    ctx.beginPath();
    for (let x = offsetX; x <= width + radius; x += screenStep) {
      for (let y = offsetY; y <= height + radius; y += screenStep) {
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, Math.PI * 2);
      }
    }
    ctx.fill();
    return;
  }

  // Square Grid
  ctx.strokeStyle = theme === 'dark' ? 'rgba(255, 255, 255, 0.065)' : 'rgba(15, 23, 42, 0.065)';
  ctx.lineWidth = 1;
  ctx.beginPath();

  for (let x = offsetX; x <= width; x += screenStep) {
    const crispX = Math.round(x) + 0.5;
    ctx.moveTo(crispX, 0);
    ctx.lineTo(crispX, height);
  }
  for (let y = offsetY; y <= height; y += screenStep) {
    const crispY = Math.round(y) + 0.5;
    ctx.moveTo(0, crispY);
    ctx.lineTo(width, crispY);
  }
  ctx.stroke();
}
