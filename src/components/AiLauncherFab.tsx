import { Sparkles } from 'lucide-react';
import { useTranslation } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';

export function AiLauncherFab() {
  const { t } = useTranslation();
  const aiPanelOpen = useWhiteboardStore((s) => s.aiPanelOpen);
  const toggleAiPanel = useWhiteboardStore((s) => s.toggleAiPanel);
  const theme = useWhiteboardStore((s) => s.theme);

  const darkMode = theme === 'dark';

  return (
    <div
      style={{
        right: 'max(0.75rem, env(safe-area-inset-right))',
      }}
      className={`pointer-events-auto fixed bottom-[calc(max(1rem,env(safe-area-inset-bottom))+7.15rem)] z-30 items-center xl:bottom-[calc(max(1rem,env(safe-area-inset-bottom))+3.25rem)] ${
        aiPanelOpen ? 'hidden sm:flex' : 'flex'
      }`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={toggleAiPanel}
        aria-label={t.ai.title}
        aria-pressed={aiPanelOpen}
        className={`group relative flex h-11 w-11 items-center justify-center rounded-full border shadow-lg backdrop-blur-md transition-all duration-150 hover:scale-105 active:scale-95 ${
          aiPanelOpen
            ? 'border-blue-400 bg-blue-600 text-white ring-4 ring-blue-500/25'
            : darkMode
              ? 'border-zinc-700/80 bg-zinc-900/90 text-blue-400 hover:border-blue-500/60 hover:bg-zinc-800'
              : 'border-zinc-200/90 bg-white/92 text-blue-600 hover:border-blue-400 hover:bg-blue-50/80'
        }`}
      >
        <Sparkles className="h-5 w-5" />
        {!aiPanelOpen && (
          <span
            className={`pointer-events-none absolute right-full mr-2.5 hidden whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-medium opacity-0 shadow-md backdrop-blur-md transition-all duration-150 group-hover:opacity-100 sm:block ${
              darkMode
                ? 'border-zinc-700/80 bg-zinc-900/95 text-zinc-100'
                : 'border-zinc-200 bg-white/95 text-zinc-800'
            }`}
          >
            {t.ai.title}
          </span>
        )}
      </button>
    </div>
  );
}
