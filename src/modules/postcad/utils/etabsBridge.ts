import { LocalSnapshot, StructuralModel } from '../types/structural';

const SNAPSHOT_STORAGE_KEY = 'framescope_local_snapshots_v1';

export function validateStructuralModel(
  raw: unknown,
  sourceOverride?: StructuralModel['metadata']['source']
): StructuralModel {
  if (!raw || typeof raw !== 'object') {
    throw new Error('無效的檔案格式：JSON 根節點必須為物件。');
  }
  const obj = raw as Partial<StructuralModel>;
  if (!Array.isArray(obj.stories) || obj.stories.length === 0) {
    throw new Error('缺少有效的樓層清單 (stories)。');
  }
  if (!Array.isArray(obj.nodes) || obj.nodes.length === 0) {
    throw new Error('缺少有效的節點座標資料 (nodes)。');
  }
  if (!Array.isArray(obj.frames) || obj.frames.length === 0) {
    throw new Error('缺少有效的桿件幾何資料 (frames)。');
  }
  if (!Array.isArray(obj.loadCases) || obj.loadCases.length === 0) {
    throw new Error('缺少載重工況定義 (loadCases)。');
  }
  if (!obj.resultsByCase || typeof obj.resultsByCase !== 'object') {
    throw new Error('缺少分析結果對應表 (resultsByCase)。');
  }

  return {
    metadata: {
      id: obj.metadata?.id || `imported-${Date.now()}`,
      name: obj.metadata?.name || '匯入之 ETABS 結構模型',
      description: obj.metadata?.description || '由 JSON 檔案匯入之結構分析結果',
      units: obj.metadata?.units || {
        force: 'kN',
        length: 'm',
        moment: 'kN·m',
        displacement: 'mm',
      },
      designCode: obj.metadata?.designCode || 'Custom Code',
      source: sourceOverride || obj.metadata?.source || 'json',
      timestamp: obj.metadata?.timestamp || new Date().toLocaleString('zh-TW'),
      etabsVersion: obj.metadata?.etabsVersion,
    },
    stories: obj.stories,
    nodes: obj.nodes,
    frames: obj.frames,
    loadCases: obj.loadCases,
    resultsByCase: obj.resultsByCase,
    modalData: Array.isArray(obj.modalData) ? obj.modalData : [],
  };
}

/**
 * Parses an ETABS exported Story Drifts CSV table (columns containing Story, Load Case/Combo, Direction, Drift)
 * and overlays those real values onto a cloned copy of the active structural model.
 */
export function parseEtabsDriftCsvOverlay(
  csvText: string,
  baseModel: StructuralModel,
  fileName: string
): StructuralModel {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error('CSV 檔案內容不足，請確認包含欄位標題與數據列。');
  }

  const headers = lines[0].split(',').map((h) => h.replace(/^"|"$/g, '').trim().toLowerCase());
  const storyIdx = headers.findIndex((h) => h.includes('story'));
  const dirIdx = headers.findIndex((h) => h.includes('dir'));
  const driftIdx = headers.findIndex((h) => h.includes('drift'));
  const caseIdx = headers.findIndex((h) => h.includes('case') || h.includes('combo') || h.includes('output'));

  if (storyIdx === -1 || driftIdx === -1) {
    throw new Error('無法辨識 CSV 欄位：需至少包含 Story 與 Drift 欄位（標準 ETABS Story Drifts 匯出格式）。');
  }

  const cloned: StructuralModel = JSON.parse(JSON.stringify(baseModel));
  const targetCaseId = cloned.loadCases[0]?.id || 'COMBO2';
  let updatedRows = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
    const storyName = cols[storyIdx];
    const driftVal = Math.abs(parseFloat(cols[driftIdx]));
    if (!storyName || Number.isNaN(driftVal)) continue;

    const dir = dirIdx >= 0 ? cols[dirIdx].toUpperCase() : 'X';
    const rowCaseRaw = caseIdx >= 0 ? cols[caseIdx] : targetCaseId;
    const matchedCase =
      cloned.loadCases.find((lc) => lc.id.toLowerCase() === rowCaseRaw.toLowerCase() || lc.name.toLowerCase() === rowCaseRaw.toLowerCase())?.id ||
      targetCaseId;

    const caseRes = cloned.resultsByCase[matchedCase];
    if (!caseRes) continue;

    const stRow = caseRes.storyResponses.find((s) => s.story.toLowerCase() === storyName.toLowerCase());
    if (stRow) {
      if (dir.includes('Y')) {
        stRow.driftY = Number(driftVal.toFixed(5));
      } else {
        stRow.driftX = Number(driftVal.toFixed(5));
      }
      updatedRows++;
    }
  }

  if (updatedRows === 0) {
    throw new Error('CSV 中沒有與目前模型樓層名稱相符的層間位移角數據（例如 1F, 2F, ..., RF）。');
  }

  // Recompute max drift summary per case
  for (const caseRes of Object.values(cloned.resultsByCase)) {
    caseRes.maxDriftX = Number(Math.max(...caseRes.storyResponses.map((s) => s.driftX), 0).toFixed(5));
    caseRes.maxDriftY = Number(Math.max(...caseRes.storyResponses.map((s) => s.driftY), 0).toFixed(5));
  }

  cloned.metadata = {
    ...cloned.metadata,
    id: `csv-${Date.now()}`,
    name: `${cloned.metadata.name} + ${fileName}`,
    source: 'csv',
    timestamp: new Date().toLocaleString('zh-TW'),
  };

  return cloned;
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function loadLocalSnapshots(): LocalSnapshot[] {
  try {
    const raw = window.localStorage.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalSnapshot(model: StructuralModel): LocalSnapshot[] {
  const existing = loadLocalSnapshots();
  const snap: LocalSnapshot = {
    id: `snap-${Date.now()}`,
    name: model.metadata.name,
    savedAt: new Date().toLocaleString('zh-TW', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }),
    storyCount: model.stories.length,
    frameCount: model.frames.length,
    source: model.metadata.source,
    model,
  };
  const next = [snap, ...existing].slice(0, 6);
  try {
    window.localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Handle storage quota gracefully
  }
  return next;
}

export function deleteLocalSnapshot(id: string): LocalSnapshot[] {
  const next = loadLocalSnapshots().filter((s) => s.id !== id);
  try {
    window.localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
