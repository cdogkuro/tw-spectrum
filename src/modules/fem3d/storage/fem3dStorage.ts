import type { Model3D, SavedFem3DRecord } from '../types/fem3d';

const RECORDS_STORAGE_KEY = 'tw_fem3d_saved_records_v1';
const DRAFT_STORAGE_KEY = 'tw_fem3d_draft_v1';

export interface Fem3DDraft {
  model: Model3D;
  activeRecordId: string | null;
  activeRecordName: string;
  updatedAt: number;
}

export function createFem3DRecordId(): string {
  const rand = Math.floor(Math.random() * 0xffffff)
    .toString(16)
    .padStart(6, '0');
  return `fem3d_${Date.now()}_${rand}`;
}

export function loadFem3DDraft(): Fem3DDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Fem3DDraft;
  } catch {
    return null;
  }
}

export function saveFem3DDraft(draft: Fem3DDraft): void {
  try {
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

export async function listFem3DRecords(): Promise<SavedFem3DRecord[]> {
  try {
    const raw = localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedFem3DRecord[];
    return Array.isArray(parsed)
      ? parsed.sort((a, b) => b.updatedAt - a.updatedAt)
      : [];
  } catch {
    return [];
  }
}

export async function saveFem3DRecord(record: SavedFem3DRecord): Promise<void> {
  const existing = await listFem3DRecords();
  const next = [record, ...existing.filter((r) => r.id !== record.id)].sort(
    (a, b) => b.updatedAt - a.updatedAt
  );
  try {
    localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

export async function deleteFem3DRecord(id: string): Promise<void> {
  const existing = await listFem3DRecords();
  const next = existing.filter((r) => r.id !== id);
  try {
    localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}
