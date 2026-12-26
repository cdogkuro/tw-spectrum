import {
  ActiveTab,
  hasMidasRebarData,
  MidasRebarSortMode,
  StructuralModel,
} from '../types/structural';
import { ConcreteDesignParams, DEFAULT_CONCRETE_PARAMS } from './twConcreteCode';

export type RebarSourceMode = 'midas' | 'recalc';

export interface ProjectWorkspaceState {
  activeCaseId: string;
  selectedFrameId: string | null;
  activeTab: ActiveTab;
  concreteParams: ConcreteDesignParams;
  rebarSourceMode: RebarSourceMode;
  midasRebarSortMode?: MidasRebarSortMode;
}

export interface SavedProject {
  id: string;
  name: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  model: StructuralModel;
  workspace: ProjectWorkspaceState;
}

export interface ProjectSummary {
  id: string;
  name: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  source: StructuralModel['metadata']['source'];
  designCode: string;
  storyCount: number;
  frameCount: number;
  loadCaseCount: number;
  hasMidasRebar: boolean;
}

interface ProjectFileEnvelope {
  format: 'framescope-project';
  version: 1;
  exportedAt: string;
  project: SavedProject;
}

const DB_NAME = 'framescope_projects_db';
const DB_VERSION = 1;
const PROJECTS_STORE = 'projects';
const META_STORE = 'meta';
const LAST_ACTIVE_KEY = 'lastActiveProjectId';

function openProjectDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('目前瀏覽器不支援 IndexedDB 本機存檔功能。'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
        const store = db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('無法開啟本機專案資料庫。'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB 交易執行失敗。'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB 交易已中止。'));
  });
}

function reqPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB 讀取失敗。'));
  });
}

export function toProjectSummary(project: SavedProject): ProjectSummary {
  return {
    id: project.id,
    name: project.name,
    notes: project.notes,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    source: project.model.metadata.source,
    designCode: project.model.metadata.designCode,
    storyCount: project.model.stories.length,
    frameCount: project.model.frames.length,
    loadCaseCount: project.model.loadCases.length,
    hasMidasRebar: hasMidasRebarData(project.model),
  };
}

export function createProjectId(): string {
  return `proj-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function listSavedProjects(): Promise<ProjectSummary[]> {
  const db = await openProjectDb();
  try {
    const tx = db.transaction(PROJECTS_STORE, 'readonly');
    const store = tx.objectStore(PROJECTS_STORE);
    const all = (await reqPromise(store.getAll())) as SavedProject[];
    return all
      .filter((item) => item && item.id && item.model)
      .map(toProjectSummary)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } finally {
    db.close();
  }
}

export async function getSavedProject(id: string): Promise<SavedProject | null> {
  const db = await openProjectDb();
  try {
    const tx = db.transaction(PROJECTS_STORE, 'readonly');
    const store = tx.objectStore(PROJECTS_STORE);
    const result = (await reqPromise(store.get(id))) as SavedProject | undefined;
    return result ?? null;
  } finally {
    db.close();
  }
}

export async function saveProjectToDb(project: SavedProject): Promise<ProjectSummary> {
  const db = await openProjectDb();
  try {
    const tx = db.transaction(PROJECTS_STORE, 'readwrite');
    tx.objectStore(PROJECTS_STORE).put(project);
    await txDone(tx);
    return toProjectSummary(project);
  } finally {
    db.close();
  }
}

export async function deleteProjectFromDb(id: string): Promise<void> {
  const db = await openProjectDb();
  try {
    const tx = db.transaction([PROJECTS_STORE, META_STORE], 'readwrite');
    tx.objectStore(PROJECTS_STORE).delete(id);
    const metaStore = tx.objectStore(META_STORE);
    const lastActiveReq = metaStore.get(LAST_ACTIVE_KEY);
    lastActiveReq.onsuccess = () => {
      if (lastActiveReq.result?.value === id) {
        metaStore.delete(LAST_ACTIVE_KEY);
      }
    };
    await txDone(tx);
  } finally {
    db.close();
  }
}

export async function renameProjectInDb(
  id: string,
  name: string,
  notes?: string
): Promise<ProjectSummary | null> {
  const existing = await getSavedProject(id);
  if (!existing) return null;
  const trimmed = name.trim();
  if (!trimmed) return null;
  const updated: SavedProject = {
    ...existing,
    name: trimmed,
    notes: notes !== undefined ? notes : existing.notes,
    updatedAt: new Date().toISOString(),
  };
  return saveProjectToDb(updated);
}

export async function getLastActiveProjectId(): Promise<string | null> {
  const db = await openProjectDb();
  try {
    const tx = db.transaction(META_STORE, 'readonly');
    const rec = (await reqPromise(tx.objectStore(META_STORE).get(LAST_ACTIVE_KEY))) as
      | { key: string; value: string }
      | undefined;
    return rec?.value ?? null;
  } finally {
    db.close();
  }
}

export async function setLastActiveProjectId(id: string | null): Promise<void> {
  const db = await openProjectDb();
  try {
    const tx = db.transaction(META_STORE, 'readwrite');
    const store = tx.objectStore(META_STORE);
    if (id) {
      store.put({ key: LAST_ACTIVE_KEY, value: id });
    } else {
      store.delete(LAST_ACTIVE_KEY);
    }
    await txDone(tx);
  } finally {
    db.close();
  }
}

export function sanitizeFilename(name: string): string {
  return (
    name
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 80) || 'framescope_project'
  );
}

export function exportProjectToFile(project: SavedProject): void {
  const envelope: ProjectFileEnvelope = {
    format: 'framescope-project',
    version: 1,
    exportedAt: new Date().toISOString(),
    project,
  };
  const json = JSON.stringify(envelope);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${sanitizeFilename(project.name)}.fsp.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function parseProjectFileContent(rawText: string, fallbackName?: string): SavedProject {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('檔案不是有效的 JSON 格式，請確認是否為 FrameScope 專案檔 (.fsp.json)。');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('專案檔內容格式不正確。');
  }

  const obj = parsed as Record<string, unknown>;
  const now = new Date().toISOString();

  // Format 1: FrameScope Project Envelope (.fsp.json)
  if (obj.format === 'framescope-project' && obj.project && typeof obj.project === 'object') {
    const p = obj.project as Partial<SavedProject>;
    if (!p.model || !Array.isArray(p.model.frames) || !Array.isArray(p.model.stories)) {
      throw new Error('專案檔內缺少有效的結構模型資料。');
    }
    const model = p.model as StructuralModel;
    const rawWs = p.workspace as Partial<ProjectWorkspaceState> | undefined;
    const activeTab: ActiveTab = rawWs?.activeTab === 'viewport3d' ? 'viewport3d' : 'rebarCad';
    const concreteParams: ConcreteDesignParams = {
      ...DEFAULT_CONCRETE_PARAMS,
      ...(rawWs?.concreteParams || {}),
    };
    const rebarSourceMode: RebarSourceMode =
      rawWs?.rebarSourceMode === 'midas' && hasMidasRebarData(model) ? 'midas' : 'recalc';
    const midasRebarSortMode: MidasRebarSortMode =
      rawWs?.midasRebarSortMode === 'member' ? 'member' : 'property';

    return {
      id: typeof p.id === 'string' && p.id ? p.id : createProjectId(),
      name:
        typeof p.name === 'string' && p.name.trim()
          ? p.name.trim()
          : model.metadata?.name || fallbackName || '匯入專案',
      notes: typeof p.notes === 'string' ? p.notes : '',
      createdAt: typeof p.createdAt === 'string' ? p.createdAt : now,
      updatedAt: now,
      model,
      workspace: {
        activeCaseId:
          typeof rawWs?.activeCaseId === 'string' && rawWs.activeCaseId
            ? rawWs.activeCaseId
            : model.loadCases[0]?.id || '',
        selectedFrameId:
          typeof rawWs?.selectedFrameId === 'string' ? rawWs.selectedFrameId : null,
        activeTab,
        concreteParams,
        rebarSourceMode,
        midasRebarSortMode,
      },
    };
  }

  // Format 2: Raw StructuralModel JSON
  if (Array.isArray(obj.frames) && Array.isArray(obj.stories) && obj.metadata) {
    const model = obj as unknown as StructuralModel;
    return {
      id: createProjectId(),
      name: model.metadata?.name || fallbackName || '匯入結構專案',
      notes: '',
      createdAt: now,
      updatedAt: now,
      model,
      workspace: {
        activeCaseId: model.loadCases[0]?.id || '',
        selectedFrameId: null,
        activeTab: 'rebarCad',
        concreteParams: { ...DEFAULT_CONCRETE_PARAMS },
        rebarSourceMode: hasMidasRebarData(model) ? 'midas' : 'recalc',
        midasRebarSortMode: 'property',
      },
    };
  }

  throw new Error('無法辨識的專案檔結構，請選擇 .fsp.json 或 FrameScope 匯出的模型檔。');
}

export function formatProjectTimestamp(iso: string): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString('zh-TW', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}
