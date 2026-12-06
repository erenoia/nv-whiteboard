import { Maximize2, Minus, Plus } from 'lucide-react';
import { useTranslation } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';

export function ZoomControls() {
  const { t } = useTranslation();
  const zoom = useWhiteboardStore((s) => s.camera.zoom);
  const theme = useWhiteboardStore((s) => s.theme);
  const zoomAtScreenPoint = useWhiteboardStore((s) => s.zoomAtScreenPoint);
  const resetZoom = useWhiteboardStore((s) => s.resetZoom);
  const fitToContent = useWhiteboardStore((s) => s.fitToContent);

  const darkMode = theme === 'dark';
  const zoomPercent = Math.round(zoom * 100);

  const stepZoom = (factor: number) => {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    zoomAtScreenPoint(zoom * factor, cx, cy);
  };

  return (
    <div
      style={{
        right: 'max(0.75rem, env(safe-area-inset-right))',
      }}
      className="pointer-events-auto fixed bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4.15rem)] z-20 flex xl:bottom-[max(1rem,env(safe-area-inset-bottom))]"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className={`flex items-center rounded-full border p-1 shadow-sm backdrop-blur-md transition-colors ${
          darkMode
            ? 'border-zinc-700/80 bg-zinc-900/85 text-zinc-200'
            : 'border-zinc-200/90 bg-white/88 text-zinc-700'
        }`}
      >
        <button
          type="button"
          title={t.zoom.zoomOut}
          aria-label={t.zoom.zoomOut}
          onClick={() => stepZoom(1 / 1.25)}
          className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
            darkMode ? 'hover:bg-zinc-800' : 'hover:bg-zinc-100'
          }`}
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          title={t.zoom.reset}
          aria-label={t.zoom.reset}
          onClick={() => resetZoom(window.innerWidth, window.innerHeight)}
          className={`min-w-[52px] rounded-full px-2 py-1 text-center font-mono text-xs font-medium transition-colors ${
            darkMode ? 'hover:bg-zinc-800' : 'hover:bg-zinc-100'
          }`}
        >
          {zoomPercent}%
        </button>

        <button
          type="button"
          title={t.zoom.zoomIn}
          aria-label={t.zoom.zoomIn}
          onClick={() => stepZoom(1.25)}
          className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
            darkMode ? 'hover:bg-zinc-800' : 'hover:bg-zinc-100'
          }`}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        <div
          className={`mx-0.5 h-4 w-px ${darkMode ? 'bg-zinc-700' : 'bg-zinc-200'}`}
          aria-hidden="true"
        />

        <button
          type="button"
          title={`${t.zoom.fitToContent} (F)`}
          aria-label={t.zoom.fitToContent}
          onClick={() => fitToContent(window.innerWidth, window.innerHeight)}
          className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
            darkMode ? 'hover:bg-zinc-800' : 'hover:bg-zinc-100'
          }`}
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
