import React from 'react';
import { CheckCircle2, Info } from 'lucide-react';
import type { FrameAnalysisResult } from '../types/frame';
import { cleanZero, fmtNum } from '../engine/matrixMath';

interface FrameComparisonViewProps {
  result: FrameAnalysisResult;
}

export const FrameComparisonView: React.FC<FrameComparisonViewProps> = ({ result }) => {
  const mUnit = result.model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const sd = result.slopeDeflection;
  const md = result.momentDistribution;
  const ds = result.directStiffness;
  const fe = result.forceEnergy;

  let maxDiffAll = 0;

  const rows = result.members.flatMap((m) => {
    const dsmIJ = cleanZero(-m.endForcesLocal[2], 1e-6);
    const dsmJI = cleanZero(-m.endForcesLocal[5], 1e-6);
    const dsEnd = ds.applicable ? ds.endMoments[m.memberId] : undefined;
    const sdEnd = sd.applicable ? sd.endMoments[m.memberId] : undefined;
    const mdEnd = md.applicable ? md.endMoments[m.memberId] : undefined;
    const feEnd = fe.applicable ? fe.endMoments[m.memberId] : undefined;

    const calcDiff = (ref: number, vals: Array<number | undefined>) => {
      let maxD = 0;
      for (const v of vals) {
        if (v !== undefined) {
          const d = Math.abs(ref - v);
          if (d > maxD) maxD = d;
        }
      }
      if (maxD > maxDiffAll) maxDiffAll = maxD;
      return maxD;
    };

    return [
      {
        label: `M_${m.startNodeId}${m.endNodeId}`,
        memberId: m.memberId,
        isRigid: m.isRigid,
        isAxial: m.isAxial,
        tensionOnly: m.tensionOnly,
        isSlack: m.isSlack,
        dsm: dsmIJ,
        ds: dsEnd?.mij,
        sd: sdEnd?.mij,
        md: mdEnd?.mij,
        fe: feEnd?.mij,
        diff: calcDiff(dsmIJ, [dsEnd?.mij, sdEnd?.mij, mdEnd?.mij, feEnd?.mij]),
      },
      {
        label: `M_${m.endNodeId}${m.startNodeId}`,
        memberId: m.memberId,
        isRigid: m.isRigid,
        isAxial: m.isAxial,
        tensionOnly: m.tensionOnly,
        isSlack: m.isSlack,
        dsm: dsmJI,
        ds: dsEnd?.mji,
        sd: sdEnd?.mji,
        md: mdEnd?.mji,
        fe: feEnd?.mji,
        diff: calcDiff(dsmJI, [dsEnd?.mji, sdEnd?.mji, mdEnd?.mji, feEnd?.mji]),
      },
    ];
  });

  const dispDiff = fe.applicable
    ? Math.abs(fe.query.valueActual - fe.query.dsmCheckActual)
    : 0;

  const truss = result.truss;
  const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';

  const trussRows = truss.applicable
    ? truss.memberSummary.map((ms) => {
        const jointVal = truss.joints.steps
          .flatMap((s) => s.solved)
          .find((sv) => sv.memberId === ms.memberId)?.force;
        const sectionVal = truss.sections.cuts
          .flatMap((c) => c.equations)
          .find((eq) => eq.targetMemberId === ms.memberId)?.solvedForce;
        const loopVal = truss.loop.indeterminate
          ? truss.loop.indeterminate.finalForces[ms.memberId]
          : undefined;
        let maxD = 0;
        for (const v of [jointVal, sectionVal, loopVal]) {
          if (v !== undefined) maxD = Math.max(maxD, Math.abs(ms.force - v));
        }
        return {
          memberId: ms.memberId,
          dsm: ms.force,
          joint: jointVal,
          section: sectionVal,
          loop: loopVal,
          diff: maxD,
        };
      })
    : [];
  const maxTrussDiff = trussRows.reduce((acc, r) => Math.max(acc, r.diff), 0);

  return (
    <div className="space-y-5">
      {truss.applicable && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                桁架專用解法（節點法／剖面法／迴路法）軸力交叉檢核表
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                並列比對傳統結構矩陣法與桁架專法（節點法、剖面法、靜不定迴路柔度法）所得之桿件軸力（拉力 + / 壓力 -）。
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                最大軸力偏差：{fmtNum(maxTrussDiff, 4)} {fUnit}
              </span>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2.5 font-medium">桁架桿件</th>
                  <th className="px-3 py-2.5 text-right font-medium">傳統矩陣法 ({fUnit})</th>
                  <th className="px-3 py-2.5 text-right font-medium">節點法 ({fUnit})</th>
                  <th className="px-3 py-2.5 text-right font-medium">剖面法 ({fUnit})</th>
                  <th className="px-3 py-2.5 text-right font-medium">迴路柔度法 ({fUnit})</th>
                  <th className="px-3 py-2.5 text-right font-medium">最大偏差</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {trussRows.map((r) => (
                  <tr key={r.memberId}>
                    <td className="px-3 py-2 font-mono font-bold text-slate-900 dark:text-white">
                      {r.memberId}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {fmtNum(r.dsm, 3)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {r.joint !== undefined ? fmtNum(r.joint, 3) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {r.section !== undefined ? fmtNum(r.section, 3) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {r.loop !== undefined ? fmtNum(r.loop, 3) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {fmtNum(r.diff, 4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              結構學多法數值交叉檢核表（共 11 法）
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              並列比對傳統結構矩陣法、直接勁度法、傾角變位法、綜合彎矩分配法，以及力法／能量法（諧合變位法、最小功法、單位力法、卡氏第二定理）所得之桿端彎矩（順時針 CW 為正）；純桁架另附上方節點法／剖面法／迴路法軸力核對。
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              最大彎矩偏差：{fmtNum(maxDiffAll, 4)} {mUnit}
            </span>
          </div>
        </div>

        {result.tensionOnlySummary?.hasTensionOnlyMembers && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-cyan-200 bg-cyan-50/70 p-3 text-xs text-cyan-950 dark:border-cyan-800/60 dark:bg-cyan-950/30 dark:text-cyan-100">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-600 dark:text-cyan-400" />
            <span>
              本模型含只受拉桿件，經 {result.tensionOnlySummary.iterations} 次非線性迭代後，受拉有效桿件為「
              {result.tensionOnlySummary.activeMemberIds.join('、') || '無'}」，受壓鬆弛退出桿件（N = 0）為「
              {result.tensionOnlySummary.slackMemberIds.join('、') || '無'}」。其餘各古典解法均對收斂後之有效結構求解並交叉核對。
            </span>
          </div>
        )}

        {!result.model.ignoreAxialDeformation && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              目前模型已取消「忽略軸向變形」，傳統結構矩陣法納入 EA 軸向變形，而直接勁度法、傾角變位法、綜合彎矩分配法與力法／能量法依經典手算假設忽略軸向變形（EA→∞），兩者間可能出現微小差異。
            </span>
          </div>
        )}

        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2.5 font-medium">桿端彎矩</th>
                <th className="px-3 py-2.5 text-right font-medium">傳統矩陣法 ({mUnit})</th>
                <th className="px-3 py-2.5 text-right font-medium">直接勁度法 ({mUnit})</th>
                <th className="px-3 py-2.5 text-right font-medium">傾角變位法 ({mUnit})</th>
                <th className="px-3 py-2.5 text-right font-medium">綜合彎矩分配法 ({mUnit})</th>
                <th className="px-3 py-2.5 text-right font-medium">諧合變位／最小功法 ({mUnit})</th>
                <th className="px-3 py-2.5 text-right font-medium">最大偏差</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {rows.map((r) => (
                <tr key={r.label}>
                  <td className="px-3 py-2 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                    {r.label}
                    {r.isRigid && (
                      <span className="ml-1.5 rounded bg-amber-100 px-1 py-0.5 font-mono text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        EI=∞
                      </span>
                    )}
                    {r.tensionOnly && !truss.applicable ? (
                      <span
                        className={`ml-1.5 rounded px-1 py-0.5 font-sans text-[10px] font-semibold ${
                          r.isSlack
                            ? 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                            : 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300'
                        }`}
                      >
                        {r.isSlack ? '只受拉・鬆弛' : '只受拉'}
                      </span>
                    ) : r.isAxial && !truss.applicable ? (
                      <span className="ml-1.5 rounded bg-teal-100 px-1 py-0.5 font-sans text-[10px] font-semibold text-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                        軸力桿
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {fmtNum(r.dsm, 3)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {r.ds !== undefined ? fmtNum(r.ds, 3) : '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {r.sd !== undefined ? fmtNum(r.sd, 3) : '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {r.md !== undefined ? fmtNum(r.md, 3) : '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {r.fe !== undefined ? fmtNum(r.fe, 3) : '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {fmtNum(r.diff, 4)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Displacement verification row */}
        {fe.applicable && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/50">
            <div className="font-semibold text-slate-900 dark:text-white">
              單位力法／卡氏第二定理 指定變位核對（節點 {fe.query.nodeId} · {fe.query.dof}）
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-6 gap-y-1 font-mono tabular-nums text-slate-700 dark:text-slate-300">
              <span>
                能量解析積分值：{fmtNum(fe.query.valueActual, 6)} {fe.query.resultUnit}（= {fmtNum(fe.query.valueEI, 3)} / EI₀）
              </span>
              <span>
                結構矩陣法：{fmtNum(fe.query.dsmCheckActual, 6)} {fe.query.resultUnit}
              </span>
              <span className="text-emerald-700 dark:text-emerald-400">
                偏差：{fmtNum(dispDiff, 7)} {fe.query.resultUnit}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Full Nodal Displacement & Rotation Cross-Check Table */}
      {(() => {
        let maxDispMmDiff = 0;
        let maxRotRadDiff = 0;

        const dispRows = result.nodes.flatMap((n) => {
          const dsD = ds.applicable ? ds.nodalDisplacements[n.nodeId] : undefined;
          const sdD = sd.applicable ? sd.nodalDisplacements[n.nodeId] : undefined;
          const mdD = md.applicable ? md.nodalDisplacements[n.nodeId] : undefined;

          const calcD = (ref: number, vals: Array<number | undefined>) => {
            let best = 0;
            for (const v of vals) {
              if (v !== undefined) {
                const d = Math.abs(ref - v);
                if (d > best) best = d;
              }
            }
            return best;
          };

          const uxDiffMm = calcD(n.ux * 1000, [
            dsD ? dsD.ux * 1000 : undefined,
            sdD ? sdD.ux * 1000 : undefined,
            mdD ? mdD.ux * 1000 : undefined,
          ]);
          const uyDiffMm = calcD(n.uy * 1000, [
            dsD ? dsD.uy * 1000 : undefined,
            sdD ? sdD.uy * 1000 : undefined,
            mdD ? mdD.uy * 1000 : undefined,
          ]);
          const thDiffRad = calcD(n.theta, [dsD?.theta, sdD?.theta, mdD?.theta]);

          if (uxDiffMm > maxDispMmDiff) maxDispMmDiff = uxDiffMm;
          if (uyDiffMm > maxDispMmDiff) maxDispMmDiff = uyDiffMm;
          if (thDiffRad > maxRotRadDiff) maxRotRadDiff = thDiffRad;

          return [
            {
              key: `${n.nodeId}-ux`,
              label: `u_${n.nodeId}x`,
              unit: 'mm',
              digits: 3,
              dsm: n.ux * 1000,
              ds: dsD ? dsD.ux * 1000 : undefined,
              sd: sdD ? sdD.ux * 1000 : undefined,
              md: mdD ? mdD.ux * 1000 : undefined,
              diff: uxDiffMm,
              diffDigits: 4,
            },
            {
              key: `${n.nodeId}-uy`,
              label: `u_${n.nodeId}y`,
              unit: 'mm',
              digits: 3,
              dsm: n.uy * 1000,
              ds: dsD ? dsD.uy * 1000 : undefined,
              sd: sdD ? sdD.uy * 1000 : undefined,
              md: mdD ? mdD.uy * 1000 : undefined,
              diff: uyDiffMm,
              diffDigits: 4,
            },
            {
              key: `${n.nodeId}-th`,
              label: `θ_${n.nodeId}`,
              unit: 'rad',
              digits: 6,
              dsm: cleanZero(-n.theta, 1e-12),
              ds: dsD ? cleanZero(-dsD.theta, 1e-12) : undefined,
              sd: sdD ? cleanZero(-sdD.theta, 1e-12) : undefined,
              md: mdD ? cleanZero(-mdD.theta, 1e-12) : undefined,
              diff: thDiffRad,
              diffDigits: 7,
            },
          ];
        });

        return (
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-slate-950 dark:text-white">
                  各節點變位（位移與轉角）多法交叉檢核表
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  比對傳統結構矩陣法、直接勁度法、傾角變位法與綜合彎矩分配法求得之全部節點水平位移 uₓ（→+）、垂直位移 uᵧ（↑+）及轉角 θ（↻+）。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <span>最大位移偏差：{fmtNum(maxDispMmDiff, 4)} mm</span>
                <span>最大轉角偏差：{fmtNum(maxRotRadDiff, 6)} rad</span>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">變位分量</th>
                    <th className="px-3 py-2.5 font-medium">單位</th>
                    <th className="px-3 py-2.5 text-right font-medium">傳統矩陣法</th>
                    <th className="px-3 py-2.5 text-right font-medium">直接勁度法</th>
                    <th className="px-3 py-2.5 text-right font-medium">傾角變位法</th>
                    <th className="px-3 py-2.5 text-right font-medium">綜合彎矩分配法</th>
                    <th className="px-3 py-2.5 text-right font-medium">最大偏差</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {dispRows.map((r) => (
                    <tr key={r.key}>
                      <td className="px-3 py-1.5 font-mono font-bold text-slate-900 dark:text-white">
                        {r.label}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-slate-500 dark:text-slate-400">
                        {r.unit}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                        {fmtNum(r.dsm, r.digits)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                        {r.ds !== undefined ? fmtNum(r.ds, r.digits) : '—'}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                        {r.sd !== undefined ? fmtNum(r.sd, r.digits) : '—'}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                        {r.md !== undefined ? fmtNum(r.md, r.digits) : '—'}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {fmtNum(r.diff, r.diffDigits)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })()}
    </div>
  );
};
