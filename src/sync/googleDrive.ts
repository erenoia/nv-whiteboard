import type { BoardRecord } from '../storage/boardDb';
import { getApiUrl } from '../utils/apiBase';

const APP_FOLDER_NAME = 'erenoia Whiteboard';
const SESSION_META_KEY = 'erenoia-whiteboard:drive-session:v1';
const TOKEN_STORAGE_KEY = 'erenoia-whiteboard:drive-token:v1';

export interface DriveUserProfile {
  displayName: string;
  emailAddress: string;
  photoLink?: string;
}

export interface DriveSessionMeta {
  wasConnected: boolean;
  folderId?: string;
  user?: DriveUserProfile;
}

export interface DriveFileMeta {
  id: string;
  name: string;
  modifiedTimeMs: number;
  headRevisionId?: string;
  boardId?: string;
  updatedAt?: number;
}

export interface AuthTokenPayload {
  accessToken: string;
  expiresIn: number;
  user: DriveUserProfile;
}

interface StoredToken {
  token: string;
  expiresAt: number;
}

export class DriveAuthError extends Error {
  constructor(message = 'Google Drive authentication expired') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export function loadDriveSessionMeta(): DriveSessionMeta {
  try {
    const raw = localStorage.getItem(SESSION_META_KEY);
    if (!raw) return { wasConnected: false };
    const parsed = JSON.parse(raw) as Partial<DriveSessionMeta>;
    return {
      wasConnected: Boolean(parsed.wasConnected),
      folderId: typeof parsed.folderId === 'string' ? parsed.folderId : undefined,
      user: parsed.user,
    };
  } catch {
    return { wasConnected: false };
  }
}

function saveDriveSessionMeta(meta: DriveSessionMeta): void {
  try {
    localStorage.setItem(SESSION_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage errors
  }
}

function loadStoredToken(): StoredToken | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredToken>;
    if (typeof parsed.token === 'string' && typeof parsed.expiresAt === 'number') {
      return { token: parsed.token, expiresAt: parsed.expiresAt };
    }
    return null;
  } catch {
    return null;
  }
}

function saveStoredToken(token: string, expiresInSec: number): void {
  try {
    const expiresAt = Date.now() + Math.max(60, expiresInSec) * 1000;
    sessionStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify({ token, expiresAt }));
  } catch {
    // Ignore storage errors
  }
}

export function clearStoredToken(): void {
  try {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function getValidAccessToken(): string | null {
  const stored = loadStoredToken();
  if (!stored) return null;
  if (Date.now() >= stored.expiresAt - 60_000) {
    return null;
  }
  return stored.token;
}

/**
 * Silently exchanges the HttpOnly refresh token cookie on the server for a fresh
 * short-lived Google Drive access token. Returns null on 401 (not signed in).
 */
export async function fetchServerAuthToken(): Promise<AuthTokenPayload | null> {
  if (!navigator.onLine) {
    return null;
  }

  const res = await fetch(getApiUrl('/api/auth/token'), {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  });

  if (res.status === 401) {
    clearStoredToken();
    saveDriveSessionMeta({ wasConnected: false });
    return null;
  }

  const contentType = res.headers.get('content-type') ?? '';
  if (!res.ok || !contentType.includes('application/json')) {
    return null;
  }

  const data = (await res.json()) as Partial<AuthTokenPayload>;
  if (!data.accessToken || !data.user) {
    return null;
  }

  const expiresIn = typeof data.expiresIn === 'number' ? data.expiresIn : 3600;
  saveStoredToken(data.accessToken, expiresIn);

  const prevMeta = loadDriveSessionMeta();
  saveDriveSessionMeta({
    ...prevMeta,
    wasConnected: true,
    user: data.user,
  });

  return {
    accessToken: data.accessToken,
    expiresIn,
    user: data.user,
  };
}

/**
 * Starts the server-backed OAuth 2.0 Authorization Code flow via full-page redirect
 * (works reliably inside installed Windows & Android PWAs without popup blockers).
 */
export function startGoogleDriveLogin(): void {
  window.location.assign(getApiUrl('/api/auth/login'));
}

export async function signOutGoogleDrive(): Promise<void> {
  clearStoredToken();
  saveDriveSessionMeta({ wasConnected: false });

  if (navigator.onLine) {
    try {
      await fetch(getApiUrl('/api/auth/logout'), {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // Best-effort server logout
    }
  }
}

async function driveFetch(url: string, token: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(url, { ...init, headers });
  if (response.status === 401) {
    clearStoredToken();
    throw new DriveAuthError(`Google Drive auth failed (${response.status})`);
  }
  if (response.status === 403) {
    try {
      const cloned = response.clone();
      const errBody = (await cloned.json()) as {
        error?: { errors?: { reason?: string }[] };
      };
      const reason = errBody?.error?.errors?.[0]?.reason ?? '';
      const isQuotaOrRate =
        reason === 'userRateLimitExceeded' ||
        reason === 'rateLimitExceeded' ||
        reason === 'dailyLimitExceeded' ||
        reason === 'storageQuotaExceeded';
      if (!isQuotaOrRate) {
        clearStoredToken();
        throw new DriveAuthError(`Google Drive auth failed (${response.status})`);
      }
    } catch (e) {
      if (e instanceof DriveAuthError) throw e;
    }
  }
  return response;
}

export async function findOrCreateAppFolder(token: string): Promise<string> {
  const meta = loadDriveSessionMeta();
  if (meta.folderId) {
    const check = await driveFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(meta.folderId)}?fields=id,trashed`,
      token
    );
    if (check.ok) {
      const folderInfo = (await check.json()) as { id?: string; trashed?: boolean };
      if (folderInfo.id && !folderInfo.trashed) {
        return folderInfo.id;
      }
    }
  }

  const query = encodeURIComponent(
    `name = '${APP_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const listRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive&fields=files(id,name)&pageSize=1`,
    token
  );
  if (!listRes.ok) {
    throw new Error(`Failed to query app folder (${listRes.status})`);
  }
  const listJson = (await listRes.json()) as { files?: { id: string }[] };
  if (listJson.files && listJson.files.length > 0) {
    const folderId = listJson.files[0].id;
    saveDriveSessionMeta({ ...loadDriveSessionMeta(), folderId });
    return folderId;
  }

  const createRes = await driveFetch('https://www.googleapis.com/drive/v3/files?fields=id', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: APP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    throw new Error(`Failed to create app folder (${createRes.status})`);
  }
  const created = (await createRes.json()) as { id: string };
  saveDriveSessionMeta({ ...loadDriveSessionMeta(), folderId: created.id });
  return created.id;
}

export async function listDriveBoardFiles(
  token: string,
  folderId: string
): Promise<DriveFileMeta[]> {
  const query = encodeURIComponent(
    `'${folderId}' in parents and not name contains 'asset_' and trashed = false`
  );
  const allFiles: {
    id: string;
    name: string;
    modifiedTime?: string;
    headRevisionId?: string;
    appProperties?: Record<string, string>;
  }[] = [];
  let pageToken: string | undefined;

  do {
    const pageParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const res = await driveFetch(
      `https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive&fields=nextPageToken,files(id,name,modifiedTime,headRevisionId,appProperties)&pageSize=1000${pageParam}`,
      token
    );
    if (!res.ok) {
      throw new Error(`Failed to list Drive boards (${res.status})`);
    }
    const data = (await res.json()) as {
      nextPageToken?: string;
      files?: typeof allFiles;
    };
    if (data.files) allFiles.push(...data.files);
    pageToken = data.nextPageToken;
  } while (pageToken);

  return allFiles
    .filter(
      (f) =>
        f.name.endsWith('.vn.gz') ||
        f.name.endsWith('.nvn.gz') ||
        Boolean(f.appProperties?.boardId)
    )
    .map((f) => ({
      id: f.id,
      name: f.name,
      modifiedTimeMs: f.modifiedTime ? Date.parse(f.modifiedTime) : 0,
      headRevisionId: f.headRevisionId,
      boardId: f.appProperties?.boardId,
      updatedAt: f.appProperties?.updatedAt ? Number(f.appProperties.updatedAt) : undefined,
    }));
}

export async function getDriveFileMeta(
  token: string,
  fileId: string
): Promise<DriveFileMeta | null> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      fileId
    )}?fields=id,name,modifiedTime,headRevisionId,trashed,appProperties`,
    token
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Failed to inspect Drive file (${res.status})`);
  }
  const f = (await res.json()) as {
    id: string;
    name: string;
    modifiedTime?: string;
    headRevisionId?: string;
    trashed?: boolean;
    appProperties?: Record<string, string>;
  };
  if (f.trashed) return null;
  return {
    id: f.id,
    name: f.name,
    modifiedTimeMs: f.modifiedTime ? Date.parse(f.modifiedTime) : 0,
    headRevisionId: f.headRevisionId,
    boardId: f.appProperties?.boardId,
    updatedAt: f.appProperties?.updatedAt ? Number(f.appProperties.updatedAt) : undefined,
  };
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  binaryData: Uint8Array,
  boundary: string
): Blob {
  const metaPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/gzip\r\n\r\n`;
  const endPart = `\r\n--${boundary}--`;

  return new Blob([metaPart, new Uint8Array(binaryData), endPart], {
    type: `multipart/related; boundary=${boundary}`,
  });
}

export async function uploadBoardFile(
  token: string,
  folderId: string,
  board: BoardRecord,
  gzBytes: Uint8Array
): Promise<{ id: string; modifiedTimeMs: number; headRevisionId?: string }> {
  const boundary = `erenoia_boundary_${Date.now().toString(36)}`;
  const metadataBase = {
    name: `${board.id}.vn.gz`,
    appProperties: {
      boardId: board.id,
      updatedAt: String(board.updatedAt),
    },
  };

  if (board.driveFileId) {
    const patchBody = buildMultipartBody(metadataBase, gzBytes, boundary);
    const patchRes = await driveFetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        board.driveFileId
      )}?uploadType=multipart&fields=id,modifiedTime,headRevisionId`,
      token,
      {
        method: 'PATCH',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: patchBody,
      }
    );
    if (patchRes.ok) {
      const json = (await patchRes.json()) as {
        id: string;
        modifiedTime?: string;
        headRevisionId?: string;
      };
      return {
        id: json.id,
        modifiedTimeMs: json.modifiedTime ? Date.parse(json.modifiedTime) : Date.now(),
        headRevisionId: json.headRevisionId,
      };
    }
    if (patchRes.status !== 404) {
      throw new Error(`Failed to update Drive file (${patchRes.status})`);
    }
  }

  const createBody = buildMultipartBody(
    { ...metadataBase, parents: [folderId] },
    gzBytes,
    boundary
  );
  const createRes = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime,headRevisionId',
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body: createBody,
    }
  );
  if (!createRes.ok) {
    throw new Error(`Failed to upload Drive file (${createRes.status})`);
  }
  const json = (await createRes.json()) as {
    id: string;
    modifiedTime?: string;
    headRevisionId?: string;
  };
  return {
    id: json.id,
    modifiedTimeMs: json.modifiedTime ? Date.parse(json.modifiedTime) : Date.now(),
    headRevisionId: json.headRevisionId,
  };
}

export async function downloadDriveFile(token: string, fileId: string): Promise<ArrayBuffer> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    token
  );
  if (!res.ok) {
    throw new Error(`Failed to download Drive file (${res.status})`);
  }
  return res.arrayBuffer();
}

export async function deleteDriveFile(token: string, fileId: string): Promise<void> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    token,
    { method: 'DELETE' }
  );
  if (!res.ok && res.status !== 404) {
    throw new Error(`Failed to delete Drive file (${res.status})`);
  }
}

export async function listDriveAssetFiles(
  token: string,
  folderId: string
): Promise<Map<string, string>> {
  const query = encodeURIComponent(
    `'${folderId}' in parents and name contains 'asset_' and trashed = false`
  );
  const map = new Map<string, string>();
  let pageToken: string | undefined;

  do {
    const pageParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const res = await driveFetch(
      `https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive&fields=nextPageToken,files(id,name)&pageSize=1000${pageParam}`,
      token
    );
    if (!res.ok) return map;

    const data = (await res.json()) as {
      nextPageToken?: string;
      files?: { id: string; name: string }[];
    };
    for (const f of data.files ?? []) {
      const match = /^asset_([a-f0-9]+)\.webp$/i.exec(f.name);
      if (match) {
        map.set(match[1], f.id);
      }
    }
    pageToken = data.nextPageToken;
  } while (pageToken);

  return map;
}

export async function uploadDriveAssetFile(
  token: string,
  folderId: string,
  assetId: string,
  webpBlob: Blob
): Promise<string> {
  const boundary = `erenoia_asset_${Date.now().toString(36)}`;
  const metadata = {
    name: `asset_${assetId}.webp`,
    parents: [folderId],
    appProperties: { assetId },
  };
  const metaPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: image/webp\r\n\r\n`;
  const endPart = `\r\n--${boundary}--`;

  const body = new Blob([metaPart, webpBlob, endPart], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const res = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    }
  );
  if (!res.ok) {
    throw new Error(`Failed to upload asset (${res.status})`);
  }
  const json = (await res.json()) as { id: string };
  return json.id;
}

export async function downloadDriveAssetByFileId(
  token: string,
  fileId: string
): Promise<Blob | null> {
  const fileRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    token
  );
  if (!fileRes.ok) return null;
  return fileRes.blob();
}

export async function downloadDriveAssetByAssetId(
  assetId: string
): Promise<Blob | null> {
  if (!navigator.onLine) return null;
  const token = getValidAccessToken();
  if (!token) return null;

  const folderId = await findOrCreateAppFolder(token);
  const fileName = `asset_${assetId}.webp`;
  const query = encodeURIComponent(
    `'${folderId}' in parents and name = '${fileName}' and trashed = false`
  );
  const listRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive&fields=files(id)&pageSize=1`,
    token
  );
  if (!listRes.ok) return null;
  const listJson = (await listRes.json()) as { files?: { id: string }[] };
  const fileId = listJson.files?.[0]?.id;
  if (!fileId) return null;

  const fileRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    token
  );
  if (!fileRes.ok) return null;
  return fileRes.blob();
}
