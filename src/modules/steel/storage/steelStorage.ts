import type { SavedSteelRecord, SteelDesignModel } from '../types/steel';

const RECORDS_STORAGE_KEY = 'tw_steel_saved_records_v1';
const DRAFT_STORAGE_KEY = 'tw_steel_draft_v1';

const CURRENT_DRAFT_SCHEMA_VERSION = 3;

export interface SteelDraft {
  model: SteelDesignModel;
  activeRecordId: string | null;
  activeRecordName: string;
  updatedAt: number;
  schemaVersion?: number;
}

export function createSteelRecordId(): string {
  const rand = Math.floor(Math.random() * 0xffffff)
    .toString(16)
    .padStart(6, '0');
  return `st_${Date.now()}_${rand}`;
}

export function loadSteelDraft(): SteelDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SteelDraft;
    if (
      !parsed ||
      !parsed.model ||
      !parsed.model.member ||
      !parsed.model.rbs ||
      !parsed.model.connection ||
      !parsed.model.baseplate
    ) {
      return null;
    }
    // Migrate legacy v1 drafts where 'anchor_only' did not exist and 'anchor_friction' was forced default
    if ((parsed.schemaVersion ?? 1) < CURRENT_DRAFT_SCHEMA_VERSION) {
      if (
        !parsed.model.baseplate.shearTransferMode ||
        parsed.model.baseplate.shearTransferMode === 'anchor_friction'
      ) {
        parsed.model.baseplate = {
          ...parsed.model.baseplate,
          shearTransferMode: 'anchor_only',
        };
      }
      parsed.schemaVersion = CURRENT_DRAFT_SCHEMA_VERSION;
    }
    parsed.model.unitSystem = 'tf-m';
    parsed.model.designMethod = 'LRFD';
    return parsed;
  } catch {
    return null;
  }
}

export function saveSteelDraft(draft: SteelDraft): void {
  try {
    localStorage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({ ...draft, schemaVersion: CURRENT_DRAFT_SCHEMA_VERSION })
    );
  } catch {
    // ignore storage quota errors
  }
}

export async function listSteelRecords(): Promise<SavedSteelRecord[]> {
  try {
    const raw = localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedSteelRecord[];
    return Array.isArray(parsed)
      ? parsed
          .map((rec) => ({
            ...rec,
            model: { ...rec.model, designMethod: 'LRFD' as const },
            summary: { ...rec.summary, designMethod: 'LRFD' as const },
          }))
          .sort((a, b) => b.updatedAt - a.updatedAt)
      : [];
  } catch {
    return [];
  }
}

export async function saveSteelRecord(record: SavedSteelRecord): Promise<void> {
  const existing = await listSteelRecords();
  const next = [record, ...existing.filter((r) => r.id !== record.id)].sort(
    (a, b) => b.updatedAt - a.updatedAt
  );
  try {
    localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

export async function deleteSteelRecord(id: string): Promise<void> {
  const existing = await listSteelRecords();
  const next = existing.filter((r) => r.id !== id);
  try {
    localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}
