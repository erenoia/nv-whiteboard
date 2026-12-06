import { useEffect, useRef, useState } from 'react';
import { FileText, Loader2, PlusCircle, Upload, X } from 'lucide-react';
import { useTranslation } from '../i18n';
import {
  openLocalPdfFile,
  renderPdfThumbnailToCanvas,
  type LoadedPdfMeta,
} from '../storage/pdfLoader';
import { useWhiteboardStore } from '../store/whiteboardStore';

export const PDF_PAGE_DRAG_MIME = 'application/x-erenoia-pdf-page';

interface PdfPageThumbCardProps {
  docId: string;
  pageNumber: number;
  darkMode: boolean;
  insertingPage: number | null;
  onInsert: (pageNumber: number) => void;
}

function PdfPageThumbCard({
  docId,
  pageNumber,
  darkMode,
  insertingPage,
  onInsert,
}: PdfPageThumbCardProps) {
  const { t, format } = useTranslation();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [renderedKey, setRenderedKey] = useState('');

  useEffect(() => {
    const el = cardRef.current;
    const canvas = canvasRef.current;
    if (!el || !canvas) return;
    const key = `${docId}:${pageNumber}`;
    if (renderedKey === key) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          setRenderedKey(key);
          void renderPdfThumbnailToCanvas(docId, pageNumber, canvas, 200);
        }
      },
      { rootMargin: '120px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [docId, pageNumber, renderedKey]);

  const isBusy = insertingPage === pageNumber;

  return (
    <div
      ref={cardRef}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData(PDF_PAGE_DRAG_MIME, String(pageNumber));
        e.dataTransfer.setData('text/plain', `pdf-page:${pageNumber}`);
      }}
      className={`group flex flex-col gap-1.5 rounded-xl border p-2 transition-colors ${
        darkMode
          ? 'border-zinc-700/80 bg-zinc-800/60 hover:border-zinc-600'
          : 'border-zinc-200 bg-white hover:border-zinc-300'
      }`}
    >
      <div className="relative flex min-h-[110px] w-full items-center justify-center overflow-hidden rounded-lg bg-white shadow-xs">
        <canvas
          ref={canvasRef}
          className="max-h-44 w-full cursor-grab object-contain active:cursor-grabbing"
        />
        {isBusy && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/35 text-white">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 px-0.5">
        <span
          className={`text-[11px] font-medium tabular-nums ${
            darkMode ? 'text-zinc-300' : 'text-zinc-600'
          }`}
        >
          {format(t.pdfPanel.pageLabel, { n: pageNumber })}
        </span>

        <button
          type="button"
          disabled={insertingPage !== null}
          onClick={() => onInsert(pageNumber)}
          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
            insertingPage !== null
              ? 'cursor-not-allowed opacity-40'
              : darkMode
                ? 'bg-blue-500/20 text-blue-300 hover:bg-blue-500/30'
                : 'bg-blue-50 text-blue-600 hover:bg-blue-100'
          }`}
        >
          <PlusCircle className="h-3 w-3" />
          <span>{t.pdfPanel.insert}</span>
        </button>
      </div>
    </div>
  );
}

export function PdfSidebar() {
  const { t } = useTranslation();
  const pdfPanelOpen = useWhiteboardStore((s) => s.pdfPanelOpen);
  const setPdfPanelOpen = useWhiteboardStore((s) => s.setPdfPanelOpen);
  const insertPdfPage = useWhiteboardStore((s) => s.insertPdfPage);
  const theme = useWhiteboardStore((s) => s.theme);

  const [pdfMeta, setPdfMeta] = useState<LoadedPdfMeta | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [insertingPage, setInsertingPage] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!pdfPanelOpen) return null;

  const darkMode = theme === 'dark';

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setLoadingPdf(true);
    setErrorMsg(null);
    try {
      const meta = await openLocalPdfFile(file);
      setPdfMeta(meta);
    } catch {
      setErrorMsg(t.pdfPanel.error);
    } finally {
      setLoadingPdf(false);
    }
  };

  const handleInsertPage = async (pageNumber: number) => {
    setInsertingPage(pageNumber);
    try {
      await insertPdfPage(pageNumber);
    } finally {
      setInsertingPage(null);
    }
  };

  return (
    <aside
      data-canvas-ui="modal"
      style={{
        top: 'max(4rem, calc(env(safe-area-inset-top) + 3.25rem))',
        bottom: 'max(5.5rem, calc(env(safe-area-inset-bottom) + 4.5rem))',
        left: 'max(0.75rem, env(safe-area-inset-left))',
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes('Files')) {
          e.preventDefault();
        }
      }}
      onDrop={(e) => {
        const files = e.dataTransfer?.files;
        if (!files || files.length === 0) return;
        const pdfFile = Array.from(files).find(
          (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
        );
        if (pdfFile) {
          e.preventDefault();
          e.stopPropagation();
          void handleFile(pdfFile);
        }
      }}
      className={`pointer-events-auto fixed z-30 flex w-[264px] flex-col rounded-2xl border shadow-2xl backdrop-blur-xl sm:w-[292px] ${
        darkMode
          ? 'border-zinc-700/80 bg-zinc-900/92 text-zinc-100'
          : 'border-zinc-200/90 bg-white/92 text-zinc-800'
      }`}
    >
      {/* Header */}
      <div
        className={`flex items-center justify-between gap-2 border-b px-3 py-2.5 ${
          darkMode ? 'border-zinc-800' : 'border-zinc-200/80'
        }`}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <FileText className="h-4 w-4 shrink-0 text-blue-500" />
          <span className="truncate text-xs font-semibold">
            {pdfMeta ? pdfMeta.fileName : t.pdfPanel.title}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              void handleFile(file);
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
              darkMode
                ? 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
            }`}
          >
            <Upload className="h-3 w-3" />
            <span>{t.pdfPanel.pickFile}</span>
          </button>

          <button
            type="button"
            aria-label="Close PDF sidebar"
            onClick={() => setPdfPanelOpen(false)}
            className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
              darkMode
                ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white'
                : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
            }`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-2.5">
        {loadingPdf ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-xs opacity-75">
            <Loader2 className="h-5 w-5 animate-spin text-blue-500" />
            <span>{t.pdfPanel.loading}</span>
          </div>
        ) : errorMsg ? (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-center text-xs text-red-500">
            {errorMsg}
          </div>
        ) : !pdfMeta ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`flex h-full min-h-[180px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-4 text-center transition-colors ${
              darkMode
                ? 'border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:bg-zinc-800/40'
                : 'border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:bg-zinc-50'
            }`}
          >
            <FileText className="h-8 w-8 opacity-60" />
            <span className="text-xs font-medium">{t.pdfPanel.dropHint}</span>
          </button>
        ) : (
          <div className="space-y-2.5">
            <div
              className={`px-1 text-[10.5px] ${
                darkMode ? 'text-zinc-400' : 'text-zinc-500'
              }`}
            >
              {t.pdfPanel.dragTip} ({pdfMeta.pageCount})
            </div>
            {Array.from({ length: pdfMeta.pageCount }, (_, idx) => idx + 1).map((pageNum) => (
              <PdfPageThumbCard
                key={`${pdfMeta.docId}-${pageNum}`}
                docId={pdfMeta.docId}
                pageNumber={pageNum}
                darkMode={darkMode}
                insertingPage={insertingPage}
                onInsert={(n) => void handleInsertPage(n)}
              />
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
