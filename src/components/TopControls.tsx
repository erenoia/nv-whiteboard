import { useEffect, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Grid3X3,
  Lightbulb,
  Maximize2,
  Moon,
  MoreHorizontal,
  PenTool,
  Settings,
  Square,
  Sun,
} from 'lucide-react';
import type { CanvasBackground } from '../engine';
import { LOCALE_OPTIONS, useTranslation, type SupportedLocale } from '../i18n';
import {
  AI_BYOK_PRESETS,
  AI_LOCAL_PRESETS,
  useWhiteboardStore,
  type AiByokPreset,
  type AiLocalPreset,
  type AiMode,
} from '../store/whiteboardStore';

export function TopControls({ onOpenTips }: { onOpenTips?: () => void }) {
  const { t, dir, locale, setLocale } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [showByok, setShowByok] = useState(false);
  const background = useWhiteboardStore((s) => s.background);
  const theme = useWhiteboardStore((s) => s.theme);
  const holdToSnap = useWhiteboardStore((s) => s.holdToSnap);
  const stylusOnly = useWhiteboardStore((s) => s.stylusOnly);
  const aiConfig = useWhiteboardStore((s) => s.aiConfig);
  const openPopover = useWhiteboardStore((s) => s.openPopover);
  const setBackground = useWhiteboardStore((s) => s.setBackground);
  const toggleTheme = useWhiteboardStore((s) => s.toggleTheme);
  const setHoldToSnap = useWhiteboardStore((s) => s.setHoldToSnap);
  const setStylusOnly = useWhiteboardStore((s) => s.setStylusOnly);
  const toggleZenMode = useWhiteboardStore((s) => s.toggleZenMode);
  const setAiConfig = useWhiteboardStore((s) => s.setAiConfig);
  const togglePopover = useWhiteboardStore((s) => s.togglePopover);
  const closePopover = useWhiteboardStore((s) => s.closePopover);

  const darkMode = theme === 'dark';
  const settingsOpen = openPopover === 'canvas-settings';

  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('[data-canvas-surface="true"]')) {
        return;
      }
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        closePopover();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePopover();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [settingsOpen, closePopover]);

  const backgrounds: { id: CanvasBackground; label: string; icon: typeof Square }[] = [
    { id: 'solid', label: t.background.solid, icon: Square },
    { id: 'dots', label: t.background.dots, icon: MoreHorizontal },
    { id: 'grid', label: t.background.grid, icon: Grid3X3 },
  ];

  return (
    <div
      ref={containerRef}
      className="pointer-events-auto flex shrink-0 items-center gap-1 sm:gap-2"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Background Selector Pill */}
      <div
        role="group"
        aria-label={t.background.label}
        className={`flex items-center gap-0.5 rounded-full border p-1 shadow-sm backdrop-blur-md transition-colors ${
          darkMode
            ? 'border-zinc-700/80 bg-zinc-900/85 text-zinc-300'
            : 'border-zinc-200/90 bg-white/88 text-zinc-600'
        }`}
      >
        {backgrounds.map(({ id, label, icon: Icon }) => {
          const active = background === id;
          return (
            <button
              key={id}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={active}
              onClick={() => setBackground(id)}
              className={`flex h-7 items-center gap-1.5 rounded-full px-2 text-xs font-medium transition-colors sm:px-2.5 ${
                active
                  ? darkMode
                    ? 'bg-zinc-700 text-white'
                    : 'bg-zinc-900 text-white'
                  : darkMode
                    ? 'hover:bg-zinc-800 hover:text-white'
                    : 'hover:bg-zinc-100 hover:text-zinc-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Subtle Pen-Only active pill (1-tap toggle off on tablets) */}
      {stylusOnly && (
        <button
          type="button"
          title={t.settings.stylusOnly}
          aria-label={t.settings.stylusOnly}
          onClick={() => setStylusOnly(false)}
          className={`flex h-9 w-9 items-center justify-center rounded-full border shadow-sm backdrop-blur-md transition-colors ${
            darkMode
              ? 'border-blue-500/40 bg-blue-500/20 text-blue-300 hover:bg-blue-500/30'
              : 'border-blue-300 bg-blue-50 text-blue-600 hover:bg-blue-100'
          }`}
        >
          <PenTool className="h-3.5 w-3.5" />
        </button>
      )}

      {/* Light / Dark Mode Toggle */}
      <button
        type="button"
        title={darkMode ? t.background.lightMode : t.background.darkMode}
        aria-label={darkMode ? t.background.lightMode : t.background.darkMode}
        onClick={toggleTheme}
        className={`flex h-9 w-9 items-center justify-center rounded-full border shadow-sm backdrop-blur-md transition-colors ${
          darkMode
            ? 'border-zinc-700/80 bg-zinc-900/85 text-amber-300 hover:bg-zinc-800'
            : 'border-zinc-200/90 bg-white/88 text-zinc-700 hover:bg-zinc-100'
        }`}
      >
        {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      {/* Focus / Zen Mode Toggle */}
      <button
        type="button"
        title={`${t.settings.focusMode} (\\)`}
        aria-label={t.settings.focusMode}
        onClick={toggleZenMode}
        className={`hidden h-9 w-9 items-center justify-center rounded-full border shadow-sm backdrop-blur-md transition-colors sm:flex ${
          darkMode
            ? 'border-zinc-700/80 bg-zinc-900/85 text-zinc-300 hover:bg-zinc-800'
            : 'border-zinc-200/90 bg-white/88 text-zinc-700 hover:bg-zinc-100'
        }`}
      >
        <Maximize2 className="h-3.5 w-3.5" />
      </button>

      {/* Quick Tips Modal Launcher */}
      {onOpenTips && (
        <button
          type="button"
          title={t.tips.buttonLabel}
          aria-label={t.tips.buttonLabel}
          onClick={onOpenTips}
          className={`flex h-9 w-9 items-center justify-center rounded-full border shadow-sm backdrop-blur-md transition-colors ${
            darkMode
              ? 'border-zinc-700/80 bg-zinc-900/85 text-amber-300 hover:bg-zinc-800'
              : 'border-zinc-200/90 bg-white/88 text-amber-600 hover:bg-zinc-100'
          }`}
        >
          <Lightbulb className="h-4 w-4" />
        </button>
      )}

      {/* Canvas Settings Popover (Hold-to-Snap Auto-Shapes) */}
      <div className="relative">
        <button
          type="button"
          title={t.settings.title}
          aria-label={t.settings.title}
          aria-expanded={settingsOpen}
          onClick={() => togglePopover('canvas-settings')}
          className={`flex h-9 w-9 items-center justify-center rounded-full border shadow-sm backdrop-blur-md transition-colors ${
            settingsOpen
              ? 'border-blue-500/40 bg-blue-500/20 text-blue-500'
              : darkMode
                ? 'border-zinc-700/80 bg-zinc-900/85 text-zinc-300 hover:bg-zinc-800'
                : 'border-zinc-200/90 bg-white/88 text-zinc-700 hover:bg-zinc-100'
          }`}
        >
          <Settings className="h-4 w-4" />
        </button>

        {settingsOpen && (
          <div
            dir={dir}
            className={`fixed top-[5.75rem] right-3 left-3 z-40 mx-auto max-h-[75dvh] w-64 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl border p-3 shadow-xl backdrop-blur-xl sm:absolute sm:top-11 sm:right-0 sm:left-auto sm:mx-0 ${
              darkMode
                ? 'border-zinc-700/80 bg-zinc-900/95 text-zinc-100'
                : 'border-zinc-200/90 bg-white/95 text-zinc-800'
            }`}
          >
            <div className="mb-2 text-xs font-semibold">{t.settings.title}</div>
            <label className="flex cursor-pointer items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium">{t.settings.holdToSnap}</div>
                <div
                  className={`mt-0.5 text-[11px] leading-snug ${
                    darkMode ? 'text-zinc-400' : 'text-zinc-500'
                  }`}
                >
                  {t.settings.holdToSnapDesc}
                </div>
              </div>
              <input
                type="checkbox"
                role="switch"
                checked={holdToSnap}
                onChange={(e) => setHoldToSnap(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-blue-600"
              />
            </label>

            <label className="mt-2.5 flex cursor-pointer items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium">{t.settings.stylusOnly}</div>
                <div
                  className={`mt-0.5 text-[11px] leading-snug ${
                    darkMode ? 'text-zinc-400' : 'text-zinc-500'
                  }`}
                >
                  {t.settings.stylusOnlyDesc}
                </div>
              </div>
              <input
                type="checkbox"
                role="switch"
                checked={stylusOnly}
                onChange={(e) => setStylusOnly(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-blue-600"
              />
            </label>

            <div className={`my-2.5 h-px ${darkMode ? 'bg-zinc-800' : 'bg-zinc-200/80'}`} />

            <label className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium">{t.settings.language}</span>
              <select
                value={locale}
                aria-label={t.settings.language}
                onChange={(e) => setLocale(e.target.value as SupportedLocale)}
                className={`h-7 rounded-lg border py-0 px-2 text-xs leading-7 outline-none ${
                  darkMode
                    ? 'border-zinc-700 bg-zinc-800 text-zinc-100'
                    : 'border-zinc-200 bg-zinc-50 text-zinc-800'
                }`}
              >
                {LOCALE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.nativeLabel}
                  </option>
                ))}
              </select>
            </label>

            <div className={`my-2.5 h-px ${darkMode ? 'bg-zinc-800' : 'bg-zinc-200/80'}`} />

            <div className="space-y-2">
              <div className="text-xs font-medium">{t.settings.aiProvider}</div>

              <div
                className={`grid grid-cols-3 gap-1 rounded-lg p-0.5 ${
                  darkMode ? 'bg-zinc-800/80' : 'bg-zinc-100'
                }`}
              >
                {(
                  [
                    { id: 'default', label: t.settings.aiModeDefault },
                    { id: 'byok', label: t.settings.aiModeByok },
                    { id: 'local', label: t.settings.aiModeLocal },
                  ] as { id: AiMode; label: string }[]
                ).map((modeOpt) => {
                  const active = aiConfig.mode === modeOpt.id;
                  return (
                    <button
                      key={modeOpt.id}
                      type="button"
                      onClick={() => setAiConfig({ mode: modeOpt.id })}
                      className={`rounded-md px-1.5 py-1 text-[10px] font-medium transition-colors ${
                        active
                          ? 'bg-blue-600 text-white shadow-xs'
                          : darkMode
                            ? 'text-zinc-300 hover:bg-zinc-700/70'
                            : 'text-zinc-600 hover:bg-white'
                      }`}
                    >
                      {modeOpt.label}
                    </button>
                  );
                })}
              </div>

              {aiConfig.mode === 'default' && (
                <p className={`text-[10px] leading-snug ${darkMode ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {t.settings.aiDefaultHint}
                </p>
              )}

              {aiConfig.mode === 'byok' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] opacity-80">{t.settings.aiPreset}</span>
                    <select
                      aria-label={t.settings.aiPreset}
                      value={aiConfig.byokPreset}
                      onChange={(e) => {
                        const preset = e.target.value as AiByokPreset;
                        const info = AI_BYOK_PRESETS[preset];
                        setAiConfig({
                          byokPreset: preset,
                          byokBaseUrl: info.baseUrl,
                          byokModel: info.defaultModel,
                        });
                      }}
                      className={`h-7 flex-1 rounded-lg border px-2 text-[11px] outline-none ${
                        darkMode
                          ? 'border-zinc-700 bg-zinc-800 text-zinc-100'
                          : 'border-zinc-200 bg-zinc-50 text-zinc-800'
                      }`}
                    >
                      {(Object.keys(AI_BYOK_PRESETS) as AiByokPreset[]).map((key) => (
                        <option key={key} value={key}>
                          {AI_BYOK_PRESETS[key].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <input
                    type="url"
                    value={aiConfig.byokBaseUrl}
                    onChange={(e) => setAiConfig({ byokBaseUrl: e.target.value })}
                    placeholder={`${t.settings.aiBaseUrl} (https://...)`}
                    aria-label={t.settings.aiBaseUrl}
                    className={`h-7 w-full rounded-lg border px-2 text-[11px] outline-none focus:ring-2 focus:ring-blue-500/40 ${
                      darkMode
                        ? 'border-zinc-700 bg-zinc-800 text-zinc-100 placeholder:text-zinc-500'
                        : 'border-zinc-200 bg-zinc-50 text-zinc-800 placeholder:text-zinc-400'
                    }`}
                  />

                  <input
                    type="text"
                    value={aiConfig.byokModel}
                    onChange={(e) => setAiConfig({ byokModel: e.target.value })}
                    placeholder={t.settings.aiModel}
                    aria-label={t.settings.aiModel}
                    className={`h-7 w-full rounded-lg border px-2 text-[11px] outline-none focus:ring-2 focus:ring-blue-500/40 ${
                      darkMode
                        ? 'border-zinc-700 bg-zinc-800 text-zinc-100 placeholder:text-zinc-500'
                        : 'border-zinc-200 bg-zinc-50 text-zinc-800 placeholder:text-zinc-400'
                    }`}
                  />

                  <div className="relative flex items-center">
                    <input
                      type={showByok ? 'text' : 'password'}
                      value={aiConfig.byokApiKey}
                      onChange={(e) => setAiConfig({ byokApiKey: e.target.value.trim() })}
                      placeholder={t.settings.aiApiKeyPlaceholder}
                      aria-label={t.settings.aiApiKey}
                      className={`h-7 w-full rounded-lg border pe-7 ps-2 text-[11px] outline-none focus:ring-2 focus:ring-blue-500/40 ${
                        darkMode
                          ? 'border-zinc-700 bg-zinc-800 text-zinc-100 placeholder:text-zinc-500'
                          : 'border-zinc-200 bg-zinc-50 text-zinc-800 placeholder:text-zinc-400'
                      }`}
                    />
                    <button
                      type="button"
                      aria-label="Toggle API key visibility"
                      onClick={() => setShowByok((s) => !s)}
                      className={`absolute end-1.5 ${
                        darkMode ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-800'
                      }`}
                    >
                      {showByok ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              )}

              {aiConfig.mode === 'local' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] opacity-80">{t.settings.aiPreset}</span>
                    <select
                      aria-label={t.settings.aiPreset}
                      value={aiConfig.localPreset}
                      onChange={(e) => {
                        const preset = e.target.value as AiLocalPreset;
                        const info = AI_LOCAL_PRESETS[preset];
                        setAiConfig({
                          localPreset: preset,
                          localBaseUrl: info.baseUrl,
                          localModel: info.defaultModel,
                        });
                      }}
                      className={`h-7 flex-1 rounded-lg border px-2 text-[11px] outline-none ${
                        darkMode
                          ? 'border-zinc-700 bg-zinc-800 text-zinc-100'
                          : 'border-zinc-200 bg-zinc-50 text-zinc-800'
                      }`}
                    >
                      {(Object.keys(AI_LOCAL_PRESETS) as AiLocalPreset[]).map((key) => (
                        <option key={key} value={key}>
                          {AI_LOCAL_PRESETS[key].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <input
                    type="url"
                    value={aiConfig.localBaseUrl}
                    onChange={(e) => setAiConfig({ localBaseUrl: e.target.value })}
                    placeholder={t.settings.aiBaseUrl}
                    aria-label={t.settings.aiBaseUrl}
                    className={`h-7 w-full rounded-lg border px-2 text-[11px] outline-none focus:ring-2 focus:ring-blue-500/40 ${
                      darkMode
                        ? 'border-zinc-700 bg-zinc-800 text-zinc-100 placeholder:text-zinc-500'
                        : 'border-zinc-200 bg-zinc-50 text-zinc-800 placeholder:text-zinc-400'
                    }`}
                  />

                  <input
                    type="text"
                    value={aiConfig.localModel}
                    onChange={(e) => setAiConfig({ localModel: e.target.value })}
                    placeholder="gemma4 / qwen3.5"
                    aria-label={t.settings.aiModel}
                    className={`h-7 w-full rounded-lg border px-2 text-[11px] outline-none focus:ring-2 focus:ring-blue-500/40 ${
                      darkMode
                        ? 'border-zinc-700 bg-zinc-800 text-zinc-100 placeholder:text-zinc-500'
                        : 'border-zinc-200 bg-zinc-50 text-zinc-800 placeholder:text-zinc-400'
                    }`}
                  />

                  <p className={`text-[10px] leading-snug ${darkMode ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {t.settings.aiLocalHint}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
