import React, { useState } from 'react';
import { ChevronDown, ChevronUp, FileSpreadsheet } from 'lucide-react';
import { formatForce, formatMoment, KN_PER_TF } from '../engine/steelDesignEngine';
import type {
  SteelBasePlateInput,
  SteelBasePlateResult,
  SteelConnectionInput,
  SteelConnectionResult,
  SteelDesignCode,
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

export interface CalcStepItem {
  step: string;
  title: string;
  codeRef: string;
  formula: string;
  substitution: string;
  result: string;
  pass?: boolean;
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
  const { section: sec, material: mat, designCode, designMethod } = res;
  const isTwLrfd = designCode === 'TW_STEEL' && designMethod === 'LRFD';
  const isTension = input.puKN < 0;
  const fyTf = mat.fyMpa / (KN_PER_TF * 10);
  const lambdaC = Math.sqrt(mat.fyMpa / Math.max(Math.min(res.feX, res.feY, res.feZ), 1e-6));
  const mrx = res.muxAmplifiedKNm ?? Math.abs(input.muxKNm);
  const mry = res.muyAmplifiedKNm ?? Math.abs(input.muyKNm);

  const steps: CalcStepItem[] = [
    {
      step: 'Step 1',
      title: '斷面幾何性質與材料基本參數',
      codeRef: isTwLrfd ? '台灣 LRFD 第三章 / §4.1' : `${designCode} ${designMethod}`,
      formula: 'Ag, Ix, Iy, Sx, Zx, rx = √(Ix/Ag), ry = √(Iy/Ag), J, Cw',
      substitution: `${sec.name} (${mat.id}): Fy = ${mat.fyMpa} MPa (${fyTf.toFixed(2)} tf/cm²), Fu = ${mat.fuMpa} MPa, E = ${mat.eMpa} MPa | Ag = ${(sec.areaMm2 / 100).toFixed(2)} cm², Ix = ${(sec.ixMm4 / 1e4).toFixed(0)} cm⁴, Iy = ${(sec.iyMm4 / 1e4).toFixed(0)} cm⁴, Zx = ${(sec.zxMm3 / 1e3).toFixed(0)} cm³, rx = ${(sec.rxMm / 10).toFixed(2)} cm, ry = ${(sec.ryMm / 10).toFixed(2)} cm`,
      result: `單位重 = ${sec.weightKgPerM.toFixed(1)} kg/m, J = ${(sec.jMm4 / 1e4).toFixed(1)} cm⁴`,
    },
    {
      step: 'Step 2',
      title: '斷面肢材寬厚比分類',
      codeRef: isTwLrfd ? '台灣 LRFD 表 4.5-1' : 'AISC Table B4.1b',
      formula: '翼板 λf ≤ λpf (結實) ≤ λrf (半結實)；腹板 λw ≤ λpw ≤ λrw',
      substitution: `翼板 λf = ${sec.flangeSlenderness.toFixed(2)} (λp = ${res.flangeLambdaP.toFixed(2)}, λr = ${res.flangeLambdaR.toFixed(2)})；腹板 λw = ${sec.webSlenderness.toFixed(2)} (λp = ${res.webLambdaP.toFixed(2)}, λr = ${res.webLambdaR.toFixed(2)})`,
      result: `翼板分類：${res.flangeClass}；腹板分類：${res.webClass}${res.seismicLimitFlange ? `；耐震寬厚比檢核：${res.seismicDuctilityOk ? '符合' : '不符合'}` : ''}`,
      pass: res.seismicDuctilityOk,
    },
    {
      step: 'Step 3',
      title: isTension ? '軸向抗拉強度計算' : `軸向抗壓挫屈強度計算（${res.governingBucklingMode}）`,
      codeRef: isTwLrfd
        ? isTension
          ? '台灣 LRFD §5.2 式 (5.2-1/2)'
          : sec.category === 'BOX'
            ? '台灣 LRFD §6.6 式 (6.6-1～3)'
            : '台灣 LRFD §6.2 式 (6.2-1～4)'
        : isTension
          ? 'AISC D2'
          : 'AISC E3/E4',
      formula: isTension
        ? 'φtPn = min(0.90·Fy·Ag , 0.75·Fu·Ae), Ae = U·An'
        : isTwLrfd && sec.category === 'BOX'
          ? 'λc = (KL/πr)√(Fy/E)；λc≤1.5 ⇒ Fcr = (0.211λc³ − 0.57λc² − 0.06λc + 1)Fy；λc>1.5 ⇒ Fcr = (0.764/λc²)Fy；φc = 0.85'
          : 'λc = √(Fy/Fe)；λc≤1.5 ⇒ Fcr = exp(−0.419λc²)Fy；λc>1.5 ⇒ Fcr = (0.877/λc²)Fy；φcPn = φc·Fcr·Ae',
      substitution: isTension
        ? `Pu = ${formatForce(Math.abs(input.puKN), unit)}, Ag = ${(sec.areaMm2 / 100).toFixed(2)} cm², An/Ag = ${(input.netAreaRatio ?? 1).toFixed(2)}, U = ${(input.shearLagU ?? 1).toFixed(2)}`
        : `KL/rx = ${res.klRx.toFixed(1)} (Fex = ${res.feX.toFixed(1)} MPa), KL/ry = ${res.klRy.toFixed(1)} (Fey = ${res.feY.toFixed(1)} MPa) ⇒ λc = ${lambdaC.toFixed(3)}, Fcr = ${res.fcrMpa.toFixed(1)} MPa, Pn = ${formatForce(res.pnKN, unit)}`,
      result: `設計強度 Pc = ${formatForce(res.pcKN, unit)}，軸力比 Pr/Pc = ${res.axialRatio.toFixed(3)}`,
      pass: res.axialRatio <= 1.0,
    },
    {
      step: 'Step 4',
      title: `強軸抗彎與側向扭轉挫屈 LTB（${res.ltbZone}）及弱軸抗彎`,
      codeRef: isTwLrfd ? '台灣 LRFD §7.2.2～§7.2.6' : 'AISC Ch. F',
      formula: 'Mp = Fy·Zx；Lb ≤ Lp ⇒ Mn = Mp；Lp < Lb ≤ Lr ⇒ Mn = Cb[Mp − (Mp − Mr)(Lb−Lp)/(Lr−Lp)] ≤ Mp；φb = 0.90',
      substitution: `Mp = ${formatMoment(res.mpXKNm, unit)}, Lp = ${res.lpM.toFixed(2)} m, Lr = ${res.lrM.toFixed(2)} m${res.lpdM !== undefined ? `, Lpd = ${res.lpdM.toFixed(2)} m` : ''}, Lb = ${input.lbM.toFixed(2)} m, Cb = ${(res.effectiveCb ?? input.cb).toFixed(2)} ⇒ Mn,LTB = ${formatMoment(res.mnLtbKNm, unit)}, Mn,FLB = ${formatMoment(res.mnFlbKNm, unit)}`,
      result: `強軸 Mcx = ${formatMoment(res.mcxKNm, unit)} (Mrx/Mcx = ${res.flexXRatio.toFixed(3)})；弱軸 Mcy = ${formatMoment(res.mcyKNm, unit)} (Mry/Mcy = ${res.flexYRatio.toFixed(3)})`,
      pass: res.flexXRatio <= 1.0 && res.flexYRatio <= 1.0,
    },
    {
      step: 'Step 5',
      title: '腹板強軸與弱軸抗剪強度',
      codeRef: isTwLrfd ? '台灣 LRFD §7.3.2 / §7.4' : 'AISC Ch. G2',
      formula: 'Vn = 0.6·Fyw·Aw·Cv1（或彈性挫屈 1860·kv·Aw/(h/tw)²）；φv = 0.90',
      substitution: `h/tw = ${sec.webSlenderness.toFixed(1)}, kv = ${(res.webKv ?? 5.0).toFixed(2)}, Cv1 = ${res.cv1.toFixed(3)}, Vnx = ${formatForce(res.vnxKN, unit)}${res.stiffenerReqIcm4 !== undefined ? `, 加勁板需求 Ist ≥ ${res.stiffenerReqIcm4.toFixed(1)} cm⁴` : ''}`,
      result: `Vcx = ${formatForce(res.vcxKN, unit)} (Vux/Vcx = ${res.shearXRatio.toFixed(3)})；Vcy = ${formatForce(res.vcyKN, unit)} (Vuy/Vcy = ${res.shearYRatio.toFixed(3)})`,
      pass: res.shearXRatio <= 1.0 && res.shearYRatio <= 1.0,
    },
    {
      step: 'Step 6',
      title: '雙軸壓彎互制比 (PMM) 綜合檢核',
      codeRef: isTwLrfd
        ? res.pmmFormula === 'H1-1a'
          ? '台灣 LRFD §8.2 式 (8.2-1a)'
          : '台灣 LRFD §8.2 式 (8.2-1b)'
        : `AISC 360 ${res.pmmFormula}`,
      formula:
        res.pmmFormula === 'H1-1a'
          ? 'Pr/Pc + (8/9)·(Mrx/Mcx + Mry/Mcy) ≤ 1.0'
          : 'Pr/(2Pc) + (Mrx/Mcx + Mry/Mcy) ≤ 1.0',
      substitution:
        (res.b1x !== undefined
          ? `二階放大：B1x = ${res.b1x.toFixed(2)}, B1y = ${res.b1y?.toFixed(2)}, B2 = ${(input.b2Factor ?? 1).toFixed(2)} ⇒ Mrx = ${formatMoment(mrx, unit)}, Mry = ${formatMoment(mry, unit)} | `
          : '') +
        (res.pmmFormula === 'H1-1a'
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
  unit: SteelUnitSystem,
  code: SteelDesignCode
): CalcStepItem[] {
  const isTw = code === 'TW_STEEL';
  return [
    {
      step: 'Step 1',
      title: 'RBS 削骨幾何尺寸與塑鉸斷面模數 ZRBS',
      codeRef: isTw ? '台灣鋼構規範 §13.4.5' : 'AISC 358 §5.3.1',
      formula: 'sh = a + b/2；ZRBS = Zx − 2·c·tf·(d − tf)；R = (4c² + b²)/(8c)',
      substitution: `梁 ${res.beamSection.name}: a=${input.rbsAMm}mm, b=${input.rbsBMm}mm, c=${input.rbsCMm}mm ⇒ sh = ${res.shMm.toFixed(1)} mm, Lh = ${res.lhM.toFixed(2)} m, R = ${res.cutRadiusMm.toFixed(1)} mm`,
      result: `ZRBS = ${(res.zRbsMm3 / 1e3).toFixed(0)} cm³（原 Zx = ${(res.beamSection.zxMm3 / 1e3).toFixed(0)} cm³）`,
      pass: res.geomOk,
    },
    {
      step: 'Step 2',
      title: '塑鉸預期彎矩 Mpr、剪力 VRBS 與柱面彎矩 Mf',
      codeRef: isTw ? '台灣鋼構規範 §13.4.5' : 'AISC 358 §5.8',
      formula: 'Cpr = min((Fy+Fu)/(2Fy), 1.2)；Mpr = Cpr·Ry·Fy·ZRBS；VRBS = 2Mpr/Lh + Vg；Mf = Mpr + VRBS·sh',
      substitution: `Cpr = ${res.cpr.toFixed(3)}, Ry = ${res.beamMaterial.ry}, Fy = ${res.beamMaterial.fyMpa} MPa ⇒ Mpr = ${formatMoment(res.mprKNm, unit)}, VRBS = ${formatForce(res.vRbsKN, unit)}`,
      result: `柱面彎矩 Mf = ${formatMoment(res.mfKNm, unit)} vs φdMpe = ${formatMoment(res.mpeBeamKNm, unit)}（比值 ${res.columnFaceRatio.toFixed(3)}）`,
      pass: res.columnFaceRatio <= 1.0,
    },
    {
      step: 'Step 3',
      title: '強柱弱梁檢核 (SCWB)',
      codeRef: isTw ? '台灣鋼構規範 §13.4.3' : 'AISC 341 E3.4a',
      formula: 'ΣM*pc / ΣM*pb = ΣZc(Fyc − Puc/Ag) / Σ(Mpr + VRBS·(sh + dc/2)) ≥ 1.0',
      substitution: `柱 ${res.colSection.name} (${input.jointSide === 'interior' ? '雙側內柱' : '單側外柱'}): ΣM*pc = ${formatMoment(res.sumMpcKNm, unit)}, ΣM*pb = ${formatMoment(res.sumMpbKNm, unit)}`,
      result: `ΣM*pc / ΣM*pb = ${res.scwbRatio.toFixed(3)} ${res.scwbOk ? '≥ 1.00 (PASS)' : '< 1.00 (NG)'}`,
      pass: res.scwbOk,
    },
    {
      step: 'Step 4',
      title: '柱腹板接頭區剪力 (Panel Zone) 與梁腹板抗剪接合',
      codeRef: isTw ? '台灣 LRFD §11.1.7 / §10.2.4 (φv=0.90)' : 'AISC 360 J10.6 / 341 E3.6e',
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
  unit: SteelUnitSystem,
  code: SteelDesignCode
): CalcStepItem[] {
  const isTw = code === 'TW_STEEL';
  return [
    {
      step: 'Step 1',
      title: '單支高強度螺栓強度（剪力／孔壁承壓／摩阻防滑／抗拉）',
      codeRef: isTw ? '台灣 LRFD §10.3.1 / §10.3.6 / §10.3.9' : 'AISC J3.6 / J3.8 / J3.10',
      formula: 'φRnv = φ·Fnv·Ab·Ns；φRnb = φ·min(1.2lc·t·Fu, 2.4db·t·Fu)；φRns = μ·Du·hf·Tb·Ns',
      substitution: `${res.totalBolts}-M${input.boltDiaMm} ${res.boltGrade.id} (Ab = ${res.abMm2.toFixed(0)} mm²): φRnv = ${formatForce(res.phiRnShearKN, unit)}, φRnb = ${formatForce(res.phiRnBearingKN, unit)}${input.checkSlipCritical ? `, φRns = ${formatForce(res.phiRnSlipKN, unit)}` : ''}, φRnt = ${formatForce(res.phiRnTensionKN, unit)}`,
      result: `單栓有效承載 φRn,eff = ${formatForce(res.phiRnBoltEffKN, unit)}`,
    },
    {
      step: 'Step 2',
      title: '偏心螺栓群彈性向量疊加與拉剪互制',
      codeRef: isTw ? '台灣 LRFD §10.3.4 (表10.3-3)' : 'AISC J3.7',
      formula: 'CG = (x̄, ȳ), Σr² = Σ(dx² + dy²)；Rmax = √[(Vu/n + M·dx/Σr²)² + (M·dy/Σr²)²]',
      substitution: `CG = (${res.centroidXMm.toFixed(1)}, ${res.centroidYMm.toFixed(1)}) mm, Σr² = ${(res.sumR2Mm2 / 100).toFixed(1)} cm², Vu = ${formatForce(input.vuKN, unit)}, Nu = ${formatForce(input.nuKN, unit)}, ex = ${input.eccentricityMm} mm ⇒ 最不利單栓 Rmax = ${formatForce(res.maxBoltShearKN, unit)}, T = ${formatForce(res.perBoltTensionKN, unit)}`,
      result: `螺栓群互制比 = ${res.boltInteractionRatio.toFixed(3)} ${res.boltInteractionRatio <= 1.0 ? '≤ 1.00' : '> 1.00'}`,
      pass: res.boltInteractionRatio <= 1.0,
    },
    {
      step: 'Step 3',
      title: '接合板剪力降伏、淨斷面斷裂與塊狀剪力撕裂',
      codeRef: isTw ? '台灣 LRFD §10.5.2 / §10.4 (式10.4-3/4)' : 'AISC J4.2 / J4.3',
      formula: 'φRn,gross = φ·0.6FyAgv；φRn,net = 0.75·0.6FuAnv；Block Shear 依式 (10.4-3)/(10.4-4)',
      substitution: `板厚 t = ${input.plateThicknessMm} mm (${res.plateMaterial.id}), 板高 = ${res.plateHeightMm} mm ⇒ 全斷面 = ${formatForce(res.plateGrossShearCapKN, unit)}, 淨斷面 = ${formatForce(res.plateNetShearCapKN, unit)}, 塊狀撕裂 = ${formatForce(res.blockShearCapKN, unit)}`,
      result: `控制承載力 = ${formatForce(Math.min(res.plateGrossShearCapKN, res.plateNetShearCapKN, res.blockShearCapKN), unit)} vs Vu = ${formatForce(input.vuKN, unit)}`,
      pass: input.vuKN <= Math.min(res.plateGrossShearCapKN, res.plateNetShearCapKN, res.blockShearCapKN),
    },
    {
      step: 'Step 4',
      title: '填角焊道與母材剪力面強度',
      codeRef: isTw ? '台灣 LRFD §10.2.4 (表10.2-5)' : 'AISC J2.4',
      formula: 'te = 0.7071·w；φRw = min(0.75·0.6FEXX·te·Lw·nsides , φBM·0.6Fy·tp·Lw)',
      substitution: `${res.weldElectrode.id} (FEXX=${res.weldElectrode.fexxMpa} MPa), w=${input.weldLegMm}mm (te=${res.weldEffectiveThroatMm.toFixed(2)}mm), L=${input.weldLengthMm}mm × ${input.weldSides}面 ⇒ 含偏心等效需求 = ${formatForce(res.weldDemandKN, unit)}`,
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
  unit: SteelUnitSystem,
  code: SteelDesignCode
): CalcStepItem[] {
  const isTw = code === 'TW_STEEL';
  return [
    {
      step: 'Step 1',
      title: `混凝土支承承壓強度與偏心判別（${res.caseLabel}）`,
      codeRef: isTw ? '台灣 LRFD §10.9 (φc=0.60)' : 'AISC J8 / DG1',
      formula: 'fp,max = φc·0.85·fc\'·√(A2/A1) (√(A2/A1)≤2.0)；e = Mu/Pu vs e_crit = N/2 − Pu/(2·fp,max·B)',
      substitution: `A1 = ${input.plateNMm}×${input.plateBMm} mm², √(A2/A1) = ${res.sqrtA2A1.toFixed(2)}, fc' = ${input.concreteFcMpa} MPa ⇒ fp,max = ${res.fpMaxMpa.toFixed(2)} MPa；e = ${res.eccentricityMm.toFixed(1)} mm vs e_crit = ${res.eCritMm.toFixed(1)} mm`,
      result: `受壓長 Y = ${res.bearingLengthYMm.toFixed(0)} mm, fp = ${res.bearingStressMpa.toFixed(2)} MPa (D/C = ${res.bearingRatio.toFixed(3)}), 錨栓總拉力 Tu = ${formatForce(res.tensionForceTuKN, unit)}`,
      pass: res.bearingRatio <= 1.0,
    },
    {
      step: 'Step 2',
      title: '柱底板懸臂長度與需求板厚',
      codeRef: isTw ? '台灣 LRFD §10.9 / AISC DG1' : 'AISC DG1 §3.1/§3.3',
      formula: 'm = (N − 0.95d)/2, n = (B − 0.8bf)/2；tp,req = max(√(4Mpl,comp/(φbFy)), √(4Mpl,tens/(φbFy)))',
      substitution: `m = ${res.mMm.toFixed(1)} mm, n = ${res.nMm.toFixed(1)} mm, λn' = ${res.lambdaNPrimeMm.toFixed(1)} mm ⇒ 壓側需求 ${res.tpCompReqMm.toFixed(1)} mm, 拉側需求 ${res.tpTensReqMm.toFixed(1)} mm`,
      result: `需求板厚 tp,req = ${res.tpReqMm.toFixed(1)} mm vs 配置 tp = ${input.plateThicknessMm} mm (D/C = ${res.plateThicknessRatio.toFixed(3)})`,
      pass: res.plateThicknessRatio <= 1.0,
    },
    {
      step: 'Step 3',
      title: '受拉錨栓抗拉、錐體拉拔與基底摩擦抗剪',
      codeRef: isTw ? '台灣 LRFD §10.10.2 / 表10.3-2 / 混凝土 Ch.17' : 'AISC J3.6 / ACI 318 Ch.17',
      formula: 'φNs = 0.75·0.75Fu·Ab·nt；φVf = 0.75·μ·Pu；拉剪互制 (Tu/φNt)^(5/3) + (Vu,res/φVn)^(5/3) ≤ 1.0',
      substitution: `受拉錨栓 ${res.tensionAnchorCount}-M${input.anchorDiaMm} (${res.anchorGrade.id}): 鋼材 ${formatForce(res.anchorTensCapTotalKN, unit)} / 錐體 ${formatForce(res.concreteBreakoutCapKN, unit)}；底板摩擦 ${formatForce(res.frictionShearCapKN, unit)} / 錨栓群剪力 ${formatForce(res.anchorShearCapTotalKN, unit)}`,
      result: `抗拉 D/C = ${res.anchorTensRatio.toFixed(3)} · 剪力 D/C = ${res.shearRatio.toFixed(3)} · 拉剪互制 = ${res.anchorInteractionRatio.toFixed(3)}`,
      pass: res.anchorTensRatio <= 1.0 && res.shearRatio <= 1.0 && res.anchorInteractionRatio <= 1.0,
    },
  ];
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
        substitution: `L = ${input.lengthM} m, s = ${input.beamSpacingM} m, fc' = ${input.fcMpa} MPa, 剪力釘 φ${input.studDiaMm} × ${input.studCountHalfSpan} 支/半跨`,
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
      substitution: `斷面 ${res.sectionName} (${res.materialName}), fc' = ${input.fcMpa} MPa, As/Ag = ${(res.steelRatioPct ?? 0).toFixed(2)}%`,
      result: `Fmy = ${(res.fmyMpa ?? 0).toFixed(1)} MPa；Em = ${((res.emMpa ?? 0) / 1000).toFixed(1)} GPa`,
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
  const wUnit = unit === 'tf-m' ? 'tf/m' : 'kN/m';
  const wD = unit === 'tf-m' ? (input.wDeadKNPerM / KN_PER_TF).toFixed(2) : input.wDeadKNPerM;
  const wL = unit === 'tf-m' ? (input.wLiveKNPerM / KN_PER_TF).toFixed(2) : input.wLiveKNPerM;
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
      substitution: `L = ${input.spanM} m, wD = ${wD} ${wUnit}, wL = ${wL} ${wUnit} ⇒ ΔL = ${res.deltaLiveMm.toFixed(2)} mm (限 ${res.deltaLiveLimitMm.toFixed(2)} mm), Δ(D+L) = ${res.deltaTotalMm.toFixed(2)} mm (限 ${res.deltaTotalLimitMm.toFixed(2)} mm)`,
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
