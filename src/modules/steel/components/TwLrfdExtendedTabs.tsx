import React, { useEffect, useMemo, useState } from 'react';
import { STEEL_MATERIALS, STEEL_SECTIONS } from '../data/steelCatalog';
import {
  KN_PER_TF,
  formatStress,
  kgfCm2ToMpa,
  mpaToKgfCm2,
} from '../engine/steelDesignEngine';
import {
  analyzeTwComposite,
  analyzeTwConcentratedForce,
  analyzeTwConnDetail,
  analyzeTwLoadCombAndService,
  type TwCompositeInput,
  type TwCompositeResult,
  type TwConcentratedForceInput,
  type TwConcentratedForceResult,
  type TwConnDetailInput,
  type TwConnDetailResult,
  type TwLoadCombServiceInput,
  type TwLoadCombServiceResult,
} from '../engine/twLrfdExtendedEngine';
import type { SteelCheckItem, SteelUnitSystem } from '../types/steel';
import {
  TwCompositeDiagram,
  TwConcentratedForceDiagram,
  TwConnDetailDiagram,
  TwLoadCombServiceDiagram,
} from './TwLrfdExtendedDiagrams';
import {
  SteelCalcProcessPanel,
  buildCompositeCalcSteps,
  buildConcentratedCalcSteps,
  buildConnDetailCalcSteps,
  buildLoadCombServiceCalcSteps,
} from './SteelCalcProcessPanel';

const INPUT_CLS =
  'w-full rounded-[4px] border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-[#2d3b4e] dark:bg-[#0a0d13] dark:text-[#f1f5f9]';
const LABEL_CLS = 'mb-1 block text-[11px] font-medium text-slate-600 dark:text-[#94a3b8]';

const numVal = (v: string, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const forceUnitOf = (_unit: SteelUnitSystem) => 'tonf';
const momentUnitOf = (_unit: SteelUnitSystem) => 'tonf·m';
const distLoadUnitOf = (_unit: SteelUnitSystem) => 'tonf/m';
const toDispForce = (valKN: number, _unit: SteelUnitSystem) =>
  Number((valKN / KN_PER_TF).toFixed(2));
const fromDispForce = (v: string, _unit: SteelUnitSystem, fallbackKN = 0) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallbackKN;
  return Number((n * KN_PER_TF).toFixed(4));
};
const toDispStress = (mpa: number) => Number(mpaToKgfCm2(mpa).toFixed(0));
const fromDispStress = (v: string, fallbackKgfCm2 = 280) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return Number(kgfCm2ToMpa(fallbackKgfCm2).toFixed(4));
  return Number(kgfCm2ToMpa(n).toFixed(4));
};

const CheckListTable: React.FC<{ checks: SteelCheckItem[] }> = ({ checks }) => (
  <div className="overflow-x-auto rounded-[6px] border border-slate-200 bg-white dark:border-[#212c3d] dark:bg-[#0f141c]">
    <table className="w-full min-w-[600px] border-collapse text-left text-xs">
      <thead>
        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#94a3b8]">
          <th className="px-3 py-2">檢核項目</th>
          <th className="px-3 py-2 font-mono">規範依據</th>
          <th className="px-3 py-2 font-mono">需求 / 設計值</th>
          <th className="px-3 py-2 font-mono">容量 / 限值</th>
          <th className="px-3 py-2 font-mono text-right">D/C</th>
          <th className="px-3 py-2 text-center">判定</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-[#212c3d]">
        {checks.map((chk) => (
          <tr key={chk.id} className="align-top">
            <td className="px-3 py-2.5">
              <div className="font-semibold text-slate-900 dark:text-[#f1f5f9]">{chk.title}</div>
              {chk.note && (
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8494a7]">
                  {chk.note}
                </div>
              )}
            </td>
            <td className="px-3 py-2.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
              {chk.codeRef}
            </td>
            <td className="px-3 py-2.5 font-mono text-[11px] text-slate-700 dark:text-[#cbd5e1]">
              {chk.demand}
            </td>
            <td className="px-3 py-2.5 font-mono text-[11px] text-slate-700 dark:text-[#cbd5e1]">
              {chk.capacity}
            </td>
            <td className="px-3 py-2.5 font-mono text-right font-semibold tabular-nums text-slate-900 dark:text-[#f1f5f9]">
              {chk.ratio.toFixed(3)}
            </td>
            <td className="px-3 py-2.5 text-center">
              <span
                className={`inline-block rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                  chk.pass
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                    : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400'
                }`}
              >
                {chk.pass ? 'PASS' : 'NG'}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export const TwCompositeTab: React.FC<{
  unit: SteelUnitSystem;
  isDark: boolean;
  onSnapshot?: (data: { input: TwCompositeInput; res: TwCompositeResult }) => void;
}> = ({ unit, isDark, onSnapshot }) => {
  const [input, setInput] = useState<TwCompositeInput>({
    mode: 'beam',
    sectionId: 'RH-588x300x12x20',
    materialId: 'SN490B',
    fcMpa: Number(kgfCm2ToMpa(280).toFixed(4)),
    lengthM: 9.0,
    beamSpacingM: 3.0,
    slabThicknessMm: 150,
    deckRibHeightMm: 50,
    studDiaMm: 19,
    studFuMpa: 450,
    studCountHalfSpan: 24,
    muKNm: 950,
    colK: 1.0,
    srcWidthMm: 700,
    srcDepthMm: 700,
    rebarAreaCm2: 45,
    rebarFyMpa: Number(kgfCm2ToMpa(4200).toFixed(4)),
    puKN: 6500,
  });

  const res = useMemo(() => analyzeTwComposite(input, unit), [input, unit]);

  useEffect(() => {
    onSnapshot?.({ input, res });
  }, [input, res, onSnapshot]);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[340px_1fr]">
      <aside className="space-y-3 rounded-[6px] border border-slate-200 bg-white p-4 dark:border-[#212c3d] dark:bg-[#0f141c]">
        <div className="text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
          台灣 LRFD 第九章：合成構材參數
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'beam', label: '合成梁' },
              { id: 'cft', label: 'CFT 柱' },
              { id: 'src', label: 'SRC 柱' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() =>
                setInput((p) => ({
                  ...p,
                  mode: m.id,
                  sectionId: m.id === 'cft' ? 'BOX-600x600x28' : 'RH-588x300x12x20',
                }))
              }
              className={`rounded-[4px] border px-2 py-1.5 text-xs font-semibold ${
                input.mode === m.id
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#cbd5e1]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="space-y-2.5">
          <div>
            <label className={LABEL_CLS}>鋼骨斷面</label>
            <select
              value={input.sectionId}
              onChange={(e) => setInput((p) => ({ ...p, sectionId: e.target.value }))}
              className={INPUT_CLS}
            >
              {STEEL_SECTIONS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={LABEL_CLS}>鋼材等級</label>
              <select
                value={input.materialId}
                onChange={(e) => setInput((p) => ({ ...p, materialId: e.target.value }))}
                className={INPUT_CLS}
              >
                {STEEL_MATERIALS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={LABEL_CLS}>混凝土 fc&apos; (kgf/cm²)</label>
              <input
                type="number"
                step="10"
                value={toDispStress(input.fcMpa)}
                onChange={(e) => setInput((p) => ({ ...p, fcMpa: fromDispStress(e.target.value, 280) }))}
                className={INPUT_CLS}
              />
            </div>
          </div>

          {input.mode === 'beam' ? (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={LABEL_CLS}>梁跨度 L (m)</label>
                <input
                  type="number"
                  step="0.5"
                  value={input.lengthM}
                  onChange={(e) => setInput((p) => ({ ...p, lengthM: numVal(e.target.value, 9) }))}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>梁中心距 s (m)</label>
                <input
                  type="number"
                  step="0.2"
                  value={input.beamSpacingM}
                  onChange={(e) =>
                    setInput((p) => ({ ...p, beamSpacingM: numVal(e.target.value, 3) }))
                  }
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>樓版總厚 tc (mm)</label>
                <input
                  type="number"
                  value={input.slabThicknessMm}
                  onChange={(e) =>
                    setInput((p) => ({ ...p, slabThicknessMm: numVal(e.target.value, 150) }))
                  }
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>鋼承板肋高 hr (mm)</label>
                <input
                  type="number"
                  value={input.deckRibHeightMm}
                  onChange={(e) =>
                    setInput((p) => ({ ...p, deckRibHeightMm: numVal(e.target.value, 50) }))
                  }
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>剪力釘直徑 (mm)</label>
                <input
                  type="number"
                  value={input.studDiaMm}
                  onChange={(e) =>
                    setInput((p) => ({ ...p, studDiaMm: numVal(e.target.value, 19) }))
                  }
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>半跨剪力釘數</label>
                <input
                  type="number"
                  value={input.studCountHalfSpan}
                  onChange={(e) =>
                    setInput((p) => ({ ...p, studCountHalfSpan: numVal(e.target.value, 24) }))
                  }
                  className={INPUT_CLS}
                />
              </div>
              <div className="col-span-2">
                <label className={LABEL_CLS}>設計正彎矩 Mu ({momentUnitOf(unit)})</label>
                <input
                  type="number"
                  step={unit === 'tf-m' ? '1' : '10'}
                  value={toDispForce(input.muKNm, unit)}
                  onChange={(e) =>
                    setInput((p) => ({ ...p, muKNm: fromDispForce(e.target.value, unit, 950) }))
                  }
                  className={INPUT_CLS}
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={LABEL_CLS}>柱長 L (m)</label>
                <input
                  type="number"
                  step="0.2"
                  value={input.lengthM}
                  onChange={(e) => setInput((p) => ({ ...p, lengthM: numVal(e.target.value, 4.2) }))}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>有效長度係數 K</label>
                <input
                  type="number"
                  step="0.05"
                  value={input.colK}
                  onChange={(e) => setInput((p) => ({ ...p, colK: numVal(e.target.value, 1.0) }))}
                  className={INPUT_CLS}
                />
              </div>
              {input.mode === 'src' && (
                <>
                  <div>
                    <label className={LABEL_CLS}>SRC 斷面寬 Bc (mm)</label>
                    <input
                      type="number"
                      value={input.srcWidthMm}
                      onChange={(e) =>
                        setInput((p) => ({ ...p, srcWidthMm: numVal(e.target.value, 700) }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>SRC 斷面深 Hc (mm)</label>
                    <input
                      type="number"
                      value={input.srcDepthMm}
                      onChange={(e) =>
                        setInput((p) => ({ ...p, srcDepthMm: numVal(e.target.value, 700) }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>縱向主筋 Ar (cm²)</label>
                    <input
                      type="number"
                      value={input.rebarAreaCm2}
                      onChange={(e) =>
                        setInput((p) => ({ ...p, rebarAreaCm2: numVal(e.target.value, 45) }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>鋼筋降伏 Fyr (kgf/cm²)</label>
                    <input
                      type="number"
                      step="100"
                      value={toDispStress(input.rebarFyMpa)}
                      onChange={(e) =>
                        setInput((p) => ({ ...p, rebarFyMpa: fromDispStress(e.target.value, 4200) }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                </>
              )}
              <div className="col-span-2">
                <label className={LABEL_CLS}>設計軸壓力 Pu ({forceUnitOf(unit)})</label>
                <input
                  type="number"
                  step={unit === 'tf-m' ? '5' : '50'}
                  value={toDispForce(input.puKN, unit)}
                  onChange={(e) =>
                    setInput((p) => ({ ...p, puKN: fromDispForce(e.target.value, unit, 6500) }))
                  }
                  className={INPUT_CLS}
                />
              </div>
            </div>
          )}
        </div>
      </aside>

      <section className="space-y-4 min-w-0">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
            <div className="text-[11px] text-slate-500 dark:text-[#8494a7]">控制比值 (D/C)</div>
            <div
              className={`mt-1 font-mono text-2xl font-bold ${
                res.overallPass
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {res.governingRatio.toFixed(3)}
            </div>
          </div>
          <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
            <div className="text-[11px] text-slate-500 dark:text-[#8494a7]">
              {input.mode === 'beam' ? '合成度' : '修正降伏應力 Fmy'}
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-slate-950 dark:text-[#f1f5f9]">
              {input.mode === 'beam'
                ? `${((res.compositeDegree ?? 0) * 100).toFixed(1)}%`
                : formatStress(res.fmyMpa ?? 0, 0)}
            </div>
          </div>
          <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
            <div className="text-[11px] text-slate-500 dark:text-[#8494a7]">
              {input.mode === 'beam' ? '有效翼寬 beff' : '鋼骨斷面積比 As/Ag'}
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-slate-950 dark:text-[#f1f5f9]">
              {input.mode === 'beam'
                ? `${(res.beffMm ?? 0).toFixed(0)} mm`
                : `${(res.steelRatioPct ?? 0).toFixed(2)}%`}
            </div>
          </div>
        </div>
        <TwCompositeDiagram input={input} result={res} isDark={isDark} />
        <CheckListTable checks={res.checks} />
        <SteelCalcProcessPanel
          subtitle={`台灣 LRFD 第九章 · ${res.sectionName} (${res.materialName})`}
          steps={buildCompositeCalcSteps(input, res, unit)}
        />
      </section>
    </div>
  );
};

export const TwConcentratedForceTab: React.FC<{
  unit: SteelUnitSystem;
  isDark: boolean;
  onSnapshot?: (data: { input: TwConcentratedForceInput; res: TwConcentratedForceResult }) => void;
}> = ({ unit, isDark, onSnapshot }) => {
  const [input, setInput] = useState<TwConcentratedForceInput>({
    sectionId: 'RH-588x300x12x20',
    materialId: 'SN490B',
    ruKN: 650,
    bearingLengthMm: 150,
    location: 'end',
    doubleSidedCompression: true,
    isTensionLoad: true,
  });

  const res = useMemo(() => analyzeTwConcentratedForce(input, unit), [input, unit]);

  useEffect(() => {
    onSnapshot?.({ input, res });
  }, [input, res, onSnapshot]);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[340px_1fr]">
      <aside className="space-y-3 rounded-[6px] border border-slate-200 bg-white p-4 dark:border-[#212c3d] dark:bg-[#0f141c]">
        <div className="text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
          台灣 LRFD 第十一章 §11.2：集中力檢核
        </div>
        <div className="space-y-2.5">
          <div>
            <label className={LABEL_CLS}>構材斷面</label>
            <select
              value={input.sectionId}
              onChange={(e) => setInput((p) => ({ ...p, sectionId: e.target.value }))}
              className={INPUT_CLS}
            >
              {STEEL_SECTIONS.filter((s) => s.category !== 'BOX').map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={LABEL_CLS}>鋼材等級</label>
              <select
                value={input.materialId}
                onChange={(e) => setInput((p) => ({ ...p, materialId: e.target.value }))}
                className={INPUT_CLS}
              >
                {STEEL_MATERIALS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={LABEL_CLS}>作用位置</label>
              <select
                value={input.location}
                onChange={(e) =>
                  setInput((p) => ({ ...p, location: e.target.value as 'interior' | 'end' }))
                }
                className={INPUT_CLS}
              >
                <option value="end">構材端部 (&lt; d/2)</option>
                <option value="interior">構材中段 (≥ d)</option>
              </select>
            </div>
            <div>
              <label className={LABEL_CLS}>設計集中力 Ru ({forceUnitOf(unit)})</label>
              <input
                type="number"
                step={unit === 'tf-m' ? '1' : '10'}
                value={toDispForce(input.ruKN, unit)}
                onChange={(e) =>
                  setInput((p) => ({ ...p, ruKN: fromDispForce(e.target.value, unit, 650) }))
                }
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>承壓支承長 N (mm)</label>
              <input
                type="number"
                value={input.bearingLengthMm}
                onChange={(e) =>
                  setInput((p) => ({ ...p, bearingLengthMm: numVal(e.target.value, 150) }))
                }
                className={INPUT_CLS}
              />
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-[#cbd5e1]">
            <input
              type="checkbox"
              checked={input.isTensionLoad}
              onChange={(e) => setInput((p) => ({ ...p, isTensionLoad: e.target.checked }))}
            />
            檢核翼板局部彎曲（受拉集中力 §11.2.2）
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-[#cbd5e1]">
            <input
              type="checkbox"
              checked={input.doubleSidedCompression}
              onChange={(e) =>
                setInput((p) => ({ ...p, doubleSidedCompression: e.target.checked }))
              }
            />
            檢核腹板受壓挫屈（雙側相對壓力 §11.2.6）
          </label>
        </div>
      </aside>

      <section className="space-y-4 min-w-0">
        <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
          <div className="text-[11px] text-slate-500 dark:text-[#8494a7]">
            集中力控制比值（若 NG 須設置成對橫向加勁板 §11.2.8）
          </div>
          <div
            className={`mt-1 font-mono text-2xl font-bold ${
              res.overallPass
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {res.governingRatio.toFixed(3)} · {res.overallPass ? 'PASS' : '須設加勁板'}
          </div>
        </div>
        <TwConcentratedForceDiagram input={input} result={res} unit={unit} isDark={isDark} />
        <CheckListTable checks={res.checks} />
        <SteelCalcProcessPanel
          subtitle={`台灣 LRFD §11.2 · ${res.sectionName} (${res.materialName})`}
          steps={buildConcentratedCalcSteps(input, res, unit)}
        />
      </section>
    </div>
  );
};

export const TwLoadCombServiceTab: React.FC<{
  unit: SteelUnitSystem;
  isDark: boolean;
  onSnapshot?: (data: { input: TwLoadCombServiceInput; res: TwLoadCombServiceResult }) => void;
}> = ({ unit, isDark, onSnapshot }) => {
  const [input, setInput] = useState<TwLoadCombServiceInput>({
    deadLoad: 120,
    liveLoad: 80,
    windLoad: 65,
    seismicLoad: 140,
    highLiveLoadFactor: false,
    sectionId: 'RH-588x300x12x20',
    materialId: 'SN490B',
    spanM: 9.0,
    wDeadKNPerM: 18,
    wLiveKNPerM: 12,
    liveDeflLimitDenom: 360,
    totalDeflLimitDenom: 240,
  });

  const res = useMemo(() => analyzeTwLoadCombAndService(input), [input]);

  useEffect(() => {
    onSnapshot?.({ input, res });
  }, [input, res, onSnapshot]);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[340px_1fr]">
      <aside className="space-y-4 rounded-[6px] border border-slate-200 bg-white p-4 dark:border-[#212c3d] dark:bg-[#0f141c]">
        <div className="space-y-2.5">
          <div className="text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
            第二章 §2.2：LRFD 載重組合
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={LABEL_CLS}>靜載重 D</label>
              <input
                type="number"
                value={input.deadLoad}
                onChange={(e) => setInput((p) => ({ ...p, deadLoad: numVal(e.target.value, 0) }))}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>活載重 L</label>
              <input
                type="number"
                value={input.liveLoad}
                onChange={(e) => setInput((p) => ({ ...p, liveLoad: numVal(e.target.value, 0) }))}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>風力載重 W</label>
              <input
                type="number"
                value={input.windLoad}
                onChange={(e) => setInput((p) => ({ ...p, windLoad: numVal(e.target.value, 0) }))}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>地震力 E (αy=1.0)</label>
              <input
                type="number"
                value={input.seismicLoad}
                onChange={(e) => setInput((p) => ({ ...p, seismicLoad: numVal(e.target.value, 0) }))}
                className={INPUT_CLS}
              />
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-[#cbd5e1]">
            <input
              type="checkbox"
              checked={input.highLiveLoadFactor}
              onChange={(e) =>
                setInput((p) => ({ ...p, highLiveLoadFactor: e.target.checked }))
              }
            />
            車庫 / 公眾場所 / L &gt; 0.5 tonf/m²（式 2.2-3/4 活載係數改 1.0）
          </label>
        </div>

        <div className="space-y-2.5 border-t border-slate-100 pt-3 dark:border-[#212c3d]">
          <div className="text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
            第十一章：簡支梁撓度與振動使用性
          </div>
          <div>
            <label className={LABEL_CLS}>梁斷面</label>
            <select
              value={input.sectionId}
              onChange={(e) => setInput((p) => ({ ...p, sectionId: e.target.value }))}
              className={INPUT_CLS}
            >
              {STEEL_SECTIONS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={LABEL_CLS}>跨度 L (m)</label>
              <input
                type="number"
                step="0.5"
                value={input.spanM}
                onChange={(e) => setInput((p) => ({ ...p, spanM: numVal(e.target.value, 9) }))}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>均佈靜載 wD ({distLoadUnitOf(unit)})</label>
              <input
                type="number"
                step={unit === 'tf-m' ? '0.2' : '1'}
                value={toDispForce(input.wDeadKNPerM, unit)}
                onChange={(e) =>
                  setInput((p) => ({
                    ...p,
                    wDeadKNPerM: fromDispForce(e.target.value, unit, 18),
                  }))
                }
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>均佈活載 wL ({distLoadUnitOf(unit)})</label>
              <input
                type="number"
                step={unit === 'tf-m' ? '0.2' : '1'}
                value={toDispForce(input.wLiveKNPerM, unit)}
                onChange={(e) =>
                  setInput((p) => ({
                    ...p,
                    wLiveKNPerM: fromDispForce(e.target.value, unit, 12),
                  }))
                }
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>活載撓度限值 L/n</label>
              <input
                type="number"
                value={input.liveDeflLimitDenom}
                onChange={(e) =>
                  setInput((p) => ({ ...p, liveDeflLimitDenom: numVal(e.target.value, 360) }))
                }
                className={INPUT_CLS}
              />
            </div>
          </div>
        </div>
      </aside>

      <section className="space-y-4 min-w-0">
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
            <div className="text-[11px] text-slate-500 dark:text-[#8494a7]">
              最大正值控制組合 ({res.maxGoverning.eqRef})
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {res.maxGoverning.value.toFixed(1)}
            </div>
            <div className="text-[11px] font-mono text-slate-500">{res.maxGoverning.formula}</div>
          </div>
          <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
            <div className="text-[11px] text-slate-500 dark:text-[#8494a7]">
              最小／反向控制組合 ({res.minGoverning.eqRef})
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-blue-600 dark:text-[#38bdf8]">
              {res.minGoverning.value.toFixed(1)}
            </div>
            <div className="text-[11px] font-mono text-slate-500">{res.minGoverning.formula}</div>
          </div>
        </div>

        <TwLoadCombServiceDiagram input={input} result={res} unit={unit} isDark={isDark} />

        <div className="overflow-x-auto rounded-[6px] border border-slate-200 bg-white dark:border-[#212c3d] dark:bg-[#0f141c]">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#94a3b8]">
                <th className="px-3 py-2 font-mono">規範式號</th>
                <th className="px-3 py-2 font-mono">載重組合</th>
                <th className="px-3 py-2 font-mono text-right">組合結果</th>
                <th className="px-3 py-2 text-center">狀態</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#212c3d]">
              {res.combinations.map((row) => (
                <tr key={row.eqRef}>
                  <td className="px-3 py-2 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                    {row.eqRef}
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-800 dark:text-[#cbd5e1]">
                    {row.formula}
                  </td>
                  <td className="px-3 py-2 font-mono text-right font-semibold tabular-nums text-slate-900 dark:text-[#f1f5f9]">
                    {row.value.toFixed(2)}
                  </td>
                  <td className="px-3 py-2 text-center font-mono text-[10px]">
                    {row.isMaxGoverning && (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                        MAX 控制
                      </span>
                    )}
                    {row.isMinGoverning && (
                      <span className="ml-1 rounded bg-blue-100 px-1.5 py-0.5 font-bold text-blue-700 dark:bg-sky-950/60 dark:text-[#38bdf8]">
                        MIN 控制
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <CheckListTable checks={res.checks} />
        <SteelCalcProcessPanel
          subtitle="台灣 LRFD 第二章 §2.2 載重組合與第十一章使用性"
          steps={buildLoadCombServiceCalcSteps(input, res, unit)}
        />
      </section>
    </div>
  );
};


export const TwConnDetailTab: React.FC<{
  unit: SteelUnitSystem;
  isDark: boolean;
  onSnapshot?: (data: { input: TwConnDetailInput; res: TwConnDetailResult }) => void;
}> = ({ unit, isDark, onSnapshot }) => {
  const [input, setInput] = useState<TwConnDetailInput>({
    mode: 'prying',
    materialId: 'SN490B',
    boltTensionKN: 140,
    boltDiaMm: 22,
    boltFntMpa: 735.5,
    plateThicknessMm: 20,
    tributaryWidthMm: 90,
    distBMm: 45,
    distAMm: 40,
    pinTensionKN: 450,
    pinPlateThicknessMm: 20,
    pinPlateWidthMm: 180,
    pinDiaMm: 50,
    pinEndDistMm: 75,
  });

  const res = useMemo(() => analyzeTwConnDetail(input, unit), [input, unit]);

  useEffect(() => {
    onSnapshot?.({ input, res });
  }, [input, res, onSnapshot]);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[340px_1fr]">
      <aside className="space-y-3 rounded-[6px] border border-slate-200 bg-white p-4 dark:border-[#212c3d] dark:bg-[#0f141c]">
        <div className="text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
          台灣 LRFD 接合細部：撬力／端板／樞接
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: 'prying', label: '端板受拉撬力' },
              { id: 'pin', label: '樞接構材 (§5.4)' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setInput((p) => ({ ...p, mode: m.id }))}
              className={`rounded-[4px] border px-2 py-1.5 text-xs font-semibold ${
                input.mode === m.id
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#cbd5e1]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div>
          <label className={LABEL_CLS}>板材鋼種</label>
          <select
            value={input.materialId}
            onChange={(e) => setInput((p) => ({ ...p, materialId: e.target.value }))}
            className={INPUT_CLS}
          >
            {STEEL_MATERIALS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id}
              </option>
            ))}
          </select>
        </div>

        {input.mode === 'prying' ? (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={LABEL_CLS}>單栓外拉力 T ({forceUnitOf(unit)})</label>
              <input
                type="number"
                step={unit === 'tf-m' ? '1' : '5'}
                value={toDispForce(input.boltTensionKN, unit)}
                onChange={(e) =>
                  setInput((p) => ({
                    ...p,
                    boltTensionKN: fromDispForce(e.target.value, unit, 140),
                  }))
                }
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>螺栓直徑 db (mm)</label>
              <input
                type="number"
                value={input.boltDiaMm}
                onChange={(e) => setInput((p) => ({ ...p, boltDiaMm: numVal(e.target.value, 22) }))}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>端板厚度 tp (mm)</label>
              <input
                type="number"
                value={input.plateThicknessMm}
                onChange={(e) =>
                  setInput((p) => ({ ...p, plateThicknessMm: numVal(e.target.value, 20) }))
                }
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>單栓有效寬度 p (mm)</label>
              <input
                type="number"
                value={input.tributaryWidthMm}
                onChange={(e) =>
                  setInput((p) => ({ ...p, tributaryWidthMm: numVal(e.target.value, 90) }))
                }
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>距翼板面 b (mm)</label>
              <input
                type="number"
                value={input.distBMm}
                onChange={(e) => setInput((p) => ({ ...p, distBMm: numVal(e.target.value, 45) }))}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>距板邊緣 a (mm)</label>
              <input
                type="number"
                value={input.distAMm}
                onChange={(e) => setInput((p) => ({ ...p, distAMm: numVal(e.target.value, 40) }))}
                className={INPUT_CLS}
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2">
              <label className={LABEL_CLS}>樞接設計軸拉力 Tu ({forceUnitOf(unit)})</label>
              <input
                type="number"
                step={unit === 'tf-m' ? '1' : '10'}
                value={toDispForce(input.pinTensionKN, unit)}
                onChange={(e) =>
                  setInput((p) => ({
                    ...p,
                    pinTensionKN: fromDispForce(e.target.value, unit, 450),
                  }))
                }
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>樞接板厚 t (mm)</label>
              <input
                type="number"
                value={input.pinPlateThicknessMm}
                onChange={(e) =>
                  setInput((p) => ({ ...p, pinPlateThicknessMm: numVal(e.target.value, 20) }))
                }
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>樞接板寬 w (mm)</label>
              <input
                type="number"
                value={input.pinPlateWidthMm}
                onChange={(e) =>
                  setInput((p) => ({ ...p, pinPlateWidthMm: numVal(e.target.value, 180) }))
                }
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>樞梢直徑 d (mm)</label>
              <input
                type="number"
                value={input.pinDiaMm}
                onChange={(e) => setInput((p) => ({ ...p, pinDiaMm: numVal(e.target.value, 50) }))}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>孔邊至端距 a (mm)</label>
              <input
                type="number"
                value={input.pinEndDistMm}
                onChange={(e) => setInput((p) => ({ ...p, pinEndDistMm: numVal(e.target.value, 75) }))}
                className={INPUT_CLS}
              />
            </div>
          </div>
        )}
      </aside>

      <section className="space-y-4 min-w-0">
        <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
          <div className="text-[11px] text-slate-500 dark:text-[#8494a7]">控制檢核比值 (D/C)</div>
          <div
            className={`mt-1 font-mono text-2xl font-bold ${
              res.overallPass
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {res.governingRatio.toFixed(3)} · {res.overallPass ? 'PASS' : 'NG'}
          </div>
        </div>
        <TwConnDetailDiagram input={input} result={res} unit={unit} isDark={isDark} />
        <CheckListTable checks={res.checks} />
        <SteelCalcProcessPanel
          subtitle={input.mode === 'prying' ? '台灣 LRFD 第十章 端板受拉撬力效應' : '台灣 LRFD 第五章 §5.4 樞接構材'}
          steps={buildConnDetailCalcSteps(input, res, unit)}
        />
      </section>
    </div>
  );
};
