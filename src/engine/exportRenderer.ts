import { jsPDF } from 'jspdf';
import { preloadImageBitmaps } from '../storage/imageAssets';
import { getCanvasBackgroundColor } from './backgroundRenderer';
import { buildHighlighterPassPaths } from './elements/highlighterElement';
import { elementRegistry } from './registry';
import { buildZOrderRuns } from './zOrder';
import {
  HIGHLIGHTER_LAYER_MAX_ALPHA,
  HIGHLIGHTER_PASS_ALPHA,
  type Bounds,
  type CanvasElement,
  type FrameElement,
  type ThemeMode,
} from './types';

const THUMBNAIL_WIDTH = 360;
const THUMBNAIL_HEIGHT = 225;
const THUMBNAIL_QUALITY = 0.72;
const EXPORT_PADDING = 32;
const MAX_EXPORT_DIM = 4096;

export function computeBoardContentBounds(elements: readonly CanvasElement[]): Bounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let hasDrawable = false;

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.type === 'eraser') continue;
    hasDrawable = true;
    const b = el.bounds;
    if (b[0] < minX) minX = b[0];
    if (b[1] < minY) minY = b[1];
    if (b[2] > maxX) maxX = b[2];
    if (b[3] > maxY) maxY = b[3];
  }

  return hasDrawable ? [minX, minY, maxX, maxY] : null;
}

function renderElementsToSurface(
  targetCtx: CanvasRenderingContext2D,
  widthPx: number,
  heightPx: number,
  worldOffsetX: number,
  worldOffsetY: number,
  scale: number,
  elements: readonly CanvasElement[],
  theme: ThemeMode,
  includeFrames = true,
  imageBitmaps?: ReadonlyMap<string, ImageBitmap>
): void {
  const darkMode = theme === 'dark';

  // Render A4 Frames softly behind all ink and objects
  if (includeFrames) {
    let drewFrame = false;
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (el.type === 'frame') {
        if (!drewFrame) {
          targetCtx.save();
          targetCtx.setTransform(scale, 0, 0, scale, worldOffsetX * scale, worldOffsetY * scale);
          drewFrame = true;
        }
        elementRegistry.render(targetCtx, el, { zoom: scale, darkMode, imageBitmaps });
      }
    }
    if (drewFrame) targetCtx.restore();
  }

  const runs = buildZOrderRuns(elements);
  let penCanvas: HTMLCanvasElement | null = null;
  let hlCanvas: HTMLCanvasElement | null = null;
  let passCanvas: HTMLCanvasElement | null = null;

  for (let r = 0; r < runs.length; r++) {
    const run = runs[r];
    if (run.kind === 'objects') {
      targetCtx.save();
      targetCtx.setTransform(scale, 0, 0, scale, worldOffsetX * scale, worldOffsetY * scale);
      for (let i = 0; i < run.elements.length; i++) {
        elementRegistry.render(targetCtx, run.elements[i], {
          zoom: scale,
          darkMode,
          imageBitmaps,
        });
      }
      targetCtx.restore();
      continue;
    }

    let hasPen = false;
    let hasHl = false;
    for (let i = 0; i < run.elements.length; i++) {
      if (run.elements[i].type === 'stroke') hasPen = true;
      else if (run.elements[i].type === 'highlighter') hasHl = true;
    }

    if (hasPen) {
      if (!penCanvas) {
        penCanvas = document.createElement('canvas');
        penCanvas.width = widthPx;
        penCanvas.height = heightPx;
      }
      const penCtx = penCanvas.getContext('2d');
      if (penCtx) {
        penCtx.setTransform(1, 0, 0, 1, 0, 0);
        penCtx.clearRect(0, 0, widthPx, heightPx);
        penCtx.setTransform(scale, 0, 0, scale, worldOffsetX * scale, worldOffsetY * scale);
        for (let i = 0; i < run.elements.length; i++) {
          const el = run.elements[i];
          if (el.type === 'stroke' || el.type === 'eraser') {
            elementRegistry.render(penCtx, el, { zoom: scale, darkMode });
          }
        }
        for (let i = 0; i < run.laterErasers.length; i++) {
          elementRegistry.render(penCtx, run.laterErasers[i], { zoom: scale, darkMode });
        }
      }
    }

    if (hasHl) {
      if (!hlCanvas) {
        hlCanvas = document.createElement('canvas');
        hlCanvas.width = widthPx;
        hlCanvas.height = heightPx;
      }
      if (!passCanvas) {
        passCanvas = document.createElement('canvas');
        passCanvas.width = widthPx;
        passCanvas.height = heightPx;
      }
      const hlCtx = hlCanvas.getContext('2d');
      const passCtx = passCanvas.getContext('2d');
      if (hlCtx && passCtx) {
        hlCtx.setTransform(1, 0, 0, 1, 0, 0);
        hlCtx.clearRect(0, 0, widthPx, heightPx);
        for (let i = 0; i < run.elements.length; i++) {
          const el = run.elements[i];
          if (el.type === 'highlighter') {
            const passPaths = buildHighlighterPassPaths(el);
            for (let p = 0; p < passPaths.length; p++) {
              passCtx.setTransform(1, 0, 0, 1, 0, 0);
              passCtx.clearRect(0, 0, widthPx, heightPx);
              passCtx.setTransform(scale, 0, 0, scale, worldOffsetX * scale, worldOffsetY * scale);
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
            hlCtx.setTransform(scale, 0, 0, scale, worldOffsetX * scale, worldOffsetY * scale);
            elementRegistry.render(hlCtx, el, { zoom: scale, darkMode });
            hlCtx.restore();
          }
        }
        if (run.laterErasers.length > 0) {
          hlCtx.save();
          hlCtx.setTransform(scale, 0, 0, scale, worldOffsetX * scale, worldOffsetY * scale);
          for (let i = 0; i < run.laterErasers.length; i++) {
            elementRegistry.render(hlCtx, run.laterErasers[i], { zoom: scale, darkMode });
          }
          hlCtx.restore();
        }
      }
    }

    const drawPen = () => {
      if (!hasPen || !penCanvas) return;
      targetCtx.save();
      targetCtx.setTransform(1, 0, 0, 1, 0, 0);
      targetCtx.globalCompositeOperation = 'source-over';
      targetCtx.globalAlpha = 1;
      targetCtx.drawImage(penCanvas, 0, 0);
      targetCtx.restore();
    };

    const drawHl = () => {
      if (!hasHl || !hlCanvas) return;
      targetCtx.save();
      targetCtx.setTransform(1, 0, 0, 1, 0, 0);
      targetCtx.globalCompositeOperation = darkMode ? 'source-over' : 'multiply';
      targetCtx.globalAlpha = HIGHLIGHTER_LAYER_MAX_ALPHA;
      targetCtx.drawImage(hlCanvas, 0, 0);
      targetCtx.restore();
    };

    if (darkMode) {
      drawHl();
      drawPen();
    } else {
      drawPen();
      drawHl();
    }
  }
}

/**
 * Generates a compact 360px-wide WebP thumbnail (quality 0.72) for Gallery cards.
 */
export function renderBoardThumbnailWebP(
  elements: readonly CanvasElement[],
  theme: ThemeMode
): string {
  const canvas = document.createElement('canvas');
  canvas.width = THUMBNAIL_WIDTH;
  canvas.height = THUMBNAIL_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = getCanvasBackgroundColor(theme);
  ctx.fillRect(0, 0, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT);

  const bounds = computeBoardContentBounds(elements);
  if (bounds) {
    const contentW = Math.max(1, bounds[2] - bounds[0]);
    const contentH = Math.max(1, bounds[3] - bounds[1]);
    const pad = 20;
    const availW = THUMBNAIL_WIDTH - pad * 2;
    const availH = THUMBNAIL_HEIGHT - pad * 2;
    const scale = Math.min(availW / contentW, availH / contentH, 1.5);

    const renderedW = contentW * scale;
    const renderedH = contentH * scale;
    const offsetX = -bounds[0] + (THUMBNAIL_WIDTH / scale - contentW) / 2;
    const offsetY = -bounds[1] + (THUMBNAIL_HEIGHT / scale - contentH) / 2;
    void renderedW;
    void renderedH;

    renderElementsToSurface(
      ctx,
      THUMBNAIL_WIDTH,
      THUMBNAIL_HEIGHT,
      offsetX,
      offsetY,
      scale,
      elements,
      theme
    );
  }

  return canvas.toDataURL('image/webp', THUMBNAIL_QUALITY);
}

export interface ImageExportOptions {
  format: 'webp' | 'png';
  transparentBg: boolean;
  theme: ThemeMode;
}

/**
 * Renders the board tightly cropped to its content bounds as a WebP or PNG Blob.
 */
export async function exportBoardImageBlob(
  elements: readonly CanvasElement[],
  options: ImageExportOptions
): Promise<Blob | null> {
  const bounds = computeBoardContentBounds(elements);
  if (!bounds) return null;

  const worldW = Math.max(1, bounds[2] - bounds[0] + EXPORT_PADDING * 2);
  const worldH = Math.max(1, bounds[3] - bounds[1] + EXPORT_PADDING * 2);

  // Use 2x crisp export resolution, clamped to MAX_EXPORT_DIM
  const desiredScale = 2;
  const maxScale = Math.min(MAX_EXPORT_DIM / worldW, MAX_EXPORT_DIM / worldH);
  const scale = Math.min(desiredScale, maxScale);

  const widthPx = Math.max(1, Math.round(worldW * scale));
  const heightPx = Math.max(1, Math.round(worldH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (!options.transparentBg) {
    ctx.fillStyle = getCanvasBackgroundColor(options.theme);
    ctx.fillRect(0, 0, widthPx, heightPx);
  }

  const assetIds = elements
    .filter((el): el is Extract<CanvasElement, { type: 'image' }> => el.type === 'image')
    .map((el) => el.assetId);
  const { bitmaps, dispose } = await preloadImageBitmaps(assetIds);

  try {
    const worldOffsetX = -bounds[0] + EXPORT_PADDING;
    const worldOffsetY = -bounds[1] + EXPORT_PADDING;

    renderElementsToSurface(
      ctx,
      widthPx,
      heightPx,
      worldOffsetX,
      worldOffsetY,
      scale,
      elements,
      options.theme,
      true,
      bitmaps
    );
  } finally {
    dispose();
  }

  const mime = options.format === 'webp' ? 'image/webp' : 'image/png';
  const quality = options.format === 'webp' ? 0.88 : undefined;

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

/**
 * Renders a specific world-space rectangle (background + ink + objects + PDF pages)
 * into a compact WebP Blob (max 1024px longest edge, quality 0.78) for AI Vision snipping.
 */
export async function exportBoardRegionWebPBlob(
  elements: readonly CanvasElement[],
  bounds: Bounds,
  theme: ThemeMode
): Promise<Blob | null> {
  const worldW = Math.max(24, bounds[2] - bounds[0]);
  const worldH = Math.max(24, bounds[3] - bounds[1]);
  const longest = Math.max(worldW, worldH);
  const scale = Math.min(2, 1024 / longest);

  const widthPx = Math.max(24, Math.round(worldW * scale));
  const heightPx = Math.max(24, Math.round(worldH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = getCanvasBackgroundColor(theme);
  ctx.fillRect(0, 0, widthPx, heightPx);

  const assetIds = elements
    .filter((el): el is Extract<CanvasElement, { type: 'image' }> => el.type === 'image')
    .map((el) => el.assetId);
  const { bitmaps, dispose } = await preloadImageBitmaps(assetIds);

  try {
    renderElementsToSurface(
      ctx,
      widthPx,
      heightPx,
      -bounds[0],
      -bounds[1],
      scale,
      elements,
      theme,
      false,
      bitmaps
    );
  } finally {
    dispose();
  }

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/webp', 0.78);
  });
}

/**
 * Exports all A4 frames in page order into a multi-page A4 PDF (using jsPDF),
 * or falls back cleanly to a single fitted A4 page if no frames exist.
 */
export async function exportBoardPdfBlob(
  elements: readonly CanvasElement[],
  theme: ThemeMode
): Promise<Blob | null> {
  const frames = elements
    .filter((el): el is FrameElement => el.type === 'frame')
    .sort((a, b) => a.pageNumber - b.pageNumber || a.y - b.y || a.x - b.x);

  const assetIds = elements
    .filter((el): el is Extract<CanvasElement, { type: 'image' }> => el.type === 'image')
    .map((el) => el.assetId);
  const { bitmaps, dispose } = await preloadImageBitmaps(assetIds);

  try {
    const renderPageToDataUrl = (
      worldX: number,
      worldY: number,
      worldW: number,
      worldH: number,
      pixelW: number,
      pixelH: number
    ): string => {
      const canvas = document.createElement('canvas');
      canvas.width = pixelW;
      canvas.height = pixelH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return '';

      ctx.fillStyle = getCanvasBackgroundColor(theme);
      ctx.fillRect(0, 0, pixelW, pixelH);

      const scale = Math.min(pixelW / Math.max(1, worldW), pixelH / Math.max(1, worldH));
      const offsetX = -worldX + (pixelW / scale - worldW) / 2;
      const offsetY = -worldY + (pixelH / scale - worldH) / 2;

      renderElementsToSurface(
        ctx,
        pixelW,
        pixelH,
        offsetX,
        offsetY,
        scale,
        elements,
        theme,
        false,
        bitmaps
      );

      return canvas.toDataURL('image/jpeg', 0.92);
    };

    if (frames.length > 0) {
      const first = frames[0];
      const doc = new jsPDF({
        orientation: first.orientation,
        unit: 'pt',
        format: 'a4',
        compress: true,
      });

      for (let i = 0; i < frames.length; i++) {
        const frame = frames[i];
        if (i > 0) {
          doc.addPage('a4', frame.orientation);
        }
        const pagePtW = doc.internal.pageSize.getWidth();
        const pagePtH = doc.internal.pageSize.getHeight();
        const pxW = frame.orientation === 'landscape' ? 1684 : 1190;
        const pxH = frame.orientation === 'landscape' ? 1190 : 1684;

        const dataUrl = renderPageToDataUrl(
          frame.x,
          frame.y,
          frame.width,
          frame.height,
          pxW,
          pxH
        );
        if (dataUrl) {
          doc.addImage(dataUrl, 'JPEG', 0, 0, pagePtW, pagePtH, undefined, 'FAST');
        }
      }

      return doc.output('blob');
    }

    // Fallback: fit all board content onto a single A4 page
    const bounds = computeBoardContentBounds(elements);
    if (!bounds) return null;

    const contentW = Math.max(1, bounds[2] - bounds[0] + EXPORT_PADDING * 2);
    const contentH = Math.max(1, bounds[3] - bounds[1] + EXPORT_PADDING * 2);
    const orientation = contentW > contentH ? 'landscape' : 'portrait';

    const doc = new jsPDF({
      orientation,
      unit: 'pt',
      format: 'a4',
      compress: true,
    });
    const pagePtW = doc.internal.pageSize.getWidth();
    const pagePtH = doc.internal.pageSize.getHeight();
    const pxW = orientation === 'landscape' ? 1684 : 1190;
    const pxH = orientation === 'landscape' ? 1190 : 1684;

    const dataUrl = renderPageToDataUrl(
      bounds[0] - EXPORT_PADDING,
      bounds[1] - EXPORT_PADDING,
      contentW,
      contentH,
      pxW,
      pxH
    );
    if (dataUrl) {
      doc.addImage(dataUrl, 'JPEG', 0, 0, pagePtW, pagePtH, undefined, 'FAST');
    }
    return doc.output('blob');
  } finally {
    dispose();
  }
}
