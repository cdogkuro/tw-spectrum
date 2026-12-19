import React, { useMemo } from 'react';
import {
  Building2,
  Compass,
  Layers,
  MapPin,
  Mountain,
  SlidersHorizontal,
  Wind,
} from 'lucide-react';
import {
  ENCLOSURE_NAMES,
  OUTLYING_ISLANDS,
  TERRAIN_NAMES,
  TOPO_FEATURE_NAMES,
  USAGE_FACTOR_LIST,
} from '../data/windCodeData';
import {
  evaluateLowRiseEligibility,
  getCountyList,
  getDistrictList,
  lookupBasicWindSpeed,
  parseStoryHeightText,
  topographicComponents,
} from '../engine/windEngine';
import type {
  EnclosureType,
  TerrainCategory,
  TopoFeature,
  UsageCategoryKey,
  WindCalculationMode,
  WindFormState,
} from '../types/wind';
import { WindSurfaceEditor } from './WindSurfaceEditor';
import { WindTopographyLookup } from './WindTopographyLookup';

export interface WindParameterPanelProps {
  form: WindFormState;
  onChange: (updater: (prev: WindFormState) => WindFormState) => void;
}

const inputCls =
  'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 shadow-2xs transition-colors focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-sky-400 disabled:bg-slate-100 disabled:text-slate-400 dark:disabled:bg-slate-900 dark:disabled:text-slate-500';

const labelCls = 'block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1';

export const WindParameterPanel: React.FC<WindParameterPanelProps> = ({ form, onChange }) => {
  const counties = useMemo(() => getCountyList(), []);
  const districts = useMemo(() => getDistrictList(form.county), [form.county]);
  const islands = useMemo(() => Object.keys(OUTLYING_ISLANDS), []);

  const customStorySummary = useMemo(() => {
    if (form.storyHeightMode !== 'custom') {
      return `均分模式：${form.n_levels} 層，總高 h = ${form.h} m`;
    }
    try {
      const heights = parseStoryHeightText(form.storyHeightsText);
      const total = heights.reduce((s, v) => s + v, 0);
      return `已輸入 ${heights.length} 層，自動累計高度 h = ${Number(total.toFixed(4))} m`;
    } catch (err) {
      return err instanceof Error ? err.message : '請完成各層樓高輸入';
    }
  }, [form.storyHeightMode, form.storyHeightsText, form.n_levels, form.h]);

  const lowRiseEligibility = useMemo(() => evaluateLowRiseEligibility(form), [form]);

  const topoStatus = useMemo(() => {
    const minH = form.terrain === 'C' ? 4.5 : 18.0;
    const hOk = form.topo_H > minH;
    const hlRaw = form.topo_Lh > 0 ? form.topo_H / form.topo_Lh : 0;
    const hlOk = form.topo_Lh > 0 && hlRaw >= 0.2;
    const hlCapped = hlRaw > 0.5;
    const siteOk = form.topo_site_qualified;
    const active = form.kztMode === 'topo' && hOk && hlOk && siteOk;
    const reasons: string[] = [];
    if (!hOk) reasons.push(`地形高度 H = ${form.topo_H} m 須大於 ${minH} m（地況 ${form.terrain}）`);
    if (!hlOk) reasons.push(`高寬比 H/Lh = ${hlRaw.toFixed(2)} 須 ≥ 0.20`);
    if (!siteOk) reasons.push('尚未勾選確認 2.6 節現場地形適用條件');
    const compBase = topographicComponents(
      form.topo_H,
      form.topo_Lh,
      form.topo_x,
      0,
      form.terrain,
      form.topo_feature
    );
    const compTop = topographicComponents(
      form.topo_H,
      form.topo_Lh,
      form.topo_x,
      form.h,
      form.terrain,
      form.topo_feature
    );
    return {
      minH,
      hOk,
      hlRaw,
      hlOk,
      hlCapped,
      siteOk,
      active,
      reasons,
      compBase,
      compTop,
    };
  }, [
    form.kztMode,
    form.terrain,
    form.topo_feature,
    form.topo_H,
    form.topo_Lh,
    form.topo_x,
    form.topo_site_qualified,
    form.h,
  ]);

  const needsSurfaceInput =
    form.method === 'general' &&
    form.enclosure !== 'open' &&
    (form.calculation_mode === 'surface' ||
      ((form.calculation_mode === 'auto' || form.calculation_mode === 'simplified') &&
        (!form.rigid_diaphragm || !form.opposing_areas_similar)));

  const handleCountyChange = (county: string) => {
    const nextDistricts = getDistrictList(county);
    const nextDistrict = nextDistricts[0] ?? '';
    const speed = lookupBasicWindSpeed(county, nextDistrict);
    onChange((prev) => ({
      ...prev,
      county,
      district: nextDistrict,
      v10c: speed ?? prev.v10c,
    }));
  };

  const handleDistrictChange = (district: string) => {
    const speed = lookupBasicWindSpeed(form.county, district);
    onChange((prev) => ({
      ...prev,
      district,
      v10c: speed ?? prev.v10c,
    }));
  };

  const handleIslandChange = (island: string) => {
    const speed = OUTLYING_ISLANDS[island];
    onChange((prev) => ({
      ...prev,
      island,
      v10c: speed ?? prev.v10c,
    }));
  };

  const handleStoryHeightsChange = (text: string) => {
    onChange((prev) => {
      try {
        const heights = parseStoryHeightText(text);
        const total = Number(heights.reduce((s, v) => s + v, 0).toFixed(6));
        return {
          ...prev,
          storyHeightsText: text,
          h: total,
          n_levels: heights.length,
        };
      } catch {
        return { ...prev, storyHeightsText: text };
      }
    });
  };

  const setNum = (key: keyof WindFormState, raw: string) => {
    const v = Number(raw);
    if (!Number.isFinite(v)) return;
    onChange((prev) => ({ ...prev, [key]: v }));
  };

  return (
    <div className="space-y-4">
      {/* 計算方法 */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2.5 flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
          <Compass className="h-4 w-4 text-blue-600 dark:text-sky-400" />
          <span>計算方法</span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {(
            [
              { id: 'general', title: '一般法', sub: '2.1～2.12 節' },
              { id: 'low_rise', title: '低矮建築物簡化法', sub: '2.13 節（h < 18 m）' },
            ] as const
          ).map((opt) => {
            const active = form.method === opt.id;
            const isDisabled = opt.id === 'low_rise' && !lowRiseEligibility.eligible;
            const disabledTitle = isDisabled
              ? `尚未符合 2.13 節必要條件：${lowRiseEligibility.reasons.join('；')}`
              : undefined;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={isDisabled}
                aria-disabled={isDisabled}
                title={disabledTitle}
                onClick={() => {
                  if (isDisabled) return;
                  onChange((prev) => ({ ...prev, method: opt.id }));
                }}
                className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                  isDisabled
                    ? 'cursor-not-allowed border-slate-200 bg-slate-100/80 text-slate-400 opacity-60 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-500'
                    : active
                      ? 'border-blue-600 bg-blue-50 text-blue-900 dark:border-sky-500 dark:bg-sky-950/60 dark:text-sky-100'
                      : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <div className="text-xs font-semibold">{opt.title}</div>
                <div className="mt-0.5 text-[11px] opacity-75">
                  {isDisabled ? '未符合 2.13 節必要條件' : opt.sub}
                </div>
              </button>
            );
          })}
        </div>
        {!lowRiseEligibility.eligible && (
          <div className="mt-2 rounded-lg border border-amber-200/80 bg-amber-50/70 px-2.5 py-2 text-[11px] leading-relaxed text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <div className="font-semibold">低矮建築物簡化法（2.13 節）已停用：</div>
            <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
              {lowRiseEligibility.reasons.map((reason, idx) => (
                <li key={idx}>{reason}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* 基本設計風速 V10(C) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2.5 flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
          <MapPin className="h-4 w-4 text-blue-600 dark:text-sky-400" />
          <span>基本設計風速 V₁₀(C)（2.4 節）</span>
        </div>

        <div className="mb-3 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-950">
          {(
            [
              { id: 'region', label: '縣市查詢' },
              { id: 'island', label: '外島' },
              { id: 'manual', label: '手動輸入' },
            ] as const
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => {
                if (mode.id === 'region') {
                  const sp = lookupBasicWindSpeed(form.county, form.district);
                  onChange((prev) => ({ ...prev, locationMode: 'region', v10c: sp ?? prev.v10c }));
                } else if (mode.id === 'island') {
                  const sp = OUTLYING_ISLANDS[form.island];
                  onChange((prev) => ({ ...prev, locationMode: 'island', v10c: sp ?? prev.v10c }));
                } else {
                  onChange((prev) => ({ ...prev, locationMode: 'manual' }));
                }
              }}
              className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                form.locationMode === mode.id
                  ? 'bg-white text-slate-950 shadow-2xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        {form.locationMode === 'region' && (
          <div className="mb-3 grid grid-cols-2 gap-2.5">
            <div>
              <label className={labelCls}>縣市</label>
              <select
                value={form.county}
                onChange={(e) => handleCountyChange(e.target.value)}
                className={inputCls}
              >
                {counties.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>行政區</label>
              <select
                value={form.district}
                onChange={(e) => handleDistrictChange(e.target.value)}
                className={inputCls}
              >
                {districts.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {form.locationMode === 'island' && (
          <div className="mb-3">
            <label className={labelCls}>外島地區</label>
            <select
              value={form.island}
              onChange={(e) => handleIslandChange(e.target.value)}
              className={inputCls}
            >
              {islands.map((isl) => (
                <option key={isl} value={isl}>
                  {isl}（{OUTLYING_ISLANDS[isl]} m/s）
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className={labelCls}>基本設計風速 V₁₀(C) (m/s)</label>
            <input
              type="number"
              step="0.5"
              min="1"
              value={form.v10c}
              onChange={(e) => setNum('v10c', e.target.value)}
              className={`${inputCls} font-mono font-semibold`}
            />
          </div>
          <div>
            <label className={labelCls}>用途係數 I（2.5 節）</label>
            <select
              value={form.usageCategory}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  usageCategory: e.target.value as UsageCategoryKey,
                }))
              }
              className={inputCls}
            >
              {USAGE_FACTOR_LIST.map((u) => (
                <option key={u.key} value={u.key}>
                  {u.key}. {u.label} (I={u.factor})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 地況 */}
        <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          <label className={labelCls}>地況種類（2.3 節）</label>
          <div className="space-y-1.5">
            {(['A', 'B', 'C'] as TerrainCategory[]).map((t) => (
              <label
                key={t}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200/80 px-2.5 py-1.5 text-xs hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60"
              >
                <input
                  type="radio"
                  name="wind-terrain"
                  checked={form.terrain === t}
                  onChange={() => onChange((prev) => ({ ...prev, terrain: t }))}
                  className="accent-blue-600 dark:accent-sky-500"
                />
                <span>{TERRAIN_NAMES[t]}</span>
              </label>
            ))}
          </div>
        </div>
      </section>

      {/* 建築物幾何與樓層分布 */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2.5 flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
          <Building2 className="h-4 w-4 text-blue-600 dark:text-sky-400" />
          <span>建築物幾何與樓層分布</span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className={labelCls}>建築物高度 h (m)</label>
            <input
              type="number"
              step="0.5"
              min="0.5"
              value={form.h}
              disabled={form.storyHeightMode === 'custom'}
              onChange={(e) => setNum('h', e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </div>
          <div>
            <label className={labelCls}>沿高度分層數 n</label>
            <input
              type="number"
              step="1"
              min="1"
              max="200"
              value={form.n_levels}
              disabled={form.storyHeightMode === 'custom'}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (!Number.isFinite(v)) return;
                onChange((prev) => ({
                  ...prev,
                  n_levels: Math.max(1, Math.min(200, Math.round(v))),
                }));
              }}
              className={`${inputCls} font-mono`}
            />
          </div>
          <div>
            <label className={labelCls}>迎風面寬度 B (m)</label>
            <input
              type="number"
              step="0.5"
              min="0.5"
              value={form.B}
              onChange={(e) => setNum('B', e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </div>
          <div>
            <label className={labelCls}>平行風向深度 L (m)</label>
            <input
              type="number"
              step="0.5"
              min="0.5"
              value={form.L}
              onChange={(e) => setNum('L', e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </div>
          <div className="col-span-2">
            <label className={labelCls}>屋頂女兒牆高度 (hₚ − h) (m)</label>
            <input
              type="number"
              step="0.1"
              min="0"
              value={form.parapet_height}
              onChange={(e) => setNum('parapet_height', e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </div>
        </div>

        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="mb-1.5 flex items-center gap-3 text-xs">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="story-height-mode"
                checked={form.storyHeightMode === 'uniform'}
                onChange={() => onChange((prev) => ({ ...prev, storyHeightMode: 'uniform' }))}
                className="accent-blue-600"
              />
              <span>均分樓高</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="story-height-mode"
                checked={form.storyHeightMode === 'custom'}
                onChange={() => {
                  onChange((prev) => {
                    const n = Math.max(1, Math.round(prev.n_levels));
                    const curH = prev.h > 0 ? prev.h : 3.0 * n;
                    let existingMatches = false;
                    try {
                      const hs = parseStoryHeightText(prev.storyHeightsText);
                      const sum = hs.reduce((s, v) => s + v, 0);
                      existingMatches = hs.length === n && Math.abs(sum - curH) < 1e-4;
                    } catch {
                      existingMatches = false;
                    }
                    if (existingMatches) {
                      return { ...prev, storyHeightMode: 'custom' };
                    }
                    const base = Number((curH / n).toFixed(3));
                    const heights = Array.from({ length: n }, () => base);
                    const remainder = Number((curH - base * (n - 1)).toFixed(3));
                    if (remainder > 0) {
                      heights[n - 1] = remainder;
                    }
                    const total = Number(heights.reduce((s, v) => s + v, 0).toFixed(6));
                    return {
                      ...prev,
                      storyHeightMode: 'custom',
                      storyHeightsText: heights.join(', '),
                      h: total,
                      n_levels: heights.length,
                    };
                  });
                }}
                className="accent-blue-600"
              />
              <span>自訂各層樓高</span>
            </label>
          </div>
          {form.storyHeightMode === 'custom' && (
            <div className="mt-2">
              <input
                type="text"
                value={form.storyHeightsText}
                onChange={(e) => handleStoryHeightsChange(e.target.value)}
                placeholder="由下往上，以逗號分隔，如：4.5, 4.0, 3.2, 3.2"
                className={`${inputCls} font-mono`}
              />
            </div>
          )}
          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            {customStorySummary}
          </p>
        </div>
      </section>

      {/* 地形係數 Kzt */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
            <Mountain className="h-4 w-4 text-blue-600 dark:text-sky-400" />
            <span>地形係數 Kzt（式 2.8，表 2.3）</span>
          </div>
          {form.kztMode === 'topo' && (
            <span
              className={`rounded-md px-1.5 py-0.5 font-mono text-[10.5px] font-semibold ${
                topoStatus.active
                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/70'
                  : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/70'
              }`}
            >
              {topoStatus.active ? '已套用' : '未生效 (Kzt=1.0)'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-4 text-xs">
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="radio"
              name="kzt-mode"
              checked={form.kztMode === 'flat'}
              onChange={() => onChange((prev) => ({ ...prev, kztMode: 'flat' }))}
              className="accent-blue-600"
            />
            <span>平地（Kzt = 1.0）</span>
          </label>
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="radio"
              name="kzt-mode"
              checked={form.kztMode === 'topo'}
              onChange={() => onChange((prev) => ({ ...prev, kztMode: 'topo' }))}
              className="accent-blue-600"
            />
            <span>特殊地形（K₁·K₂·K₃）</span>
          </label>
        </div>

        {form.kztMode === 'topo' && (
          <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className={labelCls}>地形種類</label>
                <select
                  value={form.topo_feature}
                  onChange={(e) =>
                    onChange((prev) => ({ ...prev, topo_feature: e.target.value as TopoFeature }))
                  }
                  className={inputCls}
                >
                  {(['ridge', 'cliff', 'hill'] as TopoFeature[]).map((f) => (
                    <option key={f} value={f}>
                      {TOPO_FEATURE_NAMES[f]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>地形高度 H (m)</label>
                <input
                  type="number"
                  step="1"
                  value={form.topo_H}
                  onChange={(e) => setNum('topo_H', e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>水平尺寸 Lh (m)</label>
                <input
                  type="number"
                  step="5"
                  value={form.topo_Lh}
                  onChange={(e) => setNum('topo_Lh', e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>距頂端距離 x (m)</label>
                <input
                  type="number"
                  step="5"
                  value={form.topo_x}
                  onChange={(e) => setNum('topo_x', e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              x 上風側為負、下風側為正；K₃ 隨高度 z 遞減並逐層計算。
            </p>

            <WindTopographyLookup
              terrain={form.terrain}
              feature={form.topo_feature}
              topoH={form.topo_H}
              topoLh={form.topo_Lh}
              topoX={form.topo_x}
              buildingH={form.h}
              k1Current={topoStatus.compTop.K1}
              k2Current={topoStatus.compTop.K2}
              onSelectHLRatio={(ratio) => {
                onChange((prev) => {
                  const baseH = prev.topo_H > 0 ? prev.topo_H : prev.terrain === 'C' ? 20 : 30;
                  const nextLh = Number((baseH / ratio).toFixed(2));
                  return {
                    ...prev,
                    topo_H: baseH,
                    topo_Lh: nextLh,
                  };
                });
              }}
              onSelectXLRatio={(ratio) => {
                onChange((prev) => {
                  const hl = prev.topo_Lh > 0 ? prev.topo_H / prev.topo_Lh : 0;
                  const lhEff = hl > 0.5 ? 2 * prev.topo_H : prev.topo_Lh;
                  return {
                    ...prev,
                    topo_x: Number((ratio * lhEff).toFixed(2)),
                  };
                });
              }}
            />

            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-amber-200/80 bg-amber-50/60 p-2 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
              <input
                type="checkbox"
                checked={form.topo_site_qualified}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, topo_site_qualified: e.target.checked }))
                }
                className="mt-0.5 accent-blue-600"
              />
              <span>已確認 2.6 節地形突出、上風隔離（100H／3.22 km）及最陡坡來風條件</span>
            </label>

            {/* 即時規範檢核與 K1/K2/K3/Kzt 預覽 */}
            <div
              className={`rounded-lg border px-2.5 py-2 text-[11px] leading-relaxed ${
                topoStatus.active
                  ? 'border-emerald-200/80 bg-emerald-50/60 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                  : 'border-slate-200 bg-slate-50/80 text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300'
              }`}
            >
              {topoStatus.active ? (
                <div className="space-y-1 font-mono text-[10.5px]">
                  <div className="font-sans font-semibold text-emerald-800 dark:text-emerald-300">
                    符合 2.6 節條件，已套用特殊地形加速：
                  </div>
                  <div>
                    H/Lh = {topoStatus.hlRaw.toFixed(2)}
                    {topoStatus.hlCapped
                      ? `（>0.5 依規範取 0.50，Lh,eff = ${(2 * form.topo_H).toFixed(0)} m）`
                      : ''}
                  </div>
                  <div>
                    K₁ = {topoStatus.compTop.K1.toFixed(3)} · K₂ = {topoStatus.compTop.K2.toFixed(3)} · K₃(h) ={' '}
                    {topoStatus.compTop.K3.toFixed(3)}
                  </div>
                  <div>
                    Kzt(0) = {topoStatus.compBase.Kzt.toFixed(3)} → Kzt(h) ={' '}
                    {topoStatus.compTop.Kzt.toFixed(3)}
                  </div>
                </div>
              ) : (
                <div className="space-y-0.5">
                  <div className="font-semibold text-amber-800 dark:text-amber-300">
                    目前尚未套用（仍以 Kzt = 1.000 計算）：
                  </div>
                  <ul className="list-disc pl-4 text-[10.5px]">
                    {topoStatus.reasons.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 建築物封閉型式與屋頂參數 */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2.5 flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
          <Layers className="h-4 w-4 text-blue-600 dark:text-sky-400" />
          <span>封閉型式與屋頂參數</span>
        </div>

        <label className={labelCls}>建築物封閉型式（表 2.17）</label>
        <div className="grid grid-cols-3 gap-1.5">
          {(['enclosed', 'partial', 'open'] as EnclosureType[]).map((enc) => (
            <button
              key={enc}
              type="button"
              onClick={() => onChange((prev) => ({ ...prev, enclosure: enc }))}
              className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                form.enclosure === enc
                  ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-sky-500 dark:bg-sky-950/60 dark:text-sky-200'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {ENCLOSURE_NAMES[enc].replace('建築', '')}
            </button>
          ))}
        </div>

        {form.method === 'general' && form.enclosure === 'partial' && (
          <div className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
              部分封閉式內風壓折減參數（2.9 節，式 2.20）
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>無隔間內體積 Vi (m³)</label>
                <input
                  type="number"
                  min="0"
                  value={form.internal_volume}
                  onChange={(e) => setNum('internal_volume', e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>總開口面積 A0g (m²)</label>
                <input
                  type="number"
                  min="0"
                  value={form.total_opening_area}
                  onChange={(e) => setNum('total_opening_area', e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div className="col-span-2">
                <label className={labelCls}>正內壓最高開口高度 zh0 (m，0=採 h)</label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={form.positive_opening_height}
                  onChange={(e) => setNum('positive_opening_height', e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </div>
            </div>
          </div>
        )}

        {form.method === 'general' && form.enclosure === 'open' && (
          <div className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
              開放式建築物／獨立結構物（式 2.4）
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className={labelCls}>風力係數 Cf</label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={form.open_Cf}
                  onChange={(e) => setNum('open_Cf', e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>特徵面積 Ac (m²)</label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={form.open_Ac}
                  onChange={(e) => setNum('open_Ac', e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>形心 zAc (m)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={form.open_zAc}
                  onChange={(e) => setNum('open_zAc', e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </div>
            </div>
          </div>
        )}

        <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div>
            <label className={labelCls}>屋頂型式（表 2.5／2.24）</label>
            <select
              value={form.roof_type}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  roof_type: e.target.value as 'flat' | 'gable',
                }))
              }
              className={inputCls}
            >
              <option value="flat">平屋頂</option>
              <option value="gable">斜屋頂</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>屋頂角度 θ (°)</label>
            <input
              type="number"
              step="1"
              min="0"
              max="85"
              value={form.theta}
              disabled={form.roof_type === 'flat'}
              onChange={(e) => setNum('theta', e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </div>
        </div>
      </section>

      {/* 一般法專用：動力參數、計算路徑與適用條件 */}
      {form.method === 'general' ? (
        <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2.5 flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
            <Wind className="h-4 w-4 text-blue-600 dark:text-sky-400" />
            <span>一般法動力參數與計算路徑（2.7～2.11 節）</span>
          </div>

          <div className="space-y-3">
            <div>
              <div className="mb-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                X 向來風頻率 (Hz，留白採經驗式 22.86/h 或 1.3fₙ)
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className={labelCls}>順風 fₙ</label>
                  <input
                    type="text"
                    placeholder="自動"
                    value={form.fnText}
                    onChange={(e) => onChange((prev) => ({ ...prev, fnText: e.target.value }))}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>橫風 fₐ</label>
                  <input
                    type="text"
                    placeholder="自動"
                    value={form.faText}
                    onChange={(e) => onChange((prev) => ({ ...prev, faText: e.target.value }))}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>扭轉 fₜ</label>
                  <input
                    type="text"
                    placeholder="1.3fₙ"
                    value={form.ftText}
                    onChange={(e) => onChange((prev) => ({ ...prev, ftText: e.target.value }))}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                Y 向來風頻率 (Hz，留白採經驗式)
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className={labelCls}>順風 fₙ</label>
                  <input
                    type="text"
                    placeholder="自動"
                    value={form.fnOrthText}
                    onChange={(e) => onChange((prev) => ({ ...prev, fnOrthText: e.target.value }))}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>橫風 fₐ</label>
                  <input
                    type="text"
                    placeholder="自動"
                    value={form.faOrthText}
                    onChange={(e) => onChange((prev) => ({ ...prev, faOrthText: e.target.value }))}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>扭轉 fₜ</label>
                  <input
                    type="text"
                    placeholder="1.3fₙ"
                    value={form.ftOrthText}
                    onChange={(e) => onChange((prev) => ({ ...prev, ftOrthText: e.target.value }))}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
            </div>

            <div>
              <label className={labelCls}>結構阻尼比 β（例：0.02 = 2%）</label>
              <input
                type="number"
                step="0.005"
                min="0.001"
                max="0.2"
                value={form.beta}
                onChange={(e) => setNum('beta', e.target.value)}
                className={`${inputCls} font-mono`}
              />
            </div>

            {form.enclosure !== 'open' && (
              <>
                <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                  <label className={labelCls}>牆面計算路徑</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'auto', label: '自動判斷' },
                        { id: 'simplified', label: '2.2 解說公式' },
                        { id: 'surface', label: '逐表面法' },
                      ] as Array<{ id: WindCalculationMode; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onChange((prev) => ({ ...prev, calculation_mode: m.id }))}
                        className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                          form.calculation_mode === m.id
                            ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-sky-500 dark:bg-sky-950/60 dark:text-sky-200'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {needsSurfaceInput && (
                  <WindSurfaceEditor form={form} onChange={onChange} />
                )}
              </>
            )}

            <div className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                建築物構造條件（未勾選仍可用一般法，但無法啟用 2.13 節簡化法）
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={form.regular_rectangular}
                  onChange={(e) =>
                    onChange((prev) => ({
                      ...prev,
                      regular_rectangular: e.target.checked,
                      lowrise_regular_rectangular: e.target.checked,
                    }))
                  }
                  className="accent-blue-600"
                />
                <span>近似規則矩形柱體（控制式 2.21～2.24 及 2.13 節）</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={form.rigid_diaphragm}
                  onChange={(e) =>
                    onChange((prev) => ({
                      ...prev,
                      rigid_diaphragm: e.target.checked,
                      lowrise_rigid_diaphragm: e.target.checked,
                    }))
                  }
                  className="accent-blue-600"
                />
                <span>剛性樓版（控制 2.2 節解說公式及 2.13 節）</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={form.opposing_areas_similar}
                  onChange={(e) =>
                    onChange((prev) => ({
                      ...prev,
                      opposing_areas_similar: e.target.checked,
                      lowrise_opposing_areas_similar: e.target.checked,
                    }))
                  }
                  className="accent-blue-600"
                />
                <span>相對迎、背風面面積相近</span>
              </label>
            </div>
          </div>
        </section>
      ) : (
        <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2.5 flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
            <SlidersHorizontal className="h-4 w-4 text-blue-600 dark:text-sky-400" />
            <span>2.13 節低矮建築物適用條件</span>
          </div>
          <div className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={form.regular_rectangular && form.lowrise_regular_rectangular}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    regular_rectangular: e.target.checked,
                    lowrise_regular_rectangular: e.target.checked,
                  }))
                }
                className="accent-blue-600"
              />
              <span>近似矩形斷面</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={form.rigid_diaphragm && form.lowrise_rigid_diaphragm}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    rigid_diaphragm: e.target.checked,
                    lowrise_rigid_diaphragm: e.target.checked,
                  }))
                }
                className="accent-blue-600"
              />
              <span>剛性樓版</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={form.opposing_areas_similar && form.lowrise_opposing_areas_similar}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    opposing_areas_similar: e.target.checked,
                    lowrise_opposing_areas_similar: e.target.checked,
                  }))
                }
                className="accent-blue-600"
              />
              <span>相對迎、背風面面積相近</span>
            </label>
            <p className="pt-1 text-[11px] text-slate-500 dark:text-slate-400">
              系統即時檢核 h &lt; 18 m、h/√(BL) &lt; 3、0.2 ≤ L/B ≤ 5、封閉型式與斜屋頂 θ ≤ 50°，任一條件不符時將自動切回一般法並停用簡化法按鈕。
            </p>
          </div>
        </section>
      )}
    </div>
  );
};
