import { useEffect, useRef, useState } from 'react';
import {
  renderStampGeometry,
  STAMP_CATALOG,
  type StampCategory,
  type StampId,
} from '../engine';
import { useTranslation } from '../i18n';

function StampThumbnail({ stampId, darkMode }: { stampId: StampId; darkMode: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = 44;
    const h = 34;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.translate(4, 3);
    ctx.strokeStyle = darkMode ? '#E4E4E7' : '#18181B';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    renderStampGeometry(ctx, stampId, 36, 28, 1.6);
  }, [stampId, darkMode]);

  return <canvas ref={canvasRef} style={{ width: 44, height: 34 }} />;
}

interface StampsPopoverProps {
  darkMode: boolean;
  activeStampId: StampId;
  activeToolIsStamp: boolean;
  onSelectStamp: (id: StampId) => void;
}

export function StampsPopover({
  darkMode,
  activeStampId,
  activeToolIsStamp,
  onSelectStamp,
}: StampsPopoverProps) {
  const { t } = useTranslation();
  const [category, setCategory] = useState<StampCategory>('math');

  const categories: { id: StampCategory; label: string }[] = [
    { id: 'math', label: t.stamps.categories.math },
    { id: 'circuits', label: t.stamps.categories.circuits },
    { id: 'diagrams', label: t.stamps.categories.diagrams },
  ];

  const items = STAMP_CATALOG.filter((s) => s.category === category);

  return (
    <div
      className={`w-[296px] rounded-2xl border p-2.5 shadow-xl backdrop-blur-xl sm:w-[340px] ${
        darkMode
          ? 'border-zinc-700/80 bg-zinc-900/95 text-zinc-100'
          : 'border-zinc-200/90 bg-white/95 text-zinc-800'
      }`}
    >
      {/* Category Tabs */}
      <div
        className={`mb-2 grid grid-cols-3 gap-1 rounded-xl p-1 ${
          darkMode ? 'bg-zinc-800/80' : 'bg-zinc-100/90'
        }`}
      >
        {categories.map((cat) => {
          const active = category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`rounded-lg py-1 text-[11px] font-semibold transition-colors ${
                active
                  ? darkMode
                    ? 'bg-zinc-700 text-white shadow-sm'
                    : 'bg-white text-zinc-900 shadow-sm'
                  : darkMode
                    ? 'text-zinc-400 hover:text-zinc-200'
                    : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {/* Stamp Grid */}
      <div className="grid max-h-60 grid-cols-3 gap-1.5 overflow-y-auto pr-0.5">
        {items.map((stamp) => {
          const isSelected = activeToolIsStamp && activeStampId === stamp.id;
          return (
            <button
              key={stamp.id}
              type="button"
              title={stamp.label}
              aria-label={stamp.label}
              onClick={() => onSelectStamp(stamp.id)}
              className={`flex flex-col items-center justify-center gap-1 rounded-xl border p-1.5 transition-colors ${
                isSelected
                  ? 'border-blue-500/50 bg-blue-500/15 text-blue-500'
                  : darkMode
                    ? 'border-zinc-800 bg-zinc-800/40 hover:bg-zinc-800'
                    : 'border-zinc-200/70 bg-zinc-50/70 hover:bg-zinc-100'
              }`}
            >
              <StampThumbnail stampId={stamp.id} darkMode={darkMode} />
              <span className="w-full text-center text-[10.5px] leading-snug break-words opacity-85">
                {stamp.label}
              </span>
            </button>
          );
        })}
      </div>

      <div
        className={`mt-1.5 text-center text-[10px] ${
          darkMode ? 'text-zinc-400' : 'text-zinc-500'
        }`}
      >
        {t.stamps.tapHint}
      </div>
    </div>
  );
}
