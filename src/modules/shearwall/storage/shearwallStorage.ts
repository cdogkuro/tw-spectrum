import type {
  SavedShearWallRecord,
  ShearWallDeepBeamModel,
} from '../types/shearwall';

const RECORDS_STORAGE_KEY = 'tw_shearwall_saved_records_v1';
const DRAFT_STORAGE_KEY = 'tw_shearwall_draft_v1';

export interface ShearWallDraft {
  model: ShearWallDeepBeamModel;
  activeRecordId: string | null;
  activeRecordName: string;
  updatedAt: number;
}

export function createShearWallRecordId(): string {
  const rand = Math.floor(Math.random() * 0xffffff)
    .toString(16)
    .padStart(6, '0');
  return `sw_${Date.now()}_${rand}`;
}

export function loadShearWallDraft(): ShearWallDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ShearWallDraft;
    if (
      !parsed ||
      !parsed.model ||
      !parsed.model.wallState ||
      !Array.isArray(parsed.model.wallState.walls) ||
      !parsed.model.beamState
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveShearWallDraft(draft: ShearWallDraft): void {
  try {
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

export async function listShearWallRecords(): Promise<SavedShearWallRecord[]> {
  try {
    const raw = localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedShearWallRecord[];
    return Array.isArray(parsed)
      ? parsed.sort((a, b) => b.updatedAt - a.updatedAt)
      : [];
  } catch {
    return [];
  }
}

export async function saveShearWallRecord(record: SavedShearWallRecord): Promise<void> {
  const existing = await listShearWallRecords();
  const next = [record, ...existing.filter((r) => r.id !== record.id)].sort(
    (a, b) => b.updatedAt - a.updatedAt
  );
  try {
    localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

export async function deleteShearWallRecord(id: string): Promise<void> {
  const existing = await listShearWallRecords();
  const next = existing.filter((r) => r.id !== id);
  try {
    localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}
