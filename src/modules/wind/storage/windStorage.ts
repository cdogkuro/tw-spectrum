import type { SavedWindRecord, WindFormState } from '../types/wind';

const DB_NAME = 'tw_wind_load_db';
const DB_VERSION = 1;
const STORE_NAME = 'wind_records';
const DRAFT_STORE_NAME = 'wind_drafts';
const DRAFT_RECORD_KEY = 'current_wind_draft';
const LS_FALLBACK_KEY = 'tw_wind_records_v1';
const LS_DRAFT_KEY = 'tw_wind_draft_v1';

export interface WindDraft {
  form: WindFormState;
  activeRecordId: string | null;
  activeRecordName: string;
  updatedAt?: number;
}

interface StoredWindDraft extends WindDraft {
  id: string;
  updatedAt: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      dbPromise = null;
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open Wind IndexedDB'));
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(DRAFT_STORE_NAME)) {
        db.createObjectStore(DRAFT_STORE_NAME, { keyPath: 'id' });
      }
    };
  });
  return dbPromise;
}

function readFallback(): SavedWindRecord[] {
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallback(records: SavedWindRecord[]): void {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(records));
  } catch {
    // ignore storage quota errors
  }
}

export async function listWindRecords(): Promise<SavedWindRecord[]> {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (req.result as SavedWindRecord[]) || [];
        items.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return readFallback().sort((a, b) => b.updatedAt - a.updatedAt);
  }
}

export async function saveWindRecord(record: SavedWindRecord): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    const existing = readFallback().filter((r) => r.id !== record.id);
    existing.unshift(record);
    writeFallback(existing);
  }
}

export async function deleteWindRecord(id: string): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    writeFallback(readFallback().filter((r) => r.id !== id));
  }
}

export async function importWindRecords(records: SavedWindRecord[]): Promise<number> {
  let count = 0;
  for (const rec of records) {
    if (!rec || !rec.id || !rec.form) continue;
    await saveWindRecord(rec);
    count++;
  }
  return count;
}

export function createWindRecordId(): string {
  return `wind_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function loadWindDraft(): WindDraft | null {
  try {
    const raw = localStorage.getItem(LS_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WindDraft;
    if (!parsed || typeof parsed !== 'object' || !parsed.form) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveWindDraft(draft: WindDraft): void {
  try {
    localStorage.setItem(
      LS_DRAFT_KEY,
      JSON.stringify({ ...draft, updatedAt: draft.updatedAt ?? Date.now() })
    );
  } catch {
    // ignore storage errors
  }
}

export async function loadWindDraftFromIndexedDB(): Promise<WindDraft | null> {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE_NAME, 'readonly');
      const req = tx.objectStore(DRAFT_STORE_NAME).get(DRAFT_RECORD_KEY);
      req.onsuccess = () => {
        const stored = req.result as StoredWindDraft | undefined;
        if (!stored || !stored.form) {
          resolve(null);
          return;
        }
        resolve({
          form: stored.form,
          activeRecordId: stored.activeRecordId ?? null,
          activeRecordName: stored.activeRecordName ?? '',
          updatedAt: stored.updatedAt,
        });
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveWindDraftToIndexedDB(draft: WindDraft): Promise<void> {
  try {
    const db = await openDB();
    const record: StoredWindDraft = {
      id: DRAFT_RECORD_KEY,
      form: draft.form,
      activeRecordId: draft.activeRecordId,
      activeRecordName: draft.activeRecordName,
      updatedAt: draft.updatedAt ?? Date.now(),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE_NAME, 'readwrite');
      const req = tx.objectStore(DRAFT_STORE_NAME).put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // fallback handled by localStorage
  }
}

export function downloadWindBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
