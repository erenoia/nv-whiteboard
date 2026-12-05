import { useEffect, useMemo, useRef } from 'react';
import { RotateCw, X } from 'lucide-react';
import {
  clamp,
  getDisplayRulerAngle,
  getRulerLengthPx,
  isAtMagneticAngle,
  normalizeAngle360,
  RULER_HEIGHT_PX,
  snapRulerAngleMagnetic,
} from '../engine';
import { useTranslation } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';

interface RulerOverlayProps {
  viewportWidth: number;
  viewportHeight: number;
}

type DragMode = 'idle' | 'move' | 'rotate-handle' | 'two-finger';

function shortestAngleDiffDeg(nextDeg: number, prevDeg: number): number {
  let diff = (nextDeg - prevDeg) % 360;
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return diff;
}

export function RulerOverlay({ viewportWidth, viewportHeight }: RulerOverlayProps) {
  const { t } = useTranslation();
  const ruler = useWhiteboardStore((s) => s.ruler);
  const theme = useWhiteboardStore((s) => s.theme);
  const updateRuler = useWhiteboardStore((s) => s.updateRuler);
  const setRulerVisible = useWhiteboardStore((s) => s.setRulerVisible);

  const rulerRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef<DragMode>('idle');
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const moveStartRef = useRef<{ ptrX: number; ptrY: number; cx: number; cy: number }>({
    ptrX: 0,
    ptrY: 0,
    cx: 0,
    cy: 0,
  });
  const handleStartRef = useRef<{ ptrAngle: number; rulerAngle: number }>({
    ptrAngle: 0,
    rulerAngle: 0,
  });
  const twoFingerPrevRef = useRef<{
    midX: number;
    midY: number;
    angleDeg: number;
    rawRulerAngle: number;
  } | null>(null);

  const darkMode = theme === 'dark';
  const lengthPx = getRulerLengthPx(viewportWidth || 1024);
  const cx = clamp(
    ruler.cx ?? (viewportWidth || 1024) / 2,
    40,
    Math.max(40, (viewportWidth || 1024) - 40)
  );
  const cy = clamp(
    ruler.cy ?? (viewportHeight || 768) / 2,
    40,
    Math.max(40, (viewportHeight || 768) - 40)
  );

  // Non-passive wheel listener for smooth 1° (or 15° with Shift) rotation over the ruler
  useEffect(() => {
    const el = rulerRef.current;
    if (!el || !ruler.visible) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const dir = Math.sign(e.deltaY || e.deltaX);
      if (dir === 0) return;

      const current = useWhiteboardStore.getState().ruler.angleDeg;
      let nextAngle: number;
      if (e.shiftKey) {
        const snapped15 = Math.round(current / 15) * 15;
        nextAngle = normalizeAngle360(snapped15 + dir * 15);
      } else {
        nextAngle = normalizeAngle360(Math.round(current) + dir);
      }
      updateRuler({ angleDeg: nextAngle });
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [ruler.visible, updateRuler]);

  // Precompute crisp metric/unit tick geometry
  const ticks = useMemo(() => {
    const step = 10;
    const margin = 18;
    const usable = lengthPx - margin * 2;
    const count = Math.floor(usable / step);
    const items: { x: number; height: number; major: boolean; label?: number }[] = [];
    for (let i = 0; i <= count; i++) {
      const x = margin + i * step;
      const isMajor = i % 5 === 0;
      const isMedium = !isMajor && i % 2 === 0;
      const height = isMajor ? 15 : isMedium ? 10 : 6;
      items.push({
        x,
        height,
        major: isMajor,
        label: isMajor ? i / 5 : undefined,
      });
    }
    return items;
  }, [lengthPx]);

  if (!ruler.visible) return null;

  const displayAngle = getDisplayRulerAngle(ruler.angleDeg);
  const isMagnetic = isAtMagneticAngle(ruler.angleDeg);

  const getTwoFingerMetrics = () => {
    const pts = Array.from(pointersRef.current.values());
    if (pts.length < 2) return null;
    const [a, b] = pts;
    return {
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
      angleDeg: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
    };
  };

  const handleBodyPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const el = rulerRef.current;
    if (!el) return;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }

    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size >= 2) {
      const metrics = getTwoFingerMetrics();
      if (metrics) {
        modeRef.current = 'two-finger';
        twoFingerPrevRef.current = {
          ...metrics,
          rawRulerAngle: useWhiteboardStore.getState().ruler.angleDeg,
        };
      }
      return;
    }

    modeRef.current = 'move';
    moveStartRef.current = {
      ptrX: e.clientX,
      ptrY: e.clientY,
      cx,
      cy,
    };
  };

  const handleRotateHandlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const el = rulerRef.current;
    if (!el) return;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const containerRect = el.parentElement?.getBoundingClientRect();
    const originX = (containerRect?.left ?? 0) + cx;
    const originY = (containerRect?.top ?? 0) + cy;
    const ptrAngle = (Math.atan2(e.clientY - originY, e.clientX - originX) * 180) / Math.PI;

    modeRef.current = 'rotate-handle';
    handleStartRef.current = {
      ptrAngle,
      rulerAngle: useWhiteboardStore.getState().ruler.angleDeg,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    e.stopPropagation();

    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (modeRef.current === 'two-finger' && pointersRef.current.size >= 2) {
      const next = getTwoFingerMetrics();
      const prev = twoFingerPrevRef.current;
      if (next && prev) {
        const dx = next.midX - prev.midX;
        const dy = next.midY - prev.midY;
        const deltaAngle = shortestAngleDiffDeg(next.angleDeg, prev.angleDeg);
        const rawAngle = prev.rawRulerAngle + deltaAngle;
        const { angleDeg } = snapRulerAngleMagnetic(rawAngle);

        const currRuler = useWhiteboardStore.getState().ruler;
        const nextCx = clamp(
          (currRuler.cx ?? cx) + dx,
          40,
          Math.max(40, viewportWidth - 40)
        );
        const nextCy = clamp(
          (currRuler.cy ?? cy) + dy,
          40,
          Math.max(40, viewportHeight - 40)
        );
        updateRuler({ cx: nextCx, cy: nextCy, angleDeg });
        twoFingerPrevRef.current = {
          midX: next.midX,
          midY: next.midY,
          angleDeg: next.angleDeg,
          rawRulerAngle: rawAngle,
        };
      }
      return;
    }

    if (modeRef.current === 'rotate-handle') {
      const el = rulerRef.current;
      const containerRect = el?.parentElement?.getBoundingClientRect();
      const originX = (containerRect?.left ?? 0) + cx;
      const originY = (containerRect?.top ?? 0) + cy;
      const currPtrAngle =
        (Math.atan2(e.clientY - originY, e.clientX - originX) * 180) / Math.PI;
      const delta = shortestAngleDiffDeg(currPtrAngle, handleStartRef.current.ptrAngle);
      const { angleDeg } = snapRulerAngleMagnetic(handleStartRef.current.rulerAngle + delta);
      updateRuler({ angleDeg });
      return;
    }

    if (modeRef.current === 'move') {
      const dx = e.clientX - moveStartRef.current.ptrX;
      const dy = e.clientY - moveStartRef.current.ptrY;
      updateRuler({
        cx: clamp(moveStartRef.current.cx + dx, 40, Math.max(40, viewportWidth - 40)),
        cy: clamp(moveStartRef.current.cy + dy, 40, Math.max(40, viewportHeight - 40)),
      });
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    e.stopPropagation();
    pointersRef.current.delete(e.pointerId);

    const el = rulerRef.current;
    if (el) {
      try {
        if (el.hasPointerCapture(e.pointerId)) {
          el.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    }

    if (pointersRef.current.size === 1) {
      const remaining = Array.from(pointersRef.current.values())[0];
      const currRuler = useWhiteboardStore.getState().ruler;
      modeRef.current = 'move';
      twoFingerPrevRef.current = null;
      moveStartRef.current = {
        ptrX: remaining.x,
        ptrY: remaining.y,
        cx: currRuler.cx ?? cx,
        cy: currRuler.cy ?? cy,
      };
      return;
    }

    if (pointersRef.current.size === 0) {
      modeRef.current = 'idle';
      twoFingerPrevRef.current = null;
    }
  };

  const tickStroke = darkMode ? 'rgba(228, 228, 231, 0.72)' : 'rgba(63, 63, 70, 0.72)';
  const minorStroke = darkMode ? 'rgba(161, 161, 170, 0.5)' : 'rgba(113, 113, 122, 0.5)';

  return (
    <div
      ref={rulerRef}
      role="region"
      aria-label={t.pinnableTools.ruler}
      title={t.ruler.rotateHint}
      style={{
        left: cx,
        top: cy,
        width: lengthPx,
        height: RULER_HEIGHT_PX,
        transform: `translate(-50%, -50%) rotate(${ruler.angleDeg}deg)`,
        touchAction: 'none',
      }}
      onPointerDown={handleBodyPointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onContextMenu={(e) => e.preventDefault()}
      className={`pointer-events-auto absolute z-20 flex cursor-grab items-center justify-center rounded-lg border shadow-lg backdrop-blur-md select-none active:cursor-grabbing ${
        darkMode
          ? 'border-zinc-500/60 bg-zinc-900/72 text-zinc-100'
          : 'border-zinc-400/70 bg-white/75 text-zinc-800'
      }`}
    >
      {/* Metric / Unit Ticks along both long edges */}
      <svg
        width={lengthPx}
        height={RULER_HEIGHT_PX}
        viewBox={`0 0 ${lengthPx} ${RULER_HEIGHT_PX}`}
        className="pointer-events-none absolute inset-0"
      >
        {ticks.map((tick, idx) => (
          <g key={idx}>
            <line
              x1={tick.x}
              y1={0}
              x2={tick.x}
              y2={tick.height}
              stroke={tick.major ? tickStroke : minorStroke}
              strokeWidth={tick.major ? 1.4 : 1}
            />
            <line
              x1={tick.x}
              y1={RULER_HEIGHT_PX}
              x2={tick.x}
              y2={RULER_HEIGHT_PX - tick.height}
              stroke={tick.major ? tickStroke : minorStroke}
              strokeWidth={tick.major ? 1.4 : 1}
            />
            {tick.label !== undefined && (
              <text
                x={tick.x}
                y={24}
                textAnchor="middle"
                fontSize="8.5"
                fontWeight="500"
                fill={tickStroke}
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {tick.label}
              </text>
            )}
          </g>
        ))}
      </svg>

      {/* Subtle Hide Button (Left End) */}
      <button
        type="button"
        title={t.ruler.close}
        aria-label={t.ruler.close}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setRulerVisible(false);
        }}
        className={`absolute left-2.5 z-10 flex h-6 w-6 items-center justify-center rounded-full border transition-colors ${
          darkMode
            ? 'border-zinc-600/70 bg-zinc-800/85 text-zinc-300 hover:bg-zinc-700 hover:text-white'
            : 'border-zinc-300/80 bg-white/85 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
        }`}
      >
        <X className="h-3.5 w-3.5" />
      </button>

      {/* Crisp Live Center Angle Readout (kept upright at any rotation) */}
      <div
        style={{ transform: `rotate(${-ruler.angleDeg}deg)` }}
        className={`pointer-events-none flex h-9 min-w-[48px] items-center justify-center rounded-full border px-2.5 text-xs font-bold tabular-nums shadow-sm transition-colors ${
          isMagnetic
            ? darkMode
              ? 'border-blue-400/70 bg-blue-500/25 text-blue-300'
              : 'border-blue-500/50 bg-blue-50/95 text-blue-600'
            : darkMode
              ? 'border-zinc-600/70 bg-zinc-800/90 text-zinc-100'
              : 'border-zinc-300/80 bg-white/92 text-zinc-800'
        }`}
      >
        {displayAngle}°
      </div>

      {/* Subtle Edge Rotation Handle (Right End) */}
      <button
        type="button"
        title={t.ruler.rotateHandle}
        aria-label={t.ruler.rotateHandle}
        onPointerDown={handleRotateHandlePointerDown}
        className={`absolute right-2.5 z-10 flex h-7 w-7 cursor-grab items-center justify-center rounded-full border transition-colors active:cursor-grabbing ${
          darkMode
            ? 'border-zinc-600/80 bg-zinc-800/90 text-zinc-200 hover:bg-zinc-700 hover:text-white'
            : 'border-zinc-300/90 bg-white/90 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
        }`}
      >
        <RotateCw className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
