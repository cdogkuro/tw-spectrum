import React, { useMemo, useState } from 'react';
import { Building2, Sliders, Activity, Layers } from 'lucide-react';
import {
  BUILDING_CLASSES,
  SOIL_TYPES,
  STRUCTURAL_SYSTEMS,
  getCities,
  getDistricts,
  getVillages,
} from '../../seismic/engine/spectrumEngine';
import type { BuildingClass } from '../../seismic/types/spectrum';
import { FEM3D_PRESETS, generateBuildingGrid3D } from '../data/fem3dPresets';
import type {
  DirectionalComboMethod,
  ModalComboMethod,
  Model3D,
  Section3D,
  SeismicSpectrumConfig3D,
  UnitSystem3D,
} from '../types/fem3d';

interface Fem3DParameterPanelProps {
  model: Model3D;
  onChangeModel: (updater: (prev: Model3D) => Model3D) => void;
  onLoadPreset: (presetModel: Model3D, presetName: string) => void;
}

type PanelSubTab = 'builder' | 'spectrum' | 'sections';

export const Fem3DParameterPanel: React.FC<Fem3DParameterPanelProps> = ({
  model,
  onChangeModel,
  onLoadPreset,
}) => {
  const [subTab, setSubTab] = useState<PanelSubTab>('builder');
  const [selectedPresetId, setSelectedPresetId] = useState<string>(FEM3D_PRESETS[0].id);

  // Parametric building generator controls
  const [baysX, setBaysX] = useState(2);
  const [spanX, setSpanX] = useState(6.0);
  const [baysY, setBaysY] = useState(2);
  const [spanY, setSpanY] = useState(5.0);
  const [stories, setStories] = useState(3);
  const [storyH, setStoryH] = useState(3.5);
  const [sysType, setSysType] = useState<'rc' | 'steel'>('rc');
  const [bracePattern, setBracePattern] = useState<
    'none' | 'eccentric_west_north' | 'symmetric_perimeter'
  >('none');
  const [topSetback, setTopSetback] = useState(false);

  const cities = useMemo(() => getCities(), []);
  const districts = useMemo(
    () => getDistricts(model.spectrumConfig.city),
    [model.spectrumConfig.city]
  );
  const villages = useMemo(
    () => getVillages(model.spectrumConfig.city, model.spectrumConfig.district),
    [model.spectrumConfig.city, model.spectrumConfig.district]
  );

  const updateSpectrum = <K extends keyof SeismicSpectrumConfig3D>(
    key: K,
    val: SeismicSpectrumConfig3D[K]
  ) => {
    onChangeModel((prev) => ({
      ...prev,
      spectrumConfig: { ...prev.spectrumConfig, [key]: val },
    }));
  };

  const handleCityChange = (city: string) => {
    const nextDistricts = getDistricts(city);
    const district = nextDistricts[0] ?? '';
    const nextVillages = getVillages(city, district);
    const village = nextVillages[0] ?? '';
    onChangeModel((prev) => ({
      ...prev,
      spectrumConfig: { ...prev.spectrumConfig, city, district, village },
    }));
  };

  const handleDistrictChange = (district: string) => {
    const nextVillages = getVillages(model.spectrumConfig.city, district);
    const village = nextVillages[0] ?? '';
    onChangeModel((prev) => ({
      ...prev,
      spectrumConfig: { ...prev.spectrumConfig, district, village },
    }));
  };

  const handleGenerateBuilding = () => {
    const built = generateBuildingGrid3D({
      title: `${stories} 層 ${baysX}×${baysY} 跨 ${sysType === 'steel' ? '鋼構' : 'RC'} 空間構架`,
      description: `參數化建模：X=${baysX}×${spanX}m, Y=${baysY}×${spanY}m, ${stories}層×${storyH}m`,
      xSpans: Array.from({ length: baysX }, () => spanX),
      ySpans: Array.from({ length: baysY }, () => spanY),
      storyHeights: Array.from({ length: stories }, () => storyH),
      systemType: sysType,
      bracePattern,
      topSetback,
      floorLoadKNm2: model.spectrumConfig.floorLoadKNm2,
      spectrumOverrides: {
        ...model.spectrumConfig,
        structuralSystemId: sysType === 'steel' ? 'mf_1_1' : 'mf_1_2',
        isIrregularBuilding: bracePattern === 'eccentric_west_north' || topSetback,
      },
    });
    built.unitSystem = model.unitSystem;
    onLoadPreset(built, built.title);
  };

  const handleUpdateSection = (secId: string, field: keyof Section3D, value: number) => {
    onChangeModel((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === secId ? { ...s, [field]: value } : s)),
    }));
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      {/* Sub-tab header */}
      <div className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
        {(
          [
            { id: 'builder', label: '快速建模', Icon: Building2 },
            { id: 'spectrum', label: '台灣反應譜', Icon: Activity },
            { id: 'sections', label: '斷面與質量', Icon: Layers },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              subTab === id
                ? 'border-blue-600 text-blue-700 bg-white dark:bg-slate-900 dark:border-sky-400 dark:text-sky-300'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="p-4 space-y-4">
        {/* Global Unit Switch */}
        <div className="flex items-center justify-between text-xs pb-2.5 border-b border-slate-100 dark:border-slate-800">
          <span className="font-semibold text-slate-600 dark:text-slate-300">顯示單位制</span>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5">
            {(['kN-m', 'tf-m'] as UnitSystem3D[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => onChangeModel((p) => ({ ...p, unitSystem: u }))}
                className={`px-2.5 py-1 text-[11px] font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                  model.unitSystem === u
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
        </div>

        {subTab === 'builder' && (
          <div className="space-y-4">
            {/* Built-in Presets */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold tracking-wider uppercase text-slate-400">
                內建 3D 結構範例
              </div>
              <div className="space-y-1.5">
                {FEM3D_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedPresetId(p.id);
                      const built = p.build();
                      built.unitSystem = model.unitSystem;
                      onLoadPreset(built, p.name);
                    }}
                    className={`w-full text-left rounded-lg border p-2.5 transition-colors cursor-pointer ${
                      selectedPresetId === p.id
                        ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/25 dark:border-sky-500'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      {p.name}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      {p.subtitle}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Parametric 3D Building Grid Generator */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold tracking-wider uppercase text-slate-400">
                  參數化 3D 建築產生器
                </span>
                <Sliders className="h-3.5 w-3.5 text-slate-400" />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    X 向跨數 (1–4)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={4}
                    value={baysX}
                    onChange={(e) => setBaysX(Math.max(1, Math.min(4, Number(e.target.value) || 1)))}
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    X 跨距 (m)
                  </label>
                  <input
                    type="number"
                    min={2.5}
                    max={12}
                    step={0.5}
                    value={spanX}
                    onChange={(e) => setSpanX(Math.max(2, Number(e.target.value) || 5))}
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Y 向跨數 (1–4)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={4}
                    value={baysY}
                    onChange={(e) => setBaysY(Math.max(1, Math.min(4, Number(e.target.value) || 1)))}
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Y 跨距 (m)
                  </label>
                  <input
                    type="number"
                    min={2.5}
                    max={12}
                    step={0.5}
                    value={spanY}
                    onChange={(e) => setSpanY(Math.max(2, Number(e.target.value) || 5))}
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    地上層數 (1–7)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={7}
                    value={stories}
                    onChange={(e) =>
                      setStories(Math.max(1, Math.min(7, Number(e.target.value) || 1)))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    標準層高 (m)
                  </label>
                  <input
                    type="number"
                    min={2.4}
                    max={6}
                    step={0.2}
                    value={storyH}
                    onChange={(e) => setStoryH(Math.max(2.4, Number(e.target.value) || 3.5))}
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    構造材料
                  </label>
                  <select
                    value={sysType}
                    onChange={(e) => setSysType(e.target.value as 'rc' | 'steel')}
                    className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    <option value="rc">RC 鋼筋混凝土</option>
                    <option value="steel">鋼構造 (BOX+H)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    斜撐佈置
                  </label>
                  <select
                    value={bracePattern}
                    onChange={(e) =>
                      setBracePattern(
                        e.target.value as 'none' | 'eccentric_west_north' | 'symmetric_perimeter'
                      )
                    }
                    className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    <option value="none">純抗彎矩構架</option>
                    <option value="symmetric_perimeter">對稱周邊斜撐</option>
                    <option value="eccentric_west_north">偏心斜撐（扭轉耦合）</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={topSetback}
                  onChange={(e) => setTopSetback(e.target.checked)}
                  className="rounded border-slate-300 accent-blue-600"
                />
                頂部兩層立面退縮（需 X 跨數 ≥ 2、層數 ≥ 4）
              </label>

              <button
                type="button"
                onClick={handleGenerateBuilding}
                className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                立即生成 3D 結構並求解
              </button>
            </div>
          </div>
        )}

        {subTab === 'spectrum' && (
          <div className="space-y-3">
            <div className="text-[11px] font-bold tracking-wider uppercase text-slate-400">
              台灣耐震規範工址參數（同步模組 01）
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  縣市 / 盆地
                </label>
                <select
                  value={model.spectrumConfig.city}
                  onChange={(e) => handleCityChange(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {cities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  鄉鎮市區
                </label>
                <select
                  value={model.spectrumConfig.district}
                  onChange={(e) => handleDistrictChange(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {districts.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {villages.length > 0 && (
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  村里微分區
                </label>
                <select
                  value={model.spectrumConfig.village}
                  onChange={(e) => updateSpectrum('village', e.target.value)}
                  className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {villages.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  地盤分類
                </label>
                <select
                  value={model.spectrumConfig.soilType}
                  onChange={(e) =>
                    updateSpectrum('soilType', Number(e.target.value) as 1 | 2 | 3)
                  }
                  className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {([1, 2, 3] as const).map((t) => (
                    <option key={t} value={t}>
                      {SOIL_TYPES[t]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  建築用途 (I)
                </label>
                <select
                  value={model.spectrumConfig.buildingClass}
                  onChange={(e) =>
                    updateSpectrum('buildingClass', e.target.value as BuildingClass)
                  }
                  className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {BUILDING_CLASSES.map((b) => (
                    <option key={b.value} value={b.value}>
                      {b.value} (I={b.factor})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                耐震結構系統 (R)
              </label>
              <select
                value={model.spectrumConfig.structuralSystemId}
                onChange={(e) => updateSpectrum('structuralSystemId', e.target.value)}
                className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                {STRUCTURAL_SYSTEMS.filter((s) => s.id !== 'custom').map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} (R={s.R})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  阻尼比 ξ (%)
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  step={0.5}
                  value={model.spectrumConfig.dampingRatioPct}
                  onChange={(e) =>
                    updateSpectrum('dampingRatioPct', Math.max(1, Number(e.target.value) || 5))
                  }
                  className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  αy 係數
                </label>
                <input
                  type="number"
                  min={1.0}
                  max={2.0}
                  step={0.1}
                  value={model.spectrumConfig.alphaY}
                  onChange={(e) =>
                    updateSpectrum('alphaY', Math.max(1, Number(e.target.value) || 1.0))
                  }
                  className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  提取模態數
                </label>
                <input
                  type="number"
                  min={3}
                  max={24}
                  value={model.spectrumConfig.numModes}
                  onChange={(e) =>
                    updateSpectrum(
                      'numModes',
                      Math.max(3, Math.min(24, Number(e.target.value) || 12))
                    )
                  }
                  className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  振態組合法
                </label>
                <select
                  value={model.spectrumConfig.modalCombination}
                  onChange={(e) =>
                    updateSpectrum('modalCombination', e.target.value as ModalComboMethod)
                  }
                  className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="CQC">CQC（含平扭耦合）</option>
                  <option value="SRSS">SRSS（平方和開根）</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  雙向地震組合
                </label>
                <select
                  value={model.spectrumConfig.directionalCombo}
                  onChange={(e) =>
                    updateSpectrum('directionalCombo', e.target.value as DirectionalComboMethod)
                  }
                  className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="100_30">100% + 30%（規範）</option>
                  <option value="SRSS_XY">SRSS 雙向合成</option>
                </select>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={model.spectrumConfig.enableCodeBaseShearScaling}
                  onChange={(e) =>
                    updateSpectrum('enableCodeBaseShearScaling', e.target.checked)
                  }
                  className="rounded border-slate-300 accent-blue-600"
                />
                啟用耐震規範 §3.6 動力基底剪力標定
              </label>
              <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={model.spectrumConfig.isIrregularBuilding}
                  onChange={(e) => updateSpectrum('isIrregularBuilding', e.target.checked)}
                  className="rounded border-slate-300 accent-blue-600"
                />
                不規則建築（下限 0.9V，規則建築為 0.8V）
              </label>
            </div>
          </div>
        )}

        {subTab === 'sections' && (
          <div className="space-y-3">
            <div className="text-[11px] font-bold tracking-wider uppercase text-slate-400">
              斷面尺寸調整（即時重新計算模態與週期）
            </div>

            <div className="space-y-2">
              {model.sections.map((sec) => (
                <div
                  key={sec.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      {sec.name}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 uppercase">
                      {sec.shape}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-slate-400">寬度 b (m)</label>
                      <input
                        type="number"
                        min={0.1}
                        max={1.8}
                        step={0.05}
                        value={sec.b}
                        onChange={(e) =>
                          handleUpdateSection(sec.id, 'b', Math.max(0.1, Number(e.target.value) || 0.2))
                        }
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400">深度 h (m)</label>
                      <input
                        type="number"
                        min={0.1}
                        max={2.0}
                        step={0.05}
                        value={sec.h}
                        onChange={(e) =>
                          handleUpdateSection(sec.id, 'h', Math.max(0.1, Number(e.target.value) || 0.2))
                        }
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={model.spectrumConfig.includeSelfWeight}
                  onChange={(e) => updateSpectrum('includeSelfWeight', e.target.checked)}
                  className="rounded border-slate-300 accent-blue-600"
                />
                計入梁柱桿件自重作為重力載重與地震質量
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
