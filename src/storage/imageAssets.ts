import { BoundedLRUCache, registerEngineCacheClear } from '../engine/cache';
import { getAssetRecord, saveAssetRecord } from './boardDb';

const MAX_IMAGE_EDGE = 1500;
const WEBP_QUALITY = 0.76;

const bitmapCache = new BoundedLRUCache<string, ImageBitmap>(40, (bmp) => {
  try {
    bmp.close();
  } catch {
    // Ignore if already closed
  }
});

registerEngineCacheClear(() => bitmapCache.clear());

const pendingLoads = new Map<string, Promise<void>>();
let remoteAssetFetcher: ((assetId: string) => Promise<Blob | null>) | null = null;

export function registerRemoteAssetFetcher(
  fetcher: (assetId: string) => Promise<Blob | null>
): void {
  remoteAssetFetcher = fetcher;
}

async function computeShortSha256(buffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(hashBuffer);
  let hex = '';
  for (let i = 0; i < 8; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export interface ImportedImageResult {
  assetId: string;
  width: number;
  height: number;
}

export interface ImportImageOptions {
  maxEdge?: number;
  quality?: number;
}

async function decodeBlobToCanvasSource(
  file: Blob
): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  const isSvg = file.type === 'image/svg+xml';
  if (!isSvg) {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement below if createImageBitmap rejects the blob format
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image blob'));
      el.src = url;
    });
    const width = Math.max(1, img.naturalWidth || img.width || 512);
    const height = Math.max(1, img.naturalHeight || img.height || 512);
    return {
      source: img,
      width,
      height,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * Transcodes an image File/Blob to WebP (longest edge capped at 1500px / quality 0.76 by default),
 * stores it in IndexedDB `assets` keyed by short SHA-256 hash, and warms the ImageBitmap cache.
 */
export async function importImageFileToAsset(
  file: Blob,
  options?: ImportImageOptions
): Promise<ImportedImageResult> {
  const maxEdge = options?.maxEdge ?? MAX_IMAGE_EDGE;
  const quality = options?.quality ?? WEBP_QUALITY;
  const decoded = await decodeBlobToCanvasSource(file);
  const srcW = decoded.width;
  const srcH = decoded.height;
  const longest = Math.max(srcW, srcH, 1);
  const scale = Math.min(1, maxEdge / longest);
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    decoded.close();
    throw new Error('Failed to create 2D context for WebP transcoding');
  }

  ctx.drawImage(decoded.source, 0, 0, targetW, targetH);
  decoded.close();

  const webpBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Failed to encode WebP image'));
      },
      'image/webp',
      quality
    );
  });

  const buf = await webpBlob.arrayBuffer();
  const assetId = await computeShortSha256(buf);

  await saveAssetRecord({
    id: assetId,
    blob: webpBlob,
    width: targetW,
    height: targetH,
    updatedAt: Date.now(),
  });

  const cachedBitmap = await createImageBitmap(webpBlob);
  bitmapCache.set(assetId, cachedBitmap);

  return { assetId, width: targetW, height: targetH };
}

export function getCachedImageBitmap(assetId: string): ImageBitmap | undefined {
  return bitmapCache.get(assetId);
}

/**
 * Loads an asset's ImageBitmap from IndexedDB (or on-demand from Google Drive if missing locally)
 * and invokes `onLoaded` so CanvasStage schedules a redraw.
 */
export function requestImageBitmap(assetId: string, onLoaded: () => void): void {
  if (bitmapCache.get(assetId) || pendingLoads.has(assetId)) return;

  const task = (async () => {
    try {
      const record = await getAssetRecord(assetId);
      if (!record && remoteAssetFetcher) {
        const remoteBlob = await remoteAssetFetcher(assetId);
        if (remoteBlob) {
          const bmp = await createImageBitmap(remoteBlob);
          await saveAssetRecord({
            id: assetId,
            blob: remoteBlob,
            width: bmp.width,
            height: bmp.height,
            updatedAt: Date.now(),
          });
          bitmapCache.set(assetId, bmp);
          onLoaded();
          return;
        }
      }
      if (record) {
        const bmp = await createImageBitmap(record.blob);
        bitmapCache.set(assetId, bmp);
        onLoaded();
      }
    } catch {
      // Ignore transient decode/network errors gracefully
    } finally {
      pendingLoads.delete(assetId);
    }
  })();

  pendingLoads.set(assetId, task);
}

/**
 * Preloads all requested image `assetId`s from IndexedDB or Google Drive into a
 * render-scoped Map (bypassing the 40-entry viewport LRU eviction limit during exports).
 */
export async function preloadImageBitmaps(
  assetIds: readonly string[]
): Promise<{ bitmaps: Map<string, ImageBitmap>; dispose: () => void }> {
  const uniqueIds = Array.from(new Set(assetIds.filter(Boolean)));
  const bitmaps = new Map<string, ImageBitmap>();
  const ephemeral: ImageBitmap[] = [];

  await Promise.all(
    uniqueIds.map(async (assetId) => {
      const cached = bitmapCache.get(assetId);
      if (cached) {
        bitmaps.set(assetId, cached);
        return;
      }
      try {
        const record = await getAssetRecord(assetId);
        if (!record && remoteAssetFetcher) {
          const remoteBlob = await remoteAssetFetcher(assetId);
          if (remoteBlob) {
            const bmp = await createImageBitmap(remoteBlob);
            await saveAssetRecord({
              id: assetId,
              blob: remoteBlob,
              width: bmp.width,
              height: bmp.height,
              updatedAt: Date.now(),
            });
            bitmaps.set(assetId, bmp);
            ephemeral.push(bmp);
            return;
          }
        }
        if (record) {
          const bmp = await createImageBitmap(record.blob);
          bitmaps.set(assetId, bmp);
          ephemeral.push(bmp);
        }
      } catch {
        // Skip broken assets cleanly without aborting export
      }
    })
  );

  return {
    bitmaps,
    dispose: () => {
      for (const bmp of ephemeral) {
        try {
          bmp.close();
        } catch {
          // Ignore already-closed bitmap
        }
      }
    },
  };
}
