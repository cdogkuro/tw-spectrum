import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileSpreadsheet,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  cpLeewardWall,
  cpSideWall,
  cpWindwardWall,
  generateDefaultRectangularSurfaces,
  parseStoryHeightText,
  parseSurfaceCsv,
  serializeSurfacesToCsv,
} from '../engine/windEngine';
import type {
  SurfacePressureModel,
  WindDirectionKey,
  WindFormState,
  WindSurfaceInput,
} from '../types/wind';

export interface WindSurfaceEditorProps {
  form: WindFormState;
  onChange: (updater: (prev: WindFormState) => WindFormState) => void;
}

type NormalPresetKey = 'windward' | 'leeward' | 'side_pos' | 'side_neg' | 'up' | 'down' | 'custom';

interface NormalPreset {
  key: Exclude<NormalPresetKey, 'custom'>;
  label: string;
  shortLabel: string;
  nD: number;
  nL: number;
  nV: number;
}

const NORMAL_PRESETS: NormalPreset[] = [
  { key: 'windward', label: '迎風 (+D)', shortLabel: '迎風 +D', nD: 1, nL: 0, nV: 0 },
  { key: 'leeward', label: '背風 (-D)', shortLabel: '背風 -D', nD: -1, nL: 0, nV: 0 },
  { key: 'side_pos', label: '側牆 (+L)', shortLabel: '側牆 +L', nD: 0, nL: 1, nV: 0 },
  { key: 'side_neg', label: '側牆 (-L)', shortLabel: '側牆 -L', nD: 0, nL: -1, nV: 0 },
  { key: 'down', label: '向下 (+V，屋頂面)', shortLabel: '向下 +V', nD: 0, nL: 0, nV: 1 },
  { key: 'up', label: '向上 (-V，底面)', shortLabel: '向上 -V', nD: 0, nL: 0, nV: -1 },
];

function detectNormalPreset(s: WindSurfaceInput): NormalPresetKey {
  for (const p of NORMAL_PRESETS) {
    if (
      Math.abs(s.normal_D - p.nD) < 1e-4 &&
      Math.abs(s.normal_L - p.nL) < 1e-4 &&
      Math.abs(s.normal_V - p.nV) < 1e-4
    ) {
      return p.key;
    }
  }
  return 'custom';
}

function getEffectiveHeight(form: WindFormState): number {
  if (form.storyHeightMode === 'custom') {
    try {
      const hs = parseStoryHeightText(form.storyHeightsText);
      const sum = hs.reduce((a, b) => a + b, 0);
      if (sum > 0) return sum;
    } catch {
      // fallback to form.h
    }
  }
  return form.h;
}

function validateSurfaceRow(s: WindSurfaceInput, maxHeight: number): string[] {
  const issues: string[] = [];
  if (!s.name.trim()) issues.push('請輸入名稱');
  if (!Number.isFinite(s.area) || s.area <= 0) issues.push('面積須 > 0');
  if (!Number.isFinite(s.z) || s.z < 0 || s.z > maxHeight + 1e-6) {
    issues.push(`z 須介於 0～${Number(maxHeight.toFixed(2))} m`);
  }
  if (!Number.isFinite(s.q_height) || s.q_height <= 0 || s.q_height > maxHeight + 1e-6) {
    issues.push(`q高度須介於 0～${Number(maxHeight.toFixed(2))} m`);
  }
  const norm = Math.hypot(s.normal_D, s.normal_L, s.normal_V);
  if (Math.abs(norm - 1) > 1e-3) {
    issues.push(`向量長度=${norm.toFixed(3)}（須為 1）`);
  }
  return issues;
}

const cellInputCls =
  'w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-sky-400';

export const WindSurfaceEditor: React.FC<WindSurfaceEditorProps> = ({ form, onChange }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [dirFilter, setDirFilter] = useState<'all' | WindDirectionKey>('all');
  const [showCsvPanel, setShowCsvPanel] = useState(false);
  const [csvDraft, setCsvDraft] = useState('');
  const [csvImportError, setCsvImportError] = useState<string | null>(null);
  const [copiedCsv, setCopiedCsv] = useState(false);

  const effectiveH = useMemo(() => getEffectiveHeight(form), [form]);
  const maxHeight = effectiveH + Math.max(form.parapet_height, 0);

  const parsedState = useMemo(() => {
    try {
      const surfaces = parseSurfaceCsv(form.surfaceCsvText);
      return { surfaces, parseError: null as string | null };
    } catch (err) {
      return {
        surfaces: [] as WindSurfaceInput[],
        parseError: err instanceof Error ? err.message : '逐表面資料格式錯誤',
      };
    }
  }, [form.surfaceCsvText]);

  const { surfaces, parseError } = parsedState;
  const primaryCount = surfaces.filter((s) => s.direction === 'primary').length;
  const orthogonalCount = surfaces.filter((s) => s.direction === 'orthogonal').length;

  const effectiveNLevels = useMemo(() => {
    if (form.storyHeightMode === 'custom') {
      try {
        return parseStoryHeightText(form.storyHeightsText).length;
      } catch {
        // fallback
      }
    }
    return Math.max(1, Math.round(form.n_levels));
  }, [form.storyHeightMode, form.storyHeightsText, form.n_levels]);

  const surfaceGeometryMismatch = useMemo(() => {
    if (surfaces.length === 0) return null;
    const primarySurfaces = surfaces.filter((s) => s.direction === 'primary');
    const target = primarySurfaces.length > 0 ? primarySurfaces : surfaces;
    const uniqueZ = Array.from(new Set(target.map((s) => Number(s.z.toFixed(4)))));
    const maxZ = Math.max(...uniqueZ);
    const heightDiff = Math.abs(maxZ - effectiveH) > 0.05;
    const levelDiff = uniqueZ.length !== effectiveNLevels;
    if (!heightDiff && !levelDiff) return null;
    return `自訂表面共 ${uniqueZ.length} 層（最高 z = ${maxZ.toFixed(2)} m），與目前幾何（h = ${Number(effectiveH.toFixed(2))} m、${effectiveNLevels} 層）不同`;
  }, [surfaces, effectiveH, effectiveNLevels]);

  const commitSurfaces = (next: WindSurfaceInput[]) => {
    const csv = next.length === 0 ? '' : serializeSurfacesToCsv(next);
    onChange((prev) => ({ ...prev, surfaceCsvText: csv }));
  };

  const handleLoadFromGeometry = () => {
    try {
      const generated = generateDefaultRectangularSurfaces(form);
      commitSurfaces(generated);
      setModalOpen(true);
    } catch {
      // ignore if geometry currently invalid
    }
  };

  const handleClearToAuto = () => {
    onChange((prev) => ({ ...prev, surfaceCsvText: '' }));
  };

  const handleAddPreset = (
    presetType: 'windward' | 'leeward' | 'side_pos' | 'side_neg' | 'parapet_w' | 'parapet_l'
  ) => {
    const targetDir: WindDirectionKey = dirFilter === 'orthogonal' ? 'orthogonal' : 'primary';
    const w = targetDir === 'primary' ? form.B : form.L;
    const d = targetDir === 'primary' ? form.L : form.B;
    const nLevels = Math.max(1, Math.round(form.n_levels));
    const typicalStoryH = Number((effectiveH / nLevels).toFixed(2));
    const sameDirCount = surfaces.filter((s) => s.direction === targetDir).length;

    let newItem: WindSurfaceInput;
    if (presetType === 'windward') {
      newItem = {
        name: `迎風牆${sameDirCount + 1}`,
        direction: targetDir,
        z: typicalStoryH,
        q_height: typicalStoryH,
        area: Number((w * typicalStoryH).toFixed(2)),
        Cp: cpWindwardWall(),
        normal_D: 1,
        normal_L: 0,
        normal_V: 0,
        pressure_model: 'cp',
      };
    } else if (presetType === 'leeward') {
      newItem = {
        name: `背風牆${sameDirCount + 1}`,
        direction: targetDir,
        z: typicalStoryH,
        q_height: Number(effectiveH.toFixed(2)),
        area: Number((w * typicalStoryH).toFixed(2)),
        Cp: Number(cpLeewardWall(d, w).toFixed(3)),
        normal_D: -1,
        normal_L: 0,
        normal_V: 0,
        pressure_model: 'cp',
      };
    } else if (presetType === 'side_pos' || presetType === 'side_neg') {
      const sign = presetType === 'side_pos' ? 1 : -1;
      newItem = {
        name: `側牆${sign > 0 ? '+' : '-'}${sameDirCount + 1}`,
        direction: targetDir,
        z: typicalStoryH,
        q_height: Number(effectiveH.toFixed(2)),
        area: Number((d * typicalStoryH).toFixed(2)),
        Cp: cpSideWall(),
        normal_D: 0,
        normal_L: sign,
        normal_V: 0,
        pressure_model: 'cp',
      };
    } else {
      const isWindward = presetType === 'parapet_w';
      const hp = Math.max(form.parapet_height, 1.0);
      const topH = Number(Math.min(effectiveH + hp, maxHeight).toFixed(2));
      newItem = {
        name: isWindward ? '迎風女兒牆' : '背風女兒牆',
        direction: targetDir,
        z: Number(effectiveH.toFixed(2)),
        q_height: topH,
        area: Number((w * hp).toFixed(2)),
        Cp: isWindward ? 1.8 : -1.1,
        normal_D: isWindward ? 1 : -1,
        normal_L: 0,
        normal_V: 0,
        pressure_model: 'net',
      };
    }
    commitSurfaces([...surfaces, newItem]);
  };

  const handleUpdateRow = (index: number, patch: Partial<WindSurfaceInput>) => {
    const next = surfaces.map((s, i) => (i === index ? { ...s, ...patch } : s));
    commitSurfaces(next);
  };

  const handleDuplicateRow = (index: number) => {
    const src = surfaces[index];
    if (!src) return;
    const clone: WindSurfaceInput = {
      ...src,
      name: `${src.name}_複製`,
    };
    const next = [...surfaces.slice(0, index + 1), clone, ...surfaces.slice(index + 1)];
    commitSurfaces(next);
  };

  const handleDeleteRow = (index: number) => {
    commitSurfaces(surfaces.filter((_, i) => i !== index));
  };

  const handleNormalizeVector = (index: number) => {
    const s = surfaces[index];
    if (!s) return;
    const norm = Math.hypot(s.normal_D, s.normal_L, s.normal_V);
    if (norm <= 1e-9) {
      handleUpdateRow(index, { normal_D: 1, normal_L: 0, normal_V: 0 });
      return;
    }
    handleUpdateRow(index, {
      normal_D: Number((s.normal_D / norm).toFixed(6)),
      normal_L: Number((s.normal_L / norm).toFixed(6)),
      normal_V: Number((s.normal_V / norm).toFixed(6)),
    });
  };

  const openModal = () => {
    setCsvDraft(form.surfaceCsvText);
    setCsvImportError(null);
    setModalOpen(true);
  };

  const handleApplyCsvImport = () => {
    try {
      const parsed = parseSurfaceCsv(csvDraft);
      setCsvImportError(null);
      commitSurfaces(parsed);
      setShowCsvPanel(false);
    } catch (err) {
      setCsvImportError(err instanceof Error ? err.message : 'CSV 格式錯誤');
    }
  };

  const handleCopyCsv = async () => {
    try {
      await navigator.clipboard.writeText(serializeSurfacesToCsv(surfaces));
      setCopiedCsv(true);
      window.setTimeout(() => setCopiedCsv(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const visibleEntries = surfaces
    .map((surface, index) => ({ surface, index }))
    .filter(({ surface }) => dirFilter === 'all' || surface.direction === dirFilter);

  const missingDirWarning =
    surfaces.length > 0 && (primaryCount === 0 || orthogonalCount === 0)
      ? `逐表面法須同時包含 X 向與 Y 向資料（目前 X 向 ${primaryCount} 面、Y 向 ${orthogonalCount} 面）。`
      : null;

  return (
    <>
      {/* 側欄精簡操作卡 */}
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800 dark:text-slate-200">
            <FileSpreadsheet className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
            <span>逐表面資料（式 2.1 / 2.2）</span>
          </div>
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
              surfaces.length > 0
                ? 'bg-blue-100 text-blue-800 dark:bg-sky-950/70 dark:text-sky-300'
                : 'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            {surfaces.length > 0 ? `自訂 ${surfaces.length} 面` : '自動矩形建立'}
          </span>
        </div>

        {parseError ? (
          <div className="mt-2 flex items-start gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2 py-1.5 text-[11px] text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{parseError}</span>
          </div>
        ) : surfaces.length === 0 ? (
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            目前尚未自訂表面，系統將自動依矩形尺寸（h×B×L）建立 X／Y 兩向逐層迎風、背風及側牆。如需退縮層、斜牆或不同面積配置，可點擊下方按鈕直接以表格編輯。
          </p>
        ) : (
          <div className="mt-2 space-y-1.5">
            <div className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
              <span>
                X 向：<strong className="font-mono">{primaryCount}</strong> 面
              </span>
              <span className="text-slate-300 dark:text-slate-700">|</span>
              <span>
                Y 向：<strong className="font-mono">{orthogonalCount}</strong> 面
              </span>
            </div>
            {missingDirWarning && (
              <div className="rounded-md border border-amber-200 bg-amber-50/80 px-2 py-1 text-[10px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                {missingDirWarning}
              </div>
            )}
            {surfaceGeometryMismatch && (
              <div className="space-y-1.5 rounded-md border border-amber-300 bg-amber-50/90 px-2 py-1.5 text-[10px] text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/45 dark:text-amber-200">
                <div>⚠ {surfaceGeometryMismatch}</div>
                <button
                  type="button"
                  onClick={handleLoadFromGeometry}
                  className="inline-flex items-center gap-1 rounded border border-amber-400 bg-white px-2 py-0.5 font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-950/60"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>依目前高度與樓層重設矩形表面</span>
                </button>
              </div>
            )}
            <div className="max-h-28 space-y-1 overflow-y-auto pr-0.5">
              {surfaces.slice(0, 4).map((s, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 rounded border border-slate-200/80 bg-white px-2 py-1 text-[10px] dark:border-slate-800 dark:bg-slate-900"
                >
                  <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                    [{s.direction === 'primary' ? 'X' : 'Y'}] {s.name}
                  </span>
                  <span className="shrink-0 font-mono text-slate-500 dark:text-slate-400">
                    z={s.z}m · A={s.area}m² · Cp={s.Cp}
                  </span>
                </div>
              ))}
              {surfaces.length > 4 && (
                <div className="text-center text-[10px] text-slate-400">
                  … 其餘 {surfaces.length - 4} 筆請開啟表格編輯器檢視
                </div>
              )}
            </div>
          </div>
        )}

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={openModal}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>{surfaces.length > 0 ? '編輯表面表格' : '開啟表格編輯器'}</span>
          </button>
          {surfaces.length === 0 ? (
            <button
              type="button"
              onClick={handleLoadFromGeometry}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              title="依目前 h、B、L 及分層數產生初始表面並進入編輯"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              <span>帶入矩形</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleClearToAuto}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-rose-800 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
              title="清空自訂表面，改回自動依矩形尺寸建立"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>切回自動</span>
            </button>
          )}
        </div>
      </div>

      {/* 逐表面視覺化表格編輯器 Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-5 backdrop-blur-xs"
          onClick={() => setModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="wind-surface-editor-title"
        >
          <div
            className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-sky-950/70 dark:text-sky-400">
                  <FileSpreadsheet className="h-4 w-4" />
                </div>
                <div>
                  <h3
                    id="wind-surface-editor-title"
                    className="text-sm font-bold text-slate-950 dark:text-white"
                  >
                    逐表面風壓資料編輯器（式 2.1 / 2.2）
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    建築高度 h = {Number(effectiveH.toFixed(2))} m · 寬 B = {form.B} m · 深 L ={' '}
                    {form.L} m · 最高容許高度 = {Number(maxHeight.toFixed(2))} m
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="關閉編輯器"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-slate-50/80 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              {/* Direction Tabs */}
              <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-0.5 text-xs dark:bg-slate-900">
                {(
                  [
                    { id: 'all', label: `全部 (${surfaces.length})` },
                    { id: 'primary', label: `X 向來風 (${primaryCount})` },
                    { id: 'orthogonal', label: `Y 向來風 (${orthogonalCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDirFilter(tab.id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      dirFilter === tab.id
                        ? 'bg-white text-slate-950 shadow-2xs dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Quick Add & Geometry Actions */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleAddPreset('windward')}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>迎風牆</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddPreset('leeward')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>背風牆</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddPreset('side_pos')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>側牆 +L</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddPreset('side_neg')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>側牆 -L</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddPreset('parapet_w')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>女兒牆</span>
                </button>
                <span className="mx-1 hidden h-4 w-px bg-slate-300 sm:inline-block dark:bg-slate-700" />
                <button
                  type="button"
                  onClick={handleLoadFromGeometry}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                  title="以目前 h、B、L 與分層數重新產生 X/Y 兩向完整矩形表面作為編輯起點"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>依幾何帶入預設表</span>
                </button>
                {surfaces.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearToAuto}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>清空</span>
                  </button>
                )}
              </div>
            </div>

            {/* Validation Banner if missing direction */}
            {missingDirWarning && (
              <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>{missingDirWarning}</span>
              </div>
            )}

            {/* Table Body */}
            <div className="flex-1 overflow-auto px-5 py-3">
              {visibleEntries.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/50 px-6 py-10 text-center dark:border-slate-700 dark:bg-slate-950/40">
                  <FileSpreadsheet className="h-9 w-9 text-slate-400" />
                  <p className="mt-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200">
                    {surfaces.length === 0
                      ? '目前尚無自訂表面（將由系統自動建立矩形牆面）'
                      : '此來風方向尚無表面資料'}
                  </p>
                  <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                    建議先點擊「依幾何帶入預設表」產生目前樓層的基準迎風、背風與側牆，再針對退縮層、斜牆或不對稱受風面直接修改數值。
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={handleLoadFromGeometry}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>依目前幾何一鍵產生基準表面</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddPreset('windward')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>手動新增第一面</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[920px] border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                        <th className="w-24 px-2 py-2 text-left">來風方向</th>
                        <th className="w-32 px-2 py-2 text-left">表面名稱</th>
                        <th className="w-24 px-2 py-2 text-right">作用高度 z (m)</th>
                        <th className="w-28 px-2 py-2 text-right">q 高度 (m)</th>
                        <th className="w-24 px-2 py-2 text-right">面積 A (m²)</th>
                        <th className="w-20 px-2 py-2 text-right">Cp / GCpn</th>
                        <th className="w-44 px-2 py-2 text-left">內法向量 (nD, nL, nV)</th>
                        <th className="w-28 px-2 py-2 text-left">壓力模式</th>
                        <th className="w-20 px-2 py-2 text-center">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {visibleEntries.map(({ surface: s, index }) => {
                        const presetKey = detectNormalPreset(s);
                        const rowIssues = validateSurfaceRow(s, maxHeight);
                        return (
                          <React.Fragment key={index}>
                            <tr
                              className={
                                rowIssues.length > 0
                                  ? 'bg-rose-50/40 dark:bg-rose-950/20'
                                  : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                              }
                            >
                              <td className="px-2 py-1.5 align-top">
                                <select
                                  value={s.direction}
                                  onChange={(e) =>
                                    handleUpdateRow(index, {
                                      direction: e.target.value as WindDirectionKey,
                                    })
                                  }
                                  className={cellInputCls}
                                >
                                  <option value="primary">X 向 (主)</option>
                                  <option value="orthogonal">Y 向 (正交)</option>
                                </select>
                              </td>
                              <td className="px-2 py-1.5 align-top">
                                <input
                                  type="text"
                                  value={s.name}
                                  onChange={(e) => handleUpdateRow(index, { name: e.target.value })}
                                  placeholder="例：迎風牆1"
                                  className={cellInputCls}
                                />
                              </td>
                              <td className="px-2 py-1.5 align-top">
                                <input
                                  type="number"
                                  step="0.5"
                                  min="0"
                                  max={maxHeight}
                                  value={s.z}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    if (Number.isFinite(v)) handleUpdateRow(index, { z: v });
                                  }}
                                  className={`${cellInputCls} text-right font-mono`}
                                />
                              </td>
                              <td className="px-2 py-1.5 align-top">
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    step="0.5"
                                    min="0.1"
                                    max={maxHeight}
                                    value={s.q_height}
                                    onChange={(e) => {
                                      const v = Number(e.target.value);
                                      if (Number.isFinite(v)) {
                                        handleUpdateRow(index, { q_height: v });
                                      }
                                    }}
                                    className={`${cellInputCls} text-right font-mono`}
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateRow(index, {
                                        q_height:
                                          Math.abs(s.q_height - effectiveH) < 1e-4 && s.z > 0
                                            ? s.z
                                            : Number(effectiveH.toFixed(4)),
                                      })
                                    }
                                    title="快速切換為 z（迎風）或 h（背風／側牆）"
                                    className="shrink-0 rounded border border-slate-200 bg-slate-100 px-1.5 py-1 text-[10px] font-mono text-slate-600 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                  >
                                    {Math.abs(s.q_height - effectiveH) < 1e-4 ? '=h' : '=z'}
                                  </button>
                                </div>
                              </td>
                              <td className="px-2 py-1.5 align-top">
                                <input
                                  type="number"
                                  step="1"
                                  min="0.1"
                                  value={s.area}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    if (Number.isFinite(v)) handleUpdateRow(index, { area: v });
                                  }}
                                  className={`${cellInputCls} text-right font-mono`}
                                />
                              </td>
                              <td className="px-2 py-1.5 align-top">
                                <input
                                  type="number"
                                  step="0.05"
                                  value={s.Cp}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    if (Number.isFinite(v)) handleUpdateRow(index, { Cp: v });
                                  }}
                                  className={`${cellInputCls} text-right font-mono`}
                                />
                              </td>
                              <td className="px-2 py-1.5 align-top">
                                <select
                                  value={presetKey}
                                  onChange={(e) => {
                                    const val = e.target.value as NormalPresetKey;
                                    if (val === 'custom') {
                                      // nudge slightly if already axis-aligned so custom inputs show
                                      handleUpdateRow(index, {
                                        normal_D: 0.707107,
                                        normal_L: 0,
                                        normal_V: 0.707107,
                                      });
                                      return;
                                    }
                                    const found = NORMAL_PRESETS.find((p) => p.key === val);
                                    if (found) {
                                      handleUpdateRow(index, {
                                        normal_D: found.nD,
                                        normal_L: found.nL,
                                        normal_V: found.nV,
                                      });
                                    }
                                  }}
                                  className={cellInputCls}
                                >
                                  {NORMAL_PRESETS.map((p) => (
                                    <option key={p.key} value={p.key}>
                                      {p.label}
                                    </option>
                                  ))}
                                  <option value="custom">自訂向量 (斜牆/斜頂)</option>
                                </select>
                                {presetKey === 'custom' && (
                                  <div className="mt-1 flex items-center gap-1">
                                    <input
                                      type="number"
                                      step="0.05"
                                      value={s.normal_D}
                                      onChange={(e) => {
                                        const v = Number(e.target.value);
                                        if (Number.isFinite(v)) {
                                          handleUpdateRow(index, { normal_D: v });
                                        }
                                      }}
                                      aria-label="nD"
                                      placeholder="nD"
                                      className={`${cellInputCls} px-1 text-right font-mono text-[11px]`}
                                    />
                                    <input
                                      type="number"
                                      step="0.05"
                                      value={s.normal_L}
                                      onChange={(e) => {
                                        const v = Number(e.target.value);
                                        if (Number.isFinite(v)) {
                                          handleUpdateRow(index, { normal_L: v });
                                        }
                                      }}
                                      aria-label="nL"
                                      placeholder="nL"
                                      className={`${cellInputCls} px-1 text-right font-mono text-[11px]`}
                                    />
                                    <input
                                      type="number"
                                      step="0.05"
                                      value={s.normal_V}
                                      onChange={(e) => {
                                        const v = Number(e.target.value);
                                        if (Number.isFinite(v)) {
                                          handleUpdateRow(index, { normal_V: v });
                                        }
                                      }}
                                      aria-label="nV"
                                      placeholder="nV"
                                      className={`${cellInputCls} px-1 text-right font-mono text-[11px]`}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleNormalizeVector(index)}
                                      title="自動正規化為單位向量（長度=1）"
                                      className="shrink-0 rounded border border-blue-200 bg-blue-50 px-1.5 py-1 text-[10px] font-medium text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
                                    >
                                      單位化
                                    </button>
                                  </div>
                                )}
                              </td>
                              <td className="px-2 py-1.5 align-top">
                                <select
                                  value={s.pressure_model}
                                  onChange={(e) =>
                                    handleUpdateRow(index, {
                                      pressure_model: e.target.value as SurfacePressureModel,
                                    })
                                  }
                                  className={cellInputCls}
                                >
                                  <option value="cp">外壓+內壓 (cp)</option>
                                  <option value="net">淨風壓 (net)</option>
                                </select>
                              </td>
                              <td className="px-2 py-1.5 align-top">
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleDuplicateRow(index)}
                                    title="複製此列"
                                    className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-blue-600 dark:hover:bg-slate-800 dark:hover:text-sky-400"
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteRow(index)}
                                    title="刪除此列"
                                    className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                            {rowIssues.length > 0 && (
                              <tr className="bg-rose-50/60 dark:bg-rose-950/30">
                                <td
                                  colSpan={9}
                                  className="px-3 py-1 text-[11px] text-rose-700 dark:text-rose-300"
                                >
                                  ⚠ {rowIssues.join('；')}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* 進階：批次 CSV 貼上／匯出折疊區 */}
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/50">
                <button
                  type="button"
                  onClick={() => {
                    if (!showCsvPanel) {
                      setCsvDraft(serializeSurfacesToCsv(surfaces));
                      setCsvImportError(null);
                    }
                    setShowCsvPanel((v) => !v);
                  }}
                  className="flex w-full items-center justify-between px-3.5 py-2 text-xs font-medium text-slate-700 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
                >
                  <span>進階：CSV 批次貼上／匯出（相容原有格式）</span>
                  {showCsvPanel ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>
                {showCsvPanel && (
                  <div className="space-y-2 border-t border-slate-200 p-3.5 dark:border-slate-800">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      格式：方向(primary|orthogonal),名稱,z作用高度,q取值高度,面積,Cp,nD,nL,nV[,cp|net]（以 # 開頭為註解）
                    </p>
                    <textarea
                      rows={5}
                      value={csvDraft}
                      onChange={(e) => setCsvDraft(e.target.value)}
                      className={`${cellInputCls} font-mono text-[11px] leading-relaxed`}
                    />
                    {csvImportError && (
                      <div className="text-[11px] text-rose-600 dark:text-rose-400">
                        {csvImportError}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyCsv()}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        {copiedCsv ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedCsv ? '已複製 CSV' : '複製目前 CSV'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleApplyCsvImport}
                        className="rounded-lg bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500"
                      >
                        套用 CSV 至表格
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                所有編輯即時同步至風力計算引擎；若需採系統預設矩形牆面，請點擊「清空」。
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[36px] rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                完成並套用
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
