import katex from 'katex';
import { BoundedLRUCache, registerEngineCacheClear } from '../cache';
import { clamp, quantizeCoord, resolveThemeColor } from '../math';
import type { ElementHandler, RenderContext } from '../registry';
import type { Bounds, FormulaElement, Point2D, TransformSpec } from '../types';

const BASE_FONT_PX = 24;
const PADDING_X = 12;
const PADDING_Y = 8;

const formulaBitmapCache = new BoundedLRUCache<string, ImageBitmap>(80, (bmp) => {
  try {
    bmp.close();
  } catch {
    // Ignore
  }
});
registerEngineCacheClear(() => formulaBitmapCache.clear());

const measureCache = new Map<string, { width: number; height: number }>();
const pendingBitmaps = new Set<string>();
let formulaReadyCallback: (() => void) | null = null;
let probeEl: HTMLDivElement | null = null;
let fontsWarm = false;

export function registerFormulaReadyCallback(cb: () => void): void {
  formulaReadyCallback = cb;
}

function getProbeElement(): HTMLDivElement | null {
  if (typeof document === 'undefined') return null;
  if (!probeEl) {
    probeEl = document.createElement('div');
    probeEl.style.position = 'fixed';
    probeEl.style.left = '0';
    probeEl.style.top = '0';
    probeEl.style.opacity = '0';
    probeEl.style.pointerEvents = 'none';
    probeEl.style.zIndex = '-1';
    probeEl.style.fontSize = `${BASE_FONT_PX}px`;
    probeEl.style.lineHeight = '1.25';
    probeEl.style.whiteSpace = 'nowrap';
    probeEl.style.display = 'inline-block';
    document.body.appendChild(probeEl);
  }
  return probeEl;
}

export function measureFormulaBox(latex: string): { width: number; height: number } {
  const cached = measureCache.get(latex);
  if (cached) return cached;

  const probe = getProbeElement();
  if (!probe) {
    return { width: Math.max(80, latex.length * 10), height: 48 };
  }

  try {
    probe.innerHTML = katex.renderToString(latex, {
      displayMode: true,
      throwOnError: false,
      output: 'html',
    });
    const rect = probe.getBoundingClientRect();
    const res = {
      width: quantizeCoord(Math.max(40, Math.ceil(rect.width) + PADDING_X * 2)),
      height: quantizeCoord(Math.max(32, Math.ceil(rect.height) + PADDING_Y * 2)),
    };
    measureCache.set(latex, res);
    return res;
  } catch {
    return { width: 140, height: 48 };
  }
}

export function computeFormulaBounds(
  x: number,
  y: number,
  width: number,
  height: number
): Bounds {
  return [
    quantizeCoord(x),
    quantizeCoord(y),
    quantizeCoord(x + width),
    quantizeCoord(y + height),
  ];
}

function renderKatexDomToCanvas(
  latex: string,
  color: string,
  baseW: number,
  baseH: number
): HTMLCanvasElement | null {
  const probe = getProbeElement();
  if (!probe) return null;

  probe.innerHTML = katex.renderToString(latex, {
    displayMode: true,
    throwOnError: false,
    output: 'html',
  });

  const katexRoot = probe.querySelector('.katex') ?? probe;
  const rootRect = katexRoot.getBoundingClientRect();
  const renderW = Math.max(40, Math.ceil(Math.max(baseW, rootRect.width + PADDING_X * 2)));
  const renderH = Math.max(32, Math.ceil(Math.max(baseH, rootRect.height + PADDING_Y * 2)));
  const offsetX = (renderW - rootRect.width) / 2 - rootRect.left;
  const offsetY = (renderH - rootRect.height) / 2 - rootRect.top;

  const hiDpiScale = 3;
  const off = document.createElement('canvas');
  off.width = Math.max(1, Math.round(renderW * hiDpiScale));
  off.height = Math.max(1, Math.round(renderH * hiDpiScale));
  const ctx = off.getContext('2d');
  if (!ctx) return null;

  ctx.scale(hiDpiScale, hiDpiScale);
  ctx.fillStyle = color;

  // 1. Draw all KaTeX text runs using exact DOM Range bounding boxes & loaded KaTeX fonts
  const walker = document.createTreeWalker(katexRoot, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let node: Node | null = walker.nextNode();
  while (node) {
    const text = node.textContent;
    const parent = node.parentElement;
    if (text && text.length > 0 && parent && !parent.closest('svg')) {
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const cs = window.getComputedStyle(parent);
        ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, r.left + offsetX, r.top + r.height / 2 + offsetY);
      }
    }
    node = walker.nextNode();
  }

  // 2. Draw fraction / overline / underline / square-root horizontal rules & boxed borders
  const lines = katexRoot.querySelectorAll('.frac-line, .overline-line, .underline-line');
  for (const line of lines) {
    const r = line.getBoundingClientRect();
    if (r.width > 0) {
      ctx.fillRect(r.left + offsetX, r.top + offsetY, r.width, Math.max(1.2, r.height));
    }
  }
  const boxes = katexRoot.querySelectorAll('.fbox, .fcolorbox');
  for (const box of boxes) {
    const r = box.getBoundingClientRect();
    if (r.width > 2 && r.height > 2) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(r.left + offsetX, r.top + offsetY, r.width, r.height);
      ctx.restore();
    }
  }

  // 3. Draw pure SVG paths (square roots, tall parentheses, arrows) via Path2D — 100% untainted
  const svgs = katexRoot.querySelectorAll('svg');
  for (const svg of svgs) {
    const r = svg.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const vb = svg.viewBox?.baseVal;
    const vbW = vb && vb.width > 0 ? vb.width : r.width;
    const vbH = vb && vb.height > 0 ? vb.height : r.height;
    const vbX = vb ? vb.x : 0;
    const vbY = vb ? vb.y : 0;

    const preserve = svg.getAttribute('preserveAspectRatio') || '';
    const clipRect = svg.parentElement?.getBoundingClientRect() ?? r;

    let scaleX = r.width / vbW;
    let scaleY = r.height / vbH;
    if (preserve.includes('slice')) {
      const uniform = Math.max(scaleX, scaleY);
      scaleX = uniform;
      scaleY = uniform;
    } else if (preserve.includes('meet')) {
      const uniform = Math.min(scaleX, scaleY);
      scaleX = uniform;
      scaleY = uniform;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(
      clipRect.left + offsetX,
      clipRect.top + offsetY,
      clipRect.width,
      clipRect.height
    );
    ctx.clip();
    ctx.translate(r.left + offsetX, r.top + offsetY);
    ctx.scale(scaleX, scaleY);
    ctx.translate(-vbX, -vbY);
    const paths = svg.querySelectorAll('path');
    for (const p of paths) {
      const d = p.getAttribute('d');
      if (d) {
        ctx.fill(new Path2D(d));
      }
    }
    ctx.restore();
  }

  return off;
}

function requestFormulaBitmap(
  latex: string,
  color: string,
  baseW: number,
  baseH: number
): void {
  const key = `${latex}|${color}`;
  if (formulaBitmapCache.get(key) || pendingBitmaps.has(key)) return;
  if (typeof document === 'undefined') return;

  pendingBitmaps.add(key);

  const build = async () => {
    try {
      if (!fontsWarm && document.fonts?.ready) {
        await document.fonts.ready;
        fontsWarm = true;
        measureCache.delete(latex);
      }
      const off = renderKatexDomToCanvas(latex, color, baseW, baseH);
      if (!off) return;
      const bmp = await createImageBitmap(off);
      formulaBitmapCache.set(key, bmp);
      formulaReadyCallback?.();
    } catch {
      // Ignore transient canvas errors
    } finally {
      pendingBitmaps.delete(key);
    }
  };

  void build();
}

export const formulaElementHandler: ElementHandler<FormulaElement> = {
  type: 'formula',

  render(ctx: CanvasRenderingContext2D, element: FormulaElement, context: RenderContext): void {
    const resolvedColor = resolveThemeColor(element.color, context.darkMode);
    const key = `${element.latex}|${resolvedColor}`;
    const bmp = formulaBitmapCache.get(key);

    if (bmp) {
      ctx.save();
      ctx.drawImage(bmp, element.x, element.y, element.width, element.height);
      ctx.restore();
      return;
    }

    const base = measureFormulaBox(element.latex);
    requestFormulaBitmap(element.latex, resolvedColor, base.width, base.height);

    // Synchronously rasterize KaTeX HTMLCanvasElement so initial paint & exports never show raw LaTeX
    const syncCanvas = renderKatexDomToCanvas(element.latex, resolvedColor, base.width, base.height);
    if (syncCanvas) {
      ctx.save();
      ctx.drawImage(syncCanvas, element.x, element.y, element.width, element.height);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.fillStyle = resolvedColor;
    ctx.font = `${Math.max(12, Math.round(16 * element.scale))}px "Cambria Math", serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText(
      element.latex,
      element.x + 8,
      element.y + element.height / 2,
      Math.max(20, element.width - 16)
    );
    ctx.restore();
  },

  getBounds(element: FormulaElement): Bounds {
    return element.bounds;
  },

  hitTest(element: FormulaElement, worldPoint: Point2D, threshold: number): boolean {
    const [px, py] = worldPoint;
    return (
      px >= element.x - threshold &&
      px <= element.x + element.width + threshold &&
      py >= element.y - threshold &&
      py <= element.y + element.height + threshold
    );
  },

  transform(element: FormulaElement, spec: TransformSpec): FormulaElement {
    const uniformScale = Math.max(Math.abs(spec.scaleX), Math.abs(spec.scaleY));
    const aspect = element.width / Math.max(1, element.height);
    const nw = quantizeCoord(Math.max(36, element.width * uniformScale));
    const nh = quantizeCoord(Math.max(24, nw / Math.max(0.1, aspect)));
    const appliedScaleX = element.width > 0 ? nw / element.width : 1;
    const appliedScaleY = element.height > 0 ? nh / element.height : 1;
    const nx =
      element.x < spec.originX
        ? quantizeCoord(spec.originX - (spec.originX - element.x) * appliedScaleX + spec.dx)
        : quantizeCoord(spec.originX + (element.x - spec.originX) * appliedScaleX + spec.dx);
    const ny =
      element.y < spec.originY
        ? quantizeCoord(spec.originY - (spec.originY - element.y) * appliedScaleY + spec.dy)
        : quantizeCoord(spec.originY + (element.y - spec.originY) * appliedScaleY + spec.dy);
    const base = measureFormulaBox(element.latex);
    const nextScale = Math.round((nw / Math.max(1, base.width)) * 100) / 100;

    return {
      ...element,
      x: nx,
      y: ny,
      width: nw,
      height: nh,
      scale: clamp(nextScale, 0.3, 8),
      bounds: computeFormulaBounds(nx, ny, nw, nh),
    };
  },

  serialize(element: FormulaElement): Record<string, unknown> {
    return {
      id: element.id,
      type: element.type,
      lx: element.latex,
      x: quantizeCoord(element.x),
      y: quantizeCoord(element.y),
      sc: Math.round(element.scale * 100) / 100,
      w: quantizeCoord(element.width),
      h: quantizeCoord(element.height),
      c: element.color,
      ...(element.locked ? { l: 1 } : {}),
    };
  },

  deserialize(raw: Record<string, unknown>): FormulaElement {
    const latex = typeof raw.lx === 'string' ? raw.lx : 'x^2';
    const measured = measureFormulaBox(latex);
    const scale =
      typeof raw.sc === 'number' && Number.isFinite(raw.sc) ? clamp(raw.sc, 0.3, 8) : 1;
    const width = quantizeCoord(
      typeof raw.w === 'number' && Number.isFinite(raw.w)
        ? Math.max(24, raw.w)
        : measured.width * scale
    );
    const height = quantizeCoord(
      typeof raw.h === 'number' && Number.isFinite(raw.h)
        ? Math.max(20, raw.h)
        : measured.height * scale
    );
    const x = quantizeCoord(typeof raw.x === 'number' ? raw.x : 0);
    const y = quantizeCoord(typeof raw.y === 'number' ? raw.y : 0);
    const color = typeof raw.c === 'string' ? raw.c : '#111827';
    const locked = Boolean(raw.l);

    return {
      id: typeof raw.id === 'string' ? raw.id : '',
      type: 'formula',
      latex,
      x,
      y,
      width,
      height,
      scale,
      color,
      ...(locked ? { locked: true } : {}),
      bounds: computeFormulaBounds(x, y, width, height),
    };
  },
};
