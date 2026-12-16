import {
  computeSectionProperties,
  getSteelMaterial,
  getSteelSectionItem,
} from '../data/steelCatalog';
import { formatForce, formatModulus, formatMoment, formatStress, KN_PER_TF } from './steelDesignEngine';
import type { SteelCheckItem, SteelUnitSystem } from '../types/steel';

const MPA_PER_TF_CM2 = KN_PER_TF * 10; // 98.0665 MPa = 1 tf/cm²

// ============================================================================
// 1. 台灣 LRFD 第九章：合成構材設計（合成梁 / CFT 鋼管混凝土柱 / SRC 包覆柱）
// ============================================================================

export interface TwCompositeInput {
  mode: 'beam' | 'cft' | 'src';
  sectionId: string;
  materialId: string;
  /** 混凝土抗壓強度 fc' (MPa) */
  fcMpa: number;
  /** 跨度或柱無側撐長 L (m) */
  lengthM: number;
  // --- 合成梁參數 ---
  /** 梁中心間距 s (m) */
  beamSpacingM: number;
  /** 混凝土樓版總厚 tc (mm) */
  slabThicknessMm: number;
  /** 鋼承板肋高 hr (mm, 0=平版) */
  deckRibHeightMm: number;
  /** 剪力釘直徑 d_sc (mm, 常見 19mm) */
  studDiaMm: number;
  /** 剪力釘抗拉強度 Fu_sc (MPa, 常見 450 MPa) */
  studFuMpa: number;
  /** 半跨剪力釘總數 n_studs */
  studCountHalfSpan: number;
  /** 設計正彎矩 Mu (kN-m) */
  muKNm: number;
  // --- 合成柱參數 (CFT / SRC) ---
  /** 柱有效長度係數 K */
  colK: number;
  /** SRC 外包混凝土斷面寬度 B_c (mm) */
  srcWidthMm: number;
  /** SRC 外包混凝土斷面深度 H_c (mm) */
  srcDepthMm: number;
  /** SRC 縱向主筋總斷面積 Ar (cm²) */
  rebarAreaCm2: number;
  /** 縱向鋼筋降伏應力 Fyr (MPa) */
  rebarFyMpa: number;
  /** 設計軸壓力 Pu (kN) */
  puKN: number;
}

export interface TwCompositeResult {
  mode: TwCompositeInput['mode'];
  sectionName: string;
  materialName: string;
  // 合成梁結果
  beffMm?: number;
  qnPerStudKN?: number;
  compositeDegree?: number;
  phiMnKNm?: number;
  beamFlexRatio?: number;
  // 合成柱結果
  steelRatioPct?: number;
  fmyMpa?: number;
  emMpa?: number;
  lambdaC?: number;
  phiPnKN?: number;
  colAxialRatio?: number;
  governingRatio: number;
  overallPass: boolean;
  checks: SteelCheckItem[];
}

export function analyzeTwComposite(
  input: TwCompositeInput,
  unit: SteelUnitSystem
): TwCompositeResult {
  const sec = computeSectionProperties(getSteelSectionItem(input.sectionId));
  const mat = getSteelMaterial(input.materialId);
  const Fy = mat.fyMpa;
  const E = mat.eMpa;
  const fc = Math.max(input.fcMpa, 14);
  const Ec = 4700 * Math.sqrt(fc); // 常重混凝土彈性模數 (MPa)

  if (input.mode === 'beam') {
    // 台灣 LRFD §9.4.1 有效翼板寬度 beff = min(L/4, 梁間距)
    const beffMm = Math.min((input.lengthM * 1000) / 4, input.beamSpacingM * 1000);
    const tcEffMm = Math.max(input.slabThicknessMm - input.deckRibHeightMm, 40);
    const ccKN = (0.85 * fc * beffMm * tcEffMm) / 1000;
    const tsKN = (Fy * sec.areaMm2) / 1000;

    // 台灣 LRFD §9.6.3 剪力釘標稱剪力強度 Qn = min(0.5 Asc √(fc' Ec), Fu Asc)
    const ascMm2 = (Math.PI * input.studDiaMm * input.studDiaMm) / 4;
    const qnPerStudKN =
      Math.min(0.5 * ascMm2 * Math.sqrt(fc * Ec), input.studFuMpa * ascMm2) / 1000;
    const sumQnKN = qnPerStudKN * Math.max(input.studCountHalfSpan, 1);

    const fullCompForceKN = Math.min(ccKN, tsKN);
    const compForceKN = Math.min(fullCompForceKN, sumQnKN);
    const compositeDegree = fullCompForceKN > 0 ? Math.min(sumQnKN / fullCompForceKN, 1.0) : 0;

    // 塑性中性軸與標稱正彎矩 Mn (台灣 LRFD §9.4.2 圖 C9.4-1 精確塑性應力分佈, φb = 0.85)
    const aMm = Math.min((compForceKN * 1000) / Math.max(0.85 * fc * beffMm, 1), tcEffMm);
    const d1Mm = input.slabThicknessMm - aMm / 2; // 混凝土壓力中心至鋼梁上緣距離
    const d3Mm = sec.dMm / 2; // 鋼梁形心至鋼梁上緣距離
    let mnKNm: number;
    if (compForceKN >= tsKN - 1e-3) {
      // PNA 在混凝土樓版內
      mnKNm = (tsKN * (d3Mm + d1Mm)) / 1000;
    } else {
      // PNA 在鋼梁斷面內（依圖 C9.4-1：鋼梁受壓力 Cs = (Py - C)/2）
      const csN = ((tsKN - compForceKN) * 1000) / 2;
      const flangeCapN = Fy * sec.bfMm * sec.tfMm;
      let d2Mm: number; // 鋼梁受壓區合力中心至鋼梁上緣距離
      if (csN <= flangeCapN) {
        const ypMm = csN / Math.max(Fy * sec.bfMm, 1);
        d2Mm = ypMm / 2;
      } else {
        const webCompN = csN - flangeCapN;
        const yWebMm = webCompN / Math.max(Fy * sec.twMm, 1);
        d2Mm =
          (flangeCapN * (sec.tfMm / 2) + webCompN * (sec.tfMm + yWebMm / 2)) /
          Math.max(csN, 1);
      }
      // 對鋼梁拉力區形心取矩等效公式：Mn = C*(d1 + d3) + 2*Cs*(d3 - d2)
      mnKNm = (compForceKN * (d1Mm + d3Mm) + ((2 * csN) / 1000) * Math.max(d3Mm - d2Mm, 0)) / 1000;
    }
    const phiMnKNm = 0.85 * mnKNm;
    const mu = Math.abs(input.muKNm);
    const beamFlexRatio = phiMnKNm > 0 ? mu / phiMnKNm : 99;
    const studMinOk = compositeDegree >= 0.25;

    const checks: SteelCheckItem[] = [
      {
        id: 'comp-beam-flex',
        title: `合成梁正彎矩強度檢核 (${compositeDegree >= 0.999 ? '完全合成' : `部分合成 ${(compositeDegree * 100).toFixed(0)}%`})`,
        codeRef: '台灣 LRFD §9.4.2 (φb=0.85)',
        demand: `Mu = ${formatMoment(mu, unit)}`,
        capacity: `φbMn = ${formatMoment(phiMnKNm, unit)}`,
        ratio: beamFlexRatio,
        pass: beamFlexRatio <= 1.0,
        note: `有效翼寬 beff=${beffMm.toFixed(0)}mm, 壓力區塊 a=${aMm.toFixed(1)}mm, C=${formatForce(compForceKN, unit)}`,
      },
      {
        id: 'comp-beam-stud',
        title: `剪力釘承載力與合成度檢核 (${input.studCountHalfSpan}-φ${input.studDiaMm} / 半跨)`,
        codeRef: '台灣 LRFD §9.6.3',
        demand: `需求 Cfull = ${formatForce(fullCompForceKN, unit)}`,
        capacity: `ΣQn = ${formatForce(sumQnKN, unit)} (單支 ${formatForce(qnPerStudKN, unit)})`,
        ratio: fullCompForceKN > 0 ? Math.min(1 / Math.max(compositeDegree, 0.01), 4) : 1,
        pass: studMinOk,
        note: studMinOk
          ? `合成度 ${(compositeDegree * 100).toFixed(1)}%（建議 ≥ 25%）`
          : `合成度 ${(compositeDegree * 100).toFixed(1)}% 偏低，建議增加剪力釘數量`,
      },
    ];

    return {
      mode: input.mode,
      sectionName: sec.name,
      materialName: mat.id,
      beffMm,
      qnPerStudKN,
      compositeDegree,
      phiMnKNm,
      beamFlexRatio,
      governingRatio: beamFlexRatio,
      overallPass: beamFlexRatio <= 1.0 && studMinOk,
      checks,
    };
  }

  // --- CFT 鋼管混凝土柱 / SRC 混凝土包覆柱 (台灣 LRFD §9.3) ---
  const isCft = input.mode === 'cft';
  const asMm2 = sec.areaMm2;
  const arMm2 = isCft ? 0 : Math.max(input.rebarAreaCm2 * 100, 0);
  const agMm2 = isCft
    ? sec.dMm * sec.bfMm
    : Math.max(input.srcWidthMm * input.srcDepthMm, asMm2 + arMm2 + 1000);
  const acMm2 = Math.max(agMm2 - asMm2 - arMm2, 1);
  const steelRatioPct = (asMm2 / agMm2) * 100;

  // §9.3.1 係數 c1, c2, c3
  const c1 = isCft ? 1.0 : 0.7;
  const c2 = isCft ? 0.85 : 0.6;
  const c3 = isCft ? 0.4 : 0.2;

  const fyCap = Math.min(Fy, 4.2 * MPA_PER_TF_CM2); // §9.3(7) 標稱降伏強度上限 4.2 tf/cm²
  const fyrCap = Math.min(input.rebarFyMpa, 4.2 * MPA_PER_TF_CM2);
  const fmyMpa = fyCap + c1 * fyrCap * (arMm2 / asMm2) + c2 * fc * (acMm2 / asMm2);
  const emMpa = E + c3 * Ec * (acMm2 / asMm2);

  const minSideMm = isCft ? Math.min(sec.dMm, sec.bfMm) : Math.min(input.srcWidthMm, input.srcDepthMm);
  const rmMm = Math.max(Math.min(sec.rxMm, sec.ryMm), 0.3 * minSideMm);
  const klMm = Math.max(input.colK * input.lengthM * 1000, 1);
  const lambdaC = (klMm / (Math.PI * rmMm)) * Math.sqrt(fmyMpa / emMpa);

  const fcrMpa =
    lambdaC <= 1.5
      ? Math.exp(-0.419 * lambdaC * lambdaC) * fmyMpa
      : (0.877 / (lambdaC * lambdaC)) * fmyMpa;

  const phiPnKN = (0.85 * asMm2 * fcrMpa) / 1000;
  const pu = Math.abs(input.puKN);
  const colAxialRatio = phiPnKN > 0 ? pu / phiPnKN : 99;
  const steelRatioOk = steelRatioPct >= 4.0;

  // §9.3(8) CFT 矩形鋼管最小管壁厚 t >= b * sqrt(Fy / 3E)
  const cftMinWallMm = isCft ? Math.max(sec.dMm, sec.bfMm) * Math.sqrt(Fy / (3 * E)) : 0;
  const cftWallOk = !isCft || Math.min(sec.twMm, sec.tfMm) >= cftMinWallMm;

  const checks: SteelCheckItem[] = [
    {
      id: 'comp-col-axial',
      title: `${isCft ? 'CFT 鋼管混凝土柱' : 'SRC 包覆型合成柱'}軸壓強度檢核`,
      codeRef: '台灣 LRFD §9.3.1 (式9.3-2/3, φc=0.85)',
      demand: `Pu = ${formatForce(pu, unit)}`,
      capacity: `φcPn = ${formatForce(phiPnKN, unit)}`,
      ratio: colAxialRatio,
      pass: colAxialRatio <= 1.0,
      note: `Fmy=${formatStress(fmyMpa, 0)}, Em=${formatModulus(emMpa, 0)}, λc=${lambdaC.toFixed(2)}, rm=${rmMm.toFixed(1)} mm`,
    },
    {
      id: 'comp-col-ratio',
      title: '合成柱最小鋼骨斷面積比 (As/Ag ≥ 4%)',
      codeRef: '台灣 LRFD §9.3(1)',
      demand: `As/Ag = ${steelRatioPct.toFixed(2)}%`,
      capacity: '≥ 4.00%',
      ratio: steelRatioPct > 0 ? 4.0 / steelRatioPct : 99,
      pass: steelRatioOk,
    },
  ];

  if (isCft) {
    checks.push({
      id: 'cft-wall',
      title: '矩形鋼管最小管壁厚檢核 (t ≥ b√(Fy/3E))',
      codeRef: '台灣 LRFD §9.3(8)',
      demand: `最小需求 tmin = ${cftMinWallMm.toFixed(1)} mm`,
      capacity: `配置 t = ${Math.min(sec.twMm, sec.tfMm).toFixed(1)} mm`,
      ratio: cftMinWallMm / Math.max(Math.min(sec.twMm, sec.tfMm), 1),
      pass: cftWallOk,
    });
  }

  return {
    mode: input.mode,
    sectionName: sec.name,
    materialName: mat.id,
    steelRatioPct,
    fmyMpa,
    emMpa,
    lambdaC,
    phiPnKN,
    colAxialRatio,
    governingRatio: colAxialRatio,
    overallPass: colAxialRatio <= 1.0 && steelRatioOk && cftWallOk,
    checks,
  };
}

// ============================================================================
// 2. 台灣 LRFD 第十一章 §11.2：承受集中載重之腹板及翼板檢核
// ============================================================================

export interface TwConcentratedForceInput {
  sectionId: string;
  materialId: string;
  /** 集中載重 Ru (kN) */
  ruKN: number;
  /** 承壓支承長度 N (mm) */
  bearingLengthMm: number;
  /** 載重作用位置：中段（距端 ≥ d）或 端部（距端 < d/2） */
  location: 'interior' | 'end';
  /** 是否施加雙側相對壓力（檢核腹板受壓挫屈 §11.2.6） */
  doubleSidedCompression: boolean;
  /** 是否施加拉力集中載重（檢核翼板局部彎曲 §11.2.2） */
  isTensionLoad: boolean;
}

export interface TwConcentratedForceResult {
  sectionName: string;
  materialName: string;
  governingRatio: number;
  overallPass: boolean;
  checks: SteelCheckItem[];
}

export function analyzeTwConcentratedForce(
  input: TwConcentratedForceInput,
  unit: SteelUnitSystem
): TwConcentratedForceResult {
  const sec = computeSectionProperties(getSteelSectionItem(input.sectionId));
  const mat = getSteelMaterial(input.materialId);
  const fyTf = mat.fyMpa / MPA_PER_TF_CM2;
  const eTf = mat.eMpa / MPA_PER_TF_CM2;
  const ru = Math.abs(input.ruKN);

  const dCm = sec.dMm / 10;
  const tfCm = sec.tfMm / 10;
  const twCm = sec.twMm / 10;
  const kCm = (sec.tfMm + sec.rMm) / 10;
  const nCm = Math.max(input.bearingLengthMm / 10, 1);
  const hCm = Math.max((sec.dMm - 2 * sec.tfMm - 2 * sec.rMm) / 10, 1);
  const isEnd = input.location === 'end';

  const checks: SteelCheckItem[] = [];
  let governingRatio = 0;

  // 1. 翼板局部彎曲 (§11.2.2, 式 11.2-1, φ = 0.90)
  if (input.isTensionLoad) {
    const rnTf = 6.25 * tfCm * tfCm * fyTf * (isEnd ? 0.5 : 1.0);
    const phiRnKN = 0.9 * rnTf * KN_PER_TF;
    const ratio = phiRnKN > 0 ? ru / phiRnKN : 99;
    governingRatio = Math.max(governingRatio, ratio);
    checks.push({
      id: 'cf-flb',
      title: '翼板局部彎曲檢核 (Flange Local Bending)',
      codeRef: '台灣 LRFD §11.2.2 (式11.2-1, φ=0.90)',
      demand: formatForce(ru, unit),
      capacity: `φRn = ${formatForce(phiRnKN, unit)}`,
      ratio,
      pass: ratio <= 1.0,
      note: isEnd ? '距端部 ≤ 10tf，強度折減 50%' : '作用於構材中段',
    });
  }

  // 2. 腹板局部降伏 (§11.2.3, 式 11.2-2/3, φ = 1.00)
  {
    const rnTf = (isEnd ? 2.5 * kCm + nCm : 5 * kCm + nCm) * fyTf * twCm;
    const phiRnKN = 1.0 * rnTf * KN_PER_TF;
    const ratio = phiRnKN > 0 ? ru / phiRnKN : 99;
    governingRatio = Math.max(governingRatio, ratio);
    checks.push({
      id: 'cf-wly',
      title: '腹板局部降伏檢核 (Web Local Yielding)',
      codeRef: `台灣 LRFD §11.2.3 (${isEnd ? '式11.2-3' : '式11.2-2'}, φ=1.00)`,
      demand: formatForce(ru, unit),
      capacity: `φRn = ${formatForce(phiRnKN, unit)}`,
      ratio,
      pass: ratio <= 1.0,
      note: `k=${(kCm * 10).toFixed(0)}mm, N=${input.bearingLengthMm}mm`,
    });
  }

  // 3. 腹板壓皺 (§11.2.4, 式 11.2-4/5/6, φ = 0.75)
  {
    const nOverD = nCm / dCm;
    const coeff = isEnd ? 18 : 36;
    const bracket =
      !isEnd || nOverD <= 0.2
        ? 1 + 3 * nOverD * Math.pow(twCm / tfCm, 1.5)
        : 1 + (4 * nOverD - 0.2) * Math.pow(twCm / tfCm, 1.5);
    const rnTf = coeff * twCm * twCm * bracket * Math.sqrt((fyTf * tfCm) / twCm);
    const phiRnKN = 0.75 * rnTf * KN_PER_TF;
    const ratio = phiRnKN > 0 ? ru / phiRnKN : 99;
    governingRatio = Math.max(governingRatio, ratio);
    checks.push({
      id: 'cf-wc',
      title: '腹板壓皺檢核 (Web Crippling)',
      codeRef: `台灣 LRFD §11.2.4 (${!isEnd ? '式11.2-4' : nOverD <= 0.2 ? '式11.2-5' : '式11.2-6'}, φ=0.75)`,
      demand: formatForce(ru, unit),
      capacity: `φRn = ${formatForce(phiRnKN, unit)}`,
      ratio,
      pass: ratio <= 1.0,
      note: `N/d = ${nOverD.toFixed(2)}`,
    });
  }

  // 4. 腹板受壓挫屈 (§11.2.6 式 11.2-9, 雙側相對壓力, φ = 0.90)
  if (input.doubleSidedCompression) {
    const rnTf = ((1100 * Math.pow(twCm, 3) * Math.sqrt(fyTf)) / hCm) * (isEnd ? 0.5 : 1.0);
    const phiRnKN = 0.9 * rnTf * KN_PER_TF;
    const ratio = phiRnKN > 0 ? ru / phiRnKN : 99;
    governingRatio = Math.max(governingRatio, ratio);
    checks.push({
      id: 'cf-wcb',
      title: '腹板受壓挫屈檢核 (Web Compression Buckling)',
      codeRef: '台灣 LRFD §11.2.6 (式11.2-9, φ=0.90)',
      demand: formatForce(ru, unit),
      capacity: `φRn = ${formatForce(phiRnKN, unit)}`,
      ratio,
      pass: ratio <= 1.0,
      note: `腹板淨深 h=${(hCm * 10).toFixed(0)}mm${isEnd ? '（距端 < d/2 折減 50%）' : ''}`,
    });
  }

  return {
    sectionName: sec.name,
    materialName: mat.id,
    governingRatio,
    overallPass: governingRatio <= 1.0,
    checks,
  };
}

// ============================================================================
// 3. 台灣 LRFD 第二章 §2.2 載重組合 + 第十一章使用性（撓度與樓板振動）
// ============================================================================

export interface TwLoadCombServiceInput {
  // 第二章 §2.2 載重組合（任意一致單位：kN 或 kN-m）
  deadLoad: number;
  liveLoad: number;
  windLoad: number;
  seismicLoad: number;
  /** 車庫、公眾場所或活載重 > 0.5 tf/m²（式 2.2-3/4 中 L 係數改採 1.0） */
  highLiveLoadFactor: boolean;
  // 第十一章 使用性檢核（簡支梁均佈載重）
  sectionId: string;
  materialId: string;
  spanM: number;
  /** 均佈靜載重 wD (kN/m) */
  wDeadKNPerM: number;
  /** 均佈活載重 wL (kN/m) */
  wLiveKNPerM: number;
  /** 活載重撓度限值分母（360 表示 L/360） */
  liveDeflLimitDenom: number;
  /** 總載重撓度限值分母（240 表示 L/240） */
  totalDeflLimitDenom: number;
}

export interface TwLoadCombRow {
  eqRef: string;
  formula: string;
  value: number;
  isMaxGoverning: boolean;
  isMinGoverning: boolean;
}

export interface TwLoadCombServiceResult {
  combinations: TwLoadCombRow[];
  maxGoverning: TwLoadCombRow;
  minGoverning: TwLoadCombRow;
  // 使用性結果
  deltaLiveMm: number;
  deltaLiveLimitMm: number;
  deltaTotalMm: number;
  deltaTotalLimitMm: number;
  naturalFreqHz: number;
  servicePass: boolean;
  checks: SteelCheckItem[];
}

export function analyzeTwLoadCombAndService(
  input: TwLoadCombServiceInput
): TwLoadCombServiceResult {
  const { deadLoad: D, liveLoad: L, windLoad: W, seismicLoad: E } = input;
  const lCoeff = input.highLiveLoadFactor ? 1.0 : 0.5;

  const raw: Array<{ eqRef: string; formula: string; value: number }> = [
    { eqRef: '式 (2.2-1)', formula: '1.4D', value: 1.4 * D },
    { eqRef: '式 (2.2-2)', formula: '1.2D + 1.6L', value: 1.2 * D + 1.6 * L },
    { eqRef: '式 (2.2-3)+', formula: `1.2D + ${lCoeff}L + 1.6W`, value: 1.2 * D + lCoeff * L + 1.6 * W },
    { eqRef: '式 (2.2-3)-', formula: `1.2D + ${lCoeff}L − 1.6W`, value: 1.2 * D + lCoeff * L - 1.6 * W },
    { eqRef: '式 (2.2-4)+', formula: `1.2D + ${lCoeff}L + 1.0E`, value: 1.2 * D + lCoeff * L + E },
    { eqRef: '式 (2.2-4)-', formula: `1.2D + ${lCoeff}L − 1.0E`, value: 1.2 * D + lCoeff * L - E },
    { eqRef: '式 (2.2-5)+', formula: '0.9D + 1.0E', value: 0.9 * D + E },
    { eqRef: '式 (2.2-5)-', formula: '0.9D − 1.0E', value: 0.9 * D - E },
    { eqRef: '式 (2.2-6)+', formula: '0.9D + 1.6W', value: 0.9 * D + 1.6 * W },
    { eqRef: '式 (2.2-6)-', formula: '0.9D − 1.6W', value: 0.9 * D - 1.6 * W },
  ];

  let maxVal = -Infinity;
  let minVal = Infinity;
  for (const r of raw) {
    if (r.value > maxVal) maxVal = r.value;
    if (r.value < minVal) minVal = r.value;
  }

  const combinations: TwLoadCombRow[] = raw.map((r) => ({
    ...r,
    isMaxGoverning: Math.abs(r.value - maxVal) < 1e-6,
    isMinGoverning: Math.abs(r.value - minVal) < 1e-6,
  }));

  const maxGoverning = combinations.find((c) => c.isMaxGoverning) ?? combinations[0];
  const minGoverning = combinations.find((c) => c.isMinGoverning) ?? combinations[0];

  // 使用性檢核（第十一章：撓度與樓板振動）
  const sec = computeSectionProperties(getSteelSectionItem(input.sectionId));
  const mat = getSteelMaterial(input.materialId);
  const Lmm = Math.max(input.spanM * 1000, 100);
  const eiNmm2 = mat.eMpa * sec.ixMm4; // N·mm²

  // 均佈載重 w (kN/m = N/mm) 簡支梁最大撓度 Δ = 5 w L^4 / (384 E I)
  const deltaLiveMm = (5 * Math.max(input.wLiveKNPerM, 0) * Math.pow(Lmm, 4)) / (384 * eiNmm2);
  const deltaDeadMm = (5 * Math.max(input.wDeadKNPerM, 0) * Math.pow(Lmm, 4)) / (384 * eiNmm2);
  const deltaTotalMm = deltaDeadMm + deltaLiveMm;

  const deltaLiveLimitMm = Lmm / Math.max(input.liveDeflLimitDenom, 50);
  const deltaTotalLimitMm = Lmm / Math.max(input.totalDeflLimitDenom, 50);

  // 基本自然頻率 fn ≈ 0.18 / sqrt(Δ_s in m), Δ_s 取 D + 0.25L
  const deltaFreqM = Math.max((deltaDeadMm + 0.25 * deltaLiveMm) / 1000, 1e-5);
  const naturalFreqHz = 0.18 / Math.sqrt(deltaFreqM);

  const liveRatio = deltaLiveMm / deltaLiveLimitMm;
  const totalRatio = deltaTotalMm / deltaTotalLimitMm;
  const freqPass = naturalFreqHz >= 4.0;

  const checks: SteelCheckItem[] = [
    {
      id: 'serv-live-defl',
      title: `活載重撓度檢核 (L/${input.liveDeflLimitDenom})`,
      codeRef: '台灣 LRFD 第11章 使用性',
      demand: `ΔL = ${deltaLiveMm.toFixed(2)} mm`,
      capacity: `限值 ${deltaLiveLimitMm.toFixed(2)} mm`,
      ratio: liveRatio,
      pass: liveRatio <= 1.0,
    },
    {
      id: 'serv-total-defl',
      title: `靜＋活載重總撓度檢核 (L/${input.totalDeflLimitDenom})`,
      codeRef: '台灣 LRFD 第11章 使用性',
      demand: `Δ(D+L) = ${deltaTotalMm.toFixed(2)} mm`,
      capacity: `限值 ${deltaTotalLimitMm.toFixed(2)} mm`,
      ratio: totalRatio,
      pass: totalRatio <= 1.0,
      note: `靜載撓度 ΔD = ${deltaDeadMm.toFixed(2)} mm（可供起拱 Camber 參考）`,
    },
    {
      id: 'serv-vib',
      title: '樓板基本自然頻率檢核 (振動舒適度)',
      codeRef: '台灣 LRFD 第11章 振動使用性',
      demand: `fn = ${naturalFreqHz.toFixed(2)} Hz`,
      capacity: '建議 ≥ 4.00 Hz',
      ratio: 4.0 / Math.max(naturalFreqHz, 0.1),
      pass: freqPass,
      note: '採 D + 0.25L 靜態撓度估算 fn ≈ 0.18 / √Δ(m)',
    },
  ];

  return {
    combinations,
    maxGoverning,
    minGoverning,
    deltaLiveMm,
    deltaLiveLimitMm,
    deltaTotalMm,
    deltaTotalLimitMm,
    naturalFreqHz,
    servicePass: liveRatio <= 1.0 && totalRatio <= 1.0 && freqPass,
    checks,
  };
}


// ============================================================================
// 4. 台灣 LRFD 接合細部擴充：螺栓受拉撬力 (Prying)、端板抗彎接合與樞接構材 (§5.4)
// ============================================================================

export interface TwConnDetailInput {
  mode: 'prying' | 'pin';
  materialId: string;
  // --- 撬力效應 & 端板受拉螺栓 ---
  /** 單支螺栓承受之設計外拉力 Tu_bolt (kN) */
  boltTensionKN: number;
  /** 螺栓直徑 db (mm) */
  boltDiaMm: number;
  /** 螺栓等級標稱抗拉應力 Fnt (MPa, F10T ≈ 735.5 MPa) */
  boltFntMpa: number;
  /** 端板 / 翼板厚度 tp (mm) */
  plateThicknessMm: number;
  /** 單栓有效承載寬度 p (mm) */
  tributaryWidthMm: number;
  /** 螺栓中心至梁翼板/腹板面距離 b (mm) */
  distBMm: number;
  /** 螺栓中心至端板邊緣距離 a (mm) */
  distAMm: number;
  // --- 樞接構材 (§5.4) ---
  /** 設計軸拉力 Tu_pin (kN) */
  pinTensionKN: number;
  /** 樞接板厚 t (mm) */
  pinPlateThicknessMm: number;
  /** 樞接板寬 w (mm) */
  pinPlateWidthMm: number;
  /** 樞梢直徑 d (mm) */
  pinDiaMm: number;
  /** 平行受力方向樞孔邊至板端淨距 a (mm) */
  pinEndDistMm: number;
}

export interface TwConnDetailResult {
  mode: TwConnDetailInput['mode'];
  governingRatio: number;
  overallPass: boolean;
  checks: SteelCheckItem[];
}

export function analyzeTwConnDetail(
  input: TwConnDetailInput,
  unit: SteelUnitSystem
): TwConnDetailResult {
  const mat = getSteelMaterial(input.materialId);
  const Fy = mat.fyMpa;
  const Fu = mat.fuMpa;

  if (input.mode === 'prying') {
    const db = Math.max(input.boltDiaMm, 12);
    const abMm2 = (Math.PI * db * db) / 4;
    const phiB = (0.75 * input.boltFntMpa * abMm2) / 1000; // 單栓設計抗拉強度 φRn (kN)
    const T = Math.abs(input.boltTensionKN);
    const bPrime = Math.max(input.distBMm - db / 2, 10);
    const aPrime = Math.min(input.distAMm, 1.25 * input.distBMm) + db / 2;
    const rho = bPrime / Math.max(aPrime, 1);
    const dh = db + 1.5; // 台灣 LRFD 表 10.3-5 標準孔
    const delta = Math.max(1 - dh / Math.max(input.tributaryWidthMm, dh + 5), 0.1);

    // 最小無撬力板厚 tc = sqrt(4 * B * b' / (φ * p * Fu)), φ = 0.90
    const tcMm = Math.sqrt((4 * phiB * 1000 * bPrime) / (0.9 * input.tributaryWidthMm * Fu));
    // 實際板厚對應之撬力參數 alpha'
    const tp = Math.max(input.plateThicknessMm, 6);
    const alphaPrime =
      delta > 0
        ? Math.min(
            Math.max(((1 / delta) * (Math.pow(tcMm / tp, 2) - 1)) / (1 + rho), 0),
            1.0
          )
        : 0;
    const pryingForceQKN = T * ((delta * alphaPrime * rho) / Math.max(1 + delta * alphaPrime, 0.1));
    const totalBoltDemandKN = T + pryingForceQKN;
    const boltRatio = phiB > 0 ? totalBoltDemandKN / phiB : 99;
    const plateRatio = tcMm / tp;

    const checks: SteelCheckItem[] = [
      {
        id: 'prying-bolt',
        title: '受拉螺栓含撬力總拉力檢核 (T + Q ≤ φRn)',
        codeRef: '台灣 LRFD §10.3.1 / 撬力效應',
        demand: `T+Q = ${formatForce(totalBoltDemandKN, unit)} (含撬力 Q=${formatForce(pryingForceQKN, unit)})`,
        capacity: `φRn = ${formatForce(phiB, unit)}`,
        ratio: boltRatio,
        pass: boltRatio <= 1.0,
        note: `b'=${bPrime.toFixed(1)}mm, a'=${aPrime.toFixed(1)}mm, δ=${delta.toFixed(2)}, α'=${alphaPrime.toFixed(2)}`,
      },
      {
        id: 'prying-plate',
        title: '受拉端板／翼板抗彎厚度檢核 (tp vs tc)',
        codeRef: '台灣 LRFD 第10章 端板接合',
        demand: `無撬力需求 tc = ${tcMm.toFixed(1)} mm`,
        capacity: `配置板厚 tp = ${tp.toFixed(1)} mm`,
        ratio: plateRatio,
        pass: boltRatio <= 1.0,
        note: tp >= tcMm ? '板厚足夠，撬力 Q ≈ 0' : '板厚小於 tc，已計入撬力放大螺栓拉力',
      },
    ];

    return {
      mode: 'prying',
      governingRatio: boltRatio,
      overallPass: boltRatio <= 1.0,
      checks,
    };
  }

  // --- 樞接構材 (台灣 LRFD 第五章 §5.4 式 5.4-1 / 5.4-2 & §10.8) ---
  const tCm = Math.max(input.pinPlateThicknessMm / 10, 0.6);
  const wCm = Math.max(input.pinPlateWidthMm / 10, 5);
  const dCm = Math.max(input.pinDiaMm / 10, 1.2);
  const aCm = Math.max(input.pinEndDistMm / 10, 1.0);
  const fyTf = Fy / MPA_PER_TF_CM2;
  const fuTf = Fu / MPA_PER_TF_CM2;
  const tu = Math.abs(input.pinTensionKN);

  const edgeClearCm = Math.max((wCm - dCm) / 2, 0.5);
  const beffCm = Math.min(2 * tCm + 1.6, edgeClearCm);

  // 1. 有效淨面積拉力 (§5.4 式 5.4-1, φt = 0.75)
  const phiPnTensKN = 0.75 * (2 * tCm * beffCm * fuTf) * KN_PER_TF;
  // 2. 有效面積剪力 (§5.4 式 5.4-2, φsf = 0.75)
  const asfCm2 = 2 * tCm * (aCm + dCm / 2);
  const phiPnShearKN = 0.75 * (0.6 * asfCm2 * fuTf) * KN_PER_TF;
  // 3. 樞梢投影面積承壓 (§10.8, φ = 0.75, Rn = 1.8 Fy Apb)
  const phiPnBearKN = 0.75 * (1.8 * fyTf * dCm * tCm) * KN_PER_TF;
  // 4. 全斷面降伏 (§5.2 式 5.2-1, φt = 0.90)
  const phiPnYieldKN = 0.9 * (fyTf * wCm * tCm) * KN_PER_TF;

  const r1 = phiPnTensKN > 0 ? tu / phiPnTensKN : 99;
  const r2 = phiPnShearKN > 0 ? tu / phiPnShearKN : 99;
  const r3 = phiPnBearKN > 0 ? tu / phiPnBearKN : 99;
  const r4 = phiPnYieldKN > 0 ? tu / phiPnYieldKN : 99;
  const governingRatio = Math.max(r1, r2, r3, r4);

  const checks: SteelCheckItem[] = [
    {
      id: 'pin-tens',
      title: '樞接有效淨面積抗拉檢核 (式 5.4-1)',
      codeRef: '台灣 LRFD §5.4 (φt=0.75)',
      demand: formatForce(tu, unit),
      capacity: `φtPn = ${formatForce(phiPnTensKN, unit)}`,
      ratio: r1,
      pass: r1 <= 1.0,
      note: `beff = min(2t+1.6, 邊距) = ${(beffCm * 10).toFixed(1)} mm`,
    },
    {
      id: 'pin-shear',
      title: '樞接有效面積剪力檢核 (式 5.4-2)',
      codeRef: '台灣 LRFD §5.4 (φsf=0.75)',
      demand: formatForce(tu, unit),
      capacity: `φsfPn = ${formatForce(phiPnShearKN, unit)}`,
      ratio: r2,
      pass: r2 <= 1.0,
      note: `Asf = 2t(a+d/2) = ${asfCm2.toFixed(1)} cm²（規範建議 a ≥ 1.33beff = ${(1.33 * beffCm * 10).toFixed(0)}mm）`,
    },
    {
      id: 'pin-bearing',
      title: '樞梢投影面積承壓檢核',
      codeRef: '台灣 LRFD §5.4 / §10.8 (φ=0.75)',
      demand: formatForce(tu, unit),
      capacity: `φRn = ${formatForce(phiPnBearKN, unit)}`,
      ratio: r3,
      pass: r3 <= 1.0,
    },
    {
      id: 'pin-yield',
      title: '樞接板全斷面降伏檢核 (式 5.2-1)',
      codeRef: '台灣 LRFD §5.2 (φt=0.90)',
      demand: formatForce(tu, unit),
      capacity: `φtPn = ${formatForce(phiPnYieldKN, unit)}`,
      ratio: r4,
      pass: r4 <= 1.0,
    },
  ];

  return {
    mode: 'pin',
    governingRatio,
    overallPass: governingRatio <= 1.0,
    checks,
  };
}
