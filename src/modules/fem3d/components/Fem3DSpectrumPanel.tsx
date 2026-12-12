import React, { useEffect, useMemo, useState } from 'react';
import { Link2, Sliders } from 'lucide-react';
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
import type {
  DirectionalComboMethod,
  ModalComboMethod,
  Model3D,
} from '../types/fem3d';
import { Fem3DNumberInput } from './Fem3DNumberInput';

interface Fem3DSpectrumPanelProps {
  model: Model3D;
  onChangeModel: (next: Model3D) => void;
  onToast?: (msg: string) => void;
}

const INPUT_CLS =
  'w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40';

export const Fem3DSpectrumPanel: React.FC<Fem3DSpectrumPanelProps> = ({
  model,
  onChangeModel,
  onToast,
}) => {
  const [mod01Records, setMod01Records] = useState<SavedSpectrumRecord[]>([]);
  const [selectedMod01Id, setSelectedMod01Id] = useState<string>('__draft__');

  useEffect(() => {
    listSpectrumRecords().then(setMod01Records).catch(() => {});
  }, []);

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

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
          <Sliders className="h-3.5 w-3.5 text-blue-500" />
          直連模組 01 台灣設計反應譜引擎
        </div>
        {spec.sourceLabel && (
          <span className="truncate max-w-[130px] text-[10px] font-medium text-blue-700 dark:text-sky-300">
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

      {/* Location Selection */}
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

      {/* Near-Fault Active Faults */}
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
                          f.faultName === fault.faultName ? { ...f, enabled: e.target.checked } : f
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

      {/* Structural System R */}
      <label className="block text-[11px] text-slate-600 dark:text-slate-300">
        耐震結構系統（規範表 1-3，決定韌性容量 R）
        <select
          value={spec.structuralSystemId}
          onChange={(e) => updateSpec({ structuralSystemId: e.target.value, sourceLabel: undefined })}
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

      {/* Period Method */}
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
            onChange={(e) => updateSpec({ modalCombination: e.target.value as ModalComboMethod })}
            className={`mt-0.5 ${INPUT_CLS}`}
          >
            <option value="CQC">CQC（平扭耦合）</option>
            <option value="SRSS">SRSS</option>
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
            <option value="100_30">100% + 30%</option>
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
          啟用台灣規範 §3.3 動力基底剪力下限標定（max(V, V*, Vm)）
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
  );
};
