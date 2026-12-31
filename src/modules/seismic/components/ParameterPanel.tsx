import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Layers, Minus, Plus, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  BUILDING_CLASSES,
  DEFAULT_SPECTRUM_INPUT,
  SOIL_TYPES,
  STRUCTURAL_SYSTEMS,
  getAvailableFaultsForDistrict,
  getCities,
  getDistricts,
  getVillages,
} from '../engine/spectrumEngine';
import type {
  BuildingClass,
  FaultSelection,
  PeriodMethod,
  SpectrumInput,
  SpectrumResult,
  StoryInput,
} from '../types/spectrum';

interface ParameterPanelProps {
  input: SpectrumInput;
  result: SpectrumResult;
  onChange: (next: SpectrumInput) => void;
  onOpenVs30: () => void;
}

const DAMPING_PRESETS = [2, 5, 10, 20];

interface ClearableNumberInputProps {
  value: number;
  min: number;
  max: number;
  allowZero?: boolean;
  readOnly?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  className: string;
  onValueChange: (next: number) => void;
}

const ClearableNumberInput: React.FC<ClearableNumberInputProps> = ({
  value,
  min,
  max,
  allowZero = false,
  readOnly = false,
  ariaLabel,
  placeholder,
  className,
  onValueChange,
}) => {
  const [text, setText] = useState<string>(() => String(value));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setText(String(value));
    }
  }, [value, isFocused]);

  return (
    <input
      type="text"
      inputMode="decimal"
      readOnly={readOnly}
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={readOnly ? String(value) : text}
      onFocus={() => setIsFocused(true)}
      onChange={(e) => {
        if (readOnly) return;
        const raw = e.target.value;
        if (raw !== '' && !/^\d*\.?\d*$/.test(raw)) return;
        setText(raw);
        if (raw === '' || raw === '.') return;
        const parsed = parseFloat(raw);
        if (Number.isFinite(parsed) && (allowZero ? parsed >= 0 : parsed > 0)) {
          onValueChange(Math.min(max, parsed));
        }
      }}
      onBlur={() => {
        setIsFocused(false);
        if (readOnly) return;
        const parsed = parseFloat(text);
        const invalid =
          text.trim() === '' ||
          !Number.isFinite(parsed) ||
          (allowZero ? parsed < 0 : parsed <= 0);
        if (invalid) {
          setText(String(value));
        } else {
          const clamped = Math.max(min, Math.min(max, parsed));
          setText(String(clamped));
          if (clamped !== value) {
            onValueChange(clamped);
          }
        }
      }}
      className={className}
    />
  );
};

export const ParameterPanel: React.FC<ParameterPanelProps> = ({
  input,
  result,
  onChange,
  onOpenVs30,
}) => {
  const cities = useMemo(() => getCities(), []);
  const districts = useMemo(() => getDistricts(input.city), [input.city]);
  const villages = useMemo(() => getVillages(input.city, input.district), [input.city, input.district]);
  const availableFaults = useMemo(
    () => getAvailableFaultsForDistrict(input.city, input.district),
    [input.city, input.district]
  );

  const groupedSystems = useMemo(() => {
    const groups = new Map<string, typeof STRUCTURAL_SYSTEMS>();
    for (const sys of STRUCTURAL_SYSTEMS) {
      const list = groups.get(sys.category) ?? [];
      list.push(sys);
      groups.set(sys.category, list);
    }
    return Array.from(groups.entries());
  }, []);

  const [showStoryEditor, setShowStoryEditor] = useState(false);

  const isTaipei = input.city === '台北盆地';
  const isCustom = input.city === '自訂';
  const isCustomR = input.structuralSystemId === 'custom';
  const vd = result.verticalDistribution;
  const storiesDesc = useMemo(() => [...vd.stories].reverse(), [vd.stories]);

  const handleStoryCountChange = (nextCount: number) => {
    const clamped = Math.max(1, Math.min(80, Math.round(nextCount)));
    onChange({
      ...input,
      storyCount: clamped,
      customStories: [],
    });
  };

  const handleUpdateCustomStory = (
    levelIdx: number,
    field: 'storyHeight' | 'weight',
    value: number
  ) => {
    const next: StoryInput[] = vd.stories.map((s) => ({
      storyHeight: Number(s.storyHeight.toFixed(3)),
      weight: Number(s.weight.toFixed(2)),
    }));
    next[levelIdx] = {
      ...next[levelIdx],
      [field]: Math.max(field === 'storyHeight' ? 0.1 : 0.01, value),
    };
    const totalH = Number(next.reduce((acc, item) => acc + item.storyHeight, 0).toFixed(2));
    const totalW = Number(next.reduce((acc, item) => acc + item.weight, 0).toFixed(2));
    onChange({
      ...input,
      storyCount: next.length,
      buildingHeight: totalH,
      weight: totalW,
      customStories: next,
    });
  };

  const handleResetUniformStories = () => {
    onChange({
      ...input,
      customStories: [],
    });
  };

  const syncFaultsForLocation = (city: string, district: string): FaultSelection[] => {
    const faults = getAvailableFaultsForDistrict(city, district);
    return faults.map((name) => ({
      faultName: name,
      enabled: false,
      distanceKm: 5.0,
    }));
  };

  const handleCityChange = (city: string) => {
    const nextDistricts = getDistricts(city);
    const nextDistrict = nextDistricts[0] ?? '';
    const nextVillages = getVillages(city, nextDistrict);
    const nextVillage = nextVillages[0] ?? '';
    onChange({
      ...input,
      city,
      district: nextDistrict,
      village: nextVillage,
      nearFaultEnabled: city === '台北盆地' || city === '自訂' ? false : input.nearFaultEnabled,
      faultSelections: syncFaultsForLocation(city, nextDistrict),
    });
  };

  const handleDistrictChange = (district: string) => {
    const nextVillages = getVillages(input.city, district);
    const nextVillage = nextVillages[0] ?? '';
    onChange({
      ...input,
      district,
      village: nextVillage,
      faultSelections: syncFaultsForLocation(input.city, district),
    });
  };

  const handleFaultToggle = (faultName: string) => {
    const existing = input.faultSelections.find((f) => f.faultName === faultName);
    const nextSelections = existing
      ? input.faultSelections.map((f) =>
          f.faultName === faultName ? { ...f, enabled: !f.enabled } : f
        )
      : [...input.faultSelections, { faultName, enabled: true, distanceKm: 5.0 }];
    onChange({ ...input, faultSelections: nextSelections });
  };

  const handleFaultDistance = (faultName: string, distanceKm: number) => {
    const clamped = Math.max(0, Math.min(100, distanceKm));
    const exists = input.faultSelections.some((f) => f.faultName === faultName);
    const nextSelections = exists
      ? input.faultSelections.map((f) =>
          f.faultName === faultName ? { ...f, distanceKm: clamped } : f
        )
      : [...input.faultSelections, { faultName, enabled: true, distanceKm: clamped }];
    onChange({ ...input, faultSelections: nextSelections });
  };

  const getFaultState = (faultName: string): FaultSelection => {
    return (
      input.faultSelections.find((f) => f.faultName === faultName) ?? {
        faultName,
        enabled: false,
        distanceKm: 5.0,
      }
    );
  };

  const handleReset = () => {
    onChange({
      ...DEFAULT_SPECTRUM_INPUT,
      faultSelections: syncFaultsForLocation(
        DEFAULT_SPECTRUM_INPUT.city,
        DEFAULT_SPECTRUM_INPUT.district
      ),
    });
  };

  return (
    <aside className="flex flex-col gap-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          工址與結構參數設定
        </h2>
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 whitespace-nowrap"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          重設預設
        </button>
      </div>

      {/* 01. 工址震區與地盤分類 */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            01. 工址震區與地盤分類
          </h3>
          {isTaipei && result.taipeiZoneLabel && (
            <span className="font-mono text-xs font-medium text-blue-700 dark:text-sky-400">
              {result.taipeiZoneLabel}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">縣市 / 震區</span>
            <select
              value={input.city}
              onChange={(e) => handleCityChange(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-sky-400"
            >
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">行政區</span>
            <select
              value={input.district}
              onChange={(e) => handleDistrictChange(e.target.value)}
              disabled={districts.length === 0}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-sky-400"
            >
              {districts.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
        </div>

        {villages.length > 0 && (
          <label className="block space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              里別（共 {villages.length} 里）
            </span>
            <select
              value={input.village || villages[0]}
              onChange={(e) => onChange({ ...input, village: e.target.value })}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-sky-400"
            >
              {villages.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        )}

        {/* Zone Coefficients */}
        <div className="grid grid-cols-2 gap-2.5">
          {[
            { key: 'customSsD' as const, label: 'SsD (短週期)', value: isCustom ? input.customSsD : result.ssD },
            { key: 'customS1D' as const, label: 'S1D (1秒週期)', value: isCustom ? input.customS1D : result.s1D },
            { key: 'customSsM' as const, label: 'SsM (最大短週期)', value: isCustom ? input.customSsM : result.ssM },
            { key: 'customS1M' as const, label: 'S1M (最大1秒)', value: isCustom ? input.customS1M : result.s1M },
          ].map((field) => (
            <label key={field.key} className="block space-y-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">{field.label}</span>
              <ClearableNumberInput
                min={0.05}
                max={2.5}
                readOnly={!isCustom}
                value={isCustom ? field.value : Number(field.value.toFixed(3))}
                onValueChange={(next) => onChange({ ...input, [field.key]: next })}
                className={`min-h-[40px] w-full rounded-lg border px-3 font-mono text-sm tabular-nums focus:outline-none ${
                  isCustom
                    ? 'border-blue-300 bg-white text-slate-900 focus:border-blue-600 dark:border-sky-700 dark:bg-slate-950 dark:text-slate-100'
                    : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300'
                }`}
              />
            </label>
          ))}
        </div>

        {/* Soil Class + Vs30 Calculator Trigger */}
        {isTaipei ? (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
            台北盆地依規範表 2-6(c) 由微分區給定 SDS = 0.60、SMS = 0.80 及 T0，不另計地盤分類與 Fa、Fv。
          </p>
        ) : (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-500 dark:text-slate-400">地盤分類</span>
              <button
                type="button"
                onClick={onOpenVs30}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-800 dark:text-sky-400 dark:hover:bg-slate-700 whitespace-nowrap"
              >
                <Layers className="h-3.5 w-3.5" />
                地質 Vs30 計算
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-slate-100 p-1 dark:bg-slate-950">
              {([1, 2, 3] as const).map((soil) => {
                const active = input.soilType === soil;
                return (
                  <button
                    key={soil}
                    type="button"
                    onClick={() => onChange({ ...input, soilType: soil })}
                    className={`min-h-[40px] rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {soil === 1 ? '第一類 堅實' : soil === 2 ? '第二類 普通' : '第三類 軟弱'}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              <span className="font-sans">{SOIL_TYPES[input.soilType]}</span>
              <span>
                DBE Fa {result.faD?.toFixed(2)} / Fv {result.fvD?.toFixed(2)} · MCE Fa{' '}
                {result.faM?.toFixed(2)} / Fv {result.fvM?.toFixed(2)}
              </span>
            </div>
            {result.clampedWarning && (
              <p className="text-xs text-amber-700 dark:text-amber-400">註：{result.clampedWarning}</p>
            )}
          </div>
        )}
      </section>

      <hr className="border-slate-200 dark:border-slate-800" />

      {/* 02. 建築物結構參數 */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            02. 建築物結構參數
          </h3>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
            T = {result.usedPeriod.toFixed(3)} s
          </span>
        </div>

        {/* Building Height & Weight */}
        <div className="grid grid-cols-2 gap-2.5">
          <label className="block space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">建築高度 hn (m)</span>
            <ClearableNumberInput
              min={0.1}
              max={1000}
              value={input.buildingHeight}
              onValueChange={(next) =>
                onChange({ ...input, buildingHeight: next, customStories: [] })
              }
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">建築重量 W (tf)</span>
            <ClearableNumberInput
              min={0.1}
              max={1000000}
              value={input.weight}
              onValueChange={(next) => onChange({ ...input, weight: next, customStories: [] })}
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>
        </div>

        {/* Story Count Stepper & Custom Per-Story Height/Weight Toggle */}
        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs">
              <span className="text-slate-600 dark:text-slate-300">樓層數 n</span>
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => handleStoryCountChange(vd.storyCount - 1)}
                  aria-label="減少樓層數"
                  className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <ClearableNumberInput
                  min={1}
                  max={80}
                  value={vd.storyCount}
                  ariaLabel="地上樓層數 n"
                  onValueChange={(next) => handleStoryCountChange(next)}
                  className="h-7 w-11 bg-transparent text-center font-mono text-xs font-semibold tabular-nums text-slate-900 focus:outline-none dark:text-white"
                />
                <span className="pr-0.5 font-mono text-[11px] text-slate-400">F</span>
                <button
                  type="button"
                  onClick={() => handleStoryCountChange(vd.storyCount + 1)}
                  aria-label="增加樓層數"
                  className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowStoryEditor((prev) => !prev)}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                showStoryEditor || vd.isCustomStories
                  ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{showStoryEditor ? '收合各層' : '自訂各層'}</span>
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              {vd.isCustomStories
                ? '目前採用自訂各層高與層重'
                : `均勻分配（平均層高 ${(vd.totalHeight / vd.storyCount).toFixed(2)} m）`}
            </span>
            {vd.isCustomStories && (
              <button
                type="button"
                onClick={handleResetUniformStories}
                className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline dark:text-sky-400"
              >
                <RotateCcw className="h-3 w-3" />
                回復均勻
              </button>
            )}
          </div>

          {showStoryEditor && (
            <div className="mt-2 space-y-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
              <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                輸入各樓層層高 Δh (m) 與重量 Wx (tf)，將自動加總並更新建築總高度 hn 與總重量 W。
              </p>
              <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] text-slate-600 dark:bg-slate-950 dark:text-slate-400">
                    <tr className="border-b border-slate-200 dark:border-slate-800">
                      <th className="px-2 py-1.5 font-medium">樓層</th>
                      <th className="px-2 py-1.5 font-medium">層高 Δh (m)</th>
                      <th className="px-2 py-1.5 font-medium">層重 Wx (tf)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-mono tabular-nums dark:divide-slate-800">
                    {storiesDesc.map((s) => {
                      const ascIdx = s.level - 1;
                      return (
                        <tr key={`edit-story-${s.level}`}>
                          <td className="px-2 py-1.5 font-sans">
                            <div className="font-semibold text-slate-800 dark:text-slate-200">
                              {s.floorLabel}
                            </div>
                            <div className="font-mono text-[10px] text-slate-400">
                              h={s.elevation.toFixed(1)}m
                            </div>
                          </td>
                          <td className="px-2 py-1.5">
                            <ClearableNumberInput
                              min={0.1}
                              max={50}
                              value={Number(s.storyHeight.toFixed(3))}
                              ariaLabel={`${s.floorLabel} 層高 (m)`}
                              onValueChange={(val) =>
                                handleUpdateCustomStory(ascIdx, 'storyHeight', val)
                              }
                              className="h-8 w-full min-w-[64px] rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <ClearableNumberInput
                              min={0.01}
                              max={500000}
                              value={Number(s.weight.toFixed(2))}
                              ariaLabel={`${s.floorLabel} 重量 (tf)`}
                              onValueChange={(val) =>
                                handleUpdateCustomStory(ascIdx, 'weight', val)
                              }
                              className="h-8 w-full min-w-[74px] rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Empirical Period Formula */}
        <div className="space-y-1.5">
          <span className="text-xs text-slate-500 dark:text-slate-400">基本振動週期經驗公式</span>
          <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-slate-100 p-1 dark:bg-slate-950">
            {(
              [
                { id: 'steel', label: '鋼構造' },
                { id: 'concrete', label: 'RC / SRC' },
                { id: 'other', label: '其他構造' },
              ] as Array<{ id: PeriodMethod; label: string }>
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onChange({ ...input, periodMethod: m.id })}
                className={`min-h-[38px] rounded-md px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  input.periodMethod === m.id
                    ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Period Selection for Pseudo-Static Seismic Analysis (§2.5) */}
        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              擬靜力分析採計週期（規範 2.5 節）
            </span>
            <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-sky-400">
              採用 {result.usedPeriod.toFixed(3)}s
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => onChange({ ...input, periodSource: 'empirical' })}
              className={`flex flex-col items-start rounded-lg border px-2 py-2 text-left transition-colors cursor-pointer ${
                result.periodSource === 'empirical'
                  ? 'border-blue-600 bg-blue-50/90 text-blue-900 dark:border-sky-400 dark:bg-sky-950/60 dark:text-sky-100'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <span className="text-[11px] font-medium">經驗基本週期 T</span>
              <span className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                {result.empiricalPeriod.toFixed(3)}s
              </span>
            </button>

            <button
              type="button"
              onClick={() => onChange({ ...input, periodSource: 'max_14' })}
              className={`flex flex-col items-start rounded-lg border px-2 py-2 text-left transition-colors cursor-pointer ${
                result.periodSource === 'max_14'
                  ? 'border-blue-600 bg-blue-50/90 text-blue-900 dark:border-sky-400 dark:bg-sky-950/60 dark:text-sky-100'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <span className="text-[11px] font-medium">規範上限 1.4T</span>
              <span className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                {result.maxAllowedPeriod.toFixed(3)}s
              </span>
            </button>

            <button
              type="button"
              onClick={() => onChange({ ...input, periodSource: 'dynamic' })}
              className={`flex flex-col items-start rounded-lg border px-2 py-2 text-left transition-colors cursor-pointer ${
                result.periodSource === 'dynamic'
                  ? 'border-blue-600 bg-blue-50/90 text-blue-900 dark:border-sky-400 dark:bg-sky-950/60 dark:text-sky-100'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <span className="text-[11px] font-medium">動力週期</span>
              <span className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                {result.rawDynamicPeriod !== null
                  ? `${Math.min(result.rawDynamicPeriod, result.maxAllowedPeriod).toFixed(3)}s`
                  : '未輸入'}
              </span>
            </button>
          </div>

          <label className="block space-y-1 pt-0.5">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              動力週期輸入（不可超過 1.4T = {result.maxAllowedPeriod.toFixed(3)}s）
            </span>
            <input
              type="text"
              inputMode="decimal"
              placeholder={`輸入動力週期 (s)，上限 ${result.maxAllowedPeriod.toFixed(3)}s`}
              value={input.customPeriod}
              onFocus={() => {
                if (input.customPeriod.trim()) {
                  onChange({ ...input, periodSource: 'dynamic' });
                }
              }}
              onChange={(e) => {
                const raw = e.target.value;
                if (raw !== '' && !/^\d*\.?\d*$/.test(raw)) return;
                onChange({
                  ...input,
                  customPeriod: raw,
                  periodSource: raw.trim()
                    ? 'dynamic'
                    : input.periodSource === 'dynamic'
                      ? 'empirical'
                      : input.periodSource,
                });
              }}
              className={`min-h-[38px] w-full rounded-lg border px-3 font-mono text-sm tabular-nums focus:outline-none ${
                result.periodSource === 'dynamic' && result.customPeriodExceedsLimit
                  ? 'border-amber-500 bg-amber-50/70 text-amber-900 dark:border-amber-500 dark:bg-amber-950/50 dark:text-amber-200'
                  : result.periodSource === 'dynamic'
                    ? 'border-blue-500 bg-white text-slate-900 focus:border-blue-600 dark:border-sky-500 dark:bg-slate-950 dark:text-slate-100'
                    : 'border-slate-300 bg-white text-slate-900 focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100'
              }`}
            />
          </label>
        </div>

        {result.periodSource === 'dynamic' && result.customPeriodExceedsLimit && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              輸入動力週期 {result.rawDynamicPeriod?.toFixed(3)} sec 超過規範上限 1.4T（
              {result.maxAllowedPeriod.toFixed(3)} sec），已依規範自動採 1.4T ={' '}
              {result.maxAllowedPeriod.toFixed(3)} sec 計算。
            </span>
          </div>
        )}

        {result.periodSource === 'dynamic' && result.rawDynamicPeriod === null && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            請於上方輸入動力週期；未輸入前暫以經驗基本週期 T = {result.empiricalPeriod.toFixed(3)}s 計算。
          </p>
        )}

        {/* Building Class (I) & alpha_y */}
        <div className="grid grid-cols-[1fr_110px] gap-2.5">
          <label className="block space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              建築物用途類別（I = {result.importanceFactor.toFixed(2)}）
            </span>
            <select
              value={input.buildingClass}
              onChange={(e) =>
                onChange({ ...input, buildingClass: e.target.value as BuildingClass })
              }
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {BUILDING_CLASSES.map((bc) => (
                <option key={bc.value} value={bc.value}>
                  {bc.value}（I={bc.factor}）
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">起始降伏 αy</span>
            <ClearableNumberInput
              min={0.5}
              max={3.0}
              value={input.alphaY}
              onValueChange={(next) => onChange({ ...input, alphaY: next })}
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>
        </div>

        {/* Structural System (Table 1-3) */}
        <label className="block space-y-1">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            結構系統（規範表 1-3）
          </span>
          <select
            value={input.structuralSystemId}
            onChange={(e) => onChange({ ...input, structuralSystemId: e.target.value })}
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            {groupedSystems.map(([cat, list]) => (
              <optgroup key={cat} label={cat}>
                {list.map((sys) => (
                  <option key={sys.id} value={sys.id}>
                    {sys.label} {sys.id !== 'custom' ? `(R=${sys.R})` : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>

        {isCustomR && (
          <label className="block space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">自訂韌性容量 R (1.0 ~ 10.0)</span>
            <ClearableNumberInput
              min={1.0}
              max={10.0}
              value={input.customR}
              onValueChange={(next) => onChange({ ...input, customR: next })}
              className="min-h-[42px] w-full rounded-lg border border-blue-300 bg-white px-3 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-sky-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>
        )}

        {/* Computed Ductility & Reduction Summary */}
        <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs tabular-nums text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
          <div>R = {result.R.toFixed(2)}</div>
          <div>Ra = {result.Ra.toFixed(3)}</div>
          <div>Fu(DBE) = {result.fuDbe.toFixed(3)}</div>
          <div>FuM(MCE) = {result.fuMce.toFixed(3)}</div>
          <div className="col-span-2 font-sans text-[11px] text-slate-500 dark:text-slate-400">
            高度限制：{result.heightLimit === null ? '無限制' : `${result.heightLimit} m`}
          </div>
        </div>

        {result.heightExceedsLimit && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              建築高度 {result.buildingHeight} m 超過此結構系統規範限高（{result.heightLimit} m）。
            </span>
          </div>
        )}
      </section>

      <hr className="border-slate-200 dark:border-slate-800" />

      {/* 03. 有效阻尼比修正 */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            03. 有效阻尼比修正（表 3-1）
          </h3>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
            Bs {result.bs.toFixed(2)} · B1 {result.b1.toFixed(2)}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="range"
            min="2"
            max="50"
            step="0.5"
            value={Math.min(50, Math.max(2, input.dampingRatio))}
            onChange={(e) => onChange({ ...input, dampingRatio: Number(e.target.value) })}
            aria-label="有效阻尼比滑桿"
            className="h-2 flex-1 cursor-pointer accent-blue-600 dark:accent-sky-400"
          />
          <div className="flex items-center gap-1">
            <ClearableNumberInput
              min={0.5}
              max={50}
              value={input.dampingRatio}
              onValueChange={(next) => onChange({ ...input, dampingRatio: next })}
              ariaLabel="有效阻尼比數值"
              className="min-h-[40px] w-20 rounded-lg border border-slate-300 bg-white px-2.5 text-right font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">%</span>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {DAMPING_PRESETS.map((preset) => {
            const active = Math.abs(input.dampingRatio - preset) < 0.01;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => onChange({ ...input, dampingRatio: preset })}
                className={`min-h-[38px] rounded-lg border font-mono text-xs font-medium transition-colors ${
                  active
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-sky-400 dark:bg-sky-950/60 dark:text-sky-300'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                {preset}%
              </button>
            );
          })}
        </div>
      </section>

      <hr className="border-slate-200 dark:border-slate-800" />

      {/* 04. 近斷層效應 */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            04. 近斷層效應分析
          </h3>
          {!isTaipei && !isCustom && availableFaults.length > 0 && (
            <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={input.nearFaultEnabled}
                onChange={(e) => onChange({ ...input, nearFaultEnabled: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 accent-blue-600 dark:accent-sky-400"
              />
              啟用分析
            </label>
          )}
        </div>

        {isTaipei ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">台北盆地不適用近斷層效應。</p>
        ) : isCustom ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">自訂模式請直接輸入震區係數。</p>
        ) : availableFaults.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {input.city} {input.district} 無規範表列鄰近活動斷層。
          </p>
        ) : !input.nearFaultEnabled ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            此區域共有 {availableFaults.length} 組鄰近活動斷層，勾選「啟用分析」即可設定距離並計算包絡反應譜。
          </p>
        ) : (
          <div className="space-y-2.5">
            {availableFaults.map((faultName) => {
              const st = getFaultState(faultName);
              return (
                <div
                  key={faultName}
                  className={`rounded-lg border p-3 transition-colors ${
                    st.enabled
                      ? 'border-blue-300 bg-blue-50/50 dark:border-sky-800 dark:bg-sky-950/30'
                      : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                  }`}
                >
                  <label className="flex min-h-[36px] cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={st.enabled}
                      onChange={() => handleFaultToggle(faultName)}
                      className="h-4 w-4 shrink-0 rounded border-slate-300 accent-blue-600 dark:accent-sky-400"
                    />
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      {faultName}
                    </span>
                  </label>

                  {st.enabled && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 pl-6">
                      <span className="text-xs text-slate-500 dark:text-slate-400">工址距離 (km)</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            handleFaultDistance(
                              faultName,
                              Math.max(0, Number((st.distanceKm - 1).toFixed(4)))
                            )
                          }
                          aria-label="減少距離 1 公里"
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <ClearableNumberInput
                          min={0}
                          max={100}
                          allowZero
                          value={st.distanceKm}
                          onValueChange={(next) => handleFaultDistance(faultName, next)}
                          ariaLabel={`${faultName} 工址距離 (km)`}
                          className="min-h-[36px] w-16 rounded-lg border border-slate-300 bg-white px-2 text-center font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            handleFaultDistance(
                              faultName,
                              Math.min(100, Number((st.distanceKm + 1).toFixed(4)))
                            )
                          }
                          aria-label="增加距離 1 公里"
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <hr className="border-slate-200 dark:border-slate-800" />

      {/* 05. 地下層檢核參數（規範 2.12 節） */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            05. 地下部分檢核參數（規範 2.12 節）
          </h3>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
            K = {result.basementForce.kDesign.toFixed(4)}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">計算深度 H (m)</span>
            <ClearableNumberInput
              min={0}
              max={100}
              allowZero
              value={input.basementDepth}
              onValueChange={(next) => onChange({ ...input, basementDepth: next })}
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">地下層靜載重 Wb (tf)</span>
            <ClearableNumberInput
              min={0}
              max={1000000}
              allowZero
              value={input.basementWeight}
              onValueChange={(next) => onChange({ ...input, basementWeight: next })}
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>
        </div>

        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          依規範 2.12 節，深度 H 超過 20m 時以 20m 計
          {result.basementForce.cappedAt20m ? '（目前輸入已自動採 H = 20.0 m 計算）' : ''}。
        </p>
      </section>
    </aside>
  );
};
