import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { importImageFileToAsset, type ImportedImageResult } from './imageAssets';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface LoadedPdfMeta {
  docId: string;
  fileName: string;
  pageCount: number;
}

let activePdfDoc: pdfjsLib.PDFDocumentProxy | null = null;
let activeDocId = '';
let openPdfSeq = 0;

export async function openLocalPdfFile(file: File): Promise<LoadedPdfMeta> {
  const seq = ++openPdfSeq;
  await closeActivePdf();

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: buffer });
  const doc = await loadingTask.promise;
  if (seq !== openPdfSeq) {
    try {
      const cleanupFn = (doc as { destroy?: () => Promise<void> }).destroy;
      if (cleanupFn) await cleanupFn.call(doc);
      else await doc.cleanup();
    } catch {
      // Ignore superseded PDF cleanup errors
    }
    throw new Error('Superseded by newer PDF load');
  }

  activePdfDoc = doc;
  activeDocId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    docId: activeDocId,
    fileName: file.name,
    pageCount: doc.numPages,
  };
}

export async function closeActivePdf(): Promise<void> {
  if (activePdfDoc) {
    try {
      const cleanupFn = (activePdfDoc as { destroy?: () => Promise<void> }).destroy;
      if (cleanupFn) await cleanupFn.call(activePdfDoc);
      else await activePdfDoc.cleanup();
    } catch {
      // Ignore
    }
    activePdfDoc = null;
    activeDocId = '';
  }
}

export async function renderPdfThumbnailToCanvas(
  docId: string,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  targetWidthCss = 200
): Promise<void> {
  if (!activePdfDoc || activeDocId !== docId) return;
  const page = await activePdfDoc.getPage(pageNumber);
  try {
    if (!activePdfDoc || activeDocId !== docId) return;

    const baseVp = page.getViewport({ scale: 1 });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = (targetWidthCss / Math.max(1, baseVp.width)) * dpr;
    const vp = page.getViewport({ scale });

    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
  } finally {
    try {
      page.cleanup();
    } catch {
      // Ignore page cleanup errors
    }
  }
}

export async function renderPdfPageToWebPAsset(
  pageNumber: number
): Promise<ImportedImageResult | null> {
  const doc = activePdfDoc;
  if (!doc) return null;
  const page = await doc.getPage(pageNumber);
  try {
    const baseVp = page.getViewport({ scale: 1 });
    const longest = Math.max(baseVp.width, baseVp.height, 1);
    const scale = Math.min(2.6, 1600 / longest);
    const vp = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (b) resolve(b);
          else reject(new Error('Failed to render PDF page to WebP'));
        },
        'image/webp',
        0.8
      );
    });

    return importImageFileToAsset(blob, { maxEdge: 1600, quality: 0.8 });
  } finally {
    try {
      page.cleanup();
    } catch {
      // Ignore page cleanup errors
    }
  }
}
