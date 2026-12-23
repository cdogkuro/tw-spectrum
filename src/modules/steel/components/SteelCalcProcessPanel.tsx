import React, { useState } from 'react';
import { ChevronDown, ChevronUp, FileSpreadsheet } from 'lucide-react';
import {
  formatDistLoad,
  formatForce,
  formatModulus,
  formatMoment,
  formatStress,
  formatUnitMoment,
  KN_PER_TF,
  knToTonf,
  mpaToKgfCm2,
} from '../engine/steelDesignEngine';
import type {
  SteelBasePlateInput,
  SteelBasePlateResult,
  SteelConnectionInput,
  SteelConnectionResult,
  SteelMemberInput,
  SteelMemberResult,
  SteelRbsInput,
  SteelRbsResult,
  SteelUnitSystem,
} from '../types/steel';
import type {
  TwCompositeInput,
  TwCompositeResult,
  TwConcentratedForceInput,
  TwConcentratedForceResult,
  TwConnDetailInput,
  TwConnDetailResult,
  TwLoadCombServiceInput,
  TwLoadCombServiceResult,
} from '../engine/twLrfdExtendedEngine';

export interface CalcPathDetailItem {
  code: string;
  title: string;
  codeRef: string;
  tone: 'emerald' | 'amber' | 'rose';
  governing?: boolean;
  pass: boolean;
  ratio: number;
  routes: string[];
  formulas: string[];
  result: string;
}

export interface CalcStepItem {
  step: string;
  title: string;
  codeRef: string;
  formula: string;
  substitution: string;
  result: string;
  pass?: boolean;
  pathDetails?: CalcPathDetailItem[];
}

export const SteelCalcProcessPanel: React.FC<{
  title?: string;
  subtitle?: string;
  steps: CalcStepItem[];
}> = ({ title = '詳細計算過程（公式與代入數據）', subtitle, steps }) => {
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="rounded-[6px] border border-slate-200 bg-white dark:border-[#212c3d] dark:bg-[#0f141c]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 text-left transition-colors hover:bg-slate-50/70 dark:border-[#212c3d] dark:hover:bg-[#151c27]"
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileSpreadsheet className="h-4 w-4 shrink-0 text-blue-600 dark:text-[#38bdf8]" />
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">{title}</div>
            {subtitle && (
              <div className="truncate text-[11px] text-slate-500 dark:text-[#8494a7]">
                {subtitle}
              </div>
            )}
          </div>
        </div>
        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 dark:text-[#94a3b8] shrink-0">
          {expanded ? '收合' : '展開'} ({steps.length} 步驟)
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </span>
      </button>

      {expanded && (
        <div className="divide-y divide-slate-100 dark:divide-[#212c3d]">
          {steps.map((s) => (
            <div key={s.step} className="space-y-1.5 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 min-w-[28px] items-center justify-center rounded bg-blue-50 px-1.5 font-mono text-[10.5px] font-bold text-blue-700 dark:bg-[#38bdf8]/15 dark:text-[#38bdf8]">
                    {s.step}
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-[#f1f5f9]">
                    {s.title}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10.5px] text-emerald-700 dark:text-emerald-400">
                    {s.codeRef}
                  </span>
                  {s.pass !== undefined && (
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        s.pass
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                          : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400'
                      }`}
                    >
                      {s.pass ? 'OK' : 'NG'}
                    </span>
                  )}
                </div>
              </div>

              <div className="rounded-[4px] border border-slate-200/80 bg-slate-50 px-3 py-2 font-mono text-[11px] leading-relaxed dark:border-[#212c3d] dark:bg-[#0a0d13]">
                <div className="text-slate-500 dark:text-[#94a3b8]">
                  <span className="font-semibold text-slate-700 dark:text-[#cbd5e1]">公式：</span>
                  {s.formula}
                </div>
                <div className="mt-1 text-slate-800 dark:text-[#e2e8f0]">
                  <span className="font-semibold text-blue-700 dark:text-[#38bdf8]">代入：</span>
                  {s.substitution}
                </div>
                <div className="mt-1 font-semibold text-emerald-700 dark:text-emerald-400">
                  ⇒ {s.result}
                </div>
              </div>

              {s.pathDetails && s.pathDetails.length > 0 && (
                <div className="mt-2 space-y-2">
                  {s.pathDetails.map((pd) => {
                    const toneCls =
                      pd.tone === 'emerald'
                        ? {
                            border: 'border-emerald-200/90 dark:border-emerald-500/30',
                            badge:
                              'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300',
                            accent: 'text-emerald-700 dark:text-emerald-400',
                          }
                        : pd.tone === 'amber'
                          ? {
                              border: 'border-amber-200/90 dark:border-amber-500/30',
                              badge:
                                'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
                              accent: 'text-amber-700 dark:text-amber-400',
                            }
                          : {
                              border: 'border-rose-200/90 dark:border-rose-500/30',
                              badge:
                                'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300',
                              accent: 'text-rose-700 dark:text-rose-400',
                            };
                    return (
                      <div
                        key={pd.code}
                        className={`rounded-[5px] border bg-white/80 p-2.5 dark:bg-[#0c1118] ${toneCls.border}`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${toneCls.badge}`}
                            >
                              {pd.code}
                            </span>
                            <span className="text-[11.5px] font-bold text-slate-900 dark:text-[#f1f5f9]">
                              {pd.title}
                            </span>
                            {pd.governing && (
                              <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-white dark:bg-sky-500 dark:text-slate-950">
                                控制斷面
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] text-slate-500 dark:text-[#8494a7]">
                              {pd.codeRef}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                pd.pass
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                                  : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400'
                              }`}
                            >
                              D/C {pd.ratio.toFixed(3)} {pd.pass ? 'OK' : 'NG'}
                            </span>
                          </div>
                        </div>

                        <div className="mt-1.5 space-y-1 font-mono text-[10.8px] leading-relaxed">
                          {pd.routes.map((rt, rIdx) => (
                            <div
                              key={rIdx}
                              className="text-slate-700 dark:text-[#cbd5e1]"
                            >
                              <span className={`font-semibold ${toneCls.accent}`}>
                                斷面路線{pd.routes.length > 1 ? ` ${rIdx + 1}` : ''}：
                              </span>
                              {rt}
                            </div>
                          ))}
                          {pd.formulas.map((fm, fIdx) => (
                            <div
                              key={fIdx}
                              className="text-slate-600 dark:text-[#94a3b8]"
                            >
                              {fm}
                            </div>
                          ))}
                          <div className={`pt-0.5 font-semibold ${toneCls.accent}`}>
                            ⇒ {pd.result}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 1. 構件設計 (Member PMM / LTB)
// ============================================================================
export function buildMemberCalcSteps(
  input: SteelMemberInput,
  res: SteelMemberResult,
  unit: SteelUnitSystem
): CalcStepItem[] {
  const { section: sec, material: mat } = res;
  const isTension = input.puKN < 0;
  const isHighAxial = res.axialRatio >= 0.2;
  const fyTf = mat.fyMpa / (KN_PER_TF * 10);
  const lambdaC = Math.sqrt(mat.fyMpa / Math.max(Math.min(res.feX, res.feY, res.feZ), 1e-6));
  const mrx = res.muxAmplifiedKNm ?? Math.abs(input.muxKNm);
  const mry = res.muyAmplifiedKNm ?? Math.abs(input.muyKNm);

  const steps: CalcStepItem[] = [
    {
      step: 'Step 1',
      title: '斷面幾何性質與材料基本參數',
      codeRef: '台灣 LRFD 第三章 / §4.1',
      formula: 'Ag, Ix, Iy, Sx, Zx, rx = √(Ix/Ag), ry = √(Iy/Ag), J, Cw',
      substitution: `${sec.name} (${mat.id}): Fy = ${formatStress(mat.fyMpa, 0)} (${fyTf.toFixed(2)} tonf/cm²), Fu = ${formatStress(mat.fuMpa, 0)}, E = ${formatModulus(mat.eMpa, 0)} | Ag = ${(sec.areaMm2 / 100).toFixed(2)} cm², Ix = ${(sec.ixMm4 / 1e4).toFixed(0)} cm⁴, Iy = ${(sec.iyMm4 / 1e4).toFixed(0)} cm⁴, Zx = ${(sec.zxMm3 / 1e3).toFixed(0)} cm³, rx = ${(sec.rxMm / 10).toFixed(2)} cm, ry = ${(sec.ryMm / 10).toFixed(2)} cm`,
      result: `單位重 = ${sec.weightKgPerM.toFixed(1)} kg/m, J = ${(sec.jMm4 / 1e4).toFixed(1)} cm⁴`,
    },
    {
      step: 'Step 2',
      title: '斷面肢材寬厚比分類',
      codeRef: '台灣 LRFD 表 4.5-1',
      formula: '翼板 λf ≤ λpf (結實) ≤ λrf (半結實)；腹板 λw ≤ λpw ≤ λrw',
      substitution: `翼板 λf = ${sec.flangeSlenderness.toFixed(2)} (λp = ${res.flangeLambdaP.toFixed(2)}, λr = ${res.flangeLambdaR.toFixed(2)})；腹板 λw = ${sec.webSlenderness.toFixed(2)} (λp = ${res.webLambdaP.toFixed(2)}, λr = ${res.webLambdaR.toFixed(2)})`,
      result: `翼板分類：${res.flangeClass}；腹板分類：${res.webClass}${res.seismicLimitFlange ? `；耐震寬厚比檢核：${res.seismicDuctilityOk ? '符合' : '不符合'}` : ''}`,
      pass: res.seismicDuctilityOk,
    },
    {
      step: 'Step 3',
      title: isTension ? '軸向抗拉強度計算' : `軸向抗壓挫屈強度計算（${res.governingBucklingMode}）`,
      codeRef: isTension
        ? '台灣 LRFD §5.2 式 (5.2-1/2)'
        : sec.category === 'BOX'
          ? '台灣 LRFD §6.6 式 (6.6-1～3)'
          : '台灣 LRFD §6.2 式 (6.2-1～4)',
      formula: isTension
        ? 'φtPn = min(0.90·Fy·Ag , 0.75·Fu·Ae), Ae = U·An'
        : sec.category === 'BOX'
          ? 'λc = (KL/πr)√(Fy/E)；λc≤1.5 ⇒ Fcr = (0.211λc³ − 0.57λc² − 0.06λc + 1)Fy；λc>1.5 ⇒ Fcr = (0.764/λc²)Fy；φc = 0.85'
          : 'λc = √(Fy/Fe)；λc≤1.5 ⇒ Fcr = exp(−0.419λc²)Fy；λc>1.5 ⇒ Fcr = (0.877/λc²)Fy；φcPn = 0.85·Fcr·Ae',
      substitution: isTension
        ? `Pu = ${formatForce(Math.abs(input.puKN), unit)}, Ag = ${(sec.areaMm2 / 100).toFixed(2)} cm², An/Ag = ${(input.netAreaRatio ?? 1).toFixed(2)}, U = ${(input.shearLagU ?? 1).toFixed(2)}`
        : `KL/rx = ${res.klRx.toFixed(1)} (Fex = ${formatStress(res.feX, 0)}), KL/ry = ${res.klRy.toFixed(1)} (Fey = ${formatStress(res.feY, 0)}) ⇒ λc = ${lambdaC.toFixed(3)}, Fcr = ${formatStress(res.fcrMpa, 0)}, Pn = ${formatForce(res.pnKN, unit)}`,
      result: `設計強度 Pc = ${formatForce(res.pcKN, unit)}，軸力比 Pr/Pc = ${res.axialRatio.toFixed(3)}`,
      pass: res.axialRatio <= 1.0,
    },
    {
      step: 'Step 4',
      title: `強軸抗彎與側向扭轉挫屈 LTB（${res.ltbZone}）及弱軸抗彎`,
      codeRef: '台灣 LRFD §7.2.2～§7.2.6',
      formula: 'Mp = Fy·Zx；Lb ≤ Lp ⇒ Mn = Mp；Lp < Lb ≤ Lr ⇒ Mn = Cb[Mp − (Mp − Mr)(Lb−Lp)/(Lr−Lp)] ≤ Mp；φb = 0.90',
      substitution: `Mp = ${formatMoment(res.mpXKNm, unit)}, Lp = ${res.lpM.toFixed(2)} m, Lr = ${res.lrM.toFixed(2)} m${res.lpdM !== undefined ? `, Lpd = ${res.lpdM.toFixed(2)} m` : ''}, Lb = ${input.lbM.toFixed(2)} m, Cb = ${(res.effectiveCb ?? input.cb).toFixed(2)} ⇒ Mn,LTB = ${formatMoment(res.mnLtbKNm, unit)}, Mn,FLB = ${formatMoment(res.mnFlbKNm, unit)}`,
      result: `強軸 Mcx = ${formatMoment(res.mcxKNm, unit)} (Mrx/Mcx = ${res.flexXRatio.toFixed(3)})；弱軸 Mcy = ${formatMoment(res.mcyKNm, unit)} (Mry/Mcy = ${res.flexYRatio.toFixed(3)})`,
      pass: res.flexXRatio <= 1.0 && res.flexYRatio <= 1.0,
    },
    {
      step: 'Step 5',
      title: '腹板強軸與弱軸抗剪強度',
      codeRef: '台灣 LRFD §7.3.2 / §7.4',
      formula: 'Vn = 0.6·Fyw·Aw·Cv1（或彈性挫屈 1860·kv·Aw/(h/tw)²）；φv = 0.90',
      substitution: `h/tw = ${sec.webSlenderness.toFixed(1)}, kv = ${(res.webKv ?? 5.0).toFixed(2)}, Cv1 = ${res.cv1.toFixed(3)}, Vnx = ${formatForce(res.vnxKN, unit)}${res.stiffenerReqIcm4 !== undefined ? `, 加勁板需求 Ist ≥ ${res.stiffenerReqIcm4.toFixed(1)} cm⁴` : ''}`,
      result: `Vcx = ${formatForce(res.vcxKN, unit)} (Vux/Vcx = ${res.shearXRatio.toFixed(3)})；Vcy = ${formatForce(res.vcyKN, unit)} (Vuy/Vcy = ${res.shearYRatio.toFixed(3)})`,
      pass: res.shearXRatio <= 1.0 && res.shearYRatio <= 1.0,
    },
    {
      step: 'Step 6',
      title: '雙軸壓彎互制比 (PMM) 綜合檢核',
      codeRef: `台灣 LRFD §8.2 (${res.pmmFormula})`,
      formula: isHighAxial
        ? 'Pr/Pc + (8/9)·(Mrx/Mcx + Mry/Mcy) ≤ 1.0'
        : 'Pr/(2Pc) + (Mrx/Mcx + Mry/Mcy) ≤ 1.0',
      substitution:
        (res.b1x !== undefined
          ? `二階放大：B1x = ${res.b1x.toFixed(2)}, B1y = ${res.b1y?.toFixed(2)}, B2 = ${(input.b2Factor ?? 1).toFixed(2)} ⇒ Mrx = ${formatMoment(mrx, unit)}, Mry = ${formatMoment(mry, unit)} | `
          : '') +
        (isHighAxial
          ? `${res.axialRatio.toFixed(3)} + (8/9)×(${res.flexXRatio.toFixed(3)} + ${res.flexYRatio.toFixed(3)}) = ${res.pmmRatio.toFixed(3)}`
          : `${res.axialRatio.toFixed(3)}/2 + (${res.flexXRatio.toFixed(3)} + ${res.flexYRatio.toFixed(3)}) = ${res.pmmRatio.toFixed(3)}`),
      result: `PMM 互制比 = ${res.pmmRatio.toFixed(3)} ${res.pmmRatio <= 1.0 ? '≤ 1.00 (PASS)' : '> 1.00 (NG)'}${res.torsionRatio !== undefined ? `；抗扭比 Tu/φTn = ${res.torsionRatio.toFixed(3)}` : ''}`,
      pass: res.overallPass,
    },
  ];

  return steps;
}

// ============================================================================
// 2. 梁柱剛接 RBS
// ============================================================================
export function buildRbsCalcSteps(
  input: SteelRbsInput,
  res: SteelRbsResult,
  unit: SteelUnitSystem
): CalcStepItem[] {
  return [
    {
      step: 'Step 1',
      title: 'RBS 削骨幾何尺寸與塑鉸斷面模數 ZRBS',
      codeRef: '台灣鋼構規範 §13.4.5',
      formula: 'sh = a + b/2；ZRBS = Zx − 2·c·tf·(d − tf)；R = (4c² + b²)/(8c)',
      substitution: `梁 ${res.beamSection.name}: a=${input.rbsAMm}mm, b=${input.rbsBMm}mm, c=${input.rbsCMm}mm ⇒ sh = ${res.shMm.toFixed(1)} mm, Lh = ${res.lhM.toFixed(2)} m, R = ${res.cutRadiusMm.toFixed(1)} mm`,
      result: `ZRBS = ${(res.zRbsMm3 / 1e3).toFixed(0)} cm³（原 Zx = ${(res.beamSection.zxMm3 / 1e3).toFixed(0)} cm³）`,
      pass: res.geomOk,
    },
    {
      step: 'Step 2',
      title: '塑鉸預期彎矩 Mpr、剪力 VRBS 與柱面彎矩 Mf',
      codeRef: '台灣鋼構規範 §13.4.5',
      formula: 'Cpr = min((Fy+Fu)/(2Fy), 1.2)；Mpr = Cpr·Ry·Fy·ZRBS；VRBS = 2Mpr/Lh + Vg；Mf = Mpr + VRBS·sh',
      substitution: `Cpr = ${res.cpr.toFixed(3)}, Ry = ${res.beamMaterial.ry}, Fy = ${formatStress(res.beamMaterial.fyMpa, 0)} ⇒ Mpr = ${formatMoment(res.mprKNm, unit)}, VRBS = ${formatForce(res.vRbsKN, unit)}`,
      result: `柱面彎矩 Mf = ${formatMoment(res.mfKNm, unit)} vs φdMpe = ${formatMoment(res.mpeBeamKNm, unit)}（比值 ${res.columnFaceRatio.toFixed(3)}）`,
      pass: res.columnFaceRatio <= 1.0,
    },
    {
      step: 'Step 3',
      title: '強柱弱梁檢核 (SCWB)',
      codeRef: '台灣鋼構規範 §13.4.3',
      formula: 'ΣM*pc / ΣM*pb = ΣZc(Fyc − Puc/Ag) / Σ(Mpr + VRBS·(sh + dc/2)) ≥ 1.0',
      substitution: `柱 ${res.colSection.name} (${input.jointSide === 'interior' ? '雙側內柱' : '單側外柱'}): ΣM*pc = ${formatMoment(res.sumMpcKNm, unit)}, ΣM*pb = ${formatMoment(res.sumMpbKNm, unit)}`,
      result: `ΣM*pc / ΣM*pb = ${res.scwbRatio.toFixed(3)} ${res.scwbOk ? '≥ 1.00 (PASS)' : '< 1.00 (NG)'}`,
      pass: res.scwbOk,
    },
    {
      step: 'Step 4',
      title: '柱腹板接頭區剪力 (Panel Zone) 與梁腹板抗剪接合',
      codeRef: '台灣鋼構規範 §13.4.4 / LRFD §11.2.7 / §10.2.4 (φv=0.90)',
      formula: 'Vu,pz = ΣMf/(db−tfb) − Vcol ≤ φv·0.6·Fyc·dc·tpz·[1 + 3bfc·tfc²/(db·dc·tpz)]',
      substitution: `Vu,pz = ${formatForce(res.pzDemandVuKN, unit)}, φvRv = ${formatForce(res.pzCapacityVcKN, unit)}；腹板接合 VRBS = ${formatForce(res.vRbsKN, unit)} vs φRn = ${formatForce(res.webConnCapacityKN, unit)}`,
      result: `接頭區 D/C = ${res.pzRatio.toFixed(3)}；梁腹板接合 D/C = ${res.webConnRatio.toFixed(3)}`,
      pass: res.pzRatio <= 1.0 && res.webConnRatio <= 1.0,
    },
  ];
}

// ============================================================================
// 3. 螺栓與角焊道接合
// ============================================================================
export function buildConnectionCalcSteps(
  input: SteelConnectionInput,
  res: SteelConnectionResult,
  unit: SteelUnitSystem
): CalcStepItem[] {
  return [
    {
      step: 'Step 1',
      title: '單支高強度螺栓強度（剪力／孔壁承壓／摩阻防滑／抗拉）',
      codeRef: '台灣 LRFD §10.3.1 / §10.3.6 / §10.3.9',
      formula: 'φRnv = φ·Fnv·Ab·Ns；φRnb = φ·min(1.2lc·t·Fu, 2.4db·t·Fu)；φRns = μ·Du·hf·Tb·Ns',
      substitution: `${res.totalBolts}-M${input.boltDiaMm} ${res.boltGrade.id} (Ab = ${res.abMm2.toFixed(0)} mm²): φRnv = ${formatForce(res.phiRnShearKN, unit)}, φRnb = ${formatForce(res.phiRnBearingKN, unit)}${input.checkSlipCritical ? `, φRns = ${formatForce(res.phiRnSlipKN, unit)}` : ''}, φRnt = ${formatForce(res.phiRnTensionKN, unit)}`,
      result: `單栓有效承載 φRn,eff = ${formatForce(res.phiRnBoltEffKN, unit)}`,
    },
    {
      step: 'Step 2',
      title: '偏心螺栓群彈性向量疊加與拉剪互制',
      codeRef: '台灣 LRFD §10.3.4 (表10.3-3)',
      formula: 'CG = (x̄, ȳ), Σr² = Σ(dx² + dy²)；Rmax = √[(Vu/n + M·dx/Σr²)² + (M·dy/Σr²)²]',
      substitution: `CG = (${res.centroidXMm.toFixed(1)}, ${res.centroidYMm.toFixed(1)}) mm, Σr² = ${(res.sumR2Mm2 / 100).toFixed(1)} cm², Vu = ${formatForce(input.vuKN, unit)}, Nu = ${formatForce(input.nuKN, unit)}, ex = ${input.eccentricityMm} mm ⇒ 最不利單栓 Rmax = ${formatForce(res.maxBoltShearKN, unit)}, T = ${formatForce(res.perBoltTensionKN, unit)}`,
      result: `螺栓群互制比 = ${res.boltInteractionRatio.toFixed(3)} ${res.boltInteractionRatio <= 1.0 ? '≤ 1.00' : '> 1.00'}`,
      pass: res.boltInteractionRatio <= 1.0,
    },
    {
      step: 'Step 3',
      title: '螺栓孔距與邊距規範限值檢核',
      codeRef: '台灣 LRFD §10.3.11～§10.3.13 (表10.3-7)',
      formula: `s_min = 3d, s_max = ${input.corrosionCondition === 'weathering' ? 'min(14t, 180) [未塗裝耐候鋼]' : 'min(24t, 300) [塗裝/一般構材]'}；e_min (${input.plateEdgeType === 'sheared' ? '剪斷邊' : '軋壓/熱切邊'}) = ${res.minEdgeMm} mm, e_max = min(12t, 150)；D/C = max(s_min/s_act, s_act/s_max, e_min/e_act, e_act/e_max)`,
      substitution: `實測孔距 ${res.totalBolts > 1 ? `${res.minActualSpacingMm.toFixed(1)}~${res.maxActualSpacingMm.toFixed(1)}` : '單栓'} mm (限 [${res.minPitchMm}~${res.maxPitchMm}])；四向邊距 左${res.edgeLeftMm.toFixed(0)} / 右${res.edgeRightMm.toFixed(0)} / 上${res.edgeTopMm.toFixed(0)} / 下${res.edgeBottomMm.toFixed(0)} mm (限 [${res.minEdgeMm}~${res.maxEdgeMm}])`,
      result: `幾何檢核 D/C = ${res.geomRatio.toFixed(3)} ${res.geometryOk ? '≤ 1.00 (OK)' : `> 1.00 (NG：${res.geomViolations.join('；')})`}`,
      pass: res.geometryOk,
    },
    {
      step: 'Step 4',
      title: '接合板剪力降伏、淨斷面斷裂與塊狀剪力撕裂（含詳細破壞斷面路線）',
      codeRef: '台灣 LRFD §10.5.2 / §10.4 (式10.4-3/4)',
      formula: 'φRn,gross = 0.90·0.6Fy·Agv；φRn,net = 0.75·0.6Fu·Anv；Block Shear 依式 (10.4-3)/(10.4-4) (φ = 0.75)',
      substitution: `接合板 ${res.plateWidthMm.toFixed(0)} × ${res.plateHeightMm.toFixed(0)} × t=${input.plateThicknessMm} mm (${res.plateMaterial.id}, Fy=${res.plateMaterial.fyMpa} MPa, Fu=${res.plateMaterial.fuMpa} MPa)；標準孔 dh = d+1.5 = ${res.plateFailurePaths.dhMm.toFixed(1)} mm，淨斷面扣除孔寬 dh+1.5 = ${res.plateFailurePaths.netHoleWidthMm.toFixed(1)} mm`,
      result: `三種斷面控制承載力 = ${formatForce(Math.min(res.plateGrossShearCapKN, res.plateNetShearCapKN, res.blockShearCapKN), unit)}（${res.plateFailurePaths.governingMode === 'block' ? '路線 C 塊狀剪力撕裂控制' : res.plateFailurePaths.governingMode === 'net' ? '路線 B-B 淨斷面斷裂控制' : '路線 A-A 全斷面降伏控制'}）vs Vu = ${formatForce(Math.abs(input.vuKN), unit)}`,
      pass: Math.abs(input.vuKN) <= Math.min(res.plateGrossShearCapKN, res.plateNetShearCapKN, res.blockShearCapKN),
      pathDetails: (() => {
        const fp = res.plateFailurePaths;
        const gs = fp.grossShear;
        const ns = fp.netShear;
        const bs = fp.blockShear;
        const t = fp.plateThicknessMm;
        const fy = res.plateMaterial.fyMpa;
        const fu = res.plateMaterial.fuMpa;
        const vuAbs = Math.abs(input.vuKN);
        return [
          {
            code: '路線 A-A',
            title: '全斷面剪力降伏 (Gross Shear Yielding)',
            codeRef: '§10.5.2 式 (10.5-3)',
            tone: 'emerald',
            governing: fp.governingMode === 'gross',
            pass: gs.pass,
            ratio: gs.ratio,
            routes: [gs.routeDesc],
            formulas: [
              `全剪力斷面積 Agv = H × t = ${gs.lengthMm.toFixed(1)} × ${t} = ${gs.agvMm2.toFixed(0)} mm² (${(gs.agvMm2 / 100).toFixed(2)} cm²)`,
              `Rn = 0.6 × Fy × Agv = 0.6 × ${fy} × ${gs.agvMm2.toFixed(0)} / 1000 = ${formatForce(gs.rnKN, unit)}`,
            ],
            result: `φRn,gross = ${gs.phi.toFixed(2)} × ${formatForce(gs.rnKN, unit)} = ${formatForce(gs.capKN, unit)} vs Vu = ${formatForce(vuAbs, unit)} (D/C = ${gs.ratio.toFixed(3)})`,
          },
          {
            code: '路線 B-B',
            title: '淨斷面剪力斷裂 (Net Shear Rupture)',
            codeRef: '§10.5.2 式 (10.5-4)',
            tone: 'amber',
            governing: fp.governingMode === 'net',
            pass: ns.pass,
            ratio: ns.ratio,
            routes: [ns.routeDesc],
            formulas: [
              `淨剪力斷面積 Anv = (H − n·dh,eff) × t = (${ns.lengthMm.toFixed(1)} − ${ns.holeCount} × ${fp.netHoleWidthMm.toFixed(1)}) × ${t} = ${ns.anvMm2.toFixed(0)} mm² (${(ns.anvMm2 / 100).toFixed(2)} cm²)`,
              `Rn = 0.6 × Fu × Anv = 0.6 × ${fu} × ${ns.anvMm2.toFixed(0)} / 1000 = ${formatForce(ns.rnKN, unit)}`,
            ],
            result: `φRn,net = ${ns.phi.toFixed(2)} × ${formatForce(ns.rnKN, unit)} = ${formatForce(ns.capKN, unit)} vs Vu = ${formatForce(vuAbs, unit)} (D/C = ${ns.ratio.toFixed(3)})`,
          },
          {
            code: '路線 C',
            title: `塊狀剪力撕裂 (Block Shear · 式 ${bs.formulaCase})`,
            codeRef: `§10.4 (3) 式 (${bs.formulaCase})`,
            tone: 'rose',
            governing: fp.governingMode === 'block',
            pass: bs.pass,
            ratio: bs.ratio,
            routes: [bs.shearRouteDesc, bs.tensionRouteDesc],
            formulas: [
              `剪力面：Agv = Lv × t = ${bs.lvMm.toFixed(1)} × ${t} = ${bs.agvMm2.toFixed(0)} mm²；Anv = [Lv − (nv−0.5)·dh,eff] × t = [${bs.lvMm.toFixed(1)} − ${(bs.shearHoleCount - 0.5).toFixed(1)}×${fp.netHoleWidthMm.toFixed(1)}] × ${t} = ${bs.anvMm2.toFixed(0)} mm²`,
              `張力面：Agt = Lt × t = ${bs.ltMm.toFixed(1)} × ${t} = ${bs.agtMm2.toFixed(0)} mm²；Ant = [Lt − (nt−0.5)·dh,eff] × t = [${bs.ltMm.toFixed(1)} − ${(bs.tensionHoleCount - 0.5).toFixed(1)}×${fp.netHoleWidthMm.toFixed(1)}] × ${t} = ${bs.antMm2.toFixed(0)} mm²`,
              `判別項：Fu·Ant = ${formatForce(bs.fuAntKN, unit)} vs 0.6Fu·Anv = ${formatForce(bs.shearRuptKN, unit)} ⇒ ${bs.eqNote}`,
              bs.formulaCase === '10.4-3'
                ? `Rn = min(0.6Fy·Agv + Fu·Ant , 0.6Fu·Anv + Fu·Ant) = min(${formatForce(bs.branchTermKN, unit)} , ${formatForce(bs.upperBoundKN, unit)}) = ${formatForce(bs.rnKN, unit)}${bs.upperBoundGoverns ? '（上限控制）' : ''}`
                : `Rn = min(0.6Fu·Anv + Fy·Agt , 0.6Fu·Anv + Fu·Ant) = min(${formatForce(bs.branchTermKN, unit)} , ${formatForce(bs.upperBoundKN, unit)}) = ${formatForce(bs.rnKN, unit)}${bs.upperBoundGoverns ? '（上限控制）' : ''}`,
            ],
            result: `φRn,bs = ${bs.phi.toFixed(2)} × ${formatForce(bs.rnKN, unit)} = ${formatForce(bs.capKN, unit)} vs Vu = ${formatForce(vuAbs, unit)} (D/C = ${bs.ratio.toFixed(3)})`,
          },
        ];
      })(),
    },
    {
      step: 'Step 5',
      title: '填角焊道與母材剪力面強度',
      codeRef: '台灣 LRFD §10.2.4 (表10.2-5)',
      formula: 'te = 0.7071·w；φRw = min(0.75·0.6FEXX·te·Lw·nsides , φBM·0.6Fy·tp·Lw)',
      substitution: `${res.weldElectrode.id} (FEXX=${formatStress(res.weldElectrode.fexxMpa, 0)}), w=${input.weldLegMm}mm (te=${res.weldEffectiveThroatMm.toFixed(2)}mm), L=${input.weldLengthMm}mm × ${input.weldSides}面 ⇒ 含偏心等效需求 = ${formatForce(res.weldDemandKN, unit)}`,
      result: `焊道設計強度 = ${formatForce(res.weldCapKN, unit)}，D/C = ${res.weldRatio.toFixed(3)}`,
      pass: res.weldRatio <= 1.0 && res.weldLegOk,
    },
  ];
}

// ============================================================================
// 4. 柱底板與基礎錨栓
// ============================================================================
export function buildBasePlateCalcSteps(
  input: SteelBasePlateInput,
  res: SteelBasePlateResult,
  unit: SteelUnitSystem
): CalcStepItem[] {
  const ch17 = res.concreteCh17;
  const groutMm = res.groutThicknessMm;
  const hasGroutLayer = groutMm > 0;
  const groutNote = hasGroutLayer
    ? `、無收縮水泥層 tg=${groutMm} mm（接觸面 ${res.groutNMm.toFixed(0)}×${res.groutBMm.toFixed(0)} mm）`
    : '、無灌漿層 (tg=0 mm)';
  const a1Cm2 = res.a1Mm2 / 100;
  const a2Cm2 = res.a2Mm2 / 100;
  const rawSqrtA2A1 = Math.sqrt(res.a2Mm2 / Math.max(res.a1Mm2, 1));
  const fcKgfCm2 = mpaToKgfCm2(input.concreteFcMpa);
  const fpNomKgfCm2 = 0.85 * fcKgfCm2 * res.sqrtA2A1;
  const fpAllowKgfCm2 = mpaToKgfCm2(res.fpMaxMpa);
  const a1Label = '鋼底板接觸承壓面積 A1';
  const a1DimNote = `${(input.plateNMm / 10).toFixed(1)} × ${(input.plateBMm / 10).toFixed(1)} = ${a1Cm2.toFixed(0)} cm²`;
  const a2DimNote = `${(res.a2NMm / 10).toFixed(1)} × ${(res.a2BMm / 10).toFixed(1)} = ${a2Cm2.toFixed(0)} cm²（1:2 截頭錐單邊擴展 Δ=${(res.a2SpreadMm / 10).toFixed(1)} cm，受限於基座 ${(ch17.pedestalNMm / 10).toFixed(1)}×${(ch17.pedestalBMm / 10).toFixed(1)}×h=${(ch17.pedestalHeightMm / 10).toFixed(1)} cm）`;
  const sqrtCapNote =
    rawSqrtA2A1 > 2.0
      ? `√(${a2Cm2.toFixed(0)} / ${a1Cm2.toFixed(0)}) = ${rawSqrtA2A1.toFixed(3)} > 2.00 ⇒ 依規範上限取 2.00`
      : `√(${a2Cm2.toFixed(0)} / ${a1Cm2.toFixed(0)}) = ${res.sqrtA2A1.toFixed(3)} ≤ 2.00`;

  const steps: CalcStepItem[] = [
    {
      step: 'Step 1A',
      title: '混凝土設計承壓強度 fp,allow 逐項計算（公制 kgf · cm）',
      codeRef: '台灣鋼構 LRFD §10.9 · 混凝土規範 圖 R22.8.3.2 (φc=0.60)',
      formula:
        "A1 = N × B（鋼底板接觸面積）；A2 = (N+2Δ)(B+2Δ)，Δ = min((N2−N)/2, (B2−B)/2, 2ha)（圖 R22.8.3.2 1:2 截頭錐、平面 45°）；√(A2/A1) ≤ 2.00；fp,nom = 0.85·fc'·√(A2/A1)；fp,allow = 0.60·fp,nom",
      substitution: `${a1Label} = ${a1DimNote}；截頭錐面積 A2 = ${a2DimNote}；面積放大係數 ${sqrtCapNote}；fc' = ${fcKgfCm2.toFixed(0)} kgf/cm² ⇒ 標稱承壓 fp,nom = 0.85 × ${fcKgfCm2.toFixed(0)} × ${res.sqrtA2A1.toFixed(3)} = ${fpNomKgfCm2.toFixed(1)} kgf/cm² ⇒ 乘上強度折減係數 φc = 0.60 得 fp,allow = 0.60 × ${fpNomKgfCm2.toFixed(1)} = ${fpAllowKgfCm2.toFixed(1)} kgf/cm²`,
      result: `fp,allow = ${formatStress(res.fpMaxMpa, 1)}（實際最大承壓 fp,max = ${formatStress(res.bearingStressMpa, 1)} · D/C = ${res.bearingRatio.toFixed(3)} ${res.bearingRatio <= 1.0 ? '≤ 1.00 PASS' : '> 1.00 NG'}）`,
      pass: res.bearingRatio <= 1.0,
    },
    {
      step: 'Step 1B',
      title: `混凝土線性彈性接觸與錨栓開裂斷面分析（${res.caseLabel}${res.isBiaxialMoment ? '·雙向壓彎' : ''}）`,
      codeRef: '線性接觸分析 · 台灣 LRFD §10.9 (φc=0.60)',
      formula:
        '剛性底板假設：線性應力面 s(x,y)=c0+cx·x+cy·y，混凝土僅受壓 q=max(s,0)、錨栓僅受拉 Ti=max(−s·n·At,0)，平衡 ΣRz=Pu, Σ(x·Rz)=+Muy, Σ(y·Rz)=−Mux',
      substitution: `Pu=${formatForce(input.puKN, unit)}, Mux=${formatMoment(res.muXKNm, unit)}, Muy=${formatMoment(res.muYKNm, unit)}；底板承壓面 A1=${input.plateNMm}×${input.plateBMm}, 截頭錐 A2=${res.a2NMm.toFixed(0)}×${res.a2BMm.toFixed(0)} mm${groutNote}；fp,allow=${formatStress(res.fpMaxMpa, 1)}（詳 Step 1A）`,
      result: `fp,max = ${formatStress(res.bearingStressMpa, 1)} (D/C = ${res.bearingRatio.toFixed(3)}), 受壓面積比 ${(res.compressionAreaRatio * 100).toFixed(0)}%, 錨栓總拉力 Tu = ${formatForce(res.tensionForceTuKN, unit)}（單支最大 ${formatForce(res.maxSingleAnchorTensionKN, unit)}）`,
      pass: res.bearingRatio <= 1.0,
    },
    {
      step: 'Step 2',
      title: `柱底板 2D Plate FEM 抗彎彎矩與需求厚度（網格 ${res.femMeshLabel} · 鋼柱 ${res.columnOrientation} 向）`,
      codeRef: '2D 板 FEM · φb·Fy·tp²/4',
      formula:
        'Mindlin-Reissner Q4 板有限元素法（鋼柱斷面邊界固端、向上線性承壓 q(x,y)＋向下螺帽墊片均佈拉力 −Ti；採 2×2 高斯積分與物理設計帶平滑平均消除角隅奇異點）；M_FEM = max(|Mxx|, |Myy|)，φMn = φb·Fy·tp²/4（LRFD φb=0.90）',
      substitution: `底板鋼材 ${res.plateMaterial.id}（板厚 tp=${input.plateThicknessMm}mm 有效 Fy=${formatStress(res.plateMaterial.fyMpa, 0)}, Fu=${formatStress(res.plateMaterial.fuMpa, 0)}）；Mxx = ${knToTonf(res.femMxxKNmPerM).toFixed(2)}, Myy = ${knToTonf(res.femMyyKNmPerM).toFixed(2)}, Mxy = ${knToTonf(res.femMxyKNmPerM).toFixed(2)}, M_princ = ${knToTonf(res.femMPrincipalKNmPerM).toFixed(2)} tonf·m/m（最大撓度 ${res.femMaxDeflectionMm.toFixed(2)} mm）⇒ 壓側 tp=${res.tpCompReqMm.toFixed(1)} mm, 拉側 tp=${res.tpTensReqMm.toFixed(1)} mm`,
      result: `需求板厚 tp,req = ${res.tpReqMm.toFixed(1)} mm vs 配置 tp = ${input.plateThicknessMm} mm（M_FEM=${formatUnitMoment(res.femMDesignKNmPerM, 2)} vs 抗彎容量 ${formatUnitMoment(res.femPlateCapKNmPerM, 2)}, D/C = ${res.plateThicknessRatio.toFixed(3)}）`,
      pass: res.plateThicknessRatio <= 1.0,
    },
    {
      step: 'Step 2B',
      title: '基礎錨栓鋼材拉應力 ft、剪應力 fv 與拉剪合應力檢核',
      codeRef: '台灣鋼構規範 LRFD §10.3.4 表 10.3-2 / 表 10.3-3 · AISC 360 §J3.7 (式 J3-3a, φ=0.75)',
      formula: (() => {
        const threadsIn = input.anchorThreadsInShearPlane ?? true;
        const fnvStr = threadsIn ? '0.40Fu（螺紋在剪力面）' : '0.50Fu（螺紋不在剪力面）';
        const slopeR = threadsIn ? '2.50' : '2.00';
        const twTableNote = `R=Fnt/(φ·Fnv)=${slopeR}（台灣表 10.3-3 展開式：0.98Fu − ${slopeR}fv ≤ 0.75Fu）`;
        return `Ab=πd²/4, At=0.75Ab, n=Es/Ec；單栓 ft=Ti/Ab, fv=Vu,bolt/Ab；Fnt=0.75Fu, Fnv=${fnvStr}；合應力（AISC J3-3 / 表10.3-3）Ft'=min(1.3Fnt−R·fv, Fnt)，${twTableNote}，D/C=max(ft/(φFt'), fv/(φFnv)) ≤ 1.0`;
      })(),
      substitution: (() => {
        const abMm2 = Math.max(res.anchorAreaMm2, 1);
        const ftMaxMpa = (res.maxSingleAnchorTensionKN * 1000) / abMm2;
        const fvMpa = (res.perAnchorShearKN * 1000) / abMm2;
        const fntMpa = 0.75 * res.anchorGrade.fuMpa;
        const threadsIn = input.anchorThreadsInShearPlane ?? true;
        const fnvMpa = (threadsIn ? 0.4 : 0.5) * res.anchorGrade.fuMpa;
        const phiVal = 0.75;
        const slopeR = fntMpa / Math.max(phiVal * fnvMpa, 1);
        const ftPrimeMpa =
          ftMaxMpa > 1e-4 && fvMpa > 1e-4
            ? Math.max(Math.min(1.3 * fntMpa - slopeR * fvMpa, fntMpa), 0.01)
            : fntMpa;
        const ecMpa = 4700 * Math.sqrt(Math.max(input.concreteFcMpa, 15));
        const nRatio = 200000 / Math.max(ecMpa, 10000);
        return `M${input.anchorDiaMm} ${res.anchorGrade.id}：Ab=${abMm2.toFixed(0)} mm², At=${res.anchorTensionAreaAtMm2.toFixed(0)} mm², n=${nRatio.toFixed(2)}；最不利單栓 Ti,max=${formatForce(res.maxSingleAnchorTensionKN, unit, 1)} ⇒ ft=${formatStress(ftMaxMpa, 0)}（φFnt=${formatStress(phiVal * fntMpa, 0)}）；單栓剪力 Vu,bolt=${formatForce(res.perAnchorShearKN, unit, 1)} ⇒ fv=${formatStress(fvMpa, 0)}（φFnv=${formatStress(phiVal * fnvMpa, 0)}）；R=${slopeR.toFixed(2)} ⇒ Ft'=${formatStress(ftPrimeMpa, 0)}（φFt'=${formatStress(phiVal * ftPrimeMpa, 0)}）`;
      })(),
      result: `錨栓鋼材合應力比 D/C = ${res.steelInteractionRatio.toFixed(3)} ${res.steelInteractionRatio <= 1.0 ? '≤ 1.00 (PASS)' : '> 1.00 (NG)'}`,
      pass: res.steelInteractionRatio <= 1.0,
    },
    {
      step: 'Step 3A',
      title: '混凝土規範 §17.6.2 混凝土拉破強度 (φNcbg) 逐項核對（公制 kgf · cm · tonf）',
      codeRef: '混凝土結構設計規範 §17.6.2.1～§17.6.2.6 / §17.3.1 / 表17.5.3b',
      formula: (() => {
        const bd = ch17.tensionBreakoutDetail;
        const nbEq = bd.useDeepCastFormula
          ? "Nb = 5.8·λa·√fc'·hef^(5/3) (式17.6.2.2.3, 28≤hef≤63.5 cm)"
          : `Nb = kc·λa·√fc'·hef^1.5 (式17.6.2.2.1, kc=${bd.kc})`;
        return `ANco = 9·hef²；${nbEq}；ψec,N = 1/[1+e'N/(1.5hef)]；ψed,N = 0.7+0.3·ca,min/(1.5hef) ≤ 1.0；Ncbg = (ANc/ANco)·ψec,N·ψed,N·ψc,N·ψcp,N·Nb；φNcbg = ${ch17.seismicDesign ? '0.75·φ·Ncbg' : 'φ·Ncbg'}`;
      })(),
      substitution: (() => {
        const bd = ch17.tensionBreakoutDetail;
        const hefInCm = bd.hefInputMm / 10;
        const hefEffCm = bd.hefEffectiveMm / 10;
        const fcEffKgf = mpaToKgfCm2(bd.fcEffMpa);
        const aNcoCm2 = bd.aNcoMm2 / 100;
        const aNcCm2 = bd.aNcMm2 / 100;
        const areaRatio = bd.aNcMm2 / Math.max(bd.aNcoMm2, 1);
        const nbTonf = knToTonf(bd.nbKN);
        const ncbgTonf = knToTonf(bd.ncbgKN);
        const phiNcbgTonf = knToTonf(bd.phiNcbgKN);
        const hefDetailStr = bd.hefReducedByEdges
          ? `設定 hef=${hefInCm.toFixed(1)} cm（1.5hef=${(1.5 * hefInCm).toFixed(1)} cm），因受拉群有 ${bd.tightEdgeCount} 邊 < 1.5hef，依 §17.6.2.1.2 縮減為 hef,eff=max(ca,max/1.5=${(bd.caMaxTightMm / 10).toFixed(1)}/1.5=${(bd.caMaxTightMm / 15).toFixed(2)}, s_max/3=${(bd.tensMaxSpacingMm / 10).toFixed(1)}/3=${(bd.tensMaxSpacingMm / 30).toFixed(2)})=${hefEffCm.toFixed(2)} cm（1.5hef,eff=${(1.5 * hefEffCm).toFixed(2)} cm）`
          : `hef=${hefEffCm.toFixed(1)} cm（1.5hef=${(1.5 * hefEffCm).toFixed(1)} cm，未達 3 邊 < 1.5hef 免縮減）`;
        return `受拉群 n=${bd.nTens} 支（${bd.isReferenceGroup ? '無淨拉力基準容量' : `總拉力 Nua,g=${knToTonf(bd.totalTensionKN).toFixed(2)} tonf`}）；四向邊距 左${(bd.edgeLeftMm / 10).toFixed(1)}/右${(bd.edgeRightMm / 10).toFixed(1)}/下${(bd.edgeBottomMm / 10).toFixed(1)}/上${(bd.edgeTopMm / 10).toFixed(1)} cm；${hefDetailStr}；ANco=9×${hefEffCm.toFixed(2)}²=${aNcoCm2.toFixed(1)} cm²，ANc=${aNcCm2.toFixed(1)} cm²（比值 ${areaRatio.toFixed(3)}）；fc',eff=${fcEffKgf.toFixed(0)} kgf/cm², λa=${bd.lambdaA.toFixed(2)} ⇒ Nb=${nbTonf.toFixed(2)} tonf；e'Nx=${(bd.eNxMm / 10).toFixed(2)} cm, e'Ny=${(bd.eNyMm / 10).toFixed(2)} cm ⇒ ψec,N=${bd.psiEcNx.toFixed(3)}×${bd.psiEcNy.toFixed(3)}=${bd.psiEcN.toFixed(3)}；ca,min=${(bd.caMinTensMm / 10).toFixed(1)} cm ⇒ ψed,N=${bd.psiEdN.toFixed(3)}；ψc,N=${bd.psiCN.toFixed(2)}, ψcp,N=${bd.psiCpN.toFixed(3)} ⇒ Ncbg=${areaRatio.toFixed(3)}×${bd.psiEcN.toFixed(3)}×${bd.psiEdN.toFixed(3)}×${bd.psiCN.toFixed(2)}×${bd.psiCpN.toFixed(3)}×${nbTonf.toFixed(2)}=${ncbgTonf.toFixed(2)} tonf ⇒ φNcbg=${ch17.seismicDesign ? `${bd.seismicFactor.toFixed(2)}×` : ''}${bd.phi.toFixed(2)}×${ncbgTonf.toFixed(2)}=${phiNcbgTonf.toFixed(2)} tonf`;
      })(),
      result: `混凝土拉破設計強度 φNcbg = ${knToTonf(ch17.tensionBreakoutDetail.phiNcbgKN).toFixed(2)} tonf vs 需求 Nua,g = ${knToTonf(ch17.tensionBreakoutDetail.totalTensionKN).toFixed(2)} tonf · D/C = ${ch17.tensionBreakoutDetail.ratio.toFixed(3)} (${ch17.tensionBreakoutDetail.ratio <= 1.0 ? 'PASS' : 'NG'})`,
      pass: ch17.tensionBreakoutDetail.ratio <= 1.0,
    },
    {
      step: 'Step 3B',
      title: '混凝土規範 第十七章 §17.6 其餘錨栓拉力強度總檢核（鋼材／拔出／脹破／握裹）',
      codeRef: '混凝土結構設計規範 §17.6.1 / §17.6.3～§17.6.5 / 表17.5.2 & 表17.5.3',
      formula: `Nsa=Ase,N·futa；Np=8Abrg·fc' (或 0.9fc'·eh·da)；Nsb=13ca1√Abrg·λa√fc'${ch17.seismicDesign ? '（耐震混凝土拉力項 ×0.75 §17.10.5.4）' : ''}`,
      substitution: `單栓鋼材 φNsa=${formatForce(ch17.phiNsaSingleKN, unit)} (φ=${ch17.phiSteelTens.toFixed(2)}, futa=${formatStress(ch17.futaMpa, 0)})；混凝土拉破 φNcbg=${formatForce(ch17.phiNcbgKN, unit)}（詳 Step 3A）；拔出 φNpn=${Number.isFinite(ch17.phiNpnSingleKN) ? formatForce(ch17.phiNpnSingleKN, unit) : '改依握裹'}${ch17.sideFaceBlowoutApplicable ? `；邊緣脹破 φNsbg=${formatForce(ch17.phiNsbgKN, unit)}` : ''}${ch17.adhesiveApplicable ? `；黏結握裹 φNag=${formatForce(ch17.phiNagKN, unit)}` : ''}`,
      result: `拉力控制模式：${ch17.governingTensionMode} · RN = ${ch17.governingTensionRatio.toFixed(3)} ${ch17.governingTensionRatio <= 1.0 ? '≤ 1.00 (PASS)' : '> 1.00 (NG)'}`,
      pass: ch17.governingTensionRatio <= 1.0 && ch17.sustainedBondPass,
    },
    {
      step: 'Step 4',
      title: '混凝土規範 第十七章 §17.7 錨栓剪力強度（鋼材／雙向剪破／剪力撬破）',
      codeRef: '混凝土結構設計規範 §17.7.1～§17.7.3 / 表17.7.2.5.1',
      formula: 'Vsa=(0.6或1.0)·Ase,V·futa×(0.80 無收縮水泥層 §17.7.1.2.1)；Vcbg=(AVc/AVco)·ψec,V·ψed,V·ψc,V·ψh,V·Vb；Vcpg=kcp·Ncpg',
      substitution: `${
        res.shearTransferMode === 'anchor_only'
          ? `總剪力 Vu=${formatForce(res.vuResultantKN, unit)} 直接由 ${res.totalAnchorCount} 支錨栓承受（不計底板摩擦），單栓 Vua,i=${formatForce(res.perAnchorShearKN, unit)}`
          : `總剪力 Vu=${formatForce(res.vuResultantKN, unit)}，扣除底板摩擦 ${formatForce(res.frictionShearCapKN, unit)} (μ=${res.effectiveMu.toFixed(2)}) 後剩餘 ${formatForce(res.residualShearKN, unit)}`
      }；鋼材單栓 φVsa=${formatForce(ch17.phiVsaSingleKN, unit)} (φ=${ch17.phiSteelShear.toFixed(2)}, 無收縮水泥層 tg=${groutMm}mm 折減=${ch17.groutShearFactor.toFixed(2)})；雙向剪破 φVcbg,X=${formatForce(ch17.phiVcbgXKN, unit, 0)}, φVcbg,Y=${formatForce(ch17.phiVcbgYKN, unit, 0)} (ψc,V=${ch17.psiCV.toFixed(1)}, ψh,V=${ch17.psiHV.toFixed(2)})；撬破 φVcpg=${formatForce(ch17.phiVcpgKN, unit, 0)} (kcp=${ch17.kcp.toFixed(1)})`,
      result: ch17.shearLugApplicable
        ? `配置剪力榫 (§17.11)：承壓 φVbrg,sl=${formatForce(ch17.phiVbrgSlKN, unit, 0)} · 剪破 φVcb,sl=${formatForce(ch17.phiVcbSlKN, unit, 0)} (D/C = ${ch17.shearLugRatio.toFixed(3)})`
        : `剪力控制模式：${ch17.governingShearMode} · RV = ${ch17.governingShearRatio.toFixed(3)} ${ch17.governingShearRatio <= 1.0 ? '≤ 1.00 (PASS)' : '> 1.00 (NG)'}`,
      pass: ch17.shearLugApplicable
        ? ch17.shearLugRatio <= 1.0 && ch17.shearLugGeomOk
        : ch17.governingShearRatio <= 1.0,
    },
    {
      step: 'Step 5',
      title: '混凝土規範 §17.8 拉剪互制、§17.9 避免劈裂幾何與 §17.3 適用限制',
      codeRef: '混凝土結構設計規範 §17.3 / §17.8 / §17.9 (表17.9.2a/b)',
      formula: 'RN≤0.2 或 RV≤0.2 互制免計 (§17.8.2)；否則 RN + RV ≤ 1.2 (§17.8.3)；s ≥ s_min, ca ≥ ca_min, ha ≥ ha_min',
      substitution: `RN=${ch17.governingTensionRatio.toFixed(3)}, RV=${ch17.governingShearRatio.toFixed(3)} ⇒ RN+RV=${ch17.interactionSum.toFixed(3)}；最小間距 s=${res.totalAnchorCount > 1 ? ch17.minSpacingMm.toFixed(0) : '—'} (≥${ch17.minSpacingReqMm.toFixed(0)}) mm，最小基座邊距 ca=${ch17.caMinMm.toFixed(0)} (≥${ch17.minEdgeReqMm.toFixed(0)}) mm，基座厚 ha=${ch17.pedestalHeightMm} (≥${ch17.minThicknessReqMm.toFixed(0)}) mm`,
      result: `互制 D/C = ${ch17.interactionRatio.toFixed(3)} (${ch17.interactionPass ? 'PASS' : 'NG'}) · 幾何與限制：${ch17.geometryPass && ch17.designLimitsPass ? 'PASS' : 'NG'}`,
      pass: ch17.interactionPass && ch17.geometryPass && ch17.designLimitsPass,
    },
    {
      step: 'Step 6',
      title: '鋼構規範 §10.10 應力錐／韌性檢核、表 10.3-3 合應力與耐震要求',
      codeRef: '台灣鋼構 LRFD §10.10.2 / 表10.3-3 / 混凝土 §17.10',
      formula: '鋼構應力錐 φRn=0.75·(1.06√fc\')·Ap,eff ≥ Fu·At；表10.3-3 Ft\'=1.3Fnt−R·fv ≤ Fnt；§17.10.5.3(a) 鋼材先降伏',
      substitution: `§10.10 應力錐 φRn=${formatForce(res.concreteBreakoutCapKN, unit)} vs 韌性門檻 Fu·At=${formatForce(res.anchorSteelFuAtTotalKN, unit)}；表10.3-3 鋼材合應力比=${res.steelInteractionRatio.toFixed(3)}，應力錐互制=${res.concreteInteractionRatio.toFixed(3)}${ch17.seismicDesign ? `；${ch17.seismicDuctilityNote}` : ''}`,
      result: `§10.10 韌性 ${res.ductilityCheckOk ? 'PASS' : 'NG'} · 合應力 D/C = ${res.anchorInteractionRatio.toFixed(3)} · 總合判定 ${res.overallPass ? 'PASS' : 'NG'}`,
      pass: res.anchorInteractionRatio <= 1.0 && ch17.seismicDuctilityOk,
    },
  ];
  return steps;
}

// ============================================================================
// 5～8. 台灣 LRFD 4 大專項分頁詳細計算過程
// ============================================================================
export function buildCompositeCalcSteps(
  input: TwCompositeInput,
  res: TwCompositeResult,
  unit: SteelUnitSystem
): CalcStepItem[] {
  if (input.mode === 'beam') {
    return [
      {
        step: 'Step 1',
        title: '有效翼板寬度與單支剪力釘強度',
        codeRef: '台灣 LRFD §9.4.1 / §9.6.3',
        formula: 'beff = min(L/4, s)；Qn = min(0.5·Asc·√(fc\'·Ec), Fu·Asc)',
        substitution: `L = ${input.lengthM} m, s = ${input.beamSpacingM} m, fc' = ${formatStress(input.fcMpa, 0)}, 剪力釘 φ${input.studDiaMm} × ${input.studCountHalfSpan} 支/半跨`,
        result: `beff = ${(res.beffMm ?? 0).toFixed(0)} mm；單支 Qn = ${formatForce(res.qnPerStudKN ?? 0, unit)}；合成度 = ${((res.compositeDegree ?? 0) * 100).toFixed(1)}%`,
      },
      {
        step: 'Step 2',
        title: '合成梁塑性正彎矩設計強度',
        codeRef: '台灣 LRFD §9.4.2 (φb=0.85)',
        formula: 'C = min(0.85·fc\'·beff·tc,eff , Fy·As , ΣQn)；a = C/(0.85·fc\'·beff)；φbMn = 0.85·Mn',
        substitution: `需求 Mu = ${formatMoment(input.muKNm, unit)} vs 設計強度 φbMn = ${formatMoment(res.phiMnKNm ?? 0, unit)}`,
        result: `抗彎 D/C = ${(res.beamFlexRatio ?? 0).toFixed(3)} ${res.overallPass ? '≤ 1.00 (PASS)' : '(NG)'}`,
        pass: res.overallPass,
      },
    ];
  }
  const isCft = input.mode === 'cft';
  return [
    {
      step: 'Step 1',
      title: '等效合成斷面修正材料參數 Fmy 與 Em',
      codeRef: '台灣 LRFD §9.3.1 式 (9.3-2/3)',
      formula: `Fmy = Fy + c1·Fyr·(Ar/As) + c2·fc'·(Ac/As)；Em = E + c3·Ec·(Ac/As)（${isCft ? 'CFT: c1=1.0, c2=0.85, c3=0.4' : 'SRC: c1=0.7, c2=0.6, c3=0.2'}）`,
      substitution: `斷面 ${res.sectionName} (${res.materialName}), fc' = ${formatStress(input.fcMpa, 0)}, As/Ag = ${(res.steelRatioPct ?? 0).toFixed(2)}%`,
      result: `Fmy = ${formatStress(res.fmyMpa ?? 0, 0)}；Em = ${formatModulus(res.emMpa ?? 0, 0)}`,
      pass: (res.steelRatioPct ?? 0) >= 4.0,
    },
    {
      step: 'Step 2',
      title: '合成柱軸壓強度檢核',
      codeRef: '台灣 LRFD §9.3.1 / §6.2 (φc=0.85)',
      formula: 'λc = (KL/πrm)√(Fmy/Em)；φcPn = 0.85·As·Fcr',
      substitution: `K = ${input.colK}, L = ${input.lengthM} m ⇒ λc = ${(res.lambdaC ?? 0).toFixed(3)}；Pu = ${formatForce(input.puKN, unit)} vs φcPn = ${formatForce(res.phiPnKN ?? 0, unit)}`,
      result: `軸壓 D/C = ${(res.colAxialRatio ?? 0).toFixed(3)} ${res.overallPass ? '(PASS)' : '(NG)'}`,
      pass: res.overallPass,
    },
  ];
}

export function buildConcentratedCalcSteps(
  input: TwConcentratedForceInput,
  res: TwConcentratedForceResult,
  unit: SteelUnitSystem
): CalcStepItem[] {
  return res.checks.map((chk, idx) => ({
    step: `Step ${idx + 1}`,
    title: chk.title,
    codeRef: chk.codeRef,
    formula:
      chk.id === 'cf-flb'
        ? 'φRn = 0.90 × 6.25·tf²·Fyf（距端 ≤ 10tf 折減 50%）'
        : chk.id === 'cf-wly'
          ? input.location === 'end'
            ? 'φRn = 1.00 × (2.5k + N)·Fyw·tw'
            : 'φRn = 1.00 × (5k + N)·Fyw·tw'
          : chk.id === 'cf-wc'
            ? 'φRn = 0.75 × (36 或 18)·tw²·[1 + 3(N/d)(tw/tf)^1.5]·√(Fyw·tf/tw)'
            : 'φRn = 0.90 × (1100·tw³·√Fyw / h)（式 11.2-9，距端 < 0.5d 折減 50%）',
    substitution: `需求 Ru = ${formatForce(input.ruKN, unit)}, 支承長 N = ${input.bearingLengthMm} mm${chk.note ? `（${chk.note}）` : ''} ⇒ 設計強度 ${chk.capacity}`,
    result: `D/C = ${chk.ratio.toFixed(3)} ${chk.pass ? '≤ 1.00 (PASS)' : '> 1.00（須設橫向加勁板）'}`,
    pass: chk.pass,
  }));
}

export function buildLoadCombServiceCalcSteps(
  input: TwLoadCombServiceInput,
  res: TwLoadCombServiceResult,
  unit: SteelUnitSystem
): CalcStepItem[] {
  const wDStr = formatDistLoad(input.wDeadKNPerM, 2);
  const wLStr = formatDistLoad(input.wLiveKNPerM, 2);
  return [
    {
      step: 'Step 1',
      title: '第二章 LRFD 載重組合包絡',
      codeRef: '台灣 LRFD §2.2 式 (2.2-1)～(2.2-6)',
      formula: '1.4D | 1.2D+1.6L | 1.2D+(0.5或1.0)L±1.6W | 1.2D+(0.5或1.0)L±E | 0.9D±E | 0.9D±1.6W',
      substitution: `D=${input.deadLoad}, L=${input.liveLoad}, W=${input.windLoad}, E=${input.seismicLoad}（活載係數 ${input.highLiveLoadFactor ? '1.0' : '0.5'}）`,
      result: `最大正值：${res.maxGoverning.eqRef} = ${res.maxGoverning.value.toFixed(2)}；最小／反向：${res.minGoverning.eqRef} = ${res.minGoverning.value.toFixed(2)}`,
    },
    {
      step: 'Step 2',
      title: '簡支梁撓度與基本自然頻率使用性檢核',
      codeRef: '台灣 LRFD 第11章 使用性',
      formula: 'Δ = 5·w·L⁴ / (384·E·Ix)；fn ≈ 0.18 / √Δ(D+0.25L, m) ≥ 4.0 Hz',
      substitution: `L = ${input.spanM} m, wD = ${wDStr}, wL = ${wLStr} ⇒ ΔL = ${res.deltaLiveMm.toFixed(2)} mm (限 ${res.deltaLiveLimitMm.toFixed(2)} mm), Δ(D+L) = ${res.deltaTotalMm.toFixed(2)} mm (限 ${res.deltaTotalLimitMm.toFixed(2)} mm)`,
      result: `基本自然頻率 fn = ${res.naturalFreqHz.toFixed(2)} Hz · 使用性總評：${res.servicePass ? 'PASS' : 'NG'}`,
      pass: res.servicePass,
    },
  ];
}

export function buildConnDetailCalcSteps(
  input: TwConnDetailInput,
  res: TwConnDetailResult,
  unit: SteelUnitSystem
): CalcStepItem[] {
  return res.checks.map((chk, idx) => ({
    step: `Step ${idx + 1}`,
    title: chk.title,
    codeRef: chk.codeRef,
    formula:
      input.mode === 'prying'
        ? chk.id === 'prying-bolt'
          ? 'T + Q ≤ φRn = 0.75·Fnt·Ab；Q = T·[δ·α\'·ρ/(1 + δ·α\')]'
          : 'tc = √(4·φRn·b\'/(0.90·p·Fu))'
        : chk.id === 'pin-tens'
          ? 'φtPn = 0.75 × 2·t·beff·Fu；beff = min(2t + 1.6cm, 邊距)'
          : chk.id === 'pin-shear'
            ? 'φsfPn = 0.75 × 0.6·Asf·Fu；Asf = 2t(a + d/2)'
            : chk.id === 'pin-bearing'
              ? 'φRn = 0.75 × 1.8·Fy·d·t'
              : 'φtPn = 0.90 × Fy·w·t',
    substitution: `需求 ${chk.demand} vs 容量 ${chk.capacity}${chk.note ? `（${chk.note}）` : ''}`,
    result: `D/C = ${chk.ratio.toFixed(3)} ${chk.pass ? '≤ 1.00 (PASS)' : '> 1.00 (NG)'}`,
    pass: chk.pass,
  }));
}
