import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import {
  CLOUD_PROJECT_MAX_BYTES,
  CLOUD_PROJECT_METRIC_LABEL_MAX_LENGTH,
  CLOUD_PROJECT_NAME_MAX_LENGTH,
  CLOUD_PROJECT_NOTES_MAX_LENGTH,
  CLOUD_PROJECT_QUERY_LIMIT,
  CLOUD_PROJECT_RECORD_ID_MAX_LENGTH,
  CLOUD_PROJECT_SITE_LABEL_MAX_LENGTH,
  OperationType,
  db,
  handleFirestoreError,
} from '../firebase';
import type { ModuleId } from '../modules/registry';
import {
  deleteSpectrumRecord,
  listSpectrumRecords,
  saveSpectrumRecord,
} from '../modules/seismic/storage/spectrumStorage';
import type { SavedSpectrumRecord } from '../modules/seismic/types/spectrum';
import {
  deleteWindRecord,
  listWindRecords,
  saveWindRecord,
} from '../modules/wind/storage/windStorage';
import type { SavedWindRecord } from '../modules/wind/types/wind';
import {
  deleteFrameRecord,
  listFrameRecords,
  saveFrameRecord,
} from '../modules/frame/storage/frameStorage';
import type { SavedFrameRecord } from '../modules/frame/types/frame';
import {
  deleteFem3DRecord,
  listFem3DRecords,
  saveFem3DRecord,
} from '../modules/fem3d/storage/fem3dStorage';
import type { SavedFem3DRecord } from '../modules/fem3d/types/fem3d';
import {
  deleteDynamicsRecord,
  listDynamicsRecords,
  saveDynamicsRecord,
} from '../modules/dynamics/storage/dynamicsStorage';
import type { SavedDynamicsRecord } from '../modules/dynamics/types/dynamics';
import {
  deleteShearWallRecord,
  listShearWallRecords,
  saveShearWallRecord,
} from '../modules/shearwall/storage/shearwallStorage';
import type { SavedShearWallRecord } from '../modules/shearwall/types/shearwall';
import {
  deleteSteelRecord,
  listSteelRecords,
  saveSteelRecord,
} from '../modules/steel/storage/steelStorage';
import type { SavedSteelRecord } from '../modules/steel/types/steel';
import {
  deletePipeRecord,
  listPipeRecords,
  savePipeRecord,
} from '../modules/pipe/storage/pipeStorage';
import type { SavedPipeRecord } from '../modules/pipe/types/pipe';
import {
  deletePostCadRecord,
  listPostCadRecords,
  savePostCadRecord,
  type SavedPostCadRecord,
} from '../modules/postcad/storage/postCadAdapter';

export const CLOUD_PROJECTS_COLLECTION = 'cloud_projects';
export const AUTO_SYNC_PREF_KEY = 'structural_platform_cloud_auto_sync_v1';
export const LAST_SYNC_TIME_KEY = 'structural_platform_cloud_last_sync_v1';

const VALID_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
const NESTED_ARRAY_MARKER = '__fsNestedArr';

export const ALL_MODULE_IDS: ModuleId[] = [
  'seismic',
  'wind',
  'frame',
  'fem3d',
  'dynamics',
  'shearwall',
  'steel',
  'pipe',
  'postcad',
];

export const MODULE_SHORT_LABELS: Record<ModuleId, string> = {
  seismic: '01 · 耐震反應譜',
  wind: '02 · 耐風設計風力',
  frame: '03 · 平面結構學',
  fem3d: '04 · 3D 有限元素',
  dynamics: '05 · 結構動力學',
  shearwall: '06 · 剪力牆與深樑',
  steel: '07 · 鋼構造與接頭',
  pipe: '08 · 埋地鋼管檢核',
  postcad: '09 · 配筋後處理 CAD',
};

export interface LocalRecordsByModule {
  seismic: SavedSpectrumRecord[];
  wind: SavedWindRecord[];
  frame: SavedFrameRecord[];
  fem3d: SavedFem3DRecord[];
  dynamics: SavedDynamicsRecord[];
  shearwall: SavedShearWallRecord[];
  steel: SavedSteelRecord[];
  pipe: SavedPipeRecord[];
  postcad: SavedPostCadRecord[];
}

export type AnySavedRecord =
  | SavedSpectrumRecord
  | SavedWindRecord
  | SavedFrameRecord
  | SavedFem3DRecord
  | SavedDynamicsRecord
  | SavedShearWallRecord
  | SavedSteelRecord
  | SavedPipeRecord
  | SavedPostCadRecord;

export interface CloudProjectDoc {
  projectId: string;
  ownerId: string;
  recordId: string;
  moduleId: ModuleId;
  name: string;
  siteLabel: string;
  metricLabel: string;
  notes: string;
  clientUpdatedAt: number;
  recordData: Record<string, unknown>;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ProjectMeta {
  recordId: string;
  moduleId: ModuleId;
  name: string;
  siteLabel: string;
  metricLabel: string;
  notes: string;
  updatedAt: number;
}

export interface CloudSyncSummary {
  uploaded: number;
  downloaded: number;
  unchanged: number;
  skipped: number;
  errors: string[];
}

export interface UnifiedBackupPayload {
  format: 'structural-engineering-platform-backup';
  schemaVersion: 1;
  exportedAt: string;
  totalCount: number;
  records: {
    [K in ModuleId]: LocalRecordsByModule[K];
  };
}

function clampString(value: unknown, maxLen: number): string {
  const str = typeof value === 'string' ? value.trim() : '';
  return str.length > maxLen ? str.slice(0, maxLen) : str;
}

function clampTimestamp(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : Date.now();
  return Math.max(0, Math.min(4102444800000, n));
}

function sanitizeOwnerPrefix(uid: string): string {
  const clean = uid.replace(/[^a-zA-Z0-9_\-]/g, '');
  return (clean || 'user').slice(0, 16);
}

export function buildCloudProjectId(ownerId: string, moduleId: ModuleId, recordId: string): string {
  const prefix = sanitizeOwnerPrefix(ownerId);
  const candidate = `${prefix}__${moduleId}__${recordId}`;
  return candidate.length <= 128 ? candidate : candidate.slice(0, 128);
}

export function isSyncableRecordId(recordId: string): boolean {
  return (
    typeof recordId === 'string' &&
    recordId.length >= 1 &&
    recordId.length <= CLOUD_PROJECT_RECORD_ID_MAX_LENGTH &&
    VALID_ID_REGEX.test(recordId)
  );
}

/**
 * Recursively sanitizes any JS value into native Firestore-compatible maps/lists/primitives.
 * Preserves nested arrays losslessly via `{ __fsNestedArr: [...] }` wrapper (never JSON.stringify).
 */
export function sanitizeForFirestore(value: unknown, insideArray = false): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'bigint') {
    return Number(value);
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.getTime() : 0;
  }
  if (ArrayBuffer.isView(value)) {
    return Array.from(value as unknown as ArrayLike<number>).map((v) =>
      typeof v === 'number' && Number.isFinite(v) ? v : 0
    );
  }
  if (Array.isArray(value)) {
    const mapped = value.map((item) => sanitizeForFirestore(item, true));
    return insideArray ? { [NESTED_ARRAY_MARKER]: mapped } : mapped;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
      if (k.length === 0) continue;
      out[k] = sanitizeForFirestore(v, false);
    }
    return out;
  }
  return null;
}

/** Restores any wrapped nested arrays back into native JS arrays on local restore. */
export function restoreFromFirestore(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => restoreFromFirestore(item));
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length === 1 && keys[0] === NESTED_ARRAY_MARKER && Array.isArray(obj[NESTED_ARRAY_MARKER])) {
      return (obj[NESTED_ARRAY_MARKER] as unknown[]).map((item) => restoreFromFirestore(item));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = restoreFromFirestore(v);
    }
    return out;
  }
  return value;
}

function estimateUtf8Bytes(value: unknown): number {
  try {
    const encoded = new TextEncoder().encode(JSON.stringify(value));
    return encoded.byteLength;
  } catch {
    return CLOUD_PROJECT_MAX_BYTES + 1;
  }
}

export function extractProjectMeta(moduleId: ModuleId, rawRecord: AnySavedRecord): ProjectMeta {
  const updatedAt = clampTimestamp(rawRecord.updatedAt);
  const name = clampString(rawRecord.name, CLOUD_PROJECT_NAME_MAX_LENGTH) || '未命名專案';
  const notes = clampString(
    'notes' in rawRecord && typeof rawRecord.notes === 'string' ? rawRecord.notes : '',
    CLOUD_PROJECT_NOTES_MAX_LENGTH
  );

  let siteLabel = '';
  let metricLabel = '';

  switch (moduleId) {
    case 'seismic': {
      const rec = rawRecord as SavedSpectrumRecord;
      siteLabel = `${rec.summary.locationLabel} · ${rec.summary.soilLabel}`;
      metricLabel = `Vd ${rec.summary.Vd.toFixed(2)} tf`;
      break;
    }
    case 'wind': {
      const rec = rawRecord as SavedWindRecord;
      siteLabel = `${rec.summary.locationLabel} · ${rec.summary.terrainLabel}`;
      metricLabel = `V_D ${rec.summary.baseShearDTf.toFixed(2)} tf`;
      break;
    }
    case 'frame': {
      const rec = rawRecord as SavedFrameRecord;
      siteLabel = `${rec.summary.nodeCount} 節點 · ${rec.summary.memberCount} 桿件 · r=${rec.summary.indeterminacy}`;
      metricLabel = `Mmax ${rec.summary.maxMoment.toFixed(2)} ${rec.summary.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m'}`;
      break;
    }
    case 'fem3d': {
      const rec = rawRecord as SavedFem3DRecord;
      siteLabel = `${rec.summary.locationLabel} · ${rec.summary.nodeCount}N/${rec.summary.elementCount}E`;
      metricLabel = `T1 ${rec.summary.t1Sec.toFixed(3)}s · Vx ${
        rec.summary.unitSystem === 'tf-m'
          ? `${(rec.summary.baseShearXKN / 9.80665).toFixed(1)} tf`
          : `${rec.summary.baseShearXKN.toFixed(1)} kN`
      }`;
      break;
    }
    case 'dynamics': {
      const rec = rawRecord as SavedDynamicsRecord;
      siteLabel = `${rec.summary.locationLabel} · ${rec.summary.storyCount}F 剪力屋架`;
      metricLabel = `T1 ${rec.summary.t1Sec.toFixed(3)}s · CQC ${
        rec.summary.unitSystem === 'tf-m'
          ? `${(rec.summary.vCqcKN / 9.80665).toFixed(1)} tf`
          : `${rec.summary.vCqcKN.toFixed(1)} kN`
      }`;
      break;
    }
    case 'shearwall': {
      const rec = rawRecord as SavedShearWallRecord;
      siteLabel = rec.summary.detailLabel;
      metricLabel = rec.summary.metricLabel;
      break;
    }
    case 'steel': {
      const rec = rawRecord as SavedSteelRecord;
      siteLabel = `${rec.summary.sectionLabel} · ${rec.summary.designMethod}`;
      metricLabel = `${rec.summary.metricLabel} (${rec.summary.pass ? 'OK' : 'NG'})`;
      break;
    }
    case 'pipe': {
      const rec = rawRecord as SavedPipeRecord;
      siteLabel = `DN${rec.summary.diameterMm}×t${rec.summary.thicknessMm}mm · H1=${rec.summary.coverDepth1M}m / H2=${rec.summary.coverDepth2M}m`;
      metricLabel = `Δx/D ${Math.max(rec.summary.case1DeflectionPct, rec.summary.case2DeflectionPct).toFixed(2)}% (${rec.summary.overallPass ? 'OK' : 'NG'})`;
      break;
    }
    case 'postcad': {
      const rec = rawRecord as SavedPostCadRecord;
      siteLabel = `${rec.summary.designCode || 'RC'} · ${rec.summary.storyCount}F / ${rec.summary.frameCount} 構件`;
      metricLabel = `${rec.summary.loadCaseCount} 載重組合${rec.summary.hasMidasRebar ? ' · Midas 配筋' : ''}`;
      break;
    }
  }

  return {
    recordId: rawRecord.id,
    moduleId,
    name,
    siteLabel: clampString(siteLabel, CLOUD_PROJECT_SITE_LABEL_MAX_LENGTH),
    metricLabel: clampString(metricLabel, CLOUD_PROJECT_METRIC_LABEL_MAX_LENGTH),
    notes,
    updatedAt,
  };
}

export function loadAutoSyncPreference(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_SYNC_PREF_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function saveAutoSyncPreference(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_SYNC_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export function loadLastSyncTime(): number | null {
  try {
    const raw = localStorage.getItem(LAST_SYNC_TIME_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function saveLastSyncTime(epochMs: number): void {
  try {
    localStorage.setItem(LAST_SYNC_TIME_KEY, String(Math.floor(epochMs)));
  } catch {
    // ignore storage errors
  }
}

export async function loadAllLocalRecords(): Promise<LocalRecordsByModule> {
  const [seismic, wind, frame, fem3d, dynamics, shearwall, steel, postcad] = await Promise.all([
    listSpectrumRecords().catch(() => [] as SavedSpectrumRecord[]),
    listWindRecords().catch(() => [] as SavedWindRecord[]),
    listFrameRecords().catch(() => [] as SavedFrameRecord[]),
    listFem3DRecords().catch(() => [] as SavedFem3DRecord[]),
    listDynamicsRecords().catch(() => [] as SavedDynamicsRecord[]),
    listShearWallRecords().catch(() => [] as SavedShearWallRecord[]),
    listSteelRecords().catch(() => [] as SavedSteelRecord[]),
    listPostCadRecords().catch(() => [] as SavedPostCadRecord[]),
  ]);
  const pipe = listPipeRecords();
  return { seismic, wind, frame, fem3d, dynamics, shearwall, steel, pipe, postcad };
}

export async function restoreCloudProjectToLocal(cloudDoc: CloudProjectDoc): Promise<void> {
  const restored = restoreFromFirestore(cloudDoc.recordData) as AnySavedRecord;
  if (!restored || typeof restored !== 'object' || typeof restored.id !== 'string') {
    throw new Error(`雲端案件「${cloudDoc.name}」資料結構異常，無法還原`);
  }

  switch (cloudDoc.moduleId) {
    case 'seismic':
      await saveSpectrumRecord(restored as SavedSpectrumRecord);
      break;
    case 'wind':
      await saveWindRecord(restored as SavedWindRecord);
      break;
    case 'frame':
      await saveFrameRecord(restored as SavedFrameRecord);
      break;
    case 'fem3d':
      await saveFem3DRecord(restored as SavedFem3DRecord);
      break;
    case 'dynamics':
      await saveDynamicsRecord(restored as SavedDynamicsRecord);
      break;
    case 'shearwall':
      await saveShearWallRecord(restored as SavedShearWallRecord);
      break;
    case 'steel':
      await saveSteelRecord(restored as SavedSteelRecord);
      break;
    case 'pipe':
      savePipeRecord(restored as SavedPipeRecord);
      break;
    case 'postcad':
      await savePostCadRecord(restored as SavedPostCadRecord);
      break;
  }
}

export async function deleteLocalProject(moduleId: ModuleId, recordId: string): Promise<void> {
  if (!recordId) return;
  switch (moduleId) {
    case 'seismic':
      await deleteSpectrumRecord(recordId);
      break;
    case 'wind':
      await deleteWindRecord(recordId);
      break;
    case 'frame':
      await deleteFrameRecord(recordId);
      break;
    case 'fem3d':
      await deleteFem3DRecord(recordId);
      break;
    case 'dynamics':
      await deleteDynamicsRecord(recordId);
      break;
    case 'shearwall':
      await deleteShearWallRecord(recordId);
      break;
    case 'steel':
      await deleteSteelRecord(recordId);
      break;
    case 'pipe':
      deletePipeRecord(recordId);
      break;
    case 'postcad':
      await deletePostCadRecord(recordId);
      break;
  }
}

export async function listCloudProjects(ownerId: string): Promise<CloudProjectDoc[]> {
  try {
    const q = query(
      collection(db, CLOUD_PROJECTS_COLLECTION),
      where('ownerId', '==', ownerId),
      limit(CLOUD_PROJECT_QUERY_LIMIT)
    );
    const snap = await getDocs(q);
    const items: CloudProjectDoc[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      items.push({
        projectId: docSnap.id,
        ownerId: String(data.ownerId ?? ''),
        recordId: String(data.recordId ?? ''),
        moduleId: data.moduleId as ModuleId,
        name: String(data.name ?? '未命名專案'),
        siteLabel: String(data.siteLabel ?? ''),
        metricLabel: String(data.metricLabel ?? ''),
        notes: String(data.notes ?? ''),
        clientUpdatedAt: Number(data.clientUpdatedAt ?? 0),
        recordData: (data.recordData ?? {}) as Record<string, unknown>,
        createdAt: (data.createdAt as Timestamp | undefined) ?? null,
        updatedAt: (data.updatedAt as Timestamp | undefined) ?? null,
      });
    });
    items.sort((a, b) => b.clientUpdatedAt - a.clientUpdatedAt);
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, CLOUD_PROJECTS_COLLECTION);
  }
}

export async function upsertCloudProject(
  ownerId: string,
  moduleId: ModuleId,
  record: AnySavedRecord,
  existingProjectIds: Set<string>
): Promise<{ projectId: string; skippedReason?: string; doc?: CloudProjectDoc }> {
  if (!isSyncableRecordId(record.id)) {
    return {
      projectId: '',
      skippedReason: `案件「${record.name}」的識別碼格式不符雲端規定，已略過`,
    };
  }

  const projectId = buildCloudProjectId(ownerId, moduleId, record.id);
  const meta = extractProjectMeta(moduleId, record);
  const sanitizedRecord = sanitizeForFirestore(record) as Record<string, unknown>;

  if (typeof sanitizedRecord.id !== 'string' || sanitizedRecord.id !== record.id) {
    sanitizedRecord.id = record.id;
  }

  if (Object.keys(sanitizedRecord).length > 30) {
    return {
      projectId,
      skippedReason: `案件「${meta.name}」欄位過多，無法同步`,
    };
  }

  const payloadForSize = {
    ownerId,
    recordId: meta.recordId,
    moduleId,
    name: meta.name,
    siteLabel: meta.siteLabel,
    metricLabel: meta.metricLabel,
    notes: meta.notes,
    clientUpdatedAt: meta.updatedAt,
    recordData: sanitizedRecord,
  };

  if (estimateUtf8Bytes(payloadForSize) > CLOUD_PROJECT_MAX_BYTES) {
    return {
      projectId,
      skippedReason: `案件「${meta.name}」資料量超過雲端單筆上限 (750 KB)，已略過`,
    };
  }

  const ref = doc(db, CLOUD_PROJECTS_COLLECTION, projectId);
  const exists = existingProjectIds.has(projectId);

  try {
    if (exists) {
      await updateDoc(ref, {
        name: meta.name,
        siteLabel: meta.siteLabel,
        metricLabel: meta.metricLabel,
        notes: meta.notes,
        clientUpdatedAt: meta.updatedAt,
        recordData: sanitizedRecord,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payloadForSize,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      existingProjectIds.add(projectId);
    }

    return {
      projectId,
      doc: {
        projectId,
        ownerId,
        recordId: meta.recordId,
        moduleId,
        name: meta.name,
        siteLabel: meta.siteLabel,
        metricLabel: meta.metricLabel,
        notes: meta.notes,
        clientUpdatedAt: meta.updatedAt,
        recordData: sanitizedRecord,
      },
    };
  } catch (err) {
    handleFirestoreError(
      err,
      exists ? OperationType.UPDATE : OperationType.CREATE,
      `${CLOUD_PROJECTS_COLLECTION}/${projectId}`
    );
  }
}

export async function deleteCloudProject(ownerId: string, projectId: string): Promise<void> {
  if (!ownerId || !VALID_ID_REGEX.test(projectId)) {
    throw new Error('無效的雲端案件識別碼');
  }
  const path = `${CLOUD_PROJECTS_COLLECTION}/${projectId}`;
  try {
    await deleteDoc(doc(db, CLOUD_PROJECTS_COLLECTION, projectId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function syncAllProjects(
  ownerId: string,
  localByModule: LocalRecordsByModule,
  existingCloudDocs: CloudProjectDoc[],
  mode: 'merge' | 'push-all' | 'pull-all'
): Promise<{ summary: CloudSyncSummary; cloudDocs: CloudProjectDoc[] }> {
  const summary: CloudSyncSummary = {
    uploaded: 0,
    downloaded: 0,
    unchanged: 0,
    skipped: 0,
    errors: [],
  };

  const cloudByKey = new Map<string, CloudProjectDoc>();
  const existingIds = new Set<string>();
  for (const d of existingCloudDocs) {
    cloudByKey.set(`${d.moduleId}:${d.recordId}`, d);
    existingIds.add(d.projectId);
  }

  const localKeys = new Set<string>();

  if (mode === 'merge' || mode === 'push-all') {
    for (const moduleId of ALL_MODULE_IDS) {
      const records = localByModule[moduleId] as AnySavedRecord[];
      for (const rec of records) {
        const key = `${moduleId}:${rec.id}`;
        localKeys.add(key);
        const cloud = cloudByKey.get(key);
        const localTime = clampTimestamp(rec.updatedAt);

        const shouldUpload =
          mode === 'push-all' || !cloud || localTime > cloud.clientUpdatedAt + 1000;

        if (!shouldUpload) {
          if (cloud && cloud.clientUpdatedAt > localTime + 1000 && mode === 'merge') {
            try {
              await restoreCloudProjectToLocal(cloud);
              summary.downloaded += 1;
            } catch (err) {
              summary.errors.push(err instanceof Error ? err.message : `還原「${cloud.name}」失敗`);
            }
          } else {
            summary.unchanged += 1;
          }
          continue;
        }

        try {
          const result = await upsertCloudProject(ownerId, moduleId, rec, existingIds);
          if (result.skippedReason) {
            summary.skipped += 1;
            summary.errors.push(result.skippedReason);
          } else if (result.doc) {
            cloudByKey.set(key, result.doc);
            summary.uploaded += 1;
          }
        } catch {
          summary.errors.push(`上傳「${rec.name}」失敗`);
        }
      }
    }
  }

  if (mode === 'merge' || mode === 'pull-all') {
    for (const cloud of existingCloudDocs) {
      const key = `${cloud.moduleId}:${cloud.recordId}`;
      if (mode === 'merge' && localKeys.has(key)) {
        continue;
      }
      try {
        await restoreCloudProjectToLocal(cloud);
        summary.downloaded += 1;
      } catch (err) {
        summary.errors.push(err instanceof Error ? err.message : `還原「${cloud.name}」失敗`);
      }
    }
  }

  const nextCloudDocs = Array.from(cloudByKey.values()).sort(
    (a, b) => b.clientUpdatedAt - a.clientUpdatedAt
  );

  return { summary, cloudDocs: nextCloudDocs };
}

export function exportUnifiedBackupFile(localByModule: LocalRecordsByModule): number {
  const totalCount = ALL_MODULE_IDS.reduce(
    (sum, modId) => sum + localByModule[modId].length,
    0
  );
  const payload: UnifiedBackupPayload = {
    format: 'structural-engineering-platform-backup',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    totalCount,
    records: {
      seismic: localByModule.seismic,
      wind: localByModule.wind,
      frame: localByModule.frame,
      fem3d: localByModule.fem3d,
      dynamics: localByModule.dynamics,
      shearwall: localByModule.shearwall,
      steel: localByModule.steel,
      pipe: localByModule.pipe,
      postcad: localByModule.postcad,
    },
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `structural-projects-backup-${dateStamp}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
  return totalCount;
}

export async function importUnifiedBackupFile(file: File): Promise<{
  importedCount: number;
  byModule: Partial<Record<ModuleId, number>>;
}> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<UnifiedBackupPayload>;

  if (
    !parsed ||
    parsed.format !== 'structural-engineering-platform-backup' ||
    !parsed.records ||
    typeof parsed.records !== 'object'
  ) {
    throw new Error('檔案格式不符，請選擇由本平台匯出的總備份 JSON 檔案');
  }

  let importedCount = 0;
  const byModule: Partial<Record<ModuleId, number>> = {};

  for (const moduleId of ALL_MODULE_IDS) {
    const list = parsed.records[moduleId];
    if (!Array.isArray(list)) continue;
    let count = 0;
    for (const item of list) {
      if (!item || typeof item !== 'object' || typeof (item as AnySavedRecord).id !== 'string') {
        continue;
      }
      await restoreCloudProjectToLocal({
        projectId: '',
        ownerId: '',
        recordId: (item as AnySavedRecord).id,
        moduleId,
        name: (item as AnySavedRecord).name ?? '匯入專案',
        siteLabel: '',
        metricLabel: '',
        notes: '',
        clientUpdatedAt: clampTimestamp((item as AnySavedRecord).updatedAt),
        recordData: item as unknown as Record<string, unknown>,
      });
      count += 1;
      importedCount += 1;
    }
    if (count > 0) byModule[moduleId] = count;
  }

  return { importedCount, byModule };
}
