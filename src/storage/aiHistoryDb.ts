import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AiSubject } from '../store/whiteboardStore';

export interface AiChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  imagePreview?: string;
  model?: string;
  durationSec?: number;
  createdAt?: number;
}

export interface ActiveSubjectChatRecord {
  subject: AiSubject;
  sessionId: string;
  messages: AiChatMessage[];
  updatedAt: number;
}

export interface AiChatSession {
  id: string;
  subject: AiSubject;
  title: string;
  messages: AiChatMessage[];
  createdAt: number;
  updatedAt: number;
}

interface AiHistoryDBSchema extends DBSchema {
  active_chats: {
    key: AiSubject;
    value: ActiveSubjectChatRecord;
  };
  chat_sessions: {
    key: string;
    value: AiChatSession;
    indexes: { 'by-updated': number };
  };
}

const DB_NAME = 'erenoia-whiteboard-ai-db';
const DB_VERSION = 1;
const MAX_HISTORY_SESSIONS = 60;
const LS_ACTIVE_KEY = 'erenoia-whiteboard:ai-active:v1';
const LS_SESSIONS_KEY = 'erenoia-whiteboard:ai-sessions:v1';

const SUBJECTS: readonly AiSubject[] = ['general', 'math', 'physics', 'science'];

let dbPromise: Promise<IDBPDatabase<AiHistoryDBSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<AiHistoryDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<AiHistoryDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('active_chats')) {
          db.createObjectStore('active_chats', { keyPath: 'subject' });
        }
        if (!db.objectStoreNames.contains('chat_sessions')) {
          const store = db.createObjectStore('chat_sessions', { keyPath: 'id' });
          store.createIndex('by-updated', 'updatedAt');
        }
      },
    });
  }
  return dbPromise;
}

export function createAiSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function deriveAiSessionTitle(messages: readonly AiChatMessage[]): string {
  const firstUser = messages.find((m) => m.role === 'user' && m.text.trim().length > 0);
  const raw = (firstUser?.text || messages[0]?.text || 'New Chat').replace(/\s+/g, ' ').trim();
  return raw.length > 64 ? `${raw.slice(0, 61)}...` : raw;
}

function stripImagesForLocalStorage(messages: readonly AiChatMessage[]): AiChatMessage[] {
  return messages.map(({ imagePreview: _img, ...rest }) => rest);
}

function readLocalStorageActive(): Record<AiSubject, { sessionId: string; messages: AiChatMessage[] }> {
  const empty: Record<AiSubject, { sessionId: string; messages: AiChatMessage[] }> = {
    general: { sessionId: createAiSessionId(), messages: [] },
    math: { sessionId: createAiSessionId(), messages: [] },
    physics: { sessionId: createAiSessionId(), messages: [] },
    science: { sessionId: createAiSessionId(), messages: [] },
  };
  try {
    const raw = localStorage.getItem(LS_ACTIVE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<
      Record<AiSubject, { sessionId?: string; messages?: AiChatMessage[] }>
    >;
    for (const subj of SUBJECTS) {
      const entry = parsed?.[subj];
      if (entry && Array.isArray(entry.messages)) {
        empty[subj] = {
          sessionId: typeof entry.sessionId === 'string' && entry.sessionId ? entry.sessionId : empty[subj].sessionId,
          messages: entry.messages,
        };
      }
    }
  } catch {
    // Ignore parse/storage errors
  }
  return empty;
}

function writeLocalStorageActive(
  subject: AiSubject,
  sessionId: string,
  messages: readonly AiChatMessage[]
): void {
  try {
    const existing = readLocalStorageActive();
    existing[subject] = {
      sessionId,
      messages: stripImagesForLocalStorage(messages),
    };
    localStorage.setItem(LS_ACTIVE_KEY, JSON.stringify(existing));
  } catch {
    // Ignore quota errors
  }
}

export async function loadActiveAiChats(): Promise<
  Record<AiSubject, { sessionId: string; messages: AiChatMessage[] }>
> {
  const result = readLocalStorageActive();
  try {
    const db = await getDb();
    const rows = await db.getAll('active_chats');
    for (const row of rows) {
      if (SUBJECTS.includes(row.subject) && Array.isArray(row.messages)) {
        result[row.subject] = {
          sessionId: row.sessionId || result[row.subject].sessionId,
          messages: row.messages,
        };
      }
    }
  } catch {
    // Fallback already loaded from localStorage
  }
  return result;
}

export async function saveActiveAiChat(
  subject: AiSubject,
  sessionId: string,
  messages: AiChatMessage[]
): Promise<void> {
  const now = Date.now();
  writeLocalStorageActive(subject, sessionId, messages);
  try {
    const db = await getDb();
    await db.put('active_chats', {
      subject,
      sessionId,
      messages,
      updatedAt: now,
    });
  } catch {
    // localStorage backup already saved
  }
}

export async function upsertAiHistorySession(session: AiChatSession): Promise<void> {
  if (session.messages.length === 0) return;

  try {
    const existingRaw = localStorage.getItem(LS_SESSIONS_KEY);
    const list: AiChatSession[] = existingRaw ? (JSON.parse(existingRaw) as AiChatSession[]) : [];
    const safeSession: AiChatSession = {
      ...session,
      messages: stripImagesForLocalStorage(session.messages),
    };
    const next = [safeSession, ...list.filter((s) => s.id !== session.id)].slice(
      0,
      MAX_HISTORY_SESSIONS
    );
    localStorage.setItem(LS_SESSIONS_KEY, JSON.stringify(next));
  } catch {
    // Ignore localStorage quota errors
  }

  try {
    const db = await getDb();
    await db.put('chat_sessions', session);
    const all = await db.getAllFromIndex('chat_sessions', 'by-updated');
    if (all.length > MAX_HISTORY_SESSIONS) {
      const overflow = all.slice(0, all.length - MAX_HISTORY_SESSIONS);
      const tx = db.transaction('chat_sessions', 'readwrite');
      for (const item of overflow) {
        await tx.store.delete(item.id);
      }
      await tx.done;
    }
  } catch {
    // Ignore IDB errors
  }
}

export async function listAiHistorySessions(): Promise<AiChatSession[]> {
  try {
    const db = await getDb();
    const all = await db.getAllFromIndex('chat_sessions', 'by-updated');
    if (all.length > 0) {
      return all.reverse();
    }
  } catch {
    // Fall back to localStorage
  }

  try {
    const raw = localStorage.getItem(LS_SESSIONS_KEY);
    const parsed = raw ? (JSON.parse(raw) as AiChatSession[]) : [];
    return Array.isArray(parsed)
      ? parsed.sort((a, b) => b.updatedAt - a.updatedAt)
      : [];
  } catch {
    return [];
  }
}

export async function deleteAiHistorySession(sessionId: string): Promise<void> {
  try {
    const raw = localStorage.getItem(LS_SESSIONS_KEY);
    if (raw) {
      const list = (JSON.parse(raw) as AiChatSession[]).filter((s) => s.id !== sessionId);
      localStorage.setItem(LS_SESSIONS_KEY, JSON.stringify(list));
    }
  } catch {
    // Ignore
  }

  try {
    const db = await getDb();
    await db.delete('chat_sessions', sessionId);
  } catch {
    // Ignore
  }
}

export async function clearAllAiHistory(): Promise<void> {
  try {
    localStorage.removeItem(LS_SESSIONS_KEY);
  } catch {
    // Ignore
  }

  try {
    const db = await getDb();
    await db.clear('chat_sessions');
  } catch {
    // Ignore
  }
}
