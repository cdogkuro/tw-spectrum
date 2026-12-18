import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, TrendingDown } from 'lucide-react';
import type {
  QueryDof,
  TensionOnlyAnalysisSummary,
  TensionOnlyMemberIterStatus,
} from '../types/frame';
import { cleanZero, fmtNum } from '../engine/matrixMath';
import { useIsDarkMode } from '../../../hooks/useIsDarkMode';

interface TensionOnlyConvergenceChartProps {
  summary: TensionOnlyAnalysisSummary;
  fUnit: string;
}

const MEMBER_PALETTE = [
  '#0891b2', // cyan-600
  '#e11d48', // rose-600
  '#4f46e5', // indigo-600
  '#d97706', // amber-600
  '#059669', // emerald-600
  '#9333ea', // purple-600
  '#0284c7', // sky-600
  '#dc2626', // red-600
];

const DOF_UNIT_MAP: Record<QueryDof, { short: string; unit: string; mult: number }> = {
  ux: { short: 'ux', unit: 'mm', mult: 1000 },
  uy: { short: 'uy', unit: 'mm', mult: 1000 },
  theta: { short: 'θ', unit: 'mrad', mult: 1000 },
};

function getStatusText(status?: TensionOnlyMemberIterStatus): string {
  switch (status) {
    case 'tension_active':
      return '受拉有效';
    case 'compression_triggered':
      return '受壓→退位歸零';
    case 'slack_inactive':
      return '鬆弛退出 (k=0)';
    case 'reactivated_triggered':
      return '拉緊→重啟剛度';
    default:
      return '—';
  }
}

interface ForceChartDatum {
  stepLabel: string;
  iteration: number;
  isConvergedStep: boolean;
  actionNote: string;
  staticIndeterminacy: number;
  statuses: Record<string, TensionOnlyMemberIterStatus>;
  axials: Record<string, number>;
  elongationsMm: Record<string, number>;
  [key: string]: unknown;
}

interface StiffnessChartDatum {
  stepLabel: string;
  iteration: number;
  isConvergedStep: boolean;
  globalRetentionPct: number;
  tensionRetentionPct: number;
  tensionStiffnessSum: number;
  staticIndeterminacy: number;
  activeCount: number;
  inactiveCount: number;
  queryDispSigned: number;
  queryDispAbs: number;
  actionNote: string;
}

interface CustomDotProps {
  cx?: number;
  cy?: number;
  payload?: ForceChartDatum;
  memberId: string;
  stroke: string;
}

const MemberStatusDot: React.FC<CustomDotProps> = ({ cx, cy, payload, memberId, stroke }) => {
  if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) return null;
  const status = payload.statuses[memberId];

  if (status === 'compression_triggered') {
    return (
      <g>
        <circle cx={cx} cy={cy} r={6.5} fill="#fff1f2" stroke="#e11d48" strokeWidth={2} />
        <circle cx={cx} cy={cy} r={2.5} fill="#e11d48" />
      </g>
    );
  }
  if (status === 'slack_inactive') {
    return (
      <circle
        cx={cx}
        cy={cy}
        r={4}
        fill="#f8fafc"
        stroke="#94a3b8"
        strokeWidth={1.75}
        strokeDasharray="2 1"
      />
    );
  }
  if (status === 'reactivated_triggered') {
    return (
      <g>
        <circle cx={cx} cy={cy} r={6} fill="#ecfdf5" stroke="#059669" strokeWidth={2} />
        <circle cx={cx} cy={cy} r={2.5} fill="#059669" />
      </g>
    );
  }
  return <circle cx={cx} cy={cy} r={4.5} fill={stroke} stroke="#ffffff" strokeWidth={1.5} />;
};

export const TensionOnlyConvergenceChart: React.FC<TensionOnlyConvergenceChartProps> = ({
  summary,
  fUnit,
}) => {
  const isDark = useIsDarkMode();
  const chartColors = {
    grid: isDark ? '#334660' : '#cbd5e1',
    gridOpacity: isDark ? 0.65 : 0.55,
    axis: isDark ? '#7c93b2' : '#cbd5e1',
    tick: isDark ? '#cbd5e1' : '#475569',
    zeroLine: isDark ? '#fb7185' : '#e11d48',
    stiffTick: isDark ? '#38bdf8' : '#0891b2',
    dispTick: isDark ? '#fbbf24' : '#d97706',
    legendColor: isDark ? '#e2e8f0' : '#334155',
  };
  const [memberMetric, setMemberMetric] = useState<'axial' | 'elongation'>('axial');

  const steps = summary.steps;
  const memberIds = useMemo(() => {
    const first = steps[0];
    if (!first) return [];
    return first.memberStates.map((ms) => ms.memberId);
  }, [steps]);

  const queryMeta = useMemo(() => {
    const last = steps[steps.length - 1];
    if (!last) return { nodeId: '', short: 'ux', unit: 'mm', mult: 1000, dof: 'ux' as QueryDof };
    const meta = DOF_UNIT_MAP[last.queryDisp.dof];
    return {
      nodeId: last.queryDisp.nodeId,
      dof: last.queryDisp.dof,
      ...meta,
    };
  }, [steps]);

  const forceData: ForceChartDatum[] = useMemo(() => {
    return steps.map((st, idx) => {
      const isLast = idx === steps.length - 1;
      const stepLabel =
        steps.length === 1
          ? `第 ${st.iteration} 步`
          : idx === 0
            ? `第 ${st.iteration} 步 (初解)`
            : isLast && summary.converged
              ? `第 ${st.iteration} 步 (收斂)`
              : `第 ${st.iteration} 步`;

      const statuses: Record<string, TensionOnlyMemberIterStatus> = {};
      const axials: Record<string, number> = {};
      const elongationsMm: Record<string, number> = {};

      const row: ForceChartDatum = {
        stepLabel,
        iteration: st.iteration,
        isConvergedStep: isLast && summary.converged,
        actionNote: st.actionNote,
        staticIndeterminacy: st.staticIndeterminacy,
        statuses,
        axials,
        elongationsMm,
      };

      for (const ms of st.memberStates) {
        const nVal = cleanZero(ms.axialForce, 1e-6);
        const dlMm = cleanZero(ms.elongationM * 1000, 1e-6);
        statuses[ms.memberId] = ms.status;
        axials[ms.memberId] = nVal;
        elongationsMm[ms.memberId] = dlMm;
        row[`N_${ms.memberId}`] = nVal;
        row[`dL_${ms.memberId}`] = dlMm;
      }

      return row;
    });
  }, [steps, summary.converged]);

  const stiffnessData: StiffnessChartDatum[] = useMemo(() => {
    return steps.map((st, idx) => {
      const isLast = idx === steps.length - 1;
      const stepLabel =
        steps.length === 1
          ? `第 ${st.iteration} 步`
          : idx === 0
            ? `第 ${st.iteration} 步 (初解)`
            : isLast && summary.converged
              ? `第 ${st.iteration} 步 (收斂)`
              : `第 ${st.iteration} 步`;
      const signedVal =
        st.queryDisp.dof === 'theta'
          ? -st.queryDisp.value * queryMeta.mult
          : st.queryDisp.value * queryMeta.mult;

      return {
        stepLabel,
        iteration: st.iteration,
        isConvergedStep: isLast && summary.converged,
        globalRetentionPct: Number((st.globalStiffnessRetentionRatio * 100).toFixed(2)),
        tensionRetentionPct: Number((st.tensionStiffnessRetentionRatio * 100).toFixed(2)),
        tensionStiffnessSum: Number(st.activeTensionAxialStiffnessSum.toFixed(2)),
        staticIndeterminacy: st.staticIndeterminacy,
        activeCount: st.activeIds.length,
        inactiveCount: st.inactiveIds.length,
        queryDispSigned: Number(cleanZero(signedVal, 1e-6).toFixed(4)),
        queryDispAbs: Number(Math.abs(cleanZero(signedVal, 1e-6)).toFixed(4)),
        actionNote: st.actionNote,
      };
    });
  }, [steps, summary.converged, queryMeta.mult]);

  if (steps.length === 0 || memberIds.length === 0) return null;

  const isSingleStep = steps.length === 1;

  return (
    <div className="space-y-3 rounded-lg border border-cyan-200/80 bg-white p-3.5 dark:border-cyan-900/60 dark:bg-slate-900/90">
      {/* Chart Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2 dark:border-slate-800">
        <div className="flex items-center gap-1.5">
          <BarChart3 className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
          <h5 className="text-xs font-bold text-slate-950 dark:text-white">
            剛度退化迭代收斂歷程視覺化（共 {summary.iterations} 步
            {summary.converged ? '收斂' : '未收斂'}）
          </h5>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 text-[10.5px] dark:border-slate-700 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setMemberMetric('axial')}
              className={`rounded-md px-2 py-0.5 font-semibold transition-colors ${
                memberMetric === 'axial'
                  ? 'bg-white text-cyan-800 shadow-2xs dark:bg-slate-900 dark:text-cyan-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              桿件軸力 N ({fUnit})
            </button>
            <button
              type="button"
              onClick={() => setMemberMetric('elongation')}
              className={`rounded-md px-2 py-0.5 font-semibold transition-colors ${
                memberMetric === 'elongation'
                  ? 'bg-white text-cyan-800 shadow-2xs dark:bg-slate-900 dark:text-cyan-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              軸向伸長 ΔL (mm)
            </button>
          </div>
        </div>
      </div>

      {/* Two-panel Recharts Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Panel A: Per-member Axial Force / Elongation Convergence */}
        <div className="rounded-lg border border-slate-200/90 bg-slate-50/45 p-3 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
            <div>
              <div className="text-[11.5px] font-bold text-slate-900 dark:text-white">
                {memberMetric === 'axial'
                  ? `各僅受拉桿件軸力收斂歷程 N (${fUnit})`
                  : '各僅受拉桿件軸向伸長量 ΔL (mm)'}
              </div>
              <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                {memberMetric === 'axial'
                  ? '正值 (+) 為受拉有效，負值 (−) 觸發退位並於下一步歸零'
                  : '受壓鬆弛桿雖 N = 0，仍檢核 ΔL ≤ 0 以確認未重新拉緊'}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-rose-600 bg-rose-50" />
                受壓觸發退位
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-full border border-dashed border-slate-400 bg-slate-100" />
                鬆弛退出
              </span>
            </div>
          </div>

          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              {isSingleStep ? (
                <ComposedChart
                  data={forceData}
                  margin={{ top: 12, right: 16, left: 4, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={chartColors.grid}
                    strokeOpacity={chartColors.gridOpacity}
                  />
                  <XAxis
                    dataKey="stepLabel"
                    tick={{ fontSize: 11, fill: chartColors.tick, fontWeight: isDark ? 500 : 400 }}
                    axisLine={{ stroke: chartColors.axis }}
                    tickLine={{ stroke: chartColors.axis }}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: chartColors.tick, fontWeight: isDark ? 500 : 400 }}
                    axisLine={{ stroke: chartColors.axis }}
                    tickLine={{ stroke: chartColors.axis }}
                    unit={memberMetric === 'axial' ? ` ${fUnit}` : ' mm'}
                    width={62}
                  />
                  <ReferenceLine
                    y={0}
                    stroke={chartColors.zeroLine}
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                    label={{
                      value: memberMetric === 'axial' ? 'N = 0 拉壓界線' : 'ΔL = 0 鬆弛界線',
                      position: 'insideTopRight',
                      fill: chartColors.zeroLine,
                      fontSize: 10.5,
                      fontWeight: 600,
                    }}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const d = payload[0].payload as ForceChartDatum;
                      return (
                        <div className="rounded-lg border border-slate-200 bg-white/95 p-2.5 text-[11px] shadow-md backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
                          <div className="mb-1 flex items-center justify-between gap-3 border-b border-slate-200 pb-1 font-bold text-slate-900 dark:border-slate-700 dark:text-white">
                            <span>{d.stepLabel}</span>
                            <span className="font-mono text-[10px] text-cyan-700 dark:text-cyan-400">
                              r = {d.staticIndeterminacy}
                            </span>
                          </div>
                          <div className="space-y-1">
                            {memberIds.map((mid, i) => (
                              <div
                                key={mid}
                                className="flex items-center justify-between gap-3 font-mono"
                              >
                                <span className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                                  <span
                                    className="inline-block h-2 w-2 rounded-full"
                                    style={{
                                      backgroundColor: MEMBER_PALETTE[i % MEMBER_PALETTE.length],
                                    }}
                                  />
                                  桿 {mid}
                                </span>
                                <span className="text-slate-700 dark:text-slate-300">
                                  N={fmtNum(d.axials[mid] ?? 0, 2)} {fUnit} · ΔL=
                                  {fmtNum(d.elongationsMm[mid] ?? 0, 2)} mm
                                </span>
                                <span className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
                                  {getStatusText(d.statuses[mid])}
                                </span>
                              </div>
                            ))}
                          </div>
                          <div className="mt-1.5 border-t border-slate-200 pt-1 text-[10px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
                            {d.actionNote}
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4, color: chartColors.legendColor }} />
                  {memberIds.map((mid, idx) => (
                    <Bar
                      key={mid}
                      dataKey={memberMetric === 'axial' ? `N_${mid}` : `dL_${mid}`}
                      name={`拉桿 ${mid}`}
                      fill={MEMBER_PALETTE[idx % MEMBER_PALETTE.length]}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={42}
                    />
                  ))}
                </ComposedChart>
              ) : (
                <LineChart data={forceData} margin={{ top: 12, right: 16, left: 4, bottom: 4 }}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={chartColors.grid}
                    strokeOpacity={chartColors.gridOpacity}
                  />
                  <XAxis
                    dataKey="stepLabel"
                    tick={{ fontSize: 11, fill: chartColors.tick, fontWeight: isDark ? 500 : 400 }}
                    axisLine={{ stroke: chartColors.axis }}
                    tickLine={{ stroke: chartColors.axis }}
                    padding={{ left: 20, right: 20 }}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: chartColors.tick, fontWeight: isDark ? 500 : 400 }}
                    axisLine={{ stroke: chartColors.axis }}
                    tickLine={{ stroke: chartColors.axis }}
                    unit={memberMetric === 'axial' ? ` ${fUnit}` : ' mm'}
                    width={64}
                  />
                  <ReferenceLine
                    y={0}
                    stroke={chartColors.zeroLine}
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                    label={{
                      value: memberMetric === 'axial' ? 'N = 0 拉壓臨界線' : 'ΔL = 0 鬆弛界線',
                      position: 'insideTopRight',
                      fill: chartColors.zeroLine,
                      fontSize: 10.5,
                      fontWeight: 600,
                    }}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const d = payload[0].payload as ForceChartDatum;
                      return (
                        <div className="rounded-lg border border-slate-200 bg-white/95 p-2.5 text-[11px] shadow-md backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
                          <div className="mb-1 flex items-center justify-between gap-3 border-b border-slate-200 pb-1 font-bold text-slate-900 dark:border-slate-700 dark:text-white">
                            <span>{d.stepLabel}</span>
                            <span className="font-mono text-[10px] text-cyan-700 dark:text-cyan-400">
                              靜不定度 r = {d.staticIndeterminacy}
                            </span>
                          </div>
                          <div className="space-y-1">
                            {memberIds.map((mid, i) => (
                              <div
                                key={mid}
                                className="flex items-center justify-between gap-3 font-mono"
                              >
                                <span className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                                  <span
                                    className="inline-block h-2 w-2 rounded-full"
                                    style={{
                                      backgroundColor: MEMBER_PALETTE[i % MEMBER_PALETTE.length],
                                    }}
                                  />
                                  桿 {mid}
                                </span>
                                <span className="text-slate-700 dark:text-slate-300">
                                  N={fmtNum(d.axials[mid] ?? 0, 2)} {fUnit} · ΔL=
                                  {fmtNum(d.elongationsMm[mid] ?? 0, 2)} mm
                                </span>
                                <span className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
                                  {getStatusText(d.statuses[mid])}
                                </span>
                              </div>
                            ))}
                          </div>
                          <div className="mt-1.5 border-t border-slate-200 pt-1 text-[10px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
                            {d.actionNote}
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4, color: chartColors.legendColor }} />
                  {memberIds.map((mid, idx) => {
                    const color = MEMBER_PALETTE[idx % MEMBER_PALETTE.length];
                    return (
                      <Line
                        key={mid}
                        type="monotone"
                        dataKey={memberMetric === 'axial' ? `N_${mid}` : `dL_${mid}`}
                        name={`拉桿 ${mid}`}
                        stroke={color}
                        strokeWidth={2.25}
                        dot={(dotProps) => (
                          <MemberStatusDot
                            key={`dot-${mid}-${dotProps.index}`}
                            cx={dotProps.cx}
                            cy={dotProps.cy}
                            payload={dotProps.payload as ForceChartDatum}
                            memberId={mid}
                            stroke={color}
                          />
                        )}
                        activeDot={{ r: 6, strokeWidth: 2 }}
                        isAnimationActive={false}
                      />
                    );
                  })}
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>

        {/* Panel B: Global Stiffness Retention vs. Queried Nodal Displacement */}
        <div className="rounded-lg border border-slate-200/90 bg-slate-50/45 p-3 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
            <div>
              <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-slate-900 dark:text-white">
                <TrendingDown className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                <span>剛度保留率退化與節點變位收斂曲線</span>
              </div>
              <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                左軸：整體剛度 η_K / 拉桿剛度保留率 (%)｜右軸：節點 {queryMeta.nodeId}{' '}
                {queryMeta.short} ({queryMeta.unit})
              </div>
            </div>
            <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              r：{summary.initialStaticIndeterminacy} → {summary.effectiveStaticIndeterminacy}
            </span>
          </div>

          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={stiffnessData}
                margin={{ top: 12, right: 10, left: 0, bottom: 4 }}
              >
                <defs>
                  <linearGradient id="tensionGlobalStiffGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0891b2" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#0891b2" stopOpacity={0.04} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={chartColors.grid}
                  strokeOpacity={chartColors.gridOpacity}
                />
                <XAxis
                  dataKey="stepLabel"
                  tick={{ fontSize: 11, fill: chartColors.tick, fontWeight: isDark ? 500 : 400 }}
                  axisLine={{ stroke: chartColors.axis }}
                  tickLine={{ stroke: chartColors.axis }}
                  padding={{ left: 20, right: 20 }}
                />
                <YAxis
                  yAxisId="stiff"
                  domain={[0, 110]}
                  tick={{ fontSize: 11, fill: chartColors.stiffTick, fontWeight: isDark ? 500 : 400 }}
                  axisLine={{ stroke: chartColors.axis }}
                  tickLine={{ stroke: chartColors.axis }}
                  unit="%"
                  width={46}
                />
                <YAxis
                  yAxisId="disp"
                  orientation="right"
                  tick={{ fontSize: 11, fill: chartColors.dispTick, fontWeight: isDark ? 500 : 400 }}
                  axisLine={{ stroke: chartColors.axis }}
                  tickLine={{ stroke: chartColors.axis }}
                  unit={` ${queryMeta.unit}`}
                  width={60}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const d = payload[0].payload as StiffnessChartDatum;
                    return (
                      <div className="rounded-lg border border-slate-200 bg-white/95 p-2.5 text-[11px] shadow-md backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
                        <div className="mb-1 flex items-center justify-between gap-3 border-b border-slate-200 pb-1 font-bold text-slate-900 dark:border-slate-700 dark:text-white">
                          <span>{d.stepLabel}</span>
                          <span className="font-mono text-[10px] text-cyan-700 dark:text-cyan-400">
                            有效 {d.activeCount} / 鬆弛 {d.inactiveCount}
                          </span>
                        </div>
                        <div className="space-y-1 font-mono">
                          <div className="flex justify-between gap-4 text-cyan-700 dark:text-cyan-300">
                            <span>整體剛度保留率 η_K：</span>
                            <strong>{fmtNum(d.globalRetentionPct, 1)}%</strong>
                          </div>
                          <div className="flex justify-between gap-4 text-emerald-700 dark:text-emerald-400">
                            <span>拉桿 Σ(EA/L) 保留：</span>
                            <strong>
                              {fmtNum(d.tensionRetentionPct, 1)}% ({fmtNum(d.tensionStiffnessSum, 1)}{' '}
                              {fUnit}/m)
                            </strong>
                          </div>
                          <div className="flex justify-between gap-4 text-amber-700 dark:text-amber-400">
                            <span>
                              節點 {queryMeta.nodeId} {queryMeta.short}：
                            </span>
                            <strong>
                              {fmtNum(d.queryDispSigned, 3)} {queryMeta.unit}
                            </strong>
                          </div>
                          <div className="flex justify-between gap-4 text-slate-600 dark:text-slate-300">
                            <span>有效靜不定度 r：</span>
                            <strong>{d.staticIndeterminacy} 次</strong>
                          </div>
                        </div>
                        <div className="mt-1.5 border-t border-slate-200 pt-1 text-[10px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
                          {d.actionNote}
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
                {isSingleStep ? (
                  <>
                    <Bar
                      yAxisId="stiff"
                      dataKey="globalRetentionPct"
                      name="整體剛度 η_K (%)"
                      fill="#0891b2"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    />
                    <Bar
                      yAxisId="stiff"
                      dataKey="tensionRetentionPct"
                      name="拉桿剛度 Σ(EA/L) (%)"
                      fill="#10b981"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    />
                  </>
                ) : (
                  <>
                    <Area
                      yAxisId="stiff"
                      type="monotone"
                      dataKey="globalRetentionPct"
                      name="整體剛度 η_K (%)"
                      stroke="#0891b2"
                      strokeWidth={2.25}
                      fill="url(#tensionGlobalStiffGrad)"
                      dot={{ r: 4, fill: '#0891b2', stroke: '#ffffff', strokeWidth: 1.5 }}
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="stiff"
                      type="monotone"
                      dataKey="tensionRetentionPct"
                      name="拉桿剛度 Σ(EA/L) (%)"
                      stroke="#10b981"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                      dot={{ r: 3.5, fill: '#10b981', stroke: '#ffffff', strokeWidth: 1.5 }}
                      isAnimationActive={false}
                    />
                  </>
                )}
                <Line
                  yAxisId="disp"
                  type="monotone"
                  dataKey="queryDispAbs"
                  name={`|${queryMeta.nodeId}:${queryMeta.short}| (${queryMeta.unit})`}
                  stroke="#d97706"
                  strokeWidth={2.5}
                  dot={{ r: 4.5, fill: '#d97706', stroke: '#ffffff', strokeWidth: 1.5 }}
                  activeDot={{ r: 6 }}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Step-by-step Convergence Timeline Strip */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200/80 pt-2 text-[10.5px] dark:border-slate-800">
        <span className="font-semibold text-slate-600 dark:text-slate-400">收斂步數軌跡：</span>
        {steps.map((st, idx) => {
          const isLast = idx === steps.length - 1;
          return (
            <React.Fragment key={`timeline-${st.iteration}`}>
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono ${
                  isLast && summary.converged
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : st.deactivatedIds.length > 0
                      ? 'border-rose-200 bg-rose-50/70 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300'
                      : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <strong>k={st.iteration}</strong>
                <span>r={st.staticIndeterminacy}</span>
                <span>η={fmtNum(st.globalStiffnessRetentionRatio * 100, 0)}%</span>
                {st.deactivatedIds.length > 0 && (
                  <span className="font-sans text-[10px]">
                    (移出 {st.deactivatedIds.join(',')})
                  </span>
                )}
                {st.reactivatedIds.length > 0 && (
                  <span className="font-sans text-[10px]">
                    (重啟 {st.reactivatedIds.join(',')})
                  </span>
                )}
                {isLast && summary.converged && (
                  <span className="font-sans text-[10px] font-bold">✓ 收斂</span>
                )}
              </span>
              {!isLast && <span className="text-slate-400">→</span>}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
