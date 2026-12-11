import React, { useMemo, useState } from 'react';
import type { FrameAnalysisResult, SupportType } from '../types/frame';
import { cleanZero, evalPiecewise, fmtNum } from '../engine/matrixMath';
import { MathInline } from './MathFormula';

interface FrameSummaryTablesViewProps {
  result: FrameAnalysisResult;
}

const SUPPORT_LABEL: Record<SupportType, string> = {
  free: '自由節點',
  fixed: '水平固定端',
  fixed_y: '垂直固定端',
  pin: '鉸支承',
  roller_x: '水平滾支承',
  roller_y: '垂直滾支承',
  guided_x: '水平滑動固定',
  guided_y: '垂直滑動固定',
};

function formatDirArrow(val: number, posSym: string, negSym: string, tol = 1e-9): string {
  if (Math.abs(val) <= tol) return '';
  return val > 0 ? ` ${posSym}` : ` ${negSym}`;
}

export const FrameSummaryTablesView: React.FC<FrameSummaryTablesViewProps> = ({ result }) => {
  const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = result.model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const baseEI = result.model.baseEI;
  const sc = result.staticCheck;

  const [queryMemberId, setQueryMemberId] = useState<string>(
    () => result.members[0]?.memberId ?? ''
  );
  const [queryRatio, setQueryRatio] = useState<number>(0.5);

  const activeMember = useMemo(
    () => result.members.find((m) => m.memberId === queryMemberId) ?? result.members[0] ?? null,
    [result.members, queryMemberId]
  );

  const queryX = activeMember ? Math.max(0, Math.min(activeMember.length, queryRatio * activeMember.length)) : 0;

  const queryEval = useMemo(() => {
    if (!activeMember) return null;
    const u = cleanZero(evalPiecewise(activeMember.axialDispPoly, queryX), 1e-12);
    const v = cleanZero(evalPiecewise(activeMember.deflectionPoly, queryX), 1e-12);
    const theta = cleanZero(evalPiecewise(activeMember.slopePoly, queryX), 1e-12);
    const ux = cleanZero(u * activeMember.cos - v * activeMember.sin, 1e-12);
    const uy = cleanZero(u * activeMember.sin + v * activeMember.cos, 1e-12);
    const total = cleanZero(Math.hypot(ux, uy), 1e-12);
    const M = cleanZero(evalPiecewise(activeMember.momentPoly, queryX), 1e-6);
    const V = cleanZero(evalPiecewise(activeMember.shearPoly, queryX), 1e-6);
    const N = cleanZero(evalPiecewise(activeMember.axialPoly, queryX), 1e-6);
    return { u, v, theta, ux, uy, total, M, V, N };
  }, [activeMember, queryX]);

  const supportNodes = result.nodes.filter(
    (n) => n.support !== 'free' || n.springKx > 0 || n.springKy > 0 || n.springKtheta > 0
  );

  // Global peak displacement & peak rotation across all members and nodes
  const globalDeformPeaks = useMemo(() => {
    let maxDispVal = 0;
    let maxDispLoc = '—';
    let maxThetaVal = 0;
    let maxThetaLoc = '—';

    for (const n of result.nodes) {
      const d = Math.hypot(n.ux, n.uy);
      if (d > maxDispVal) {
        maxDispVal = d;
        maxDispLoc = `節點 ${n.nodeId}`;
      }
      if (Math.abs(n.theta) > Math.abs(maxThetaVal)) {
        maxThetaVal = n.theta;
        maxThetaLoc = `節點 ${n.nodeId}`;
      }
    }

    for (const m of result.members) {
      if (m.maxGlobalDisp.total > maxDispVal + 1e-9) {
        maxDispVal = m.maxGlobalDisp.total;
        maxDispLoc = `桿 ${m.memberId} (x=${fmtNum(m.maxGlobalDisp.x, 2)}m)`;
      }
      if (Math.abs(m.maxAbsTheta.value) > Math.abs(maxThetaVal) + 1e-9) {
        maxThetaVal = m.maxAbsTheta.value;
        maxThetaLoc = `桿 ${m.memberId} (x=${fmtNum(m.maxAbsTheta.x, 2)}m)`;
      }
    }

    return { maxDispVal, maxDispLoc, maxThetaVal, maxThetaLoc };
  }, [result.nodes, result.members]);

  const hasAnyHingeRelease = result.members.some(
    (m) => m.releaseStart !== 'rigid' || m.releaseEnd !== 'rigid'
  );

  const tensionSummary = result.tensionOnlySummary;

  return (
    <div className="space-y-5">
      {tensionSummary?.hasTensionOnlyMembers && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs ${
            tensionSummary.converged
              ? 'border-cyan-200 bg-cyan-50/70 text-cyan-950 dark:border-cyan-800/70 dark:bg-cyan-950/30 dark:text-cyan-100'
              : 'border-amber-300 bg-amber-50/80 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-100'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold">
              只受拉桿件非線性迭代分析（
              {tensionSummary.converged
                ? `已收斂・共 ${tensionSummary.iterations} 次迭代`
                : `未完全收斂・共 ${tensionSummary.iterations} 次迭代`}
              ）
            </span>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
              <span>
                受拉有效：{tensionSummary.activeMemberIds.length > 0 ? tensionSummary.activeMemberIds.join('、') : '無'}
              </span>
              <span>
                受壓鬆弛退出 (N=0)：{tensionSummary.slackMemberIds.length > 0 ? tensionSummary.slackMemberIds.join('、') : '無'}
              </span>
            </div>
          </div>
          {tensionSummary.warning && (
            <p className="mt-1 text-[11px] font-medium text-amber-800 dark:text-amber-300">
              {tensionSummary.warning}
            </p>
          )}
        </div>
      )}

      {/* KPI Metrics Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">靜不定度 r</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-white">
            {sc.staticIndeterminacy} 次
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {result.model.ignoreAxialDeformation && sc.axialIndeterminacy > 0
              ? `不計軸向（總 r=${sc.totalStaticIndeterminacy}）`
              : `${sc.staticIndeterminacy === 0 ? '靜定結構' : '靜不定結構'}（${result.model.ignoreAxialDeformation ? '不計軸向' : '計軸向'}）`}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">動不定度（不計軸向）</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-white">
            {sc.kinematicIndeterminacyInext} 度
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            轉角 {sc.freeRotationCount} · 獨立側移 {sc.swayModeCount}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">最大絕對彎矩</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-blue-700 dark:text-sky-400">
            {fmtNum(
              Math.max(
                ...result.members.map((m) =>
                  Math.max(Math.abs(m.maxPosM.value), Math.abs(m.maxNegM.value))
                )
              ),
              2
            )}{' '}
            <span className="text-xs font-medium">{mUnit}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            矩陣 {sc.freeDofCount} DOF · 反力 {sc.reactionCount}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">最大合成位移 Δ_max</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {fmtNum(globalDeformPeaks.maxDispVal * 1000, 3)}{' '}
            <span className="text-xs font-medium">mm</span>
          </div>
          <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {globalDeformPeaks.maxDispLoc}（{fmtNum(globalDeformPeaks.maxDispVal * baseEI, 2)}/EI₀）
          </div>
        </div>

        <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-4 sm:col-span-1 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">最大轉角 |θ|_max</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-indigo-700 dark:text-indigo-400">
            {fmtNum(Math.abs(globalDeformPeaks.maxThetaVal), 5)}{' '}
            <span className="text-xs font-medium">rad</span>
          </div>
          <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {globalDeformPeaks.maxThetaLoc}（{fmtNum((Math.abs(globalDeformPeaks.maxThetaVal) * 180) / Math.PI, 3)}°）
          </div>
        </div>
      </div>

      {/* Symbolic Algebraic Solution Panel (代數載重 P, w 解析解總表) */}
      {result.symbolic?.active && (
        <section className="overflow-hidden rounded-xl border border-violet-300/80 bg-white shadow-xs dark:border-violet-800/70 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-violet-200/80 bg-violet-50/70 px-4 py-3 dark:border-violet-800/60 dark:bg-violet-950/35">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-md bg-violet-600 px-2 py-0.5 text-[11px] font-bold text-white">
                代數解析解
              </span>
              <h3 className="text-xs font-bold text-violet-950 dark:text-violet-100">
                線性疊加精確分數解（變數：{result.symbolic.symbols.join('、')}）
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-violet-800 dark:text-violet-300">
              <span>
                圖示預覽值：
                {result.symbolic.symbols
                  .map((s) => `${s}=${fmtNum(result.symbolic!.previewValues[s] ?? 1, 2)}`)
                  .join('、')}
              </span>
              {result.symbolic.queryDispEI && (
                <span className="inline-flex items-center gap-1 rounded-md border border-violet-300 bg-white px-2 py-0.5 font-medium text-violet-900 dark:border-violet-700 dark:bg-slate-900 dark:text-violet-200">
                  <span>
                    查詢{' '}
                    {result.symbolic.queryDispEI.dof === 'ux'
                      ? `uₓ(${result.symbolic.queryDispEI.nodeId})`
                      : result.symbolic.queryDispEI.dof === 'uy'
                        ? `uᵧ(${result.symbolic.queryDispEI.nodeId})`
                        : `θ(${result.symbolic.queryDispEI.nodeId})`}{' '}
                    =
                  </span>
                  <MathInline tex={result.symbolic.queryDispEI.expr.latex} />
                </span>
              )}
            </div>
          </div>

          <div className="space-y-4 p-4">
            {/* 1. Symbolic Support Reactions */}
            <div>
              <h4 className="mb-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                1. 支承反力代數解（Rx →正 · Ry ↑正 · Mz ↺正）
              </h4>
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2 font-medium">節點</th>
                      <th className="px-3 py-2 font-medium">支承</th>
                      <th className="px-3 py-2 font-medium">水平反力 Rx</th>
                      <th className="px-3 py-2 font-medium">垂直反力 Ry</th>
                      <th className="px-3 py-2 font-medium">反力彎矩 Mz</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {result.symbolic.nodes
                      .filter((n) => {
                        const orig = result.nodes.find((x) => x.nodeId === n.nodeId);
                        return (
                          n.support !== 'free' ||
                          (orig && (orig.springKx > 0 || orig.springKy > 0 || orig.springKtheta > 0))
                        );
                      })
                      .map((n) => (
                        <tr key={n.nodeId} className="hover:bg-violet-50/30 dark:hover:bg-violet-950/20">
                          <td className="px-3 py-2 font-mono font-bold text-slate-900 dark:text-white">
                            {n.nodeId}
                          </td>
                          <td className="px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                            {SUPPORT_LABEL[n.support]}
                          </td>
                          <td className="px-3 py-2 text-slate-900 dark:text-slate-100">
                            <MathInline tex={n.rx.latex} />
                          </td>
                          <td className="px-3 py-2 text-slate-900 dark:text-slate-100">
                            <MathInline tex={n.ry.latex} />
                          </td>
                          <td className="px-3 py-2 text-slate-900 dark:text-slate-100">
                            <MathInline tex={n.mz.latex} />
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 2. Symbolic Member End Forces */}
            <div>
              <h4 className="mb-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                2. 桿端內力代數解（梁符號約定：M 使下側受拉為正 · N 拉力為正）
              </h4>
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2 font-medium">桿件</th>
                      <th className="px-3 py-2 font-medium">M 起端</th>
                      <th className="px-3 py-2 font-medium">M 終端</th>
                      <th className="px-3 py-2 font-medium">V 起端</th>
                      <th className="px-3 py-2 font-medium">V 終端</th>
                      <th className="px-3 py-2 font-medium">N 起端</th>
                      <th className="px-3 py-2 font-medium">N 終端</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {result.symbolic.members.map((m) => (
                      <tr key={m.memberId} className="hover:bg-violet-50/30 dark:hover:bg-violet-950/20">
                        <td className="px-3 py-2 font-mono font-bold text-slate-900 dark:text-white">
                          {m.memberId}
                          {m.isAxial && (
                            <span className="ml-1 rounded bg-teal-100 px-1 py-0.5 text-[9px] font-semibold text-teal-800 dark:bg-teal-900/50 dark:text-teal-200">
                              軸力
                            </span>
                          )}
                          {m.isRigid && (
                            <span className="ml-1 rounded bg-amber-100 px-1 py-0.5 text-[9px] font-semibold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                              剛性
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-blue-700 dark:text-sky-300">
                          <MathInline tex={m.mStart.latex} />
                        </td>
                        <td className="px-3 py-2 text-blue-700 dark:text-sky-300">
                          <MathInline tex={m.mEnd.latex} />
                        </td>
                        <td className="px-3 py-2 text-slate-900 dark:text-slate-100">
                          <MathInline tex={m.vStart.latex} />
                        </td>
                        <td className="px-3 py-2 text-slate-900 dark:text-slate-100">
                          <MathInline tex={m.vEnd.latex} />
                        </td>
                        <td className="px-3 py-2 text-teal-700 dark:text-teal-300">
                          <MathInline tex={m.nStart.latex} />
                        </td>
                        <td className="px-3 py-2 text-teal-700 dark:text-teal-300">
                          <MathInline tex={m.nEnd.latex} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 3. Symbolic Nodal Displacements (/EI_0) */}
            <div>
              <h4 className="mb-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                3. 節點變位代數解（以基準抗彎剛度 EI₀ 表示；uₓ→正 · uᵧ↑正 · θ ↻正）
              </h4>
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2 font-medium">節點</th>
                      <th className="px-3 py-2 font-medium">水平位移 uₓ</th>
                      <th className="px-3 py-2 font-medium">垂直位移 uᵧ</th>
                      <th className="px-3 py-2 font-medium">轉角 θ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {result.symbolic.nodes.map((n) => (
                      <tr key={n.nodeId} className="hover:bg-violet-50/30 dark:hover:bg-violet-950/20">
                        <td className="px-3 py-2 font-mono font-bold text-slate-900 dark:text-white">
                          {n.nodeId}
                        </td>
                        <td className="px-3 py-2 text-emerald-700 dark:text-emerald-300">
                          <MathInline tex={n.uxEI.latex} />
                        </td>
                        <td className="px-3 py-2 text-emerald-700 dark:text-emerald-300">
                          <MathInline tex={n.uyEI.latex} />
                        </td>
                        <td className="px-3 py-2 text-indigo-700 dark:text-indigo-300">
                          <MathInline tex={n.thetaEI.latex} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {(!result.model.ignoreAxialDeformation ||
                result.members.some((m) => m.isAxial)) && (
                <p className="mt-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                  註：模型含軸向變形（或軸力桿），上述係數依目前設定之剛度比 EI₀/EA₀ ={' '}
                  {fmtNum(result.model.baseEI / Math.max(result.model.baseEA, 1), 4)} m² 計算。
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Nodal Displacements & Rotations Table (Full Width for Clear Reading) */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h3 className="text-xs font-bold text-slate-900 dark:text-white">
            節點變位彙總（位移 uₓ、uᵧ 與轉角 θ；EI₀ = {fmtNum(baseEI, 0)} {fUnit}·m²）
          </h3>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            符號約定：uₓ→為正 · uᵧ↑為正 · θ 順時鐘(↻)為正
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2 font-medium">節點</th>
                <th className="px-3 py-2 font-medium">支承</th>
                <th className="px-3 py-2 text-right font-medium">uₓ (mm)</th>
                <th className="px-3 py-2 text-right font-medium">uᵧ (mm)</th>
                <th className="px-3 py-2 text-right font-medium">合位移 Δ (mm)</th>
                <th className="px-3 py-2 text-right font-medium">轉角 θ (rad, ↻+)</th>
                <th className="px-3 py-2 text-right font-medium">EI₀·uₓ</th>
                <th className="px-3 py-2 text-right font-medium">EI₀·uᵧ</th>
                <th className="px-3 py-2 text-right font-medium">EI₀·θ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {result.nodes.map((n) => {
                const dispTotal = Math.hypot(n.ux, n.uy);
                const thetaCW = cleanZero(-n.theta, 1e-12);
                return (
                  <tr key={n.nodeId}>
                    <td className="px-3 py-2 font-mono font-bold text-slate-900 dark:text-white">
                      {n.nodeId}
                    </td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {SUPPORT_LABEL[n.support]}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                      {fmtNum(n.ux * 1000, 3)}
                      <span className="text-[10px] text-slate-400">
                        {formatDirArrow(n.ux, '→', '←')}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                      {fmtNum(n.uy * 1000, 3)}
                      <span className="text-[10px] text-slate-400">
                        {formatDirArrow(n.uy, '↑', '↓')}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {fmtNum(dispTotal * 1000, 3)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400 whitespace-nowrap">
                      {fmtNum(thetaCW, 6)}
                      <span className="text-[10px] text-slate-400">
                        {formatDirArrow(thetaCW, '↻', '↺')}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {fmtNum(n.ux * baseEI, 3)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {fmtNum(n.uy * baseEI, 3)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {fmtNum(thetaCW * baseEI, 3)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {hasAnyHingeRelease && (
          <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
            註：模型含內鉸接或內釋放節點，該處兩側桿端轉角各自獨立（可能不相等），請參閱下方「各桿件桿端轉角與跨內最大撓度」表取得精確桿端轉角。
          </div>
        )}
      </section>

      {/* Member End Rotations & Interior Max Deflections Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h3 className="text-xs font-bold text-slate-900 dark:text-white">
            各桿件桿端轉角與跨內最大撓度（精確分段積分彈性曲線）
          </h3>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            θᵢ、θⱼ 順時鐘(↻)為正 · 局部撓度 v 沿桿件局部 +y 為正
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2 font-medium">桿件</th>
                <th className="px-3 py-2 text-right font-medium">θᵢ (rad, ↻+)</th>
                <th className="px-3 py-2 text-right font-medium">EI₀·θᵢ</th>
                <th className="px-3 py-2 text-right font-medium">θⱼ (rad, ↻+)</th>
                <th className="px-3 py-2 text-right font-medium">EI₀·θⱼ</th>
                <th className="px-3 py-2 text-right font-medium">最大局部撓度 v_max (mm)</th>
                <th className="px-3 py-2 text-right font-medium">EI₀·v_max</th>
                <th className="px-3 py-2 text-right font-medium">發生位置 x (m)</th>
                <th className="px-3 py-2 text-right font-medium">最大合位移 Δ_max (mm)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {result.members.map((m) => {
                const thStartCW = cleanZero(-m.thetaStart, 1e-12);
                const thEndCW = cleanZero(-m.thetaEnd, 1e-12);
                return (
                <tr key={`def-row-${m.memberId}`}>
                  <td className="px-3 py-2 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                    {m.memberId}
                    <span className="ml-1 font-normal text-[10px] text-slate-400">
                      ({m.startNodeId}→{m.endNodeId})
                    </span>
                    {m.isRigid && (
                      <span className="ml-1.5 rounded bg-amber-100 px-1 py-0.5 font-mono text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        EI=∞
                      </span>
                    )}
                    {m.tensionOnly ? (
                      <span
                        className={`ml-1.5 rounded px-1 py-0.5 font-sans text-[10px] font-semibold ${
                          m.isSlack
                            ? 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                            : 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300'
                        }`}
                      >
                        {m.isSlack ? '只受拉・鬆弛' : '只受拉'}
                      </span>
                    ) : m.isAxial ? (
                      <span className="ml-1.5 rounded bg-teal-100 px-1 py-0.5 font-sans text-[10px] font-semibold text-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                        軸力桿
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                    {fmtNum(thStartCW, 6)}
                    <span className="text-[10px] text-slate-400">
                      {formatDirArrow(thStartCW, '↻', '↺')}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {fmtNum(thStartCW * baseEI, 3)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                    {fmtNum(thEndCW, 6)}
                    <span className="text-[10px] text-slate-400">
                      {formatDirArrow(thEndCW, '↻', '↺')}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {fmtNum(thEndCW * baseEI, 3)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {fmtNum(m.maxAbsDeflection.v * 1000, 3)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {fmtNum(m.maxAbsDeflection.v * baseEI, 3)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {fmtNum(m.maxAbsDeflection.x, 3)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                    {fmtNum(m.maxGlobalDisp.total * 1000, 3)}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Arbitrary Section Displacement & Rotation Inspector */}
      {activeMember && queryEval && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div>
              <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                任意桿件截面變位（位移與轉角）即時查詢
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                選取桿件並輸入或拖曳距離 x（自起點 {activeMember.startNodeId} 量至終點 {activeMember.endNodeId}），即時求得精確位移、轉角與截面內力。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span>桿件</span>
                <select
                  value={activeMember.memberId}
                  onChange={(e) => {
                    setQueryMemberId(e.target.value);
                    setQueryRatio(0.5);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs font-bold dark:border-slate-700 dark:bg-slate-950"
                >
                  {result.members.map((m) => (
                    <option key={m.memberId} value={m.memberId}>
                      桿件 {m.memberId}（L = {fmtNum(m.length, 2)} m
                      {m.tensionOnly
                        ? m.isSlack
                          ? '，只受拉・受壓鬆弛 N=0'
                          : `，只受拉 ${fmtNum(m.aRel, 2)}A`
                        : m.isAxial
                          ? `，軸力桿 ${fmtNum(m.aRel, 2)}A`
                          : m.isRigid
                            ? '，EI=∞ 剛性'
                            : ''}
                      ）
                    </option>
                  ))}
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span>位置 x</span>
                <input
                  type="number"
                  min={0}
                  max={activeMember.length}
                  step={0.05}
                  value={Number(queryX.toFixed(3))}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val) && activeMember.length > 0) {
                      setQueryRatio(Math.max(0, Math.min(1, val / activeMember.length)));
                    }
                  }}
                  className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <span>/ {fmtNum(activeMember.length, 2)} m</span>
              </label>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <input
              type="range"
              min={0}
              max={1}
              step={0.005}
              value={queryRatio}
              onChange={(e) => setQueryRatio(Number(e.target.value))}
              className="min-w-[180px] flex-1 accent-blue-600"
            />
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {[
                { label: '0', r: 0 },
                { label: 'L/4', r: 0.25 },
                { label: 'L/2', r: 0.5 },
                { label: '3L/4', r: 0.75 },
                { label: 'L', r: 1 },
                {
                  label: '最大撓度處',
                  r:
                    activeMember.length > 0
                      ? activeMember.maxAbsDeflection.x / activeMember.length
                      : 0.5,
                },
              ].map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  onClick={() => setQueryRatio(Math.max(0, Math.min(1, btn.r)))}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-700 dark:hover:text-sky-300"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">水平位移 uₓ(x)</div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-950 dark:text-white">
                {fmtNum(queryEval.ux * 1000, 3)} mm
                <span className="text-[11px] text-slate-400">
                  {formatDirArrow(queryEval.ux, '→', '←')}
                </span>
              </div>
              <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                {fmtNum(queryEval.ux * baseEI, 3)} / EI₀
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">垂直位移 uᵧ(x)</div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-950 dark:text-white">
                {fmtNum(queryEval.uy * 1000, 3)} mm
                <span className="text-[11px] text-slate-400">
                  {formatDirArrow(queryEval.uy, '↑', '↓')}
                </span>
              </div>
              <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                {fmtNum(queryEval.uy * baseEI, 3)} / EI₀
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">局部撓度 v(x)</div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                {fmtNum(queryEval.v * 1000, 3)} mm
              </div>
              <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                {fmtNum(queryEval.v * baseEI, 3)} / EI₀
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">截面轉角 θ(x)（↻+）</div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-blue-700 dark:text-sky-400">
                {fmtNum(cleanZero(-queryEval.theta, 1e-12), 6)} rad
                <span className="text-[11px] text-slate-400">
                  {formatDirArrow(-queryEval.theta, '↻', '↺')}
                </span>
              </div>
              <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                {fmtNum((-queryEval.theta * 180) / Math.PI, 4)}° · {fmtNum(-queryEval.theta * baseEI, 3)}/EI₀
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">合成位移 Δ(x)</div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-950 dark:text-white">
                {fmtNum(queryEval.total * 1000, 3)} mm
              </div>
              <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                軸向 u(x) = {fmtNum(queryEval.u * 1000, 3)} mm
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">同位置內力</div>
              <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                M = {fmtNum(queryEval.M, 2)} {mUnit}
              </div>
              <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                V = {fmtNum(queryEval.V, 2)} · N = {fmtNum(queryEval.N, 2)} {fUnit}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Support Reactions Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h3 className="text-xs font-bold text-slate-900 dark:text-white">
            支承反力彙總（全域座標：Rx→、Ry↑、Mz↺）
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2 font-medium">節點</th>
                <th className="px-3 py-2 font-medium">支承</th>
                <th className="px-3 py-2 text-right font-medium">Rx ({fUnit})</th>
                <th className="px-3 py-2 text-right font-medium">Ry ({fUnit})</th>
                <th className="px-3 py-2 text-right font-medium">Mz ({mUnit})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {supportNodes.map((n) => {
                const spTags: string[] = [];
                if (n.springKx > 0) spTags.push(`kx=${fmtNum(n.springKx, 0)}`);
                if (n.springKy > 0) spTags.push(`ky=${fmtNum(n.springKy, 0)}`);
                if (n.springKtheta > 0) spTags.push(`kθ=${fmtNum(n.springKtheta, 0)}`);
                const supportText =
                  n.support === 'free'
                    ? `彈性支承（${spTags.join('、')}）`
                    : spTags.length > 0
                      ? `${SUPPORT_LABEL[n.support]}＋${spTags.join('、')}`
                      : SUPPORT_LABEL[n.support];
                return (
                  <tr key={n.nodeId}>
                    <td className="px-3 py-2 font-mono font-bold text-slate-900 dark:text-white">
                      {n.nodeId}
                    </td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                      {supportText}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {fmtNum(n.rx, 3)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {fmtNum(n.ry, 3)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                      {fmtNum(n.mz, 3)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Member End Forces Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h3 className="text-xs font-bold text-slate-900 dark:text-white">
            各桿件桿端力（局部座標，桿端彎矩順時針為正）與內力極值
          </h3>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            力單位：{fUnit} · 彎矩單位：{mUnit}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2 font-medium">桿件</th>
                <th className="px-3 py-2 text-right font-medium">L (m)</th>
                <th className="px-3 py-2 text-right font-medium">I/I₀</th>
                <th className="px-3 py-2 text-right font-medium">N (拉+)</th>
                <th className="px-3 py-2 text-right font-medium">Vᵢ</th>
                <th className="px-3 py-2 text-right font-medium">Mᵢⱼ</th>
                <th className="px-3 py-2 text-right font-medium">Vⱼ</th>
                <th className="px-3 py-2 text-right font-medium">Mⱼᵢ</th>
                <th className="px-3 py-2 text-right font-medium">正彎矩極值</th>
                <th className="px-3 py-2 text-right font-medium">負彎矩極值</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {result.members.map((m) => {
                const relTag = (r: typeof m.releaseStart, kTheta?: number) =>
                  r === 'hinge'
                    ? '內鉸'
                    : r === 'semi_rigid'
                      ? kTheta
                        ? `半剛接 kθ=${fmtNum(kTheta, 0)}`
                        : '半剛接'
                      : r === 'roller'
                        ? '內滾'
                        : r === 'slide_shear'
                          ? '剪滑'
                          : r === 'slide_axial'
                            ? '軸滑'
                            : '';
                const sTag = relTag(m.releaseStart, m.semiRigidKthetaStart);
                const eTag = relTag(m.releaseEnd, m.semiRigidKthetaEnd);
                const releaseHint =
                  sTag || eTag
                    ? `（${[sTag && `${m.startNodeId}:${sTag}`, eTag && `${m.endNodeId}:${eTag}`]
                        .filter(Boolean)
                        .join(' ')}）`
                    : '';
                return (
                  <tr
                    key={m.memberId}
                    className={m.isSlack ? 'bg-slate-50/70 text-slate-400 dark:bg-slate-900/40 dark:text-slate-500' : undefined}
                  >
                    <td className="px-3 py-2 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      <span className={m.isSlack ? 'line-through text-slate-400 dark:text-slate-500' : undefined}>
                        {m.memberId}
                      </span>
                      {m.tensionOnly && (
                        <span
                          className={`ml-1.5 rounded px-1 py-0.5 font-sans text-[10px] font-semibold ${
                            m.isSlack
                              ? 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                              : 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300'
                          }`}
                        >
                          {m.isSlack ? '鬆弛 N=0' : '只受拉'}
                        </span>
                      )}
                      {releaseHint && !m.tensionOnly && (
                        <span className="ml-1 font-sans text-[10px] font-normal text-slate-500 dark:text-slate-400">
                          {releaseHint}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {fmtNum(m.length, 2)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {m.tensionOnly ? (
                        <span
                          className={`font-semibold ${
                            m.isSlack
                              ? 'text-slate-500 dark:text-slate-400'
                              : 'text-cyan-700 dark:text-cyan-400'
                          }`}
                        >
                          {m.isSlack ? `鬆弛 (${fmtNum(m.aRel, 2)}A)` : `只受拉 (${fmtNum(m.aRel, 2)}A)`}
                        </span>
                      ) : m.isAxial ? (
                        <span className="font-semibold text-teal-700 dark:text-teal-400">
                          軸力 ({fmtNum(m.aRel, 2)}A)
                        </span>
                      ) : m.isRigid ? (
                        <span className="font-semibold text-amber-700 dark:text-amber-400">
                          ∞ (剛性)
                        </span>
                      ) : (
                        fmtNum(m.iRel, 2)
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {fmtNum(cleanZero(-m.endForcesLocal[0], 1e-6), 2)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {fmtNum(m.endForcesLocal[1], 2)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                      {fmtNum(cleanZero(-m.endForcesLocal[2], 1e-6), 3)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {fmtNum(m.endForcesLocal[4], 2)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                      {fmtNum(cleanZero(-m.endForcesLocal[5], 1e-6), 3)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {fmtNum(m.maxPosM.value, 2)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {fmtNum(m.maxNegM.value, 2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
