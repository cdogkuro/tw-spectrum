import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Layers,
  Sparkles,
} from 'lucide-react';
import type {
  DisplacementQuery,
  FrameAnalysisResult,
  FrameSolutionMethod,
  QueryDof,
  TensionOnlyMemberIterStatus,
} from '../types/frame';
import {
  cleanZero,
  fmtNum,
  formatMatrixLatex,
  formatVectorLatex,
} from '../engine/matrixMath';
import { MathBlock, MathInline } from './MathFormula';
import { TensionOnlyConvergenceChart } from './TensionOnlyConvergenceChart';

interface FrameTensionOnlyDerivationSectionProps {
  result: FrameAnalysisResult;
  onChangeDisplacementQuery?: (query: DisplacementQuery) => void;
  onChangeCustomRedundants?: (ids: string[] | undefined) => void;
  onSelectMethod?: (method: FrameSolutionMethod) => void;
}

const DOF_LABELS: Record<QueryDof, { name: string; symbol: string; unit: string; mult: number }> = {
  ux: { name: '水平位移 ux', symbol: 'u_x', unit: 'mm', mult: 1000 },
  uy: { name: '垂直位移 uy', symbol: 'u_y', unit: 'mm', mult: 1000 },
  theta: { name: '節點轉角 θ', symbol: '\\theta', unit: 'mrad', mult: 1000 },
};

function formatDispWithUnit(val: number, dof: QueryDof, digits = 3): string {
  // Convert CCW+ internal theta to CW+ display convention matching Module 03
  const signed = dof === 'theta' ? -val : val;
  const meta = DOF_LABELS[dof];
  return `${fmtNum(cleanZero(signed * meta.mult, 1e-9), digits)} ${meta.unit}`;
}

function getStatusBadge(status: TensionOnlyMemberIterStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'tension_active':
      return {
        label: '受拉有效',
        className:
          'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-300',
      };
    case 'compression_triggered':
      return {
        label: '受壓→退化歸零',
        className:
          'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
      };
    case 'slack_inactive':
      return {
        label: '鬆弛退出 k=0',
        className:
          'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
      };
    case 'reactivated_triggered':
      return {
        label: '拉緊→重啟剛度',
        className:
          'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
      };
  }
}

export const FrameTensionOnlyDerivationSection: React.FC<
  FrameTensionOnlyDerivationSectionProps
> = ({
  result,
  onChangeDisplacementQuery,
  onChangeCustomRedundants,
  onSelectMethod,
}) => {
  const [expanded, setExpanded] = useState(true);

  const summary = result.tensionOnlySummary;
  const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = result.model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const fe = result.forceEnergy;
  const trussLoopInd = result.truss?.applicable ? result.truss.loop.indeterminate : undefined;

  const firstStep = summary?.steps[0];
  const lastStep = summary?.steps[summary.steps.length - 1];

  // Build quick-select candidate if there is an active tension-only bar not yet selected as redundant
  const quickTensionRedundant = useMemo(() => {
    if (!summary?.hasTensionOnlyMembers || !fe.applicable || fe.indeterminacy <= 0) {
      return null;
    }
    const activeTensionSet = new Set(summary.activeMemberIds);
    const avail = fe.availableRedundants ?? [];
    const currentIds = fe.redundants.map((r) => r.id);
    const activeTensionCands = avail.filter(
      (c) => c.kind === 'member_axial' && activeTensionSet.has(c.targetId)
    );
    if (activeTensionCands.length === 0) return null;
    const alreadyChosen = activeTensionCands.some((c) => currentIds.includes(c.id));
    if (alreadyChosen) return { alreadyChosen: true, targetId: activeTensionCands[0].targetId, nextIds: currentIds };

    const target = activeTensionCands[0];
    // Replace the last non-tension-only redundant with this active tension-only member
    const nextIds =
      fe.indeterminacy === 1
        ? [target.id]
        : [...currentIds.slice(0, fe.indeterminacy - 1), target.id];
    return { alreadyChosen: false, targetId: target.targetId, nextIds };
  }, [summary, fe]);

  if (!summary?.hasTensionOnlyMembers || !firstStep || !lastStep) {
    return null;
  }

  const slackCount = summary.slackMemberIds.length;
  const deltaR = summary.initialStaticIndeterminacy - summary.effectiveStaticIndeterminacy;
  const finalGlobalStiffnessPct = lastStep.globalStiffnessRetentionRatio * 100;
  const finalTensionStiffnessPct = lastStep.tensionStiffnessRetentionRatio * 100;
  const qDof = lastStep.queryDisp.dof;
  const qMeta = DOF_LABELS[qDof];

  const tensionMembersResult = result.members.filter((m) => m.tensionOnly);

  // Build per-node degradation comparison rows (Iteration 1 vs. Final Converged)
  const firstNodeMap = new Map(firstStep.nodeDisplacements.map((n) => [n.nodeId, n]));
  const nodeComparisonRows = lastStep.nodeDisplacements.map((cur) => {
    const init = firstNodeMap.get(cur.nodeId) ?? { nodeId: cur.nodeId, ux: 0, uy: 0, theta: 0 };
    const initMag = Math.hypot(init.ux, init.uy);
    const finalMag = Math.hypot(cur.ux, cur.uy);
    const amp = initMag > 1e-11 ? finalMag / initMag : null;
    return {
      nodeId: cur.nodeId,
      initUxMm: cleanZero(init.ux * 1000, 1e-9),
      finalUxMm: cleanZero(cur.ux * 1000, 1e-9),
      diffUxMm: cleanZero((cur.ux - init.ux) * 1000, 1e-9),
      initUyMm: cleanZero(init.uy * 1000, 1e-9),
      finalUyMm: cleanZero(cur.uy * 1000, 1e-9),
      diffUyMm: cleanZero((cur.uy - init.uy) * 1000, 1e-9),
      initThetaMrad: cleanZero(-init.theta * 1000, 1e-9),
      finalThetaMrad: cleanZero(-cur.theta * 1000, 1e-9),
      amp,
    };
  });

  // Virtual work breakdown for queried displacement
  const queryDetails = fe.applicable ? fe.query.memberDetails : [];
  const totalQueryAbs = queryDetails.reduce((acc, d) => acc + Math.abs(d.integralActual), 0);
  const frameBendingContrib = queryDetails
    .filter((d) => !d.isAxial)
    .reduce((acc, d) => acc + d.integralActual, 0);
  const axialTensionContrib = queryDetails
    .filter((d) => d.isAxial)
    .reduce((acc, d) => acc + d.integralActual, 0);
  const queryFromDsmSigned =
    qDof === 'theta' ? -lastStep.queryDisp.value : lastStep.queryDisp.value;

  return (
    <section className="overflow-hidden rounded-xl border border-cyan-300/80 bg-white shadow-2xs dark:border-cyan-800/70 dark:bg-slate-900">
      {/* Header Bar */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className={`flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
          summary.converged
            ? 'bg-cyan-50/85 hover:bg-cyan-50 dark:bg-cyan-950/40 dark:hover:bg-cyan-950/55'
            : 'bg-amber-50/85 hover:bg-amber-50 dark:bg-amber-950/40 dark:hover:bg-amber-950/55'
        }`}
      >
        <div className="flex items-center gap-2.5">
          {expanded ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-cyan-700 dark:text-cyan-400" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-cyan-700 dark:text-cyan-400" />
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-950 dark:text-white">
                僅受拉桿件 × 靜不定結構：剛度退化迭代、贅力求解與節點變位詳解
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                  summary.converged
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                    : 'bg-amber-200 text-amber-900 dark:bg-amber-900/70 dark:text-amber-200'
                }`}
              >
                {summary.converged ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <AlertTriangle className="h-3 w-3" />
                )}
                <span>
                  {summary.iterations} 次迭代{summary.converged ? '收斂' : '未完全收斂'}
                </span>
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
              展示矩陣勁度 [K_ff] 逐次剛度退化、靜不定度 r 演變、有效結構力法贅力相容求解，以及節點變位虛功拆解核對。
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <span className="rounded-md border border-cyan-200 bg-white px-2 py-0.5 font-semibold text-cyan-900 dark:border-cyan-800 dark:bg-slate-950 dark:text-cyan-200">
            靜不定度 r：{summary.initialStaticIndeterminacy} → {summary.effectiveStaticIndeterminacy}
          </span>
          <span className="rounded-md border border-cyan-200 bg-white px-2 py-0.5 font-semibold text-slate-800 dark:border-cyan-800 dark:bg-slate-950 dark:text-slate-200">
            整體剛度保留：{fmtNum(finalGlobalStiffnessPct, 1)}%
          </span>
          <span className="text-[11px] font-sans font-medium text-cyan-700 dark:text-cyan-400">
            {expanded ? '收合計算過程' : '展開完整計算'}
          </span>
        </div>
      </button>

      {expanded && (
        <div className="space-y-5 border-t border-cyan-200/70 p-4 text-xs dark:border-cyan-900/60">
          {summary.warning && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>{summary.warning}</span>
            </div>
          )}

          {/* Section 1: Stiffness Degradation & Static Indeterminacy Overview KPIs */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                靜不定度退化（r⁽¹⁾ → r_eff）
              </div>
              <div className="mt-1 flex items-baseline gap-1.5 font-mono text-lg font-bold text-slate-950 dark:text-white">
                <span>{summary.initialStaticIndeterminacy} 次</span>
                <ArrowRight className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400" />
                <span className="text-cyan-700 dark:text-cyan-400">
                  {summary.effectiveStaticIndeterminacy} 次
                </span>
              </div>
              <div className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
                {slackCount > 0
                  ? `${slackCount} 根受壓鬆弛桿退位，靜不定度降 ${deltaR} 次`
                  : '無桿件受壓退位，維持原靜不定度'}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                整體等效剛度保留率 η_K
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-950 dark:text-white">
                {fmtNum(finalGlobalStiffnessPct, 1)}%
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-cyan-600 transition-all dark:bg-cyan-400"
                  style={{ width: `${Math.max(4, Math.min(100, finalGlobalStiffnessPct))}%` }}
                />
              </div>
              <div className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
                拉桿軸向剛度 Σ(EA/L) 保留 {fmtNum(finalTensionStiffnessPct, 1)}%
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                指定節點變位放大（節點 {lastStep.queryDisp.nodeId}・{qMeta.name}）
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-blue-700 dark:text-sky-400">
                {summary.queryDispAmplificationRatio !== null
                  ? `${fmtNum(summary.queryDispAmplificationRatio, 2)}×`
                  : '—'}
              </div>
              <div className="mt-1 font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                {formatDispWithUnit(firstStep.queryDisp.value, qDof, 3)} →{' '}
                {formatDispWithUnit(lastStep.queryDisp.value, qDof, 3)}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                收斂桿件狀態分布
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-xs font-bold">
                <span className="rounded bg-cyan-100 px-1.5 py-0.5 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300">
                  有效：{summary.activeMemberIds.join('、') || '無'}
                </span>
                <span className="rounded bg-slate-200 px-1.5 py-0.5 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                  鬆弛：{summary.slackMemberIds.join('、') || '無'}
                </span>
              </div>
              <div className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
                外力功 W：{fmtNum(firstStep.externalWork, 4)} → {fmtNum(lastStep.externalWork, 4)}{' '}
                {mUnit}
              </div>
            </div>
          </div>

          {/* Section 2: Matrix Stiffness Degradation Iteration Process */}
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/40 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2 dark:border-slate-800">
              <div className="flex items-center gap-1.5">
                <Activity className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                <h4 className="text-xs font-bold text-slate-950 dark:text-white">
                  一、結構矩陣分析之剛度退化迭代歷程（Active-Set Stiffness Degradation）
                </h4>
              </div>
              <span className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                收斂準則：啟用桿 N ≥ 0 且 鬆弛桿 ΔL ≤ 0
              </span>
            </div>

            <p className="leading-relaxed text-slate-700 dark:text-slate-300">
              第 <MathInline tex="k" /> 次迭代時，結構整體勁度矩陣{' '}
              <MathInline tex="[K_{ff}^{(k)}]" /> 僅組裝一般梁柱與「目前處於受拉啟用集合{' '}
              <MathInline tex="\mathcal{A}^{(k)}" />」的僅受拉桿件；凡檢出軸力{' '}
              <MathInline tex="N_e^{(k)} < 0" />（受壓）者，其單元勁度矩陣{' '}
              <MathInline tex="[k_e]" /> 歸零退化並移出集合，隨後重新組裝求解{' '}
              <MathInline tex="[K_{ff}^{(k+1)}]\{D_f^{(k+1)}\} = \{P_f\}" />。等效整體剛度保留率以無懲罰誤差之外力功比定義為{' '}
              <MathInline tex="\eta_K^{(k)} = W^{(1)} / W^{(k)} = (\{P_f\}^T\{D_f^{(1)}\}) / (\{P_f\}^T\{D_f^{(k)}\})" />：
            </p>

            <MathBlock
              tex={`[K_{ff}^{(k)}] = [K_{\\text{梁柱}}] + \\sum_{e \\in \\mathcal{A}^{(k)}} [T_e]^T [k_e^{\\text{axial}}] [T_e], \\qquad [k_e^{\\text{axial}}] = \\begin{cases} \\dfrac{E_e A_e}{L_e}[b], & e \\in \\mathcal{A}^{(k)} \\; (N_e \\ge 0) \\\\ \\mathbf{0}, & e \\notin \\mathcal{A}^{(k)} \\; (\\text{鬆弛退出}) \\end{cases}`}
            />

            <TensionOnlyConvergenceChart summary={summary} fUnit={fUnit} />

            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full border-collapse text-left text-[11.5px]">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <tr>
                    <th className="px-2.5 py-2 font-medium whitespace-nowrap">迭代 k</th>
                    <th className="px-2.5 py-2 text-center font-medium whitespace-nowrap">
                      靜不定度 r⁽ᵏ⁾
                    </th>
                    <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                      拉桿剛度 Σ(EA/L)
                    </th>
                    <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                      整體剛度保留 η_K
                    </th>
                    <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                      指定變位 ({lastStep.queryDisp.nodeId}:{qMeta.unit})
                    </th>
                    <th className="px-2.5 py-2 font-medium">
                      僅受拉桿件檢核（軸力 N / 伸長 ΔL）
                    </th>
                    <th className="px-2.5 py-2 font-medium">矩陣剛度退化判定</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {summary.steps.map((st) => {
                    const isFinal = st.iteration === summary.steps.length;
                    const pct = st.globalStiffnessRetentionRatio * 100;
                    return (
                      <tr
                        key={`iter-${st.iteration}`}
                        className={
                          isFinal && summary.converged
                            ? 'bg-emerald-50/40 dark:bg-emerald-950/15'
                            : undefined
                        }
                      >
                        <td className="px-2.5 py-2 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          第 {st.iteration} 次
                          {st.iteration === 1 && (
                            <span className="ml-1 rounded bg-slate-100 px-1 py-0.5 font-sans text-[9.5px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              線性初解
                            </span>
                          )}
                          {isFinal && summary.converged && (
                            <span className="ml-1 rounded bg-emerald-100 px-1 py-0.5 font-sans text-[9.5px] font-semibold text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                              收斂
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-center font-mono font-semibold tabular-nums">
                          {st.staticIndeterminacy}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                          {fmtNum(st.activeTensionAxialStiffnessSum, 1)} {fUnit}/m
                          <div className="text-[10px] text-slate-400">
                            ({fmtNum(st.tensionStiffnessRetentionRatio * 100, 1)}%)
                          </div>
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-cyan-800 dark:text-cyan-300">
                            {fmtNum(pct, 1)}%
                          </div>
                          <div className="mt-1 ml-auto h-1.5 w-16 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                            <div
                              className={`h-full rounded-full ${
                                pct < 99.9
                                  ? 'bg-amber-500 dark:bg-amber-400'
                                  : 'bg-cyan-600 dark:bg-cyan-400'
                              }`}
                              style={{ width: `${Math.max(5, Math.min(100, pct))}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400 whitespace-nowrap">
                          {formatDispWithUnit(st.queryDisp.value, st.queryDisp.dof, 3)}
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="flex flex-wrap gap-1.5">
                            {st.memberStates.map((ms) => {
                              const badge = getStatusBadge(ms.status);
                              return (
                                <span
                                  key={`${st.iteration}-${ms.memberId}`}
                                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10.5px] dark:border-slate-700 dark:bg-slate-950"
                                >
                                  <strong className="text-slate-900 dark:text-white">
                                    {ms.memberId}
                                  </strong>
                                  <span>
                                    N={fmtNum(ms.axialForce, 2)}
                                    {fUnit}
                                  </span>
                                  <span className="text-slate-400">
                                    (ΔL={fmtNum(ms.elongationM * 1000, 2)}mm)
                                  </span>
                                  <span
                                    className={`rounded px-1 py-0.2 font-sans text-[9.5px] font-semibold ${badge.className}`}
                                  >
                                    {badge.label}
                                  </span>
                                </span>
                              );
                            })}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                          {st.actionNote}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 3: Redundant Solving for Statically Indeterminate Structure + Tension-Only Members */}
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/40 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2 dark:border-slate-800">
              <div className="flex items-center gap-1.5">
                <Layers className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <h4 className="text-xs font-bold text-slate-950 dark:text-white">
                  二、靜不定有效結構之贅力求解說明計算（力法／卡氏最小功法）
                </h4>
              </div>
              {quickTensionRedundant && onChangeCustomRedundants && (
                quickTensionRedundant.alreadyChosen ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-cyan-100 px-2 py-0.5 text-[10.5px] font-semibold text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-300">
                    <CheckCircle2 className="h-3 w-3" />
                    目前已直接選取有效拉桿 {quickTensionRedundant.targetId} 為贅力
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeCustomRedundants(quickTensionRedundant.nextIds);
                      onSelectMethod?.('consistent_deformation');
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>改取有效拉桿 {quickTensionRedundant.targetId} 為贅力並切至諧合變位法</span>
                  </button>
                )
              )}
            </div>

            <p className="leading-relaxed text-slate-700 dark:text-slate-300">
              因僅受拉桿件具「受拉有效、受壓鬆弛」之單向非線性，力法疊加原理<strong>不可直接施用於含受壓退位桿件的原始結構</strong>，須先經上方剛度退化迭代確立有效拓樸（移除{' '}
              <MathInline tex={`n_{\\text{鬆弛}} = ${slackCount}`} /> 根退位桿件），再針對收斂後的等效結構進行靜不定贅力求解：
            </p>

            <MathBlock
              tex={`r_{\\text{eff}} = r^{(1)} - n_{\\text{鬆弛}} = ${summary.initialStaticIndeterminacy} - ${slackCount} = ${summary.effectiveStaticIndeterminacy} \\text{ 次靜不定}`}
            />

            {summary.effectiveStaticIndeterminacy <= 0 ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                退化後之有效結構靜不定度已降為 <MathInline tex="r_{\text{eff}} = 0" />（轉為靜定結構），無須解聯立贅力相容方程式，直接由整體靜力平衡即可唯一求得全部桿件內力與有效拉桿軸力。
              </div>
            ) : fe.applicable && fe.indeterminacy > 0 ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-indigo-200/70 bg-white p-3 dark:border-indigo-900/50 dark:bg-slate-900">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    收斂有效結構之諧合變位／卡氏最小功聯立方程式（
                    {fe.indeterminacy} 次靜不定，有效拉桿軸向柔度{' '}
                    <MathInline tex="\frac{L_e}{E_e A_e}" /> 納入柔度矩陣{' '}
                    <MathInline tex="[\delta_{\text{eff}}]" />）：
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {fe.redundants.map((red) => {
                      const isTensionBar =
                        red.kind === 'member_axial' &&
                        summary.activeMemberIds.includes(red.targetId);
                      return (
                        <span
                          key={red.id}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                            isTensionBar
                              ? 'border-cyan-300 bg-cyan-50 text-cyan-900 dark:border-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-200'
                              : 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'
                          }`}
                        >
                          <MathInline
                            tex={`${red.symbol} = ${red.label} = ${fmtNum(red.solvedValue, 3)}\\text{ ${red.unit}}`}
                          />
                          {isTensionBar && (
                            <span className="rounded bg-cyan-600 px-1 py-0.2 text-[9.5px] text-white">
                              有效拉桿贅力
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </div>
                  <div className="mt-2.5 overflow-x-auto">
                    <MathBlock
                      tex={`\\begin{aligned}
&\\delta_{ij} = \\sum_{\\text{梁柱}} \\int_0^L \\frac{m_i m_j}{EI}\\,dx + \\sum_{e \\in \\mathcal{A}_{\\text{有效拉桿}}} \\frac{n_{e,i}\\,n_{e,j}\\,L_e}{E_e A_e} \\\\
&EI_0 \\cdot ${formatMatrixLatex(fe.deltaMatrixEI, 3)} \\begin{bmatrix} ${fe.redundants
                        .map((r) => r.symbol)
                        .join(' \\\\ ')} \\end{bmatrix} = -EI_0 \\cdot ${formatVectorLatex(
                        fe.delta0VectorEI,
                        3
                      )} \\;\\Longrightarrow\\; \\begin{bmatrix} ${fe.redundants
                        .map((r) => r.symbol)
                        .join(' \\\\ ')} \\end{bmatrix} = ${formatVectorLatex(fe.solvedX, 3)}
\\end{aligned}`}
                    />
                  </div>
                </div>
              </div>
            ) : trussLoopInd ? (
              <div className="rounded-lg border border-indigo-200/70 bg-white p-3 dark:border-indigo-900/50 dark:bg-slate-900">
                <div className="font-semibold text-slate-900 dark:text-white">
                  純桁架有效結構之迴路柔度相容方程式（{trussLoopInd.redundants.length} 次靜不定）：
                </div>
                <div className="mt-2 overflow-x-auto">
                  <MathBlock
                    tex={`${formatMatrixLatex(trussLoopInd.flexMatrix, 4)} \\begin{bmatrix} ${trussLoopInd.redundants
                      .map((r) => r.symbol)
                      .join(' \\\\ ')} \\end{bmatrix} = -${formatVectorLatex(
                      trussLoopInd.delta0,
                      4
                    )} \\;\\Longrightarrow\\; \\begin{bmatrix} ${trussLoopInd.redundants
                      .map((r) => `${r.symbol} = ${fmtNum(r.solvedValue, 3)}`)
                      .join(' \\\\ ')} \\end{bmatrix}`}
                  />
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-white p-3 text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                目前結構已由剛度退化後之傳統結構矩陣法精確求得內力與變位。
              </div>
            )}

            {/* Axial strain energy & compatibility verification table for tension-only bars */}
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full border-collapse text-left text-[11.5px]">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <tr>
                    <th className="px-2.5 py-2 font-medium">僅受拉桿件</th>
                    <th className="px-2.5 py-2 font-medium">收斂狀態</th>
                    <th className="px-2.5 py-2 text-right font-medium">L (m)</th>
                    <th className="px-2.5 py-2 text-right font-medium">EA ({fUnit})</th>
                    <th className="px-2.5 py-2 text-right font-medium">
                      軸向柔度 L/EA (mm/{fUnit})
                    </th>
                    <th className="px-2.5 py-2 text-right font-medium">
                      收斂軸力 N ({fUnit}, 拉+)
                    </th>
                    <th className="px-2.5 py-2 text-right font-medium">幾何伸長 ΔL (mm)</th>
                    <th className="px-2.5 py-2 text-right font-medium">
                      軸向應變能 N²L/(2EA) ({mUnit})
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {tensionMembersResult.map((m) => {
                    const snap = lastStep.memberStates.find((s) => s.memberId === m.memberId);
                    const axial = m.isSlack ? 0 : cleanZero(-m.endForcesLocal[0], 1e-6);
                    const flexibilityMm = m.EA > 1e-9 ? (m.length / m.EA) * 1000 : 0;
                    const strainEnergy =
                      m.isSlack || m.EA <= 1e-9 ? 0 : (axial * axial * m.length) / (2 * m.EA);
                    return (
                      <tr
                        key={`te-${m.memberId}`}
                        className={m.isSlack ? 'bg-slate-50/70 text-slate-400 dark:bg-slate-900/50 dark:text-slate-500' : undefined}
                      >
                        <td className="px-2.5 py-2 font-mono font-bold text-slate-900 dark:text-white">
                          <span className={m.isSlack ? 'line-through text-slate-400' : undefined}>
                            {m.memberId}
                          </span>{' '}
                          <span className="font-normal text-[10px] text-slate-400">
                            ({m.startNodeId}→{m.endNodeId})
                          </span>
                        </td>
                        <td className="px-2.5 py-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              m.isSlack
                                ? 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                : 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-300'
                            }`}
                          >
                            {m.isSlack ? '受壓鬆弛退出 (k=0)' : '受拉有效 (納入相容)'}
                          </span>
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          {fmtNum(m.length, 3)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          {fmtNum(m.EA, 0)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          {m.isSlack ? '—（已退位）' : fmtNum(flexibilityMm, 5)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-semibold tabular-nums text-cyan-700 dark:text-cyan-300">
                          {m.isSlack ? '0.000' : `+${fmtNum(axial, 3)}`}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          {fmtNum((snap?.elongationM ?? 0) * 1000, 3)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          {fmtNum(strainEnergy, 5)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 4: Nodal Displacement Comparison & Virtual Work / Castigliano Explanation */}
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/40 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2 dark:border-slate-800">
              <h4 className="text-xs font-bold text-slate-950 dark:text-white">
                三、節點變位剛度退化對照與虛功／卡氏第二定理計算說明
              </h4>
              {onChangeDisplacementQuery && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400">查詢變位：</span>
                  <select
                    value={result.model.displacementQuery.nodeId}
                    onChange={(e) =>
                      onChangeDisplacementQuery({
                        nodeId: e.target.value,
                        dof: result.model.displacementQuery.dof,
                      })
                    }
                    aria-label="選擇變位查詢節點"
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] font-bold dark:border-slate-700 dark:bg-slate-900"
                  >
                    {result.nodes.map((n) => (
                      <option key={n.nodeId} value={n.nodeId}>
                        節點 {n.nodeId}
                      </option>
                    ))}
                  </select>
                  <select
                    value={result.model.displacementQuery.dof}
                    onChange={(e) =>
                      onChangeDisplacementQuery({
                        nodeId: result.model.displacementQuery.nodeId,
                        dof: e.target.value as QueryDof,
                      })
                    }
                    aria-label="選擇變位自由度"
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="ux">水平位移 ux</option>
                    <option value="uy">垂直位移 uy</option>
                    <option value="theta">轉角 θ</option>
                  </select>
                </div>
              )}
            </div>

            {/* 4.1 Full Nodal Displacement Comparison Table (Before vs After Degradation) */}
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full border-collapse text-left text-[11.5px]">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <tr>
                    <th className="px-2.5 py-2 font-medium">節點</th>
                    <th className="px-2.5 py-2 text-right font-medium">初始 ux⁽¹⁾ (mm)</th>
                    <th className="px-2.5 py-2 text-right font-medium">退化後 ux (mm)</th>
                    <th className="px-2.5 py-2 text-right font-medium">Δux (mm)</th>
                    <th className="px-2.5 py-2 text-right font-medium">初始 uy⁽¹⁾ (mm)</th>
                    <th className="px-2.5 py-2 text-right font-medium">退化後 uy (mm)</th>
                    <th className="px-2.5 py-2 text-right font-medium">退化後 θ (mrad, ↻+)</th>
                    <th className="px-2.5 py-2 text-right font-medium">位移放大比</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {nodeComparisonRows.map((row) => {
                    const isQueried = row.nodeId === lastStep.queryDisp.nodeId;
                    return (
                      <tr
                        key={`nd-${row.nodeId}`}
                        className={
                          isQueried ? 'bg-blue-50/50 dark:bg-sky-950/20' : undefined
                        }
                      >
                        <td className="px-2.5 py-2 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {row.nodeId}
                          {isQueried && (
                            <span className="ml-1 rounded bg-blue-100 px-1 py-0.2 font-sans text-[9.5px] font-semibold text-blue-700 dark:bg-sky-900/60 dark:text-sky-300">
                              查詢點
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {fmtNum(row.initUxMm, 3)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                          {fmtNum(row.finalUxMm, 3)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                          {row.diffUxMm > 0 ? `+${fmtNum(row.diffUxMm, 3)}` : fmtNum(row.diffUxMm, 3)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {fmtNum(row.initUyMm, 3)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                          {fmtNum(row.finalUyMm, 3)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          {fmtNum(row.finalThetaMrad, 3)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-semibold tabular-nums">
                          {row.amp !== null ? `${fmtNum(row.amp, 2)}×` : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* 4.2 Virtual Work / Castigliano Decomposition for Queried Displacement */}
            {fe.applicable && queryDetails.length > 0 && (
              <div className="space-y-2.5 rounded-lg border border-blue-200/70 bg-white p-3 dark:border-sky-900/50 dark:bg-slate-900">
                <div className="font-semibold text-slate-900 dark:text-white">
                  指定節點變位（節點 {fe.query.nodeId}・{fe.query.dofLabel}）之單位力法／卡氏第二定理虛功拆解：
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                  在收斂後的等效結構上施加單位虛力 <MathInline tex="Q = 1" />，總節點變位由「梁柱彎曲虛功」與「有效受拉桿件軸向伸長虛功」疊加而成；受壓鬆弛退位之桿件因真實軸力{' '}
                  <MathInline tex="N_e = 0" /> 且退出勁度系統，對虛功積分為 <MathInline tex="0" />：
                </p>

                <MathBlock
                  tex={`\\Delta_{${fe.query.nodeId},${qMeta.symbol}} = \\underbrace{\\sum_{\\text{梁柱}} \\int_0^L \\frac{M(x)\\,\\bar{m}(x)}{EI}\\,dx}_{${fmtNum(
                    frameBendingContrib * qMeta.mult,
                    4
                  )}\\text{ ${qMeta.unit}}} + \\underbrace{\\sum_{e \\in \\mathcal{A}_{\\text{有效拉桿}}} \\frac{N_e\\,\\bar{n}_e\\,L_e}{E_e A_e}}_{${fmtNum(
                    axialTensionContrib * qMeta.mult,
                    4
                  )}\\text{ ${qMeta.unit}}} + \\underbrace{\\sum_{e \\in \\mathcal{S}_{\\text{鬆弛}}} 0}_{0\\text{ ${qMeta.unit}}} = ${fmtNum(
                    fe.query.valueActual * qMeta.mult,
                    4
                  )}\\text{ ${qMeta.unit}}`}
                />

                <div className="overflow-x-auto rounded border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-2.5 py-1.5 font-medium">桿件</th>
                        <th className="px-2.5 py-1.5 font-medium">虛功項型式</th>
                        <th className="px-2.5 py-1.5 text-right font-medium">
                          EI₀·貢獻值
                        </th>
                        <th className="px-2.5 py-1.5 text-right font-medium">
                          實際變位貢獻 ({qMeta.unit})
                        </th>
                        <th className="px-2.5 py-1.5 text-right font-medium">佔比</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {queryDetails.map((d) => {
                        const share =
                          totalQueryAbs > 1e-12
                            ? (Math.abs(d.integralActual) / totalQueryAbs) * 100
                            : 0;
                        const isTensionActive = summary.activeMemberIds.includes(d.memberId);
                        return (
                          <tr key={`vw-${d.memberId}`}>
                            <td className="px-2.5 py-1.5 font-mono font-bold text-slate-900 dark:text-white">
                              {d.memberId}
                              {isTensionActive && (
                                <span className="ml-1 rounded bg-cyan-100 px-1 py-0.2 font-sans text-[9.5px] font-semibold text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-300">
                                  有效拉桿
                                </span>
                              )}
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300">
                              {d.isAxial
                                ? '軸向伸長虛功 N·n̄·L / (EA)'
                                : d.isRigid
                                  ? '剛性桿（EI=∞，彎曲虛功 = 0）'
                                  : '彎曲變形虛功 ∫ M·m̄ / (EI) dx'}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                              {fmtNum(d.integralEI, 3)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                              {fmtNum(d.integralActual * qMeta.mult, 4)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {fmtNum(share, 1)}%
                            </td>
                          </tr>
                        );
                      })}
                      {summary.slackMemberIds.map((sid) => (
                        <tr
                          key={`vw-slack-${sid}`}
                          className="bg-slate-50/70 text-slate-400 dark:bg-slate-900/50 dark:text-slate-500"
                        >
                          <td className="px-2.5 py-1.5 font-mono font-bold">
                            <span className="line-through">{sid}</span>
                            <span className="ml-1 rounded bg-slate-200 px-1 py-0.2 font-sans text-[9.5px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                              受壓鬆弛
                            </span>
                          </td>
                          <td className="px-2.5 py-1.5">已退出剛度矩陣（N = 0，虛功為 0）</td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">0.000</td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">0.0000</td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">0.0%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-emerald-50/80 px-3 py-1.5 text-[11px] font-medium text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <span>
                    虛功／卡氏第二定理求和：{fmtNum(fe.query.valueActual * qMeta.mult, 4)}{' '}
                    {qMeta.unit}
                  </span>
                  <span className="font-mono">
                    剛度退化矩陣法核對：{fmtNum(queryFromDsmSigned * qMeta.mult, 4)} {qMeta.unit}
                    （偏差{' '}
                    {fmtNum(
                      Math.abs(fe.query.valueActual - queryFromDsmSigned) * qMeta.mult,
                      4
                    )}{' '}
                    {qMeta.unit}）
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
