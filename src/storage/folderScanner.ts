import {
  clamp,
  computeHighlighterBounds,
  computeImageBounds,
  computeShapeBounds,
  computeStrokeBounds,
  computeTextBounds,
  createElementId,
  quantizeCoord,
  type CanvasElement,
  type HighlighterElement,
  type ImageElement,
  type Point2D,
  type PointTuple,
  type ShapeElement,
  type StrokeElement,
  type TextElement,
} from '../engine';
import { createBoardRecord, type BoardRecord } from './boardDb';
import { decompressBoardFromGzip } from './compression';
import { importImageFileToAsset } from './imageAssets';

const SUPPORTED_IMAGE_EXTS = ['.svg', '.png', '.jpg', '.jpeg', '.webp'];

function stripExt(filename: string): string {
  return filename
    .replace(/\.(vn|nvn)\.gz$/i, '')
    .replace(/\.(excalidraw|xopp|svg|png|jpe?g|webp)$/i, '')
    .trim() || 'Imported Board';
}

function getFileSourceKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function isSupportedBoardFile(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.endsWith('.vn.gz') ||
    lower.endsWith('.nvn.gz') ||
    lower.endsWith('.excalidraw') ||
    lower.endsWith('.xopp') ||
    SUPPORTED_IMAGE_EXTS.some((ext) => lower.endsWith(ext))
  );
}

function parseExcalidraw(jsonText: string): CanvasElement[] {
  const data = JSON.parse(jsonText) as { elements?: unknown[] };
  if (!data || !Array.isArray(data.elements)) return [];

  const result: CanvasElement[] = [];
  for (const raw of data.elements) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (item.isDeleted) continue;

    const type = item.type;
    const x = typeof item.x === 'number' ? item.x : 0;
    const y = typeof item.y === 'number' ? item.y : 0;
    const w = typeof item.width === 'number' ? Math.abs(item.width) : 100;
    const h = typeof item.height === 'number' ? Math.abs(item.height) : 100;
    const strokeColor =
      typeof item.strokeColor === 'string' && item.strokeColor !== 'transparent'
        ? item.strokeColor
        : '#111827';
    const strokeWidth =
      typeof item.strokeWidth === 'number' ? clamp(item.strokeWidth, 1, 24) : 2.5;
    const opacity =
      typeof item.opacity === 'number' ? clamp(item.opacity / 100, 0.1, 1) : 1;

    if (type === 'freedraw' && Array.isArray(item.points)) {
      const pts: PointTuple[] = [];
      for (const p of item.points) {
        if (Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number') {
          pts.push([quantizeCoord(x + p[0]), quantizeCoord(y + p[1]), 0.5]);
        }
      }
      if (pts.length > 0) {
        result.push({
          id: createElementId(),
          type: 'stroke',
          points: pts,
          color: strokeColor,
          size: Math.max(2, strokeWidth * 1.5),
          opacity,
          bounds: computeStrokeBounds(pts, Math.max(2, strokeWidth * 1.5)),
        } satisfies StrokeElement);
      }
      continue;
    }

    if (type === 'rectangle' || type === 'ellipse') {
      const shape = type === 'ellipse' ? 'ellipse' : 'rect';
      const el: ShapeElement = {
        id: createElementId(),
        type: 'shape',
        shape,
        x: quantizeCoord(x),
        y: quantizeCoord(y),
        width: quantizeCoord(Math.max(12, w)),
        height: quantizeCoord(Math.max(12, h)),
        strokeColor,
        strokeWidth,
        fillEnabled:
          typeof item.backgroundColor === 'string' &&
          item.backgroundColor !== 'transparent',
        bounds: [0, 0, 0, 0],
      };
      el.bounds = computeShapeBounds(el);
      result.push(el);
      continue;
    }

    if ((type === 'line' || type === 'arrow') && Array.isArray(item.points) && item.points.length >= 2) {
      const p0 = item.points[0] as [number, number];
      const pLast = item.points[item.points.length - 1] as [number, number];
      const x1 = quantizeCoord(x + (Array.isArray(p0) ? p0[0] : 0));
      const y1 = quantizeCoord(y + (Array.isArray(p0) ? p0[1] : 0));
      const x2 = quantizeCoord(x + (Array.isArray(pLast) ? pLast[0] : w));
      const y2 = quantizeCoord(y + (Array.isArray(pLast) ? pLast[1] : h));
      const el: ShapeElement = {
        id: createElementId(),
        type: 'shape',
        shape: type,
        x: x1,
        y: y1,
        x2,
        y2,
        width: quantizeCoord(Math.abs(x2 - x1)),
        height: quantizeCoord(Math.abs(y2 - y1)),
        strokeColor,
        strokeWidth,
        bounds: [0, 0, 0, 0],
      };
      el.bounds = computeShapeBounds(el);
      result.push(el);
      continue;
    }

    if (type === 'text' && typeof item.text === 'string' && item.text.trim()) {
      const fontSize =
        typeof item.fontSize === 'number' ? clamp(Math.round(item.fontSize), 12, 72) : 20;
      const boxW = Math.max(80, Math.round(w || 220));
      const measured = computeTextBounds(x, y, boxW, item.text, fontSize);
      const el: TextElement = {
        id: createElementId(),
        type: 'text',
        x: quantizeCoord(x),
        y: quantizeCoord(y),
        width: boxW,
        height: measured.height,
        fontSize,
        color: strokeColor,
        text: item.text,
        bounds: measured.bounds,
      };
      result.push(el);
    }
  }
  return result;
}

function normalizeXoppColor(raw: string | null): string {
  if (!raw) return '#111827';
  const named: Record<string, string> = {
    black: '#111827',
    blue: '#2563EB',
    red: '#DC2626',
    green: '#16A34A',
    gray: '#6B7280',
    lightblue: '#0EA5E9',
    lightgreen: '#4ADE80',
    magenta: '#DB2777',
    orange: '#EA580C',
    yellow: '#FACC15',
    white: '#FFFFFF',
  };
  const lower = raw.trim().toLowerCase();
  if (lower in named) return named[lower];
  if (/^#[0-9a-f]{6}$/i.test(lower)) return lower;
  if (/^#[0-9a-f]{8}$/i.test(lower)) return lower.slice(0, 7);
  return '#111827';
}

async function parseXournalXopp(buffer: ArrayBuffer): Promise<CanvasElement[]> {
  let xmlText: string;
  try {
    const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
    xmlText = await new Response(stream).text();
  } catch {
    xmlText = new TextDecoder().decode(buffer);
  }

  const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
  const pages = Array.from(doc.querySelectorAll('page'));
  const result: CanvasElement[] = [];

  let pageOffsetY = 0;
  for (const page of pages) {
    const pageH = Number(page.getAttribute('height')) || 842;
    const strokes = Array.from(page.querySelectorAll('stroke'));
    for (const st of strokes) {
      const tool = st.getAttribute('tool') || 'pen';
      const color = normalizeXoppColor(st.getAttribute('color'));
      const width = clamp(Number(st.getAttribute('width')) || 2, 1, 36);
      const rawCoords = (st.textContent || '').trim().split(/\s+/);
      const pts2D: Point2D[] = [];
      for (let i = 0; i + 1 < rawCoords.length; i += 2) {
        const px = Number(rawCoords[i]);
        const py = Number(rawCoords[i + 1]);
        if (Number.isFinite(px) && Number.isFinite(py)) {
          pts2D.push([quantizeCoord(px), quantizeCoord(py + pageOffsetY)]);
        }
      }
      if (pts2D.length === 0) continue;

      if (tool === 'highlighter') {
        const hlSize = Math.max(12, width * 2);
        result.push({
          id: createElementId(),
          type: 'highlighter',
          passes: [pts2D],
          color,
          size: hlSize,
          bounds: computeHighlighterBounds([pts2D], hlSize),
        } satisfies HighlighterElement);
      } else {
        const tuples: PointTuple[] = pts2D.map(([px, py]) => [px, py, 0.5]);
        result.push({
          id: createElementId(),
          type: 'stroke',
          points: tuples,
          color,
          size: Math.max(1.5, width * 1.4),
          opacity: 1,
          bounds: computeStrokeBounds(tuples, Math.max(1.5, width * 1.4)),
        } satisfies StrokeElement);
      }
    }
    pageOffsetY += pageH + 32;
  }

  return result;
}

export async function collectFilesFromDirectoryHandle(
  dirHandle: FileSystemDirectoryHandle,
  maxFiles = 200
): Promise<File[]> {
  const files: File[] = [];

  async function walk(handle: FileSystemDirectoryHandle): Promise<void> {
    if (files.length >= maxFiles) return;
    const iterable = handle as unknown as AsyncIterable<
      [string, FileSystemFileHandle | FileSystemDirectoryHandle]
    >;
    for await (const [, entry] of iterable) {
      if (files.length >= maxFiles) break;
      if (entry.kind === 'file') {
        if (isSupportedBoardFile(entry.name)) {
          const file = await (entry as FileSystemFileHandle).getFile();
          files.push(file);
        }
      } else if (entry.kind === 'directory') {
        await walk(entry as FileSystemDirectoryHandle);
      }
    }
  }

  await walk(dirHandle);
  return files;
}

export async function importScannedBoardFiles(
  files: readonly File[],
  existingBoards: readonly BoardRecord[]
): Promise<{ imported: BoardRecord[]; skipped: number }> {
  const existingSourceKeys = new Set<string>();
  const existingIds = new Set<string>();
  for (const b of existingBoards) {
    existingIds.add(b.id);
    if (b.importSourceKey) existingSourceKeys.add(b.importSourceKey);
  }

  const imported: BoardRecord[] = [];
  let skipped = 0;

  for (const file of files) {
    if (!isSupportedBoardFile(file.name)) continue;
    const sourceKey = getFileSourceKey(file);
    if (existingSourceKeys.has(sourceKey)) {
      skipped++;
      continue;
    }

    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith('.vn.gz') || lower.endsWith('.nvn.gz')) {
        const decoded = await decompressBoardFromGzip(await file.arrayBuffer());
        if (decoded.id && existingIds.has(decoded.id)) {
          skipped++;
          continue;
        }
        const record = await createBoardRecord({
          title: decoded.title || stripExt(file.name),
          background: decoded.background,
          theme: decoded.theme,
          camera: decoded.camera,
          pinned: decoded.pinned,
          tags: decoded.tags,
          thumbnail: decoded.thumbnail,
          elements: decoded.elements,
          importSourceKey: sourceKey,
        });
        existingSourceKeys.add(sourceKey);
        existingIds.add(record.id);
        if (decoded.id) existingIds.add(decoded.id);
        imported.push(record);
        continue;
      }

      if (lower.endsWith('.excalidraw')) {
        const elements = parseExcalidraw(await file.text());
        if (elements.length === 0) continue;
        const record = await createBoardRecord({
          title: stripExt(file.name),
          elements,
          importSourceKey: sourceKey,
        });
        existingSourceKeys.add(sourceKey);
        imported.push(record);
        continue;
      }

      if (lower.endsWith('.xopp')) {
        const elements = await parseXournalXopp(await file.arrayBuffer());
        if (elements.length === 0) continue;
        const record = await createBoardRecord({
          title: stripExt(file.name),
          elements,
          importSourceKey: sourceKey,
        });
        existingSourceKeys.add(sourceKey);
        imported.push(record);
        continue;
      }

      // .svg, .png, .jpg, .webp -> WebP image board
      const { assetId, width, height } = await importImageFileToAsset(file);
      const aspectRatio = width / Math.max(1, height);
      const worldW = Math.min(width, 640);
      const worldH = worldW / Math.max(0.05, aspectRatio);
      const imgEl: ImageElement = {
        id: createElementId(),
        type: 'image',
        assetId,
        x: quantizeCoord(-worldW / 2),
        y: quantizeCoord(-worldH / 2),
        width: quantizeCoord(worldW),
        height: quantizeCoord(worldH),
        aspectRatio,
        bounds: computeImageBounds(
          quantizeCoord(-worldW / 2),
          quantizeCoord(-worldH / 2),
          quantizeCoord(worldW),
          quantizeCoord(worldH)
        ),
      };
      const record = await createBoardRecord({
        title: stripExt(file.name),
        elements: [imgEl],
        importSourceKey: sourceKey,
      });
      existingSourceKeys.add(sourceKey);
      imported.push(record);
    } catch {
      // Skip corrupted or unsupported files gracefully
    }
  }

  return { imported, skipped };
}
