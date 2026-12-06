import { describe, expect, it, vi } from 'vitest';
import type { ImageAssetRecord } from '../src/storage/boardDb';
import type { ImageElement } from '../src/engine/types';
import { ensureBoardAssetsDownloaded } from '../src/sync/syncManager';

function makeImageEl(id: string, assetId: string): ImageElement {
  return {
    id,
    type: 'image',
    assetId,
    x: 10,
    y: 20,
    width: 320,
    height: 180,
    bounds: [10, 20, 330, 200],
  };
}

describe('syncManager image asset download on new device', () => {
  it('downloads missing referenced image assets and skips already-cached ones', async () => {
    const localStore = new Map<string, ImageAssetRecord>();
    localStore.set('asset-cached', {
      id: 'asset-cached',
      blob: new Blob(['cached'], { type: 'image/webp' }),
      width: 100,
      height: 100,
      updatedAt: 1000,
    });

    const remoteAssets = new Map<string, string>([
      ['asset-cached', 'drive-file-cached'],
      ['asset-missing-local', 'drive-file-new'],
    ]);

    const downloadRemoteAsset = vi.fn(async (fileId: string) => {
      if (fileId === 'drive-file-new') {
        return new Blob(['remote-webp'], { type: 'image/webp' });
      }
      return null;
    });

    const count = await ensureBoardAssetsDownloaded(
      [
        makeImageEl('img-1', 'asset-cached'),
        makeImageEl('img-2', 'asset-missing-local'),
        makeImageEl('img-3', 'asset-missing-local'), // duplicate reference should download once
        makeImageEl('img-4', 'asset-not-on-drive'),
      ],
      {
        remoteAssets,
        getLocalAsset: async (assetId) => localStore.get(assetId),
        downloadRemoteAsset,
        saveLocalAsset: async (record) => {
          localStore.set(record.id, record);
        },
      }
    );

    expect(count).toBe(1);
    expect(downloadRemoteAsset).toHaveBeenCalledTimes(1);
    expect(downloadRemoteAsset).toHaveBeenCalledWith('drive-file-new');
    const saved = localStore.get('asset-missing-local');
    expect(saved).toBeDefined();
    expect(saved?.width).toBe(320);
    expect(saved?.height).toBe(180);
  });
});
