import { Plus, X } from 'lucide-react';
import { useTranslation } from '../i18n';
import type { SyncStatus } from '../storage/boardDb';
import { useWhiteboardStore } from '../store/whiteboardStore';

interface BoardSwitcherDrawerProps {
  open: boolean;
  onClose: () => void;
}

function SyncStatusDot({ status }: { status: SyncStatus }) {
  const { t } = useTranslation();
  const color =
    status === 'synced'
      ? 'bg-emerald-500'
      : status === 'pending'
        ? 'bg-amber-500'
        : 'bg-zinc-400';
  const label = t.gallery.syncStatus[status];

  return <span title={label} aria-label={label} className={`h-2 w-2 shrink-0 rounded-full ${color}`} />;
}

export function BoardSwitcherDrawer({ open, onClose }: BoardSwitcherDrawerProps) {
  const { t } = useTranslation();
  const boards = useWhiteboardStore((s) => s.boards);
  const activeBoardId = useWhiteboardStore((s) => s.activeBoardId);
  const theme = useWhiteboardStore((s) => s.theme);
  const openBoard = useWhiteboardStore((s) => s.openBoard);
  const createNewBoard = useWhiteboardStore((s) => s.createNewBoard);

  const darkMode = theme === 'dark';

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/35 backdrop-blur-[1px]" onClick={onClose} />

      {/* Slide-over Panel */}
      <aside
        role="dialog"
        aria-modal="true"
        data-canvas-ui="modal"
        aria-label={t.gallery.title}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }
        }}
        style={{
          paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
          paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
          paddingInlineStart: 'env(safe-area-inset-left)',
        }}
        className={`relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-e shadow-2xl backdrop-blur-xl transition-colors ${
          darkMode
            ? 'border-zinc-800 bg-zinc-900/95 text-zinc-100'
            : 'border-zinc-200 bg-white/95 text-zinc-900'
        }`}
      >
        <div
          className={`flex items-center justify-between border-b px-4 pb-3 ${
            darkMode ? 'border-zinc-800' : 'border-zinc-200/80'
          }`}
        >
          <span className="text-sm font-semibold">{t.gallery.title}</span>
          <button
            type="button"
            aria-label={t.gallery.actions.closeSwitcher}
            onClick={onClose}
            className={`rounded-lg p-1.5 transition-colors ${
              darkMode ? 'text-zinc-400 hover:bg-zinc-800' : 'text-zinc-500 hover:bg-zinc-100'
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={() => {
              onClose();
              void createNewBoard(t.gallery.untitledBoard);
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            <span>{t.gallery.newBoard}</span>
          </button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto px-3 pb-3">
          {boards.map((board) => {
            const isActive = board.id === activeBoardId;
            return (
              <button
                key={board.id}
                type="button"
                onClick={() => {
                  onClose();
                  void openBoard(board.id);
                }}
                className={`flex w-full items-center gap-2.5 rounded-xl border p-2 text-start transition-colors ${
                  isActive
                    ? darkMode
                      ? 'border-blue-500/60 bg-blue-500/15'
                      : 'border-blue-500/50 bg-blue-50/80'
                    : darkMode
                      ? 'border-zinc-800 bg-zinc-800/40 hover:bg-zinc-800'
                      : 'border-zinc-200/80 bg-zinc-50/70 hover:bg-zinc-100'
                }`}
              >
                <div
                  className={`h-11 w-16 shrink-0 overflow-hidden rounded-lg border ${
                    darkMode ? 'border-zinc-700 bg-[#141519]' : 'border-zinc-200 bg-white'
                  }`}
                >
                  {board.thumbnail ? (
                    <img
                      src={board.thumbnail}
                      alt={board.title}
                      className="h-full w-full object-cover"
                    />
                  ) : null}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <SyncStatusDot status={board.syncStatus} />
                    <span className="truncate text-xs font-semibold">{board.title}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
