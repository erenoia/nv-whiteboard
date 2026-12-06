import { createElementId, renderBoardThumbnailWebP } from '../engine';
import {
  createBoardRecord,
  getAssetRecord,
  listAllBoardRecordsForSync,
  purgeBoardRecord,
  saveAssetRecord,
  saveBoard,
  type BoardRecord,
  type AssetRecord,
} from '../storage/boardDb';
import { compressBoardToGzip, decompressBoardFromGzip } from '../storage/compression';
import {
  deleteDriveFile,
  downloadDriveAssetByFileId,
  downloadDriveFile,
  DriveAuthError,
  fetchServerAuthToken,
  findOrCreateAppFolder,
  getDriveFileMeta,
  getValidAccessToken,
  listDriveAssetFiles,
  listDriveBoardFiles,
  uploadBoardFile,
  uploadDriveAssetFile,
  type DriveFileMeta,
} from './googleDrive';

export interface SyncResult {
  syncedAt: number;
  uploaded: number;
  downloaded: number;
  deleted: number;
}

const TIMESTAMP_TOLERANCE_MS = 500;
let activeSyncPromise: Promise<SyncResult> | null = null;

async function uploadLocalRecord(
  token: string,
  folderId: string,
  record: BoardRecord
): Promise<BoardRecord> {
  const gzBytes = await compressBoardToGzip({
    id: record.id,
    title: record.title,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    background: record.background,
    theme: record.theme,
    camera: record.camera,
    pinned: record.pinned,
    tags: record.tags,
    thumbnail: record.thumbnail,
    elements: record.elements,
  });

  const uploaded = await uploadBoardFile(token, folderId, record, gzBytes);
  const synced: BoardRecord = {
    ...record,
    driveFileId: uploaded.id,
    remoteModifiedTime: uploaded.modifiedTimeMs,
    remoteHeadRevisionId: uploaded.headRevisionId,
    syncStatus: 'synced',
  };
  await saveBoard(synced);
  return synced;
}

export function hasRemoteChangedSinceLastSync(
  local: Pick<BoardRecord, 'remoteHeadRevisionId' | 'remoteModifiedTime'>,
  remote: Pick<DriveFileMeta, 'headRevisionId' | 'modifiedTimeMs'>
): boolean {
  if (
    local.remoteHeadRevisionId &&
    remote.headRevisionId &&
    local.remoteHeadRevisionId !== remote.headRevisionId
  ) {
    return true;
  }
  if (
    local.remoteModifiedTime !== undefined &&
    remote.modifiedTimeMs > local.remoteModifiedTime + TIMESTAMP_TOLERANCE_MS
  ) {
    return true;
  }
  return false;
}

export type SyncDecision =
  | 'delete-remote'
  | 'purge-local'
  | 'upload-local'
  | 'pull-remote'
  | 'mark-synced'
  | 'noop';

export function resolveSyncDecision(
  local: Pick<
    BoardRecord,
    'deletedAt' | 'driveFileId' | 'updatedAt' | 'syncStatus' | 'remoteHeadRevisionId' | 'remoteModifiedTime'
  >,
  matchedRemote?: Pick<DriveFileMeta, 'id' | 'updatedAt' | 'modifiedTimeMs' | 'headRevisionId'>
): SyncDecision {
  if (local.deletedAt) {
    return local.driveFileId || matchedRemote ? 'delete-remote' : 'purge-local';
  }
  if (!matchedRemote) {
    return local.syncStatus === 'synced' && local.driveFileId ? 'purge-local' : 'upload-local';
  }
  const remoteUpdated = matchedRemote.updatedAt ?? matchedRemote.modifiedTimeMs;
  if (
    local.updatedAt > remoteUpdated + TIMESTAMP_TOLERANCE_MS ||
    local.syncStatus === 'pending'
  ) {
    return 'upload-local';
  }
  if (remoteUpdated > local.updatedAt + TIMESTAMP_TOLERANCE_MS) {
    return 'pull-remote';
  }
  if (
    local.syncStatus !== 'synced' ||
    local.driveFileId !== matchedRemote.id ||
    local.remoteHeadRevisionId !== matchedRemote.headRevisionId
  ) {
    return 'mark-synced';
  }
  return 'noop';
}

export async function ensureBoardAssetsDownloaded(
  elements: readonly BoardRecord['elements'][number][],
  deps: {
    remoteAssets: ReadonlyMap<string, string>;
    getLocalAsset: (assetId: string) => Promise<AssetRecord | undefined>;
    downloadRemoteAsset: (fileId: string) => Promise<Blob | null>;
    saveLocalAsset: (asset: AssetRecord) => Promise<void>;
  }
): Promise<number> {
  let downloadedCount = 0;
  const seen = new Set<string>();

  for (const el of elements) {
    if (el.type !== 'image' || !el.assetId || seen.has(el.assetId)) continue;
    seen.add(el.assetId);

    const existing = await deps.getLocalAsset(el.assetId);
    if (existing) continue;

    const remoteFileId = deps.remoteAssets.get(el.assetId);
    if (!remoteFileId) continue;

    const blob = await deps.downloadRemoteAsset(remoteFileId).catch(() => null);
    if (!blob) continue;

    let width = Math.max(1, Math.round(el.width));
    let height = Math.max(1, Math.round(el.height));
    if (typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(blob);
        width = bmp.width;
        height = bmp.height;
        bmp.close();
      } catch {
        // Fall back to element dimensions
      }
    }

    await deps.saveLocalAsset({
      id: el.assetId,
      blob,
      width,
      height,
      updatedAt: Date.now(),
    });
    downloadedCount++;
  }

  return downloadedCount;
}

async function pullRemoteIntoLocal(
  token: string,
  local: BoardRecord,
  remote: DriveFileMeta,
  remoteAssets: ReadonlyMap<string, string>
): Promise<BoardRecord> {
  const buffer = await downloadDriveFile(token, remote.id);
  const decoded = await decompressBoardFromGzip(buffer);
  await ensureBoardAssetsDownloaded(decoded.elements, {
    remoteAssets,
    getLocalAsset: getAssetRecord,
    downloadRemoteAsset: (fileId) => downloadDriveAssetByFileId(token, fileId),
    saveLocalAsset: saveAssetRecord,
  });
  const remoteUpdated = remote.updatedAt ?? remote.modifiedTimeMs;
  const updatedLocal: BoardRecord = {
    ...local,
    title: decoded.title,
    createdAt: decoded.createdAt ?? local.createdAt,
    updatedAt: decoded.updatedAt ?? remoteUpdated,
    pinned: decoded.pinned ?? local.pinned,
    tags: decoded.tags ?? local.tags,
    background: decoded.background,
    theme: decoded.theme,
    camera: decoded.camera,
    elements: decoded.elements,
    thumbnail:
      decoded.thumbnail ?? renderBoardThumbnailWebP(decoded.elements, decoded.theme),
    driveFileId: remote.id,
    remoteModifiedTime: remote.modifiedTimeMs,
    remoteHeadRevisionId: remote.headRevisionId,
    syncStatus: 'synced',
  };
  await saveBoard(updatedLocal);
  return updatedLocal;
}

async function runSyncPass(token: string): Promise<SyncResult> {
  const folderId = await findOrCreateAppFolder(token);
  const [remoteFiles, localRecords, remoteAssets] = await Promise.all([
    listDriveBoardFiles(token, folderId),
    listAllBoardRecordsForSync(),
    listDriveAssetFiles(token, folderId),
  ]);

  const remoteByFileId = new Map<string, DriveFileMeta>();
  const remoteByBoardId = new Map<string, DriveFileMeta>();
  for (const file of remoteFiles) {
    remoteByFileId.set(file.id, file);
    if (file.boardId) {
      remoteByBoardId.set(file.boardId, file);
    }
  }

  const handledRemoteFileIds = new Set<string>();
  let uploaded = 0;
  let downloaded = 0;
  let deleted = 0;

  for (const record of localRecords) {
    const matchedRemote =
      (record.driveFileId ? remoteByFileId.get(record.driveFileId) : undefined) ??
      remoteByBoardId.get(record.id);

    if (record.deletedAt) {
      const fileIdToDelete = record.driveFileId ?? matchedRemote?.id;
      if (fileIdToDelete) {
        await deleteDriveFile(token, fileIdToDelete);
        handledRemoteFileIds.add(fileIdToDelete);
        deleted++;
      }
      await purgeBoardRecord(record.id);
      continue;
    }

    if (matchedRemote) {
      handledRemoteFileIds.add(matchedRemote.id);
      const remoteUpdated = matchedRemote.updatedAt ?? matchedRemote.modifiedTimeMs;
      const localWantsUpload =
        record.updatedAt > remoteUpdated + TIMESTAMP_TOLERANCE_MS ||
        record.syncStatus === 'pending';

      if (localWantsUpload) {
        // Double-check live remote metadata right before PATCHing to prevent multi-device overwrites
        const liveRemote = (await getDriveFileMeta(token, matchedRemote.id)) ?? matchedRemote;
        if (hasRemoteChangedSinceLastSync(record, liveRemote)) {
          // Conflict detected: save local edits as "(Conflict Copy)" and pull remote cleanly
          const conflictCopy = await createBoardRecord({
            title: `${record.title} (Conflict Copy)`,
            createdAt: Date.now(),
            updatedAt: record.updatedAt,
            pinned: record.pinned,
            tags: record.tags,
            folder: record.folder,
            background: record.background,
            theme: record.theme,
            camera: record.camera,
            thumbnail: record.thumbnail,
            elements: record.elements,
          });
          await uploadLocalRecord(token, folderId, conflictCopy);
          await pullRemoteIntoLocal(token, record, liveRemote, remoteAssets);
          uploaded++;
          downloaded++;
        } else {
          await uploadLocalRecord(token, folderId, {
            ...record,
            driveFileId: matchedRemote.id,
          });
          uploaded++;
        }
      } else if (remoteUpdated > record.updatedAt + TIMESTAMP_TOLERANCE_MS) {
        await pullRemoteIntoLocal(token, record, matchedRemote, remoteAssets);
        downloaded++;
      } else if (
        record.syncStatus !== 'synced' ||
        record.driveFileId !== matchedRemote.id ||
        record.remoteHeadRevisionId !== matchedRemote.headRevisionId
      ) {
        await saveBoard({
          ...record,
          driveFileId: matchedRemote.id,
          remoteModifiedTime: matchedRemote.modifiedTimeMs,
          remoteHeadRevisionId: matchedRemote.headRevisionId,
          syncStatus: 'synced',
        });
      }
    } else {
      if (record.syncStatus === 'synced' && record.driveFileId) {
        await purgeBoardRecord(record.id);
        deleted++;
      } else {
        await uploadLocalRecord(token, folderId, {
          ...record,
          driveFileId: undefined,
          remoteModifiedTime: undefined,
          remoteHeadRevisionId: undefined,
        });
        uploaded++;
      }
    }
  }

  for (const remote of remoteFiles) {
    if (handledRemoteFileIds.has(remote.id)) continue;

    const buffer = await downloadDriveFile(token, remote.id);
    const decoded = await decompressBoardFromGzip(buffer);
    await ensureBoardAssetsDownloaded(decoded.elements, {
      remoteAssets,
      getLocalAsset: getAssetRecord,
      downloadRemoteAsset: (fileId) => downloadDriveAssetByFileId(token, fileId),
      saveLocalAsset: saveAssetRecord,
    });
    await createBoardRecord({
      id: decoded.id ?? remote.boardId ?? createElementId(),
      title: decoded.title,
      createdAt: decoded.createdAt ?? remote.modifiedTimeMs ?? Date.now(),
      updatedAt: decoded.updatedAt ?? remote.updatedAt ?? remote.modifiedTimeMs ?? Date.now(),
      syncStatus: 'synced',
      driveFileId: remote.id,
      remoteModifiedTime: remote.modifiedTimeMs,
      remoteHeadRevisionId: remote.headRevisionId,
      pinned: decoded.pinned,
      tags: decoded.tags,
      background: decoded.background,
      theme: decoded.theme,
      camera: decoded.camera,
      thumbnail:
        decoded.thumbnail ?? renderBoardThumbnailWebP(decoded.elements, decoded.theme),
      elements: decoded.elements,
    });
    downloaded++;
  }

  // 3. Upload any missing local image assets referenced by active boards
  const updatedLocalBoards = await listAllBoardRecordsForSync();
  const referencedAssetIds = new Set<string>();
  for (const board of updatedLocalBoards) {
    if (board.deletedAt) continue;
    for (const el of board.elements) {
      if (el.type === 'image' && el.assetId) {
        referencedAssetIds.add(el.assetId);
      }
    }
  }

  if (referencedAssetIds.size > 0) {
    for (const assetId of referencedAssetIds) {
      if (remoteAssets.has(assetId)) continue;
      const localAsset = await getAssetRecord(assetId);
      if (localAsset) {
        await uploadDriveAssetFile(token, folderId, assetId, localAsset.blob);
      }
    }
  }

  return {
    syncedAt: Date.now(),
    uploaded,
    downloaded,
    deleted,
  };
}

/**
 * Reconciles IndexedDB boards with the user's `nvn Whiteboard` Google Drive folder
 * using `updatedAt` timestamps, conflict-copy protection, and soft-delete tombstones.
 */
export async function syncWithGoogleDrive(): Promise<SyncResult> {
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    if (!navigator.onLine) {
      throw new Error('Offline');
    }

    let token = getValidAccessToken();
    if (!token) {
      const refreshed = await fetchServerAuthToken();
      token = refreshed?.accessToken ?? null;
    }
    if (!token) {
      throw new DriveAuthError('No valid Google Drive token');
    }

    try {
      return await runSyncPass(token);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        const refreshed = await fetchServerAuthToken();
        if (!refreshed?.accessToken) {
          throw err;
        }
        return await runSyncPass(refreshed.accessToken);
      }
      throw err;
    }
  })().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}
