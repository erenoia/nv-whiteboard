import { useEffect, useRef, useState } from 'react';
import { Download, FileArchive, FileCode2, FileText, Image as ImageIcon, Upload } from 'lucide-react';
import { exportBoardImageBlob, exportBoardPdfBlob, exportBoardSvgBlob } from '../engine';
import { useTranslation } from '../i18n';
import {
  compressBoardToGzip,
  decompressBoardFromGzip,
  formatByteSize,
  getImportErrorMessage,
} from '../storage/compression';
import { useWhiteboardStore } from '../store/whiteboardStore';

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeFilename(title: string): string {
  const cleaned = title
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\-_]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'erenoia-board';
}

export function ExportMenu() {
  const { t, dir } = useTranslation();
  const [open, setOpen] = useState(false);
  const [transparentBg, setTransparentBg] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [gzipPreviewSize, setGzipPreviewSize] = useState<string | null>(null);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const elements = useWhiteboardStore((s) => s.elements);
  const theme = useWhiteboardStore((s) => s.theme);
  const background = useWhiteboardStore((s) => s.background);
  const camera = useWhiteboardStore((s) => s.camera);
  const activeBoardTitle = useWhiteboardStore((s) => s.activeBoardTitle);
  const activeBoardPinned = useWhiteboardStore((s) => s.activeBoardPinned);
  const activeBoardTags = useWhiteboardStore((s) => s.activeBoardTags);
  const importBoardArchive = useWhiteboardStore((s) => s.importBoardArchive);

  const darkMode = theme === 'dark';

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    void compressBoardToGzip({
      title: activeBoardTitle,
      background,
      theme,
      camera,
      pinned: activeBoardPinned,
      tags: activeBoardTags,
      elements,
    })
      .then((bytes) => {
        if (!cancelled) {
          setGzipPreviewSize(formatByteSize(bytes.byteLength));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setGzipPreviewSize(null);
        }
      });

    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('[data-canvas-surface="true"]')) {
        return;
      }
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onDismissMenus = () => setOpen(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('erenoia-dismiss-menus', onDismissMenus);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelled = true;
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('erenoia-dismiss-menus', onDismissMenus);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, activeBoardTitle, activeBoardPinned, activeBoardTags, background, theme, camera, elements]);

  const handleExportImage = async (format: 'webp' | 'png') => {
    setStatusMessage(null);
    try {
      const blob = await exportBoardImageBlob(elements, {
        format,
        transparentBg,
        theme,
      });
      if (!blob) {
        setStatusMessage(t.exportMenu.emptyBoard);
        return;
      }
      triggerBlobDownload(blob, `${sanitizeFilename(activeBoardTitle)}.${format}`);
      setOpen(false);
    } catch {
      setStatusMessage(t.exportMenu.emptyBoard);
    }
  };

  const handleExportPdf = async () => {
    setStatusMessage(null);
    try {
      const blob = await exportBoardPdfBlob(elements, theme);
      if (!blob) {
        setStatusMessage(t.exportMenu.emptyBoard);
        return;
      }
      triggerBlobDownload(blob, `${sanitizeFilename(activeBoardTitle)}.pdf`);
      setOpen(false);
    } catch {
      setStatusMessage(t.exportMenu.emptyBoard);
    }
  };

  const handleExportSvg = async () => {
    setStatusMessage(null);
    try {
      const blob = await exportBoardSvgBlob(elements, { theme, transparentBg });
      if (!blob) {
        setStatusMessage(t.exportMenu.emptyBoard);
        return;
      }
      triggerBlobDownload(blob, `${sanitizeFilename(activeBoardTitle)}.svg`);
      setOpen(false);
    } catch {
      setStatusMessage(t.exportMenu.emptyBoard);
    }
  };

  const handleExportGzip = async () => {
    setStatusMessage(null);
    try {
      const bytes = await compressBoardToGzip({
        title: activeBoardTitle,
        background,
        theme,
        camera,
        pinned: activeBoardPinned,
        tags: activeBoardTags,
        elements,
      });
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/gzip' });
      triggerBlobDownload(blob, `${sanitizeFilename(activeBoardTitle)}.vn.gz`);
      setOpen(false);
    } catch {
      setStatusMessage(t.exportMenu.importError);
    }
  };

  const handleImportGzip = async (file: File | undefined) => {
    if (!file) return;
    setStatusMessage(null);
    try {
      const buffer = await file.arrayBuffer();
      const decoded = await decompressBoardFromGzip(buffer);
      await importBoardArchive(decoded, true);
      setOpen(false);
    } catch (err) {
      setStatusMessage(getImportErrorMessage(err, t.exportMenu));
    }
  };

  return (
    <div ref={menuRef} className="relative shrink-0">
      <button
        type="button"
        title={t.exportMenu.title}
        aria-label={t.exportMenu.buttonLabel}
        aria-expanded={open}
        onClick={() => {
          setStatusMessage(null);
          setOpen((prev) => !prev);
        }}
        className={`flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium shadow-sm backdrop-blur-md transition-colors ${
          darkMode
            ? 'border-zinc-700/80 bg-zinc-900/85 text-zinc-200 hover:bg-zinc-800'
            : 'border-zinc-200/90 bg-white/88 text-zinc-700 hover:bg-zinc-100'
        }`}
      >
        <Download className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">{t.exportMenu.buttonLabel}</span>
      </button>

      {open && (
        <div
          dir={dir}
          role="dialog"
          data-dismiss-on-canvas-click="true"
          aria-label={t.aria.exportPopover}
          className={`fixed left-3 top-14 z-40 w-64 max-w-[calc(100vw-1.5rem)] rounded-2xl border p-3.5 shadow-xl backdrop-blur-xl sm:absolute sm:left-0 sm:top-11 ${
            darkMode
              ? 'border-zinc-700/80 bg-zinc-900/95 text-zinc-100'
              : 'border-zinc-200/90 bg-white/95 text-zinc-800'
          }`}
        >
          <div
            className={`mb-2.5 text-[11px] font-medium uppercase tracking-wider ${
              darkMode ? 'text-zinc-400' : 'text-zinc-500'
            }`}
          >
            {t.exportMenu.title}
          </div>

          <label className="mb-2.5 flex cursor-pointer items-center justify-between text-xs">
            <span className={darkMode ? 'text-zinc-300' : 'text-zinc-600'}>
              {t.exportMenu.transparentBg}
            </span>
            <input
              type="checkbox"
              checked={transparentBg}
              onChange={(e) => setTransparentBg(e.target.checked)}
              className="h-4 w-4 rounded accent-blue-600"
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => void handleExportImage('webp')}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                darkMode
                  ? 'bg-blue-500/15 text-blue-300 hover:bg-blue-500/25'
                  : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <ImageIcon className="h-3.5 w-3.5" />
                {t.exportMenu.exportWebp}
              </span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                  darkMode ? 'bg-blue-500/25 text-blue-200' : 'bg-blue-200/70 text-blue-800'
                }`}
              >
                {t.exportMenu.webpBadge}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportImage('png')}
              className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                darkMode
                  ? 'bg-zinc-800/80 text-zinc-200 hover:bg-zinc-800'
                  : 'bg-zinc-100/80 text-zinc-700 hover:bg-zinc-200/70'
              }`}
            >
              <ImageIcon className="h-3.5 w-3.5" />
              {t.exportMenu.exportPng}
            </button>

            <button
              type="button"
              onClick={() => void handleExportSvg()}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                darkMode
                  ? 'bg-zinc-800/80 text-zinc-200 hover:bg-zinc-800'
                  : 'bg-zinc-100/80 text-zinc-700 hover:bg-zinc-200/70'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <FileCode2 className="h-3.5 w-3.5" />
                {t.exportMenu.exportSvg}
              </span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                  darkMode ? 'bg-zinc-700 text-zinc-200' : 'bg-zinc-200 text-zinc-700'
                }`}
              >
                Vector
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportPdf()}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                darkMode
                  ? 'bg-zinc-800/80 text-zinc-200 hover:bg-zinc-800'
                  : 'bg-zinc-100/80 text-zinc-700 hover:bg-zinc-200/70'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <FileText className="h-3.5 w-3.5" />
                {t.exportMenu.exportPdf}
              </span>
              {elements.some((e) => e.type === 'frame') && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                    darkMode ? 'bg-zinc-700 text-zinc-200' : 'bg-zinc-200 text-zinc-700'
                  }`}
                >
                  {t.exportMenu.pdfBadge}
                </span>
              )}
            </button>
          </div>

          <div className={`my-2.5 h-px ${darkMode ? 'bg-zinc-800' : 'bg-zinc-200/80'}`} />

          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => void handleExportGzip()}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                darkMode
                  ? 'bg-zinc-800/80 text-zinc-200 hover:bg-zinc-800'
                  : 'bg-zinc-100/80 text-zinc-700 hover:bg-zinc-200/70'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <FileArchive className="h-3.5 w-3.5" />
                {t.exportMenu.exportBackup}
              </span>
              {gzipPreviewSize && (
                <span
                  className={`font-mono text-[10px] ${
                    darkMode ? 'text-zinc-400' : 'text-zinc-500'
                  }`}
                >
                  {gzipPreviewSize}
                </span>
              )}
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".gz,.vn.gz,.nvn.gz"
              className="hidden"
              onChange={(e) => {
                void handleImportGzip(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                darkMode
                  ? 'text-zinc-300 hover:bg-zinc-800'
                  : 'text-zinc-600 hover:bg-zinc-100'
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              {t.exportMenu.importBackup}
            </button>
          </div>

          {statusMessage && (
            <p className="mt-2 text-[11px] text-amber-500">{statusMessage}</p>
          )}
        </div>
      )}
    </div>
  );
}
