import { useEffect, useRef, useState } from 'react';
import { hexToHsv, hsvToHex, hsvToRgb, normalizeHex } from '../constants/colors';
import { useTranslation } from '../i18n';

interface ColorWheelPickerProps {
  color: string;
  darkMode: boolean;
  onChange: (hex: string) => void;
}

const WHEEL_SIZE = 152;

export function ColorWheelPicker({ color, darkMode, onChange }: ColorWheelPickerProps) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wheelCacheRef = useRef<HTMLCanvasElement | null>(null);
  const draggingWheelRef = useRef(false);
  const editingHexRef = useRef(false);

  const [hsv, setHsv] = useState(() => hexToHsv(color));
  const [hexInput, setHexInput] = useState(color.toUpperCase());

  // Sync internal HSV and hex text when external preset/slot color changes
  useEffect(() => {
    const normalized = color.toUpperCase();
    if (!editingHexRef.current) {
      setHexInput(normalized);
    }
    setHsv((prev) => {
      const currentHex = hsvToHex(prev.h, prev.s, prev.v);
      if (currentHex === normalized) return prev;
      const next = hexToHsv(normalized);
      return {
        h: next.s === 0 ? prev.h : next.h,
        s: next.s,
        v: next.v,
      };
    });
  }, [color]);

  // Precompute the v=1 color wheel once into an offscreen canvas
  useEffect(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxSize = Math.round(WHEEL_SIZE * dpr);
    const offscreen = document.createElement('canvas');
    offscreen.width = pxSize;
    offscreen.height = pxSize;

    const ctx = offscreen.getContext('2d');
    if (!ctx) return;

    const img = ctx.createImageData(pxSize, pxSize);
    const data = img.data;
    const cx = pxSize / 2;
    const cy = pxSize / 2;
    const radius = pxSize / 2 - dpr;

    for (let y = 0; y < pxSize; y++) {
      for (let x = 0; x < pxSize; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.hypot(dx, dy);
        const idx = (y * pxSize + x) * 4;

        if (dist <= radius + 1) {
          const sat = Math.min(1, dist / radius);
          const angle = Math.atan2(dy, dx);
          const hue = ((angle * 180) / Math.PI + 360) % 360;
          const [r, g, b] = hsvToRgb(hue, sat, 1);

          // Anti-aliased outer edge
          const alpha = dist > radius ? Math.max(0, 1 - (dist - radius)) : 1;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = Math.round(alpha * 255);
        } else {
          data[idx + 3] = 0;
        }
      }
    }

    ctx.putImageData(img, 0, 0);
    wheelCacheRef.current = offscreen;
  }, []);

  // Draw wheel + brightness overlay + selection thumb
  useEffect(() => {
    const canvas = canvasRef.current;
    const cache = wheelCacheRef.current;
    if (!canvas || !cache) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxSize = Math.round(WHEEL_SIZE * dpr);
    if (canvas.width !== pxSize || canvas.height !== pxSize) {
      canvas.width = pxSize;
      canvas.height = pxSize;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pxSize, pxSize);
    ctx.drawImage(cache, 0, 0);

    // Softly dim the wheel (never completely black out) so colors remain pickable even from #000000
    if (hsv.v < 1) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(pxSize / 2, pxSize / 2, pxSize / 2 - dpr, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(0.6, (1 - hsv.v) * 0.6)})`;
      ctx.fill();
      ctx.restore();
    }

    // Draw thumb handle in CSS pixels
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const radius = WHEEL_SIZE / 2 - 2;
    const rad = (hsv.h * Math.PI) / 180;
    const tx = WHEEL_SIZE / 2 + Math.cos(rad) * hsv.s * radius;
    const ty = WHEEL_SIZE / 2 + Math.sin(rad) * hsv.s * radius;

    ctx.beginPath();
    ctx.arc(tx, ty, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = hsvToHex(hsv.h, hsv.s, hsv.v);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(tx, ty, 7.5, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.stroke();
  }, [hsv]);

  const updateFromWheelPointer = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const radius = rect.width / 2 - 2;

    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const s = Math.min(1, dist / radius);
    const h = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;

    const nextHsv = { h, s, v: hsv.v <= 0.05 ? 1 : hsv.v };
    setHsv(nextHsv);
    const nextHex = hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v);
    setHexInput(nextHex);
    onChange(nextHex);
  };

  const handleBrightnessChange = (nextV: number) => {
    const nextHsv = { ...hsv, v: nextV };
    setHsv(nextHsv);
    const nextHex = hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v);
    setHexInput(nextHex);
    onChange(nextHex);
  };

  const handleHexChange = (raw: string) => {
    setHexInput(raw);
    const cleaned = raw.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
      const valid = `#${cleaned.toUpperCase()}`;
      setHsv(hexToHsv(valid));
      onChange(valid);
    }
  };

  const fullBrightColor = hsvToHex(hsv.h, hsv.s, 1);

  return (
    <div className="flex flex-col items-center gap-2.5">
      <canvas
        ref={canvasRef}
        aria-label={t.aria.colorWheel}
        style={{ width: WHEEL_SIZE, height: WHEEL_SIZE, touchAction: 'none' }}
        className="cursor-crosshair rounded-full"
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          draggingWheelRef.current = true;
          updateFromWheelPointer(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (!draggingWheelRef.current) return;
          updateFromWheelPointer(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (!draggingWheelRef.current) return;
          draggingWheelRef.current = false;
          e.currentTarget.releasePointerCapture(e.pointerId);
        }}
        onPointerCancel={() => {
          draggingWheelRef.current = false;
        }}
      />

      {/* Brightness / Value slider */}
      <input
        type="range"
        dir="ltr"
        min={0.05}
        max={1}
        step={0.01}
        value={hsv.v}
        aria-label="Brightness"
        onChange={(e) => handleBrightnessChange(parseFloat(e.target.value))}
        className="nvn-slider w-full"
        style={{
          background: `linear-gradient(to right, #000000, ${fullBrightColor})`,
        }}
      />

      {/* Hex input row */}
      <div className="flex w-full items-center gap-2">
        <span
          className={`h-6 w-6 shrink-0 rounded-md border shadow-inner ${
            darkMode ? 'border-zinc-700' : 'border-zinc-300'
          }`}
          style={{ backgroundColor: color }}
        />
        <label className="flex flex-1 items-center gap-1.5 text-xs">
          <span className={darkMode ? 'text-zinc-400' : 'text-zinc-500'}>
            {t.inkSettings.hexLabel}
          </span>
          <input
            type="text"
            dir="ltr"
            value={hexInput}
            maxLength={7}
            spellCheck={false}
            onFocus={() => {
              editingHexRef.current = true;
            }}
            onChange={(e) => handleHexChange(e.target.value)}
            onBlur={() => {
              editingHexRef.current = false;
              const expanded = normalizeHex(hexInput);
              if (expanded) {
                setHsv(hexToHsv(expanded));
                setHexInput(expanded);
                onChange(expanded);
              } else {
                setHexInput(color.toUpperCase());
              }
            }}
            className={`w-full rounded-md border px-2 py-1 font-mono text-xs uppercase outline-none focus:ring-2 focus:ring-blue-500/40 ${
              darkMode
                ? 'border-zinc-700 bg-zinc-800 text-zinc-100'
                : 'border-zinc-200 bg-zinc-50 text-zinc-800'
            }`}
          />
        </label>
      </div>
    </div>
  );
}
