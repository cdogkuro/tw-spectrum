import React from 'react';
import { CheckCircle2, AlertTriangle, Play } from 'lucide-react';
import { G_ACCEL } from '../engine/dynamicsSolver';
import type {
  DynamicsAnalysisResult,
  DynamicsUnitSystem,
} from '../types/dynamics';

interface DynamicsSpectrumRsaViewProps {
  result: DynamicsAnalysisResult;
  unitSystem: DynamicsUnitSystem;
  activeModeIndex: number;
  onAnimateMode: (modeIdx: number) => void;
}

const MODE_COLORS = [
  '#2563eb',
  '#0891b2',
  '#d97706',
  '#e11d48',
  '#7c3aed',
  '#059669',
];

export const DynamicsSpectrumRsaView: React.FC<DynamicsSpectrumRsaViewProps> = ({
  result,
  unitSystem,
  activeModeIndex,
  onAnimateMode,
}) => {
  const isTf = unitSystem === 'tf-m';
  const fUnit = isTf ? 'tf' : 'kN';
  const mUnit = isTf ? 'tf·m' : 'kN·m';
  const fScale = isTf ? 1 / G_ACCEL : 1;
  const spec = result.spectrum;

  return (
    <div className="space-y-4">
      {/* Row 1: Taiwan Spectrum Overlay Curve + §3.3 Comparison Card */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,0.65fr)]">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  01 號模組台灣耐震反應譜與各階模態週期 T_n 對應圖
                </h3>
                <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300">
                  §3.2 單一調整係數 k_adj(T₁) = {spec.dynamicAdjustmentFactor.toFixed(4)}（
                  {spec.dynamicAdjControlKind === 'mce'
                    ? 'VM 主控 · 採 SaM'
                    : spec.dynamicAdjControlKind === 'moderate_min'
                      ? `中小度下限控制 · ${spec.isTaipei ? '3.5' : '4.2'}`
                      : '設計地震基本式'}
                  ）
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {spec.locationLabel} · {spec.soilLabel} ·{' '}
                {spec.dynamicAdjControlKind === 'mce'
                  ? `S_MS=${spec.activeSshort.toFixed(3)} · S_M1=${spec.activeS1.toFixed(3)} · T0M=${spec.activeT0.toFixed(3)}s`
                  : `S_DS=${spec.activeSshort.toFixed(3)} · S_D1=${spec.activeS1.toFixed(3)} · T0=${spec.activeT0.toFixed(3)}s`}{' '}
                · ξ={spec.dampingPct}% · T₁={spec.dynamicT1PlainSymbol}={spec.dynamicT1Sec.toFixed(3)}s · {spec.activeFuSymbol}(T₁)={spec.dynamicFuAtT1.toFixed(3)} · ({spec.activeSpectrumSymbol}/{spec.activeFuSymbol})m={spec.dynamicSaFuModifiedT1.toFixed(4)}
                {spec.nearFaultActive ? ` · 近斷層：${spec.nearFaultSummary}` : ''}
              </p>
            </div>
            <span className="font-mono text-[11px] text-slate-400">
              點擊任一振態點可跳轉播放動畫
            </span>
          </div>

          <TaiwanDynamicsSpectrumSvg
            result={result}
            activeModeIndex={activeModeIndex}
            onSelectMode={onAnimateMode}
          />
        </div>

        {/* §3.3 Dynamic Base Shear Comparison Card */}
        <div className="flex flex-col justify-between space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              SRSS / CQC 基底剪力與規範 §3.3 總橫力調整對照
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              下限門檻：{(spec.minDynamicRatio * 100).toFixed(0)}% V_d（
              {spec.minDynamicRatio >= 0.99 ? '不規則建築' : '規則建築'}）
            </p>
          </div>

          <div className="divide-y divide-slate-100 text-xs font-mono tabular-nums dark:divide-slate-800">
            <div className="flex justify-between py-1.5">
              <span className="font-sans text-slate-500 dark:text-slate-400">總地震重量 W</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {(result.totalWeightKN * fScale).toFixed(1)} {fUnit}
              </span>
            </div>
            <div className="py-1.5 space-y-1">
              <div className="flex justify-between gap-2">
                <span className="font-sans text-slate-500 dark:text-slate-400">
                  01 靜力控制 V_d (T={spec.Tstatic.toFixed(3)}s · {spec.staticPeriodSourceLabel})
                </span>
                <span className="shrink-0 font-bold text-amber-600 dark:text-amber-400">
                  {(spec.VstaticKN * fScale).toFixed(2)} {fUnit}
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-x-2 text-[10px] text-slate-400 dark:text-slate-500">
                <span className={spec.controllingStaticKey === 'V' ? 'font-bold text-amber-600 dark:text-amber-400' : ''}>
                  V={(spec.VdesignKN * fScale).toFixed(2)}
                </span>
                <span className={spec.controllingStaticKey === 'V_star' ? 'font-bold text-amber-600 dark:text-amber-400' : ''}>
                  V*={(spec.VstarKN * fScale).toFixed(2)}
                </span>
                <span className={spec.controllingStaticKey === 'Vm' ? 'font-bold text-amber-600 dark:text-amber-400' : ''}>
                  VM={(spec.VmceKN * fScale).toFixed(2)}
                </span>
              </div>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="font-sans text-slate-500 dark:text-slate-400">未標定 SRSS 基底剪力</span>
              <span className="text-slate-700 dark:text-slate-300">
                {(spec.VdynSrssKN * fScale).toFixed(1)} {fUnit}
              </span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="font-sans text-slate-500 dark:text-slate-400">未標定 CQC 基底剪力</span>
              <span className="text-slate-700 dark:text-slate-300">
                {(spec.VdynCqcKN * fScale).toFixed(1)} {fUnit}
              </span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="font-sans text-slate-500 dark:text-slate-400">保守上限 ABSSUM</span>
              <span className="text-slate-500 dark:text-slate-400">
                {(spec.VdynAbsKN * fScale).toFixed(1)} {fUnit}
              </span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="font-sans font-semibold text-slate-700 dark:text-slate-200">
                §3.3 標定後設計 CQC ({spec.scaleFactorCqc.toFixed(3)}×)
              </span>
              <span className="font-bold text-blue-700 dark:text-sky-400">
                {(spec.VdynScaledCqcKN * fScale).toFixed(1)} {fUnit}
              </span>
            </div>
          </div>

          <div
            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
              result.passes90PctRule
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-300'
                : 'border-amber-200 bg-amber-50/70 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-300'
            }`}
          >
            {result.passes90PctRule ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>
              納入前 {result.includedModesCount} 階振態累計有效質量{' '}
              <strong className="font-mono">{result.cumMassPctIncluded.toFixed(1)}%</strong>（
              {result.passes90PctRule ? '符合 §3.5 ≥ 90% 規範' : '低於 §3.5 90% 下限'}）
            </span>
          </div>
        </div>
      </div>

      {/* Row 2: Modal Participation & Per-Mode Spectral Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            各階自然頻率、振態參與係數 Γ_n、有效模態質量與單振態基底剪力
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <th className="px-3 py-2.5 text-left font-semibold">振態</th>
                <th className="px-2 py-2.5 text-right font-semibold">週期 T (s)</th>
                <th className="px-2 py-2.5 text-right font-semibold">頻率 f (Hz)</th>
                <th className="px-2 py-2.5 text-right font-semibold">ω (rad/s)</th>
                <th className="px-2 py-2.5 text-right font-semibold">參與係數 Γ_n</th>
                <th className="px-2 py-2.5 text-right font-semibold">有效質量 (%)</th>
                <th className="px-2 py-2.5 text-right font-semibold">累計 (%)</th>
                <th className="px-2 py-2.5 text-right font-semibold">{spec.activeSpectrumSymbol} (g)</th>
                <th className="px-2 py-2.5 text-right font-semibold">調整係數 k_adj(T₁)</th>
                <th className="px-2 py-2.5 text-right font-semibold">Sa_設計 (g)</th>
                <th className="px-2 py-2.5 text-right font-semibold">Sd (mm)</th>
                <th className="px-2 py-2.5 text-right font-semibold">Vb_n ({fUnit})</th>
                <th className="px-3 py-2.5 text-center font-semibold">動畫</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
              {result.modes.map((m, idx) => {
                const included = idx < result.includedModesCount;
                const active = idx === activeModeIndex;
                return (
                  <tr
                    key={m.modeNumber}
                    className={`${
                      active
                        ? 'bg-blue-50/70 dark:bg-sky-950/35'
                        : included
                          ? 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          : 'opacity-50'
                    }`}
                  >
                    <td className="px-3 py-2 font-bold text-slate-900 dark:text-white">
                      <span
                        className="mr-1.5 inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: MODE_COLORS[idx % MODE_COLORS.length] }}
                      />
                      Mode {m.modeNumber}
                    </td>
                    <td className="px-2 py-2 text-right font-semibold">{m.periodSec.toFixed(4)}</td>
                    <td className="px-2 py-2 text-right">{m.freqHz.toFixed(3)}</td>
                    <td className="px-2 py-2 text-right">{m.omega.toFixed(2)}</td>
                    <td className="px-2 py-2 text-right">{m.participationFactor.toFixed(3)}</td>
                    <td className="px-2 py-2 text-right font-semibold text-blue-700 dark:text-sky-400">
                      {m.effectiveMassPct.toFixed(2)}%
                    </td>
                    <td className="px-2 py-2 text-right">{m.cumEffectiveMassPct.toFixed(1)}%</td>
                    <td className="px-2 py-2 text-right">{m.SaElasticG.toFixed(3)}</td>
                    <td className="px-2 py-2 text-right text-slate-500 dark:text-slate-400">
                      {m.adjustmentFactor.toFixed(4)}
                    </td>
                    <td className="px-2 py-2 text-right font-semibold">{m.SaDesignG.toFixed(3)}</td>
                    <td className="px-2 py-2 text-right">{m.SdMm.toFixed(2)}</td>
                    <td className="px-2 py-2 text-right font-semibold">
                      {(m.baseShearKN * fScale).toFixed(1)}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <button
                        type="button"
                        onClick={() => onAnimateMode(idx)}
                        className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 font-sans text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 cursor-pointer"
                      >
                        <Play className="h-3 w-3" />
                        <span>播放</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Row 3: Floor-by-Floor SRSS vs CQC vs Static Code Comparison Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            各樓層 SRSS / CQC / 01 靜力法動力地震力、層剪力、傾倒力矩與層間變位檢核表
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            層剪力與傾倒矩依規範 §3.3 套用內力標定（CQC {spec.scaleFactorCqc.toFixed(3)}× / SRSS{' '}
            {spec.scaleFactorSrss.toFixed(3)}×）；位移與層間變位角依規範 §2.15 / §3.5 不受 1.4Ta 上限與 VM 限制檢核（CQC{' '}
            {spec.driftScaleFactorCqc.toFixed(3)}×）。
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <th className="px-3 py-2.5 text-left font-semibold">樓層</th>
                <th className="px-2 py-2.5 text-right font-semibold">CQC 位移 (mm)</th>
                <th className="px-2 py-2.5 text-right font-semibold">SRSS 位移 (mm)</th>
                <th className="px-2 py-2.5 text-right font-semibold">CQC 層剪力 ({fUnit})</th>
                <th className="px-2 py-2.5 text-right font-semibold">SRSS 層剪力 ({fUnit})</th>
                <th className="px-2 py-2.5 text-right font-semibold">01 靜力剪力 ({fUnit})</th>
                <th className="px-2 py-2.5 text-right font-semibold">CQC 傾倒矩 ({mUnit})</th>
                <th className="px-3 py-2.5 text-right font-semibold">§2.15 變位角 (‰)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
              {[...result.stories].reverse().map((s) => (
                <tr key={s.storyIndex} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-3 py-2 font-bold text-slate-900 dark:text-white">{s.label}</td>
                  <td className="px-2 py-2 text-right">{s.driftDispCqcMm.toFixed(2)}</td>
                  <td className="px-2 py-2 text-right text-slate-500 dark:text-slate-400">
                    {s.driftDispSrssMm.toFixed(2)}
                  </td>
                  <td className="px-2 py-2 text-right font-semibold text-blue-700 dark:text-sky-400">
                    {(s.scaledShearCqcKN * fScale).toFixed(1)}
                  </td>
                  <td className="px-2 py-2 text-right font-semibold text-cyan-700 dark:text-cyan-400">
                    {(s.scaledShearSrssKN * fScale).toFixed(1)}
                  </td>
                  <td className="px-2 py-2 text-right text-amber-700 dark:text-amber-400">
                    {(s.shearStaticKN * fScale).toFixed(1)}
                  </td>
                  <td className="px-2 py-2 text-right">
                    {(s.momentCqcKNm * spec.scaleFactorCqc * fScale).toFixed(1)}
                  </td>
                  <td
                    className={`px-3 py-2 text-right font-bold ${
                      s.driftOkCqc
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {(s.driftCheckCqc * 1000).toFixed(2)}‰ {s.driftOkCqc ? '●' : '✖'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

const TaiwanDynamicsSpectrumSvg: React.FC<{
  result: DynamicsAnalysisResult;
  activeModeIndex: number;
  onSelectMode: (idx: number) => void;
}> = ({ result, activeModeIndex, onSelectMode }) => {
  const curve = result.spectrum.curve;
  if (!curve.length) return null;

  const W = 640;
  const H = 250;
  const padL = 48;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxT = Math.max(...curve.map((c) => c.T), 2.5);
  const maxSa = Math.max(...curve.map((c) => Math.max(c.SaElastic, c.SaDesign)), 0.15) * 1.12;

  const sx = (t: number) => padL + (t / maxT) * plotW;
  const sy = (sa: number) => padT + plotH - (sa / maxSa) * plotH;

  const elasticPath = curve
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${sx(p.T).toFixed(1)} ${sy(p.SaElastic).toFixed(1)}`)
    .join(' ');
  const designPath = curve
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${sx(p.T).toFixed(1)} ${sy(p.SaDesign).toFixed(1)}`)
    .join(' ');

  const yTicks = [0, 0.25, 0.5, 0.75, 1.0].map((f) => f * maxSa);
  const xStep = maxT <= 3.5 ? 0.5 : 1.0;
  const xTicks: number[] = [];
  for (let t = 0; t <= maxT + 0.01; t += xStep) xTicks.push(Number(t.toFixed(2)));

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none">
      {/* Horizontal grid */}
      {yTicks.map((val, i) => (
        <g key={`yg-${i}`}>
          <line
            x1={padL}
            y1={sy(val)}
            x2={W - padR}
            y2={sy(val)}
            stroke="currentColor"
            strokeWidth={i === 0 ? 1.2 : 1}
            className={i === 0 ? 'text-slate-400 dark:text-slate-500' : 'text-slate-200 dark:text-slate-700'}
            strokeDasharray={i === 0 ? undefined : '3 3'}
          />
          <text
            x={padL - 6}
            y={sy(val) + 3.5}
            textAnchor="end"
            fontSize={10}
            className="fill-slate-600 dark:fill-slate-200 font-mono"
          >
            {val.toFixed(2)}
          </text>
        </g>
      ))}

      {/* Vertical grid */}
      {xTicks.map((t, i) => (
        <g key={`xg-${i}`}>
          <line
            x1={sx(t)}
            y1={padT}
            x2={sx(t)}
            y2={padT + plotH}
            stroke="currentColor"
            strokeWidth={i === 0 ? 1.2 : 1}
            className={i === 0 ? 'text-slate-400 dark:text-slate-500' : 'text-slate-200 dark:text-slate-700'}
            strokeDasharray={i === 0 ? undefined : '3 3'}
          />
          <text
            x={sx(t)}
            y={H - 12}
            textAnchor="middle"
            fontSize={10}
            className="fill-slate-600 dark:fill-slate-200 font-mono"
          >
            {t.toFixed(1)}s
          </text>
        </g>
      ))}

      {/* Curves */}
      <path d={elasticPath} fill="none" className="stroke-slate-400 dark:stroke-slate-300" strokeWidth={1.8} strokeDasharray="5 3" />
      <path d={designPath} fill="none" className="stroke-blue-600 dark:stroke-sky-400" strokeWidth={2.5} />

      {/* Modal Period Markers */}
      {result.modes.slice(0, 6).map((m, idx) => {
        const px = sx(m.periodSec);
        const py = sy(m.SaDesignG);
        const color = MODE_COLORS[idx % MODE_COLORS.length];
        const isActive = idx === activeModeIndex;
        return (
          <g
            key={`mp-${m.modeNumber}`}
            onClick={() => onSelectMode(idx)}
            className="cursor-pointer"
          >
            <line
              x1={px}
              y1={padT + plotH}
              x2={px}
              y2={py}
              stroke={color}
              strokeWidth={isActive ? 2 : 1.2}
              strokeDasharray="3 2"
              opacity={isActive ? 1 : 0.72}
            />
            <circle
              cx={px}
              cy={py}
              r={isActive ? 6 : 4.5}
              fill={color}
              stroke="#ffffff"
              strokeWidth={1.8}
            />
            <text
              x={px}
              y={Math.max(padT + 10, py - 9)}
              textAnchor="middle"
              fill={color}
              fontSize={10}
              fontWeight={700}
              fontFamily="ui-monospace, monospace"
            >
              T{m.modeNumber}
            </text>
          </g>
        );
      })}

      {/* Legend */}
      <g fontSize={10}>
        <line x1={W - 235} y1={24} x2={W - 211} y2={24} className="stroke-slate-400 dark:stroke-slate-300" strokeWidth={2} strokeDasharray="4 2" />
        <text x={W - 205} y={27} className="fill-slate-600 dark:fill-slate-200">
          彈性譜 {result.spectrum.activeSpectrumSymbol}(T)
        </text>
        <line x1={W - 115} y1={24} x2={W - 91} y2={24} className="stroke-blue-600 dark:stroke-sky-400" strokeWidth={2.5} />
        <text x={W - 85} y={27} className="fill-slate-700 dark:fill-slate-100 font-semibold">
          設計譜 Sa_design(T)
        </text>
      </g>

      {/* Axis labels */}
      <text
        x={12}
        y={padT + plotH / 2}
        textAnchor="middle"
        fontSize={10}
        transform={`rotate(-90 12 ${padT + plotH / 2})`}
        className="fill-slate-600 dark:fill-slate-200 font-medium"
      >
        譜加速度 (g)
      </text>
    </svg>
  );
};
