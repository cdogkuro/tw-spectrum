import React, { useMemo, useState } from 'react';
import { CheckCircle2, AlertTriangle, Play } from 'lucide-react';
import { MathBlock } from '../../frame/components/MathFormula';
import type {
  ElementRole3D,
  Fem3DAnalysisResult,
  LoadCaseKey3D,
  UnitSystem3D,
} from '../types/fem3d';

interface Fem3DModalSpectrumViewProps {
  result: Fem3DAnalysisResult;
  unitSystem: UnitSystem3D;
  activeModeIndex: number;
  onAnimateModeIn3D: (modeIndex: number) => void;
}

const TF_DIV = 9.80665;

export const Fem3DModalSpectrumView: React.FC<Fem3DModalSpectrumViewProps> = ({
  result,
  unitSystem,
  activeModeIndex,
  onAnimateModeIn3D,
}) => {
  const isTf = unitSystem === 'tf-m';
  const fUnit = isTf ? 'tf' : 'kN';
  const fScale = isTf ? 1 / TF_DIV : 1;
  const spec = result.spectrumSummary;

  return (
    <div className="space-y-4">
      {/* Top Spectrum & §3.6 Base Shear Scaling Comparison */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,0.65fr)] gap-4">
        {/* Taiwan Design Spectrum Curve with Modal Periods Plotted */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                台灣耐震設計反應譜與各階模態週期對應圖
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {spec.locationLabel} · {spec.soilLabel} · S_DS={spec.Sds.toFixed(3)} · S_D1=
                {spec.Sd1.toFixed(3)} · T0={spec.T0.toFixed(3)}s · ξ={spec.dampingPct}%
                {spec.nearFaultActive ? ` · 近斷層：${spec.nearFaultSummary}` : ''}
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              點擊振態點可跳轉 3D 播放
            </span>
          </div>

          <TaiwanSpectrumOverlaySvg
            result={result}
            activeModeIndex={activeModeIndex}
            onSelectMode={onAnimateModeIn3D}
          />
        </div>

        {/* §3.3 Base Shear Scaling Verification Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between space-y-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              耐震規範 §3.3 動力基底剪力標定
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              下限比例：{(spec.minDynamicRatio * 100).toFixed(0)}% V_static（
              {spec.minDynamicRatio >= 0.99 ? '不規則建築' : '規則建築'}）· 控制：{spec.controllingStaticLabel}
            </p>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs font-mono tabular-nums">
            <div className="py-1.5 flex justify-between">
              <span className="font-sans text-slate-500 dark:text-slate-400">有效地震重量 W</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {(result.totalSeismicWeightKN * fScale).toFixed(1)} {fUnit}
              </span>
            </div>
            <div className="py-1.5 flex justify-between">
              <span className="font-sans text-slate-500 dark:text-slate-400">
                模組 01 三水準 (V / V* / Vm)
              </span>
              <span className="text-slate-700 dark:text-slate-300">
                {(spec.VdesignKN * fScale).toFixed(1)} / {(spec.VstarKN * fScale).toFixed(1)} /{' '}
                {(spec.VmceKN * fScale).toFixed(1)} {fUnit}
              </span>
            </div>
            <div className="py-1.5 flex justify-between">
              <span className="font-sans text-slate-500 dark:text-slate-400">
                靜力控制剪力 Vd (T={spec.TstaticUsed.toFixed(3)}s, Ta={spec.Ta.toFixed(3)}s)
              </span>
              <span className="font-bold text-slate-900 dark:text-white">
                {(spec.VstaticKN * fScale).toFixed(1)} {fUnit}
              </span>
            </div>
            <div className="py-1.5 flex justify-between">
              <span className="font-sans text-slate-500 dark:text-slate-400">
                原始動力剪力 Vdx / Vdy
              </span>
              <span className="text-slate-700 dark:text-slate-300">
                {(spec.VdynRawX_KN * fScale).toFixed(1)} / {(spec.VdynRawY_KN * fScale).toFixed(1)}{' '}
                {fUnit}
              </span>
            </div>
            <div className="py-1.5 flex justify-between">
              <span className="font-sans text-slate-500 dark:text-slate-400">
                規範放大係數 Sx / Sy
              </span>
              <span className="font-bold text-amber-600 dark:text-amber-400">
                {spec.scaleFactorX.toFixed(3)}× / {spec.scaleFactorY.toFixed(3)}×
              </span>
            </div>
            <div className="py-1.5 flex justify-between">
              <span className="font-sans text-slate-500 dark:text-slate-400">
                標定後設計動力剪力 Vx / Vy
              </span>
              <span className="font-bold text-blue-600 dark:text-sky-400">
                {(spec.VdynScaledX_KN * fScale).toFixed(1)} /{' '}
                {(spec.VdynScaledY_KN * fScale).toFixed(1)} {fUnit}
              </span>
            </div>
          </div>

          <div
            className={`rounded-lg border px-3 py-2 text-xs flex items-center gap-2 ${
              result.passes90PctMassRule
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-amber-200 bg-amber-50/70 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300'
            }`}
          >
            {result.passes90PctMassRule ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>
              有效質量累計：X {result.totalCumMassRatioX.toFixed(1)}% · Y{' '}
              {result.totalCumMassRatioY.toFixed(1)}%（
              {result.passes90PctMassRule ? '達規範 ≥ 90%' : '未達 90%'}）
            </span>
          </div>
        </div>
      </div>

      {/* Modal Participation Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            模態分析與有效質量參與比表（共提取 {result.modes.length} 階）
          </h3>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            Guyan 靜力縮減 ({result.masterMassDofs} 主質量自由度 / {result.freeDofs} 自由度) ·{' '}
            {result.solveTimeMs} ms
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3 text-left font-semibold">振態</th>
                <th className="py-2.5 px-2 text-right font-semibold">週期 T (s)</th>
                <th className="py-2.5 px-2 text-right font-semibold">頻率 f (Hz)</th>
                <th className="py-2.5 px-2 text-center font-semibold">主導行為</th>
                <th className="py-2.5 px-2 text-right font-semibold">Mx* (%)</th>
                <th className="py-2.5 px-2 text-right font-semibold">My* (%)</th>
                <th className="py-2.5 px-2 text-right font-semibold">ΣMx* (%)</th>
                <th className="py-2.5 px-2 text-right font-semibold">ΣMy* (%)</th>
                <th className="py-2.5 px-2 text-right font-semibold">Sa,D (g)</th>
                <th className="py-2.5 px-2 text-right font-semibold">Sa,des (g)</th>
                <th className="py-2.5 px-2 text-right font-semibold">Vx ({fUnit})</th>
                <th className="py-2.5 px-2 text-right font-semibold">Vy ({fUnit})</th>
                <th className="py-2.5 px-3 text-right font-semibold">3D 檢視</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
              {result.modes.map((m, idx) => (
                <tr
                  key={m.modeNumber}
                  className={
                    activeModeIndex === idx
                      ? 'bg-blue-50/60 dark:bg-blue-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }
                >
                  <td className="py-2 px-3 font-bold text-slate-900 dark:text-white">
                    Mode {m.modeNumber}
                  </td>
                  <td className="py-2 px-2 text-right font-bold text-blue-700 dark:text-sky-400">
                    {m.periodSec.toFixed(4)}
                  </td>
                  <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-300">
                    {m.freqHz.toFixed(3)}
                  </td>
                  <td className="py-2 px-2 text-center font-sans text-slate-700 dark:text-slate-200">
                    {m.dominantType}
                  </td>
                  <td className="py-2 px-2 text-right">{m.massRatioX.toFixed(1)}%</td>
                  <td className="py-2 px-2 text-right">{m.massRatioY.toFixed(1)}%</td>
                  <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-300">
                    {m.cumMassRatioX.toFixed(1)}%
                  </td>
                  <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-300">
                    {m.cumMassRatioY.toFixed(1)}%
                  </td>
                  <td className="py-2 px-2 text-right">{m.SaElasticG.toFixed(3)}</td>
                  <td className="py-2 px-2 text-right font-semibold text-amber-700 dark:text-amber-400">
                    {m.SaDesignG.toFixed(3)}
                  </td>
                  <td className="py-2 px-2 text-right">
                    {(m.modalBaseShearX * fScale).toFixed(1)}
                  </td>
                  <td className="py-2 px-2 text-right">
                    {(m.modalBaseShearY * fScale).toFixed(1)}
                  </td>
                  <td className="py-2 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => onAnimateModeIn3D(idx)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-blue-200 dark:border-sky-800 text-[11px] font-sans font-semibold text-blue-700 dark:text-sky-300 hover:bg-blue-50 dark:hover:bg-sky-950/60 cursor-pointer"
                    >
                      <Play className="h-3 w-3" />
                      播放
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* CQC Theory Reference */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2 text-xs text-slate-700 dark:text-slate-300">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          3D 動力反應譜 CQC 振態組合與規範標定公式
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <MathBlock tex="R_{\text{CQC}} = \sqrt{\sum_{i=1}^m \sum_{j=1}^m \rho_{ij}\, R_i R_j}, \quad \rho_{ij} = \frac{8\xi^2(1+r)r^{3/2}}{(1-r^2)^2 + 4\xi^2 r(1+r)^2}" />
          <MathBlock tex="S_{a,\text{design}}(T_n) = \frac{I}{1.4\,\alpha_y}\left(\frac{S_{aD}(T_n)}{F_u(T_n)}\right)_m, \quad V_{d,\text{scaled}} \ge \begin{cases} 0.9\,V & (\text{規則 §3.3}) \\ 1.0\,V & (\text{不規則 §3.3}) \end{cases}" />
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// Story Drift & Element End Forces View
// ============================================================================

interface Fem3DForcesStoriesViewProps {
  result: Fem3DAnalysisResult;
  unitSystem: UnitSystem3D;
  activeLoadCase: LoadCaseKey3D;
  onChangeActiveLoadCase: (lc: LoadCaseKey3D) => void;
  onInspectElementIn3D: (elId: string) => void;
}

const LOAD_CASE_NAMES: Record<LoadCaseKey3D, string> = {
  gravity: '靜載重 D',
  rsa_x: '反應譜 Ex（標定後）',
  rsa_y: '反應譜 Ey（標定後）',
  combo_xy: '1.2D + 1.0Ex + 0.3Ey',
  combo_yx: '1.2D + 0.3Ex + 1.0Ey',
};

export const Fem3DForcesStoriesView: React.FC<Fem3DForcesStoriesViewProps> = ({
  result,
  unitSystem,
  activeLoadCase,
  onChangeActiveLoadCase,
  onInspectElementIn3D,
}) => {
  const [roleFilter, setRoleFilter] = useState<'all' | ElementRole3D>('all');
  const isTf = unitSystem === 'tf-m';
  const fUnit = isTf ? 'tf' : 'kN';
  const mUnit = isTf ? 'tf·m' : 'kN·m';
  const fScale = isTf ? 1 / TF_DIV : 1;

  const filteredForces = useMemo(() => {
    const list = result.elementForces[activeLoadCase] ?? [];
    if (roleFilter === 'all') return list;
    return list.filter((f) => f.role === roleFilter);
  }, [result.elementForces, activeLoadCase, roleFilter]);

  return (
    <div className="space-y-4">
      {/* Story Shear & Drift Ratio Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              各樓層反應譜層剪力與層間變位角檢核
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              各階模態層剪力、層間變位與樓板扭轉經 CQC/SRSS 組合並依規範 §3.3 標定（變位角限值 0.005 = 5.0‰）
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3 text-left font-semibold">樓層</th>
                <th className="py-2.5 px-2 text-center font-semibold">橫隔版</th>
                <th className="py-2.5 px-2 text-right font-semibold">高程 Z (m)</th>
                <th className="py-2.5 px-2 text-right font-semibold">樓層重 ({fUnit})</th>
                <th className="py-2.5 px-2 text-right font-semibold">X 層剪力 ({fUnit})</th>
                <th className="py-2.5 px-2 text-right font-semibold">Y 層剪力 ({fUnit})</th>
                <th className="py-2.5 px-2 text-right font-semibold">X 位移 (mm)</th>
                <th className="py-2.5 px-2 text-right font-semibold">Y 位移 (mm)</th>
                <th className="py-2.5 px-2 text-right font-semibold">扭轉 (mrad)</th>
                <th className="py-2.5 px-2 text-right font-semibold">X 變位角 (‰)</th>
                <th className="py-2.5 px-3 text-right font-semibold">Y 變位角 (‰)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
              {[...result.stories].reverse().map((s) => (
                <tr key={s.levelIndex} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-2 px-3 font-bold text-slate-900 dark:text-white">{s.label}</td>
                  <td className="py-2 px-2 text-center font-sans">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        s.isRigidDiaphragm
                          ? 'bg-cyan-100 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {s.isRigidDiaphragm ? '剛性' : '撓性'}
                    </span>
                  </td>
                  <td className="py-2 px-2 text-right">{s.elevationM.toFixed(2)}</td>
                  <td className="py-2 px-2 text-right">{(s.storyWeightKN * fScale).toFixed(1)}</td>
                  <td className="py-2 px-2 text-right font-semibold text-blue-700 dark:text-sky-400">
                    {(s.shearX_KN * fScale).toFixed(1)}
                  </td>
                  <td className="py-2 px-2 text-right font-semibold text-cyan-700 dark:text-cyan-400">
                    {(s.shearY_KN * fScale).toFixed(1)}
                  </td>
                  <td className="py-2 px-2 text-right">{s.dispX_mm.toFixed(2)}</td>
                  <td className="py-2 px-2 text-right">{s.dispY_mm.toFixed(2)}</td>
                  <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-300">
                    {(s.rotZ_mrad ?? 0).toFixed(3)}
                  </td>
                  <td
                    className={`py-2 px-2 text-right font-bold ${
                      s.driftOkX
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {(s.driftRatioX * 1000).toFixed(2)}‰ {s.driftOkX ? '●' : '✖'}
                  </td>
                  <td
                    className={`py-2 px-3 text-right font-bold ${
                      s.driftOkY
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {(s.driftRatioY * 1000).toFixed(2)}‰ {s.driftOkY ? '●' : '✖'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3D Element 6-DOF End Forces Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            3D 空間桿件設計內力明細（共 {filteredForces.length} 根）
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={activeLoadCase}
              onChange={(e) => onChangeActiveLoadCase(e.target.value as LoadCaseKey3D)}
              className="text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-slate-800 dark:text-slate-100"
            >
              {(Object.keys(LOAD_CASE_NAMES) as LoadCaseKey3D[]).map((k) => (
                <option key={k} value={k}>
                  {LOAD_CASE_NAMES[k]}
                </option>
              ))}
            </select>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5 text-[11px]">
              {(
                [
                  { id: 'all', label: '全部' },
                  { id: 'column', label: '柱' },
                  { id: 'beam', label: '梁' },
                  { id: 'brace', label: '斜撐' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRoleFilter(opt.id)}
                  className={`px-2 py-1 font-semibold rounded-md cursor-pointer ${
                    roleFilter === opt.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 px-3 text-left font-semibold">桿件</th>
                <th className="py-2 px-2 text-center font-semibold">類型</th>
                <th className="py-2 px-2 text-center font-semibold">起訖節點</th>
                <th className="py-2 px-2 text-right font-semibold">長度 (m)</th>
                <th className="py-2 px-2 text-right font-semibold">軸力 N ({fUnit})</th>
                <th className="py-2 px-2 text-right font-semibold">剪力 Vy ({fUnit})</th>
                <th className="py-2 px-2 text-right font-semibold">剪力 Vz ({fUnit})</th>
                <th className="py-2 px-2 text-right font-semibold">扭矩 T ({mUnit})</th>
                <th className="py-2 px-2 text-right font-semibold">彎矩 My ({mUnit})</th>
                <th className="py-2 px-3 text-right font-semibold">彎矩 Mz ({mUnit})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
              {filteredForces.map((f) => {
                const roleLabel =
                  f.role === 'column' ? '柱' : f.role === 'beam' ? '梁' : '斜撐';
                return (
                  <tr
                    key={f.elementId}
                    onClick={() => onInspectElementIn3D(f.elementId)}
                    className="hover:bg-blue-50/50 dark:hover:bg-blue-950/30 cursor-pointer"
                  >
                    <td className="py-1.5 px-3 font-bold text-blue-700 dark:text-sky-400">
                      {f.elementId}
                    </td>
                    <td className="py-1.5 px-2 text-center font-sans text-slate-600 dark:text-slate-300">
                      {roleLabel}
                    </td>
                    <td className="py-1.5 px-2 text-center text-slate-500 dark:text-slate-400">
                      {f.iNodeId}→{f.jNodeId}
                    </td>
                    <td className="py-1.5 px-2 text-right">{f.length.toFixed(2)}</td>
                    <td className="py-1.5 px-2 text-right font-semibold">
                      {(f.maxAxial * fScale).toFixed(1)}
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      {(Math.max(Math.abs(f.Vyi), Math.abs(f.Vyj)) * fScale).toFixed(1)}
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      {(Math.max(Math.abs(f.Vzi), Math.abs(f.Vzj)) * fScale).toFixed(1)}
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      {(Math.max(Math.abs(f.Ti), Math.abs(f.Tj)) * fScale).toFixed(2)}
                    </td>
                    <td className="py-1.5 px-2 text-right font-semibold text-slate-900 dark:text-white">
                      {(Math.max(Math.abs(f.Myi), Math.abs(f.Myj)) * fScale).toFixed(1)}
                    </td>
                    <td className="py-1.5 px-3 text-right font-semibold text-slate-900 dark:text-white">
                      {(Math.max(Math.abs(f.Mzi), Math.abs(f.Mzj)) * fScale).toFixed(1)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// Sub-Component: Taiwan Response Spectrum SVG with Modal Period Overlay
// ============================================================================

const TaiwanSpectrumOverlaySvg: React.FC<{
  result: Fem3DAnalysisResult;
  activeModeIndex: number;
  onSelectMode: (idx: number) => void;
}> = ({ result, activeModeIndex, onSelectMode }) => {
  const W = 620;
  const H = 250;
  const padL = 48;
  const padR = 22;
  const padT = 22;
  const padB = 34;

  const curve = result.spectrumSummary.curve;
  const maxT = Math.max(2.5, ...result.modes.map((m) => m.periodSec * 1.15));
  const maxSa = Math.max(
    0.5,
    ...curve.map((c) => c.SaElastic),
    ...result.modes.map((m) => m.SaElasticG)
  ) * 1.12;

  const toX = (T: number) => padL + (Math.min(maxT, T) / maxT) * (W - padL - padR);
  const toY = (Sa: number) => H - padB - (Sa / maxSa) * (H - padT - padB);

  const elasticPath = curve
    .filter((c) => c.T <= maxT)
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${toX(c.T).toFixed(1)} ${toY(c.SaElastic).toFixed(1)}`)
    .join(' ');
  const designPath = curve
    .filter((c) => c.T <= maxT)
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${toX(c.T).toFixed(1)} ${toY(c.SaDesign).toFixed(1)}`)
    .join(' ');

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
      >
        {/* Grid */}
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const val = maxSa * frac;
          const y = toY(val);
          return (
            <g key={frac}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                className={frac === 0 ? 'stroke-slate-300 dark:stroke-slate-500' : 'stroke-slate-200 dark:stroke-slate-700'}
                strokeWidth={frac === 0 ? 1.2 : 1}
                strokeDasharray={frac === 0 ? undefined : '3 3'}
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-600 dark:fill-slate-200 text-[9px] font-mono"
              >
                {val.toFixed(2)}
              </text>
            </g>
          );
        })}

        {[0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0]
          .filter((t) => t <= maxT)
          .map((t) => {
            const x = toX(t);
            return (
              <g key={t}>
                <line
                  x1={x}
                  y1={padT}
                  x2={x}
                  y2={H - padB}
                  className={t === 0 ? 'stroke-slate-300 dark:stroke-slate-500' : 'stroke-slate-200/80 dark:stroke-slate-700/90'}
                  strokeWidth={t === 0 ? 1.2 : 1}
                  strokeDasharray={t === 0 ? undefined : '3 3'}
                />
                <text
                  x={x}
                  y={H - padB + 14}
                  textAnchor="middle"
                  className="fill-slate-600 dark:fill-slate-200 text-[9px] font-mono"
                >
                  {t.toFixed(1)}s
                </text>
              </g>
            );
          })}

        {/* Elastic Spectrum */}
        <path
          d={elasticPath}
          fill="none"
          className="stroke-cyan-600 dark:stroke-cyan-400"
          strokeWidth={1.8}
          strokeDasharray="5 3"
        />

        {/* Design Spectrum (Reduced by Fu & I/1.4αy) */}
        <path d={designPath} fill="none" className="stroke-blue-600 dark:stroke-sky-400" strokeWidth={2.4} />

        {/* Modal Period Pins (Top 6 Modes) */}
        {result.modes.slice(0, 6).map((m, idx) => {
          const mx = toX(m.periodSec);
          const my = toY(m.SaDesignG);
          const isAct = idx === activeModeIndex;
          return (
            <g
              key={m.modeNumber}
              onClick={() => onSelectMode(idx)}
              className="cursor-pointer"
            >
              <line
                x1={mx}
                y1={H - padB}
                x2={mx}
                y2={my}
                stroke={isAct ? '#f59e0b' : '#ef4444'}
                strokeWidth={isAct ? 2 : 1.2}
                strokeDasharray="3 2"
              />
              <circle
                cx={mx}
                cy={my}
                r={isAct ? 5.5 : 4}
                fill={isAct ? '#f59e0b' : '#e11d48'}
                stroke="#ffffff"
                strokeWidth={1.5}
              />
              {idx < 3 && (
                <text
                  x={mx}
                  y={my - 9}
                  textAnchor="middle"
                  className="fill-rose-600 dark:fill-amber-300 text-[9px] font-mono font-bold"
                >
                  T{m.modeNumber}={m.periodSec.toFixed(2)}s
                </text>
              )}
            </g>
          );
        })}

        {/* Labels & Legend */}
        <text x={padL} y={13} className="fill-slate-600 dark:fill-slate-200 text-[9px] font-mono font-medium">
          譜加速度 Sa (g)
        </text>
        <text
          x={W - padR}
          y={H - 5}
          textAnchor="end"
          className="fill-slate-600 dark:fill-slate-200 text-[9px] font-mono font-medium"
        >
          自然週期 T (sec)
        </text>

        <g transform={`translate(${W - 250}, 8)`} className="text-[9px] font-sans">
          <line x1={0} y1={4} x2={16} y2={4} className="stroke-cyan-600 dark:stroke-cyan-400" strokeWidth={1.8} strokeDasharray="4 2" />
          <text x={20} y={7} className="fill-slate-600 dark:fill-slate-200">
            彈性譜 SaD
          </text>
          <line x1={82} y1={4} x2={98} y2={4} className="stroke-blue-600 dark:stroke-sky-400" strokeWidth={2.4} />
          <text x={102} y={7} className="fill-slate-700 dark:fill-slate-100 font-medium">
            設計反應譜 Sa,design
          </text>
        </g>
      </svg>
    </div>
  );
};
