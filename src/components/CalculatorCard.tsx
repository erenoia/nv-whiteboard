import { useEffect, useRef, useState } from 'react';
import { CornerDownLeft, Delete, GripHorizontal, PlusCircle, X } from 'lucide-react';
import {
  clamp,
  evaluateMathExpression,
  type AngleMode,
} from '../engine';
import { useTranslation } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';
import {
  convertRawExponentsToSuperscripts,
  mapCharInSuperscriptMode,
  processSuperscriptInputChange,
} from '../utils/mathFormat';

interface HistoryEntry {
  expr: string;
  result: string;
}

interface CalculatorCardProps {
  viewportWidth: number;
  viewportHeight: number;
}

export function CalculatorCard({ viewportWidth, viewportHeight }: CalculatorCardProps) {
  const { t } = useTranslation();
  const calculatorOpen = useWhiteboardStore((s) => s.calculatorOpen);
  const setCalculatorOpen = useWhiteboardStore((s) => s.setCalculatorOpen);
  const insertCalculatorText = useWhiteboardStore((s) => s.insertCalculatorText);
  const theme = useWhiteboardStore((s) => s.theme);

  const darkMode = theme === 'dark';
  const cardWidth = Math.min(308, Math.max(264, viewportWidth - 24));
  const cardHeightEstimate = 430;

  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: Math.max(12, (viewportWidth || 1024) - cardWidth - 20),
    y: 72,
  }));
  const [angleMode, setAngleMode] = useState<AngleMode>('deg');
  const [expr, setExpr] = useState('');
  const [displayResult, setDisplayResult] = useState('0');
  const [hasError, setHasError] = useState(false);
  const [supMode, setSupMode] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startPtrX: number;
    startPtrY: number;
    startX: number;
    startY: number;
  } | null>(null);

  // Keep card clamped inside viewport safe areas on resize
  useEffect(() => {
    setPos((prev) => ({
      x: clamp(prev.x, 12, Math.max(12, viewportWidth - cardWidth - 12)),
      y: clamp(prev.y, 58, Math.max(58, viewportHeight - cardHeightEstimate - 16)),
    }));
  }, [viewportWidth, viewportHeight, cardWidth]);

  if (!calculatorOpen) return null;

  const evaluateCurrent = (commitHistory: boolean): string | null => {
    const trimmed = expr.trim();
    if (!trimmed) {
      setDisplayResult('0');
      setHasError(false);
      return '0';
    }
    const res = evaluateMathExpression(trimmed, angleMode);
    if (res.ok) {
      setDisplayResult(res.formatted);
      setHasError(false);
      if (commitHistory) {
        setSupMode(false);
        const prettyExpr = convertRawExponentsToSuperscripts(trimmed);
        setHistory((prev) => {
          const next = [{ expr: prettyExpr, result: res.formatted }, ...prev];
          return next.slice(0, 5);
        });
      }
      return res.formatted;
    }
    setDisplayResult(res.error);
    setHasError(true);
    return null;
  };

  const appendToken = (token: string) => {
    let nextSup = supMode;
    setExpr((prev) => {
      let next: string;
      if (nextSup) {
        if (token.length === 1) {
          const mapped = mapCharInSuperscriptMode(token, prev);
          next = prev + mapped.inserted;
          nextSup = mapped.stayInSupMode;
        } else {
          next = prev + token;
          nextSup = false;
        }
      } else {
        next = prev + token;
      }
      setSupMode(nextSup);
      const res = evaluateMathExpression(next, angleMode);
      if (res.ok) {
        setDisplayResult(res.formatted);
        setHasError(false);
      }
      return next;
    });
  };

  const applySquare = () => {
    setSupMode(false);
    setExpr((prev) => {
      const base = prev.trim() || displayResult;
      const isSimpleBase =
        /^[\d.πe⁰¹²³⁴⁵⁶⁷⁸⁹]+$/.test(base) ||
        (base.startsWith('(') && base.endsWith(')'));
      const next = isSimpleBase ? `${base}²` : `(${base})²`;
      const res = evaluateMathExpression(next, angleMode);
      if (res.ok) {
        setDisplayResult(res.formatted);
        setHasError(false);
      }
      return next;
    });
  };

  const applyUnaryWrapper = (prefix: string, suffix: string) => {
    setSupMode(false);
    setExpr((prev) => {
      const base = prev.trim() || displayResult;
      const next = `${prefix}${base}${suffix}`;
      const res = evaluateMathExpression(next, angleMode);
      if (res.ok) {
        setDisplayResult(res.formatted);
        setHasError(false);
      }
      return next;
    });
  };

  const handleClear = () => {
    setExpr('');
    setSupMode(false);
    setDisplayResult('0');
    setHasError(false);
  };

  const handleBackspace = () => {
    setExpr((prev) => {
      const next = prev.slice(0, -1);
      if (!next.trim()) {
        setDisplayResult('0');
        setHasError(false);
        setSupMode(false);
      } else {
        const res = evaluateMathExpression(next, angleMode);
        if (res.ok) {
          setDisplayResult(res.formatted);
          setHasError(false);
        }
      }
      return next;
    });
  };

  const handleInsertToBoard = () => {
    const trimmed = convertRawExponentsToSuperscripts(expr.trim());
    if (!trimmed) {
      insertCalculatorText(displayResult);
      return;
    }
    const res = evaluateMathExpression(trimmed, angleMode);
    if (!res.ok) return;
    const isPlainNum = /^-?\d+(\.\d+)?$/.test(trimmed);
    const textToInsert = isPlainNum ? res.formatted : `${trimmed} = ${res.formatted}`;
    insertCalculatorText(textToInsert);
  };

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startPtrX: e.clientX,
      startPtrY: e.clientY,
      startX: pos.x,
      startY: pos.y,
    };
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - dragRef.current.startPtrX;
    const dy = e.clientY - dragRef.current.startPtrY;
    setPos({
      x: clamp(dragRef.current.startX + dx, 12, Math.max(12, viewportWidth - cardWidth - 12)),
      y: clamp(
        dragRef.current.startY + dy,
        58,
        Math.max(58, viewportHeight - cardHeightEstimate - 16)
      ),
    });
  };

  const handleHeaderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    e.stopPropagation();
    dragRef.current = null;
  };

  const keyBtn = `flex h-8 items-center justify-center rounded-lg text-xs font-medium transition-colors active:scale-95 ${
    darkMode
      ? 'bg-zinc-800/80 text-zinc-100 hover:bg-zinc-700'
      : 'bg-zinc-100/90 text-zinc-800 hover:bg-zinc-200/80'
  }`;
  const fnBtn = `flex h-7 items-center justify-center rounded-md text-[11px] font-medium transition-colors active:scale-95 ${
    darkMode
      ? 'bg-zinc-800/50 text-zinc-300 hover:bg-zinc-700/80'
      : 'bg-zinc-100/70 text-zinc-600 hover:bg-zinc-200/70'
  }`;

  return (
    <div
      style={{ left: pos.x, top: pos.y, width: cardWidth, touchAction: 'none' }}
      onPointerDown={(e) => e.stopPropagation()}
      className={`pointer-events-auto fixed z-30 flex flex-col rounded-2xl border shadow-2xl backdrop-blur-xl select-none ${
        darkMode
          ? 'border-zinc-700/80 bg-zinc-900/90 text-zinc-100'
          : 'border-zinc-200/90 bg-white/90 text-zinc-800'
      }`}
    >
      {/* Draggable Header */}
      <div
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerUp}
        onPointerCancel={handleHeaderPointerUp}
        className={`flex cursor-grab items-center justify-between border-b px-3 py-2 active:cursor-grabbing ${
          darkMode ? 'border-zinc-800' : 'border-zinc-200/80'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <GripHorizontal className="h-3.5 w-3.5 opacity-50" />
          <span className="text-xs font-semibold">{t.calculator.title}</span>
        </div>

        <div className="flex items-center gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => {
              const nextMode = angleMode === 'deg' ? 'rad' : 'deg';
              setAngleMode(nextMode);
              if (expr.trim()) {
                const res = evaluateMathExpression(expr, nextMode);
                if (res.ok) {
                  setDisplayResult(res.formatted);
                  setHasError(false);
                }
              }
            }}
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide transition-colors ${
              darkMode
                ? 'bg-blue-500/20 text-blue-300 hover:bg-blue-500/30'
                : 'bg-blue-50 text-blue-600 hover:bg-blue-100'
            }`}
          >
            {angleMode === 'deg' ? t.calculator.deg : t.calculator.rad}
          </button>

          <button
            type="button"
            aria-label="Close calculator"
            onClick={() => setCalculatorOpen(false)}
            className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
              darkMode
                ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white'
                : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
            }`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Display & History */}
      <div className="space-y-1.5 px-3 pt-2.5 pb-2">
        {history.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {history.map((item, idx) => (
              <button
                key={`${item.expr}-${idx}`}
                type="button"
                onClick={() => {
                  setExpr(item.expr);
                  setSupMode(false);
                  setDisplayResult(item.result);
                  setHasError(false);
                }}
                className={`max-w-full truncate rounded-md px-1.5 py-0.5 text-[10px] tabular-nums transition-colors ${
                  darkMode
                    ? 'bg-zinc-800/80 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200'
                    : 'bg-zinc-100 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-800'
                }`}
              >
                {item.expr} = {item.result}
              </button>
            ))}
          </div>
        )}

        <div className="relative">
          {supMode && (
            <span
              className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 rounded bg-blue-600 px-1 py-0.5 text-[9px] font-bold text-white"
              title="Exponent mode"
            >
              xʸ
            </span>
          )}
          <input
            ref={inputRef}
            type="text"
            value={expr}
            placeholder={t.calculator.placeholder}
            onChange={(e) => {
              const el = e.target;
              const processed = processSuperscriptInputChange({
                prevValue: expr,
                nextValue: el.value,
                selectionStart: el.selectionStart,
                supMode,
              });
              const next = processed.value;
              setExpr(next);
              setSupMode(processed.nextSupMode);
              if (processed.nextCursor !== null) {
                const posCursor = processed.nextCursor;
                requestAnimationFrame(() => {
                  inputRef.current?.setSelectionRange(posCursor, posCursor);
                });
              }
              if (!next.trim()) {
                setDisplayResult('0');
                setHasError(false);
              } else {
                const res = evaluateMathExpression(next, angleMode);
                if (res.ok) {
                  setDisplayResult(res.formatted);
                  setHasError(false);
                }
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                evaluateCurrent(true);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setCalculatorOpen(false);
              }
            }}
            className={`w-full rounded-xl border py-1.5 pr-2.5 ${supMode ? 'pl-8' : 'pl-2.5'} text-right text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/40 ${
              darkMode
                ? 'border-zinc-700/80 bg-zinc-950/60 text-zinc-100 placeholder:text-zinc-500'
                : 'border-zinc-200 bg-zinc-50/90 text-zinc-800 placeholder:text-zinc-400'
            }`}
          />
        </div>

        <div
          className={`truncate text-right text-lg font-bold tabular-nums ${
            hasError ? 'text-red-500' : darkMode ? 'text-white' : 'text-zinc-900'
          }`}
        >
          {displayResult}
        </div>
      </div>

      {/* Scientific Functions */}
      <div className="grid grid-cols-5 gap-1 px-3 pb-1.5">
        <button type="button" onClick={() => appendToken('sin(')} className={fnBtn}>
          sin
        </button>
        <button type="button" onClick={() => appendToken('cos(')} className={fnBtn}>
          cos
        </button>
        <button type="button" onClick={() => appendToken('tan(')} className={fnBtn}>
          tan
        </button>
        <button type="button" onClick={() => appendToken('ln(')} className={fnBtn}>
          ln
        </button>
        <button type="button" onClick={() => appendToken('log(')} className={fnBtn}>
          log
        </button>

        <button type="button" onClick={() => appendToken('asin(')} className={fnBtn}>
          sin⁻¹
        </button>
        <button type="button" onClick={() => appendToken('acos(')} className={fnBtn}>
          cos⁻¹
        </button>
        <button type="button" onClick={() => appendToken('atan(')} className={fnBtn}>
          tan⁻¹
        </button>
        <button type="button" onClick={() => appendToken('√(')} className={fnBtn}>
          √
        </button>
        <button type="button" onClick={applySquare} className={fnBtn}>
          x²
        </button>

        <button type="button" onClick={() => applyUnaryWrapper('1/(', ')')} className={fnBtn}>
          1/x
        </button>
        <button type="button" onClick={() => appendToken('abs(')} className={fnBtn}>
          |x|
        </button>
        <button type="button" onClick={() => appendToken('!')} className={fnBtn}>
          n!
        </button>
        <button type="button" onClick={() => appendToken('π')} className={fnBtn}>
          π
        </button>
        <button type="button" onClick={() => appendToken('e')} className={fnBtn}>
          e
        </button>
      </div>

      {/* Main Numeric Keypad */}
      <div className="grid grid-cols-4 gap-1 px-3 pb-2.5">
        <button
          type="button"
          onClick={handleClear}
          className={`flex h-8 items-center justify-center rounded-lg text-xs font-semibold ${
            darkMode
              ? 'bg-red-500/20 text-red-300 hover:bg-red-500/30'
              : 'bg-red-50 text-red-600 hover:bg-red-100'
          }`}
        >
          C
        </button>
        <button type="button" onClick={() => appendToken('(')} className={keyBtn}>
          (
        </button>
        <button type="button" onClick={() => appendToken(')')} className={keyBtn}>
          )
        </button>
        <button type="button" onClick={handleBackspace} className={keyBtn} aria-label="Backspace">
          <Delete className="h-3.5 w-3.5" />
        </button>

        <button type="button" onClick={() => appendToken('7')} className={keyBtn}>
          7
        </button>
        <button type="button" onClick={() => appendToken('8')} className={keyBtn}>
          8
        </button>
        <button type="button" onClick={() => appendToken('9')} className={keyBtn}>
          9
        </button>
        <button type="button" onClick={() => appendToken('÷')} className={keyBtn}>
          ÷
        </button>

        <button type="button" onClick={() => appendToken('4')} className={keyBtn}>
          4
        </button>
        <button type="button" onClick={() => appendToken('5')} className={keyBtn}>
          5
        </button>
        <button type="button" onClick={() => appendToken('6')} className={keyBtn}>
          6
        </button>
        <button type="button" onClick={() => appendToken('×')} className={keyBtn}>
          ×
        </button>

        <button type="button" onClick={() => appendToken('1')} className={keyBtn}>
          1
        </button>
        <button type="button" onClick={() => appendToken('2')} className={keyBtn}>
          2
        </button>
        <button type="button" onClick={() => appendToken('3')} className={keyBtn}>
          3
        </button>
        <button type="button" onClick={() => appendToken('-')} className={keyBtn}>
          −
        </button>

        <button type="button" onClick={() => appendToken('0')} className={keyBtn}>
          0
        </button>
        <button type="button" onClick={() => appendToken('.')} className={keyBtn}>
          .
        </button>
        <button
          type="button"
          onClick={() => {
            if (!expr.trim() && displayResult !== '0') {
              setExpr(displayResult);
            }
            setSupMode((s) => !s);
            inputRef.current?.focus();
          }}
          aria-pressed={supMode}
          title="Exponent (xʸ)"
          className={`flex h-8 items-center justify-center rounded-lg text-xs font-semibold transition-colors active:scale-95 ${
            supMode
              ? 'bg-blue-600 text-white shadow-xs'
              : darkMode
                ? 'bg-zinc-800/80 text-zinc-100 hover:bg-zinc-700'
                : 'bg-zinc-100/90 text-zinc-800 hover:bg-zinc-200/80'
          }`}
        >
          xʸ
        </button>
        <button type="button" onClick={() => appendToken('+')} className={keyBtn}>
          +
        </button>

        <button type="button" onClick={() => appendToken('%')} className={keyBtn}>
          %
        </button>
        <button
          type="button"
          aria-label="Evaluate"
          onClick={() => evaluateCurrent(true)}
          className="col-span-1 flex h-8 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold text-white transition-colors hover:bg-blue-700 active:scale-95"
        >
          <CornerDownLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleInsertToBoard}
          disabled={hasError}
          className={`col-span-2 flex h-8 items-center justify-center gap-1 rounded-lg text-[11px] font-semibold transition-colors ${
            hasError
              ? 'cursor-not-allowed opacity-40'
              : darkMode
                ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
          }`}
        >
          <PlusCircle className="h-3.5 w-3.5" />
          <span>{t.calculator.insertToBoard}</span>
        </button>
      </div>
    </div>
  );
}
