import { Check } from 'lucide-react';
import {
  HIGHLIGHTER_PINNED_COLORS,
  isLightHexColor,
  MICROSOFT_PRESET_COLORS,
} from '../constants/colors';
import { getHighlighterNibDimensions, HIGHLIGHTER_PASS_ALPHA, type InkSlotConfig } from '../engine';
import { useTranslation } from '../i18n';
import { levelToPx, pxToLevel, SIZE_PRESET_LEVELS } from '../utils/sizeScale';
import { ColorWheelPicker } from './ColorWheelPicker';

interface InkSettingsPopoverProps {
  slot: InkSlotConfig;
  darkMode: boolean;
  onUpdate: (patch: Partial<Pick<InkSlotConfig, 'color' | 'size' | 'opacity'>>) => void;
}

export function InkSettingsPopover({ slot, darkMode, onUpdate }: InkSettingsPopoverProps) {
  const { t, format } = useTranslation();
  const normalizedCurrent = slot.color.toUpperCase();
  const opacityPercent = Math.round(slot.opacity * 100);
  const minSizePx = slot.isHighlighter ? 8 : 1;
  const maxSizePx = 40;
  const sizeLevel = pxToLevel(slot.size, minSizePx, maxSizePx);
  const previewDotSize = Math.max(2, Math.min(34, slot.size));
  const nibDims = getHighlighterNibDimensions(Math.min(34, Math.max(8, slot.size)));

  return (
    <div
      role="dialog"
      aria-label={t.aria.inkPopover}
      onPointerDown={(e) => e.stopPropagation()}
      className={`w-[252px] rounded-2xl border p-3.5 shadow-xl backdrop-blur-xl transition-colors ${
        darkMode
          ? 'border-zinc-700/80 bg-zinc-900/95 text-zinc-100'
          : 'border-zinc-200/90 bg-white/95 text-zinc-800'
      }`}
    >
      {/* Preset Swatches */}
      <div className="mb-3">
        <div
          className={`mb-2 text-[11px] font-medium uppercase tracking-wider ${
            darkMode ? 'text-zinc-400' : 'text-zinc-500'
          }`}
        >
          {slot.isHighlighter ? t.inkSettings.highlighterPresets : t.inkSettings.presets}
        </div>

        {slot.isHighlighter ? (
          <div className="grid grid-cols-6 gap-2">
            {HIGHLIGHTER_PINNED_COLORS.map((preset) => {
              const isSelected = preset.hex.toUpperCase() === normalizedCurrent;
              const label = t.inkSettings.highlighterColorNames[preset.key];
              return (
                <button
                  key={preset.key}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={isSelected}
                  onClick={() => onUpdate({ color: preset.hex })}
                  className={`relative flex h-7 w-7 items-center justify-center rounded-full border border-black/15 transition-transform hover:scale-110 active:scale-95 ${
                    isSelected
                      ? `ring-2 ring-blue-500 ring-offset-2 ${
                          darkMode ? 'ring-offset-zinc-900' : 'ring-offset-white'
                        }`
                      : ''
                  }`}
                  style={{ backgroundColor: preset.hex }}
                >
                  {isSelected && <Check className="h-3.5 w-3.5 stroke-[2.75] text-zinc-900" />}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-6 gap-2">
            {MICROSOFT_PRESET_COLORS.map((preset) => {
              const isSelected = preset.hex.toUpperCase() === normalizedCurrent;
              const lightSwatch = isLightHexColor(preset.hex);
              const label = t.inkSettings.colorNames[preset.key];
              return (
                <button
                  key={preset.key}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={isSelected}
                  onClick={() => onUpdate({ color: preset.hex })}
                  className={`relative flex h-7 w-7 items-center justify-center rounded-full border transition-transform hover:scale-110 active:scale-95 ${
                    preset.hex === '#FFFFFF'
                      ? darkMode
                        ? 'border-zinc-600'
                        : 'border-zinc-300'
                      : 'border-black/10'
                  } ${
                    isSelected
                      ? `ring-2 ring-blue-500 ring-offset-2 ${
                          darkMode ? 'ring-offset-zinc-900' : 'ring-offset-white'
                        }`
                      : ''
                  }`}
                  style={{ backgroundColor: preset.hex }}
                >
                  {isSelected && (
                    <Check
                      className={`h-3.5 w-3.5 stroke-[2.75] ${
                        lightSwatch ? 'text-zinc-900' : 'text-white'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className={`my-3 h-px ${darkMode ? 'bg-zinc-800' : 'bg-zinc-200/80'}`} />

      {/* Stroke Size Presets (1-10) + Fine Slider + Live Preview */}
      <div className="mb-3">
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className={darkMode ? 'text-zinc-300' : 'text-zinc-600'}>
            {t.inkSettings.size}
          </span>
          <span className="font-mono text-[11px] font-medium">
            {format(t.inkSettings.levelUnit, { n: sizeLevel })}
          </span>
        </div>

        <div className="mb-2 grid grid-cols-5 gap-1">
          {SIZE_PRESET_LEVELS.map((lvl) => {
            const active = Math.abs(sizeLevel - lvl) < 0.26;
            const dotPx = 3 + ((lvl - 1) / 9) * 11;
            return (
              <button
                key={lvl}
                type="button"
                aria-label={`${t.inkSettings.size} ${lvl}`}
                aria-pressed={active}
                onClick={() => onUpdate({ size: levelToPx(lvl, minSizePx, maxSizePx) })}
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
                    className="rounded-full"
                    style={{
                      width: dotPx,
                      height: dotPx,
                      backgroundColor: slot.color,
                      opacity: slot.isHighlighter ? HIGHLIGHTER_PASS_ALPHA + 0.3 : slot.opacity,
                    }}
                  />
                </span>
                <span>{lvl}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <div
            className={`nvn-checkerboard flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
              darkMode ? 'border-zinc-700 bg-zinc-800/70' : 'border-zinc-200 bg-zinc-50'
            }`}
          >
            {slot.isHighlighter ? (
              <span
                className="rounded-[1px] border border-black/15 transition-all duration-75"
                style={{
                  width: Math.max(4, Math.min(10, nibDims.width)),
                  height: nibDims.height,
                  backgroundColor: slot.color,
                  opacity: HIGHLIGHTER_PASS_ALPHA + 0.25,
                }}
              />
            ) : (
              <span
                className="rounded-full transition-all duration-75"
                style={{
                  width: previewDotSize,
                  height: previewDotSize,
                  backgroundColor: slot.color,
                  opacity: slot.opacity,
                }}
              />
            )}
          </div>
          <input
            type="range"
            min={1}
            max={10}
            step={0.5}
            value={sizeLevel}
            aria-label={t.inkSettings.size}
            onChange={(e) =>
              onUpdate({ size: levelToPx(Number(e.target.value), minSizePx, maxSizePx) })
            }
            className={`nvn-slider flex-1 ${darkMode ? 'bg-zinc-700' : 'bg-zinc-200'}`}
          />
        </div>
      </div>

      {/* Opacity Slider (Pen slots only — disabled/hidden for Highlighter) */}
      {!slot.isHighlighter && (
        <div className="mb-3">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className={darkMode ? 'text-zinc-300' : 'text-zinc-600'}>
              {t.inkSettings.opacity}
            </span>
            <span className="font-mono text-[11px] font-medium">
              {format(t.inkSettings.percentUnit, { n: opacityPercent })}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <div
              className={`nvn-checkerboard relative h-6 w-10 shrink-0 overflow-hidden rounded-lg border ${
                darkMode ? 'border-zinc-700' : 'border-zinc-200'
              }`}
            >
              <div
                className="absolute inset-0"
                style={{
                  backgroundColor: slot.color,
                  opacity: slot.opacity,
                }}
              />
            </div>
            <input
              type="range"
              dir="ltr"
              min={0.1}
              max={1}
              step={0.01}
              value={slot.opacity}
              aria-label={t.inkSettings.opacity}
              onChange={(e) => onUpdate({ opacity: Number(e.target.value) })}
              className="nvn-slider flex-1"
              style={{
                background: `linear-gradient(to right, transparent, ${slot.color})`,
              }}
            />
          </div>
        </div>
      )}

      <div className={`my-3 h-px ${darkMode ? 'bg-zinc-800' : 'bg-zinc-200/80'}`} />

      {/* Custom HSV Color Wheel */}
      <div>
        <div
          className={`mb-2 text-[11px] font-medium uppercase tracking-wider ${
            darkMode ? 'text-zinc-400' : 'text-zinc-500'
          }`}
        >
          {t.inkSettings.customColor}
        </div>
        <ColorWheelPicker
          color={slot.color}
          darkMode={darkMode}
          onChange={(hex) => onUpdate({ color: hex })}
        />
      </div>
    </div>
  );
}
