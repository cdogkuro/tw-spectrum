import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Building2, Link2, Minus, Plus, Sliders } from 'lucide-react';
import {
  BUILDING_CLASSES,
  PERIOD_METHOD_LABELS,
  SOIL_TYPES,
  STRUCTURAL_SYSTEMS,
  calculateEmpiricalPeriod,
  getAvailableFaultsForDistrict,
  getCities,
  getDistricts,
  getVillages,
} from '../../seismic/engine/spectrumEngine';
import {
  listSpectrumRecords,
  loadSpectrumDraft,
} from '../../seismic/storage/spectrumStorage';
import type {
  BuildingClass,
  FaultSelection,
  PeriodMethod,
  PeriodSource,
  SavedSpectrumRecord,
} from '../../seismic/types/spectrum';
import { listFrameRecords, loadFrameDraft } from '../../frame/storage/frameStorage';
import type { SavedFrameRecord } from '../../frame/types/frame';
import {
  DYNAMICS_PRESETS,
  computeColumnStoryStiffnessKNm,
} from '../data/dynamicsPresets';
import { G_ACCEL, MAX_DYNAMICS_STORIES } from '../engine/dynamicsSolver';
import {
  extractShearBuildingFromModule03,
  syncSpectrumFromModule01,
} from '../engine/moduleBridge';
import type {
  ColumnEndCondition,
  DynamicsSpectrumConfig,
  DynamicsUnitSystem,
  ModalComboMethod5,
  ModeNormalization,
  ShearBuildingModel,
  StiffnessInputMode,
  StoryDynamicsInput,
} from '../types/dynamics';

interface DynamicsParameterPanelProps {
  model: ShearBuildingModel;
  projectName: string;
  totalModes: number;
  cumMassPctIncluded: number;
  onChangeModel: (updater: (prev: ShearBuildingModel) => ShearBuildingModel) => void;
  onChangeProjectName: (nextName: string) => void;
  onClearActiveRecord: () => void;
  onLoadPreset: (presetModel: ShearBuildingModel, presetName: string) => void;
  onToast: (msg: string) => void;
}

type PanelSubTab = 'building' | 'spectrum' | 'options';

interface ClearableNumberInputProps {
  value: number;
  onCommit: (nextValue: number) => void;
  min?: number;
  max?: number;
  integer?: boolean;
  className?: string;
}

const ClearableNumberInput: React.FC<ClearableNumberInputProps> = ({
  value,
  onCommit,
  min,
  max,
  integer = false,
  className = '',
}) => {
  const [text, setText] = useState<string>(() => String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(String(value));
    }
  }, [value, focused]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    // Allow empty string or valid partial numeric input while typing
    if (raw === '' || (integer ? /^\d*$/.test(raw) : /^\d*\.?\d*$/.test(raw))) {
      setText(raw);
      if (raw !== '' && raw !== '.' && !raw.endsWith('.')) {
        const parsed = Number(raw);
        const allowZero = min !== undefined && min <= 0;
        if (Number.isFinite(parsed) && (allowZero ? parsed >= min : parsed > 0)) {
          const validMin = min === undefined || parsed >= min;
          const validMax = max === undefined || parsed <= max;
          if (validMin && validMax) {
            onCommit(integer ? Math.round(parsed) : parsed);
          }
        }
      }
    }
  };

  const handleBlur = () => {
    setFocused(false);
    const trimmed = text.trim();
    if (trimmed === '' || trimmed === '.') {
      setText(String(value));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setText(String(value));
      return;
    }
    let clamped = integer ? Math.round(parsed) : parsed;
    if (min !== undefined && clamped < min) clamped = min;
    if (max !== undefined && clamped > max) clamped = max;
    onCommit(clamped);
    setText(String(clamped));
  };

  return (
    <input
      type="text"
      inputMode={integer ? 'numeric' : 'decimal'}
      value={text}
      onFocus={() => setFocused(true)}
      onChange={handleChange}
      onBlur={handleBlur}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      className={className}
    />
  );
};

export const DynamicsParameterPanel: React.FC<DynamicsParameterPanelProps> = ({
  model,
  projectName,
  totalModes,
  cumMassPctIncluded,
  onChangeModel,
  onChangeProjectName,
  onClearActiveRecord,
  onLoadPreset,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<PanelSubTab>('building');
  const [selectedPresetId, setSelectedPresetId] = useState<string>(DYNAMICS_PRESETS[0].id);

  // Cross-module linkage state (Module 01 & Module 03 saved records)
  const [mod01Records, setMod01Records] = useState<SavedSpectrumRecord[]>([]);
  const [mod03Records, setMod03Records] = useState<SavedFrameRecord[]>([]);
  const [selectedMod01Id, setSelectedMod01Id] = useState<string>('__draft__');
  const [selectedMod03Id, setSelectedMod03Id] = useState<string>('__draft__');
  const [syncStoriesFrom01, setSyncStoriesFrom01] = useState<boolean>(true);
  const [projectNameDraft, setProjectNameDraft] = useState<string>(projectName);
  const [projectNameFocused, setProjectNameFocused] = useState<boolean>(false);

  useEffect(() => {
    if (!projectNameFocused) {
      setProjectNameDraft(projectName);
    }
  }, [projectName, projectNameFocused]);

  useEffect(() => {
    listSpectrumRecords().then(setMod01Records).catch(() => {});
    listFrameRecords().then(setMod03Records).catch(() => {});
  }, []);

  const cities = useMemo(() => getCities(), []);
  const districts = useMemo(
    () => getDistricts(model.spectrumConfig.city),
    [model.spectrumConfig.city]
  );
  const villages = useMemo(
    () => getVillages(model.spectrumConfig.city, model.spectrumConfig.district),
    [model.spectrumConfig.city, model.spectrumConfig.district]
  );
  const availableFaults = useMemo(
    () => getAvailableFaultsForDistrict(model.spectrumConfig.city, model.spectrumConfig.district),
    [model.spectrumConfig.city, model.spectrumConfig.district]
  );

  const resolvedFaultSelections: FaultSelection[] = useMemo(() => {
    const existing = model.spectrumConfig.faultSelections ?? [];
    return availableFaults.map((faultName) => {
      const found = existing.find((f) => f.faultName === faultName);
      return found ?? { faultName, distanceKm: 5, enabled: true };
    });
  }, [availableFaults, model.spectrumConfig.faultSelections]);

  const isTf = model.unitSystem === 'tf-m';
  const fUnit = isTf ? 'tf' : 'kN';
  const kUnit = isTf ? 'tf/m' : 'kN/m';
  const fScale = isTf ? 1 / G_ACCEL : 1;

  const totalHeightM = useMemo(
    () => model.stories.reduce((acc, s) => acc + (Number(s.heightM) || 0), 0),
    [model.stories]
  );
  const empiricalTaSec = useMemo(
    () => calculateEmpiricalPeriod(Math.max(1, totalHeightM), model.spectrumConfig.periodMethod),
    [totalHeightM, model.spectrumConfig.periodMethod]
  );
  const max14TaSec = useMemo(() => Number((empiricalTaSec * 1.4).toFixed(3)), [empiricalTaSec]);
  const activeDynamicT1Basis: 'empirical' | 'max_14' = useMemo(() => {
    if (model.spectrumConfig.dynamicT1Basis) return model.spectrumConfig.dynamicT1Basis;
    if (model.spectrumConfig.mod01PeriodSource === 'max_14') return 'max_14';
    const rawCustom = (model.spectrumConfig.customPeriod ?? '').trim();
    const parsed = rawCustom ? Number(rawCustom) : NaN;
    if (
      model.spectrumConfig.mod01PeriodSource === undefined &&
      model.spectrumConfig.staticPeriodMode === 'module01' &&
      Number.isFinite(parsed) &&
      Math.abs(parsed - max14TaSec) < 0.0015
    ) {
      return 'max_14';
    }
    return 'empirical';
  }, [
    model.spectrumConfig.dynamicT1Basis,
    model.spectrumConfig.mod01PeriodSource,
    model.spectrumConfig.staticPeriodMode,
    model.spectrumConfig.customPeriod,
    max14TaSec,
  ]);
  const activeMod01PeriodSource: PeriodSource = useMemo(() => {
    if (model.spectrumConfig.mod01PeriodSource) return model.spectrumConfig.mod01PeriodSource;
    const rawCustom = (model.spectrumConfig.customPeriod ?? '').trim();
    const parsed = rawCustom ? Number(rawCustom) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) {
      if (Math.abs(parsed - max14TaSec) < 0.0015) return 'max_14';
      return 'dynamic';
    }
    return 'empirical';
  }, [model.spectrumConfig.mod01PeriodSource, model.spectrumConfig.customPeriod, max14TaSec]);

  const updateSpectrum = (patch: Partial<DynamicsSpectrumConfig>) => {
    onChangeModel((prev) => ({
      ...prev,
      spectrumConfig: { ...prev.spectrumConfig, ...patch },
    }));
  };

  const updateStory = (idx: number, patch: Partial<StoryDynamicsInput>) => {
    onChangeModel((prev) => {
      const next = prev.stories.map((s, i) => {
        if (i !== idx) return s;
        const merged = { ...s, ...patch };
        if (prev.stiffnessInputMode === 'column') {
          merged.stiffnessKNm = Number(
            computeColumnStoryStiffnessKNm(
              merged.columnCount,
              merged.columnE_MPa,
              merged.columnI_cm4,
              merged.heightM,
              merged.endCondition
            ).toFixed(1)
          );
        }
        return merged;
      });
      return { ...prev, stories: next };
    });
  };

  const handleAddStory = () => {
    if (model.stories.length >= MAX_DYNAMICS_STORIES) {
      onToast(`剪力屋架最多支援 ${MAX_DYNAMICS_STORIES} 層`);
      return;
    }
    onChangeModel((prev) => {
      const top = prev.stories[prev.stories.length - 1];
      const nextCount = prev.stories.length + 1;
      const renamed = prev.stories.map((s, i) => ({ ...s, label: `${i + 1}F` }));
      const newStory: StoryDynamicsInput = {
        ...top,
        id: `S${nextCount}`,
        label: `${nextCount}F (RF)`,
        weightKN: Number((top.weightKN * 0.92).toFixed(1)),
        stiffnessKNm: Number((top.stiffnessKNm * 0.88).toFixed(1)),
      };
      return {
        ...prev,
        stories: [...renamed, newStory],
        spectrumConfig: {
          ...prev.spectrumConfig,
          includeModesCount: Math.min(nextCount, prev.spectrumConfig.includeModesCount + 1),
        },
      };
    });
  };

  const handleRemoveStory = () => {
    if (model.stories.length <= 2) {
      onToast('至少需保留 2 層以上剪力屋架');
      return;
    }
    onChangeModel((prev) => {
      const sliced = prev.stories.slice(0, -1).map((s, i, arr) => ({
        ...s,
        label: i === arr.length - 1 ? `${i + 1}F (RF)` : `${i + 1}F`,
      }));
      return {
        ...prev,
        stories: sliced,
        spectrumConfig: {
          ...prev.spectrumConfig,
          includeModesCount: Math.min(sliced.length, prev.spectrumConfig.includeModesCount),
        },
      };
    });
  };

  const handleSyncFromModule01 = () => {
    if (selectedMod01Id === '__draft__') {
      const draft = loadSpectrumDraft();
      if (!draft?.input) {
        onToast('01 號模組尚無暫存草稿，請先開啟 01 號模組或從已儲存專案選取');
        return;
      }
      onChangeModel((prev) =>
        syncSpectrumFromModule01(
          prev,
          draft.input,
          draft.activeRecordName || '01 號模組目前設定',
          syncStoriesFrom01
        )
      );
      onClearActiveRecord();
      onToast(
        `已同步 01 號模組反應譜（${draft.input.city}${draft.input.district}）${
          syncStoriesFrom01 ? '、樓層高重與靜力基準（已切為 tf-m）' : '（已切為 tf-m）'
        }`
      );
      return;
    }
    const target = mod01Records.find((r) => r.id === selectedMod01Id);
    if (!target) {
      onToast('找不到所選之 01 號模組專案');
      return;
    }
    onChangeModel((prev) =>
      syncSpectrumFromModule01(prev, target.input, target.name, syncStoriesFrom01)
    );
    onClearActiveRecord();
    onToast(
      `已從 01 號模組專案「${target.name}」同步參數${
        syncStoriesFrom01 ? '、樓層高重與靜力基準（已切為 tf-m）' : '（已切為 tf-m）'
      }`
    );
  };

  const handleImportFromModule03 = () => {
    if (selectedMod03Id === '__draft__') {
      const draft = loadFrameDraft();
      if (!draft?.model) {
        onToast('03 號模組尚無暫存草稿，請先於 03 號模組建立剛架或選擇已儲存題目');
        return;
      }
      const res = extractShearBuildingFromModule03(
        model,
        draft.model,
        draft.activeRecordName || draft.model.title || '03 號模組目前剛架'
      );
      if (!res.model) {
        onToast(res.message);
        return;
      }
      onChangeModel(() => res.model!);
      onClearActiveRecord();
      onToast(res.message);
      return;
    }
    const target = mod03Records.find((r) => r.id === selectedMod03Id);
    if (!target) {
      onToast('找不到所選之 03 號模組題目');
      return;
    }
    const res = extractShearBuildingFromModule03(model, target.model, target.name);
    if (!res.model) {
      onToast(res.message);
      return;
    }
    onChangeModel(() => res.model!);
    onClearActiveRecord();
    onToast(res.message);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden dark:border-slate-800 dark:bg-slate-900">
      {/* 3 Sub-Tabs */}
      <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold dark:border-slate-800 dark:bg-slate-950/60">
        {(
          [
            { id: 'building', label: '屋架與串聯', Icon: Building2 },
            { id: 'spectrum', label: '台灣反應譜', Icon: Activity },
            { id: 'options', label: '組合與設定', Icon: Sliders },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`flex items-center justify-center gap-1.5 py-2.5 border-b-2 transition-colors cursor-pointer ${
              subTab === id
                ? 'border-blue-600 bg-white text-blue-700 dark:border-sky-400 dark:bg-slate-900 dark:text-sky-300'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="p-4 space-y-4 max-h-[calc(100vh-190px)] overflow-y-auto">
        {subTab === 'building' && (
          <>
            {/* Project Name */}
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                工程／專案名稱（計算書標題）
              </span>
              <input
                type="text"
                value={projectNameFocused ? projectNameDraft : projectName}
                onFocus={() => {
                  setProjectNameDraft(projectName);
                  setProjectNameFocused(true);
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setProjectNameDraft(val);
                  if (val.trim()) {
                    onChangeProjectName(val);
                  }
                }}
                onBlur={() => {
                  setProjectNameFocused(false);
                  const trimmed = projectNameDraft.trim();
                  if (trimmed) {
                    onChangeProjectName(trimmed);
                  } else {
                    setProjectNameDraft(projectName);
                  }
                }}
                placeholder="輸入工程名稱…"
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>

            {/* Cross-Module Bridge (01 + 03) */}
            <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 space-y-2.5 dark:border-sky-900/70 dark:bg-sky-950/30">
              <div className="flex items-center gap-1.5 text-xs font-bold text-blue-900 dark:text-sky-200">
                <Link2 className="h-3.5 w-3.5" />
                <span>跨模組即時串聯（01 耐震譜 ＋ 03 平面剛架）</span>
              </div>

              {/* Bridge from Module 01 */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  匯入 01 號模組台灣耐震反應譜
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={selectedMod01Id}
                    onChange={(e) => setSelectedMod01Id(e.target.value)}
                    className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="__draft__">01 號模組目前作業草稿</option>
                    {mod01Records.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.summary.locationLabel})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleSyncFromModule01}
                    className="shrink-0 rounded-md bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
                  >
                    同步 01
                  </button>
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncStoriesFrom01}
                    onChange={(e) => setSyncStoriesFrom01(e.target.checked)}
                    className="rounded accent-blue-600"
                  />
                  <span>一併覆寫樓層數、層高與樓層重 W_i</span>
                </label>
              </div>

              {/* Bridge from Module 03 */}
              <div className="border-t border-blue-200/70 pt-2 space-y-1.5 dark:border-sky-900/60">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  由 03 號模組平面剛架自動凝聚 [M] 與 [K]
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={selectedMod03Id}
                    onChange={(e) => setSelectedMod03Id(e.target.value)}
                    className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="__draft__">03 號模組目前作業剛架</option>
                    {mod03Records.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.summary.nodeCount}N/{r.summary.memberCount}E)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleImportFromModule03}
                    className="shrink-0 rounded-md border border-blue-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:border-sky-700 dark:bg-slate-900 dark:text-sky-300 dark:hover:bg-sky-950/60 cursor-pointer"
                  >
                    匯入 03
                  </button>
                </div>
              </div>
            </div>

            {/* Built-in Presets */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                經典結構動力學範例庫
              </label>
              <div className="grid grid-cols-1 gap-1.5">
                {DYNAMICS_PRESETS.map((p) => {
                  const active = selectedPresetId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedPresetId(p.id);
                        onLoadPreset(p.createModel(), p.name);
                      }}
                      className={`w-full rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-blue-500 bg-blue-50/60 dark:border-sky-500 dark:bg-sky-950/35'
                          : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {p.name}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] font-semibold text-blue-700 dark:text-sky-400">
                          {p.badge}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                        {p.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Unit System & Stiffness Input Mode */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  工程單位制
                </label>
                <div className="grid grid-cols-2 rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-950">
                  {(['kN-m', 'tf-m'] as DynamicsUnitSystem[]).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => onChangeModel((prev) => ({ ...prev, unitSystem: u }))}
                      className={`rounded-md py-1 font-mono font-semibold cursor-pointer ${
                        model.unitSystem === u
                          ? 'bg-blue-600 text-white dark:bg-sky-600'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  樓層勁度輸入
                </label>
                <div className="grid grid-cols-2 rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-950">
                  {(
                    [
                      { id: 'direct', label: '直接 k_i' },
                      { id: 'column', label: '柱 12EI/h³' },
                    ] as Array<{ id: StiffnessInputMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        onChangeModel((prev) => ({ ...prev, stiffnessInputMode: m.id }))
                      }
                      className={`rounded-md py-1 font-semibold cursor-pointer ${
                        model.stiffnessInputMode === m.id
                          ? 'bg-blue-600 text-white dark:bg-sky-600'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Per-Story Editor (Top RF down to 1F) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  各樓層質量與勁度參數（共 {model.stories.length} 層）
                </span>
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleRemoveStory}
                    disabled={model.stories.length <= 2}
                    aria-label="減少一層"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleAddStory}
                    disabled={model.stories.length >= MAX_DYNAMICS_STORIES}
                    aria-label="增加一層"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {[...model.stories]
                  .map((s, originalIdx) => ({ s, originalIdx }))
                  .reverse()
                  .map(({ s, originalIdx }) => {
                    const dispW = Number((s.weightKN * fScale).toFixed(1));
                    const dispK = Number((s.stiffnessKNm * fScale).toFixed(0));
                    const massTon = s.weightKN / G_ACCEL;
                    return (
                      <div
                        key={s.id}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-2 dark:border-slate-800 dark:bg-slate-950/40"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono font-bold text-slate-900 dark:text-white">
                            {s.label}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            m{originalIdx + 1} = {massTon.toFixed(1)} t · k{originalIdx + 1} ={' '}
                            {dispK.toLocaleString()} {kUnit}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                          <label className="block">
                            <span className="text-slate-500 dark:text-slate-400">層高 h (m)</span>
                            <ClearableNumberInput
                              min={0.5}
                              max={20}
                              value={Number(s.heightM.toFixed(3))}
                              onCommit={(val) => updateStory(originalIdx, { heightM: val })}
                              className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                          </label>
                          <label className="block">
                            <span className="text-slate-500 dark:text-slate-400">
                              重量 W ({fUnit})
                            </span>
                            <ClearableNumberInput
                              min={1}
                              value={dispW}
                              onCommit={(val) =>
                                updateStory(originalIdx, {
                                  weightKN: Number((isTf ? val * G_ACCEL : val).toFixed(2)),
                                })
                              }
                              className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                          </label>
                          {model.stiffnessInputMode === 'direct' ? (
                            <label className="block">
                              <span className="text-slate-500 dark:text-slate-400">
                                勁度 k ({kUnit})
                              </span>
                              <ClearableNumberInput
                                min={10}
                                value={dispK}
                                onCommit={(val) =>
                                  updateStory(originalIdx, {
                                    stiffnessKNm: Number((isTf ? val * G_ACCEL : val).toFixed(1)),
                                  })
                                }
                                className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </label>
                          ) : (
                            <label className="block">
                              <span className="text-slate-500 dark:text-slate-400">柱根數 n_c</span>
                              <ClearableNumberInput
                                min={1}
                                max={40}
                                integer
                                value={s.columnCount}
                                onCommit={(val) => updateStory(originalIdx, { columnCount: val })}
                                className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </label>
                          )}
                        </div>

                        {model.stiffnessInputMode === 'column' && (
                          <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                            <label className="block">
                              <span className="text-slate-500 dark:text-slate-400">E (MPa)</span>
                              <ClearableNumberInput
                                min={1000}
                                value={s.columnE_MPa}
                                onCommit={(val) => updateStory(originalIdx, { columnE_MPa: val })}
                                className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </label>
                            <label className="block">
                              <span className="text-slate-500 dark:text-slate-400">單柱 I (cm⁴)</span>
                              <ClearableNumberInput
                                min={100}
                                value={s.columnI_cm4}
                                onCommit={(val) => updateStory(originalIdx, { columnI_cm4: val })}
                                className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </label>
                            <label className="block">
                              <span className="text-slate-500 dark:text-slate-400">柱端束制</span>
                              <select
                                value={s.endCondition}
                                onChange={(e) =>
                                  updateStory(originalIdx, {
                                    endCondition: e.target.value as ColumnEndCondition,
                                  })
                                }
                                className="mt-0.5 w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              >
                                <option value="fixed-fixed">12EI/h³</option>
                                <option value="fixed-pinned">3EI/h³</option>
                              </select>
                            </label>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          </>
        )}

        {subTab === 'spectrum' && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="font-semibold text-slate-700 dark:text-slate-300">縣市</span>
                <select
                  value={model.spectrumConfig.city}
                  onChange={(e) => {
                    const nextCity = e.target.value;
                    const nextDists = getDistricts(nextCity);
                    const nextDist = nextDists[0] ?? '';
                    const nextVills = getVillages(nextCity, nextDist);
                    const nextFaults = getAvailableFaultsForDistrict(nextCity, nextDist);
                    updateSpectrum({
                      city: nextCity,
                      district: nextDist,
                      village: nextVills[0] ?? '',
                      nearFaultEnabled: false,
                      faultSelections: nextFaults.map((faultName) => ({
                        faultName,
                        distanceKm: 5,
                        enabled: true,
                      })),
                    });
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {cities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  <option value="自訂">自訂震區</option>
                </select>
              </label>

              {model.spectrumConfig.city !== '自訂' ? (
                <label className="block">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">鄉鎮市區</span>
                  <select
                    value={model.spectrumConfig.district}
                    onChange={(e) => {
                      const nextDist = e.target.value;
                      const nextVills = getVillages(model.spectrumConfig.city, nextDist);
                      const nextFaults = getAvailableFaultsForDistrict(
                        model.spectrumConfig.city,
                        nextDist
                      );
                      updateSpectrum({
                        district: nextDist,
                        village: nextVills[0] ?? '',
                        nearFaultEnabled: false,
                        faultSelections: nextFaults.map((faultName) => ({
                          faultName,
                          distanceKm: 5,
                          enabled: true,
                        })),
                      });
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {districts.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <div className="flex items-end pb-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  自訂 SsD / S1D / SsM / S1M
                </div>
              )}
            </div>

            {model.spectrumConfig.city === '自訂' && (
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">SsD</span>
                  <ClearableNumberInput
                    min={0.05}
                    max={3.0}
                    value={model.spectrumConfig.customSsD}
                    onCommit={(val) => updateSpectrum({ customSsD: val })}
                    className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">S1D</span>
                  <ClearableNumberInput
                    min={0.05}
                    max={3.0}
                    value={model.spectrumConfig.customS1D}
                    onCommit={(val) => updateSpectrum({ customS1D: val })}
                    className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">SsM</span>
                  <ClearableNumberInput
                    min={0.05}
                    max={3.0}
                    value={model.spectrumConfig.customSsM ?? 0.9}
                    onCommit={(val) => updateSpectrum({ customSsM: val })}
                    className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">S1M</span>
                  <ClearableNumberInput
                    min={0.05}
                    max={3.0}
                    value={model.spectrumConfig.customS1M ?? 0.5}
                    onCommit={(val) => updateSpectrum({ customS1M: val })}
                    className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
              </div>
            )}

            {villages.length > 0 && (
              <label className="block">
                <span className="font-semibold text-slate-700 dark:text-slate-300">里別 / 細分區</span>
                <select
                  value={model.spectrumConfig.village}
                  onChange={(e) => updateSpectrum({ village: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {villages.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="block">
              <span className="font-semibold text-slate-700 dark:text-slate-300">地盤分類</span>
              <select
                value={model.spectrumConfig.soilType}
                onChange={(e) =>
                  updateSpectrum({ soilType: Number(e.target.value) as 1 | 2 | 3 })
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {([1, 2, 3] as const).map((s) => (
                  <option key={s} value={s}>
                    {SOIL_TYPES[s]}
                  </option>
                ))}
              </select>
            </label>

            {availableFaults.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-2.5 space-y-2 dark:border-amber-800/60 dark:bg-amber-950/25">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="font-semibold text-amber-900 dark:text-amber-200">
                    近斷層調整因子（規範 §3.2 / §2.5）
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(model.spectrumConfig.nearFaultEnabled)}
                    onChange={(e) =>
                      updateSpectrum({
                        nearFaultEnabled: e.target.checked,
                        faultSelections: resolvedFaultSelections,
                      })
                    }
                    className="rounded accent-amber-600"
                  />
                </label>
                {model.spectrumConfig.nearFaultEnabled ? (
                  <div className="space-y-1.5">
                    {resolvedFaultSelections.map((f) => (
                      <div
                        key={f.faultName}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={f.enabled}
                            onChange={(e) => {
                              const next = resolvedFaultSelections.map((item) =>
                                item.faultName === f.faultName
                                  ? { ...item, enabled: e.target.checked }
                                  : item
                              );
                              updateSpectrum({ faultSelections: next });
                            }}
                            className="rounded accent-amber-600"
                          />
                          <span>{f.faultName}</span>
                        </label>
                        <div className="inline-flex items-center gap-1">
                          <span className="text-slate-500 dark:text-slate-400">r =</span>
                          <ClearableNumberInput
                            min={0}
                            max={30}
                            value={f.distanceKm}
                            onCommit={(val) => {
                              const next = resolvedFaultSelections.map((item) =>
                                item.faultName === f.faultName
                                  ? { ...item, distanceKm: val }
                                  : item
                              );
                              updateSpectrum({ faultSelections: next });
                            }}
                            className="w-16 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-right font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                          <span className="text-slate-500 dark:text-slate-400">km</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
                    本行政區鄰近 {availableFaults.join('、')}，勾選即可計入近斷層包絡反應譜。
                  </p>
                )}
              </div>
            )}

            <label className="block">
              <span className="font-semibold text-slate-700 dark:text-slate-300">建築物用途係數 I</span>
              <select
                value={model.spectrumConfig.buildingClass}
                onChange={(e) =>
                  updateSpectrum({ buildingClass: e.target.value as BuildingClass })
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {BUILDING_CLASSES.map((bc) => (
                  <option key={bc.value} value={bc.value}>
                    {bc.value} — {bc.desc}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                結構系統與韌性容量 R（規範表 1-3）
              </span>
              <select
                value={model.spectrumConfig.structuralSystemId}
                onChange={(e) => updateSpectrum({ structuralSystemId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {STRUCTURAL_SYSTEMS.map((sys) => (
                  <option key={sys.id} value={sys.id}>
                    {sys.label} {sys.R > 0 ? `(R=${sys.R})` : ''}
                  </option>
                ))}
              </select>
            </label>

            {model.spectrumConfig.structuralSystemId === 'custom' && (
              <label className="block">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  自訂結構系統韌性容量 R（1.0–10.0）
                </span>
                <ClearableNumberInput
                  min={1.0}
                  max={10.0}
                  value={model.spectrumConfig.customR}
                  onCommit={(val) => updateSpectrum({ customR: val })}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>
            )}

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  起始降伏放大 α_y
                </span>
                <ClearableNumberInput
                  min={0.5}
                  max={3.0}
                  value={model.spectrumConfig.alphaY}
                  onCommit={(val) => updateSpectrum({ alphaY: val })}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              <label className="block">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  阻尼比 ξ (%)
                </span>
                <ClearableNumberInput
                  min={0.5}
                  max={60}
                  value={model.spectrumConfig.dampingPct}
                  onCommit={(val) => updateSpectrum({ dampingPct: val })}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>
            </div>

            <label className="block">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                經驗基本週期公式（供 §3.2 調整係數 T₁ 與 §3.3 靜力基準 V_d 用）
              </span>
              <select
                value={model.spectrumConfig.periodMethod}
                onChange={(e) =>
                  updateSpectrum({ periodMethod: e.target.value as PeriodMethod })
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {(Object.keys(PERIOD_METHOD_LABELS) as PeriodMethod[]).map((k) => (
                  <option key={k} value={k}>
                    {PERIOD_METHOD_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>

            <div className="space-y-1.5 pt-1">
              <span className="block font-semibold text-slate-700 dark:text-slate-300">
                §3.2 動力調整係數基本週期 T₁（採 01 號模組值）
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => updateSpectrum({ dynamicT1Basis: 'empirical' })}
                  className={`rounded-lg border px-2 py-2 text-left text-[11px] font-semibold cursor-pointer ${
                    activeDynamicT1Basis === 'empirical'
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-300'
                      : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400'
                  }`}
                >
                  <div>經驗基本週期 T</div>
                  <div className="mt-0.5 font-mono text-[10px] opacity-80">
                    Ta = {empiricalTaSec.toFixed(3)} s
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => updateSpectrum({ dynamicT1Basis: 'max_14' })}
                  className={`rounded-lg border px-2 py-2 text-left text-[11px] font-semibold cursor-pointer ${
                    activeDynamicT1Basis === 'max_14'
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-300'
                      : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400'
                  }`}
                >
                  <div>規範上限 1.4T</div>
                  <div className="mt-0.5 font-mono text-[10px] opacity-80">
                    1.4Ta = {max14TaSec.toFixed(3)} s
                  </div>
                </button>
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <span className="block font-semibold text-slate-700 dark:text-slate-300">
                01 靜力總橫力 V_d 採計週期來源（§3.3 標定基準）
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => updateSpectrum({ staticPeriodMode: 'module01' })}
                  className={`rounded-lg border px-2 py-2 text-[11px] font-semibold cursor-pointer ${
                    model.spectrumConfig.staticPeriodMode === 'module01'
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-300'
                      : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400'
                  }`}
                >
                  01 靜力週期 (T / 1.4T / 動力)
                </button>
                <button
                  type="button"
                  onClick={() => updateSpectrum({ staticPeriodMode: 'dynamic_t1' })}
                  className={`rounded-lg border px-2 py-2 text-[11px] font-semibold cursor-pointer ${
                    (model.spectrumConfig.staticPeriodMode ?? 'dynamic_t1') === 'dynamic_t1'
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-300'
                      : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400'
                  }`}
                >
                  動力模型 §3.3 (min T1)
                </button>
              </div>
              {model.spectrumConfig.staticPeriodMode === 'module01' && (
                <div className="space-y-1.5 pt-1">
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'empirical', label: `經驗 T (${empiricalTaSec.toFixed(3)}s)` },
                        { id: 'max_14', label: `1.4T (${max14TaSec.toFixed(3)}s)` },
                        { id: 'dynamic', label: '動力週期' },
                      ] as Array<{ id: PeriodSource; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          updateSpectrum({
                            mod01PeriodSource: opt.id,
                            ...(opt.id === 'empirical' || opt.id === 'max_14'
                              ? { dynamicT1Basis: opt.id }
                              : {}),
                          })
                        }
                        className={`rounded-md border px-1.5 py-1.5 text-[10px] font-semibold cursor-pointer ${
                          activeMod01PeriodSource === opt.id
                            ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-300'
                            : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {activeMod01PeriodSource === 'dynamic' && (
                    <label className="block">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        01 動力週期 T（秒，依規範不得超過 1.4T = {max14TaSec.toFixed(3)} s）
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={model.spectrumConfig.customPeriod ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '' || /^\d*\.?\d*$/.test(raw)) {
                            updateSpectrum({
                              mod01PeriodSource: 'dynamic',
                              customPeriod: raw,
                            });
                          }
                        }}
                        placeholder={`輸入動力週期（上限 ${max14TaSec.toFixed(3)} s）`}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </label>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-1.5 pt-1">
              <span className="block font-semibold text-slate-700 dark:text-slate-300">
                耐震規範 §3.3 結構規則性（總橫力調整下限）
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => updateSpectrum({ isRegularBuilding: true })}
                  className={`rounded-lg border px-2.5 py-2 text-xs font-semibold cursor-pointer ${
                    model.spectrumConfig.isRegularBuilding
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-300'
                      : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400'
                  }`}
                >
                  規則建築 (≥ 90% Vd)
                </button>
                <button
                  type="button"
                  onClick={() => updateSpectrum({ isRegularBuilding: false })}
                  className={`rounded-lg border px-2.5 py-2 text-xs font-semibold cursor-pointer ${
                    !model.spectrumConfig.isRegularBuilding
                      ? 'border-amber-600 bg-amber-50 text-amber-800 dark:border-amber-500 dark:bg-amber-950/50 dark:text-amber-300'
                      : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400'
                  }`}
                >
                  不規則建築 (≥ 100% Vd)
                </button>
              </div>
            </div>
          </div>
        )}

        {subTab === 'options' && (
          <div className="space-y-4 text-xs">
            {/* Modes count slider */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  納入疊加振態數
                </span>
                <span className="font-mono font-bold text-blue-700 dark:text-sky-400">
                  前 {Math.min(totalModes, model.spectrumConfig.includeModesCount)} / {totalModes}{' '}
                  階（累計 {cumMassPctIncluded.toFixed(1)}%）
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={Math.max(1, totalModes)}
                step={1}
                value={Math.min(totalModes, model.spectrumConfig.includeModesCount)}
                onChange={(e) => updateSpectrum({ includeModesCount: Number(e.target.value) })}
                className="w-full accent-blue-600"
              />
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className={`h-full transition-all ${
                    cumMassPctIncluded >= 90 ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                  style={{ width: `${Math.min(100, cumMassPctIncluded)}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                台灣耐震設計規範 §3.5 規定納入疊加之振態有效質量總和須達總質量 90% 以上。
              </p>
            </div>

            {/* Primary Modal Combination */}
            <div className="space-y-1.5">
              <span className="block font-semibold text-slate-700 dark:text-slate-300">
                主顯動力組合方法（報表皆同時列出 CQC 與 SRSS 對照）
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'CQC', label: 'CQC 完全二次組合' },
                    { id: 'SRSS', label: 'SRSS 平方和開根號' },
                  ] as Array<{ id: ModalComboMethod5; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateSpectrum({ combinationMethod: opt.id })}
                    className={`rounded-lg border px-2.5 py-2 font-semibold cursor-pointer ${
                      model.spectrumConfig.combinationMethod === opt.id
                        ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-300'
                        : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Mode Normalization */}
            <div className="space-y-1.5">
              <span className="block font-semibold text-slate-700 dark:text-slate-300">
                振形向量 {'{'}φ_n{'}'} 正規化方式
              </span>
              <div className="grid grid-cols-1 gap-1.5">
                {(
                  [
                    {
                      id: 'top_one',
                      title: '頂層歸一化（φ_N,n = 1.0）',
                      desc: '結構動力學考題最常用，各層相對位移比例直觀清晰。',
                    },
                    {
                      id: 'unit_mass',
                      title: '質量正交歸一化（φ^T [M] φ = 1）',
                      desc: '有限元素軟體標準正規化，使廣義質量 M_n* = 1、Γ_n = L_n。',
                    },
                  ] as Array<{ id: ModeNormalization; title: string; desc: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateSpectrum({ normalizeMode: opt.id })}
                    className={`rounded-lg border px-3 py-2 text-left cursor-pointer ${
                      model.spectrumConfig.normalizeMode === opt.id
                        ? 'border-blue-600 bg-blue-50/70 dark:border-sky-500 dark:bg-sky-950/40'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {opt.title}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {opt.desc}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
