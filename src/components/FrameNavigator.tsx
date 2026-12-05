import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo } from 'react';
import { screenToWorld, type FrameElement } from '../engine';
import { useTranslation } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';

export function FrameNavigator() {
  const { t } = useTranslation();
  const elements = useWhiteboardStore((s) => s.elements);
  const camera = useWhiteboardStore((s) => s.camera);
  const theme = useWhiteboardStore((s) => s.theme);
  const jumpToFrame = useWhiteboardStore((s) => s.jumpToFrame);

  const frames = useMemo(() => {
    return elements
      .filter((el): el is FrameElement => el.type === 'frame')
      .sort((a, b) => a.pageNumber - b.pageNumber || a.y - b.y || a.x - b.x);
  }, [elements]);

  if (frames.length === 0) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const [viewCx, viewCy] = screenToWorld(vw / 2, vh / 2, camera);

  let activeIndex = 0;
  let bestDist = Infinity;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const fcx = f.x + f.width / 2;
    const fcy = f.y + f.height / 2;
    const dist = Math.hypot(fcx - viewCx, fcy - viewCy);
    if (dist < bestDist) {
      bestDist = dist;
      activeIndex = i;
    }
  }

  const darkMode = theme === 'dark';
  const currentFrame = frames[activeIndex];

  const stepFrame = (delta: number) => {
    const nextIdx = (activeIndex + delta + frames.length) % frames.length;
    jumpToFrame(frames[nextIdx].id, window.innerWidth, window.innerHeight);
  };

  return (
    <div
      style={{
        bottom: 'max(1rem, env(safe-area-inset-bottom))',
        left: 'max(0.75rem, env(safe-area-inset-left))',
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className="pointer-events-auto fixed z-20 hidden sm:flex"
    >
      <div
        className={`flex items-center gap-0.5 rounded-full border p-1 shadow-sm backdrop-blur-md ${
          darkMode
            ? 'border-zinc-700/80 bg-zinc-900/85 text-zinc-200'
            : 'border-zinc-200/90 bg-white/88 text-zinc-700'
        }`}
      >
        <button
          type="button"
          title={t.a4Frame.prevPage}
          aria-label={t.a4Frame.prevPage}
          onClick={() => stepFrame(-1)}
          className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
            darkMode ? 'hover:bg-zinc-800' : 'hover:bg-zinc-100'
          }`}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          title={currentFrame.title || `Page ${activeIndex + 1}`}
          onClick={() => jumpToFrame(currentFrame.id, window.innerWidth, window.innerHeight)}
          className={`min-w-[54px] rounded-full px-2 py-1 text-center font-mono text-xs font-medium transition-colors ${
            darkMode ? 'hover:bg-zinc-800' : 'hover:bg-zinc-100'
          }`}
        >
          {activeIndex + 1} / {frames.length}
        </button>

        <button
          type="button"
          title={t.a4Frame.nextPage}
          aria-label={t.a4Frame.nextPage}
          onClick={() => stepFrame(1)}
          className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
            darkMode ? 'hover:bg-zinc-800' : 'hover:bg-zinc-100'
          }`}
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
