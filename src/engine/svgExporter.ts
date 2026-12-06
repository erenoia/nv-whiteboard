import { getStroke } from 'perfect-freehand';
import { getAssetRecord } from '../storage/boardDb';
import { convertRawExponentsToSuperscripts } from '../utils/mathFormat';
import { getCanvasBackgroundColor } from './backgroundRenderer';
import { GRAPH_CURVE_COLORS } from './elements/graphElement';
import { getTriangleVertices } from './elements/shapeElement';
import { getStickyNoteFontSize, STICKY_PADDING } from './elements/stickyNoteElement';
import { clamp, resolveThemeColor } from './math';
import { compileMathExpression } from './mathEvaluator';
import { elementRegistry } from './registry';
import { layoutWrappedText } from './textLayout';
import { buildZOrderRuns } from './zOrder';
import {
  HIGHLIGHTER_LAYER_MAX_ALPHA,
  HIGHLIGHTER_PASS_ALPHA,
  type Bounds,
  type CanvasElement,
  type EraserElement,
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

function eraserToSvgMaskShape(el: EraserElement): string {
  const pts = el.points;
  if (pts.length === 0) return '';
  if (pts.length === 1) {
    return `<circle cx="${pts[0][0].toFixed(2)}" cy="${pts[0][1].toFixed(2)}" r="${(el.size / 2).toFixed(2)}" fill="black" />`;
  }
  const tuples: PointTuple[] = pts.map(([x, y]) => [x, y, 0.5]);
  const d = centerlineToSvgPath(tuples);
  return d
    ? `<path d="${d}" fill="none" stroke="black" stroke-width="${el.size}" stroke-linecap="round" stroke-linejoin="round" />`
    : '';
}

function niceStep(span: number, targetLines: number): number {
  const raw = Math.max(1e-6, span / targetLines);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  if (norm <= 1.5) return mag;
  if (norm <= 3) return 2 * mag;
  if (norm <= 7) return 5 * mag;
  return 10 * mag;
}

export interface SvgExportOptions {
  theme: ThemeMode;
  transparentBg?: boolean;
  assetDataUris?: ReadonlyMap<string, string>;
  rasterizedElementDataUris?: ReadonlyMap<string, string>;
}

/**
 * Generates a crisp vector SVG document string for all board elements.
 */
export function exportBoardSvgString(
  elements: readonly CanvasElement[],
  options: SvgExportOptions
): string | null {
  const bounds = computeContentBounds(elements);
  if (!bounds) return null;

  const darkMode = options.theme === 'dark';
  const vx = bounds[0] - EXPORT_PADDING;
  const vy = bounds[1] - EXPORT_PADDING;
  const vw = Math.max(1, bounds[2] - bounds[0] + EXPORT_PADDING * 2);
  const vh = Math.max(1, bounds[3] - bounds[1] + EXPORT_PADDING * 2);

  const defs: string[] = [];
  const body: string[] = [];
  let clipCounter = 0;
  let maskCounter = 0;

  if (!options.transparentBg) {
    body.push(
      `  <rect x="${vx.toFixed(1)}" y="${vy.toFixed(1)}" width="${vw.toFixed(1)}" height="${vh.toFixed(1)}" fill="${getCanvasBackgroundColor(options.theme)}" />`
    );
  }

  // Render A4 Frames behind all elements
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.type !== 'frame') continue;
    body.push(
      `  <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="8" fill="none" stroke="${darkMode ? '#3F3F46' : '#CBD5E1'}" stroke-width="2" stroke-dasharray="8 6" />`
    );
  }

  const renderStrokeSvg = (el: Extract<CanvasElement, { type: 'stroke' }>, indent = '  '): string[] => {
    const color = resolveThemeColor(el.color, darkMode);
    const pts = el.points;
    const dotTolSq = Math.max(0.2, Math.min(2, el.size * 0.28)) ** 2;
    const isDot =
      pts.length === 1 ||
      (pts.length > 1 &&
        pts.every(([px, py]) => (px - pts[0][0]) ** 2 + (py - pts[0][1]) ** 2 <= dotTolSq));
    if (isDot && pts.length > 0) {
      const radius = Math.max(0.2, el.size / 2);
      return [
        `${indent}<circle cx="${pts[0][0].toFixed(2)}" cy="${pts[0][1].toFixed(2)}" r="${radius.toFixed(2)}" fill="${escapeXml(color)}" fill-opacity="${el.opacity}" />`,
      ];
    }
    const hasVariedPressure =
      pts.length >= 2 && pts.some((p) => Math.abs(p[2] - pts[0][2]) > 0.015);
    if (!hasVariedPressure) {
      const d = centerlineToSvgPath(pts);
      return d
        ? [
            `${indent}<path d="${d}" fill="none" stroke="${escapeXml(color)}" stroke-width="${el.size}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="${el.opacity}" />`,
          ]
        : [];
    }
    const outline = getStroke(el.points as number[][], {
      size: el.size,
      thinning: 0.55,
      smoothing: 0.5,
      streamline: 0.5,
      simulatePressure: false,
    });
    const d = pointsToSvgPath(outline);
    return d ? [`${indent}<path d="${d}" fill="${escapeXml(color)}" fill-opacity="${el.opacity}" />`] : [];
  };

  const renderHighlighterSvg = (
    el: Extract<CanvasElement, { type: 'highlighter' }>,
    indent = '  '
  ): string[] => {
    const out: string[] = [];
    for (const pass of el.passes) {
      const d = polylineToSvgPath(pass);
      if (d) {
        out.push(
          `${indent}<path d="${d}" fill="none" stroke="${escapeXml(el.color)}" stroke-width="${el.size}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="${HIGHLIGHTER_PASS_ALPHA}" />`
        );
      }
    }
    return out;
  };

  const runs = buildZOrderRuns(elements);
  for (let r = 0; r < runs.length; r++) {
    const run = runs[r];
    if (run.kind === 'objects') {
      for (let i = 0; i < run.elements.length; i++) {
        const el = run.elements[i];

        if (el.type === 'shape') {
          const stroke = resolveThemeColor(el.strokeColor, darkMode);
          const sw = el.strokeWidth;
          const opacity = clamp(el.opacity ?? 1, 0.05, 1);
          const opacityAttr = opacity < 1 ? ` opacity="${opacity}"` : '';
          const fillAttr = el.fillEnabled
            ? `fill="${escapeXml(stroke)}" fill-opacity="0.14"`
            : 'fill="none"';

          if (el.shape === 'rect') {
            body.push(
              `  <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="4" ${fillAttr} stroke="${escapeXml(stroke)}" stroke-width="${sw}"${opacityAttr} />`
            );
          } else if (el.shape === 'ellipse') {
            const rx = el.width / 2;
            const ry = el.height / 2;
            body.push(
              `  <ellipse cx="${el.x + rx}" cy="${el.y + ry}" rx="${rx}" ry="${ry}" ${fillAttr} stroke="${escapeXml(stroke)}" stroke-width="${sw}"${opacityAttr} />`
            );
          } else if (el.shape === 'triangle') {
            const [v0, v1, v2] = getTriangleVertices(el);
            body.push(
              `  <polygon points="${v0[0]},${v0[1]} ${v1[0]},${v1[1]} ${v2[0]},${v2[1]}" ${fillAttr} stroke="${escapeXml(stroke)}" stroke-width="${sw}" stroke-linejoin="round"${opacityAttr} />`
            );
          } else if (el.shape === 'line' || el.shape === 'arrow') {
            const x2 = el.x2 ?? el.x + el.width;
            const y2 = el.y2 ?? el.y + el.height;
            body.push(
              `  <line x1="${el.x}" y1="${el.y}" x2="${x2}" y2="${y2}" stroke="${escapeXml(stroke)}" stroke-width="${sw}" stroke-linecap="round"${opacityAttr} />`
            );
            if (el.shape === 'arrow') {
              const angle = Math.atan2(y2 - el.y, x2 - el.x);
              const headLen = Math.max(10, sw * 3.2);
              const wingAngle = Math.PI / 6;
              const ax1 = (x2 - headLen * Math.cos(angle - wingAngle)).toFixed(2);
              const ay1 = (y2 - headLen * Math.sin(angle - wingAngle)).toFixed(2);
              const ax2 = (x2 - headLen * Math.cos(angle + wingAngle)).toFixed(2);
              const ay2 = (y2 - headLen * Math.sin(angle + wingAngle)).toFixed(2);
              body.push(
                `  <polyline points="${ax1},${ay1} ${x2},${y2} ${ax2},${ay2}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${opacityAttr} />`
              );
            }
          }
          continue;
        }

        if (el.type === 'sticky-note') {
          body.push(
            `  <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="12" fill="${escapeXml(el.color)}" stroke="rgba(15,23,42,0.12)" stroke-width="1" />`
          );
          const fontSize = getStickyNoteFontSize(el.width, el.height);
          const layout = layoutWrappedText(el.text, el.width - STICKY_PADDING * 2, fontSize);
          layout.lines.forEach((line, idx) => {
            if (!line.text) return;
            const isRtl = line.dir === 'rtl';
            const tx = isRtl ? el.x + el.width - STICKY_PADDING : el.x + STICKY_PADDING;
            const anchorAttr = isRtl ? ' text-anchor="end" direction="rtl"' : '';
            body.push(
              `  <text x="${tx}" y="${el.y + STICKY_PADDING + fontSize + idx * layout.lineHeight}" font-family="system-ui, -apple-system, sans-serif" font-size="${fontSize}" fill="#1F2937"${anchorAttr}>${escapeXml(line.text)}</text>`
            );
          });
          continue;
        }

        if (el.type === 'text') {
          const color = resolveThemeColor(el.color, darkMode);
          const layout = layoutWrappedText(el.text, el.width, el.fontSize);
          layout.lines.forEach((line, idx) => {
            if (!line.text) return;
            const isRtl = line.dir === 'rtl';
            const tx = isRtl ? el.x + el.width : el.x;
            const anchorAttr = isRtl ? ' text-anchor="end" direction="rtl"' : '';
            body.push(
              `  <text x="${tx}" y="${el.y + el.fontSize + idx * layout.lineHeight}" font-family="system-ui, -apple-system, sans-serif" font-size="${el.fontSize}" fill="${escapeXml(color)}"${anchorAttr}>${escapeXml(line.text)}</text>`
            );
          });
          continue;
        }

        if (el.type === 'formula') {
          const raster = options.rasterizedElementDataUris?.get(el.id);
          if (raster) {
            body.push(
              `  <image href="${escapeXml(raster)}" x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" preserveAspectRatio="xMinYMin meet" />`
            );
          } else {
            const color = resolveThemeColor(el.color, darkMode);
            body.push(
              `  <text x="${el.x}" y="${el.y + Math.round(18 * el.scale)}" font-family="ui-serif, Georgia, serif" font-size="${Math.round(18 * el.scale)}" fill="${escapeXml(color)}">${escapeXml(el.latex)}</text>`
            );
          }
          continue;
        }

        if (el.type === 'stamp') {
          const raster = options.rasterizedElementDataUris?.get(el.id);
          if (raster) {
            const b = el.bounds;
            body.push(
              `  <image href="${escapeXml(raster)}" x="${b[0]}" y="${b[1]}" width="${Math.max(1, b[2] - b[0])}" height="${Math.max(1, b[3] - b[1])}" preserveAspectRatio="xMidYMid meet" />`
            );
          }
          continue;
        }

        if (el.type === 'image') {
          const dataUri = options.assetDataUris?.get(el.assetId);
          if (dataUri) {
            body.push(
              `  <image href="${escapeXml(dataUri)}" x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" preserveAspectRatio="none" />`
            );
          } else {
            body.push(
              `  <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="6" fill="${darkMode ? 'rgba(39,39,42,0.7)' : 'rgba(244,244,245,0.85)'}" stroke="${darkMode ? 'rgba(113,113,122,0.5)' : 'rgba(212,212,216,0.9)'}" stroke-width="1.5" />`
            );
          }
          continue;
        }

        if (el.type === 'graph') {
          const [xMin, xMax] = el.domain[0] < el.domain[1] ? el.domain : [-10, 10];
          const [yMin, yMax] = el.range[0] < el.range[1] ? el.range : [-6, 6];
          const xSpan = xMax - xMin;
          const ySpan = yMax - yMin;
          const mapX = (wx: number) => el.x + ((wx - xMin) / xSpan) * el.width;
          const mapY = (wy: number) => el.y + el.height - ((wy - yMin) / ySpan) * el.height;
          const clipId = `graph-clip-${++clipCounter}`;
          defs.push(
            `    <clipPath id="${clipId}"><rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="10" /></clipPath>`
          );

          body.push(
            `  <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="10" fill="${darkMode ? '#181B22' : '#FFFFFF'}" stroke="${darkMode ? '#3F3F46' : '#D4D4D8'}" stroke-width="1.5" />`
          );
          body.push(`  <g clip-path="url(#${clipId})">`);

          const xStep = niceStep(xSpan, 6);
          const yStep = niceStep(ySpan, 5);
          const gridColor = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
          for (let gx = Math.ceil(xMin / xStep) * xStep; gx <= xMax + 1e-9; gx += xStep) {
            const px = mapX(gx).toFixed(2);
            body.push(`    <line x1="${px}" y1="${el.y}" x2="${px}" y2="${el.y + el.height}" stroke="${gridColor}" stroke-width="1" />`);
          }
          for (let gy = Math.ceil(yMin / yStep) * yStep; gy <= yMax + 1e-9; gy += yStep) {
            const py = mapY(gy).toFixed(2);
            body.push(`    <line x1="${el.x}" y1="${py}" x2="${el.x + el.width}" y2="${py}" stroke="${gridColor}" stroke-width="1" />`);
          }

          const axisStroke = darkMode ? 'rgba(228,228,231,0.45)' : 'rgba(39,39,42,0.45)';
          if (yMin <= 0 && yMax >= 0) {
            const ay = mapY(0).toFixed(2);
            body.push(`    <line x1="${el.x}" y1="${ay}" x2="${el.x + el.width}" y2="${ay}" stroke="${axisStroke}" stroke-width="1.5" />`);
          }
          if (xMin <= 0 && xMax >= 0) {
            const ax = mapX(0).toFixed(2);
            body.push(`    <line x1="${ax}" y1="${el.y}" x2="${ax}" y2="${el.y + el.height}" stroke="${axisStroke}" stroke-width="1.5" />`);
          }

          const samples = clamp(Math.round(el.width * 0.9), 140, 320);
          const jumpLimit = ySpan * 1.6;
          for (let c = 0; c < el.expressions.length; c++) {
            const spec = el.expressions[c];
            const compiled = compileMathExpression(spec.expr, ['x']);
            if (!compiled.ok) continue;
            const pathParts: string[] = [];
            let penDown = false;
            let prevY = 0;
            for (let s = 0; s <= samples; s++) {
              const wx = xMin + (s / samples) * xSpan;
              const wy = compiled.evaluate({ x: wx }, 'rad');
              if (!Number.isFinite(wy)) {
                penDown = false;
                continue;
              }
              if (penDown && Math.abs(wy - prevY) > jumpLimit) {
                penDown = false;
              }
              const px = mapX(wx).toFixed(2);
              const py = mapY(wy).toFixed(2);
              pathParts.push(`${penDown ? 'L' : 'M'}${px} ${py}`);
              penDown = true;
              prevY = wy;
            }
            if (pathParts.length > 0) {
              const curveColor = spec.color || GRAPH_CURVE_COLORS[c % GRAPH_CURVE_COLORS.length];
              body.push(
                `    <path d="${pathParts.join('')}" fill="none" stroke="${escapeXml(curveColor)}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />`
              );
            }
          }
          for (let c = 0; c < Math.min(el.expressions.length, 5); c++) {
            const spec = el.expressions[c];
            if (!spec.expr.trim()) continue;
            const curveColor = spec.color || GRAPH_CURVE_COLORS[c % GRAPH_CURVE_COLORS.length];
            body.push(
              `    <text x="${el.x + 10}" y="${el.y + 18 + c * 15}" font-family="system-ui, -apple-system, sans-serif" font-size="10.5" font-weight="600" fill="${escapeXml(curveColor)}">y = ${escapeXml(convertRawExponentsToSuperscripts(spec.expr))}</text>`
            );
          }
          body.push('  </g>');
          continue;
        }

        if (el.type === 'checklist') {
          const bg = darkMode ? '#1E293B' : '#FFFFFF';
          const fg = darkMode ? '#E2E8F0' : '#1E293B';
          const muted = darkMode ? '#94A3B8' : '#64748B';
          const doneCount = el.items.filter((it) => it.done).length;
          body.push(
            `  <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="12" fill="${bg}" stroke="rgba(148,163,184,0.35)" stroke-width="1.2" />`
          );
          body.push(
            `  <text x="${el.x + 14}" y="${el.y + 24}" font-family="system-ui, -apple-system, sans-serif" font-size="14" font-weight="600" fill="${fg}">${escapeXml(el.title)}</text>`
          );
          body.push(
            `  <text x="${el.x + el.width - 14}" y="${el.y + 24}" text-anchor="end" font-family="system-ui, -apple-system, sans-serif" font-size="11" fill="${muted}">${doneCount}/${el.items.length}</text>`
          );
          body.push(
            `  <line x1="${el.x + 12}" y1="${el.y + 36}" x2="${el.x + el.width - 12}" y2="${el.y + 36}" stroke="${darkMode ? 'rgba(148,163,184,0.2)' : 'rgba(148,163,184,0.3)'}" stroke-width="1" />`
          );
          el.items.forEach((item, idx) => {
            const iy = el.y + 56 + idx * 30;
            const bx = el.x + 14;
            const by = iy - 10;
            body.push(
              `  <rect x="${bx}" y="${by}" width="14" height="14" rx="3" fill="${item.done ? '#2563EB' : 'none'}" stroke="${item.done ? '#2563EB' : '#94A3B8'}" stroke-width="1.4" />`
            );
            if (item.done) {
              body.push(
                `  <path d="M${bx + 3.2} ${by + 7.2}L${bx + 5.8} ${by + 10}L${bx + 10.8} ${by + 4}" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />`
              );
            }
            const itemColor = item.done ? muted : fg;
            const strikeAttr = item.done ? ' text-decoration="line-through"' : '';
            body.push(
              `  <text x="${el.x + 38}" y="${iy + 1}" font-family="system-ui, -apple-system, sans-serif" font-size="13" fill="${itemColor}"${strikeAttr}>${escapeXml(item.text)}</text>`
            );
          });
        }
      }
      continue;
    }

    // Ink z-order run (handles stroke, highlighter, and area eraser cutouts via <mask>)
    const penNodes: string[] = [];
    const hlNodes: string[] = [];
    for (let i = 0; i < run.elements.length; i++) {
      const el = run.elements[i];
      if (el.type !== 'stroke' && el.type !== 'highlighter') continue;

      const trailingErasers: EraserElement[] = [];
      for (let j = i + 1; j < run.elements.length; j++) {
        const later = run.elements[j];
        if (later.type === 'eraser') trailingErasers.push(later);
      }
      for (let j = 0; j < run.laterErasers.length; j++) {
        const later = run.laterErasers[j];
        if (later.type === 'eraser') trailingErasers.push(later);
      }

      const indent = trailingErasers.length > 0 ? '    ' : '  ';
      const innerNodes =
        el.type === 'stroke'
          ? renderStrokeSvg(el, indent)
          : renderHighlighterSvg(el, indent);

      if (innerNodes.length === 0) continue;

      if (trailingErasers.length > 0) {
        const maskId = `ink-mask-${++maskCounter}`;
        const maskShapes = trailingErasers.map(eraserToSvgMaskShape).filter(Boolean).join('\n      ');
        defs.push(
          `    <mask id="${maskId}">\n      <rect x="${vx.toFixed(1)}" y="${vy.toFixed(1)}" width="${vw.toFixed(1)}" height="${vh.toFixed(1)}" fill="white" />\n      ${maskShapes}\n    </mask>`
        );
        const target = el.type === 'stroke' ? penNodes : hlNodes;
        target.push(`  <g mask="url(#${maskId})">`);
        target.push(...innerNodes);
        target.push('  </g>');
      } else {
        const target = el.type === 'stroke' ? penNodes : hlNodes;
        target.push(...innerNodes);
      }
    }

    const emitHl = () => {
      if (hlNodes.length === 0) return;
      const blendStyle = darkMode ? '' : ' style="mix-blend-mode: multiply"';
      body.push(`  <g opacity="${HIGHLIGHTER_LAYER_MAX_ALPHA}"${blendStyle}>`);
      body.push(...hlNodes);
      body.push('  </g>');
    };
    const emitPen = () => {
      if (penNodes.length === 0) return;
      body.push(...penNodes);
    };

    if (darkMode) {
      emitHl();
      emitPen();
    } else {
      emitPen();
      emitHl();
    }
  }

  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}" width="${Math.round(vw)}" height="${Math.round(vh)}">`,
  ];
  if (defs.length > 0) {
    lines.push('  <defs>');
    lines.push(...defs);
    lines.push('  </defs>');
  }
  lines.push(...body);
  lines.push('</svg>');
  return lines.join('\n');
}

function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Failed to encode blob as data URI'));
    reader.readAsDataURL(blob);
  });
}

function rasterizeElementToDataUri(
  el: CanvasElement,
  theme: ThemeMode
): string | null {
  if (typeof document === 'undefined') return null;
  const b = el.bounds;
  const worldW = Math.max(1, b[2] - b[0]);
  const worldH = Math.max(1, b[3] - b[1]);
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(worldW * scale));
  canvas.height = Math.max(1, Math.round(worldH * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.setTransform(scale, 0, 0, scale, -b[0] * scale, -b[1] * scale);
  elementRegistry.render(ctx, el, { zoom: scale, darkMode: theme === 'dark' });
  return canvas.toDataURL('image/png');
}

export async function exportBoardSvgBlob(
  elements: readonly CanvasElement[],
  options: { theme: ThemeMode; transparentBg?: boolean }
): Promise<Blob | null> {
  const assetDataUris = new Map<string, string>();
  const rasterizedElementDataUris = new Map<string, string>();

  const imageEls = elements.filter(
    (el): el is Extract<CanvasElement, { type: 'image' }> => el.type === 'image'
  );
  await Promise.all(
    Array.from(new Set(imageEls.map((e) => e.assetId))).map(async (assetId) => {
      try {
        const rec = await getAssetRecord(assetId);
        if (rec) {
          const uri = await blobToDataUri(rec.blob);
          if (uri) assetDataUris.set(assetId, uri);
        }
      } catch {
        // Ignore broken image assets cleanly
      }
    })
  );

  for (const el of elements) {
    if (el.type === 'stamp' || el.type === 'formula') {
      try {
        const uri = rasterizeElementToDataUri(el, options.theme);
        if (uri) rasterizedElementDataUris.set(el.id, uri);
      } catch {
        // Fallback to vector/text
      }
    }
  }

  const svg = exportBoardSvgString(elements, {
    ...options,
    assetDataUris,
    rasterizedElementDataUris,
  });
  if (!svg) return null;
  return new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
}
