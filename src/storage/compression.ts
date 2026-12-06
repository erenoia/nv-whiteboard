import {
  deserializeBoard,
  serializeBoard,
  type CameraState,
  type CanvasBackground,
  type CanvasElement,
  type ThemeMode,
} from '../engine';

export const MAX_COMPRESSED_BYTES = 15 * 1024 * 1024;
export const MAX_DECOMPRESSED_BYTES = 25 * 1024 * 1024;
export const MAX_IMPORT_ELEMENTS = 25_000;

export type BoardArchiveErrorCode =
  | 'FILE_TOO_LARGE'
  | 'TOO_MANY_ELEMENTS'
  | 'INVALID_FORMAT';

export class BoardArchiveError extends Error {
  readonly code: BoardArchiveErrorCode;

  constructor(code: BoardArchiveErrorCode, message: string) {
    super(message);
    this.name = 'BoardArchiveError';
    this.code = code;
  }
}

export function getImportErrorMessage(
  err: unknown,
  labels: {
    importError: string;
    importTooLarge: string;
    importTooManyElements: string;
  }
): string {
  if (err instanceof BoardArchiveError) {
    if (err.code === 'FILE_TOO_LARGE') return labels.importTooLarge;
    if (err.code === 'TOO_MANY_ELEMENTS') return labels.importTooManyElements;
  }
  return labels.importError;
}

export interface NvnBoardArchive {
  v: 1;
  id?: string;
  title: string;
  createdAt?: number;
  updatedAt?: number;
  background: CanvasBackground;
  theme: ThemeMode;
  camera: CameraState;
  pinned?: boolean;
  tags?: string[];
  thumbnail?: string;
  elements: Record<string, unknown>[];
}

export interface DecodedBoardArchive {
  id?: string;
  title: string;
  createdAt?: number;
  updatedAt?: number;
  background: CanvasBackground;
  theme: ThemeMode;
  camera: CameraState;
  pinned?: boolean;
  tags?: string[];
  thumbnail?: string;
  elements: CanvasElement[];
}

/**
 * Serializes and compresses a board (and optionally its WebP thumbnail & timestamps)
 * into a compact `.vn.gz` binary payload using native CompressionStream('gzip').
 */
export async function compressBoardToGzip(params: {
  id?: string;
  title: string;
  createdAt?: number;
  updatedAt?: number;
  background: CanvasBackground;
  theme: ThemeMode;
  camera: CameraState;
  pinned?: boolean;
  tags?: string[];
  thumbnail?: string;
  elements: readonly CanvasElement[];
}): Promise<Uint8Array> {
  const serialized = serializeBoard(params.elements);
  const archive: NvnBoardArchive = {
    v: 1,
    ...(params.id ? { id: params.id } : {}),
    title: params.title,
    ...(params.createdAt ? { createdAt: params.createdAt } : {}),
    ...(params.updatedAt ? { updatedAt: params.updatedAt } : {}),
    background: params.background,
    theme: params.theme,
    camera: {
      x: Math.round(params.camera.x * 10) / 10,
      y: Math.round(params.camera.y * 10) / 10,
      zoom: Math.round(params.camera.zoom * 1000) / 1000,
    },
    ...(params.pinned ? { pinned: true } : {}),
    ...(params.tags && params.tags.length > 0 ? { tags: params.tags } : {}),
    ...(params.thumbnail ? { thumbnail: params.thumbnail } : {}),
    elements: serialized.elements,
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(archive));
  const compressedStream = new Blob([jsonBytes])
    .stream()
    .pipeThrough(new CompressionStream('gzip'));
  const buffer = await new Response(compressedStream).arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Decompresses and validates a `.vn.gz` (or legacy `.nvn.gz`) binary payload using DecompressionStream('gzip').
 */
export async function decompressBoardFromGzip(
  input: ArrayBuffer | Uint8Array
): Promise<DecodedBoardArchive> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength > MAX_COMPRESSED_BYTES) {
    throw new BoardArchiveError(
      'FILE_TOO_LARGE',
      `Compressed board archive exceeds limit (${MAX_COMPRESSED_BYTES} bytes)`
    );
  }

  const decompressedStream = new Blob([new Uint8Array(bytes)])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));

  const reader = decompressedStream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_DECOMPRESSED_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new BoardArchiveError(
          'FILE_TOO_LARGE',
          `Decompressed board archive exceeds limit (${MAX_DECOMPRESSED_BYTES} bytes)`
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const text = new TextDecoder('utf-8').decode(merged);
  const parsed = JSON.parse(text) as Partial<NvnBoardArchive>;

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.elements)) {
    throw new BoardArchiveError('INVALID_FORMAT', 'Invalid .vn.gz board archive');
  }
  if (parsed.elements.length > MAX_IMPORT_ELEMENTS) {
    throw new BoardArchiveError(
      'TOO_MANY_ELEMENTS',
      `Board archive exceeds maximum element count (${MAX_IMPORT_ELEMENTS})`
    );
  }

  const background: CanvasBackground =
    parsed.background === 'solid' || parsed.background === 'dots' || parsed.background === 'grid'
      ? parsed.background
      : 'dots';
  const theme: ThemeMode = parsed.theme === 'dark' ? 'dark' : 'light';
  const camera: CameraState =
    parsed.camera &&
    typeof parsed.camera.x === 'number' &&
    typeof parsed.camera.y === 'number' &&
    typeof parsed.camera.zoom === 'number'
      ? {
          x: parsed.camera.x,
          y: parsed.camera.y,
          zoom: Math.min(8, Math.max(0.1, parsed.camera.zoom)),
        }
      : { x: 0, y: 0, zoom: 1 };

  const elements = deserializeBoard({ version: 1, elements: parsed.elements });

  return {
    id: typeof parsed.id === 'string' && parsed.id.trim() ? parsed.id.trim() : undefined,
    title:
      typeof parsed.title === 'string' && parsed.title.trim()
        ? parsed.title.trim()
        : 'Imported Board',
    createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : undefined,
    updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : undefined,
    background,
    theme,
    camera,
    pinned: Boolean(parsed.pinned),
    tags: Array.isArray(parsed.tags)
      ? parsed.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : undefined,
    thumbnail: typeof parsed.thumbnail === 'string' ? parsed.thumbnail : undefined,
    elements,
  };
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return `${kb.toFixed(kb >= 10 ? 0 : 1)} KB`;
}
