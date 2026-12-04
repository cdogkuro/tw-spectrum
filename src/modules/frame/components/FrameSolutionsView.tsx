import React, { useState } from 'react';
import { AlertCircle, ChevronDown, ChevronRight } from 'lucide-react';
import type {
  DisplacementQuery,
  FrameAnalysisResult,
  FrameSolutionMethod,
  QueryDof,
  SyntheticMdColumn,
  SyntheticMdTableRow,
} from '../types/frame';
import { cleanZero, fmtNum, fmtSigned, formatMatrixLatex, formatVectorLatex } from '../engine/matrixMath';
import { MathBlock, MathInline } from './MathFormula';

interface FrameSolutionsViewProps {
  result: FrameAnalysisResult;
  onChangeDisplacementQuery: (query: DisplacementQuery) => void;
}

const METHOD_TABS: Array<{
  id: FrameSolutionMethod;
  label: string;
  group: '位移法' | '力法／能量法';
}> = [
  { id: 'slope_deflection', label: '傾角變位法', group: '位移法' },
  { id: 'moment_distribution', label: '綜合彎矩分配法', group: '位移法' },
  { id: 'matrix_stiffness', label: '結構矩陣法', group: '位移法' },
  { id: 'consistent_deformation', label: '諧合變位法', group: '力法／能量法' },
  { id: 'least_work', label: '最小功法', group: '力法／能量法' },
  { id: 'unit_load', label: '單位力法', group: '力法／能量法' },
  { id: 'castigliano', label: '卡氏第二定理', group: '力法／能量法' },
];

const StepCard: React.FC<{
  stepNum: number;
  title: string;
  children: React.ReactNode;
}> = ({ stepNum, title, children }) => (
  <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
    <div className="flex items-baseline gap-2.5 border-b border-slate-100 pb-3 dark:border-slate-800">
      <span className="font-mono text-xs font-bold text-blue-700 dark:text-sky-400">
        步驟 {String(stepNum).padStart(2, '0')}
      </span>
      <h3 className="text-sm font-bold text-slate-950 dark:text-white">{title}</h3>
    </div>
    <div className="mt-3.5 space-y-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
      {children}
    </div>
  </section>
);

const NodalDisplacementSummaryTable: React.FC<{
  nodeIds: string[];
  displacements: Record<string, { ux: number; uy: number; theta: number }>;
  baseEI: number;
  onInspectDof?: (nodeId: string, dof: QueryDof) => void;
  inspectLabel?: string;
}> = ({ nodeIds, displacements, baseEI, onInspectDof, inspectLabel = '詳解' }) => (
  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
    <table className="w-full border-collapse text-left text-xs">
      <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
        <tr>
          <th className="px-3 py-2 font-medium">節點</th>
          <th className="px-3 py-2 text-right font-medium">uₓ (mm)</th>
          <th className="px-3 py-2 text-right font-medium">EI₀·uₓ</th>
          <th className="px-3 py-2 text-right font-medium">uᵧ (mm)</th>
          <th className="px-3 py-2 text-right font-medium">EI₀·uᵧ</th>
          <th className="px-3 py-2 text-right font-medium">θ (rad, ↺+)</th>
          <th className="px-3 py-2 text-right font-medium">EI₀·θ</th>
          {onInspectDof && <th className="px-3 py-2 text-center font-medium">積分推導</th>}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
        {nodeIds.map((nodeId) => {
          const d = displacements[nodeId] ?? { ux: 0, uy: 0, theta: 0 };
          return (
            <tr key={nodeId}>
              <td className="px-3 py-1.5 font-mono font-bold text-slate-900 dark:text-white">
                {nodeId}
              </td>
              <td className="px-3 py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                {fmtNum(d.ux * 1000, 3)}
                {Math.abs(d.ux) > 1e-9 && (
                  <span className="ml-0.5 text-[10px] text-slate-400">{d.ux > 0 ? '→' : '←'}</span>
                )}
              </td>
              <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {fmtNum(d.ux * baseEI, 3)}
              </td>
              <td className="px-3 py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                {fmtNum(d.uy * 1000, 3)}
                {Math.abs(d.uy) > 1e-9 && (
                  <span className="ml-0.5 text-[10px] text-slate-400">{d.uy > 0 ? '↑' : '↓'}</span>
                )}
              </td>
              <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {fmtNum(d.uy * baseEI, 3)}
              </td>
              <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400 whitespace-nowrap">
                {fmtNum(d.theta, 6)}
                {Math.abs(d.theta) > 1e-9 && (
                  <span className="ml-0.5 text-[10px] text-slate-400">
                    {d.theta > 0 ? '↺' : '↻'}
                  </span>
                )}
              </td>
              <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {fmtNum(d.theta * baseEI, 3)}
              </td>
              {onInspectDof && (
                <td className="px-2 py-1.5 text-center whitespace-nowrap">
                  <div className="inline-flex items-center gap-1">
                    {(['ux', 'uy', 'theta'] as QueryDof[]).map((dof) => (
                      <button
                        key={dof}
                        type="button"
                        onClick={() => onInspectDof(nodeId, dof)}
                        title={`以${inspectLabel}推導節點 ${nodeId} 之 ${dof}`}
                        className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-sky-700 dark:hover:text-sky-300"
                      >
                        {dof === 'ux' ? 'uₓ' : dof === 'uy' ? 'uᵧ' : 'θ'}
                      </button>
                    ))}
                  </div>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);

const SyntheticMdTable: React.FC<{
  columns: SyntheticMdColumn[];
  rows: SyntheticMdTableRow[];
  mUnit: string;
}> = ({ columns, rows, mUnit }) => {
  const nodeGroups: Array<{ nodeId: string; count: number }> = [];
  for (const col of columns) {
    const last = nodeGroups[nodeGroups.length - 1];
    if (last && last.nodeId === col.nodeId) {
      last.count += 1;
    } else {
      nodeGroups.push({ nodeId: col.nodeId, count: 1 });
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="font-semibold text-slate-900 dark:text-white">
          綜合彎矩分配總表（精確一次分配，無須逐次反覆迭代）
        </div>
        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
          順時針（CW）為正 · 單位：{mUnit}
        </span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full border-collapse text-right font-mono text-xs tabular-nums">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-100/80 text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              <th className="px-3 py-2 text-left font-sans font-semibold">節點</th>
              {nodeGroups.map((g, i) => (
                <th
                  key={`${g.nodeId}-${i}`}
                  colSpan={g.count}
                  className="border-l border-slate-200 px-2 py-2 text-center font-bold dark:border-slate-800"
                >
                  節點 {g.nodeId}
                </th>
              ))}
            </tr>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              <th className="px-3 py-1.5 text-left font-sans font-medium">桿端</th>
              {columns.map((c) => (
                <th
                  key={c.key}
                  className="border-l border-slate-200/80 px-2.5 py-1.5 text-center font-semibold dark:border-slate-800"
                >
                  {c.isSpring ? `${c.nodeId}(kθ)` : `${c.key}${c.isPinModified ? '*' : ''}`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {rows.map((row, idx) => (
              <tr
                key={`${row.label}-${idx}`}
                className={
                  row.type === 'total'
                    ? 'bg-blue-50/80 font-bold text-blue-950 dark:bg-sky-950/40 dark:text-sky-100'
                    : row.type === 'df' || row.type === 'cof'
                      ? 'bg-slate-50/70 text-slate-600 dark:bg-slate-950/30 dark:text-slate-400'
                      : row.type === 'sway_expr'
                        ? 'bg-amber-50/40 text-amber-900 dark:bg-amber-950/20 dark:text-amber-200'
                        : ''
                }
              >
                <td className="px-3 py-1.5 text-left font-sans font-medium whitespace-nowrap">
                  {row.label}
                </td>
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className="border-l border-slate-200/60 px-2.5 py-1.5 dark:border-slate-800/80"
                  >
                    {row.type === 'sway_expr'
                      ? (row.textValues?.[c.key] ?? '0')
                      : fmtNum(
                          row.values?.[c.key] ?? 0,
                          row.type === 'df' ? 4 : row.type === 'cof' ? 2 : 3
                        )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const FrameSolutionsView: React.FC<FrameSolutionsViewProps> = ({
  result,
  onChangeDisplacementQuery,
}) => {
  const [method, setMethod] = useState<FrameSolutionMethod>('slope_deflection');
  const [expandedMatrixMembers, setExpandedMatrixMembers] = useState<Record<string, boolean>>({});

  const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = result.model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const sd = result.slopeDeflection;
  const md = result.momentDistribution;
  const dsm = result.matrixDerivation;
  const fe = result.forceEnergy;

  const toggleMatrixMember = (id: string) => {
    setExpandedMatrixMembers((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderQuerySelector = () => (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/60 px-4 py-3 text-xs dark:border-sky-800/70 dark:bg-sky-950/30">
      <div className="font-semibold text-blue-950 dark:text-sky-100">
        指定欲求變位之節點與自由度（即時重新推導積分過程）：
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
          <span>節點</span>
          <select
            value={fe.query.nodeId}
            onChange={(e) =>
              onChangeDisplacementQuery({
                nodeId: e.target.value,
                dof: fe.query.dof,
              })
            }
            className="rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
          >
            {result.nodes.map((n) => (
              <option key={n.nodeId} value={n.nodeId}>
                節點 {n.nodeId}
              </option>
            ))}
          </select>
        </label>
        <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
          <span>變位分量</span>
          <select
            value={fe.query.dof}
            onChange={(e) =>
              onChangeDisplacementQuery({
                nodeId: fe.query.nodeId,
                dof: e.target.value as QueryDof,
              })
            }
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="ux">水平位移 Δx（向右+）</option>
            <option value="uy">垂直位移 Δy（向上+）</option>
            <option value="theta">節點轉角 θ（逆時針+）</option>
          </select>
        </label>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Method Selector Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-1.5">
          {METHOD_TABS.map((t) => {
            const active = method === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setMethod(t.id)}
                className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-blue-600 text-white dark:bg-sky-600'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
          <span>題目：{result.model.title}</span>
          <span aria-hidden="true">·</span>
          <span>
            靜不定度 r = {result.staticCheck.staticIndeterminacy}
            {result.model.ignoreAxialDeformation && result.staticCheck.axialIndeterminacy > 0
              ? `（不計軸向，已扣 ${result.staticCheck.axialIndeterminacy} 軸向束制）`
              : ''}
          </span>
          <span aria-hidden="true">·</span>
          <span>動不定度 = {result.staticCheck.kinematicIndeterminacyInext}</span>
          <span aria-hidden="true">·</span>
          <span>獨立側移數 s = {result.staticCheck.swayModeCount}</span>
          <span aria-hidden="true">·</span>
          <span>符號約定：桿端彎矩順時針（CW）為正</span>
        </div>
      </div>

      {/* ================= 1. 傾角變位法 ================= */}
      {method === 'slope_deflection' && (
        <div className="space-y-4">
          {sd.warning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{sd.warning}</span>
            </div>
          )}

          {sd.applicable && (
            <>
              <StepCard stepNum={1} title="運動自由度判別（節點轉角與獨立側移）">
                <p>
                  忽略桿件軸向變形，本結構共有{' '}
                  <strong className="font-mono">{sd.unknownSymbols.length}</strong> 個未知變位自由度（其中獨立側移模態{' '}
                  <strong className="font-mono">{sd.swayModes.length}</strong> 個）：
                </p>
                <div className="flex flex-wrap gap-x-5 gap-y-1.5 rounded-lg bg-slate-50 p-3 dark:bg-slate-950/50">
                  {sd.unknownSymbols.map((sym, i) => (
                    <span key={sym} className="inline-flex items-center gap-1.5">
                      <MathInline tex={sym} />
                      <span className="text-slate-500 dark:text-slate-400">
                        （{sd.unknownDescriptions[i]}）
                      </span>
                    </span>
                  ))}
                </div>
                {sd.swayModes.length === 0 ? (
                  <p className="text-slate-500 dark:text-slate-400">
                    幾何檢核結果：無獨立側移（所有桿件弦轉角 <MathInline tex="\psi_{ij} = 0" />）。
                  </p>
                ) : (
                  <div className="space-y-1">
                    {sd.swayModes.map((sm) => {
                      const activeMembers = Object.entries(sm.memberChordRotations)
                        .filter(([, v]) => Math.abs(v) > 1e-8)
                        .map(([id, v]) => `\\psi_{${id}} = ${fmtNum(v, 4)}\\,${sm.symbol}`);
                      return (
                        <div key={sm.symbol} className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/50">
                          <span className="font-semibold">{sm.description}：</span>
                          <MathInline tex={activeMembers.join(',\\quad ')} />
                        </div>
                      );
                    })}
                  </div>
                )}
              </StepCard>

              <StepCard stepNum={2} title="各桿件固端彎矩（FEM）計算">
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件</th>
                        <th className="px-3 py-2 font-medium">載重與公式說明</th>
                        <th className="px-3 py-2 text-right font-medium">FEMᵢⱼ ({mUnit})</th>
                        <th className="px-3 py-2 text-right font-medium">FEMⱼᵢ ({mUnit})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {sd.memberEquations.map((me) => (
                        <tr key={me.memberId}>
                          <td className="px-3 py-2 font-mono font-bold">{me.memberId}</td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                            {me.femFormulaNote}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {fmtNum(me.femIJ, 3)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {fmtNum(me.femJI, 3)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </StepCard>

              <StepCard stepNum={3} title="建立各桿件傾角變位方程式（M、θ、ψ 均以順時針為正）">
                <MathBlock tex="M_{ij} = FEM_{ij} + \frac{2EI}{L}\left(2\theta_i + \theta_j - 3\psi_{ij}\right),\qquad M_{ji} = FEM_{ji} + \frac{2EI}{L}\left(\theta_i + 2\theta_j - 3\psi_{ij}\right)" />
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
                  {sd.memberEquations.map((me) => (
                    <div key={me.memberId} className="space-y-1 border-b border-slate-200/60 pb-2 last:border-b-0 last:pb-0 dark:border-slate-800">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        桿件 {me.memberId}（L = {fmtNum(me.length, 2)} m, {fmtNum(me.iRel, 2)}I）
                      </div>
                      <MathBlock tex={me.eqIJLatex} />
                      <MathBlock tex={me.eqJILatex} />
                    </div>
                  ))}
                </div>
              </StepCard>

              <StepCard stepNum={4} title="平衡方程式與求解未知變位">
                <div className="space-y-2.5">
                  {sd.equilibriumEquations.map((eq, i) => (
                    <div
                      key={i}
                      className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/40"
                    >
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        ({i + 1}) <MathInline tex={eq.title} />
                      </div>
                      <MathBlock tex={eq.latex} />
                      <MathBlock tex={`\\Rightarrow\\; ${eq.expandedLatex}`} />
                    </div>
                  ))}
                </div>

                {sd.unknownSymbols.length > 0 && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 dark:border-sky-800/60 dark:bg-sky-950/30">
                    <div className="font-semibold text-blue-950 dark:text-sky-100">
                      解聯立方程式得各未知變位（轉角順時針 CW 為正）：
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {sd.unknownSymbols.map((sym, i) => (
                        <div key={sym} className="font-mono text-xs">
                          <MathInline
                            tex={`EI_0\\,${sym} = ${fmtNum(sd.unknownValuesEI[i], 3)} \\quad\\Rightarrow\\quad ${sym} = ${fmtNum(sd.unknownValuesActual[i], 6)}`}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    各節點完整位移與轉角彙總（已換算為全域座標：uₓ→、uᵧ↑、θ 逆時針 ↺ 為正）：
                  </div>
                  <NodalDisplacementSummaryTable
                    nodeIds={result.nodes.map((n) => n.nodeId)}
                    displacements={sd.nodalDisplacements}
                    baseEI={result.model.baseEI}
                  />
                </div>
              </StepCard>

              <StepCard stepNum={5} title="回代求得各桿端彎矩">
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件</th>
                        <th className="px-3 py-2 text-right font-medium">Mᵢⱼ ({mUnit})</th>
                        <th className="px-3 py-2 text-right font-medium">Mⱼᵢ ({mUnit})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {sd.memberEquations.map((me) => (
                        <tr key={me.memberId}>
                          <td className="px-3 py-2 font-mono font-bold">{me.memberId}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                            {fmtNum(me.finalMIJ, 3)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                            {fmtNum(me.finalMJI, 3)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </StepCard>
            </>
          )}
        </div>
      )}

      {/* ================= 2. 綜合彎矩分配法（精確一次分配法） ================= */}
      {method === 'moment_distribution' && (
        <div className="space-y-4">
          {md.warning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{md.warning}</span>
            </div>
          )}

          <StepCard stepNum={1} title="桿端勁度因子 K、分配係數 DF 與傳遞係數 COF">
            <p>
              綜合彎矩分配法將無窮次分配與傳遞綜合為<strong>精確一次分配</strong>（免除傳統逐次反覆迭代誤差）。遠端剛接／固定端取{' '}
              <MathInline tex="K = \frac{4EI}{L}" />（<MathInline tex="COF = +\frac{1}{2}" />）；遠端為真實鉸端或滾支端則修正為{' '}
              <MathInline tex="K^* = \frac{3EI}{L}" />（<MathInline tex="COF = 0" />，以 * 標註）；桿內剪力滑接取{' '}
              <MathInline tex="K^* = \frac{EI}{L}" />（<MathInline tex="COF = -1" />）。
            </p>
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">節點</th>
                    <th className="px-3 py-2 font-medium">桿端</th>
                    <th className="px-3 py-2 font-medium">勁度公式</th>
                    <th className="px-3 py-2 text-right font-medium">相對 K / EI₀</th>
                    <th className="px-3 py-2 text-right font-medium">分配係數 DF</th>
                    <th className="px-3 py-2 text-right font-medium">傳遞係數 COF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {md.jointStiffnessTable.flatMap((jt) =>
                    jt.members.map((m, idx) => (
                      <tr key={`${jt.nodeId}-${m.memberId}-${idx}`}>
                        <td className="px-3 py-1.5 font-mono font-bold">
                          {idx === 0 ? jt.nodeId : ''}
                        </td>
                        <td className="px-3 py-1.5 font-mono">
                          {m.isSpring
                            ? `${jt.nodeId} 抗彎彈簧`
                            : `${jt.nodeId}${m.farNodeId}${m.isPinModified ? '*' : ''}`}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-slate-600 dark:text-slate-300">
                          {m.stiffnessFormula}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                          {fmtNum(m.stiffnessFactor, 3)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                          {fmtNum(m.df, 4)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                          {fmtNum(m.cof, 2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </StepCard>

          <StepCard
            stepNum={2}
            title={
              md.hasSway
                ? '固端彎矩 FEM⁰、節點初始不平衡彎矩 U⁰ 與側移固端彎矩代數式 FEM^Δ'
                : '固端彎矩 FEM⁰ 與各自由節點初始不平衡彎矩 U⁰'
            }
          >
            <p>
              先鎖住所有自由節點與側移自由度，計算外載重產生之固端彎矩{' '}
              <MathInline tex="FEM_{ij}^0" />（遠端真實鉸端已先釋放修正{' '}
              <MathInline tex="FEM_{ij}^{0*} = FEM_{ij}^0 - \frac{1}{2}FEM_{ji}^0" />
              ），並求各自由轉動節點之初始不平衡彎矩{' '}
              <MathInline tex="U_i^0 = \sum_j FEM_{ij}^0 - M_{i,\text{外}}^{\text{CW}}" />：
            </p>
            {md.jointUnknowns.length > 0 ? (
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 rounded-lg bg-slate-50 p-3 dark:bg-slate-950/50">
                {md.jointUnknowns.map((ju) => (
                  <span key={ju.nodeId} className="inline-flex items-center gap-1.5 font-mono text-xs">
                    <MathInline tex={`U_{${ju.nodeId}}^0 = ${fmtNum(ju.initialUnbalanced, 3)}\\;\\text{${mUnit}}`} />
                    {Math.abs(ju.externalMomentCW) > 1e-6 && (
                      <span className="text-[11px] text-slate-500">
                        （含外加節點彎矩 {fmtNum(ju.externalMomentCW, 2)}）
                      </span>
                    )}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-slate-500 dark:text-slate-400">
                本結構無自由轉動節點（所有節點皆受彎矩束制或已凝縮為鉸端）。
              </p>
            )}

            {md.hasSway && (
              <div className="space-y-2 rounded-lg border border-amber-200/80 bg-amber-50/50 p-3.5 dark:border-amber-800/50 dark:bg-amber-950/20">
                <div className="font-semibold text-amber-950 dark:text-amber-200">
                  側移固端彎矩代數化（免除傳統兩階段分開迭代，直接令側移基準彎矩為未知數{' '}
                  <MathInline tex={md.swayParams.map((sp) => sp.symbol).join(',\\;')} />）：
                </div>
                {md.swayParams.map((sp) => (
                  <div key={sp.modeIndex} className="space-y-1 text-xs">
                    <div>
                      <span className="font-semibold">{sp.description}：</span>
                      令 <MathInline tex={sp.relationLatex} />，則各側移桿端之側移固端彎矩為：
                    </div>
                    <div className="pl-2">
                      {sp.swayFemLatex.length > 0 ? (
                        <MathInline
                          tex={sp.swayFemLatex
                            .map((item) => `FEM_{${item.key}}^{\\Delta} = ${item.expr}`)
                            .join(',\\quad ')}
                        />
                      ) : (
                        <span className="text-slate-500">
                          本模態僅涉及平移彈簧變位，桿端側移固端彎矩為 0。
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </StepCard>

          <StepCard stepNum={3} title="建立綜合總分配平衡方程式並一次求解精確未知數">
            <p>
              設各自由節點 <MathInline tex="i" /> 歷經無窮次分配與傳遞後之<strong>總分配彎矩</strong>為{' '}
              <MathInline tex="D_i = \sum_{n=1}^{\infty}(-U_i^{(n)})" />，則任意桿端最終彎矩可由綜合公式一次寫成：
            </p>
            <MathBlock
              tex={
                md.hasSway
                  ? 'M_{ij} = FEM_{ij}^0 + FEM_{ij}^{\\Delta}(S) + \\underbrace{DF_{ij}\\,D_i}_{\\Sigma DM_{ij}} + \\underbrace{COF_{ji}\\,DF_{ji}\\,D_j}_{\\Sigma CM_{ij}}'
                  : 'M_{ij} = FEM_{ij}^0 + \\underbrace{DF_{ij}\\,D_i}_{\\Sigma DM_{ij}} + \\underbrace{COF_{ji}\\,DF_{ji}\\,D_j}_{\\Sigma CM_{ij}}'
              }
            />

            {md.equations.length > 0 ? (
              <div className="space-y-2.5">
                {md.equations.map((eq, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/40"
                  >
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      ({idx + 1}) <MathInline tex={eq.title} />
                    </div>
                    <MathBlock tex={eq.symbolicLatex} />
                    <MathBlock tex={`\\Rightarrow\\; ${eq.expandedLatex}`} />
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-slate-500 dark:text-slate-400">
                本結構無未知總分配彎矩與側移參數，固端彎矩即為最終精確解。
              </p>
            )}

            {md.twoJointLoopNote && (
              <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300">
                <div className="font-semibold text-slate-900 dark:text-white">
                  無窮等比傳遞迴路檢視（節點 {md.twoJointLoopNote.jointA} ↔ {md.twoJointLoopNote.jointB}）：
                </div>
                <MathBlock tex={md.twoJointLoopNote.formulaLatex} />
              </div>
            )}

            {md.applicable && (md.jointUnknowns.length > 0 || md.swayParams.length > 0) && (
              <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 dark:border-sky-800/60 dark:bg-sky-950/30">
                <div className="font-semibold text-blue-950 dark:text-sky-100">
                  一次求解得精確總分配彎矩{md.hasSway ? '與側移參數' : ''}：
                </div>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {md.jointUnknowns.map((ju) => (
                    <div key={ju.nodeId} className="font-mono text-xs text-blue-900 dark:text-sky-200">
                      <MathInline
                        tex={`${ju.symbol} = ${fmtNum(ju.solvedD, 3)}\\;\\text{${mUnit}} \\quad (\\theta_{${ju.nodeId}} = ${fmtNum(ju.solvedThetaCW, 6)}\\;\\text{rad})`}
                      />
                    </div>
                  ))}
                  {md.swayParams.map((sp) => (
                    <div key={sp.modeIndex} className="font-mono text-xs text-blue-900 dark:text-sky-200">
                      <MathInline
                        tex={`${sp.symbol} = ${fmtNum(sp.solvedS, 3)}\\;\\text{${mUnit}} \\quad (${sp.swaySymbol} = ${fmtNum(sp.solvedDelta, 6)}\\;\\text{m})`}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </StepCard>

          {md.applicable && (
            <StepCard stepNum={4} title="綜合彎矩分配總表與平衡檢核">
              <SyntheticMdTable columns={md.columns} rows={md.tableRows} mUnit={mUnit} />
              {md.jointBalanceChecks.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-600 dark:bg-slate-950/50 dark:text-slate-300">
                  <span className="font-sans font-semibold text-slate-800 dark:text-slate-200">
                    節點彎矩平衡檢核：
                  </span>
                  {md.jointBalanceChecks.map((chk) => (
                    <span key={chk.nodeId}>
                      ΣM_{chk.nodeId} = {fmtNum(chk.sumMoment, 3)}
                      {Math.abs(chk.externalMomentCW) > 1e-6
                        ? `（外力偶 ${fmtNum(chk.externalMomentCW, 2)}，殘差 ${fmtNum(chk.residual, 4)}）`
                        : `（殘差 ${fmtNum(chk.residual, 4)}）`}
                    </span>
                  ))}
                </div>
              )}
            </StepCard>
          )}

          {md.applicable && (
            <StepCard stepNum={5} title="由總分配彎矩 Dᵢ 與側移參數反求各節點轉角與位移">
              <p>
                綜合彎矩分配法求得各自由節點總分配彎矩 <MathInline tex="D_i" /> 後，可直接由勁度關係一次反求各節點轉角與側移量（若有採修正勁度 <MathInline tex="K^* = 3EI/L" /> 凝縮之鉸端節點，則由桿端彎矩為零之條件 <MathInline tex="M_{pq}=0" /> 回代求其轉角）：
              </p>
              <MathBlock
                tex={
                  md.hasSway
                    ? '\\theta_i^{\\text{CW}} = \\frac{D_i}{\\sum K_i}, \\qquad \\Delta_s = \\frac{S_s}{c_s\\,EI_0}, \\qquad \\theta_i^{\\text{CCW}} = -\\theta_i^{\\text{CW}}'
                    : '\\theta_i^{\\text{CW}} = \\frac{D_i}{\\sum K_i}, \\qquad \\theta_i^{\\text{CCW}} = -\\theta_i^{\\text{CW}}'
                }
              />
              <NodalDisplacementSummaryTable
                nodeIds={result.nodes.map((n) => n.nodeId)}
                displacements={md.nodalDisplacements}
                baseEI={result.model.baseEI}
              />
            </StepCard>
          )}
        </div>
      )}

      {/* ================= 3. 結構矩陣法（直接勁度法） ================= */}
      {method === 'matrix_stiffness' && (
        <div className="space-y-4">
          <StepCard stepNum={1} title="結構整體自由度編號與邊界劃分">
            <p>
              總自由度數 <strong className="font-mono">{dsm.KfullSize}</strong>（每節點 3 個自由度{' '}
              <MathInline tex="u, v, \theta" />），劃分為{' '}
              <strong className="font-mono">{dsm.freeDofLabels.length}</strong> 個未知自由自由度{' '}
              <MathInline tex="\{D_f\}" /> 與{' '}
              <strong className="font-mono">{dsm.restrainedDofLabels.length}</strong> 個支承束制自由度{' '}
              <MathInline tex="\{D_r\} = \{0\}" />：
            </p>
            <MathBlock
              tex={`\\{D_f\\} = \\begin{bmatrix} ${dsm.freeDofLabels.join(' & ')} \\end{bmatrix}^T`}
            />
          </StepCard>

          <StepCard stepNum={2} title="各桿件局部／整體勁度矩陣與固端力向量">
            <p>
              每根桿件計算局部勁度矩陣 <MathInline tex="[k_{\text{loc}}]" /> 與座標轉換矩陣{' '}
              <MathInline tex="[T]" />，轉換至整體座標{' '}
              <MathInline tex="[k_{\text{glob}}] = [T]^T [k_{\text{loc}}] [T]" />（點擊可展開完整 6×6 矩陣）：
            </p>
            <div className="space-y-2">
              {dsm.memberSummaries.map((ms) => {
                const open = Boolean(expandedMatrixMembers[ms.memberId]);
                return (
                  <div
                    key={ms.memberId}
                    className="rounded-lg border border-slate-200 dark:border-slate-800"
                  >
                    <button
                      type="button"
                      onClick={() => toggleMatrixMember(ms.memberId)}
                      className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-mono font-bold text-blue-700 dark:text-sky-400">
                          桿件 {ms.memberId}
                        </span>
                        <span className="font-mono text-slate-600 dark:text-slate-300">
                          L = {fmtNum(ms.length, 2)} m · α = {fmtNum(ms.angleDeg, 1)}° · cos ={' '}
                          {fmtNum(ms.cos, 3)} · sin = {fmtNum(ms.sin, 3)}
                        </span>
                      </div>
                      {open ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                    </button>
                    {open && (
                      <div className="space-y-2 border-t border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          對應整體自由度：<MathInline tex={`[${ms.dofMap.join(',\\; ')}]`} />
                        </div>
                        <div className="text-[11px] font-semibold">局部勁度矩陣 [k_loc]：</div>
                        <MathBlock tex={`[k_{\\text{loc}}]_{${ms.memberId}} = ${formatMatrixLatex(ms.kLocal, 1)}`} />
                        <div className="text-[11px] font-semibold">
                          局部固端力向量 {'{f_FEM}'} 與最終桿端力 {'{f}'}：
                        </div>
                        <MathBlock
                          tex={`\\{f_{\\text{FEM}}\\} = ${formatVectorLatex(ms.femLocal, 2)}^T,\\quad \\{f\\} = ${formatVectorLatex(ms.endForcesLocal, 2)}^T`}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </StepCard>

          <StepCard stepNum={3} title="整體縮減勁度方程式 [K_ff]{D_f} = {P_f}">
            <p>
              組裝所有桿件之 <MathInline tex="[k_{\text{glob}}]" /> 並扣除束制行與列，得{' '}
              <strong className="font-mono">
                {dsm.Kff.length}×{dsm.Kff.length}
              </strong>{' '}
              整體勁度矩陣；等值節點力為 <MathInline tex="\{P_f\} = \{P_{\text{nodal}}\} - \{F_{\text{FEM,glob}}\}" />：
            </p>
            {dsm.Kff.length <= 12 ? (
              <>
                <MathBlock tex={`[K_{ff}] = ${formatMatrixLatex(dsm.Kff, 1)}`} />
                <MathBlock
                  tex={`\\{P_f\\} = ${formatVectorLatex(dsm.Pf, 3)}, \\qquad \\{D_f\\} = [K_{ff}]^{-1}\\{P_f\\} = ${formatVectorLatex(dsm.Df, 6)}`}
                />
              </>
            ) : (
              <p className="text-slate-500">
                自由度數達 {dsm.Kff.length}，為維持版面可讀性僅列出解得之變位向量表格如下：
              </p>
            )}
          </StepCard>

          <StepCard stepNum={4} title="解得自由度位移向量 {D_f} 與桿端力回算">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2 font-medium">自由度</th>
                      <th className="px-3 py-2 text-right font-medium">等值力 P_f</th>
                      <th className="px-3 py-2 text-right font-medium">實數變位 (mm / rad)</th>
                      <th className="px-3 py-2 text-right font-medium">EI₀·D_f</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {dsm.freeDofLabels.map((lbl, idx) => {
                      const isRot = lbl.includes('\\theta');
                      const val = dsm.Df[idx];
                      return (
                        <tr key={lbl}>
                          <td className="px-3 py-1.5">
                            <MathInline tex={lbl} />
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                            {fmtNum(dsm.Pf[idx], 3)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400 whitespace-nowrap">
                            {isRot
                              ? `${fmtNum(val, 6)} rad`
                              : `${fmtNum(val * 1000, 3)} mm`}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {fmtNum(val * result.model.baseEI, 3)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2 font-medium">桿件</th>
                      <th className="px-3 py-2 text-right font-medium">Mᵢⱼ (CW+, {mUnit})</th>
                      <th className="px-3 py-2 text-right font-medium">Mⱼᵢ (CW+, {mUnit})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {result.members.map((m) => (
                      <tr key={m.memberId}>
                        <td className="px-3 py-1.5 font-mono font-bold">{m.memberId}</td>
                        <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                          {fmtNum(cleanZero(-m.endForcesLocal[2], 1e-6), 3)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                          {fmtNum(cleanZero(-m.endForcesLocal[5], 1e-6), 3)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </StepCard>
        </div>
      )}

      {/* ================= 4. 諧合變位法 ================= */}
      {method === 'consistent_deformation' && (
        <div className="space-y-4">
          {fe.warning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{fe.warning}</span>
            </div>
          )}

          {fe.applicable && (
            <>
              <StepCard stepNum={1} title="靜不定度判別與靜定基本結構選取">
                {result.staticCheck.axialIndeterminacy > 0 ? (
                  <>
                    <MathBlock
                      tex={`r_{\\text{總}} = R + 3m - 3j - c = ${result.staticCheck.reactionCount} + 3(${result.staticCheck.memberCount}) - 3(${result.staticCheck.nodeCount}) - ${result.staticCheck.internalHingeEquations} = ${result.staticCheck.totalStaticIndeterminacy}`}
                    />
                    <MathBlock
                      tex={`r_{\\text{彎曲（不計軸向）}} = r_{\\text{總}} - r_{\\text{軸向}} = ${result.staticCheck.totalStaticIndeterminacy} - ${result.staticCheck.axialIndeterminacy} = ${fe.indeterminacy}`}
                    />
                  </>
                ) : (
                  <MathBlock
                    tex={`r = R + 3m - 3j - c = ${result.staticCheck.reactionCount} + 3(${result.staticCheck.memberCount}) - 3(${result.staticCheck.nodeCount}) - ${result.staticCheck.internalHingeEquations} = ${fe.indeterminacy}`}
                  />
                )}
                <p>{fe.primaryStructureNote}</p>
                {fe.axialRedundantNotes.length > 0 && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      不計軸向變形時先解除之純軸向多餘束制（不產生彎矩，不納入柔度矩陣 [δ]）：
                    </div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {fe.axialRedundantNotes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {fe.redundants.length > 0 && (
                  <ul className="space-y-1 rounded-lg bg-slate-50 p-3 dark:bg-slate-950/50">
                    {fe.redundants.map((red) => (
                      <li key={red.symbol}>
                        <MathInline tex={`${red.symbol} = ${red.label}`} />：{red.description}
                      </li>
                    ))}
                  </ul>
                )}
              </StepCard>

              <StepCard stepNum={2} title="靜定基本結構彎矩函數 M₀(x) 與單位贅力彎矩 mᵢ(x)">
                <p>
                  沿各桿件起點至終點座標 <MathInline tex="x \in [0, L]" /> 建立解析分段彎矩多項式（使局部底緣受拉為正）：
                </p>
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件 (L, I)</th>
                        <th className="px-3 py-2 font-medium">M₀(x)</th>
                        {fe.redundants.map((red) => (
                          <th key={red.symbol} className="px-3 py-2 font-medium">
                            <MathInline tex={`m_{${red.index + 1}}(x)`} />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {fe.memberFunctions.map((mf) => (
                        <tr key={mf.memberId}>
                          <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">
                            {mf.memberId} ({fmtNum(mf.length, 1)}m, {fmtNum(mf.iRel, 2)}I)
                          </td>
                          <td className="px-3 py-2">
                            <MathInline tex={mf.m0Latex} />
                          </td>
                          {mf.miLatex.map((tex, idx) => (
                            <td key={idx} className="px-3 py-2">
                              <MathInline tex={tex} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </StepCard>

              {!fe.isStaticallyDeterminate && (
                <>
                  <StepCard stepNum={3} title="解析積分計算基本結構變位 Δᵢ₀ 與柔度係數 δᵢⱼ">
                    <MathBlock
                      tex={
                        result.nodes.some((n) => n.springKx > 0 || n.springKy > 0 || n.springKtheta > 0)
                          ? '\\Delta_{i0} = \\sum \\int_0^L \\frac{m_i M_0}{EI}\\,dx + \\sum \\frac{R_{s,i} R_{s,0}}{k_s},\\qquad \\delta_{ij} = \\sum \\int_0^L \\frac{m_i m_j}{EI}\\,dx + \\sum \\frac{R_{s,i} R_{s,j}}{k_s}'
                          : '\\Delta_{i0} = \\sum \\int_0^L \\frac{m_i(x)\\,M_0(x)}{EI}\\,dx,\\qquad \\delta_{ij} = \\sum \\int_0^L \\frac{m_i(x)\\,m_j(x)}{EI}\\,dx'
                      }
                    />
                    <div className="space-y-3">
                      {fe.redundants.map((red, i) => (
                        <div
                          key={red.symbol}
                          className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/40"
                        >
                          <div className="font-semibold text-slate-900 dark:text-white">
                            <MathInline
                              tex={`\\Delta_{${i + 1}0} = \\frac{1}{EI_0}\\left(${fe.delta0Details[i]
                                .map((d) => `${fmtNum(d.integralEI, 3)}`)
                                .join(' + ')}\\right) = \\frac{${fmtNum(fe.delta0VectorEI[i], 3)}}{EI_0}`}
                            />
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                            {fe.delta0Details[i].map((d) => (
                              <span key={d.memberId} className="font-mono">
                                桿 {d.memberId}：{fmtNum(d.integralEI, 3)}/EI₀
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>

                    <MathBlock
                      tex={`EI_0\\,[\\delta] = ${formatMatrixLatex(fe.deltaMatrixEI, 3)}, \\qquad EI_0\\,\\{\\Delta_0\\} = ${formatVectorLatex(fe.delta0VectorEI, 3)}`}
                    />
                  </StepCard>

                  <StepCard stepNum={4} title="建立諧合變位方程式並求解贅力 Xᵢ">
                    <MathBlock tex="[\delta]\{X\} + \{\Delta_0\} = \{0\} \;\Rightarrow\; \{X\} = -[\delta]^{-1}\{\Delta_0\}" />
                    <div className="grid grid-cols-1 gap-2 rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 sm:grid-cols-2 dark:border-sky-800/60 dark:bg-sky-950/30">
                      {fe.redundants.map((red) => (
                        <div key={red.symbol} className="font-mono text-xs font-bold text-blue-900 dark:text-sky-200">
                          <MathInline
                            tex={`${red.symbol} = ${red.label} = ${fmtNum(red.solvedValue, 3)}\\;\\text{${red.unit}}`}
                          />
                        </div>
                      ))}
                    </div>
                  </StepCard>
                </>
              )}

              <StepCard stepNum={fe.isStaticallyDeterminate ? 3 : 5} title="疊加求得最終彎矩函數 M(x) 與桿端彎矩">
                <MathBlock tex="M(x) = M_0(x) + \sum_{i=1}^{r} X_i\,m_i(x)" />
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件</th>
                        <th className="px-3 py-2 font-medium">最終彎矩函數 M(x)</th>
                        <th className="px-3 py-2 text-right font-medium">Mᵢⱼ ({mUnit})</th>
                        <th className="px-3 py-2 text-right font-medium">Mⱼᵢ ({mUnit})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {fe.memberFunctions.map((mf) => {
                        const ends = fe.endMoments[mf.memberId];
                        return (
                          <tr key={mf.memberId}>
                            <td className="px-3 py-2 font-mono font-bold">{mf.memberId}</td>
                            <td className="px-3 py-2">
                              <MathInline tex={mf.finalMLatex} />
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                              {fmtNum(ends?.mij ?? 0, 3)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                              {fmtNum(ends?.mji ?? 0, 3)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </StepCard>

              <StepCard
                stepNum={fe.isStaticallyDeterminate ? 4 : 6}
                title="各節點位移與轉角彙總（點擊右側按鈕可檢視單位力法逐桿積分推導）"
              >
                <p>
                  求得最終彎矩函數 <MathInline tex="M(x)" /> 後，任一節點之水平位移、垂直位移或轉角皆可由虛功積分{' '}
                  <MathInline tex="\Delta = \sum \int_0^L \frac{M(x)\,m(x)}{EI}\,dx" /> 求得：
                </p>
                <NodalDisplacementSummaryTable
                  nodeIds={result.nodes.map((n) => n.nodeId)}
                  displacements={Object.fromEntries(
                    result.nodes.map((n) => [n.nodeId, { ux: n.ux, uy: n.uy, theta: n.theta }])
                  )}
                  baseEI={result.model.baseEI}
                  inspectLabel="單位力法"
                  onInspectDof={(nodeId, dof) => {
                    onChangeDisplacementQuery({ nodeId, dof });
                    setMethod('unit_load');
                  }}
                />
              </StepCard>
            </>
          )}
        </div>
      )}

      {/* ================= 5. 最小功法 ================= */}
      {method === 'least_work' && (
        <div className="space-y-4">
          {fe.warning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{fe.warning}</span>
            </div>
          )}

          {fe.applicable && (
            <>
              <StepCard stepNum={1} title="總彎曲應變能 U 與最小功定理原理">
                <p>
                  依據最小功定理（卡氏第二定理於不動支承贅力之特例），靜不定結構之真實贅力{' '}
                  <MathInline tex="X_1, \dots, X_r" /> 使系統總彎曲應變能 <MathInline tex="U" /> 達極小值：
                </p>
                <MathBlock tex="U = \sum_{\text{all members}} \int_0^L \frac{\left[M(x)\right]^2}{2EI}\,dx, \qquad \frac{\partial U}{\partial X_i} = \sum \int_0^L \frac{M(x)}{EI}\,\frac{\partial M(x)}{\partial X_i}\,dx = 0" />
                <p>{fe.primaryStructureNote}</p>
                {fe.axialRedundantNotes.length > 0 && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    註：不計軸向變形下，純軸向多餘束制（{fe.axialRedundantNotes.join('；')}）不貢獻彎曲應變能，已於基本結構中先行解除。
                  </p>
                )}
              </StepCard>

              <StepCard stepNum={2} title="各桿件符號彎矩函數 M(x) 與偏導數 ∂M/∂Xᵢ">
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件</th>
                        <th className="px-3 py-2 font-medium">總彎矩表示式 M(x)</th>
                        {fe.redundants.map((red) => (
                          <th key={red.symbol} className="px-3 py-2 font-medium">
                            <MathInline tex={`\\frac{\\partial M}{\\partial ${red.symbol}}`} />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {fe.memberFunctions.map((mf) => (
                        <tr key={mf.memberId}>
                          <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">
                            {mf.memberId} ({fmtNum(mf.iRel, 2)}I)
                          </td>
                          <td className="px-3 py-2">
                            <MathInline tex={mf.symbolicTotalMLatex} />
                          </td>
                          {mf.miLatex.map((tex, idx) => (
                            <td key={idx} className="px-3 py-2">
                              <MathInline tex={tex} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </StepCard>

              {!fe.isStaticallyDeterminate && (
                <StepCard stepNum={3} title="展開 ∂U/∂Xᵢ = 0 積分方程式並求解贅力">
                  <div className="space-y-2">
                    {fe.redundants.map((red, i) => {
                      const terms = fe.redundants
                        .map((rk, j) => `${fmtSigned(fe.deltaMatrixEI[i][j], 3)}\\,${rk.symbol}`)
                        .join(' ');
                      return (
                        <MathBlock
                          key={red.symbol}
                          tex={`EI_0\\frac{\\partial U}{\\partial ${red.symbol}} = ${fmtNum(fe.delta0VectorEI[i], 3)} ${terms} = 0`}
                        />
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-1 gap-2 rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 sm:grid-cols-2 dark:border-sky-800/60 dark:bg-sky-950/30">
                    {fe.redundants.map((red) => (
                      <div key={red.symbol} className="font-mono text-xs font-bold text-blue-900 dark:text-sky-200">
                        <MathInline
                          tex={`${red.symbol} = ${red.label} = ${fmtNum(red.solvedValue, 3)}\\;\\text{${red.unit}}`}
                        />
                      </div>
                    ))}
                  </div>
                </StepCard>
              )}

              <StepCard stepNum={fe.isStaticallyDeterminate ? 3 : 4} title="系統最小總彎曲應變能 U 與最終桿端彎矩">
                <MathBlock
                  tex={
                    result.nodes.some((n) => n.springKx > 0 || n.springKy > 0 || n.springKtheta > 0)
                      ? `U_{\\min} = \\sum \\int_0^L \\frac{M(x)^2}{2EI}\\,dx + \\sum \\frac{R_s^2}{2k_s} = \\frac{${fmtNum(fe.strainEnergyEI, 3)}}{EI_0} = ${fmtNum(fe.strainEnergyActual, 5)}\\;\\text{${mUnit}}`
                      : `U_{\\min} = \\sum \\int_0^L \\frac{M(x)^2}{2EI}\\,dx = \\frac{${fmtNum(fe.strainEnergyEI, 3)}}{EI_0} = ${fmtNum(fe.strainEnergyActual, 5)}\\;\\text{${mUnit}}`
                  }
                />
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件</th>
                        <th className="px-3 py-2 text-right font-medium">Mᵢⱼ ({mUnit})</th>
                        <th className="px-3 py-2 text-right font-medium">Mⱼᵢ ({mUnit})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {fe.memberFunctions.map((mf) => {
                        const ends = fe.endMoments[mf.memberId];
                        return (
                          <tr key={mf.memberId}>
                            <td className="px-3 py-2 font-mono font-bold">{mf.memberId}</td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                              {fmtNum(ends?.mij ?? 0, 3)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                              {fmtNum(ends?.mji ?? 0, 3)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </StepCard>

              <StepCard
                stepNum={fe.isStaticallyDeterminate ? 4 : 5}
                title="各節點位移與轉角彙總（點擊右側按鈕可切換卡氏第二定理推導）"
              >
                <p>
                  依據卡氏第二定理，於欲求變位處施加虛擬廣義力 <MathInline tex="Q" /> 並對彎曲應變能偏微{' '}
                  <MathInline tex="\Delta_q = \left.\frac{\partial U}{\partial Q}\right|_{Q=0}" /> 即可得下表各節點位移與轉角：
                </p>
                <NodalDisplacementSummaryTable
                  nodeIds={result.nodes.map((n) => n.nodeId)}
                  displacements={Object.fromEntries(
                    result.nodes.map((n) => [n.nodeId, { ux: n.ux, uy: n.uy, theta: n.theta }])
                  )}
                  baseEI={result.model.baseEI}
                  inspectLabel="卡氏第二定理"
                  onInspectDof={(nodeId, dof) => {
                    onChangeDisplacementQuery({ nodeId, dof });
                    setMethod('castigliano');
                  }}
                />
              </StepCard>
            </>
          )}
        </div>
      )}

      {/* ================= 6. 單位力法（虛功法） ================= */}
      {method === 'unit_load' && (
        <div className="space-y-4">
          {renderQuerySelector()}
          {fe.warning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{fe.warning}</span>
            </div>
          )}

          {fe.applicable && (
            <>
              <StepCard stepNum={1} title="建立實功系統 M(x) 與單位虛力系統 m(x)">
                <p>
                  求解目標：<MathInline tex={fe.query.dofLabel} />。
                </p>
                <p>
                  虛功系統：<MathInline tex={fe.query.unitLoadLabel} />。
                  {!fe.isStaticallyDeterminate && (
                    <span>
                      {' '}
                      （依據靜不定結構位移計算之<strong>降階定理</strong>，實功系統取真實最終彎矩 <MathInline tex="M(x)" />，單位虛力系統 <MathInline tex="m(x)" /> 可直接施加於任一穩定之靜定基本結構上計算，積分結果完全精確！）
                    </span>
                  )}
                </p>
                <MathBlock tex="1 \cdot \Delta = \sum_{\text{all members}} \int_0^L \frac{M(x)\,m(x)}{EI}\,dx" />
              </StepCard>

              <StepCard stepNum={2} title="各桿件彎矩函數與逐桿積分表">
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件 (L, I)</th>
                        <th className="px-3 py-2 font-medium">實功彎矩 M(x)</th>
                        <th className="px-3 py-2 font-medium">單位虛力彎矩 m(x)</th>
                        <th className="px-3 py-2 text-right font-medium">
                          ∫ Mm/(I_rel) dx
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {fe.query.memberDetails.map((d) => (
                        <tr key={d.memberId}>
                          <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">
                            {d.memberId} ({fmtNum(d.length, 1)}m, {fmtNum(d.iRel, 2)}I)
                          </td>
                          <td className="px-3 py-2">
                            <MathInline tex={d.mAPolyLatex} />
                          </td>
                          <td className="px-3 py-2">
                            <MathInline tex={d.mBPolyLatex} />
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                            {fmtNum(d.integralEI, 3)} / EI₀
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </StepCard>

              <StepCard stepNum={3} title="加總求得指定節點位移／轉角">
                <MathBlock
                  tex={`\\Delta = \\frac{1}{EI_0}\\left(${fe.query.memberDetails
                    .map((d) => fmtNum(d.integralEI, 3))
                    .join(' + ')}\\right) = \\frac{${fmtNum(fe.query.valueEI, 3)}}{EI_0} = ${fmtNum(fe.query.valueActual, 6)}\\;\\text{${fe.query.resultUnit}}`}
                />
                {fe.query.resultUnit === 'm' && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 font-mono text-xs font-bold text-blue-900 dark:border-sky-800/60 dark:bg-sky-950/30 dark:text-sky-200">
                    實數位移 = {fmtNum(fe.query.valueActual * 1000, 4)} mm（矩陣法檢核：
                    {fmtNum(fe.query.dsmCheckActual * 1000, 4)} mm）
                  </div>
                )}
                {fe.query.resultUnit === 'rad' && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 font-mono text-xs font-bold text-blue-900 dark:border-sky-800/60 dark:bg-sky-950/30 dark:text-sky-200">
                    實數轉角 = {fmtNum(fe.query.valueActual, 6)} rad（
                    {fmtNum((fe.query.valueActual * 180) / Math.PI, 4)}°，矩陣法檢核：
                    {fmtNum(fe.query.dsmCheckActual, 6)} rad）
                  </div>
                )}
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    全結構節點位移與轉角速查（點擊右側 uₓ / uᵧ / θ 即時切換目標並重新執行單位力積分）：
                  </div>
                  <NodalDisplacementSummaryTable
                    nodeIds={result.nodes.map((n) => n.nodeId)}
                    displacements={Object.fromEntries(
                      result.nodes.map((n) => [n.nodeId, { ux: n.ux, uy: n.uy, theta: n.theta }])
                    )}
                    baseEI={result.model.baseEI}
                    inspectLabel="單位力法"
                    onInspectDof={(nodeId, dof) => onChangeDisplacementQuery({ nodeId, dof })}
                  />
                </div>
              </StepCard>
            </>
          )}
        </div>
      )}

      {/* ================= 7. 卡氏第二定理 ================= */}
      {method === 'castigliano' && (
        <div className="space-y-4">
          {renderQuerySelector()}
          {fe.warning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{fe.warning}</span>
            </div>
          )}

          {fe.applicable && (
            <>
              <StepCard stepNum={1} title="引入虛擬廣義力 Q 與卡氏第二定理推導">
                <p>
                  為求解 <MathInline tex={fe.query.dofLabel} />，於該自由度引入廣義力{' '}
                  <MathInline tex="Q" />，使各桿件總彎矩成為 <MathInline tex="M(x, Q) = M(x) + Q \cdot m_Q(x)" />。由卡氏第二定理，應變能對廣義力 <MathInline tex="Q" /> 之偏導數即為該方向位移：
                </p>
                <MathBlock tex="U(Q) = \sum \int_0^L \frac{\left[M(x, Q)\right]^2}{2EI}\,dx \;\Rightarrow\; \Delta_q = \left.\frac{\partial U}{\partial Q}\right|_{Q=0} = \sum \int_0^L \frac{M(x)}{EI}\left(\frac{\partial M}{\partial Q}\right)dx" />
                {!fe.isStaticallyDeterminate && (
                  <p className="text-slate-600 dark:text-slate-400">
                    （因靜不定贅力已滿足 <MathInline tex="\frac{\partial U}{\partial X_i} = 0" />，故對 <MathInline tex="Q" /> 偏微時僅須保留靜定基本結構上之顯性偏導數 <MathInline tex="\frac{\partial M}{\partial Q} = m_Q(x)" />，鏈鎖律中 <MathInline tex="\frac{\partial U}{\partial X_i}\frac{\partial X_i}{\partial Q} = 0" /> 自動消去！）
                  </p>
                )}
              </StepCard>

              <StepCard stepNum={2} title="各桿件彎矩 M(x)、偏導數 ∂M/∂Q 與分段積分計算">
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件</th>
                        <th className="px-3 py-2 font-medium">M(x)（令 Q = 0）</th>
                        <th className="px-3 py-2 font-medium">偏導數 ∂M/∂Q</th>
                        <th className="px-3 py-2 text-right font-medium">
                          ∫ (M/I_rel)(∂M/∂Q) dx
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {fe.query.memberDetails.map((d) => (
                        <tr key={d.memberId}>
                          <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">
                            {d.memberId} ({fmtNum(d.iRel, 2)}I)
                          </td>
                          <td className="px-3 py-2">
                            <MathInline tex={d.mAPolyLatex} />
                          </td>
                          <td className="px-3 py-2">
                            <MathInline tex={d.mBPolyLatex} />
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                            {fmtNum(d.integralEI, 3)} / EI₀
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </StepCard>

              <StepCard stepNum={3} title="卡氏第二定理位移結果與應變能彙總">
                <MathBlock
                  tex={`\\Delta_q = \\left.\\frac{\\partial U}{\\partial Q}\\right|_{Q=0} = \\frac{${fmtNum(fe.query.valueEI, 3)}}{EI_0} = ${fmtNum(fe.query.valueActual, 6)}\\;\\text{${fe.query.resultUnit}}`}
                />
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3 font-mono text-xs text-blue-950 dark:border-sky-800/60 dark:bg-sky-950/30 dark:text-sky-100">
                  <span className="font-bold">
                    {fe.query.resultUnit === 'm'
                      ? `計算位移 = ${fmtNum(fe.query.valueActual * 1000, 4)} mm`
                      : `計算轉角 = ${fmtNum(fe.query.valueActual, 6)} rad（${fmtNum((fe.query.valueActual * 180) / Math.PI, 4)}°）`}
                  </span>
                  <span>
                    系統總應變能 U = {fmtNum(fe.strainEnergyEI, 3)} / EI₀ ={' '}
                    {fmtNum(fe.strainEnergyActual, 5)} {mUnit}
                  </span>
                </div>
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    全結構節點位移與轉角速查（點擊右側 uₓ / uᵧ / θ 即時切換目標並重新執行偏微分積分）：
                  </div>
                  <NodalDisplacementSummaryTable
                    nodeIds={result.nodes.map((n) => n.nodeId)}
                    displacements={Object.fromEntries(
                      result.nodes.map((n) => [n.nodeId, { ux: n.ux, uy: n.uy, theta: n.theta }])
                    )}
                    baseEI={result.model.baseEI}
                    inspectLabel="卡氏第二定理"
                    onInspectDof={(nodeId, dof) => onChangeDisplacementQuery({ nodeId, dof })}
                  />
                </div>
              </StepCard>
            </>
          )}
        </div>
      )}
    </div>
  );
};
