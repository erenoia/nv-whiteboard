import { useEffect, useMemo, useRef } from 'react';
import { MoveDiagonal2, RotateCw, X } from 'lucide-react';
import {
  clamp,
  clampProtractorRadius,
  normalizeAngle360,
  PROTRACTOR_DEFAULT_RADIUS_PX,
} from '../engine';
import { useTranslation } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';

interface ProtractorOverlayProps {
  viewportWidth: number;
  viewportHeight: number;
}

type DragMode = 'idle' | 'move' | 'rotate-handle' | 'resize-handle' | 'two-finger';

function shortestAngleDiffDeg(nextDeg: number, prevDeg: number): number {
  let diff = (nextDeg - prevDeg) % 360;
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return diff;
}

export function ProtractorOverlay({
  viewportWidth,
  viewportHeight,
}: ProtractorOverlayProps) {
  const { t } = useTranslation();
  const protractor = useWhiteboardStore((s) => s.protractor);
  const theme = useWhiteboardStore((s) => s.theme);
  const updateProtractor = useWhiteboardStore((s) => s.updateProtractor);
  const setProtractorVisible = useWhiteboardStore((s) => s.setProtractorVisible);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef<DragMode>('idle');
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const moveStartRef = useRef<{ ptrX: number; ptrY: number; cx: number; cy: number }>({
    ptrX: 0,
    ptrY: 0,
    cx: 0,
    cy: 0,
  });
  const rotateStartRef = useRef<{ ptrAngle: number; baseAngle: number }>({
    ptrAngle: 0,
    baseAngle: 0,
  });
  const twoFingerPrevRef = useRef<{
    midX: number;
    midY: number;
    angleDeg: number;
  } | null>(null);

  const darkMode = theme === 'dark';
  const r = protractor.radiusPx || PROTRACTOR_DEFAULT_RADIUS_PX;
  const cx = clamp(
    protractor.cx ?? (viewportWidth || 1024) / 2,
    40,
    Math.max(40, (viewportWidth || 1024) - 40)
  );
  const cy = clamp(
    protractor.cy ?? (viewportHeight || 768) / 2,
    40,
    Math.max(40, (viewportHeight || 768) - 40)
  );

  // Non-passive mouse wheel listener for smooth 1° (or 15° with Shift) rotation
  useEffect(() => {
    const el = rootRef.current;
    if (!el || !protractor.visible) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const dir = Math.sign(e.deltaY || e.deltaX);
      if (dir === 0) return;

      const current = useWhiteboardStore.getState().protractor.angleDeg;
      const nextAngle = e.shiftKey
        ? normalizeAngle360(Math.round(current / 15) * 15 + dir * 15)
        : normalizeAngle360(Math.round(current) + dir);
      updateProtractor({ angleDeg: nextAngle });
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [protractor.visible, updateProtractor]);

  const is360 = protractor.mode === '360';
  const size = r * 2;
  const pad = 28;
  const svgW = size + pad * 2;
  const svgH = is360 ? size + pad * 2 : r + pad * 2 + 28;
  const originX = svgW / 2;
  const originY = is360 ? svgH / 2 : r + pad;

  const ticks = useMemo(() => {
    const maxDeg = is360 ? 359 : 180;
    const list: {
      deg: number;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      lx?: number;
      ly?: number;
      major: boolean;
      medium: boolean;
    }[] = [];

    for (let deg = 0; deg <= maxDeg; deg++) {
      // Sweep counter-clockwise from right (0°) along upper arc (-rad)
      const rad = (-deg * Math.PI) / 180;
      const isMajor = deg % 10 === 0;
      const isMedium = !isMajor && deg % 5 === 0;
      const len = isMajor ? 15 : isMedium ? 10 : 5.5;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const x1 = originX + r * cos;
      const y1 = originY + r * sin;
      const x2 = originX + (r - len) * cos;
      const y2 = originY + (r - len) * sin;
      const showLabel =
        deg % 30 === 0 && (!is360 || deg < 360) && !(deg === 180 && is360 && false);

      list.push({
        deg,
        x1,
        y1,
        x2,
        y2,
        ...(showLabel
          ? { lx: originX + (r - 27) * cos, ly: originY + (r - 27) * sin }
          : {}),
        major: isMajor,
        medium: isMedium,
      });
    }
    return list;
  }, [is360, originX, originY, r]);

  if (!protractor.visible) return null;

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

  const handlePointerDown = (e: React.PointerEvent<Element>) => {
    e.stopPropagation();
    e.preventDefault();
    const el = rootRef.current;
    if (!el) return;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size >= 2) {
      const metrics = getTwoFingerMetrics();
      if (metrics) {
        modeRef.current = 'two-finger';
        twoFingerPrevRef.current = metrics;
      }
      return;
    }

    modeRef.current = 'move';
    moveStartRef.current = { ptrX: e.clientX, ptrY: e.clientY, cx, cy };
  };

  const handleRotatePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const el = rootRef.current;
    if (!el) return;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const containerRect = el.parentElement?.getBoundingClientRect();
    const ox = (containerRect?.left ?? 0) + cx;
    const oy = (containerRect?.top ?? 0) + cy;
    const ptrAngle = (Math.atan2(e.clientY - oy, e.clientX - ox) * 180) / Math.PI;
    modeRef.current = 'rotate-handle';
    rotateStartRef.current = {
      ptrAngle,
      baseAngle: useWhiteboardStore.getState().protractor.angleDeg,
    };
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const el = rootRef.current;
    if (!el) return;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    modeRef.current = 'resize-handle';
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
        const curr = useWhiteboardStore.getState().protractor;
        updateProtractor({
          cx: clamp((curr.cx ?? cx) + dx, 40, Math.max(40, viewportWidth - 40)),
          cy: clamp((curr.cy ?? cy) + dy, 40, Math.max(40, viewportHeight - 40)),
          angleDeg: normalizeAngle360(curr.angleDeg + deltaAngle),
        });
        twoFingerPrevRef.current = next;
      }
      return;
    }

    if (modeRef.current === 'rotate-handle') {
      const el = rootRef.current;
      const containerRect = el?.parentElement?.getBoundingClientRect();
      const ox = (containerRect?.left ?? 0) + cx;
      const oy = (containerRect?.top ?? 0) + cy;
      const currPtrAngle = (Math.atan2(e.clientY - oy, e.clientX - ox) * 180) / Math.PI;
      const delta = shortestAngleDiffDeg(currPtrAngle, rotateStartRef.current.ptrAngle);
      updateProtractor({
        angleDeg: normalizeAngle360(rotateStartRef.current.baseAngle + delta),
      });
      return;
    }

    if (modeRef.current === 'resize-handle') {
      const el = rootRef.current;
      const containerRect = el?.parentElement?.getBoundingClientRect();
      const ox = (containerRect?.left ?? 0) + cx;
      const oy = (containerRect?.top ?? 0) + cy;
      const dist = Math.hypot(e.clientX - ox, e.clientY - oy);
      updateProtractor({ radiusPx: clampProtractorRadius(dist) });
      return;
    }

    if (modeRef.current === 'move') {
      const dx = e.clientX - moveStartRef.current.ptrX;
      const dy = e.clientY - moveStartRef.current.ptrY;
      updateProtractor({
        cx: clamp(moveStartRef.current.cx + dx, 40, Math.max(40, viewportWidth - 40)),
        cy: clamp(moveStartRef.current.cy + dy, 40, Math.max(40, viewportHeight - 40)),
      });
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    e.stopPropagation();
    pointersRef.current.delete(e.pointerId);

    const el = rootRef.current;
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
      const curr = useWhiteboardStore.getState().protractor;
      modeRef.current = 'move';
      twoFingerPrevRef.current = null;
      moveStartRef.current = {
        ptrX: remaining.x,
        ptrY: remaining.y,
        cx: curr.cx ?? cx,
        cy: curr.cy ?? cy,
      };
      return;
    }

    if (pointersRef.current.size === 0) {
      modeRef.current = 'idle';
      twoFingerPrevRef.current = null;
    }
  };

  const fillBg = darkMode ? 'rgba(24, 24, 27, 0.72)' : 'rgba(255, 255, 255, 0.75)';
  const strokeMain = darkMode ? 'rgba(228, 228, 231, 0.78)' : 'rgba(63, 63, 70, 0.78)';
  const strokeMinor = darkMode ? 'rgba(161, 161, 170, 0.45)' : 'rgba(113, 113, 122, 0.45)';
  const displayDeg = Math.round(normalizeAngle360(protractor.angleDeg));

  const arcPath = is360
    ? `M ${originX - r} ${originY} A ${r} ${r} 0 1 0 ${originX + r} ${originY} A ${r} ${r} 0 1 0 ${originX - r} ${originY} Z`
    : `M ${originX - r} ${originY} A ${r} ${r} 0 0 1 ${originX + r} ${originY} L ${originX + r} ${originY + 26} L ${originX - r} ${originY + 26} Z`;

  return (
    <div
      ref={rootRef}
      role="region"
      aria-label={t.pinnableTools.protractor}
      style={{
        left: cx,
        top: cy,
        width: svgW,
        height: svgH,
        transform: `translate(${-originX}px, ${-originY}px) rotate(${protractor.angleDeg}deg)`,
        transformOrigin: `${originX}px ${originY}px`,
        touchAction: 'none',
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onContextMenu={(e) => e.preventDefault()}
      className="pointer-events-none absolute z-20 select-none"
    >
      <svg
        width={svgW}
        height={svgH}
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="pointer-events-none drop-shadow-md"
      >
        <path
          d={arcPath}
          fill={fillBg}
          stroke={strokeMain}
          strokeWidth={1.5}
          onPointerDown={handlePointerDown}
          className="pointer-events-auto cursor-grab active:cursor-grabbing"
        />

        {/* Inner Cutout Ring */}
        {is360 ? (
          <circle
            cx={originX}
            cy={originY}
            r={Math.max(24, r * 0.36)}
            fill="none"
            stroke={strokeMinor}
            strokeWidth={1}
          />
        ) : (
          <path
            d={`M ${originX - r * 0.42} ${originY} A ${r * 0.42} ${r * 0.42} 0 0 1 ${originX + r * 0.42} ${originY}`}
            fill="none"
            stroke={strokeMinor}
            strokeWidth={1}
          />
        )}

        {/* Degree Ticks */}
        {ticks.map((tk) => (
          <g key={tk.deg}>
            <line
              x1={tk.x1}
              y1={tk.y1}
              x2={tk.x2}
              y2={tk.y2}
              stroke={tk.major ? strokeMain : strokeMinor}
              strokeWidth={tk.major ? 1.4 : tk.medium ? 1.1 : 0.75}
            />
            {tk.lx !== undefined && tk.ly !== undefined && (
              <text
                x={tk.lx}
                y={tk.ly}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize="9"
                fontWeight="600"
                fill={strokeMain}
                transform={`rotate(${-protractor.angleDeg} ${tk.lx} ${tk.ly})`}
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {tk.deg}
              </text>
            )}
          </g>
        ))}

        {/* Center Crosshair */}
        <line
          x1={originX - 10}
          y1={originY}
          x2={originX + 10}
          y2={originY}
          stroke="#2563EB"
          strokeWidth={1.4}
        />
        <line
          x1={originX}
          y1={originY - 10}
          x2={originX}
          y2={originY + 10}
          stroke="#2563EB"
          strokeWidth={1.4}
        />
      </svg>

      {/* Center Live Angle Readout + 180°/360° Toggle + Close */}
      <div
        style={{
          left: originX,
          top: originY + (is360 ? 22 : 12),
          transform: `translate(-50%, -50%) rotate(${-protractor.angleDeg}deg)`,
        }}
        className="pointer-events-auto absolute flex items-center gap-1"
      >
        <button
          type="button"
          title={t.protractor.toggleMode}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            updateProtractor({ mode: is360 ? '180' : '360' });
          }}
          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold tabular-nums shadow-xs ${
            darkMode
              ? 'border-zinc-600 bg-zinc-800/95 text-zinc-100 hover:bg-zinc-700'
              : 'border-zinc-300 bg-white/95 text-zinc-800 hover:bg-zinc-100'
          }`}
        >
          {is360 ? '360°' : '180°'} · {displayDeg}°
        </button>

        <button
          type="button"
          title={t.protractor.close}
          aria-label={t.protractor.close}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setProtractorVisible(false);
          }}
          className={`flex h-5 w-5 items-center justify-center rounded-full border ${
            darkMode
              ? 'border-zinc-600 bg-zinc-800/95 text-zinc-300 hover:text-white'
              : 'border-zinc-300 bg-white/95 text-zinc-500 hover:text-zinc-900'
          }`}
        >
          <X className="h-3 w-3" />
        </button>
      </div>

      {/* Edge Rotation Handle (Right Corner, outside degree numbers) */}
      <button
        type="button"
        title={t.protractor.rotateHandle}
        aria-label={t.protractor.rotateHandle}
        onPointerDown={handleRotatePointerDown}
        style={{ left: originX + r + 14, top: originY - 8 }}
        className={`pointer-events-auto absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center rounded-full border shadow-sm active:cursor-grabbing ${
          darkMode
            ? 'border-zinc-600 bg-zinc-800/95 text-zinc-200 hover:bg-zinc-700'
            : 'border-zinc-300 bg-white/95 text-zinc-700 hover:bg-zinc-100'
        }`}
      >
        <RotateCw className="h-3 w-3" />
      </button>

      {/* Subtle Radius Resize Handle (Left Corner, outside degree numbers) */}
      <button
        type="button"
        title={t.protractor.resizeHandle}
        aria-label={t.protractor.resizeHandle}
        onPointerDown={handleResizePointerDown}
        style={{ left: originX - r - 14, top: originY - 8 }}
        className={`pointer-events-auto absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize items-center justify-center rounded-full border shadow-sm ${
          darkMode
            ? 'border-zinc-600 bg-zinc-800/95 text-zinc-200 hover:bg-zinc-700'
            : 'border-zinc-300 bg-white/95 text-zinc-700 hover:bg-zinc-100'
        }`}
      >
        <MoveDiagonal2 className="h-3 w-3" />
      </button>
    </div>
  );
}
