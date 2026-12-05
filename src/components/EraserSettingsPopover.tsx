import { CircleDashed, Scissors } from 'lucide-react';
import type { EraserMode } from '../engine';
import { useTranslation } from '../i18n';
import { MAX_ERASER_SIZE, MIN_ERASER_SIZE } from '../store/whiteboardStore';

interface EraserSettingsPopoverProps {
  mode: EraserMode;
  size: number;
  darkMode: boolean;
  onModeChange: (mode: EraserMode) => void;
  onSizeChange: (size: number) => void;
}

export function EraserSettingsPopover({
  mode,
  size,
  darkMode,
  onModeChange,
  onSizeChange,
}: EraserSettingsPopoverProps) {
  const { t, format } = useTranslation();
  const previewDiameter = Math.max(8, Math.min(36, size * 0.45));

  const modeOption = (
    id: EraserMode,
    label: string,
    description: string,
    Icon: typeof Scissors
  ) => {
    const active = mode === id;
    return (
      <button
        type="button"
        aria-pressed={active}
        onClick={() => onModeChange(id)}
        className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors ${
          active
            ? darkMode
              ? 'border-blue-500/60 bg-blue-500/15 text-blue-300'
              : 'border-blue-500/40 bg-blue-50 text-blue-700'
            : darkMode
              ? 'border-zinc-800 bg-zinc-800/40 text-zinc-300 hover:bg-zinc-800'
              : 'border-zinc-200/80 bg-zinc-50/70 text-zinc-700 hover:bg-zinc-100'
        }`}
      >
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold leading-tight">{label}</div>
          <div
            className={`mt-0.5 text-[11px] leading-snug ${
              active
                ? darkMode
                  ? 'text-blue-200/80'
                  : 'text-blue-600/80'
                : darkMode
                  ? 'text-zinc-400'
                  : 'text-zinc-500'
            }`}
          >
            {description}
          </div>
        </div>
      </button>
    );
  };

  return (
    <div
      role="dialog"
      aria-label={t.aria.eraserPopover}
      onPointerDown={(e) => e.stopPropagation()}
      className={`w-[244px] rounded-2xl border p-3.5 shadow-xl backdrop-blur-xl transition-colors ${
        darkMode
          ? 'border-zinc-700/80 bg-zinc-900/95 text-zinc-100'
          : 'border-zinc-200/90 bg-white/95 text-zinc-800'
      }`}
    >
      <div
        className={`mb-2 text-[11px] font-medium uppercase tracking-wider ${
          darkMode ? 'text-zinc-400' : 'text-zinc-500'
        }`}
      >
        {t.eraserSettings.modeLabel}
      </div>

      <div className="flex flex-col gap-1.5">
        {modeOption('stroke', t.eraserSettings.strokeMode, t.eraserSettings.strokeDesc, Scissors)}
        {modeOption('area', t.eraserSettings.areaMode, t.eraserSettings.areaDesc, CircleDashed)}
      </div>

      {mode === 'area' && (
        <>
          <div className={`my-3 h-px ${darkMode ? 'bg-zinc-800' : 'bg-zinc-200/80'}`} />

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className={darkMode ? 'text-zinc-300' : 'text-zinc-600'}>
                {t.eraserSettings.size}
              </span>
              <span className="font-mono text-[11px] font-medium">
                {format(t.inkSettings.pxUnit, { n: Math.round(size) })}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                  darkMode ? 'border-zinc-700 bg-zinc-800/70' : 'border-zinc-200 bg-zinc-50'
                }`}
              >
                <span
                  className={`rounded-full border-[1.5px] transition-all duration-75 ${
                    darkMode
                      ? 'border-zinc-200 bg-white/10'
                      : 'border-zinc-700 bg-zinc-900/5'
                  }`}
                  style={{
                    width: previewDiameter,
                    height: previewDiameter,
                  }}
                />
              </div>
              <input
                type="range"
                min={MIN_ERASER_SIZE}
                max={MAX_ERASER_SIZE}
                step={1}
                value={size}
                aria-label={t.eraserSettings.size}
                onChange={(e) => onSizeChange(Number(e.target.value))}
                className={`nvn-slider flex-1 ${darkMode ? 'bg-zinc-700' : 'bg-zinc-200'}`}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
