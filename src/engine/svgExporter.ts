import { getStroke } from 'perfect-freehand';
import { getCanvasBackgroundColor } from './backgroundRenderer';
import { resolveThemeColor } from './math';
import { getTriangleVertices } from './elements/shapeElement';
import {
  HIGHLIGHTER_PASS_ALPHA,
  type Bounds,
  type CanvasElement,
  type Point2D,
  type PointTuple,
  type ThemeMode,
} from './types';

const EXPORT_PADDING = 32;

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function computeContentBounds(elements: readonly CanvasElement[]): Bounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let hasAny = false;
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.type === 'eraser') continue;
    hasAny = true;
    const b = el.bounds;
    if (b[0] < minX) minX = b[0];
    if (b[1] < minY) minY = b[1];
    if (b[2] > maxX) maxX = b[2];
    if (b[3] > maxY) maxY = b[3];
  }
  return hasAny ? [minX, minY, maxX, maxY] : null;
}

function pointsToSvgPath(outline: number[][]): string {
  if (outline.length === 0) return '';
  const len = outline.length;
  const firstX = ((outline[len - 1][0] + outline[0][0]) / 2).toFixed(2);
  const firstY = ((outline[len - 1][1] + outline[0][1]) / 2).toFixed(2);
  const parts: string[] = [`M${firstX} ${firstY}`];
  for (let i = 0; i < len; i++) {
    const [x0, y0] = outline[i];
    const [x1, y1] = outline[(i + 1) % len];
    const midX = ((x0 + x1) / 2).toFixed(2);
    const midY = ((y0 + y1) / 2).toFixed(2);
    parts.push(`Q${x0.toFixed(2)} ${y0.toFixed(2)} ${midX} ${midY}`);
  }
  parts.push('Z');
  return parts.join('');
}

function polylineToSvgPath(pts: readonly Point2D[]): string {
  if (pts.length === 0) return '';
  const parts = [`M${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`];
  for (let i = 1; i < pts.length; i++) {
    parts.push(`L${pts[i][0].toFixed(2)} ${pts[i][1].toFixed(2)}`);
  }
  return parts.join('');
}

function centerlineToSvgPath(pts: readonly PointTuple[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`;
  if (pts.length === 2) {
    return `M${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}L${pts[1][0].toFixed(2)} ${pts[1][1].toFixed(2)}`;
  }
  const parts = [`M${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`];
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = ((pts[i][0] + pts[i + 1][0]) / 2).toFixed(2);
    const midY = ((pts[i][1] + pts[i + 1][1]) / 2).toFixed(2);
    parts.push(`Q${pts[i][0].toFixed(2)} ${pts[i][1].toFixed(2)} ${midX} ${midY}`);
  }
  const last = pts[pts.length - 1];
  parts.push(`L${last[0].toFixed(2)} ${last[1].toFixed(2)}`);
  return parts.join('');
}

/**
 * Generates a crisp vector SVG document string for all board elements.
 */
export function exportBoardSvgString(
  elements: readonly CanvasElement[],
  options: { theme: ThemeMode; transparentBg?: boolean }
): string | null {
  const bounds = computeContentBounds(elements);
  if (!bounds) return null;

  const darkMode = options.theme === 'dark';
  const vx = bounds[0] - EXPORT_PADDING;
  const vy = bounds[1] - EXPORT_PADDING;
  const vw = Math.max(1, bounds[2] - bounds[0] + EXPORT_PADDING * 2);
  const vh = Math.max(1, bounds[3] - bounds[1] + EXPORT_PADDING * 2);

  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}" width="${Math.round(vw)}" height="${Math.round(vh)}">`,
  ];

  if (!options.transparentBg) {
    lines.push(
      `  <rect x="${vx.toFixed(1)}" y="${vy.toFixed(1)}" width="${vw.toFixed(1)}" height="${vh.toFixed(1)}" fill="${getCanvasBackgroundColor(options.theme)}" />`
    );
  }

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.type === 'eraser') continue;

    if (el.type === 'frame') {
      lines.push(
        `  <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="8" fill="none" stroke="${darkMode ? '#3F3F46' : '#CBD5E1'}" stroke-width="2" stroke-dasharray="8 6" />`
      );
      continue;
    }

    if (el.type === 'stroke') {
      const color = resolveThemeColor(el.color, darkMode);
      const pts = el.points;
      const dotTolSq = Math.max(0.2, Math.min(2, el.size * 0.28)) ** 2;
      const isDot =
        pts.length === 1 ||
        (pts.length > 1 &&
          pts.every(([px, py]) => (px - pts[0][0]) ** 2 + (py - pts[0][1]) ** 2 <= dotTolSq));
      if (isDot && pts.length > 0) {
        const radius = Math.max(0.2, el.size / 2);
        lines.push(
          `  <circle cx="${pts[0][0].toFixed(2)}" cy="${pts[0][1].toFixed(2)}" r="${radius.toFixed(2)}" fill="${escapeXml(color)}" fill-opacity="${el.opacity}" />`
        );
        continue;
      }
      const hasVariedPressure =
        pts.length >= 2 && pts.some((p) => Math.abs(p[2] - pts[0][2]) > 0.015);
      if (!hasVariedPressure) {
        const d = centerlineToSvgPath(pts);
        if (d) {
          lines.push(
            `  <path d="${d}" fill="none" stroke="${escapeXml(color)}" stroke-width="${el.size}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="${el.opacity}" />`
          );
        }
        continue;
      }
      const outline = getStroke(el.points as number[][], {
        size: el.size,
        thinning: 0.55,
        smoothing: 0.5,
        streamline: 0.5,
        simulatePressure: false,
      });
      const d = pointsToSvgPath(outline);
      if (d) {
        lines.push(
          `  <path d="${d}" fill="${escapeXml(color)}" fill-opacity="${el.opacity}" />`
        );
      }
      continue;
    }

    if (el.type === 'highlighter') {
      for (const pass of el.passes) {
        const d = polylineToSvgPath(pass);
        if (d) {
          lines.push(
            `  <path d="${d}" fill="none" stroke="${escapeXml(el.color)}" stroke-width="${el.size}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="${HIGHLIGHTER_PASS_ALPHA}" />`
          );
        }
      }
      continue;
    }

    if (el.type === 'shape') {
      const stroke = resolveThemeColor(el.strokeColor, darkMode);
      const sw = el.strokeWidth;
      const fillAttr = el.fillEnabled ? `fill="${escapeXml(stroke)}" fill-opacity="0.16"` : 'fill="none"';

      if (el.shape === 'rect') {
        lines.push(
          `  <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="4" ${fillAttr} stroke="${escapeXml(stroke)}" stroke-width="${sw}" />`
        );
      } else if (el.shape === 'ellipse') {
        const rx = el.width / 2;
        const ry = el.height / 2;
        lines.push(
          `  <ellipse cx="${el.x + rx}" cy="${el.y + ry}" rx="${rx}" ry="${ry}" ${fillAttr} stroke="${escapeXml(stroke)}" stroke-width="${sw}" />`
        );
      } else if (el.shape === 'triangle') {
        const [v0, v1, v2] = getTriangleVertices(el);
        lines.push(
          `  <polygon points="${v0[0]},${v0[1]} ${v1[0]},${v1[1]} ${v2[0]},${v2[1]}" ${fillAttr} stroke="${escapeXml(stroke)}" stroke-width="${sw}" stroke-linejoin="round" />`
        );
      } else if (el.shape === 'line' || el.shape === 'arrow') {
        const x2 = el.x2 ?? el.x + el.width;
        const y2 = el.y2 ?? el.y + el.height;
        lines.push(
          `  <line x1="${el.x}" y1="${el.y}" x2="${x2}" y2="${y2}" stroke="${escapeXml(stroke)}" stroke-width="${sw}" stroke-linecap="round" />`
        );
        if (el.shape === 'arrow') {
          const angle = Math.atan2(y2 - el.y, x2 - el.x);
          const headLen = Math.max(10, sw * 3.5);
          const wingAngle = Math.PI / 6;
          const ax1 = (x2 - headLen * Math.cos(angle - wingAngle)).toFixed(2);
          const ay1 = (y2 - headLen * Math.sin(angle - wingAngle)).toFixed(2);
          const ax2 = (x2 - headLen * Math.cos(angle + wingAngle)).toFixed(2);
          const ay2 = (y2 - headLen * Math.sin(angle + wingAngle)).toFixed(2);
          lines.push(
            `  <polyline points="${ax1},${ay1} ${x2},${y2} ${ax2},${ay2}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" />`
          );
        }
      }
      continue;
    }

    if (el.type === 'sticky-note') {
      lines.push(
        `  <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="12" fill="${escapeXml(el.color)}" stroke="rgba(15,23,42,0.12)" stroke-width="1" />`
      );
      const textLines = el.text.split(/\r?\n/);
      textLines.forEach((line, idx) => {
        if (!line) return;
        lines.push(
          `  <text x="${el.x + 14}" y="${el.y + 28 + idx * 20}" font-family="system-ui, -apple-system, sans-serif" font-size="14" fill="#18181B">${escapeXml(line)}</text>`
        );
      });
      continue;
    }

    if (el.type === 'text') {
      const color = resolveThemeColor(el.color, darkMode);
      const textLines = el.text.split(/\r?\n/);
      const lh = Math.round(el.fontSize * 1.35);
      textLines.forEach((line, idx) => {
        if (!line) return;
        lines.push(
          `  <text x="${el.x}" y="${el.y + el.fontSize + idx * lh}" font-family="system-ui, -apple-system, sans-serif" font-size="${el.fontSize}" fill="${escapeXml(color)}">${escapeXml(line)}</text>`
        );
      });
      continue;
    }

    if (el.type === 'formula') {
      const color = resolveThemeColor(el.color, darkMode);
      lines.push(
        `  <text x="${el.x}" y="${el.y + 20}" font-family="ui-serif, Georgia, serif" font-size="18" fill="${escapeXml(color)}">${escapeXml(el.latex)}</text>`
      );
      continue;
    }

    if (el.type === 'checklist') {
      const bg = darkMode ? '#1E293B' : '#FFFFFF';
      const fg = darkMode ? '#E2E8F0' : '#1E293B';
      lines.push(
        `  <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="12" fill="${bg}" stroke="rgba(148,163,184,0.35)" stroke-width="1.2" />`
      );
      lines.push(
        `  <text x="${el.x + 14}" y="${el.y + 24}" font-family="system-ui, -apple-system, sans-serif" font-size="14" font-weight="600" fill="${fg}">${escapeXml(el.title)}</text>`
      );
      el.items.forEach((item, idx) => {
        const iy = el.y + 56 + idx * 30;
        lines.push(
          `  <rect x="${el.x + 14}" y="${iy - 10}" width="14" height="14" rx="3" fill="${item.done ? '#2563EB' : 'none'}" stroke="${item.done ? '#2563EB' : '#94A3B8'}" stroke-width="1.4" />`
        );
        lines.push(
          `  <text x="${el.x + 38}" y="${iy + 1}" font-family="system-ui, -apple-system, sans-serif" font-size="13" fill="${fg}">${escapeXml(item.text)}</text>`
        );
      });
    }
  }

  lines.push('</svg>');
  return lines.join('\n');
}

export function exportBoardSvgBlob(
  elements: readonly CanvasElement[],
  options: { theme: ThemeMode; transparentBg?: boolean }
): Blob | null {
  const svg = exportBoardSvgString(elements, options);
  if (!svg) return null;
  return new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
}
