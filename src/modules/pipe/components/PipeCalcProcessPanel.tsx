import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, XCircle, AlertTriangle } from 'lucide-react';
import type { BuriedPipeInput, BuriedPipeResult } from '../types/pipe';

interface Props {
  input: BuriedPipeInput;
  result: BuriedPipeResult;
}

const StatusTag: React.FC<{ pass: boolean; label?: string }> = ({ pass, label }) => (
  <span
    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold border ${
      pass
        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
        : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800/60'
    }`}
  >
    {pass ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
    {label ?? (pass ? 'OK' : 'NG')}
  </span>
);

function formatSci(val: number): string {
  if (val === 0) return '0';
  const exp = Math.floor(Math.log10(Math.abs(val)));
  const mant = val / Math.pow(10, exp);
  return `${mant.toFixed(3)} × 10^${exp}`;
}

export const PipeCalcProcessPanel: React.FC<Props> = ({ input, result }) => {
  const [openShared, setOpenShared] = useState(true);
  const [openCase1, setOpenCase1] = useState(true);
  const [openCase2, setOpenCase2] = useState(true);

  const { shared, case1, case2, minCover } = result;

  const compactorFormulaDesc =
    input.compactorLoadMode === 'static'
      ? `F1 = F_static = ${input.compactorStaticKN.toFixed(2)} kN（靜壓式）`
      : input.compactorLoadMode === 'centrifugal'
      ? `F1 = F_static + F_centrifugal = ${input.compactorStaticKN.toFixed(2)} + ${input.compactorCentrifugalKN.toFixed(2)} = ${case1.effectiveForceKN.toFixed(2)} kN`
      : `F1 = F_static × If = ${input.compactorStaticKN.toFixed(2)} × ${input.compactorImpactFactor.toFixed(2)} = ${case1.effectiveForceKN.toFixed(2)} kN`;

  return (
    <div className="space-y-3">
      {/* Section A: 共用前置幾何與剛度 */}
      <div className="border border-slate-200 dark:border-[#212c3d] rounded bg-white dark:bg-[#0f141c] overflow-hidden">
        <button
          type="button"
          onClick={() => setOpenShared((v) => !v)}
          className="w-full flex items-center justify-between px-3.5 py-2.5 bg-slate-50 dark:bg-[#151c27] border-b border-slate-200 dark:border-[#212c3d] text-left"
        >
          <div className="flex items-center gap-2">
            {openShared ? (
              <ChevronDown className="w-4 h-4 text-slate-500" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-500" />
            )}
            <span className="text-xs font-bold tracking-wide text-slate-800 dark:text-slate-100">
              一、共用幾何性質與管土剛度計算（兩工況一致）
            </span>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            S_total = {shared.totalStiffnessKpa.toFixed(2)} kPa
          </span>
        </button>

        {openShared && (
          <div className="p-3.5 space-y-2.5 text-xs font-mono leading-relaxed text-slate-700 dark:text-slate-300">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <div className="p-2.5 rounded border border-slate-200/80 dark:border-[#212c3d] bg-slate-50/60 dark:bg-[#0b1018]">
                <div className="text-[11px] font-sans font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  1. 單位管長管壁慣性矩 I 與徑厚比 D/t
                </div>
                <div className="tabular-nums">
                  D = {shared.diameterM.toFixed(3)} m, t = {shared.thicknessM.toFixed(4)} m
                </div>
                <div className="tabular-nums">
                  I = t³ / 12 = {shared.thicknessM.toFixed(4)}³ / 12 ={' '}
                  <span className="font-bold text-slate-900 dark:text-white">
                    {formatSci(shared.momentOfInertiaM4PerM)} m⁴/m
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-2 tabular-nums">
                  <span>
                    D / t = {shared.diameterM.toFixed(3)} / {shared.thicknessM.toFixed(4)} ={' '}
                    <span className="font-bold text-slate-900 dark:text-white">
                      {shared.dOverT.toFixed(1)}
                    </span>
                  </span>
                  {shared.peakingRisk ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                      <AlertTriangle className="w-3 h-3" />
                      &gt; 120 需防 Peaking
                    </span>
                  ) : (
                    <span className="text-[10px] font-sans text-emerald-600 dark:text-emerald-400">
                      ≤ 120（隆起風險可控）
                    </span>
                  )}
                </div>
              </div>

              <div className="p-2.5 rounded border border-slate-200/80 dark:border-[#212c3d] bg-slate-50/60 dark:bg-[#0b1018]">
                <div className="text-[11px] font-sans font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  2. 管體剛度項 S_pipe 與土體剛度項 S_soil
                </div>
                <div className="tabular-nums">
                  EI / D³ = ({formatSci(shared.elasticModulusKpa)} × {formatSci(shared.momentOfInertiaM4PerM)}) / {shared.diameterM.toFixed(2)}³ ={' '}
                  {shared.eiOverD3Kpa.toFixed(3)} kPa
                </div>
                <div className="tabular-nums">
                  S_pipe = 8EI / D³ = <span className="font-bold">{shared.pipeStiffnessKpa.toFixed(2)} kPa</span>
                </div>
                <div className="tabular-nums">
                  S_soil = 0.061 × E&apos; = 0.061 × {shared.soilModulusKpa.toLocaleString()} ={' '}
                  <span className="font-bold">{shared.soilStiffnessKpa.toFixed(2)} kPa</span>
                </div>
                <div className="tabular-nums text-blue-700 dark:text-sky-400 font-bold">
                  S_total = S_pipe + S_soil = {shared.totalStiffnessKpa.toFixed(2)} kPa
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 px-2.5 py-1.5 rounded border border-slate-200/80 dark:border-[#212c3d] bg-slate-50/60 dark:bg-[#0b1018] text-[11px] tabular-nums">
              <span>
                允許變形率 [Δx/D] = <strong>{shared.allowableDeflectionPct.toFixed(2)}%</strong>（{shared.allowableDeflectionMm.toFixed(2)} mm）
              </span>
              <span>
                允許壓應力 σy / FSy = {input.yieldStrengthMpa} / {input.fsYield} ={' '}
                <strong>{shared.allowableStressMpa.toFixed(2)} MPa</strong>
              </span>
              <span>
                挫屈安全係數 FSb = <strong>{input.fsBuckling.toFixed(2)}</strong>
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Section B: 工況一詳細步驟 */}
      <div className="border border-slate-200 dark:border-[#212c3d] rounded bg-white dark:bg-[#0f141c] overflow-hidden">
        <button
          type="button"
          onClick={() => setOpenCase1((v) => !v)}
          className="w-full flex items-center justify-between px-3.5 py-2.5 bg-slate-50 dark:bg-[#151c27] border-b border-slate-200 dark:border-[#212c3d] text-left"
        >
          <div className="flex items-center gap-2">
            {openCase1 ? (
              <ChevronDown className="w-4 h-4 text-slate-500" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-500" />
            )}
            <span className="text-xs font-bold tracking-wide text-slate-800 dark:text-slate-100">
              二、工況一：施工回填夯實階段（臨時覆土 H1 = {case1.coverDepthM.toFixed(2)} m）
            </span>
          </div>
          <StatusTag pass={case1.overallPass} />
        </button>

        {openCase1 && (
          <div className="p-3.5 space-y-2.5 text-xs font-mono leading-relaxed text-slate-700 dark:text-slate-300 tabular-nums">
            <div className="p-2.5 rounded border border-slate-200/80 dark:border-[#212c3d] bg-slate-50/60 dark:bg-[#0b1018]">
              <div className="text-[11px] font-sans font-semibold text-amber-700 dark:text-amber-400 mb-1">
                步驟 1-1 &amp; 1-2：臨時覆土靜載重 Pd1 與夯實機具活載重 PL1
              </div>
              <div>
                Pd1 = γ · H1 = {input.soilUnitWeightKNm3} × {case1.coverDepthM.toFixed(2)} ={' '}
                <strong>{case1.deadLoadKpa.toFixed(2)} kPa</strong>
              </div>
              <div>{compactorFormulaDesc}</div>
              <div>
                擴散尺寸：(B1 + α1·H1) × (L1 + α1·H1) = ({input.compactorWidthM} + {input.stressSpreadAlpha1}×{case1.coverDepthM.toFixed(2)}) × ({input.compactorLengthM} + {input.stressSpreadAlpha1}×{case1.coverDepthM.toFixed(2)}) = {case1.spreadWidthM.toFixed(3)} × {case1.spreadLengthM.toFixed(3)} = {case1.spreadAreaM2.toFixed(3)} m²
              </div>
              <div>
                PL1 = {case1.effectiveForceKN.toFixed(2)} / {case1.spreadAreaM2.toFixed(3)} ={' '}
                <strong>{case1.liveLoadKpa.toFixed(2)} kPa</strong>
              </div>
              <div className="text-slate-900 dark:text-white font-bold">
                P_total,1 = Pd1 + PL1 = {case1.deadLoadKpa.toFixed(2)} + {case1.liveLoadKpa.toFixed(2)} = {case1.totalPressureKpa.toFixed(2)} kPa
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {/* 步驟 1-3 */}
              <div className="p-2.5 rounded border border-slate-200/80 dark:border-[#212c3d] bg-slate-50/60 dark:bg-[#0b1018]">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-sans font-semibold text-slate-600 dark:text-slate-300">
                    步驟 1-3：短期徑向變形率
                  </span>
                  <StatusTag pass={case1.deflectionPass} />
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  (DL1·K·Pd1 + K·PL1) / S_total
                </div>
                <div>
                  = ({input.deflectionLag1}×{input.beddingConstantK}×{case1.deadLoadKpa.toFixed(2)} + {input.beddingConstantK}×{case1.liveLoadKpa.toFixed(2)}) / {shared.totalStiffnessKpa.toFixed(2)}
                </div>
                <div className="mt-1 font-bold text-slate-900 dark:text-white">
                  Δx1/D = {case1.deflectionPct.toFixed(3)}% ({case1.deflectionMm.toFixed(2)} mm)
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  限值 ≤ {shared.allowableDeflectionPct.toFixed(2)}% (檢核比 {(case1.deflectionUtilization * 100).toFixed(1)}%)
                </div>
              </div>

              {/* 步驟 1-4 */}
              <div className="p-2.5 rounded border border-slate-200/80 dark:border-[#212c3d] bg-slate-50/60 dark:bg-[#0b1018]">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-sans font-semibold text-slate-600 dark:text-slate-300">
                    步驟 1-4：管壁環向壓應力
                  </span>
                  <StatusTag pass={case1.hoopStressPass} />
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  σ1 = P_total,1 · D / (2t)
                </div>
                <div>
                  = {case1.totalPressureKpa.toFixed(2)} × {shared.diameterM.toFixed(2)} / (2 × {shared.thicknessM.toFixed(4)})
                </div>
                <div className="mt-1 font-bold text-slate-900 dark:text-white">
                  σ1 = {case1.hoopStressMpa.toFixed(2)} MPa ({case1.hoopStressKpa.toFixed(0)} kPa)
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  限值 ≤ {shared.allowableStressMpa.toFixed(2)} MPa (檢核比 {(case1.hoopStressUtilization * 100).toFixed(1)}%)
                </div>
              </div>

              {/* 步驟 1-5 */}
              <div className="p-2.5 rounded border border-slate-200/80 dark:border-[#212c3d] bg-slate-50/60 dark:bg-[#0b1018]">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-sans font-semibold text-slate-600 dark:text-slate-300">
                    步驟 1-5：AWWA M11 環向挫屈
                  </span>
                  <StatusTag pass={case1.bucklingPass} />
                </div>
                <div>
                  Rw1 = {case1.buoyancyFactorRw.toFixed(4)}, B&apos;1 = {case1.empiricalSupportBPrime.toFixed(4)}
                </div>
                <div className="mt-1 font-bold text-slate-900 dark:text-white">
                  qa1 = {case1.allowableBucklingKpa.toFixed(2)} kPa
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  檢核：P_total,1 ({case1.totalPressureKpa.toFixed(2)}) ≤ qa1 (檢核比 {(case1.bucklingUtilization * 100).toFixed(1)}%)
                </div>
              </div>
            </div>

            {/* 步驟 1-6 */}
            <div className="px-2.5 py-2 rounded border border-slate-200/80 dark:border-[#212c3d] bg-slate-50/60 dark:bg-[#0b1018] flex flex-wrap items-center justify-between gap-2">
              <div className="font-sans text-[11px]">
                <strong>步驟 1-6 最小安全覆土反算（由 0.3 m 起每次遞增 0.1 m）</strong>：
                {minCover.minSafeCoverStep01M !== null ? (
                  <span className="ml-1 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    Hmin = {minCover.minSafeCoverStep01M.toFixed(1)} m（細化 0.05 m 反算：{minCover.minSafeCoverPreciseM?.toFixed(2)} m）
                  </span>
                ) : (
                  <span className="ml-1 font-mono font-bold text-red-600 dark:text-red-400">
                    &gt; {minCover.searchedMaxM.toFixed(1)} m（超出搜尋上限，請檢討管壁或土質參數）
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-sans">
                控制項目：
                {minCover.controllingLimitState === 'deflection'
                  ? '徑向變形率 Δx/D'
                  : minCover.controllingLimitState === 'buckling'
                  ? '環向挫屈 qa'
                  : minCover.controllingLimitState === 'stress'
                  ? '管壁壓應力 σ'
                  : '—'}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Section C: 工況二詳細步驟 */}
      <div className="border border-slate-200 dark:border-[#212c3d] rounded bg-white dark:bg-[#0f141c] overflow-hidden">
        <button
          type="button"
          onClick={() => setOpenCase2((v) => !v)}
          className="w-full flex items-center justify-between px-3.5 py-2.5 bg-slate-50 dark:bg-[#151c27] border-b border-slate-200 dark:border-[#212c3d] text-left"
        >
          <div className="flex items-center gap-2">
            {openCase2 ? (
              <ChevronDown className="w-4 h-4 text-slate-500" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-500" />
            )}
            <span className="text-xs font-bold tracking-wide text-slate-800 dark:text-slate-100">
              三、工況二：完工通車車輛經過階段（最終覆土 H2 = {case2.coverDepthM.toFixed(2)} m）
            </span>
          </div>
          <StatusTag pass={case2.overallPass} />
        </button>

        {openCase2 && (
          <div className="p-3.5 space-y-2.5 text-xs font-mono leading-relaxed text-slate-700 dark:text-slate-300 tabular-nums">
            <div className="p-2.5 rounded border border-slate-200/80 dark:border-[#212c3d] bg-slate-50/60 dark:bg-[#0b1018]">
              <div className="text-[11px] font-sans font-semibold text-blue-700 dark:text-sky-400 mb-1">
                步驟 2-1 &amp; 2-2：最終覆土靜載重 Pd2 與 AASHTO LRFD 車輛活載重 PL2
              </div>
              <div>
                Pd2 = γ · H2 = {input.soilUnitWeightKNm3} × {case2.coverDepthM.toFixed(2)} ={' '}
                <strong>{case2.deadLoadKpa.toFixed(2)} kPa</strong>
              </div>
              <div>
                動力衝擊係數 IM = max(0, 0.33 × (1 − 0.41 × {case2.coverDepthM.toFixed(2)})) ={' '}
                <strong>{case2.impactFactorIM.toFixed(4)}</strong>（{case2.impactFactorPct.toFixed(2)}%）
              </div>
              <div>
                b_spread = b0 + LLDF·H2 = {input.tireWidthM} + {input.lldf}×{case2.coverDepthM.toFixed(2)} ={' '}
                <strong>{case2.spreadWidthM.toFixed(3)} m</strong>；l_spread = {input.tireLengthM} + {input.lldf}×{case2.coverDepthM.toFixed(2)} ={' '}
                <strong>{case2.spreadLengthM.toFixed(3)} m</strong>
              </div>
              <div>
                重疊判斷：b_spread ({case2.spreadWidthM.toFixed(3)} m){' '}
                {case2.isOverlapping ? '>' : '≤'} Sw ({input.wheelSpacingM.toFixed(2)} m) →{' '}
                <strong
                  className={
                    case2.isOverlapping
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }
                >
                  {case2.isOverlapping
                    ? `情況 B（同軸左右輪重疊，b_total = Sw + b_spread = ${case2.effectiveTotalWidthM.toFixed(3)} m，載重取 2Pw）`
                    : `情況 A（單側雙輪組獨立擴散，不重疊，載重取 Pw）`}
                </strong>
              </div>
              <div>
                PL2 = ({case2.effectiveAxleFactor} × {input.wheelLoadKN} × (1 + {case2.impactFactorIM.toFixed(4)})) / ({case2.effectiveTotalWidthM.toFixed(3)} × {case2.spreadLengthM.toFixed(3)}) ={' '}
                <strong>{case2.liveLoadKpa.toFixed(2)} kPa</strong>
              </div>
              <div className="text-slate-900 dark:text-white font-bold">
                P_total,2 = Pd2 + PL2 = {case2.deadLoadKpa.toFixed(2)} + {case2.liveLoadKpa.toFixed(2)} = {case2.totalPressureKpa.toFixed(2)} kPa
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {/* 步驟 2-3 */}
              <div className="p-2.5 rounded border border-slate-200/80 dark:border-[#212c3d] bg-slate-50/60 dark:bg-[#0b1018]">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-sans font-semibold text-slate-600 dark:text-slate-300">
                    步驟 2-3：長期徑向變形率
                  </span>
                  <StatusTag pass={case2.deflectionPass} />
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  (DL2·K·Pd2 + K·PL2) / S_total（DL2 僅乘 Pd2）
                </div>
                <div>
                  = ({input.deflectionLag2}×{input.beddingConstantK}×{case2.deadLoadKpa.toFixed(2)} + {input.beddingConstantK}×{case2.liveLoadKpa.toFixed(2)}) / {shared.totalStiffnessKpa.toFixed(2)}
                </div>
                <div className="mt-1 font-bold text-slate-900 dark:text-white">
                  Δx2/D = {case2.deflectionPct.toFixed(3)}% ({case2.deflectionMm.toFixed(2)} mm)
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  限值 ≤ {shared.allowableDeflectionPct.toFixed(2)}% (檢核比 {(case2.deflectionUtilization * 100).toFixed(1)}%)
                </div>
              </div>

              {/* 步驟 2-4 */}
              <div className="p-2.5 rounded border border-slate-200/80 dark:border-[#212c3d] bg-slate-50/60 dark:bg-[#0b1018]">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-sans font-semibold text-slate-600 dark:text-slate-300">
                    步驟 2-4：管壁環向壓應力
                  </span>
                  <StatusTag pass={case2.hoopStressPass} />
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  σ2 = P_total,2 · D / (2t)
                </div>
                <div>
                  = {case2.totalPressureKpa.toFixed(2)} × {shared.diameterM.toFixed(2)} / (2 × {shared.thicknessM.toFixed(4)})
                </div>
                <div className="mt-1 font-bold text-slate-900 dark:text-white">
                  σ2 = {case2.hoopStressMpa.toFixed(2)} MPa ({case2.hoopStressKpa.toFixed(0)} kPa)
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  限值 ≤ {shared.allowableStressMpa.toFixed(2)} MPa (檢核比 {(case2.hoopStressUtilization * 100).toFixed(1)}%)
                </div>
              </div>

              {/* 步驟 2-5 */}
              <div className="p-2.5 rounded border border-slate-200/80 dark:border-[#212c3d] bg-slate-50/60 dark:bg-[#0b1018]">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-sans font-semibold text-slate-600 dark:text-slate-300">
                    步驟 2-5：AWWA M11 環向挫屈
                  </span>
                  <StatusTag pass={case2.bucklingPass} />
                </div>
                <div>
                  Rw2 = {case2.buoyancyFactorRw.toFixed(4)}, B&apos;2 = {case2.empiricalSupportBPrime.toFixed(4)}
                </div>
                <div className="mt-1 font-bold text-slate-900 dark:text-white">
                  qa2 = {case2.allowableBucklingKpa.toFixed(2)} kPa
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  檢核：P_total,2 ({case2.totalPressureKpa.toFixed(2)}) ≤ qa2 (檢核比 {(case2.bucklingUtilization * 100).toFixed(1)}%)
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
