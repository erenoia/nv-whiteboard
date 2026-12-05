import { useState } from 'react';
import { ArrowLeft, PanelLeft, WifiOff } from 'lucide-react';
import { useTranslation } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';
import { AppLogo } from './AppLogo';
import { BoardSwitcherDrawer } from './BoardSwitcherDrawer';
import { ExportMenu } from './ExportMenu';

export function EditorHeader() {
  const { t } = useTranslation();
  const theme = useWhiteboardStore((s) => s.theme);
  const isOnline = useWhiteboardStore((s) => s.isOnline);
  const activeBoardTitle = useWhiteboardStore((s) => s.activeBoardTitle);
  const returnToGallery = useWhiteboardStore((s) => s.returnToGallery);
  const setActiveBoardTitle = useWhiteboardStore((s) => s.setActiveBoardTitle);

  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(activeBoardTitle);
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const darkMode = theme === 'dark';

  const commitTitle = () => {
    setEditingTitle(false);
    if (draftTitle.trim()) {
      setActiveBoardTitle(draftTitle);
    } else {
      setDraftTitle(activeBoardTitle);
    }
  };

  return (
    <>
      <div
        style={{
          top: 'max(0.875rem, env(safe-area-inset-top))',
          left: 'max(0.875rem, env(safe-area-inset-left))',
        }}
        className="pointer-events-auto fixed z-30 flex items-center gap-1.5 sm:gap-2"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Back to Boards */}
        <button
          type="button"
          title={t.gallery.actions.backToBoards}
          aria-label={t.gallery.actions.backToBoards}
          onClick={() => void returnToGallery()}
          className={`flex h-9 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium shadow-sm backdrop-blur-md transition-colors sm:px-3 ${
            darkMode
              ? 'border-zinc-700/80 bg-zinc-900/85 text-zinc-200 hover:bg-zinc-800'
              : 'border-zinc-200/90 bg-white/88 text-zinc-700 hover:bg-zinc-100'
          }`}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span className="hidden md:inline">{t.gallery.actions.backToBoards}</span>
        </button>

        {/* Mini Board Switcher Trigger */}
        <button
          type="button"
          title={t.gallery.actions.switchBoard}
          aria-label={t.gallery.actions.switchBoard}
          onClick={() => setSwitcherOpen(true)}
          className={`flex h-9 w-9 items-center justify-center rounded-full border shadow-sm backdrop-blur-md transition-colors ${
            darkMode
              ? 'border-zinc-700/80 bg-zinc-900/85 text-zinc-200 hover:bg-zinc-800'
              : 'border-zinc-200/90 bg-white/88 text-zinc-700 hover:bg-zinc-100'
          }`}
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </button>

        {/* Brand Badge (hidden on narrow mobile to keep header clean) */}
        <AppLogo darkMode={darkMode} className="hidden lg:inline-flex" />

        {/* Inline Editable Board Title */}
        {editingTitle ? (
          <input
            type="text"
            autoFocus
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitTitle();
              else if (e.key === 'Escape') {
                setDraftTitle(activeBoardTitle);
                setEditingTitle(false);
              }
            }}
            onBlur={commitTitle}
            className={`h-9 w-32 rounded-full border px-3 text-xs font-semibold outline-none focus:ring-2 focus:ring-blue-500/40 sm:w-44 ${
              darkMode
                ? 'border-zinc-700 bg-zinc-900/95 text-zinc-100'
                : 'border-zinc-300 bg-white text-zinc-900'
            }`}
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setDraftTitle(activeBoardTitle);
              setEditingTitle(true);
            }}
            title={t.gallery.actions.rename}
            className={`h-9 max-w-[82px] truncate rounded-full border px-2.5 text-xs font-semibold shadow-sm backdrop-blur-md transition-colors sm:max-w-[200px] sm:px-3 ${
              darkMode
                ? 'border-zinc-700/80 bg-zinc-900/85 text-zinc-100 hover:bg-zinc-800'
                : 'border-zinc-200/90 bg-white/88 text-zinc-800 hover:bg-zinc-100'
            }`}
          >
            {activeBoardTitle}
          </button>
        )}

        {/* Compact Export Menu */}
        <ExportMenu />

        {/* Subtle Offline Pill when offline */}
        {!isOnline && (
          <span
            className={`hidden h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium shadow-sm backdrop-blur-md sm:inline-flex ${
              darkMode
                ? 'border-zinc-700/80 bg-zinc-900/85 text-zinc-300'
                : 'border-zinc-200/90 bg-white/88 text-zinc-600'
            }`}
          >
            <WifiOff className="h-3.5 w-3.5" />
            <span>{t.sync.offlineBadge}</span>
          </span>
        )}
      </div>

      <BoardSwitcherDrawer open={switcherOpen} onClose={() => setSwitcherOpen(false)} />
    </>
  );
}
