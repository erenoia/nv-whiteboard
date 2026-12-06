import { useEffect } from 'react';
import {
  Eraser,
  GitBranch,
  Lightbulb,
  MousePointerClick,
  Shapes,
  Sparkles,
  X,
} from 'lucide-react';
import { useTranslation } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';

export const TIPS_SEEN_STORAGE_KEY = 'erenoia-whiteboard-tips-seen-v1';

interface QuickTipsModalProps {
  open: boolean;
  onClose: () => void;
}

export function QuickTipsModal({ open, onClose }: QuickTipsModalProps) {
  const { t, dir } = useTranslation();
  const theme = useWhiteboardStore((s) => s.theme);
  const darkMode = theme === 'dark';

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const items = [
    {
      icon: Eraser,
      accent: darkMode ? 'bg-rose-500/15 text-rose-300' : 'bg-rose-50 text-rose-600',
      title: t.tips.scribbleTitle,
      desc: t.tips.scribbleDesc,
    },
    {
      icon: Shapes,
      accent: darkMode ? 'bg-blue-500/15 text-blue-300' : 'bg-blue-50 text-blue-600',
      title: t.tips.snapTitle,
      desc: t.tips.snapDesc,
    },
    {
      icon: GitBranch,
      accent: darkMode ? 'bg-emerald-500/15 text-emerald-300' : 'bg-emerald-50 text-emerald-600',
      title: t.tips.connectorsTitle,
      desc: t.tips.connectorsDesc,
    },
    {
      icon: MousePointerClick,
      accent: darkMode ? 'bg-amber-500/15 text-amber-300' : 'bg-amber-50 text-amber-600',
      title: t.tips.toolsTitle,
      desc: t.tips.toolsDesc,
    },
    {
      icon: Sparkles,
      accent: darkMode ? 'bg-purple-500/15 text-purple-300' : 'bg-purple-50 text-purple-600',
      title: t.tips.studyTitle,
      desc: t.tips.studyDesc,
    },
  ];

  return (
    <div
      dir={dir}
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-tips-title"
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border shadow-2xl ${
          darkMode
            ? 'border-zinc-700/90 bg-zinc-900 text-zinc-100'
            : 'border-zinc-200 bg-white text-zinc-900'
        }`}
      >
        <div
          className={`flex items-start justify-between gap-3 border-b px-5 py-4 ${
            darkMode ? 'border-zinc-800' : 'border-zinc-100'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl ${
                darkMode ? 'bg-blue-500/20 text-blue-300' : 'bg-blue-50 text-blue-600'
              }`}
            >
              <Lightbulb className="h-5 w-5" />
            </span>
            <div>
              <h2 id="quick-tips-title" className="text-base font-bold leading-snug">
                {t.tips.title}
              </h2>
              <p className={`text-xs ${darkMode ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {t.tips.subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.tips.close}
            className={`rounded-full p-1.5 transition-colors ${
              darkMode
                ? 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                : 'text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700'
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5 overflow-y-auto px-5 py-4">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className={`flex items-start gap-3 rounded-2xl border p-3 ${
                  darkMode
                    ? 'border-zinc-800/90 bg-zinc-800/40'
                    : 'border-zinc-200/80 bg-zinc-50/70'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${item.accent}`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold sm:text-sm">{item.title}</div>
                  <p
                    className={`mt-0.5 text-[11px] leading-relaxed sm:text-xs ${
                      darkMode ? 'text-zinc-300' : 'text-zinc-600'
                    }`}
                  >
                    {item.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div
          className={`flex items-center justify-end border-t px-5 py-3.5 ${
            darkMode ? 'border-zinc-800' : 'border-zinc-100'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 active:scale-[0.98] sm:text-sm"
          >
            {t.tips.cta}
          </button>
        </div>
      </div>
    </div>
  );
}
