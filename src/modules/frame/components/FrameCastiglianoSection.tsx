import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, RotateCcw } from 'lucide-react';
import {
  cloneCastiglianoConfig,
  type FrameAnalysisResult,
  type PolySegment,
  type RedundantSpec,
} from '../types/frame';
import { getActiveNodeSprings, getSupportRestraints } from '../engine/femEngine';
import { cleanZero, fmtNum, formatMatrixLatex, formatVectorLatex } from '../engine/matrixMath';
import {
  DEFAULT_TRUSS_CASTIGLIANO_CONFIG,
  type TrussCastiglianoConfig,
  type TrussCastiglianoEffects,
} from '../engine/trussCastiglianoSolver';
import { solveFrameGeneralizedCastigliano } from '../engine/frameCastiglianoSolver';
import { MathBlock, MathInline } from './MathFormula';

export interface FrameCastiglianoDiagramProps {
  title: string;
  subtitle?: string;
  polysByMember: Record<string, PolySegment[]>;
  accentColor: string;
  redundants?: RedundantSpec[];
  activeRedundant?: RedundantSpec;
}

interface FrameCastiglianoSectionProps {
  result: FrameAnalysisResult;
  initialConfig?: TrussCastiglianoConfig;
  onConfigChange?: (config: TrussCastiglianoConfig) => void;
  renderRedundantSelector?: () => React.ReactNode;
  renderStepDiagram: (props: FrameCastiglianoDiagramProps) => React.ReactNode;
}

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

function createEmptyEffects(): TrussCastiglianoEffects {
  return {
    alpha: 1.2e-5,
    supportDisplacementsMm: {},
    memberErrorsMm: {},
    memberTempC: {},
    memberTempGradC: {},
    memberDepthM: {},
  };
}

export const FrameCastiglianoSection: React.FC<FrameCastiglianoSectionProps> = ({
  result,
  initialConfig,
  onConfigChange,
  renderRedundantSelector,
  renderStepDiagram,
}) => {
  const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = result.model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const fe = result.forceEnergy;

  const modelSig = useMemo(
    () =>
      `${result.nodes.map((n) => `${n.nodeId}:${n.support}`).join('|')}__${result.members
        .map((m) => m.memberId)
        .join('|')}`,
    [result.nodes, result.members]
  );

  const [effects, setEffects] = useState<TrussCastiglianoEffects>(
    () => cloneCastiglianoConfig(initialConfig).effects
  );

  const prevModelSigRef = React.useRef(modelSig);
  useEffect(() => {
    if (prevModelSigRef.current !== modelSig) {
      prevModelSigRef.current = modelSig;
      const validNodeIds = new Set(result.nodes.map((n) => n.nodeId));
      const validMemberIds = new Set(result.members.map((m) => m.memberId));
      setEffects((prev) => {
        const nextSupport: TrussCastiglianoEffects['supportDisplacementsMm'] = {};
        for (const [k, v] of Object.entries(prev.supportDisplacementsMm)) {
          if (validNodeIds.has(k)) nextSupport[k] = v;
        }
        const nextErrors: Record<string, number> = {};
        for (const [k, v] of Object.entries(prev.memberErrorsMm)) {
          if (validMemberIds.has(k)) nextErrors[k] = v;
        }
        const nextTemp: Record<string, number> = {};
        for (const [k, v] of Object.entries(prev.memberTempC)) {
          if (validMemberIds.has(k)) nextTemp[k] = v;
        }
        const nextGrad: Record<string, number> = {};
        for (const [k, v] of Object.entries(prev.memberTempGradC ?? {})) {
          if (validMemberIds.has(k)) nextGrad[k] = v;
        }
        const nextDepth: Record<string, number> = {};
        for (const [k, v] of Object.entries(prev.memberDepthM ?? {})) {
          if (validMemberIds.has(k)) nextDepth[k] = v;
        }
        return {
          ...prev,
          supportDisplacementsMm: nextSupport,
          memberErrorsMm: nextErrors,
          memberTempC: nextTemp,
          memberTempGradC: nextGrad,
          memberDepthM: nextDepth,
        };
      });
    }
  }, [modelSig, result.nodes, result.members]);

  useEffect(() => {
    onConfigChange?.({
      preference: initialConfig?.preference ?? DEFAULT_TRUSS_CASTIGLIANO_CONFIG.preference,
      customIds: initialConfig?.customIds ?? DEFAULT_TRUSS_CASTIGLIANO_CONFIG.customIds,
      effects,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effects]);

  const gc = useMemo(
    () => solveFrameGeneralizedCastigliano(result, effects),
    [result, effects]
  );

  const modelNodeMap = useMemo(
    () => new Map(result.model.nodes.map((n) => [n.id, n])),
    [result.model.nodes]
  );

  const supportNodes = useMemo(
    () =>
      result.nodes.filter((n) => {
        const [rx, ry, mz] = getSupportRestraints(n.support);
        const mn = modelNodeMap.get(n.nodeId);
        const [kx, ky, kt] = mn ? getActiveNodeSprings(mn) : [0, 0, 0];
        return rx || ry || mz || kx > 0 || ky > 0 || kt > 0;
      }),
    [result.nodes, modelNodeMap]
  );

  const updateSupportDisp = (
    nodeId: string,
    field: 'dx' | 'dy' | 'thetaMrad',
    raw: string
  ) => {
    const val = raw.trim() === '' || raw === '-' ? 0 : Number(raw);
    if (!Number.isFinite(val)) return;
    setEffects((prev) => {
      const cur = prev.supportDisplacementsMm[nodeId] ?? { dx: 0, dy: 0, thetaMrad: 0 };
      return {
        ...prev,
        supportDisplacementsMm: {
          ...prev.supportDisplacementsMm,
          [nodeId]: { ...cur, [field]: val },
        },
      };
    });
  };

  const updateMemberTempGrad = (memberId: string, raw: string) => {
    const val = raw.trim() === '' || raw === '-' ? 0 : Number(raw);
    if (!Number.isFinite(val)) return;
    setEffects((prev) => ({
      ...prev,
      memberTempGradC: { ...(prev.memberTempGradC ?? {}), [memberId]: val },
    }));
  };

  const updateMemberDepth = (memberId: string, raw: string) => {
    const val = raw.trim() === '' ? 0.5 : Number(raw);
    if (!Number.isFinite(val) || val <= 0) return;
    setEffects((prev) => ({
      ...prev,
      memberDepthM: { ...(prev.memberDepthM ?? {}), [memberId]: val },
    }));
  };

  const updateMemberTempUniform = (memberId: string, raw: string) => {
    const val = raw.trim() === '' || raw === '-' ? 0 : Number(raw);
    if (!Number.isFinite(val)) return;
    setEffects((prev) => ({
      ...prev,
      memberTempC: { ...prev.memberTempC, [memberId]: val },
    }));
  };

  const updateMemberError = (memberId: string, raw: string) => {
    const val = raw.trim() === '' || raw === '-' ? 0 : Number(raw);
    if (!Number.isFinite(val)) return;
    setEffects((prev) => ({
      ...prev,
      memberErrorsMm: { ...prev.memberErrorsMm, [memberId]: val },
    }));
  };

  const fmtDisp = (val: number) => {
    const c = cleanZero(val, 1e-11);
    if (c === 0) return '0';
    if (Math.abs(c) < 1e-3 || Math.abs(c) >= 1e5) return c.toExponential(3);
    return fmtNum(c, 5);
  };

  const maxEqRes = Math.max(
    Math.abs(gc.equilibriumResidual.sumFx),
    Math.abs(gc.equilibriumResidual.sumFy),
    Math.abs(gc.equilibriumResidual.sumMz)
  );

  return (
    <div className="space-y-4">
      {/* Custom Redundant Selector (shared with Force / Least Work Method) */}
      {renderRedundantSelector?.()}

      {/* Generalized Effects Interactive Control Panel */}
      <section className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold text-indigo-950 dark:text-indigo-100">
              廣義卡氏第二定理設定（梁／剛架支承沉陷轉角、斷面溫差梯度、均勻溫升、製作誤差）
            </h3>
            <p className="mt-0.5 text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
              彎曲靜不定度 r = {fe.indeterminacy}；變更任一支承變位或溫度／誤差參數將即時重新執行廣義卡二求解。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 dark:border-indigo-800 dark:bg-slate-900 dark:text-slate-200">
              <span className="font-semibold">α (1/°C)</span>
              <input
                type="number"
                step="1e-6"
                value={effects.alpha}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= 0) {
                    setEffects((prev) => ({ ...prev, alpha: v }));
                  }
                }}
                className="w-20 bg-transparent font-mono text-[11px] font-semibold outline-none"
              />
            </label>
            <button
              type="button"
              onClick={() => setEffects((prev) => ({ ...prev, alpha: 1.2e-5 }))}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-medium text-slate-600 hover:border-indigo-300 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              鋼 1.2e-5
            </button>
            <button
              type="button"
              onClick={() => setEffects((prev) => ({ ...prev, alpha: 1.0e-5 }))}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-medium text-slate-600 hover:border-indigo-300 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              RC 1.0e-5
            </button>
            <button
              type="button"
              onClick={() => setEffects(createEmptyEffects())}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:border-rose-300 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <RotateCcw className="h-3 w-3" />
              重置效應
            </button>
          </div>
        </div>

        {/* 1. Prescribed Support Displacements & Rotations */}
        {supportNodes.length > 0 && (
          <div className="mt-3 rounded-lg border border-slate-200 bg-white/90 p-3 dark:border-slate-800 dark:bg-slate-900/70">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-[11px]">
              <span className="font-bold text-slate-800 dark:text-slate-100">
                1. 支承強制變位與轉角（Δx 向右+ / Δy 向上+，向下沉陷填負值 / θ 逆時針 CCW+）
              </span>
              <span className="font-mono text-[10px] text-slate-500">單位：mm / mrad (1 mrad = 0.001 rad)</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {supportNodes.map((n) => {
                const [rx, ry, mz] = getSupportRestraints(n.support);
                const mn = modelNodeMap.get(n.nodeId);
                const [kx, ky, kt] = mn ? getActiveNodeSprings(mn) : [0, 0, 0];
                const hasRx = rx || kx > 0;
                const hasRy = ry || ky > 0;
                const hasMz = mz || kt > 0;
                const cur = effects.supportDisplacementsMm[n.nodeId] ?? {
                  dx: 0,
                  dy: 0,
                  thetaMrad: 0,
                };
                return (
                  <div
                    key={n.nodeId}
                    className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      節點 {n.nodeId}
                    </span>
                    {hasRx && (
                      <label className="flex items-center gap-1">
                        <span className="text-slate-500">Δx</span>
                        <input
                          type="number"
                          step="1"
                          value={cur.dx || ''}
                          placeholder="0"
                          onChange={(e) => updateSupportDisp(n.nodeId, 'dx', e.target.value)}
                          className="w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
                        />
                      </label>
                    )}
                    {hasRy && (
                      <label className="flex items-center gap-1">
                        <span className="text-slate-500">Δy</span>
                        <input
                          type="number"
                          step="1"
                          value={cur.dy || ''}
                          placeholder="0"
                          onChange={(e) => updateSupportDisp(n.nodeId, 'dy', e.target.value)}
                          className="w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
                        />
                      </label>
                    )}
                    {hasMz && (
                      <label className="flex items-center gap-1">
                        <span className="text-slate-500">θ</span>
                        <input
                          type="number"
                          step="1"
                          value={cur.thetaMrad || ''}
                          placeholder="0"
                          onChange={(e) => updateSupportDisp(n.nodeId, 'thetaMrad', e.target.value)}
                          className="w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
                        />
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 2. Member Thermal Gradient, Uniform Temp & Fabrication Error */}
        <div className="mt-3 rounded-lg border border-slate-200 bg-white/90 p-3 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-[11px]">
            <span className="font-bold text-slate-800 dark:text-slate-100">
              2. 桿件溫差梯度（ΔT_g = T底 − T頂）、均勻溫升（ΔT_m）與製作長度誤差（e₀）
            </span>
            <span className="font-mono text-[10px] text-slate-500">
              ΔT_g &gt; 0 表底緣較熱（正向曲率）；e₀ &gt; 0 表過長
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="px-2 py-1.5 font-semibold">桿件</th>
                  <th className="px-2 py-1.5 font-semibold">斷面溫差 ΔT_g (°C)</th>
                  <th className="px-2 py-1.5 font-semibold">斷面深 h (m)</th>
                  <th className="px-2 py-1.5 font-semibold">均勻溫升 ΔT_m (°C)</th>
                  <th className="px-2 py-1.5 font-semibold">長度誤差 e₀ (mm)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {result.members.map((m) => (
                  <tr key={m.memberId}>
                    <td className="px-2 py-1 font-mono font-bold text-slate-800 dark:text-slate-200">
                      {m.memberId}
                      <span className="ml-1 font-normal text-slate-400">
                        ({m.isAxial ? '軸力桿' : `L=${fmtNum(m.length, 2)}m`})
                      </span>
                    </td>
                    <td className="px-2 py-1">
                      {m.isAxial ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <input
                          type="number"
                          step="5"
                          value={effects.memberTempGradC?.[m.memberId] || ''}
                          placeholder="0"
                          onChange={(e) => updateMemberTempGrad(m.memberId, e.target.value)}
                          className="w-20 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
                        />
                      )}
                    </td>
                    <td className="px-2 py-1">
                      {m.isAxial ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <input
                          type="number"
                          step="0.05"
                          min="0.05"
                          value={effects.memberDepthM?.[m.memberId] ?? 0.5}
                          onChange={(e) => updateMemberDepth(m.memberId, e.target.value)}
                          className="w-20 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
                        />
                      )}
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="number"
                        step="5"
                        value={effects.memberTempC[m.memberId] || ''}
                        placeholder="0"
                        onChange={(e) => updateMemberTempUniform(m.memberId, e.target.value)}
                        className="w-20 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="number"
                        step="1"
                        value={effects.memberErrorsMm[m.memberId] || ''}
                        placeholder="0"
                        onChange={(e) => updateMemberError(m.memberId, e.target.value)}
                        className="w-20 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Error / Non-applicable banner */}
      {!gc.applicable && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50/80 p-4 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <p className="font-bold">廣義卡氏第二定理無法求解目前設定</p>
            <p className="mt-1">{gc.reason}</p>
          </div>
        </div>
      )}

      {gc.applicable && (
        <>
          {/* Step 01: Governing Equations & Primary Determinate Structure */}
          <StepCard stepNum={1} title="廣義卡氏第二定理原理與靜定基本結構設定">
            <p>
              當靜不定梁或剛架承受外載重同時伴隨<strong>支承沉陷／轉角</strong>、
              <strong>
                斷面上下溫差梯度 <MathInline tex="\Delta T_g" />
              </strong>
              、
              <strong>
                均勻溫升 <MathInline tex="\Delta T_m" />
              </strong>{' '}
              或
              <strong>
                桿件製作誤差 <MathInline tex="e_0" />
              </strong>{' '}
              時，廣義卡氏第二定理（互補虛功諧合條件）對每一贅力{' '}
              <MathInline tex="X_i\;(i=1,\dots,r)" /> 為：
            </p>
            <MathBlock tex="\sum \int_0^L \frac{M(x)}{EI}\,m_i(x)\,dx + \sum \int_0^L \frac{\alpha\,\Delta T_g}{h}\,m_i(x)\,dx + \sum \int_0^L \left(\frac{N}{EA} + \alpha\,\Delta T_m\right) n_i(x)\,dx + \sum \bar{n}_i\,e_0 + \sum \frac{R_s\,r_{s,i}}{k_s} = \Delta_{\text{sup},i}" />
            <p>
              其中 <MathInline tex="M(x) = M_0(x) + \sum_{j=1}^r m_j(x)\,X_j" />，整理為矩陣諧合方程：
            </p>
            <MathBlock tex="[\delta]\{X\} = \{\Delta_{\text{sup}}\} - \{\Delta_0\} - \{\Delta_{T,\text{彎曲}}\} - \{\Delta_{T,\text{軸向}}\} - \{\Delta_e\}" />
            <p>{fe.primaryStructureNote}</p>
            <ul className="space-y-1 rounded-lg bg-slate-50 p-3 dark:bg-slate-950/50">
              {gc.redundants.map((red) => (
                <li key={red.symbol}>
                  <MathInline tex={`${red.symbol} = ${red.label}`} />：{red.description}
                </li>
              ))}
            </ul>
          </StepCard>

          {/* Step 02: M0(x) and m_k(x) Diagrams & Polynomials */}
          <StepCard stepNum={2} title="基本靜定結構 M₀(x) 與單位贅力 mᵢ(x) 解析圖與彎矩函數">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {renderStepDiagram({
                title: '圖 2.0：基本靜定結構（外載重作用）— M₀(x) 解析圖',
                subtitle: '解除全部贅力',
                polysByMember: Object.fromEntries(
                  fe.memberFunctions.map((mf) => [mf.memberId, mf.m0Poly])
                ),
                accentColor: '#0284C7',
                redundants: fe.redundants,
              })}
              {fe.redundants.map((red, idx) => (
                <React.Fragment key={red.symbol}>
                  {renderStepDiagram({
                    title: `圖 2.${idx + 1}：取第 ${idx + 1} 個贅力（${red.symbol} = 1）— m${idx + 1}(x) 解析圖`,
                    subtitle: red.description,
                    polysByMember: Object.fromEntries(
                      fe.memberFunctions.map((mf) => [mf.memberId, mf.miPolys[idx] ?? []])
                    ),
                    accentColor: '#C026D3',
                    redundants: fe.redundants,
                    activeRedundant: red,
                  })}
                </React.Fragment>
              ))}
            </div>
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
                        {mf.memberId} ({fmtNum(mf.length, 2)}m,{' '}
                        {mf.isAxial
                          ? `軸力桿 ${fmtNum(mf.aRel ?? 1, 2)}A`
                          : mf.isRigid
                            ? 'EI=∞'
                            : `${fmtNum(mf.iRel, 2)}I`}
                        )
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

          {/* Step 03: Flexibility Matrix, Generalized Displacement Terms & Redundant Solution */}
          <StepCard stepNum={3} title="廣義卡氏第二定理諧合方程與贅力求解">
            <p>
              參考彎曲勁度 <MathInline tex={`EI_0 = ${fmtNum(result.model.baseEI, 1)}\\;\\text{${mUnit}\\cdot m}`} />，柔度矩陣{' '}
              <MathInline tex="[\delta]" /> 與各項廣義變位向量彙整如下：
            </p>
            <MathBlock
              tex={`EI_0[\\delta] = ${formatMatrixLatex(gc.flexMatrixEI, 3)}`}
            />
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">贅力</th>
                    <th className="px-3 py-2 font-medium">外載重 Δ₀</th>
                    <th className="px-3 py-2 font-medium">彎曲溫差 Δ_T,彎</th>
                    <th className="px-3 py-2 font-medium">軸向溫升 Δ_T,軸</th>
                    <th className="px-3 py-2 font-medium">製作誤差 Δ_e</th>
                    <th className="px-3 py-2 font-medium">支承變位 Δ_sup</th>
                    <th className="px-3 py-2 font-semibold text-blue-700 dark:text-sky-400">右端項 RHS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono tabular-nums dark:divide-slate-800">
                  {gc.redundants.map((red, i) => (
                    <tr key={red.symbol}>
                      <td className="px-3 py-2 text-left font-bold">
                        <MathInline tex={`${red.symbol} (${red.label})`} />
                      </td>
                      <td className="px-3 py-2">{fmtDisp(gc.deltaLoad[i])}</td>
                      <td className="px-3 py-2">{fmtDisp(gc.deltaTempBend[i])}</td>
                      <td className="px-3 py-2">{fmtDisp(gc.deltaTempAxial[i])}</td>
                      <td className="px-3 py-2">{fmtDisp(gc.deltaError[i])}</td>
                      <td className="px-3 py-2">{fmtDisp(gc.deltaSupport[i])}</td>
                      <td className="px-3 py-2 font-bold text-blue-700 dark:text-sky-400">
                        {fmtDisp(gc.rhs[i])}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <MathBlock
              tex={`\\{X\\} = [\\delta]^{-1}\\{\\text{RHS}\\} = ${formatVectorLatex(gc.solvedX, 3)}`}
            />
            <div className="grid grid-cols-1 gap-2 rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 sm:grid-cols-2 dark:border-sky-800/60 dark:bg-sky-950/30">
              {gc.redundants.map((red) => {
                const diff = cleanZero(red.generalizedValue - red.baseValue, 1e-5);
                return (
                  <div key={red.symbol} className="space-y-0.5">
                    <div className="font-mono text-xs font-bold text-blue-900 dark:text-sky-200">
                      <MathInline
                        tex={`${red.symbol} = ${red.label} = ${fmtNum(red.generalizedValue, 3)}\\;\\text{${red.unit}}`}
                      />
                    </div>
                    {gc.hasActiveEffects && (
                      <div className="font-mono text-[10.5px] text-slate-600 dark:text-slate-400">
                        僅外載重基準：{fmtNum(red.baseValue, 3)} {red.unit}（效應增量{' '}
                        <span className={diff >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}>
                          {diff >= 0 ? '+' : ''}
                          {fmtNum(diff, 3)}
                        </span>
                        ）
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </StepCard>

          {/* Step 04: Final BMD Diagram & Member End Moments */}
          <StepCard stepNum={4} title="疊加最終內力 M(x)、廣義彎矩圖（BMD）與桿端彎矩總表">
            {renderStepDiagram({
              title: gc.hasActiveEffects
                ? '圖 4.1：廣義卡二最終彎矩圖 M(x)（含外載重＋支承變位／溫差／誤差效應）'
                : '圖 4.1：最終彎矩圖 M(x)（疊加結果）',
              subtitle: gc.hasActiveEffects ? '已納入廣義效應' : '與基準解一致',
              polysByMember: gc.finalMPolysByMember,
              accentColor: '#059669',
            })}
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">桿件</th>
                    <th className="px-3 py-2 font-medium">最終 M(x) / N</th>
                    <th className="px-3 py-2 text-right font-medium">Mᵢⱼ ({mUnit})</th>
                    <th className="px-3 py-2 text-right font-medium">Mⱼᵢ ({mUnit})</th>
                    <th className="px-3 py-2 text-right font-medium">|M|max ({mUnit})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {gc.memberRows.map((row) => (
                    <tr key={row.memberId}>
                      <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">
                        {row.memberId}
                      </td>
                      <td className="px-3 py-2">
                        <MathInline tex={row.finalMLatex} />
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                        {row.isAxial ? '—' : fmtNum(row.mij, 3)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                        {row.isAxial ? '—' : fmtNum(row.mji, 3)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {row.isAxial ? `N=${fmtNum(row.axialForce, 3)} ${fUnit}` : fmtNum(row.maxAbsM, 3)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </StepCard>

          {/* Step 05: Final Support Reactions & Global Equilibrium Verification */}
          <StepCard stepNum={5} title="最終支承反力總表與靜力平衡檢核">
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-right text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">支承節點</th>
                    <th className="px-3 py-2 font-medium">Rx ({fUnit}, 向右+)</th>
                    <th className="px-3 py-2 font-medium">Ry ({fUnit}, 向上+)</th>
                    <th className="px-3 py-2 font-medium">Mz ({mUnit}, 逆時針+)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono tabular-nums dark:divide-slate-800">
                  {gc.finalReactions.map((rRow) => (
                    <tr key={rRow.nodeId}>
                      <td className="px-3 py-2 text-left font-bold text-slate-900 dark:text-white">
                        {rRow.nodeId}
                        {rRow.hasSpring && (
                          <span className="ml-1.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                            彈性支承
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">{fmtNum(rRow.rx, 3)}</td>
                      <td className="px-3 py-2">{fmtNum(rRow.ry, 3)}</td>
                      <td className="px-3 py-2">{fmtNum(rRow.mz, 3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] font-mono ${
                maxEqRes < 1e-3
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                  : 'border-amber-200 bg-amber-50/70 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 font-sans font-semibold">
                <CheckCircle2 className="h-3.5 w-3.5" />
                整體靜力平衡檢核
              </span>
              <span>
                ΣFx = {fmtNum(gc.equilibriumResidual.sumFx, 4)}，ΣFy ={' '}
                {fmtNum(gc.equilibriumResidual.sumFy, 4)}，ΣMz ={' '}
                {fmtNum(gc.equilibriumResidual.sumMz, 4)}
              </span>
            </div>
          </StepCard>
        </>
      )}
    </div>
  );
};
