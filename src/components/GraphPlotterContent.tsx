import { useEffect, useRef, useState } from 'react';
import { Plus, PlusCircle, Trash2 } from 'lucide-react';
import {
  compileMathExpression,
  GRAPH_CURVE_COLORS,
  renderGraphPlot,
  type GraphCurveSpec,
} from '../engine';
import { useTranslation } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';
import { processSuperscriptInputChange } from '../utils/mathFormat';

interface CurveRow extends GraphCurveSpec {
  id: string;
}

export function GraphPlotterContent() {
  const { t } = useTranslation();
  const theme = useWhiteboardStore((s) => s.theme);
  const insertGraphToBoard = useWhiteboardStore((s) => s.insertGraphToBoard);
  const darkMode = theme === 'dark';

  const [curves, setCurves] = useState<CurveRow[]>([
    { id: 'c1', expr: 'sin(x) * exp(-0.2*x)', color: GRAPH_CURVE_COLORS[0] },
    { id: 'c2', expr: '0.2x² - 2', color: GRAPH_CURVE_COLORS[1] },
  ]);
  const [supCurveId, setSupCurveId] = useState<string | null>(null);
  const [xMinStr, setXMinStr] = useState('-10');
  const [xMaxStr, setXMaxStr] = useState('10');
  const [yMinStr, setYMinStr] = useState('-5');
  const [yMaxStr, setYMaxStr] = useState('5');

  const previewRef = useRef<HTMLCanvasElement | null>(null);

  const parsedXMin = Number(xMinStr);
  const parsedXMax = Number(xMaxStr);
  const parsedYMin = Number(yMinStr);
  const parsedYMax = Number(yMaxStr);

  const domain: [number, number] =
    Number.isFinite(parsedXMin) && Number.isFinite(parsedXMax) && parsedXMin < parsedXMax
      ? [parsedXMin, parsedXMax]
      : [-10, 10];
  const range: [number, number] =
    Number.isFinite(parsedYMin) && Number.isFinite(parsedYMax) && parsedYMin < parsedYMax
      ? [parsedYMin, parsedYMax]
      : [-5, 5];

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = 320;
    const h = 150;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    renderGraphPlot(ctx, 2, 2, w - 4, h - 4, curves, domain, range, darkMode);
  }, [curves, domain, range, darkMode]);

  const inputClass = `h-8 rounded-lg border px-2 text-xs outline-none focus:ring-2 focus:ring-blue-500/40 ${
    darkMode
      ? 'border-zinc-700 bg-zinc-800/80 text-zinc-100 placeholder:text-zinc-500'
      : 'border-zinc-200 bg-white text-zinc-800 placeholder:text-zinc-400'
  }`;

  const hasValidCurve = curves.some(
    (c) => c.expr.trim().length > 0 && compileMathExpression(c.expr, ['x']).ok
  );

  return (
    <div className="space-y-2.5">
      {/* Live Canvas Preview */}
      <div className="flex justify-center">
        <canvas
          ref={previewRef}
          style={{ width: 320, height: 150 }}
          className="max-w-full rounded-xl"
        />
      </div>

      {/* Curves List */}
      <div className="space-y-1.5">
        {curves.map((curve) => {
          const valid = !curve.expr.trim() || compileMathExpression(curve.expr, ['x']).ok;
          const isSup = supCurveId === curve.id;
          return (
            <div key={curve.id} dir="ltr" className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Cycle curve color"
                onClick={() => {
                  const nextColor =
                    GRAPH_CURVE_COLORS[
                      (GRAPH_CURVE_COLORS.indexOf(
                        curve.color as (typeof GRAPH_CURVE_COLORS)[number]
                      ) +
                        1) %
                        GRAPH_CURVE_COLORS.length
                    ];
                  setCurves((prev) =>
                    prev.map((c) => (c.id === curve.id ? { ...c, color: nextColor } : c))
                  );
                }}
                className="h-5 w-5 shrink-0 cursor-pointer rounded-full border border-black/15 transition-transform hover:scale-110"
                style={{ backgroundColor: curve.color }}
              />
              <span className="text-[11px] font-semibold opacity-70">y =</span>
              <input
                type="text"
                dir="ltr"
                value={curve.expr}
                placeholder={t.graphPlotter.placeholder}
                onChange={(e) => {
                  const el = e.target;
                  const processed = processSuperscriptInputChange({
                    prevValue: curve.expr,
                    nextValue: el.value,
                    selectionStart: el.selectionStart,
                    supMode: isSup,
                  });
                  setSupCurveId(processed.nextSupMode ? curve.id : null);
                  setCurves((prev) =>
                    prev.map((c) => (c.id === curve.id ? { ...c, expr: processed.value } : c))
                  );
                  if (processed.nextCursor !== null) {
                    const posCursor = processed.nextCursor;
                    requestAnimationFrame(() => el.setSelectionRange(posCursor, posCursor));
                  }
                }}
                className={`${inputClass} flex-1 ${!valid ? 'border-red-500/70' : ''}`}
              />
              <button
                type="button"
                title="Exponent (xʸ)"
                aria-pressed={isSup}
                onClick={() => setSupCurveId((curr) => (curr === curve.id ? null : curve.id))}
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-semibold transition-colors ${
                  isSup
                    ? 'bg-blue-600 text-white'
                    : darkMode
                      ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                      : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                }`}
              >
                xʸ
              </button>
              {curves.length > 1 && (
                <button
                  type="button"
                  aria-label="Remove curve"
                  onClick={() => {
                    if (supCurveId === curve.id) setSupCurveId(null);
                    setCurves((prev) => prev.filter((c) => c.id !== curve.id));
                  }}
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                    darkMode
                      ? 'text-zinc-400 hover:bg-zinc-800 hover:text-red-400'
                      : 'text-zinc-400 hover:bg-zinc-100 hover:text-red-600'
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}

        {curves.length < 5 && (
          <button
            type="button"
            onClick={() =>
              setCurves((prev) => [
                ...prev,
                {
                  id: `c${Date.now().toString(36)}${prev.length}`,
                  expr: '',
                  color: GRAPH_CURVE_COLORS[prev.length % GRAPH_CURVE_COLORS.length],
                },
              ])
            }
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
              darkMode
                ? 'text-blue-400 hover:bg-zinc-800'
                : 'text-blue-600 hover:bg-zinc-100'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t.graphPlotter.addCurve}</span>
          </button>
        )}
      </div>

      {/* Domain & Range */}
      <div className="grid grid-cols-4 gap-1.5">
        <label className="space-y-0.5">
          <span className="block text-[10px] opacity-65">{t.graphPlotter.xMin}</span>
          <input
            type="number"
            value={xMinStr}
            onChange={(e) => setXMinStr(e.target.value)}
            className={`${inputClass} w-full`}
          />
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] opacity-65">{t.graphPlotter.xMax}</span>
          <input
            type="number"
            value={xMaxStr}
            onChange={(e) => setXMaxStr(e.target.value)}
            className={`${inputClass} w-full`}
          />
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] opacity-65">{t.graphPlotter.yMin}</span>
          <input
            type="number"
            value={yMinStr}
            onChange={(e) => setYMinStr(e.target.value)}
            className={`${inputClass} w-full`}
          />
        </label>
        <label className="space-y-0.5">
          <span className="block text-[10px] opacity-65">{t.graphPlotter.yMax}</span>
          <input
            type="number"
            value={yMaxStr}
            onChange={(e) => setYMaxStr(e.target.value)}
            className={`${inputClass} w-full`}
          />
        </label>
      </div>

      {/* Insert to Board */}
      <button
        type="button"
        disabled={!hasValidCurve}
        onClick={() =>
          insertGraphToBoard(
            curves.map(({ expr, color }) => ({ expr, color })),
            domain,
            range
          )
        }
        className={`flex h-9 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors ${
          !hasValidCurve
            ? 'cursor-not-allowed opacity-40'
            : 'bg-blue-600 text-white hover:bg-blue-700'
        }`}
      >
        <PlusCircle className="h-4 w-4" />
        <span>{t.graphPlotter.insertToBoard}</span>
      </button>
    </div>
  );
}
