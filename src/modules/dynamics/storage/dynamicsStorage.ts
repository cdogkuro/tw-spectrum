import type { SavedDynamicsRecord, ShearBuildingModel } from '../types/dynamics';

const RECORDS_STORAGE_KEY = 'tw_dynamics_saved_records_v1';
const DRAFT_STORAGE_KEY = 'tw_dynamics_draft_v1';

export interface DynamicsDraft {
  model: ShearBuildingModel;
  activeRecordId: string | null;
  activeRecordName: string;
  updatedAt: number;
}

export function createDynamicsRecordId(): string {
  const rand = Math.floor(Math.random() * 0xffffff)
    .toString(16)
    .padStart(6, '0');
  return `dyn_${Date.now()}_${rand}`;
}

export function loadDynamicsDraft(): DynamicsDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DynamicsDraft;
    if (!parsed || !parsed.model || !Array.isArray(parsed.model.stories)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveDynamicsDraft(draft: DynamicsDraft): void {
  try {
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

export async function listDynamicsRecords(): Promise<SavedDynamicsRecord[]> {
  try {
    const raw = localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedDynamicsRecord[];
    return Array.isArray(parsed)
      ? parsed.sort((a, b) => b.updatedAt - a.updatedAt)
      : [];
  } catch {
    return [];
  }
}

export async function saveDynamicsRecord(record: SavedDynamicsRecord): Promise<void> {
  const existing = await listDynamicsRecords();
  const next = [record, ...existing.filter((r) => r.id !== record.id)].sort(
    (a, b) => b.updatedAt - a.updatedAt
  );
  try {
    localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

export async function deleteDynamicsRecord(id: string): Promise<void> {
  const existing = await listDynamicsRecords();
  const next = existing.filter((r) => r.id !== id);
  try {
    localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}
