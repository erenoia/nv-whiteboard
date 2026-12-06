import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  createElementId,
  renderBoardThumbnailWebP,
  type CameraState,
  type CanvasBackground,
  type CanvasElement,
  type ThemeMode,
} from '../engine';

export type SyncStatus = 'local' | 'synced' | 'pending';

export interface BoardRecord {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  syncStatus: SyncStatus;
  driveFileId?: string;
  remoteModifiedTime?: number;
  remoteHeadRevisionId?: string;
  deletedAt?: number;
  pinned?: boolean;
  tags?: string[];
  folder?: string;
  importSourceKey?: string;
  background: CanvasBackground;
  theme: ThemeMode;
  camera: CameraState;
  thumbnail: string;
  elements: CanvasElement[];
}

export interface AssetRecord {
  id: string;
  blob: Blob;
  width: number;
  height: number;
  updatedAt: number;
}

interface WhiteboardDBSchema extends DBSchema {
  boards: {
    key: string;
    value: BoardRecord;
    indexes: { 'by-updated': number };
  };
  assets: {
    key: string;
    value: AssetRecord;
  };
}

const DB_NAME = 'erenoia-whiteboard-db';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<WhiteboardDBSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<WhiteboardDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<WhiteboardDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('boards')) {
          const store = db.createObjectStore('boards', { keyPath: 'id' });
          store.createIndex('by-updated', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('assets')) {
          db.createObjectStore('assets', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export async function saveAssetRecord(asset: AssetRecord): Promise<void> {
  const db = await getDb();
  await db.put('assets', asset);
}

export async function getAssetRecord(id: string): Promise<AssetRecord | undefined> {
  const db = await getDb();
  return db.get('assets', id);
}

export async function listBoards(): Promise<BoardRecord[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex('boards', 'by-updated');
  return all.filter((b) => !b.deletedAt).reverse();
}

export async function listAllBoardRecordsForSync(): Promise<BoardRecord[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex('boards', 'by-updated');
  return all.reverse();
}

export async function getBoard(id: string): Promise<BoardRecord | undefined> {
  const db = await getDb();
  const record = await db.get('boards', id);
  return record && !record.deletedAt ? record : undefined;
}

export async function saveBoard(record: BoardRecord): Promise<void> {
  const db = await getDb();
  await db.put('boards', record);
}

export async function createBoardRecord(params: {
  id?: string;
  title: string;
  createdAt?: number;
  updatedAt?: number;
  syncStatus?: SyncStatus;
  driveFileId?: string;
  remoteModifiedTime?: number;
  remoteHeadRevisionId?: string;
  pinned?: boolean;
  tags?: string[];
  folder?: string;
  importSourceKey?: string;
  background?: CanvasBackground;
  theme?: ThemeMode;
  camera?: CameraState;
  thumbnail?: string;
  elements?: CanvasElement[];
}): Promise<BoardRecord> {
  const now = Date.now();
  const theme = params.theme ?? 'light';
  const elements = params.elements ?? [];
  const record: BoardRecord = {
    id: params.id ?? createElementId(),
    title: params.title,
    createdAt: params.createdAt ?? now,
    updatedAt: params.updatedAt ?? now,
    syncStatus: params.syncStatus ?? 'local',
    ...(params.driveFileId ? { driveFileId: params.driveFileId } : {}),
    ...(params.remoteModifiedTime !== undefined
      ? { remoteModifiedTime: params.remoteModifiedTime }
      : {}),
    ...(params.remoteHeadRevisionId
      ? { remoteHeadRevisionId: params.remoteHeadRevisionId }
      : {}),
    ...(params.pinned ? { pinned: true } : {}),
    ...(params.tags && params.tags.length > 0 ? { tags: params.tags } : {}),
    ...(params.folder ? { folder: params.folder } : {}),
    ...(params.importSourceKey ? { importSourceKey: params.importSourceKey } : {}),
    background: params.background ?? 'dots',
    theme,
    camera: params.camera ?? { x: 0, y: 0, zoom: 1 },
    thumbnail: params.thumbnail ?? renderBoardThumbnailWebP(elements, theme),
    elements,
  };
  await saveBoard(record);
  return record;
}

export async function duplicateBoardRecord(
  id: string,
  copySuffix: string
): Promise<BoardRecord | null> {
  const existing = await getBoard(id);
  if (!existing) return null;
  const now = Date.now();
  const duplicate: BoardRecord = {
    ...structuredClone(existing),
    id: createElementId(),
    title: `${existing.title} (${copySuffix})`,
    createdAt: now,
    updatedAt: now,
    syncStatus: 'local',
    driveFileId: undefined,
    remoteModifiedTime: undefined,
    remoteHeadRevisionId: undefined,
    deletedAt: undefined,
  };
  await saveBoard(duplicate);
  return duplicate;
}

export async function renameBoardRecord(id: string, title: string): Promise<BoardRecord | null> {
  const existing = await getBoard(id);
  if (!existing) return null;
  const updated: BoardRecord = {
    ...existing,
    title: title.trim() || existing.title,
    updatedAt: Date.now(),
    syncStatus: existing.driveFileId ? 'pending' : existing.syncStatus,
  };
  await saveBoard(updated);
  return updated;
}

/**
 * Deletes a board locally. If the board was already synced to Google Drive (`driveFileId` exists),
 * writes a soft-delete tombstone (`deletedAt`) so SyncManager deletes the remote file before purging.
 */
export async function deleteBoardRecord(id: string): Promise<{ wasTombstoned: boolean }> {
  const db = await getDb();
  const existing = await db.get('boards', id);
  if (!existing) return { wasTombstoned: false };

  if (existing.driveFileId) {
    const tombstone: BoardRecord = {
      ...existing,
      deletedAt: Date.now(),
      updatedAt: Date.now(),
      syncStatus: 'pending',
    };
    await db.put('boards', tombstone);
    return { wasTombstoned: true };
  }

  await db.delete('boards', id);
  return { wasTombstoned: false };
}

export async function purgeBoardRecord(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('boards', id);
}

/**
 * Removes stored image assets that are no longer referenced by any board in IndexedDB.
 */
export async function cleanupOrphanedAssets(): Promise<number> {
  const db = await getDb();
  const [boards, assetKeys] = await Promise.all([
    db.getAll('boards'),
    db.getAllKeys('assets'),
  ]);
  const referenced = new Set<string>();
  for (const board of boards) {
    for (const el of board.elements) {
      if (el.type === 'image' && el.assetId) {
        referenced.add(el.assetId);
      }
    }
  }
  let removed = 0;
  for (const key of assetKeys) {
    if (!referenced.has(key)) {
      await db.delete('assets', key);
      removed++;
    }
  }
  return removed;
}
