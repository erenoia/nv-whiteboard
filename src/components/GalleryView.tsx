import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  CloudOff,
  Copy,
  Folder,
  FolderSearch,
  Globe,
  Moon,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { LOCALE_OPTIONS, useTranslation, type SupportedLocale } from '../i18n';
import type { BoardRecord, SyncStatus } from '../storage/boardDb';
import { decompressBoardFromGzip, getImportErrorMessage } from '../storage/compression';
import { collectFilesFromDirectoryHandle } from '../storage/folderScanner';
import { useWhiteboardStore } from '../store/whiteboardStore';
import { isNativeCapacitor } from '../utils/apiBase';
import { AppLogo } from './AppLogo';
import { DriveConnectBanner, GallerySyncHeaderControls } from './SyncControls';

function SyncBadge({ status, darkMode }: { status: SyncStatus; darkMode: boolean }) {
  const { t } = useTranslation();

  if (status === 'synced') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
          darkMode ? 'bg-emerald-500/15 text-emerald-300' : 'bg-emerald-50 text-emerald-700'
        }`}
      >
        <Cloud className="h-3 w-3" />
        {t.gallery.syncStatus.synced}
      </span>
    );
  }

  if (status === 'pending') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
          darkMode ? 'bg-amber-500/15 text-amber-300' : 'bg-amber-50 text-amber-700'
        }`}
      >
        <RefreshCw className="h-3 w-3" />
        {t.gallery.syncStatus.pending}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
        darkMode ? 'bg-zinc-800 text-zinc-400' : 'bg-zinc-100 text-zinc-600'
      }`}
    >
      <CloudOff className="h-3 w-3" />
      {t.gallery.syncStatus.local}
    </span>
  );
}

const TAG_BADGE_COLORS = [
  { light: 'bg-blue-50 text-blue-700 border-blue-200', dark: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  { light: 'bg-purple-50 text-purple-700 border-purple-200', dark: 'bg-purple-500/15 text-purple-300 border-purple-500/30' },
  { light: 'bg-emerald-50 text-emerald-700 border-emerald-200', dark: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  { light: 'bg-amber-50 text-amber-700 border-amber-200', dark: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  { light: 'bg-rose-50 text-rose-700 border-rose-200', dark: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
] as const;

function getTagStyle(tag: string, darkMode: boolean): string {
  let hash = 0;
  for (let i = 0; i < tag.length; i++) {
    hash = (hash * 31 + tag.charCodeAt(i)) | 0;
  }
  const palette = TAG_BADGE_COLORS[Math.abs(hash) % TAG_BADGE_COLORS.length];
  return darkMode ? palette.dark : palette.light;
}

interface GalleryViewProps {
  onOpenPrivacy: () => void;
}

export function GalleryView({ onOpenPrivacy }: GalleryViewProps) {
  const { t, locale, setLocale, format } = useTranslation();
  const boards = useWhiteboardStore((s) => s.boards);
  const boardsLoading = useWhiteboardStore((s) => s.boardsLoading);
  const theme = useWhiteboardStore((s) => s.theme);
  const createNewBoard = useWhiteboardStore((s) => s.createNewBoard);
  const openBoard = useWhiteboardStore((s) => s.openBoard);
  const renameBoard = useWhiteboardStore((s) => s.renameBoard);
  const toggleBoardPinned = useWhiteboardStore((s) => s.toggleBoardPinned);
  const updateBoardTags = useWhiteboardStore((s) => s.updateBoardTags);
  const setBoardFolder = useWhiteboardStore((s) => s.setBoardFolder);
  const scanAndImportFiles = useWhiteboardStore((s) => s.scanAndImportFiles);
  const duplicateBoard = useWhiteboardStore((s) => s.duplicateBoard);
  const deleteBoard = useWhiteboardStore((s) => s.deleteBoard);
  const importBoardArchive = useWhiteboardStore((s) => s.importBoardArchive);
  const toggleTheme = useWhiteboardStore((s) => s.toggleTheme);

  const darkMode = theme === 'dark';

  const [searchQuery, setSearchQuery] = useState('');
  const [activeFolderFilter, setActiveFolderFilter] = useState<string>('__all__');
  const [customFolders, setCustomFolders] = useState<string[]>([]);
  const [addingFolder, setAddingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const [addingTagBoardId, setAddingTagBoardId] = useState<string | null>(null);
  const [newTagText, setNewTagText] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteBoard, setConfirmDeleteBoard] = useState<BoardRecord | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [scanBanner, setScanBanner] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const allFolders = useMemo(() => {
    const set = new Set<string>(customFolders);
    for (const b of boards) {
      if (b.folder) set.add(b.folder);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [boards, customFolders]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const b of boards) {
      if (b.tags) {
        for (const tag of b.tags) set.add(tag);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [boards]);

  const filteredBoards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = boards.filter((b) => {
      if (activeFolderFilter === '__uncategorized__') {
        if (b.folder) return false;
      } else if (activeFolderFilter !== '__all__') {
        if (b.folder !== activeFolderFilter) return false;
      }
      if (activeTagFilter && !(b.tags && b.tags.includes(activeTagFilter))) {
        return false;
      }
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        Boolean(b.folder?.toLowerCase().includes(q)) ||
        Boolean(b.tags?.some((tag) => tag.toLowerCase().includes(q)))
      );
    });
    // Sort pinned boards to top while preserving updatedAt order
    return [...list].sort((a, b) => {
      const pDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
      if (pDiff !== 0) return pDiff;
      return b.updatedAt - a.updatedAt;
    });
  }, [boards, searchQuery, activeTagFilter, activeFolderFilter]);

  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
    []
  );

  const startRename = (board: BoardRecord) => {
    setEditingId(board.id);
    setEditingTitle(board.title);
  };

  const commitRename = async (id: string) => {
    const trimmed = editingTitle.trim();
    setEditingId(null);
    if (trimmed) {
      await renameBoard(id, trimmed);
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    try {
      const buffer = await file.arrayBuffer();
      const decoded = await decompressBoardFromGzip(buffer);
      await importBoardArchive(decoded, true);
    } catch (err) {
      setImportError(getImportErrorMessage(err, t.exportMenu));
    }
  };

  const handleScanFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setScanning(true);
    setScanBanner(null);
    try {
      const { importedCount } = await scanAndImportFiles(files);
      setScanBanner(
        importedCount > 0
          ? format(t.gallery.scanSummary, { count: importedCount })
          : t.gallery.scanNoNew
      );
    } finally {
      setScanning(false);
    }
  };

  const handleScanFolderClick = async () => {
    const picker = (
      window as unknown as {
        showDirectoryPicker?: (opts?: { mode?: 'read' }) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;

    if (typeof picker === 'function') {
      try {
        const dirHandle = await picker({ mode: 'read' });
        setScanning(true);
        const files = await collectFilesFromDirectoryHandle(dirHandle);
        await handleScanFiles(files);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setScanning(false);
          return;
        }
        setScanning(false);
      }
    }

    folderInputRef.current?.click();
  };

  return (
    <div
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
      className={`flex h-[100dvh] w-screen flex-col overflow-hidden transition-colors ${
        darkMode ? 'bg-[#141519] text-zinc-100' : 'bg-zinc-50 text-zinc-900'
      }`}
    >
      {/* Top Header */}
      <header
        className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-6 ${
          darkMode ? 'border-zinc-800/90 bg-zinc-900/70' : 'border-zinc-200/80 bg-white/85'
        } backdrop-blur-md`}
      >
        <div className="flex items-center gap-3">
          <AppLogo darkMode={darkMode} />
        </div>

        <div className="flex flex-1 items-center justify-end gap-2 sm:gap-2.5">
          {/* Search Bar */}
          <div className="relative w-full max-w-[220px]">
            <Search
              className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-zinc-400"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.gallery.searchPlaceholder}
              aria-label={t.gallery.searchPlaceholder}
              className={`h-9 w-full rounded-full border pe-8 ps-9 text-sm outline-none transition-colors focus:ring-2 focus:ring-blue-500/40 ${
                darkMode
                  ? 'border-zinc-700 bg-zinc-800/90 text-zinc-100 placeholder:text-zinc-500'
                  : 'border-zinc-200 bg-white text-zinc-800 placeholder:text-zinc-400'
              }`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute top-1/2 end-2.5 -translate-y-1/2 rounded-full p-0.5 text-zinc-400 hover:text-zinc-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Scan / Import Folder */}
          <input
            ref={folderInputRef}
            type="file"
            multiple
            {...(isNativeCapacitor() ? {} : { webkitdirectory: '' })}
            className="hidden"
            onChange={(e) => {
              const list = e.target.files ? Array.from(e.target.files) : [];
              e.target.value = '';
              void handleScanFiles(list);
            }}
          />
          <button
            type="button"
            disabled={scanning}
            onClick={() => void handleScanFolderClick()}
            title={t.gallery.actions.scanFolder}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
              darkMode
                ? 'border-zinc-700 bg-zinc-800/80 text-zinc-200 hover:bg-zinc-700'
                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            <FolderSearch className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t.gallery.actions.scanFolder}</span>
          </button>

          {/* Import .vn.gz (also accepts legacy .nvn.gz) */}
          <input
            ref={fileInputRef}
            type="file"
            accept={isNativeCapacitor() ? undefined : '.gz,.vn.gz,.nvn.gz'}
            className="hidden"
            onChange={(e) => {
              void handleImportFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title={t.gallery.actions.importBackup}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
              darkMode
                ? 'border-zinc-700 bg-zinc-800/80 text-zinc-200 hover:bg-zinc-700'
                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">{t.gallery.actions.importBackup}</span>
          </button>

          {/* Connectivity / Google Drive Sync Controls */}
          <GallerySyncHeaderControls />

          {/* Language Switcher */}
          <div className="relative flex items-center">
            <Globe className="pointer-events-none absolute start-2.5 h-3.5 w-3.5 opacity-60" />
            <select
              value={locale}
              aria-label={t.settings.language}
              onChange={(e) => setLocale(e.target.value as SupportedLocale)}
              className={`h-9 cursor-pointer rounded-full border py-0 pe-3 ps-7 text-xs font-medium leading-9 outline-none transition-colors ${
                darkMode
                  ? 'border-zinc-700 bg-zinc-800/80 text-zinc-200 hover:bg-zinc-700'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
              }`}
            >
              {LOCALE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.nativeLabel}
                </option>
              ))}
            </select>
          </div>

          {/* Theme Toggle */}
          <button
            type="button"
            title={darkMode ? t.background.lightMode : t.background.darkMode}
            aria-label={darkMode ? t.background.lightMode : t.background.darkMode}
            onClick={toggleTheme}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors ${
              darkMode
                ? 'border-zinc-700 bg-zinc-800/80 text-amber-300 hover:bg-zinc-700'
                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Main Scrollable Grid */}
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <DriveConnectBanner />

          <div className="mb-4 flex items-center justify-between">
            <h1 className="text-xl font-semibold tracking-tight">{t.gallery.title}</h1>
          </div>

          {/* Board Folders Bar */}
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveFolderFilter('__all__')}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                activeFolderFilter === '__all__'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : darkMode
                    ? 'border-zinc-700 bg-zinc-800/70 text-zinc-300 hover:bg-zinc-800'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
              }`}
            >
              <Folder className="h-3.5 w-3.5" />
              {t.gallery.allFolders}
            </button>
            {allFolders.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveFolderFilter('__uncategorized__')}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeFolderFilter === '__uncategorized__'
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : darkMode
                      ? 'border-zinc-700 bg-zinc-800/70 text-zinc-300 hover:bg-zinc-800'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
                }`}
              >
                {t.gallery.uncategorized}
              </button>
            )}
            {allFolders.map((folder) => {
              const active = activeFolderFilter === folder;
              return (
                <button
                  key={folder}
                  type="button"
                  onClick={() => setActiveFolderFilter(active ? '__all__' : folder)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : darkMode
                        ? 'border-zinc-700 bg-zinc-800/70 text-zinc-300 hover:bg-zinc-800'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
                  }`}
                >
                  <Folder className="h-3.5 w-3.5" />
                  {folder}
                </button>
              );
            })}
            {addingFolder ? (
              <input
                type="text"
                autoFocus
                value={newFolderName}
                placeholder={t.gallery.folderPlaceholder}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const trimmed = newFolderName.trim();
                    setAddingFolder(false);
                    setNewFolderName('');
                    if (trimmed) {
                      setCustomFolders((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
                      setActiveFolderFilter(trimmed);
                    }
                  } else if (e.key === 'Escape') {
                    setAddingFolder(false);
                    setNewFolderName('');
                  }
                }}
                onBlur={() => {
                  const trimmed = newFolderName.trim();
                  setAddingFolder(false);
                  setNewFolderName('');
                  if (trimmed) {
                    setCustomFolders((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
                    setActiveFolderFilter(trimmed);
                  }
                }}
                className={`h-8 w-32 rounded-xl border px-2.5 text-xs outline-none ${
                  darkMode
                    ? 'border-zinc-700 bg-zinc-800 text-zinc-100'
                    : 'border-zinc-300 bg-white text-zinc-800'
                }`}
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAddingFolder(true);
                  setNewFolderName('');
                }}
                className={`inline-flex items-center gap-1 rounded-xl border border-dashed px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  darkMode
                    ? 'border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200'
                    : 'border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-800'
                }`}
              >
                {t.gallery.newFolder}
              </button>
            )}
          </div>

          {/* 1-Click Tag Filter Pill Bar */}
          {allTags.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveTagFilter(null)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  activeTagFilter === null
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : darkMode
                      ? 'border-zinc-700 bg-zinc-800/70 text-zinc-300 hover:bg-zinc-800'
                      : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                {t.gallery.allTags}
              </button>
              {allTags.map((tag) => {
                const active = activeTagFilter === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setActiveTagFilter(active ? null : tag)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : getTagStyle(tag, darkMode)
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          )}

          {scanBanner && (
            <div
              className={`mb-4 flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs ${
                darkMode
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-700'
              }`}
            >
              <span>{scanBanner}</span>
              <button type="button" onClick={() => setScanBanner(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {importError && (
            <div className="mb-4 flex items-center justify-between rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-500">
              <span>{importError}</span>
              <button type="button" onClick={() => setImportError(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {/* + New Board Card */}
            <button
              type="button"
              onClick={() => void createNewBoard(t.gallery.untitledBoard)}
              className={`group flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-6 transition-all ${
                darkMode
                  ? 'border-zinc-700 bg-zinc-900/40 text-zinc-300 hover:border-blue-500/70 hover:bg-blue-500/10 hover:text-blue-300'
                  : 'border-zinc-300 bg-white/70 text-zinc-600 hover:border-blue-500/70 hover:bg-blue-50/60 hover:text-blue-600'
              }`}
            >
              <span
                className={`flex h-12 w-12 items-center justify-center rounded-2xl transition-transform group-hover:scale-105 ${
                  darkMode ? 'bg-blue-500/20 text-blue-400' : 'bg-blue-100 text-blue-600'
                }`}
              >
                <Plus className="h-6 w-6" />
              </span>
              <span className="text-sm font-semibold">{t.gallery.newBoard}</span>
            </button>

            {/* Saved Board Cards */}
            {!boardsLoading &&
              filteredBoards.map((board) => {
                const isEditing = editingId === board.id;

                return (
                  <article
                    key={board.id}
                    className={`group flex flex-col overflow-hidden rounded-2xl border shadow-xs transition-all hover:shadow-md ${
                      darkMode
                        ? 'border-zinc-800 bg-zinc-900/90 hover:border-zinc-700'
                        : 'border-zinc-200/90 bg-white hover:border-zinc-300'
                    }`}
                  >
                    {/* WebP Thumbnail Preview */}
                      <button
                        type="button"
                        onClick={() => void openBoard(board.id)}
                        aria-label={`${t.gallery.actions.open}: ${board.title}`}
                        className={`relative aspect-[16/10] w-full overflow-hidden border-b text-start ${
                          darkMode
                            ? 'border-zinc-800 bg-[#141519]'
                            : 'border-zinc-100 bg-white'
                        }`}
                      >
                        {board.thumbnail ? (
                          <img
                            src={board.thumbnail}
                            alt={board.title}
                            loading="lazy"
                            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-xs text-zinc-400">
                            {t.appName}
                          </div>
                        )}
                      </button>

                    {/* Card Footer */}
                    <div className="flex flex-1 flex-col justify-between p-3.5">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          {isEditing ? (
                            <div className="flex flex-1 items-center gap-1">
                              <input
                                type="text"
                                autoFocus
                                value={editingTitle}
                                onChange={(e) => setEditingTitle(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void commitRename(board.id);
                                  else if (e.key === 'Escape') setEditingId(null);
                                }}
                                onBlur={() => void commitRename(board.id)}
                                className={`w-full rounded-lg border px-2 py-1 text-sm font-semibold outline-none focus:ring-2 focus:ring-blue-500/40 ${
                                  darkMode
                                    ? 'border-zinc-700 bg-zinc-800 text-zinc-100'
                                    : 'border-zinc-300 bg-zinc-50 text-zinc-900'
                                }`}
                              />
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => void commitRename(board.id)}
                                className="rounded-lg p-1 text-blue-500 hover:bg-blue-500/10"
                              >
                                <Check className="h-4 w-4" />
                              </button>
                            </div>
                          ) : (
                            <h2
                              onDoubleClick={() => startRename(board)}
                              className="cursor-text truncate text-sm font-semibold hover:text-blue-500"
                              title={board.title}
                            >
                              {board.title}
                            </h2>
                          )}
                        </div>

                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <span
                            className={`text-[11px] ${
                              darkMode ? 'text-zinc-400' : 'text-zinc-500'
                            }`}
                          >
                            {format(t.gallery.lastModified, {
                              date: dateFormatter.format(board.updatedAt),
                            })}
                          </span>
                          <SyncBadge status={board.syncStatus} darkMode={darkMode} />
                        </div>

                        {/* Colored Tags */}
                        <div className="mt-2 flex flex-wrap items-center gap-1">
                          {(board.tags ?? []).map((tag) => (
                            <span
                              key={tag}
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${getTagStyle(
                                tag,
                                darkMode
                              )}`}
                            >
                              <span>{tag}</span>
                              <button
                                type="button"
                                aria-label={`Remove ${tag}`}
                                onClick={() =>
                                  void updateBoardTags(
                                    board.id,
                                    (board.tags ?? []).filter((tItem) => tItem !== tag)
                                  )
                                }
                                className="opacity-65 hover:opacity-100"
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            </span>
                          ))}

                          {addingTagBoardId === board.id ? (
                            <input
                              type="text"
                              autoFocus
                              value={newTagText}
                              placeholder={t.gallery.tagPlaceholder}
                              onChange={(e) => setNewTagText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  const trimmed = newTagText.trim();
                                  setAddingTagBoardId(null);
                                  setNewTagText('');
                                  if (trimmed) {
                                    void updateBoardTags(board.id, [
                                      ...(board.tags ?? []),
                                      trimmed,
                                    ]);
                                  }
                                } else if (e.key === 'Escape') {
                                  setAddingTagBoardId(null);
                                  setNewTagText('');
                                }
                              }}
                              onBlur={() => {
                                const trimmed = newTagText.trim();
                                setAddingTagBoardId(null);
                                setNewTagText('');
                                if (trimmed) {
                                  void updateBoardTags(board.id, [
                                    ...(board.tags ?? []),
                                    trimmed,
                                  ]);
                                }
                              }}
                              className={`h-5 w-20 rounded-full border px-2 text-[10px] outline-none ${
                                darkMode
                                  ? 'border-zinc-700 bg-zinc-800 text-zinc-100'
                                  : 'border-zinc-300 bg-zinc-50 text-zinc-800'
                              }`}
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setAddingTagBoardId(board.id);
                                setNewTagText('');
                              }}
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                                darkMode
                                  ? 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300'
                                  : 'text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700'
                              }`}
                            >
                              {t.gallery.addTag}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Card Actions */}
                      <div
                        className={`mt-3 flex items-center justify-between gap-1 border-t pt-2.5 ${
                          darkMode ? 'border-zinc-800/80' : 'border-zinc-100'
                        }`}
                      >
                        <select
                          aria-label={t.gallery.moveToFolder}
                          value={board.folder ?? ''}
                          onChange={(e) => void setBoardFolder(board.id, e.target.value || undefined)}
                          className={`max-w-[110px] truncate rounded-lg border px-1.5 py-1 text-[10px] font-medium outline-none ${
                            darkMode
                              ? 'border-zinc-700 bg-zinc-800 text-zinc-300'
                              : 'border-zinc-200 bg-zinc-50 text-zinc-600'
                          }`}
                        >
                          <option value="">{t.gallery.uncategorized}</option>
                          {allFolders.map((f) => (
                            <option key={f} value={f}>
                              {f}
                            </option>
                          ))}
                        </select>
                        <div className="flex items-center gap-1">
                        <button
                          type="button"
                          title={board.pinned ? t.gallery.unpinBoard : t.gallery.pinBoard}
                          aria-label={board.pinned ? t.gallery.unpinBoard : t.gallery.pinBoard}
                          aria-pressed={Boolean(board.pinned)}
                          onClick={() => void toggleBoardPinned(board.id)}
                          className={`me-auto rounded-lg p-1.5 text-xs transition-colors ${
                            board.pinned
                              ? 'text-blue-500 hover:bg-blue-500/10'
                              : darkMode
                                ? 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                                : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
                          }`}
                        >
                          <Pin className={`h-3.5 w-3.5 ${board.pinned ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          title={t.gallery.actions.rename}
                          aria-label={t.gallery.actions.rename}
                          onClick={() => startRename(board)}
                          className={`rounded-lg p-1.5 text-xs transition-colors ${
                            darkMode
                              ? 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                              : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
                          }`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title={t.gallery.actions.duplicate}
                          aria-label={t.gallery.actions.duplicate}
                          onClick={() =>
                            void duplicateBoard(board.id, t.gallery.duplicateSuffix)
                          }
                          className={`rounded-lg p-1.5 text-xs transition-colors ${
                            darkMode
                              ? 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                              : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
                          }`}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title={t.gallery.actions.delete}
                          aria-label={t.gallery.actions.delete}
                          onClick={() => setConfirmDeleteBoard(board)}
                          className={`rounded-lg p-1.5 text-xs transition-colors ${
                            darkMode
                              ? 'text-zinc-400 hover:bg-red-500/15 hover:text-red-400'
                              : 'text-zinc-500 hover:bg-red-50 hover:text-red-600'
                          }`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
          </div>

          {!boardsLoading && boards.length === 0 && (
            <div
              className={`mt-6 flex flex-col items-center justify-between gap-3 rounded-2xl border p-4 sm:flex-row ${
                darkMode
                  ? 'border-zinc-800 bg-zinc-900/60 text-zinc-300'
                  : 'border-zinc-200 bg-white text-zinc-700'
              }`}
            >
              <div>
                <div className="text-sm font-semibold">{t.gallery.onboardingTitle}</div>
                <p
                  className={`mt-0.5 text-xs ${
                    darkMode ? 'text-zinc-400' : 'text-zinc-500'
                  }`}
                >
                  {t.gallery.onboardingDesc}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleScanFolderClick()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <FolderSearch className="h-3.5 w-3.5" />
                <span>{t.gallery.actions.scanFolder}</span>
              </button>
            </div>
          )}

          {!boardsLoading && boards.length > 0 && filteredBoards.length === 0 && (
            <p
              className={`mt-8 text-center text-sm ${
                darkMode ? 'text-zinc-400' : 'text-zinc-500'
              }`}
            >
              {format(t.gallery.noResults, { query: searchQuery })}
            </p>
          )}

          {/* Subtle Gallery Footer */}
          <footer
            className={`mt-10 flex items-center justify-between border-t pt-4 text-xs ${
              darkMode ? 'border-zinc-800/80 text-zinc-500' : 'border-zinc-200/80 text-zinc-400'
            }`}
          >
            <span>{t.appName}</span>
            <div className="flex items-center gap-4">
              {!isNativeCapacitor() && (
                <a
                  href="https://github.com/erenoia/nv-whiteboard/releases/latest/download/Whiteboard-v1.0.0-release.apk"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`transition-colors hover:underline ${
                    darkMode ? 'hover:text-zinc-300' : 'hover:text-zinc-700'
                  }`}
                >
                  Android APK
                </a>
              )}
              <a
                href="/privacy"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenPrivacy();
                }}
                className={`transition-colors hover:underline ${
                  darkMode ? 'hover:text-zinc-300' : 'hover:text-zinc-700'
                }`}
              >
                {t.privacy.linkLabel}
              </a>
            </div>
          </footer>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDeleteBoard && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          onClick={() => setConfirmDeleteBoard(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-2xl border p-5 shadow-2xl ${
              darkMode
                ? 'border-zinc-700 bg-zinc-900 text-zinc-100'
                : 'border-zinc-200 bg-white text-zinc-900'
            }`}
          >
            <h3 className="text-base font-semibold">
              {format(t.gallery.deleteConfirm.title, { name: confirmDeleteBoard.title })}
            </h3>
            <p
              className={`mt-1.5 text-xs leading-relaxed ${
                darkMode ? 'text-zinc-400' : 'text-zinc-500'
              }`}
            >
              {t.gallery.deleteConfirm.description}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteBoard(null)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  darkMode
                    ? 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                    : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                }`}
              >
                {t.gallery.deleteConfirm.cancel}
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = confirmDeleteBoard.id;
                  setConfirmDeleteBoard(null);
                  void deleteBoard(id);
                }}
                className="rounded-xl bg-red-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-red-700"
              >
                {t.gallery.deleteConfirm.confirm}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
