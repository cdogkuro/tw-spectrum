import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownToLine,
  Building2,
  FolderOpen,
  Layers,
  Link2,
  Save,
  Sliders,
  Sparkles,
  SquareStack,
  Trash2,
} from 'lucide-react';
import type {
  BuildingClass,
  FaultSelection,
  PeriodMethod,
  SavedSpectrumRecord,
  SpectrumInput,
} from '../../seismic/types/spectrum';
import {
  BUILDING_CLASSES,
  PERIOD_METHOD_LABELS,
  SOIL_TYPES,
  STRUCTURAL_SYSTEMS,
  getAvailableFaultsForDistrict,
  getCities,
  getDistricts,
  getVillages,
  lookupLocationData,
} from '../../seismic/engine/spectrumEngine';
import {
  listSpectrumRecords,
  loadSpectrumDraft,
} from '../../seismic/storage/spectrumStorage';
import { FEM3D_PRESETS, generateBuildingGrid3D } from '../data/fem3dPresets';
import type {
  DirectionalComboMethod,
  ModalComboMethod,
  Model3D,
  SavedFem3DRecord,
  UnitSystem3D,
} from '../types/fem3d';
import { Fem3DNumberInput } from './Fem3DNumberInput';
import { Fem3DMaterialsSectionsTab } from './Fem3DMaterialsSectionsTab';
import { Fem3DDiaphragmTab, Fem3DLoadsTab } from './Fem3DDiaphragmLoadsTab';
import { Fem3DGeometryEditor } from './Fem3DGeometryEditor';

interface Fem3DParameterPanelProps {
  model: Model3D;
  selectedNodeId: string | null;
  selectedElementId: string | null;
  onChangeModel: (next: Model3D) => void;
  onSelectNode: (nodeId: string | null) => void;
  onSelectElement: (elId: string | null) => void;
  savedRecords: SavedFem3DRecord[];
  onSaveRecord: (name: string) => void;
  onLoadRecord: (rec: SavedFem3DRecord) => void;
  onDeleteRecord: (id: string) => void;
  onToast?: (msg: string) => void;
}

type PanelSubTab = 'builder' | 'props' | 'diaphragm' | 'loads' | 'spectrum';

const INPUT_CLS =
  'w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40';

/** 解析不等跨/不等高逗號分隔字串，如 "6, 8, 6" -> [6, 8, 6] */
function parseSpanArray(text: string, fallback: number[], minVal: number, maxVal: number): number[] {
  const nums = text
    .split(/[\s,，;；]+/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n >= minVal && n <= maxVal);
  return nums.length > 0 ? nums.slice(0, 8) : fallback;
}

export const Fem3DParameterPanel: React.FC<Fem3DParameterPanelProps> = ({
  model,
  selectedNodeId,
  selectedElementId,
  onChangeModel,
  onSelectNode,
  onSelectElement,
  savedRecords,
  onSaveRecord,
  onLoadRecord,
  onDeleteRecord,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<PanelSubTab>('builder');
  const [builderSubMode, setBuilderSubMode] = useState<'parametric' | 'editor'>('parametric');
  const [saveName, setSaveName] = useState('');
  const [showSavedDrawer, setShowSavedDrawer] = useState(false);

  // Module 01 sync state (draft + saved Module 01 projects)
  const [mod01Records, setMod01Records] = useState<SavedSpectrumRecord[]>([]);
  const [selectedMod01Id, setSelectedMod01Id] = useState<string>('__draft__');

  useEffect(() => {
    listSpectrumRecords().then(setMod01Records).catch(() => {});
  }, []);

  // Parametric building generator state (supports non-uniform spans & story heights!)
  const [xSpansText, setXSpansText] = useState('6, 6');
  const [ySpansText, setYSpansText] = useState('5, 5');
  const [storyHeightsText, setStoryHeightsText] = useState('3.6, 3.4, 3.4');
  const [genSystem, setGenSystem] = useState<'rc' | 'steel'>('rc');
  const [genBrace, setGenBrace] = useState<'none' | 'eccentric_west_north' | 'symmetric_perimeter'>(
    'none'
  );
  const [genSetback, setGenSetback] = useState(false);
  const [genRigidDiaphragm, setGenRigidDiaphragm] = useState(true);
  const [genFloorLoad, setGenFloorLoad] = useState(6.8);

  const spec = model.spectrumConfig;

  const cities = useMemo(() => getCities(), []);
  const isCustomZone = spec.city === '自訂';
  const districts = useMemo(
    () => (isCustomZone ? [] : getDistricts(spec.city)),
    [isCustomZone, spec.city]
  );
  const villages = useMemo(
    () => (isCustomZone ? [] : getVillages(spec.city, spec.district)),
    [isCustomZone, spec.city, spec.district]
  );
  const locData = useMemo(
    () => (isCustomZone ? null : lookupLocationData(spec.city, spec.district, spec.village)),
    [isCustomZone, spec.city, spec.district, spec.village]
  );
  const isTaipei = Array.isArray(locData) && locData[0] === 'Taipei';
  const taipeiSubzone = isTaipei ? (locData[1] as 1 | 2 | 3) : null;

  const availableFaults = useMemo(
    () =>
      isCustomZone || isTaipei
        ? []
        : getAvailableFaultsForDistrict(spec.city, spec.district),
    [isCustomZone, isTaipei, spec.city, spec.district]
  );

  const resolvedFaultSelections: FaultSelection[] = useMemo(() => {
    const existing = spec.faultSelections ?? [];
    return availableFaults.map((faultName) => {
      const found = existing.find((f) => f.faultName === faultName);
      return found ?? { faultName, distanceKm: 5, enabled: true };
    });
  }, [availableFaults, spec.faultSelections]);

  const updateSpec = (patch: Partial<Model3D['spectrumConfig']>) => {
    onChangeModel({
      ...model,
      spectrumConfig: {
        ...model.spectrumConfig,
        ...patch,
      },
    });
  };

  const applyModule01Input = (input: SpectrumInput, label: string) => {
    updateSpec({
      city: input.city,
      district: input.district,
      village: input.village,
      soilType: input.soilType,
      customSsD: input.customSsD,
      customS1D: input.customS1D,
      customSsM: input.customSsM,
      customS1M: input.customS1M,
      nearFaultEnabled: input.nearFaultEnabled,
      faultSelections: input.faultSelections.map((f) => ({ ...f })),
      buildingClass: input.buildingClass,
      structuralSystemId: input.structuralSystemId,
      customR: input.customR,
      periodMethod: input.periodMethod,
      customPeriod: input.customPeriod,
      alphaY: input.alphaY,
      dampingRatioPct: input.dampingRatio,
      sourceLabel: label,
    });
  };

  const handleSyncFromModule01 = () => {
    if (selectedMod01Id === '__draft__') {
      const draft = loadSpectrumDraft();
      if (!draft?.input) {
        onToast?.('01 號模組尚無暫存草稿，請先開啟 01 號模組或選擇已儲存專案');
        return;
      }
      const label = draft.activeRecordName || '01 號模組目前設定';
      applyModule01Input(draft.input, label);
      onToast?.(
        `已同步 01 號模組完整反應譜參數（${
          draft.input.city === '自訂' ? '自訂震區' : `${draft.input.city}${draft.input.district}`
        }）`
      );
      return;
    }
    const target = mod01Records.find((r) => r.id === selectedMod01Id);
    if (!target) {
      onToast?.('找不到所選之 01 號模組專案');
      return;
    }
    applyModule01Input(target.input, target.name);
    onToast?.(`已從 01 號模組專案「${target.name}」同步完整反應譜參數`);
  };

  const handleGenerateCustomGrid = () => {
    const xSpans = parseSpanArray(xSpansText, [6, 6], 1.5, 25);
    const ySpans = parseSpanArray(ySpansText, [5, 5], 1.5, 25);
    const storyHeights = parseSpanArray(storyHeightsText, [3.6, 3.4, 3.4], 2.0, 12);

    const next = generateBuildingGrid3D({
      title: `${storyHeights.length} 層 ${xSpans.length}×${ySpans.length} 跨 ${
        genSystem === 'steel' ? '鋼構' : 'RC'
      } 建築`,
      description: `參數化產生：X=[${xSpans.join(', ')}]m · Y=[${ySpans.join(', ')}]m · H=[${storyHeights.join(', ')}]m${
        genRigidDiaphragm ? ' · 剛性橫隔版' : ''
      }`,
      xSpans,
      ySpans,
      storyHeights,
      systemType: genSystem,
      bracePattern: genBrace,
      topSetback: genSetback,
      enableRigidDiaphragm: genRigidDiaphragm,
      floorLoadKNm2: genFloorLoad,
      spectrumOverrides: {
        ...model.spectrumConfig,
        structuralSystemId: genSystem === 'steel' ? 'mf_1_1' : 'mf_1_2',
        isIrregularBuilding: genBrace === 'eccentric_west_north' || genSetback,
        floorLoadKNm2: genFloorLoad,
      },
    });
    next.unitSystem = model.unitSystem;
    onChangeModel(next);
    onSelectElement(null);
    onSelectNode(null);
  };

  const handleApplyPreset = (presetId: string) => {
    const found = FEM3D_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    const built = found.build();
    built.unitSystem = model.unitSystem;
    onChangeModel(built);
    onSelectElement(null);
    onSelectNode(null);
  };

  const handleSaveClick = () => {
    const trimmed = saveName.trim() || model.title || '未命名 3D 結構模型';
    onSaveRecord(trimmed);
    setSaveName('');
    setShowSavedDrawer(true);
  };

  const activeRigidCount = (model.diaphragms ?? []).filter((d) => d.type === 'rigid').length;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs flex flex-col overflow-hidden">
      {/* Header + Unit Switch + Archive Drawer Toggle */}
      <div className="px-3.5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/60">
        <div className="min-w-0">
          <div className="text-[11px] font-mono uppercase tracking-wider text-blue-600 dark:text-sky-400 font-bold">
            MIDAS / ETABS 前處理器
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
            {model.title}
          </h3>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[11px]">
            {(['kN-m', 'tf-m'] as UnitSystem3D[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => onChangeModel({ ...model, unitSystem: u })}
                className={`px-2 py-0.5 rounded-md font-mono font-semibold cursor-pointer ${
                  model.unitSystem === u
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowSavedDrawer((v) => !v)}
            title="已儲存模型紀錄"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-medium cursor-pointer ${
              showSavedDrawer
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-sky-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>{savedRecords.length}</span>
          </button>
        </div>
      </div>

      {/* Saved Models Drawer */}
      {showSavedDrawer && (
        <div className="px-3.5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/80 space-y-2.5">
          <div className="flex gap-1.5">
            <input
              type="text"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="輸入專案名稱以儲存..."
              className={INPUT_CLS}
            />
            <button
              type="button"
              onClick={handleSaveClick}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              儲存
            </button>
          </div>
          {savedRecords.length === 0 ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              尚未儲存任何 3D 結構分析模型。
            </p>
          ) : (
            <div className="max-h-36 overflow-y-auto space-y-1.5">
              {savedRecords.map((rec) => (
                <div
                  key={rec.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => onLoadRecord(rec)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {rec.name}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                      T1={rec.summary.t1Sec.toFixed(3)}s · {rec.summary.locationLabel} ·{' '}
                      {rec.summary.nodeCount}N/{rec.summary.elementCount}E
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteRecord(rec.id)}
                    className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                    title="刪除紀錄"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 5 Sub-Tabs: 建模 | 材料斷面 | 橫隔版 | 載重 | 反應譜 */}
      <div className="grid grid-cols-5 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold">
        {(
          [
            { id: 'builder', label: '建模', icon: Building2 },
            { id: 'props', label: '材斷', icon: Layers },
            {
              id: 'diaphragm',
              label: activeRigidCount > 0 ? `隔版${activeRigidCount}` : '橫隔版',
              icon: SquareStack,
            },
            {
              id: 'loads',
              label: model.nodalLoads.length > 0 ? `載重${model.nodalLoads.length}` : '載重',
              icon: ArrowDownToLine,
            },
            { id: 'spectrum', label: '反應譜', icon: Activity },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`py-2.5 px-1 inline-flex flex-col sm:flex-row items-center justify-center gap-1 border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-blue-600 text-blue-700 dark:text-sky-400 bg-blue-50/40 dark:bg-sky-950/20'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="p-3.5 space-y-4 overflow-y-auto max-h-[680px]">
        {/* === TAB 1: FLEXIBLE MODELING (Presets + Non-uniform Parametric + Node/Element Editor) === */}
        {subTab === 'builder' && (
          <>
            <div className="grid grid-cols-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setBuilderSubMode('parametric')}
                className={`py-1.5 rounded-md font-semibold cursor-pointer ${
                  builderSubMode === 'parametric'
                    ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-sky-400 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                範本 / 不等跨產生器
              </button>
              <button
                type="button"
                onClick={() => setBuilderSubMode('editor')}
                className={`py-1.5 rounded-md font-semibold cursor-pointer ${
                  builderSubMode === 'editor'
                    ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-sky-400 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                手動編輯節點 / 桿件
              </button>
            </div>

            {builderSubMode === 'parametric' ? (
              <>
                {/* Built-in Structural Presets */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-blue-500" />
                    內建經典 3D 結構範例
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {FEM3D_PRESETS.map((p) => {
                      const isCurrent = model.title === p.name;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleApplyPreset(p.id)}
                          className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                            isCurrent
                              ? 'border-blue-500 bg-blue-50/70 dark:bg-sky-950/40'
                              : 'border-slate-200 dark:border-slate-800 hover:border-blue-300 dark:hover:border-sky-700 bg-slate-50/50 dark:bg-slate-950/50'
                          }`}
                        >
                          <div className="text-xs font-bold text-slate-900 dark:text-white">
                            {p.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                            {p.subtitle}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Non-Uniform Parametric Building Generator */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      自訂不等跨 / 不等高構架產生器
                    </span>
                    <span className="text-[10px] text-slate-400">逗號分隔 (m)</span>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-[11px] text-slate-600 dark:text-slate-300">
                      X 向各跨跨距 (m，例：6, 8, 6)
                      <input
                        type="text"
                        value={xSpansText}
                        onChange={(e) => setXSpansText(e.target.value)}
                        placeholder="6, 8, 6"
                        className={`mt-0.5 font-mono ${INPUT_CLS}`}
                      />
                    </label>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-300">
                      Y 向各跨跨距 (m，例：5, 6.5)
                      <input
                        type="text"
                        value={ySpansText}
                        onChange={(e) => setYSpansText(e.target.value)}
                        placeholder="5, 5"
                        className={`mt-0.5 font-mono ${INPUT_CLS}`}
                      />
                    </label>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-300">
                      1F 至頂層各層高度 (m，例：4.2, 3.5, 3.5)
                      <input
                        type="text"
                        value={storyHeightsText}
                        onChange={(e) => setStoryHeightsText(e.target.value)}
                        placeholder="3.6, 3.4, 3.4"
                        className={`mt-0.5 font-mono ${INPUT_CLS}`}
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] text-slate-600 dark:text-slate-300">
                      樓板面載重 (kN/m²)
                      <Fem3DNumberInput
                        value={genFloorLoad}
                        min={0}
                        max={40}
                        decimals={1}
                        onChange={setGenFloorLoad}
                        className={`mt-0.5 font-mono ${INPUT_CLS}`}
                      />
                    </label>
                    <label className="text-[11px] text-slate-600 dark:text-slate-300">
                      結構材料系統
                      <select
                        value={genSystem}
                        onChange={(e) => setGenSystem(e.target.value as 'rc' | 'steel')}
                        className={`mt-0.5 ${INPUT_CLS}`}
                      >
                        <option value="rc">RC 鋼筋混凝土</option>
                        <option value="steel">鋼結構 (BOX + H)</option>
                      </select>
                    </label>
                  </div>

                  <label className="block text-[11px] text-slate-600 dark:text-slate-300">
                    斜撐配置
                    <select
                      value={genBrace}
                      onChange={(e) =>
                        setGenBrace(
                          e.target.value as 'none' | 'eccentric_west_north' | 'symmetric_perimeter'
                        )
                      }
                      className={`mt-0.5 ${INPUT_CLS}`}
                    >
                      <option value="none">純抗彎矩構架（無斜撐）</option>
                      <option value="symmetric_perimeter">周邊對稱同心斜撐</option>
                      <option value="eccentric_west_north">西＋北側偏心斜撐（平扭耦合）</option>
                    </select>
                  </label>

                  <div className="space-y-1.5">
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={genRigidDiaphragm}
                        onChange={(e) => setGenRigidDiaphragm(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      自動為所有樓層啟用剛性橫隔版 (Rigid Diaphragm)
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={genSetback}
                        onChange={(e) => setGenSetback(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      頂部兩層立面退縮（縮減最右一跨）
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={handleGenerateCustomGrid}
                    className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                  >
                    立即生成 3D 結構並執行反應譜分析
                  </button>
                </div>
              </>
            ) : (
              <Fem3DGeometryEditor
                model={model}
                selectedNodeId={selectedNodeId}
                selectedElementId={selectedElementId}
                onChangeModel={onChangeModel}
                onSelectNode={onSelectNode}
                onSelectElement={onSelectElement}
              />
            )}
          </>
        )}

        {/* === TAB 2: MATERIALS & SECTIONS === */}
        {subTab === 'props' && (
          <Fem3DMaterialsSectionsTab model={model} onChangeModel={onChangeModel} />
        )}

        {/* === TAB 3: RIGID DIAPHRAGMS === */}
        {subTab === 'diaphragm' && (
          <Fem3DDiaphragmTab model={model} onChangeModel={onChangeModel} />
        )}

        {/* === TAB 4: LOADS & MASS SOURCE === */}
        {subTab === 'loads' && (
          <Fem3DLoadsTab
            model={model}
            selectedNodeId={selectedNodeId}
            selectedElementId={selectedElementId}
            onChangeModel={onChangeModel}
            onSelectNode={onSelectNode}
            onSelectElement={onSelectElement}
          />
        )}

        {/* === TAB 5: TAIWAN RESPONSE SPECTRUM CONFIG (100% MODULE 01 ENGINE & PARAMS) === */}
        {subTab === 'spectrum' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Sliders className="h-3.5 w-3.5 text-blue-500" />
                直連模組 01 台灣設計反應譜引擎
              </div>
              {spec.sourceLabel && (
                <span className="truncate max-w-[140px] rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:bg-sky-950/60 dark:text-sky-300">
                  來源：{spec.sourceLabel}
                </span>
              )}
            </div>

            {/* 1-Click Sync from Module 01 */}
            <div className="rounded-lg border border-blue-200/80 bg-blue-50/50 p-2.5 space-y-2 dark:border-sky-800/70 dark:bg-sky-950/25">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-blue-900 dark:text-sky-200">
                <Link2 className="h-3.5 w-3.5 shrink-0" />
                一鍵同步模組 01 反應譜設定
              </div>
              <div className="flex items-center gap-1.5">
                <select
                  value={selectedMod01Id}
                  onChange={(e) => setSelectedMod01Id(e.target.value)}
                  className={`flex-1 min-w-0 ${INPUT_CLS}`}
                >
                  <option value="__draft__">01 號模組目前草稿</option>
                  {mod01Records.map((rec) => (
                    <option key={rec.id} value={rec.id}>
                      {rec.name}（{rec.summary.locationLabel}）
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleSyncFromModule01}
                  className="shrink-0 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
                >
                  同步帶入
                </button>
              </div>
            </div>

            {/* Location Selection (including Custom Zone) */}
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] text-slate-600 dark:text-slate-300">
                縣市 / 震區來源
                <select
                  value={spec.city}
                  onChange={(e) => {
                    const nextCity = e.target.value;
                    if (nextCity === '自訂') {
                      updateSpec({
                        city: '自訂',
                        district: '',
                        village: '',
                        nearFaultEnabled: false,
                        faultSelections: [],
                        sourceLabel: undefined,
                      });
                      return;
                    }
                    const nextDists = getDistricts(nextCity);
                    const nextDist = nextDists[0] ?? '';
                    const nextVills = getVillages(nextCity, nextDist);
                    const nextFaults = getAvailableFaultsForDistrict(nextCity, nextDist);
                    updateSpec({
                      city: nextCity,
                      district: nextDist,
                      village: nextVills[0] ?? '',
                      nearFaultEnabled: false,
                      faultSelections: nextFaults.map((faultName) => ({
                        faultName,
                        distanceKm: 5,
                        enabled: true,
                      })),
                      sourceLabel: undefined,
                    });
                  }}
                  className={`mt-0.5 ${INPUT_CLS}`}
                >
                  {cities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  <option value="自訂">自訂震區參數（手動輸入）</option>
                </select>
              </label>

              {!isCustomZone ? (
                <label className="text-[11px] text-slate-600 dark:text-slate-300">
                  鄉鎮市區
                  <select
                    value={spec.district}
                    onChange={(e) => {
                      const nextDist = e.target.value;
                      const nextVills = getVillages(spec.city, nextDist);
                      const nextFaults = getAvailableFaultsForDistrict(spec.city, nextDist);
                      updateSpec({
                        district: nextDist,
                        village: nextVills[0] ?? '',
                        nearFaultEnabled: false,
                        faultSelections: nextFaults.map((faultName) => ({
                          faultName,
                          distanceKm: 5,
                          enabled: true,
                        })),
                        sourceLabel: undefined,
                      });
                    }}
                    className={`mt-0.5 ${INPUT_CLS}`}
                  >
                    {districts.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <div className="flex items-end pb-1.5 text-[11px] font-medium text-blue-700 dark:text-sky-400">
                  自訂 SsD / S1D / SsM / S1M
                </div>
              )}
            </div>

            {!isCustomZone && villages.length > 0 && (
              <label className="block text-[11px] text-slate-600 dark:text-slate-300">
                村里（微分區）
                <select
                  value={spec.village}
                  onChange={(e) => updateSpec({ village: e.target.value, sourceLabel: undefined })}
                  className={`mt-0.5 ${INPUT_CLS}`}
                >
                  {villages.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {/* Custom Zone SsD / S1D / SsM / S1M */}
            {isCustomZone && (
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-700 dark:bg-slate-800/40">
                <label className="text-[11px] text-slate-600 dark:text-slate-300">
                  設計短週期 SsD
                  <Fem3DNumberInput
                    value={spec.customSsD ?? 0.7}
                    min={0.05}
                    max={2.0}
                    decimals={2}
                    onChange={(v) => updateSpec({ customSsD: v })}
                    className={`mt-0.5 font-mono ${INPUT_CLS}`}
                  />
                </label>
                <label className="text-[11px] text-slate-600 dark:text-slate-300">
                  設計一秒週期 S1D
                  <Fem3DNumberInput
                    value={spec.customS1D ?? 0.4}
                    min={0.05}
                    max={1.5}
                    decimals={2}
                    onChange={(v) => updateSpec({ customS1D: v })}
                    className={`mt-0.5 font-mono ${INPUT_CLS}`}
                  />
                </label>
                <label className="text-[11px] text-slate-600 dark:text-slate-300">
                  最大考量 SsM
                  <Fem3DNumberInput
                    value={spec.customSsM ?? 0.9}
                    min={0.05}
                    max={2.5}
                    decimals={2}
                    onChange={(v) => updateSpec({ customSsM: v })}
                    className={`mt-0.5 font-mono ${INPUT_CLS}`}
                  />
                </label>
                <label className="text-[11px] text-slate-600 dark:text-slate-300">
                  最大考量 S1M
                  <Fem3DNumberInput
                    value={spec.customS1M ?? 0.5}
                    min={0.05}
                    max={2.0}
                    decimals={2}
                    onChange={(v) => updateSpec({ customS1M: v })}
                    className={`mt-0.5 font-mono ${INPUT_CLS}`}
                  />
                </label>
              </div>
            )}

            {/* Soil Type (or Taipei Basin Subzone badge) + Building Class I */}
            <div className="grid grid-cols-2 gap-2">
              {!isTaipei ? (
                <label className="text-[11px] text-slate-600 dark:text-slate-300">
                  地盤分類
                  <select
                    value={spec.soilType}
                    onChange={(e) =>
                      updateSpec({
                        soilType: Number(e.target.value) as 1 | 2 | 3,
                        sourceLabel: undefined,
                      })
                    }
                    className={`mt-0.5 ${INPUT_CLS}`}
                  >
                    {([1, 2, 3] as const).map((st) => (
                      <option key={st} value={st}>
                        {SOIL_TYPES[st]}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-2.5 py-1.5 text-[11px] text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300 flex flex-col justify-center">
                  <span className="font-bold">
                    台北{taipeiSubzone === 1 ? '一' : taipeiSubzone === 2 ? '二' : '三'}區
                  </span>
                  <span className="text-[10px] opacity-80">依表 2-6(c) 自動決定</span>
                </div>
              )}

              <label className="text-[11px] text-slate-600 dark:text-slate-300">
                用途係數 I
                <select
                  value={spec.buildingClass}
                  onChange={(e) =>
                    updateSpec({
                      buildingClass: e.target.value as BuildingClass,
                      sourceLabel: undefined,
                    })
                  }
                  className={`mt-0.5 ${INPUT_CLS}`}
                >
                  {BUILDING_CLASSES.map((bc) => (
                    <option key={bc.value} value={bc.value}>
                      {bc.value}（I = {bc.factor}）
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Near-Fault Active Faults (Module 01 Database) */}
            {!isTaipei && !isCustomZone && availableFaults.length > 0 && (
              <div className="rounded-lg border border-amber-200/80 bg-amber-50/50 p-2.5 space-y-2 dark:border-amber-800/60 dark:bg-amber-950/20">
                <label className="flex items-center justify-between gap-2 text-[11px] font-semibold text-amber-900 dark:text-amber-300 cursor-pointer">
                  <span>近斷層效應調整（偵測到 {availableFaults.length} 條斷層）</span>
                  <input
                    type="checkbox"
                    checked={Boolean(spec.nearFaultEnabled)}
                    onChange={(e) =>
                      updateSpec({
                        nearFaultEnabled: e.target.checked,
                        faultSelections: resolvedFaultSelections,
                      })
                    }
                    className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                  />
                </label>

                {spec.nearFaultEnabled && (
                  <div className="space-y-1.5 pt-1 border-t border-amber-200/70 dark:border-amber-800/50">
                    {resolvedFaultSelections.map((fault) => (
                      <div
                        key={fault.faultName}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <label className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 cursor-pointer min-w-0">
                          <input
                            type="checkbox"
                            checked={fault.enabled}
                            onChange={(e) => {
                              const next = resolvedFaultSelections.map((f) =>
                                f.faultName === fault.faultName
                                  ? { ...f, enabled: e.target.checked }
                                  : f
                              );
                              updateSpec({ faultSelections: next });
                            }}
                            className="rounded border-slate-300 text-blue-600"
                          />
                          <span className="truncate">{fault.faultName}</span>
                        </label>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[10px] text-slate-500">r =</span>
                          <Fem3DNumberInput
                            value={fault.distanceKm}
                            min={0}
                            max={50}
                            decimals={1}
                            onChange={(v) => {
                              const next = resolvedFaultSelections.map((f) =>
                                f.faultName === fault.faultName ? { ...f, distanceKm: v } : f
                              );
                              updateSpec({ faultSelections: next });
                            }}
                            className="w-16 px-1.5 py-0.5 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-right"
                          />
                          <span className="text-[10px] text-slate-500">km</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Structural System R (including Custom R) */}
            <label className="block text-[11px] text-slate-600 dark:text-slate-300">
              耐震結構系統（規範表 1-3，決定韌性容量 R）
              <select
                value={spec.structuralSystemId}
                onChange={(e) =>
                  updateSpec({ structuralSystemId: e.target.value, sourceLabel: undefined })
                }
                className={`mt-0.5 ${INPUT_CLS}`}
              >
                {STRUCTURAL_SYSTEMS.map((sys) => (
                  <option key={sys.id} value={sys.id}>
                    {sys.id === 'custom'
                      ? `${sys.category}｜${sys.label}`
                      : `${sys.category}｜${sys.label}（R=${sys.R}）`}
                  </option>
                ))}
              </select>
            </label>

            {spec.structuralSystemId === 'custom' && (
              <label className="block text-[11px] text-slate-600 dark:text-slate-300">
                自訂韌性容量 R
                <Fem3DNumberInput
                  value={spec.customR ?? 4.8}
                  min={1.0}
                  max={8.0}
                  decimals={2}
                  onChange={(v) => updateSpec({ customR: v })}
                  className={`mt-0.5 font-mono ${INPUT_CLS}`}
                />
              </label>
            )}

            {/* Period Method (Module 01 Formulas 2-7 / 2-8 / 2-9) */}
            <label className="block text-[11px] text-slate-600 dark:text-slate-300">
              經驗週期公式（用於 1.4 Ta 上限與靜力基準 V）
              <select
                value={spec.periodMethod ?? 'concrete'}
                onChange={(e) =>
                  updateSpec({
                    periodMethod: e.target.value as PeriodMethod,
                    sourceLabel: undefined,
                  })
                }
                className={`mt-0.5 ${INPUT_CLS}`}
              >
                {(Object.keys(PERIOD_METHOD_LABELS) as PeriodMethod[]).map((pm) => (
                  <option key={pm} value={pm}>
                    {PERIOD_METHOD_LABELS[pm]}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="text-[11px] text-slate-600 dark:text-slate-300">
                阻尼比 ξ (%)
                <Fem3DNumberInput
                  value={spec.dampingRatioPct}
                  min={0.5}
                  max={60}
                  decimals={1}
                  onChange={(v) => updateSpec({ dampingRatioPct: v })}
                  className={`mt-0.5 font-mono ${INPUT_CLS}`}
                />
              </label>
              <label className="text-[11px] text-slate-600 dark:text-slate-300">
                起始降伏 αy
                <Fem3DNumberInput
                  value={spec.alphaY}
                  min={0.5}
                  max={3}
                  decimals={2}
                  onChange={(v) => updateSpec({ alphaY: v })}
                  className={`mt-0.5 font-mono ${INPUT_CLS}`}
                />
              </label>
              <label className="text-[11px] text-slate-600 dark:text-slate-300">
                提取模態數
                <Fem3DNumberInput
                  value={spec.numModes}
                  min={3}
                  max={36}
                  integer
                  onChange={(v) => updateSpec({ numModes: v })}
                  className={`mt-0.5 font-mono ${INPUT_CLS}`}
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <label className="text-[11px] text-slate-600 dark:text-slate-300">
                振態組合法
                <select
                  value={spec.modalCombination}
                  onChange={(e) =>
                    updateSpec({ modalCombination: e.target.value as ModalComboMethod })
                  }
                  className={`mt-0.5 ${INPUT_CLS}`}
                >
                  <option value="CQC">CQC（考慮密頻平扭耦合）</option>
                  <option value="SRSS">SRSS（平方和開根號）</option>
                </select>
              </label>

              <label className="text-[11px] text-slate-600 dark:text-slate-300">
                雙向地震組合
                <select
                  value={spec.directionalCombo}
                  onChange={(e) =>
                    updateSpec({ directionalCombo: e.target.value as DirectionalComboMethod })
                  }
                  className={`mt-0.5 ${INPUT_CLS}`}
                >
                  <option value="100_30">100% + 30%（規範標準）</option>
                  <option value="SRSS_XY">SRSS (√Ex²+Ey²)</option>
                </select>
              </label>
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={spec.enableCodeBaseShearScaling}
                  onChange={(e) => updateSpec({ enableCodeBaseShearScaling: e.target.checked })}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                啟用台灣規範 §3.3 動力基底剪力下限標定（對照模組 01 三水準 max(V, V*, Vm)）
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={spec.isIrregularBuilding}
                  onChange={(e) => updateSpec({ isIrregularBuilding: e.target.checked })}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                不規則建築（下限 100% V；規則建築 90% V）
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
