import type {
  SavedSpectrumRecord,
  SoilLayerInput,
  SpectrumInput,
  SpectrumResult,
} from '../types/spectrum';

const DB_NAME = 'tw_response_spectrum_db';
const DB_VERSION = 2;
const STORE_NAME = 'spectrum_records';
const DRAFT_STORE_NAME = 'spectrum_drafts';
const DRAFT_RECORD_KEY = 'current_draft';
const LS_FALLBACK_KEY = 'tw_spectrum_records_v2';
const LS_DRAFT_KEY = 'tw_spectrum_draft_v2';

export interface SpectrumDraft {
  input: SpectrumInput;
  soilLayers: SoilLayerInput[];
  activeRecordId: string | null;
  activeRecordName: string;
  updatedAt?: number;
}

interface StoredSpectrumDraft extends SpectrumDraft {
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
      reject(req.error ?? new Error('Failed to open IndexedDB'));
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

function readFallback(): SavedSpectrumRecord[] {
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallback(records: SavedSpectrumRecord[]): void {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(records));
  } catch {
    // ignore storage quota errors
  }
}

export async function listSpectrumRecords(): Promise<SavedSpectrumRecord[]> {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (req.result as SavedSpectrumRecord[]) || [];
        items.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return readFallback().sort((a, b) => b.updatedAt - a.updatedAt);
  }
}

export async function saveSpectrumRecord(record: SavedSpectrumRecord): Promise<void> {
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

export async function deleteSpectrumRecord(id: string): Promise<void> {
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

export async function importSpectrumRecords(records: SavedSpectrumRecord[]): Promise<number> {
  let count = 0;
  for (const r of records) {
    if (r && typeof r.id === 'string' && typeof r.name === 'string' && r.input) {
      await saveSpectrumRecord({
        ...r,
        createdAt: r.createdAt || Date.now(),
        updatedAt: r.updatedAt || Date.now(),
      });
      count += 1;
    }
  }
  return count;
}

export function saveSpectrumDraft(draft: SpectrumDraft): void {
  const payload: SpectrumDraft = {
    ...draft,
    updatedAt: draft.updatedAt ?? Date.now(),
  };
  try {
    localStorage.setItem(LS_DRAFT_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
}

export function loadSpectrumDraft(): SpectrumDraft | null {
  try {
    const raw = localStorage.getItem(LS_DRAFT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SpectrumDraft;
  } catch {
    return null;
  }
}

export async function saveSpectrumDraftToIndexedDB(draft: SpectrumDraft): Promise<SpectrumDraft> {
  const updatedAt = draft.updatedAt ?? Date.now();
  const stored: StoredSpectrumDraft = {
    id: DRAFT_RECORD_KEY,
    input: draft.input,
    soilLayers: draft.soilLayers,
    activeRecordId: draft.activeRecordId,
    activeRecordName: draft.activeRecordName,
    updatedAt,
  };

  // Synchronous mirror prevents data loss if the tab closes mid-transaction
  saveSpectrumDraft(stored);

  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE_NAME, 'readwrite');
      const req = tx.objectStore(DRAFT_STORE_NAME).put(stored);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // localStorage mirror already saved as fallback
  }

  return stored;
}

export async function loadSpectrumDraftFromIndexedDB(): Promise<SpectrumDraft | null> {
  const lsDraft = loadSpectrumDraft();

  try {
    const db = await openDB();
    const idbDraft = await new Promise<StoredSpectrumDraft | null>((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE_NAME, 'readonly');
      const req = tx.objectStore(DRAFT_STORE_NAME).get(DRAFT_RECORD_KEY);
      req.onsuccess = () => resolve((req.result as StoredSpectrumDraft | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });

    if (idbDraft && lsDraft) {
      const idbTs = idbDraft.updatedAt ?? 0;
      const lsTs = lsDraft.updatedAt ?? 0;
      if (lsTs > idbTs) {
        void saveSpectrumDraftToIndexedDB(lsDraft);
        return lsDraft;
      }
      return idbDraft;
    }

    if (idbDraft) {
      return idbDraft;
    }

    if (lsDraft) {
      void saveSpectrumDraftToIndexedDB(lsDraft);
      return lsDraft;
    }

    return null;
  } catch {
    return lsDraft;
  }
}

export async function clearSpectrumDraft(): Promise<void> {
  try {
    localStorage.removeItem(LS_DRAFT_KEY);
  } catch {
    // ignore storage errors
  }

  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE_NAME, 'readwrite');
      const req = tx.objectStore(DRAFT_STORE_NAME).delete(DRAFT_RECORD_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore IndexedDB errors
  }
}

export function createRecordId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `spec_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportRecordsJson(records: SavedSpectrumRecord[]): void {
  const payload = {
    app: '台灣耐震反應譜計算系統',
    exportedAt: new Date().toISOString(),
    version: 2,
    records,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const stamp = new Date().toISOString().slice(0, 10);
  downloadBlob(blob, `耐震反應譜專案備份_${stamp}.json`);
}

export function exportSpectrumCsv(recordName: string, res: SpectrumResult): void {
  const headers = ['Period_T_sec', 'SaD_g', 'SaM_g'];
  if (res.baseSaDValues && res.baseSaMValues) {
    headers.push('Base_SaD_g', 'Base_SaM_g');
  }
  for (const fd of res.faultDetails) {
    headers.push(`${fd.name}_SaD_g`, `${fd.name}_SaM_g`);
  }

  const rows = [headers.join(',')];
  for (let i = 0; i < res.tValues.length; i++) {
    const cols = [
      res.tValues[i].toFixed(4),
      res.saDValues[i].toFixed(5),
      res.saMValues[i].toFixed(5),
    ];
    if (res.baseSaDValues && res.baseSaMValues) {
      cols.push(res.baseSaDValues[i].toFixed(5), res.baseSaMValues[i].toFixed(5));
    }
    for (const fd of res.faultDetails) {
      cols.push(fd.saDValues[i].toFixed(5), fd.saMValues[i].toFixed(5));
    }
    rows.push(cols.join(','));
  }

  const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const safe = (recordName || res.locationLabel || 'response_spectrum').replace(/[\\/:*?"<>|]/g, '_');
  downloadBlob(blob, `${safe}_反應譜數據.csv`);
}

export function exportVerticalDistributionCsv(recordName: string, res: SpectrumResult): void {
  const vd = res.verticalDistribution;
  const headers = [
    'Floor',
    'Story',
    'StoryHeight_m',
    'Elevation_hx_m',
    'Weight_Wx_tf',
    'Wx_hx_tfm',
    'Fx_tf',
    'Ft_tf',
    'Total_Force_tf',
    'Story_Shear_Vx_tf',
    'Tau_Table2_8',
    'Overturning_Moment_Unreduced_tfm',
    'Overturning_Moment_Mx_tfm',
  ];

  const rows = [headers.join(',')];
  const descending = [...vd.stories].reverse();
  for (const s of descending) {
    rows.push(
      [
        s.floorLabel,
        s.storyLabel,
        s.storyHeight.toFixed(3),
        s.elevation.toFixed(3),
        s.weight.toFixed(2),
        s.wh.toFixed(2),
        s.fx.toFixed(3),
        s.ft.toFixed(3),
        s.totalForce.toFixed(3),
        s.storyShear.toFixed(3),
        s.tau.toFixed(3),
        s.overturningMomentUnreduced.toFixed(2),
        s.overturningMoment.toFixed(2),
      ].join(',')
    );
  }
  rows.push(
    [
      'Base_GL',
      'Base',
      '0.000',
      '0.000',
      vd.totalWeight.toFixed(2),
      vd.sumWh.toFixed(2),
      vd.distributedForceTotal.toFixed(3),
      vd.ft.toFixed(3),
      vd.baseShear.toFixed(3),
      vd.baseShear.toFixed(3),
      vd.baseTau.toFixed(3),
      vd.baseOverturningMomentUnreduced.toFixed(2),
      vd.baseOverturningMoment.toFixed(2),
    ].join(',')
  );

  const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const safe = (recordName || res.locationLabel || 'response_spectrum').replace(/[\\/:*?"<>|]/g, '_');
  downloadBlob(blob, `${safe}_樓層地震力與傾倒力矩.csv`);
}

export async function renderSvgToPngBuffer(
  svgEl: SVGSVGElement,
  backgroundColor: string
): Promise<{ dataUrl: string; bytes: Uint8Array; width: number; height: number } | null> {
  try {
    const rect = svgEl.getBoundingClientRect();
    const baseW = Math.max(780, rect.width || 880);
    const baseH = Math.max(380, rect.height || 430);
    const scale = 3; // 3x HiDPI (~300 DPI print clarity for Word & PDF)
    const width = Math.max(1680, Math.round(baseW * scale));
    const height = Math.max(820, Math.round(baseH * scale));
    const cloned = svgEl.cloneNode(true) as SVGSVGElement;
    cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    cloned.setAttribute('width', String(width));
    cloned.setAttribute('height', String(height));
    if (!cloned.getAttribute('viewBox') && rect.width > 0 && rect.height > 0) {
      cloned.setAttribute('viewBox', `0 0 ${Math.round(rect.width)} ${Math.round(rect.height)}`);
    }

    const svgString = new XMLSerializer().serializeToString(cloned);
    const url = URL.createObjectURL(new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }));

    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(null);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = backgroundColor;
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        URL.revokeObjectURL(url);

        const dataUrl = canvas.toDataURL('image/png');
        const base64 = dataUrl.split(',')[1] || '';
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        resolve({ dataUrl, bytes, width, height });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });
  } catch {
    return null;
  }
}

export async function downloadChartPng(
  svgEl: SVGSVGElement,
  recordName: string,
  backgroundColor: string
): Promise<boolean> {
  const rendered = await renderSvgToPngBuffer(svgEl, backgroundColor);
  if (!rendered) return false;
  const a = document.createElement('a');
  a.href = rendered.dataUrl;
  const safe = (recordName || 'response_spectrum').replace(/[\\/:*?"<>|]/g, '_');
  a.download = `${safe}_設計反應譜.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return true;
}
