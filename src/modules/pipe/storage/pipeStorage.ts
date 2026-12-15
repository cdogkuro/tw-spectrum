import type { BuriedPipeInput, SavedPipeRecord } from '../types/pipe';

const DRAFT_KEY = 'structural_platform_pipe_draft_v1';
const RECORDS_KEY = 'structural_platform_pipe_saved_records_v1';

export function loadPipeDraft(): BuriedPipeInput | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BuriedPipeInput;
    if (!parsed || typeof parsed.diameterMm !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function savePipeDraft(input: BuriedPipeInput): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(input));
  } catch {
    // ignore quota errors
  }
}

export function listPipeRecords(): SavedPipeRecord[] {
  try {
    const raw = localStorage.getItem(RECORDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedPipeRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePipeRecord(record: SavedPipeRecord): SavedPipeRecord[] {
  const existing = listPipeRecords().filter((r) => r.id !== record.id);
  const next = [record, ...existing].slice(0, 40);
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}

export function deletePipeRecord(id: string): SavedPipeRecord[] {
  const next = listPipeRecords().filter((r) => r.id !== id);
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}
