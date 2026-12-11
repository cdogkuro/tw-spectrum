import type {
  FrameModel,
  FrameSolutionMethod,
  SavedFrameRecord,
  TrussCastiglianoConfig,
} from '../types/frame';

const STORAGE_KEY = 'tw_frame_records_v1';
const DRAFT_KEY = 'tw_frame_draft_v1';
const IDB_NAME = 'tw_frame_db_v1';
const IDB_STORE = 'kv';
const IDB_DRAFT_KEY = 'latest_draft';

export interface FrameDraft {
  model: FrameModel;
  activeRecordId: string | null;
  activeRecordName: string;
  castiglianoConfig?: TrussCastiglianoConfig;
  activeSolutionMethod?: FrameSolutionMethod;
  activeTab?: 'diagrams' | 'solutions' | 'influence' | 'compare';
  updatedAt?: number;
}

export function createFrameRecordId(): string {
  return `frame_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function loadFrameDraft(): FrameDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FrameDraft;
    if (!parsed || !parsed.model || !Array.isArray(parsed.model.nodes)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveFrameDraft(draft: FrameDraft): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadFrameDraftFromIndexedDB(): Promise<FrameDraft | null> {
  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_DRAFT_KEY);
      req.onsuccess = () => {
        const val = req.result as FrameDraft | undefined;
        resolve(val && val.model ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveFrameDraftToIndexedDB(draft: FrameDraft): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(draft, IDB_DRAFT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function listFrameRecords(): Promise<SavedFrameRecord[]> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedFrameRecord[];
    if (!Array.isArray(parsed)) return [];
    return parsed.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function saveFrameRecord(record: SavedFrameRecord): Promise<void> {
  const existing = await listFrameRecords();
  const next = [record, ...existing.filter((r) => r.id !== record.id)];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export async function deleteFrameRecord(id: string): Promise<void> {
  const existing = await listFrameRecords();
  const next = existing.filter((r) => r.id !== id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export async function importFrameRecords(records: SavedFrameRecord[]): Promise<void> {
  const existing = await listFrameRecords();
  const map = new Map<string, SavedFrameRecord>();
  for (const r of existing) map.set(r.id, r);
  for (const r of records) {
    if (r && r.id && r.model && Array.isArray(r.model.nodes)) {
      map.set(r.id, r);
    }
  }
  const merged = Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage errors
  }
}
