import { CircleDashed, Scissors } from 'lucide-react';
import type { EraserMode } from '../engine';
import { useTranslation } from '../i18n';
import { MAX_ERASER_SIZE, MIN_ERASER_SIZE } from '../store/whiteboardStore';
import { levelToPx, pxToLevel, SIZE_PRESET_LEVELS } from '../utils/sizeScale';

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
  const sizeLevel = pxToLevel(size, MIN_ERASER_SIZE, MAX_ERASER_SIZE);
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
        className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-start transition-colors ${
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
                {format(t.inkSettings.levelUnit, { n: sizeLevel })}
              </span>
            </div>

            <div className="mb-2 grid grid-cols-5 gap-1">
              {SIZE_PRESET_LEVELS.map((lvl) => {
                const active = Math.abs(sizeLevel - lvl) < 0.26;
                const dotPx = 4 + ((lvl - 1) / 9) * 10;
                return (
                  <button
                    key={lvl}
                    type="button"
                    aria-label={`${t.eraserSettings.size} ${lvl}`}
                    aria-pressed={active}
                    onClick={() =>
                      onSizeChange(levelToPx(lvl, MIN_ERASER_SIZE, MAX_ERASER_SIZE))
                    }
                    className={`flex h-9 flex-col items-center justify-center gap-0.5 rounded-lg border text-[10px] font-semibold transition-colors ${
                      active
                        ? darkMode
                          ? 'border-blue-500/60 bg-blue-500/20 text-blue-300'
                          : 'border-blue-500/50 bg-blue-50 text-blue-700'
                        : darkMode
                          ? 'border-zinc-800 bg-zinc-800/50 text-zinc-300 hover:bg-zinc-800'
                          : 'border-zinc-200/80 bg-zinc-50 text-zinc-700 hover:bg-zinc-100'
                    }`}
                  >
                    <span className="flex h-3.5 items-center justify-center">
                      <span
                        className={`rounded-full border ${
                          darkMode
                            ? 'border-zinc-300 bg-white/15'
                            : 'border-zinc-600 bg-zinc-900/10'
                        }`}
                        style={{ width: dotPx, height: dotPx }}
                      />
                    </span>
                    <span>{lvl}</span>
                  </button>
                );
              })}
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
                min={1}
                max={10}
                step={0.5}
                value={sizeLevel}
                aria-label={t.eraserSettings.size}
                onChange={(e) =>
                  onSizeChange(levelToPx(Number(e.target.value), MIN_ERASER_SIZE, MAX_ERASER_SIZE))
                }
                className={`nvn-slider flex-1 ${darkMode ? 'bg-zinc-700' : 'bg-zinc-200'}`}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
