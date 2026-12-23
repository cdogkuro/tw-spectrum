import {
  computeSectionProperties,
  getAnchorRodEffectiveStrength,
  getBoltGrade,
  getBoltMinPretensionKN,
  getBoltStrengthForCode,
  getEffectivePlateSteelMaterial,
  getSteelMaterial,
  getSteelSectionItem,
  getTwBoltMinEdgeDistMm,
  getWeldElectrode,
} from '../data/steelCatalog';
import { analyzeConcreteCh17Anchors } from './twConcreteCh17AnchorEngine';
import { solveBasePlateFem2D } from './basePlateFemSolver';
import type {
  AnchorForceDetail,
  BasePlateAnchorLayoutMode,
  BasePlateColumnOrientation,
  BasePlateContactType,
  BasePlateShearMode,
  BoltForcePoint,
  BoltLayoutMode,
  ComputedSectionProps,
  CustomAnchorCoord,
  CustomBoltCoord,
  SteelBasePlateInput,
  SteelBasePlateResult,
  SteelCheckItem,
  SteelConnectionInput,
  SteelConnectionResult,
  SteelDesignCode,
  SteelDesignMethod,
  SteelMemberInput,
  SteelMemberResult,
  SteelRbsInput,
  SteelRbsResult,
  SteelUnitSystem,
} from '../types/steel';

export const KN_PER_TF = 9.80665;
export const MPA_PER_KGF_CM2 = 0.0980665;
export const KGF_CM2_PER_MPA = 1 / MPA_PER_KGF_CM2; // ≈ 10.197162 kgf/cm² per MPa
export const MPA_PER_TF_CM2 = 98.0665; // 1 tonf/cm² = 1000 kgf/cm² = 98.0665 MPa

export function knToTonf(kn: number): number {
  return kn / KN_PER_TF;
}

export function tonfToKn(tonf: number): number {
  return tonf * KN_PER_TF;
}

export function mpaToKgfCm2(mpa: number): number {
  return mpa * KGF_CM2_PER_MPA;
}

export function kgfCm2ToMpa(kgfCm2: number): number {
  return kgfCm2 * MPA_PER_KGF_CM2;
}

export function getSteelDesignCodeLabel(_code?: SteelDesignCode): string {
  return '台灣鋼構造建築物鋼結構設計技術規範';
}

export function getSteelDesignCodeShortLabel(_code?: SteelDesignCode): string {
  return '台灣規範';
}

export function formatForce(kn: number, _unit?: SteelUnitSystem, digits = 1): string {
  return `${(kn / KN_PER_TF).toFixed(digits)} tonf`;
}

export function formatMoment(knm: number, _unit?: SteelUnitSystem, digits = 1): string {
  return `${(knm / KN_PER_TF).toFixed(digits)} tonf·m`;
}

export function formatUnitMoment(knmPerM: number, digits = 2): string {
  return `${(knmPerM / KN_PER_TF).toFixed(digits)} tonf·m/m`;
}

export function formatDistLoad(knPerM: number, digits = 2): string {
  return `${(knPerM / KN_PER_TF).toFixed(digits)} tonf/m`;
}

export function formatStress(mpa: number, digits = 0): string {
  return `${(mpa * KGF_CM2_PER_MPA).toFixed(digits)} kgf/cm²`;
}

export function formatModulus(mpa: number, digits = 0): string {
  return `${(mpa / MPA_PER_TF_CM2).toFixed(digits)} tonf/cm²`;
}

function applyFactor(nominal: number, _method: SteelDesignMethod, phi: number): number {
  return nominal * phi;
}

export function resolveMemberSection(input: SteelMemberInput): ComputedSectionProps {
  if (input.useCustomSection) {
    const label =
      input.customCategory === 'BOX'
        ? `BOX ${input.customD}×${input.customBf}×${input.customTw}`
        : `${input.customCategory} ${input.customD}×${input.customBf}×${input.customTw}×${input.customTf}`;
    return computeSectionProperties({
      name: label,
      category: input.customCategory,
      dMm: input.customD,
      bfMm: input.customBf,
      twMm: input.customTw,
      tfMm: input.customCategory === 'BOX' ? input.customTw : input.customTf,
      rMm: input.customCategory === 'RH' ? input.customR : 0,
    });
  }
  const item = getSteelSectionItem(input.sectionId);
  return computeSectionProperties(item);
}

/**
 * 1. 鋼構構件壓彎雙軸互制 (PMM) 與側向扭轉挫屈 (LTB) 檢核
 * 依據：台灣鋼構造建築物鋼結構設計技術規範（LRFD 第 4～8 章及第 13 章耐震設計）
 */
export function analyzeSteelMember(
  input: SteelMemberInput,
  method: SteelDesignMethod,
  unit: SteelUnitSystem
): SteelMemberResult {
  const sec = resolveMemberSection(input);
  const mat = getSteelMaterial(input.materialId);
  const E = mat.eMpa;
  const G = mat.gMpa;
  const Fy = mat.fyMpa;
  const sqrtEFy = Math.sqrt(E / Fy);
  const MPA_PER_TF_CM2 = KN_PER_TF * 10; // 98.0665 MPa = 1 tf/cm²
  const fyTf = Fy / MPA_PER_TF_CM2;
  const eTf = E / MPA_PER_TF_CM2;
  const gTf = G / MPA_PER_TF_CM2;

  // 殘餘應力 Fr（台灣 LRFD 表 4.5-1 註[b] & §7.2.2：熱軋 0.7 tf/cm²、銲接 1.16 tf/cm²）
  const frTf = sec.category === 'BH' ? 1.16 : 0.7;
  const frMpa = frTf * MPA_PER_TF_CM2;
  const flTf = Math.max(fyTf - frTf, 0.5 * fyTf);
  const fLMpa = flTf * MPA_PER_TF_CM2;

  // --- Width-Thickness Ratios (台灣 LRFD 表 4.5-1) ---
  const sqrtFyTf = Math.sqrt(fyTf);
  let flangeLambdaP = 17 / sqrtFyTf;
  let flangeLambdaR = 37 / Math.sqrt(flTf);
  let webLambdaP = 170 / sqrtFyTf;
  let webLambdaR = 260 / sqrtFyTf;

  if (sec.category === 'PIPE') {
    // 表 4.5-1：圓形中空斷面 (D/t)
    flangeLambdaP = 145 / fyTf;
    flangeLambdaR = input.puKN > 0 ? 232 / fyTf : 630 / fyTf;
    webLambdaP = flangeLambdaP;
    webLambdaR = flangeLambdaR;
  } else if (sec.category === 'L') {
    // 表 4.5-1：單角鋼支撐突肢 (b/t)
    flangeLambdaP = 16 / sqrtFyTf;
    flangeLambdaR = 20 / sqrtFyTf;
    webLambdaP = flangeLambdaP;
    webLambdaR = flangeLambdaR;
  } else if (sec.category === 'WT') {
    // 表 4.5-1：T 型鋼翼板 (b/t) 與腹板 (d/t)
    flangeLambdaP = 17 / sqrtFyTf;
    flangeLambdaR = 37 / Math.sqrt(flTf);
    webLambdaP = 16 / sqrtFyTf;
    webLambdaR = 34 / sqrtFyTf;
  } else if (sec.category === 'BOX') {
    // 表 4.5-1：全滲透銲組合箱型柱等厚度之翼板受撓曲或壓力
    flangeLambdaP = 50 / sqrtFyTf;
    flangeLambdaR = 63 / sqrtFyTf;
  } else if (sec.category === 'BH') {
    // 表 4.5-1：受撓曲之 I 型銲接梁翼板
    flangeLambdaP = 17 / sqrtFyTf;
    flangeLambdaR = 28 / Math.sqrt(flTf);
  } else {
    // 表 4.5-1：受撓曲之熱軋 I 型梁與槽鋼翼板
    flangeLambdaP = 17 / sqrtFyTf;
    flangeLambdaR = 37 / Math.sqrt(flTf);
  }
  if (sec.category !== 'PIPE' && sec.category !== 'L' && sec.category !== 'WT') {
    // 表 4.5-1：受撓曲及壓力之腹板
    webLambdaR = 260 / sqrtFyTf;
    if (input.puKN > 0) {
      const caWeb = Math.min((input.puKN * 1000) / (0.9 * Fy * sec.areaMm2), 1.0);
      webLambdaP =
        caWeb <= 0.125
          ? (170 / sqrtFyTf) * (1 - 2.75 * caWeb)
          : Math.max((51 / sqrtFyTf) * (2.33 - caWeb), 68 / sqrtFyTf);
    } else {
      webLambdaP = 170 / sqrtFyTf;
    }
  }

  const flangeClass: 'Compact' | 'Noncompact' | 'Slender' =
    sec.flangeSlenderness <= flangeLambdaP
      ? 'Compact'
      : sec.flangeSlenderness <= flangeLambdaR
        ? 'Noncompact'
        : 'Slender';

  const webClass: 'Compact' | 'Noncompact' | 'Slender' =
    sec.webSlenderness <= webLambdaP
      ? 'Compact'
      : sec.webSlenderness <= webLambdaR
        ? 'Noncompact'
        : 'Slender';

  // Seismic ductility limits (台灣規範第 13 章表 13.1)
  let seismicLimitFlange: number | null = null;
  let seismicLimitWeb: number | null = null;
  let seismicDuctilityOk = true;
  if (input.seismicDuctility !== 'none') {
    const isHd = input.seismicDuctility === 'hd';
    if (sec.category === 'BOX') {
      seismicLimitFlange = (isHd ? 0.64 : 1.12) * sqrtEFy;
      seismicLimitWeb = (isHd ? 0.64 : 1.12) * sqrtEFy;
    } else {
      seismicLimitFlange = (isHd ? 0.30 : 0.38) * sqrtEFy;
      const ca = Math.min(Math.abs(input.puKN * 1000) / (0.9 * Fy * sec.areaMm2), 1.0);
      if (isHd) {
        seismicLimitWeb =
          ca <= 0.125
            ? 3.14 * sqrtEFy * (1 - 1.54 * ca)
            : Math.max(1.12 * sqrtEFy * (2.33 - ca), 1.49 * sqrtEFy);
      } else {
        seismicLimitWeb =
          ca <= 0.125
            ? 3.76 * sqrtEFy * (1 - 2.75 * ca)
            : Math.max(1.12 * sqrtEFy * (2.33 - ca), 1.49 * sqrtEFy);
      }
    }
    seismicDuctilityOk =
      sec.flangeSlenderness <= seismicLimitFlange && sec.webSlenderness <= seismicLimitWeb;
  }

  // --- Compression / Tension Strength (台灣規範 LRFD §5.2 / §6.2 / §6.6) ---
  const klxMm = Math.max(input.kx * input.lxM * 1000, 1);
  const klyMm = Math.max(input.ky * input.lyM * 1000, 1);
  const klzMm = Math.max(input.lzM * 1000, 1);

  const klRx = klxMm / sec.rxMm;
  const klRy = klyMm / sec.ryMm;

  const feX = (Math.PI * Math.PI * E) / (klRx * klRx);
  const feY = (Math.PI * Math.PI * E) / (klRy * klRy);

  // Elastic torsional buckling stress Fez (台灣規範 LRFD §6.3)
  let feZ = Infinity;
  if (sec.category !== 'BOX') {
    feZ =
      ((Math.PI * Math.PI * E * sec.cwMm6) / (klzMm * klzMm) + G * sec.jMm4) /
      (sec.ixMm4 + sec.iyMm4);
  }

  let feMin = feX;
  let governingBucklingMode = '強軸撓曲挫屈 (X-axis)';
  if (feY < feMin) {
    feMin = feY;
    governingBucklingMode = '弱軸撓曲挫屈 (Y-axis)';
  }
  if (feZ < feMin) {
    feMin = feZ;
    governingBucklingMode = '扭轉挫屈 (Torsional)';
  }

  // Critical compression stress Fcr (台灣 LRFD §6.2 / §6.6 銲接箱型柱)
  const lambdaC = Math.sqrt(Fy / Math.max(feMin, 1e-6));
  let fcrMpa: number;
  if (sec.category === 'BOX') {
    // 台灣 LRFD §6.6 銲接箱型受壓構材：式 (6.6-2) 與 式 (6.6-3)
    if (lambdaC <= 1.5) {
      fcrMpa =
        (0.211 * Math.pow(lambdaC, 3) - 0.57 * lambdaC * lambdaC - 0.06 * lambdaC + 1.0) * Fy;
    } else {
      fcrMpa = (0.764 / (lambdaC * lambdaC)) * Fy;
    }
  } else {
    // 台灣 LRFD §6.2 一般受壓構材：式 (6.2-2) 與 式 (6.2-3)
    if (lambdaC <= 1.5) {
      fcrMpa = Math.exp(-0.419 * lambdaC * lambdaC) * Fy;
    } else {
      fcrMpa = (0.877 / (lambdaC * lambdaC)) * Fy;
    }
  }

  // Slender element effective area reduction
  const compFlangeLimit = sec.category === 'BOX' ? 1.4 * sqrtEFy : 0.56 * sqrtEFy;
  const compWebLimit = sec.category === 'BOX' ? 1.4 * sqrtEFy : 1.49 * sqrtEFy;
  let aeMm2 = sec.areaMm2;
  if (sec.flangeSlenderness > compFlangeLimit) {
    const ratio = compFlangeLimit / sec.flangeSlenderness;
    const flangeArea = sec.category === 'BOX' ? 2 * (sec.bfMm - 2 * sec.twMm) * sec.tfMm : 2 * sec.bfMm * sec.tfMm;
    aeMm2 -= flangeArea * (1 - Math.max(ratio, 0.45));
  }
  if (sec.webSlenderness > compWebLimit) {
    const ratio = compWebLimit / sec.webSlenderness;
    const webArea = (sec.dMm - 2 * sec.tfMm) * sec.twMm * (sec.category === 'BOX' ? 2 : 1);
    aeMm2 -= webArea * (1 - Math.max(ratio, 0.45));
  }
  aeMm2 = Math.max(aeMm2, sec.areaMm2 * 0.4);

  const isTension = input.puKN < 0;
  const pnKN = isTension ? (Fy * sec.areaMm2) / 1000 : (fcrMpa * aeMm2) / 1000;
  let pcKN: number;
  let tensionRuptureGoverns = false;
  let tensionAeMm2 = sec.areaMm2;
  if (isTension) {
    // 台灣 LRFD §4.2～§4.3 & §5.2 式 (5.2-1) 全斷面降伏 vs 式 (5.2-2) 淨斷面斷裂 (φt = 0.75)
    const phiPnYieldKN = applyFactor(pnKN, method, 0.9);
    const anRatio = Math.min(Math.max(input.netAreaRatio ?? 1.0, 0.5), 1.0);
    const uFactor = Math.min(Math.max(input.shearLagU ?? 1.0, 0.5), 1.0);
    tensionAeMm2 = sec.areaMm2 * anRatio * uFactor;
    const phiPnRuptureKN = (0.75 * mat.fuMpa * tensionAeMm2) / 1000;
    tensionRuptureGoverns = phiPnRuptureKN < phiPnYieldKN;
    pcKN = Math.min(phiPnYieldKN, phiPnRuptureKN);
  } else {
    // 台灣規範 LRFD §6.2 / §6.6：φc = 0.85
    pcKN = applyFactor(pnKN, method, 0.85);
  }

  // --- Major-Axis Flexure & LTB (台灣 LRFD §7.2.1～§7.2.3) ---
  const mpXKNm = (Fy * sec.zxMm3) / 1e6;
  const m1m2 = Math.min(Math.max(input.momentRatioM1M2 ?? 0, -1), 1);
  const cb = input.autoCbFromM1M2
    ? Math.min(Math.max(1.75 + 1.05 * m1m2 + 0.3 * m1m2 * m1m2, 1.0), 2.3)
    : Math.max(input.cb, 1.0);
  const lbMm = Math.max(input.lbM * 1000, 0);

  let lpMm = 0;
  let lrMm = 0;

  const aCm2 = sec.areaMm2 / 100;
  const jCm4 = sec.jMm4 / 1e4;
  const iyCm4 = sec.iyMm4 / 1e4;
  const cwCm6 = sec.cwMm6 / 1e6;
  const sxCm3 = sec.sxMm3 / 1e3;
  const ryCm = sec.ryMm / 10;
  const mpXTfCm = (fyTf * sec.zxMm3) / 1e3;
  const mrXTfCm = flTf * sxCm3;

  if (sec.category === 'BOX') {
    // 台灣 LRFD §7.2.2 式 (7.2-3) & 式 (7.2-8)
    const jaSqrtCm = Math.sqrt(jCm4 * aCm2);
    lpMm = ((260 * ryCm * jaSqrtCm) / Math.max(mpXTfCm, 1e-6)) * 10;
    lrMm = ((4000 * ryCm * jaSqrtCm) / Math.max(mrXTfCm, 1e-6)) * 10;
  } else {
    // 台灣 LRFD §7.2.2 式 (7.2-2), (7.2-4), (7.2-6), (7.2-7)
    lpMm = ((80 * ryCm) / Math.sqrt(fyTf)) * 10;
    const x1 = (Math.PI / sxCm3) * Math.sqrt((eTf * gTf * jCm4 * aCm2) / 2);
    const x2 = 4 * (cwCm6 / iyCm4) * Math.pow(sxCm3 / Math.max(gTf * jCm4, 1e-6), 2);
    lrMm = ((ryCm * x1) / flTf) * Math.sqrt(1 + Math.sqrt(1 + x2 * flTf * flTf)) * 10;
    if (!Number.isFinite(lrMm) || lrMm <= lpMm) {
      lrMm = lpMm * 2.5;
    }
  }

  const evalLtbMnKNm = (lbTestMm: number): { mn: number; zone: 'Plastic' | 'Inelastic LTB' | 'Elastic LTB' } => {
    if (sec.category === 'PIPE') {
      return { mn: mpXKNm, zone: 'Plastic' };
    }
    if (sec.category === 'WT' && lbTestMm > 1) {
      // 台灣 LRFD §7.2.5 式 (7.2-15) & (7.2-16) T 型鋼梁撓曲強度
      const lbCm = lbTestMm / 10;
      const dCm = sec.dMm / 10;
      const bParam = 2.3 * (dCm / lbCm) * Math.sqrt(iyCm4 / Math.max(jCm4, 1e-6));
      const mCrTfCm = ((Math.PI * Math.sqrt(eTf * iyCm4 * gTf * jCm4)) / lbCm) * (bParam + Math.sqrt(1 + bParam * bParam));
      const myKNm = (Fy * sec.sxMm3) / 1e6;
      const mCrKNm = Math.min((mCrTfCm * KN_PER_TF) / 100, 1.5 * myKNm, mpXKNm);
      return { mn: mCrKNm, zone: 'Elastic LTB' };
    }
    if (lbTestMm <= lpMm) {
      return { mn: mpXKNm, zone: 'Plastic' };
    }
    if (sec.category === 'BOX') {
      const mInel =
        cb *
        (mpXKNm -
          (mpXKNm - (fLMpa * sec.sxMm3) / 1e6) *
            ((lbTestMm - lpMm) / Math.max(lrMm - lpMm, 1)));
      if (lbTestMm <= lrMm) {
        return { mn: Math.min(mInel, mpXKNm), zone: 'Inelastic LTB' };
      }
      // 台灣 LRFD §7.2.3 式 (7.2-12)
      const mElasTfCm = (4000 * cb * Math.sqrt(jCm4 * aCm2)) / ((lbTestMm / 10) / ryCm);
      const mElasKNm = (mElasTfCm * KN_PER_TF) / 100;
      return { mn: Math.min(mElasKNm, mpXKNm), zone: 'Elastic LTB' };
    }
    if (lbTestMm <= lrMm) {
      const mn =
        cb *
        (mpXKNm -
          (mpXKNm - (fLMpa * sec.sxMm3) / 1e6) *
            ((lbTestMm - lpMm) / Math.max(lrMm - lpMm, 1)));
      return { mn: Math.min(mn, mpXKNm), zone: 'Inelastic LTB' };
    }
    // Elastic LTB: 台灣 LRFD §7.2.3 式 (7.2-11)
    const lbCm = lbTestMm / 10;
    const mCrTfCm =
      cb *
      (Math.PI / lbCm) *
      Math.sqrt(eTf * iyCm4 * gTf * jCm4 + Math.pow((Math.PI * eTf) / lbCm, 2) * iyCm4 * cwCm6);
    const mCrKNm = (mCrTfCm * KN_PER_TF) / 100;
    return { mn: Math.min(mCrKNm, mpXKNm), zone: 'Elastic LTB' };
  };

  const ltbEval = evalLtbMnKNm(lbMm);
  const mnLtbKNm = ltbEval.mn;
  const ltbZone = ltbEval.zone;

  // Flange Local Buckling (FLB)
  let mnFlbKNm = mpXKNm;
  if (flangeClass === 'Noncompact') {
    mnFlbKNm =
      mpXKNm -
      (mpXKNm - (fLMpa * sec.sxMm3) / 1e6) *
        ((sec.flangeSlenderness - flangeLambdaP) / Math.max(flangeLambdaR - flangeLambdaP, 0.01));
  } else if (flangeClass === 'Slender') {
    const kc = Math.min(Math.max(4 / Math.sqrt(sec.webSlenderness), 0.35), 0.76);
    const fcrFlb =
      sec.category === 'BOX'
        ? Fy * Math.pow(flangeLambdaR / sec.flangeSlenderness, 1.5)
        : (0.9 * E * kc) / (sec.flangeSlenderness * sec.flangeSlenderness);
    mnFlbKNm = Math.min((fcrFlb * sec.sxMm3) / 1e6, mpXKNm);
  }

  const mnxKNm = Math.min(mpXKNm, mnLtbKNm, mnFlbKNm);
  const mcxKNm = applyFactor(mnxKNm, method, 0.9);

  // --- Minor-Axis Flexure (台灣 LRFD §7.2.6 上限 1.5My) ---
  const minorAxisCapFactor = 1.5;
  const mpYKNm = Math.min((Fy * sec.zyMm3) / 1e6, (minorAxisCapFactor * Fy * sec.syMm3) / 1e6);
  let mnyKNm = mpYKNm;
  if (flangeClass === 'Noncompact') {
    mnyKNm =
      mpYKNm -
      (mpYKNm - (fLMpa * sec.syMm3) / 1e6) *
        ((sec.flangeSlenderness - flangeLambdaP) / Math.max(flangeLambdaR - flangeLambdaP, 0.01));
  } else if (flangeClass === 'Slender') {
    const fcrY = (0.69 * E) / (sec.flangeSlenderness * sec.flangeSlenderness);
    mnyKNm = Math.min((fcrY * sec.syMm3) / 1e6, mpYKNm);
  }
  const mcyKNm = applyFactor(mnyKNm, method, 0.9);

  // --- Shear Strength (台灣 LRFD §7.3.2 式 7.3-1～3, kv=5.0, φv=0.90) ---
  const hTw = sec.webSlenderness;
  const awXMm2 = sec.category === 'BOX' ? 2 * (sec.dMm - 2 * sec.tfMm) * sec.twMm : sec.dMm * sec.twMm;
  const awYMm2 = sec.category === 'BOX' ? 2 * (sec.bfMm - 2 * sec.twMm) * sec.tfMm : 2 * sec.bfMm * sec.tfMm * (5 / 6);

  let cv1: number;
  let vnxKN: number;
  let stiffenerReqIcm4: number | undefined;
  const stiffSpacingM = Math.max(input.stiffenerSpacingM ?? 0, 0);
  const hClearMm = Math.max(sec.dMm - 2 * sec.tfMm, 1);
  const aOverH = stiffSpacingM > 0 ? (stiffSpacingM * 1000) / hClearMm : Infinity;
  const kvTw =
    stiffSpacingM > 0 && aOverH <= 3.0 && aOverH <= Math.pow(260 / Math.max(hTw, 1), 2)
      ? 5 + 5 / (aOverH * aOverH)
      : 5.0;
  const webKv: number = kvTw;
  if (stiffSpacingM > 0) {
    const jStiff = Math.max(2.5 / (aOverH * aOverH) - 2, 0.5);
    stiffenerReqIcm4 = stiffSpacingM * 100 * Math.pow(sec.twMm / 10, 3) * jStiff;
  }
  const twLim1 = 50 * Math.sqrt(kvTw / fyTf);
  const twLim2 = 62 * Math.sqrt(kvTw / fyTf);
  const vpXKN = (0.6 * Fy * awXMm2) / 1000;
  if (hTw <= twLim1) {
    cv1 = 1.0;
    vnxKN = vpXKN;
  } else if (hTw <= twLim2) {
    cv1 = twLim1 / hTw;
    vnxKN = vpXKN * cv1;
  } else {
    // 式 (7.3-3)：Vn = (1860 * kv / (h/tw)^2) * Aw (tf, Aw in cm²)
    const vnTf = ((1860 * kvTw) / (hTw * hTw)) * (awXMm2 / 100);
    vnxKN = vnTf * KN_PER_TF;
    cv1 = vpXKN > 0 ? Math.min(1.0, vnxKN / vpXKN) : 1.0;
  }

  const vcxKN = applyFactor(vnxKN, method, 0.9);
  const vnyKN = (0.6 * Fy * awYMm2 * 1.0) / 1000;
  const vcyKN = applyFactor(vnyKN, method, 0.9);

  // --- PMM Interaction (台灣 LRFD §8.2 含二階效應 B1*/B2) ---
  const prKN = Math.abs(input.puKN);
  let b1x: number | undefined;
  let b1y: number | undefined;
  let mrxKNm = Math.abs(input.muxKNm);
  let mryKNm = Math.abs(input.muyKNm);
  if (input.enableSecondOrder && !isTension && prKN > 0) {
    const klx1Mm = Math.max(Math.min(input.kx, 1.0) * input.lxM * 1000, 1);
    const kly1Mm = Math.max(Math.min(input.ky, 1.0) * input.lyM * 1000, 1);
    const pe1xKN = ((Math.PI * Math.PI * E * sec.ixMm4) / (klx1Mm * klx1Mm)) / 1000;
    const pe1yKN = ((Math.PI * Math.PI * E * sec.iyMm4) / (kly1Mm * kly1Mm)) / 1000;
    const calcB1 = (peKN: number): number => {
      const denom = Math.max(1 - prKN / Math.max(peKN, 1e-6), 0.05);
      if (input.transverseLoadCase === 'restrained') return Math.max(0.85 / denom, 1.0);
      if (input.transverseLoadCase === 'unrestrained') return Math.max(1.0 / denom, 1.0);
      // 台灣 LRFD §8.2 式 (8.2-3)：B1* = 0.64/(1 - Pu/Pe1)*(1 - M1/M2) + 0.32*(M1/M2) >= 1.0
      return Math.max((0.64 / denom) * (1 - m1m2) + 0.32 * m1m2, 1.0);
    };
    b1x = calcB1(pe1xKN);
    b1y = calcB1(pe1yKN);
    const b2 = Math.max(input.b2Factor ?? 1.0, 1.0);
    mrxKNm = Math.abs(input.muxKNm) * Math.max(b1x, b2);
    mryKNm = Math.abs(input.muyKNm) * Math.max(b1y, b2);
  }
  const vrxKN = Math.abs(input.vuxKN);
  const vryKN = Math.abs(input.vuyKN);

  // --- Torsion Check (台灣 LRFD §8.3) ---
  const tuKNm = Math.abs(input.tuKNm ?? 0);
  let torsionCapKNm: number | undefined;
  let torsionRatio: number | undefined;
  if (tuKNm > 0) {
    const tnKNm =
      sec.category === 'BOX'
        ? (0.6 * Fy * 2 * Math.max((sec.dMm - sec.tfMm) * (sec.bfMm - sec.twMm), 1) * Math.min(sec.twMm, sec.tfMm)) / 1e6
        : (0.6 * Fy * sec.jMm4) / Math.max(sec.tfMm, sec.twMm, 1) / 1e6;
    torsionCapKNm = 0.9 * tnKNm;
    torsionRatio = torsionCapKNm > 0 ? tuKNm / torsionCapKNm : 99;
  }

  // Inelastic analysis unbraced length limit Lpd (台灣 LRFD §7.2.4 式 7.2-13 / 7.2-14)
  const lpdM = Math.max(
    sec.category === 'BOX'
      ? Math.max(((350 + 210 * m1m2) / fyTf) * ryCm, (210 * ryCm) / fyTf) / 100
      : (((250 + 150 * m1m2) / fyTf) * ryCm) / 100,
    0
  );

  const axialRatio = pcKN > 0 ? prKN / pcKN : 99;
  const flexXRatio = mcxKNm > 0 ? mrxKNm / mcxKNm : 99;
  const flexYRatio = mcyKNm > 0 ? mryKNm / mcyKNm : 99;
  const shearXRatio = vcxKN > 0 ? vrxKN / vcxKN : 99;
  const shearYRatio = vcyKN > 0 ? vryKN / vcyKN : 99;

  const pmmHighAxial = axialRatio >= 0.2;
  const pmmFormula: '式8.2-1a' | '式8.2-1b' = pmmHighAxial ? '式8.2-1a' : '式8.2-1b';
  const pmmRatio = pmmHighAxial
    ? axialRatio + (8 / 9) * (flexXRatio + flexYRatio)
    : axialRatio / 2 + (flexXRatio + flexYRatio);

  const governingRatio = Math.max(pmmRatio, shearXRatio, shearYRatio, torsionRatio ?? 0);
  const overallPass = governingRatio <= 1.0 && seismicDuctilityOk;

  // Build LTB Curve (0 to max(Lr * 1.6, Lb * 1.35))
  const maxLbChartM = Math.max((lrMm / 1000) * 1.65, input.lbM * 1.35, 6);
  const ltbCurve: Array<{ lbM: number; mcKNm: number }> = [];
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const lbValM = (maxLbChartM * i) / steps;
    const mnVal = Math.min(evalLtbMnKNm(lbValM * 1000).mn, mnFlbKNm);
    ltbCurve.push({
      lbM: lbValM,
      mcKNm: applyFactor(mnVal, method, 0.9),
    });
  }

  // Build P-Mx Interaction Envelope Curve (considering current My ratio)
  const pmCurve: Array<{ mxKNm: number; pKN: number }> = [];
  const pSteps = 24;
  for (let i = 0; i <= pSteps; i++) {
    const prFrac = i / pSteps;
    let mxFrac = 0;
    if (prFrac >= 0.2) {
      mxFrac = Math.max(0, (1 - prFrac) * (9 / 8) - flexYRatio);
    } else {
      mxFrac = Math.max(0, 1 - prFrac / 2 - flexYRatio);
    }
    pmCurve.push({
      pKN: prFrac * pcKN,
      mxKNm: Math.min(mxFrac, 1.0) * mcxKNm,
    });
  }

  const pmmCodeRef = `台灣 LRFD §8.2 (${pmmFormula})`;
  const checks: SteelCheckItem[] = [
    {
      id: 'pmm',
      title: `雙軸壓彎互制比 (PMM · ${pmmFormula})`,
      codeRef: pmmCodeRef,
      demand: `Pr/Pc=${axialRatio.toFixed(2)}, Mrx/Mcx=${flexXRatio.toFixed(2)}, Mry/Mcy=${flexYRatio.toFixed(2)}`,
      capacity: '≤ 1.00',
      ratio: pmmRatio,
      pass: pmmRatio <= 1.0,
      note:
        (pmmHighAxial
          ? `Pr/Pc ≥ 0.2，採${pmmFormula}`
          : `Pr/Pc < 0.2，採${pmmFormula}`) +
        (b1x !== undefined ? `（含二階放大 B1x=${b1x.toFixed(2)}, B1y=${b1y?.toFixed(2)}, B2=${(input.b2Factor ?? 1).toFixed(2)}）` : ''),
    },
    {
      id: 'axial',
      title: isTension
        ? tensionRuptureGoverns
          ? '軸向抗拉強度檢核（淨斷面斷裂控制）'
          : '軸向抗拉強度檢核'
        : `軸向抗壓挫屈檢核 (${governingBucklingMode})`,
      codeRef: isTension
        ? tensionRuptureGoverns
          ? '台灣 LRFD §5.2 (式5.2-2, φt=0.75)'
          : '台灣 LRFD §5.2 (式5.2-1, φt=0.90)'
        : sec.category === 'BOX'
          ? '台灣 LRFD §6.6 銲接箱型柱 (式6.6-1～3, φc=0.85)'
          : '台灣 LRFD §6.2 (式6.2-1～4, φc=0.85)',
      demand: formatForce(prKN, unit),
      capacity: `φPn = ${formatForce(pcKN, unit)}`,
      ratio: axialRatio,
      pass: axialRatio <= 1.0,
      note: isTension
        ? `Ag=${(sec.areaMm2 / 100).toFixed(1)} cm², Ae=${(tensionAeMm2 / 100).toFixed(1)} cm²（An/Ag=${(input.netAreaRatio ?? 1).toFixed(2)}, U=${(input.shearLagU ?? 1).toFixed(2)}）`
        : `KL/rx=${klRx.toFixed(1)}, KL/ry=${klRy.toFixed(1)}, λc=${lambdaC.toFixed(2)}, Fcr=${formatStress(fcrMpa, 0)}`,
    },
    {
      id: 'flex-x',
      title: `強軸抗彎與側向扭轉挫屈 (LTB · ${ltbZone})`,
      codeRef: '台灣 LRFD §7.2.2～§7.2.4 (φb=0.90)',
      demand: formatMoment(mrxKNm, unit),
      capacity: `φMnx = ${formatMoment(mcxKNm, unit)}`,
      ratio: flexXRatio,
      pass: flexXRatio <= 1.0,
      note: `Lp=${(lpMm / 1000).toFixed(2)}m, Lr=${(lrMm / 1000).toFixed(2)}m, Lpd=${lpdM.toFixed(2)}m, Lb=${input.lbM.toFixed(2)}m, Cb=${cb.toFixed(2)}, Fr=${formatStress(frMpa, 0)}`,
    },
    {
      id: 'flex-y',
      title: '弱軸抗彎強度檢核',
      codeRef: '台灣 LRFD §7.2.6 (Mn≤1.5My)',
      demand: formatMoment(mryKNm, unit),
      capacity: `φMny = ${formatMoment(mcyKNm, unit)}`,
      ratio: flexYRatio,
      pass: flexYRatio <= 1.0,
    },
    {
      id: 'shear-x',
      title: '腹板強軸抗剪檢核',
      codeRef:
        stiffenerReqIcm4 !== undefined
          ? '台灣 LRFD §7.3.2 / §7.4 (含橫向加勁板)'
          : '台灣 LRFD §7.3.2 (式7.3-1～3, φv=0.90)',
      demand: formatForce(vrxKN, unit),
      capacity: `φVnx = ${formatForce(vcxKN, unit)}`,
      ratio: shearXRatio,
      pass: shearXRatio <= 1.0,
      note: `h/tw=${sec.webSlenderness.toFixed(1)}, Cv1=${cv1.toFixed(2)}, kv=${webKv.toFixed(2)}${stiffenerReqIcm4 !== undefined ? `, 加勁板 Ist≥${stiffenerReqIcm4.toFixed(1)} cm⁴` : ''}`,
    },
    {
      id: 'shear-y',
      title: '弱軸抗剪檢核',
      codeRef: '台灣 LRFD §7.3.2 (φv=0.90)',
      demand: formatForce(vryKN, unit),
      capacity: `φVny = ${formatForce(vcyKN, unit)}`,
      ratio: shearYRatio,
      pass: shearYRatio <= 1.0,
    },
  ];

  if (torsionCapKNm !== undefined && torsionRatio !== undefined) {
    checks.push({
      id: 'torsion',
      title: `構件抗扭強度檢核 (${sec.category === 'BOX' ? '閉合斷面' : '開放斷面'})`,
      codeRef: '台灣 LRFD §8.3 (φT=0.90)',
      demand: `Tu = ${formatMoment(tuKNm, unit)}`,
      capacity: `φTn = ${formatMoment(torsionCapKNm, unit)}`,
      ratio: torsionRatio,
      pass: torsionRatio <= 1.0,
      note: sec.category === 'BOX' ? '閉合斷面剪力流 τ = Tu/(2A0t)' : '開放斷面 St. Venant 扭轉剪應力',
    });
  }

  const slendernessMax = isTension
    ? Math.max((input.lxM * 1000) / sec.rxMm, (input.lyM * 1000) / sec.ryMm)
    : Math.max(klRx, klRy);
  const slendernessLimit = isTension ? 300 : 200;
  const slendernessRatio = slendernessMax / slendernessLimit;
  checks.push({
    id: 'slenderness',
    title: isTension ? '受拉構材長細比檢核 (L/r ≤ 300)' : '受壓構材長細比檢核 (KL/r ≤ 200)',
    codeRef: '台灣 LRFD §4.4',
    demand: `${isTension ? 'L/r' : 'KL/r'} = ${slendernessMax.toFixed(1)}`,
    capacity: `不宜超過 ${slendernessLimit}`,
    ratio: slendernessRatio,
    pass: slendernessMax <= slendernessLimit,
  });

  if (input.seismicDuctility !== 'none' && seismicLimitFlange && seismicLimitWeb) {
    const flgR = sec.flangeSlenderness / seismicLimitFlange;
    const webR = sec.webSlenderness / seismicLimitWeb;
    checks.push({
      id: 'seismic-wt',
      title: `耐震斷面寬厚比檢核 (${input.seismicDuctility === 'hd' ? '高韌性 SMF' : '中韌性 IMF'})`,
      codeRef: '台灣鋼構規範 表13.1',
      demand: `翼板=${sec.flangeSlenderness.toFixed(1)}, 腹板=${sec.webSlenderness.toFixed(1)}`,
      capacity: `限值 ${seismicLimitFlange.toFixed(1)} / ${seismicLimitWeb.toFixed(1)}`,
      ratio: Math.max(flgR, webR),
      pass: seismicDuctilityOk,
    });
  }

  return {
    section: sec,
    material: mat,
    designCode: 'TW_STEEL',
    designMethod: method,
    flangeClass,
    webClass,
    flangeLambdaP,
    flangeLambdaR,
    webLambdaP,
    webLambdaR,
    seismicDuctilityOk,
    seismicLimitFlange,
    seismicLimitWeb,
    klRx,
    klRy,
    feX,
    feY,
    feZ,
    fcrMpa,
    governingBucklingMode,
    pnKN,
    pcKN,
    mpXKNm,
    lpM: lpMm / 1000,
    lrM: lrMm / 1000,
    ltbZone,
    mnLtbKNm,
    mnFlbKNm,
    mnxKNm,
    mcxKNm,
    mnyKNm,
    mcyKNm,
    cv1,
    vnxKN,
    vcxKN,
    vnyKN,
    vcyKN,
    axialRatio,
    flexXRatio,
    flexYRatio,
    shearXRatio,
    shearYRatio,
    pmmFormula,
    pmmRatio,
    governingRatio,
    overallPass,
    checks,
    ltbCurve,
    pmCurve,
    effectiveCb: cb,
    lpdM,
    b1x,
    b1y,
    muxAmplifiedKNm: mrxKNm,
    muyAmplifiedKNm: mryKNm,
    torsionCapKNm,
    torsionRatio,
    webKv,
    stiffenerReqIcm4,
  };
}

/**
 * 2. 梁柱抗彎剛接（含 RBS 削骨式抗彎接頭）設計檢核
 * 依據：台灣鋼構造建築物鋼結構設計技術規範第 13 章（§13.4 特殊抗彎構架 SMF / LRFD §11.2.7）
 */
export function analyzeSteelRbsConnection(
  input: SteelRbsInput,
  unit: SteelUnitSystem
): SteelRbsResult {
  const beamItem = getSteelSectionItem(input.beamSectionId);
  const colItem = getSteelSectionItem(input.columnSectionId);
  const beamSec = computeSectionProperties(beamItem);
  const colSec = computeSectionProperties(colItem);
  const beamMat = getSteelMaterial(input.beamMaterialId);
  const colMat = getSteelMaterial(input.columnMaterialId);

  // RBS Geometric Limits (台灣規範 §13.4.5)
  const aMinMm = 0.5 * beamSec.bfMm;
  const aMaxMm = 0.75 * beamSec.bfMm;
  const bMinMm = 0.65 * beamSec.dMm;
  const bMaxMm = 0.85 * beamSec.dMm;
  const cMinMm = 0.1 * beamSec.bfMm;
  const cMaxMm = 0.25 * beamSec.bfMm;

  const isRbs = input.connectionType === 'RBS';
  const a = isRbs ? input.rbsAMm : 0;
  const b = isRbs ? input.rbsBMm : 0;
  const c = isRbs ? input.rbsCMm : 0;

  const aOk = !isRbs || (a >= aMinMm - 0.5 && a <= aMaxMm + 0.5);
  const bOk = !isRbs || (b >= bMinMm - 0.5 && b <= bMaxMm + 0.5);
  const cOk = !isRbs || (c >= cMinMm - 0.5 && c <= cMaxMm + 0.5);
  const geomOk = aOk && bOk && cOk;

  const cutRadiusMm = isRbs && c > 0 ? (4 * c * c + b * b) / (8 * c) : 0;
  const shMm = isRbs ? a + b / 2 : 0;
  const lhM = Math.max(input.beamClearSpanM - (2 * shMm) / 1000, 1.5);

  // Reduced plastic section modulus Z_RBS
  const zRbsMm3 = isRbs
    ? Math.max(beamSec.zxMm3 - 2 * c * beamSec.tfMm * (beamSec.dMm - beamSec.tfMm), beamSec.zxMm3 * 0.4)
    : beamSec.zxMm3;

  // Strain hardening factor Cpr
  const cpr = Math.min((beamMat.fyMpa + beamMat.fuMpa) / (2 * beamMat.fyMpa), 1.2);

  // Probable maximum moment at plastic hinge Mpr
  const mprKNm = (cpr * beamMat.ry * beamMat.fyMpa * zRbsMm3) / 1e6;

  // Shear at plastic hinge V_RBS
  const vRbsKN = (2 * mprKNm) / lhM + Math.abs(input.vGravityKN);

  // Probable moment at column face Mf
  const mfKNm = mprKNm + vRbsKN * (shMm / 1000);

  // Expected plastic moment of full beam section Mpe = Ry * Fy * Zx
  const mpeBeamKNm = (beamMat.ry * beamMat.fyMpa * beamSec.zxMm3) / 1e6;
  const phiD = 1.0;
  const columnFaceRatio = isRbs ? mfKNm / (phiD * mpeBeamKNm) : 1.0;

  // Strong Column - Weak Beam (SCWB, 台灣規範 §13.4.3)
  const colAxialStressMpa = Math.min(
    (Math.abs(input.colAxialPuKN) * 1000) / colSec.areaMm2,
    colMat.fyMpa * 0.9
  );
  const mpcSingleKNm = (colSec.zxMm3 * Math.max(colMat.fyMpa - colAxialStressMpa, 0)) / 1e6;
  const sumMpcKNm = 2 * mpcSingleKNm;

  const nSides = input.jointSide === 'interior' ? 2 : 1;
  const distToColCenterM = (shMm + colSec.dMm / 2) / 1000;
  const sumMpbKNm = nSides * (mprKNm + vRbsKN * distToColCenterM);
  const scwbRatio = sumMpbKNm > 0 ? sumMpcKNm / sumMpbKNm : 99;
  const scwbOk = scwbRatio >= 1.0;

  // Panel Zone Shear Check (台灣規範 §13.4.4 / LRFD §11.2.7: φv = 0.90)
  const hStoryM = Math.max(input.storyHeightM, 2.5);
  const vColKN = (nSides * (mprKNm + vRbsKN * distToColCenterM)) / hStoryM;
  const pzDemandVuKN = Math.max(
    (nSides * mfKNm) / ((beamSec.dMm - beamSec.tfMm) / 1000) - vColKN,
    0
  );

  const tpzMm =
    (colSec.category === 'BOX' ? 2 * colSec.twMm : colSec.twMm) +
    Math.max(input.doublerPlateThicknessMm, 0);
  const prColOverPy = (Math.abs(input.colAxialPuKN) * 1000) / (colMat.fyMpa * colSec.areaMm2);
  let rvPzKN = 0;
  const basePz = 0.6 * colMat.fyMpa * colSec.dMm * tpzMm;
  const flangeBoost =
    1 + (3 * colSec.bfMm * colSec.tfMm * colSec.tfMm) / (beamSec.dMm * colSec.dMm * tpzMm);
  if (prColOverPy <= 0.75) {
    rvPzKN = (basePz * flangeBoost) / 1000;
  } else {
    rvPzKN = (basePz * flangeBoost * (1.9 - 1.2 * prColOverPy)) / 1000;
  }
  const phiPz = 0.9;
  const pzCapacityVcKN = phiPz * rvPzKN;
  const pzRatio = pzCapacityVcKN > 0 ? pzDemandVuKN / pzCapacityVcKN : 99;

  // Continuity plate / Internal Diaphragm minimum thickness
  const minContinuityPlateMm =
    input.jointSide === 'interior'
      ? Math.max(beamSec.tfMm, 12)
      : Math.max(0.5 * beamSec.tfMm, 10);
  const continuityPlateOk = input.continuityPlateThicknessMm >= minContinuityPlateMm;

  // Beam Web Shear Connection Check for V_RBS (台灣 LRFD §10.2.4 / §10.3.1)
  let webConnCapacityKN = 0;
  if (input.webConnType === 'CJP') {
    const awWeb = (beamSec.dMm - 2 * beamSec.tfMm) * beamSec.twMm;
    webConnCapacityKN = (0.9 * 0.6 * beamMat.fyMpa * awWeb) / 1000;
  } else {
    const boltStrength = getBoltStrengthForCode(input.webBoltGradeId);
    const ab = (Math.PI * input.webBoltDiaMm * input.webBoltDiaMm) / 4;
    const perBolt = (0.75 * boltStrength.fnvMpa * ab) / 1000;
    webConnCapacityKN = perBolt * Math.max(input.webBoltCount, 1);
  }
  const webConnRatio = webConnCapacityKN > 0 ? vRbsKN / webConnCapacityKN : 99;

  const scwbInverseRatio = scwbRatio > 0 ? 1 / scwbRatio : 99;
  const governingRatio = Math.max(
    isRbs ? columnFaceRatio : 0,
    scwbInverseRatio,
    pzRatio,
    webConnRatio
  );
  const overallPass =
    geomOk &&
    (!isRbs || columnFaceRatio <= 1.0) &&
    scwbOk &&
    pzRatio <= 1.0 &&
    continuityPlateOk &&
    webConnRatio <= 1.0;

  const checks: SteelCheckItem[] = [];
  if (isRbs) {
    checks.push({
      id: 'rbs-geom',
      title: 'RBS 削骨幾何尺寸規範限值 (a, b, c)',
      codeRef: '台灣鋼構規範 §13.4.5',
      demand: `a=${a} / b=${b} / c=${c} mm`,
      capacity: `a[${aMinMm.toFixed(0)}~${aMaxMm.toFixed(0)}] · b[${bMinMm.toFixed(0)}~${bMaxMm.toFixed(0)}] · c[${cMinMm.toFixed(0)}~${cMaxMm.toFixed(0)}]`,
      ratio: geomOk ? 0.85 : 1.15,
      pass: geomOk,
      note: `切削圓弧半徑 R = ${cutRadiusMm.toFixed(1)} mm，ZRBS = ${(zRbsMm3 / 1e3).toFixed(0)} cm³`,
    });
    checks.push({
      id: 'rbs-face',
      title: '柱面需求彎矩檢核 (Mf ≤ φd·Mpe)',
      codeRef: '台灣鋼構規範 §13.4.5',
      demand: `Mf = ${formatMoment(mfKNm, unit)}`,
      capacity: `φd·Mpe = ${formatMoment(phiD * mpeBeamKNm, unit)}`,
      ratio: columnFaceRatio,
      pass: columnFaceRatio <= 1.0,
      note: `塑鉸彎矩 Mpr=${formatMoment(mprKNm, unit)}，Cpr=${cpr.toFixed(2)}`,
    });
  }

  checks.push(
    {
      id: 'scwb',
      title: '強柱弱梁檢核 (ΣM*pc / ΣM*pb > 1.0)',
      codeRef: '台灣鋼構規範 §13.4.3',
      demand: `ΣM*pb = ${formatMoment(sumMpbKNm, unit)}`,
      capacity: `ΣM*pc = ${formatMoment(sumMpcKNm, unit)} (比值 ${scwbRatio.toFixed(2)})`,
      ratio: scwbInverseRatio,
      pass: scwbOk,
      note: input.jointSide === 'interior' ? '雙側內柱接頭' : '單側外柱接頭',
    },
    {
      id: 'panel-zone',
      title: '柱腹板接頭區抗剪檢核 (Panel Zone)',
      codeRef: '台灣鋼構規範 §13.4.4 / LRFD §11.2.7 (φv=0.9)',
      demand: `Vu,pz = ${formatForce(pzDemandVuKN, unit)}`,
      capacity: `φRv = ${formatForce(pzCapacityVcKN, unit)}`,
      ratio: pzRatio,
      pass: pzRatio <= 1.0,
      note: `接頭區總腹板厚 tpz = ${tpzMm.toFixed(1)} mm（含補強板 ${input.doublerPlateThicknessMm} mm）`,
    },
    {
      id: 'continuity',
      title: colSec.category === 'BOX' ? '箱型柱內橫隔板厚度檢核' : '柱連續加勁板 (Continuity Plate) 厚度',
      codeRef: '台灣鋼構規範 §13.4.4',
      demand: `規範最小 ${minContinuityPlateMm.toFixed(1)} mm`,
      capacity: `配置 ${input.continuityPlateThicknessMm.toFixed(1)} mm`,
      ratio: minContinuityPlateMm / Math.max(input.continuityPlateThicknessMm, 1),
      pass: continuityPlateOk,
    },
    {
      id: 'web-conn',
      title: `梁腹板抗剪接合 (${input.webConnType === 'CJP' ? '全滲透焊接 CJP' : `高強度螺栓 ${input.webBoltCount}-M${input.webBoltDiaMm}`})`,
      codeRef:
        input.webConnType === 'CJP'
          ? '台灣鋼構規範 §13.4.5 / LRFD §10.2.4'
          : '台灣鋼構規範 §13.4.5 / LRFD §10.3.1',
      demand: `VRBS = ${formatForce(vRbsKN, unit)}`,
      capacity: `φRn = ${formatForce(webConnCapacityKN, unit)}`,
      ratio: webConnRatio,
      pass: webConnRatio <= 1.0,
    }
  );

  return {
    beamSection: beamSec,
    beamMaterial: beamMat,
    colSection: colSec,
    colMaterial: colMat,
    aMinMm,
    aMaxMm,
    bMinMm,
    bMaxMm,
    cMinMm,
    cMaxMm,
    geomOk,
    cutRadiusMm,
    shMm,
    lhM,
    zRbsMm3,
    cpr,
    mprKNm,
    vRbsKN,
    mfKNm,
    mpeBeamKNm,
    columnFaceRatio,
    sumMpcKNm,
    sumMpbKNm,
    scwbRatio,
    scwbOk,
    pzDemandVuKN,
    pzCapacityVcKN,
    pzRatio,
    minContinuityPlateMm,
    continuityPlateOk,
    webConnCapacityKN,
    webConnRatio,
    governingRatio,
    overallPass,
    checks,
  };
}

/**
 * 3. 剪力接合板、偏心高強度螺栓群與角焊道設計檢核
 * 依據：台灣鋼構造建築物鋼結構設計技術規範（LRFD 第 10 章：§10.2 銲接、§10.3 螺栓、§10.4 斷裂與塊狀撕裂、§10.5 連接元件）
 */
export interface GeneratedBoltGeometry {
  layoutMode: BoltLayoutMode;
  bolts: Array<{
    id: string;
    row: number;
    col: number;
    plateXMm: number;
    plateYMm: number;
  }>;
  plateWidthMm: number;
  plateHeightMm: number;
}

/**
 * 依據排布模式（矩形陣列 / 交錯梅花 / 自訂座標）生成接合板局部座標系之螺栓位置與板尺寸
 * 座標定義：
 * - plateXMm：距左側柱面角焊道邊緣之水平距離 (mm，向右為正)
 * - plateYMm：距接合板水平中心線之垂直座標 (mm，向上為正)
 */
export function generateConnectionBoltLayout(
  input: SteelConnectionInput
): GeneratedBoltGeometry {
  const layoutMode: BoltLayoutMode = input.layoutMode ?? 'grid';
  const nRows = Math.max(Math.round(input.boltRows), 1);
  const nCols = Math.max(Math.round(input.boltCols), 1);
  const pitch = Math.max(input.pitchMm, 1);
  const gage = Math.max(input.gageMm, 1);
  const edgeV = Math.max(input.edgeDistVertMm, 10);
  const edgeH = Math.max(input.edgeDistHorizMm, 10);

  if (layoutMode === 'custom' && input.customBolts && input.customBolts.length > 0) {
    const bolts = input.customBolts.map((b, idx) => ({
      id: b.id || `b-${idx + 1}`,
      row: idx + 1,
      col: 1,
      plateXMm: Number.isFinite(b.xMm) ? b.xMm : edgeH,
      plateYMm: Number.isFinite(b.yMm) ? b.yMm : 0,
    }));
    const maxX = Math.max(...bolts.map((b) => b.plateXMm));
    const maxAbsY = Math.max(...bolts.map((b) => Math.abs(b.plateYMm)));
    const autoW = Math.max(maxX + edgeH, 90);
    const autoH = Math.max(2 * maxAbsY + 2 * edgeV, 90);
    const plateWidthMm =
      input.customPlateWidthMm && input.customPlateWidthMm > 0
        ? Math.max(input.customPlateWidthMm, maxX + 10, 60)
        : autoW;
    const plateHeightMm =
      input.customPlateHeightMm && input.customPlateHeightMm > 0
        ? Math.max(input.customPlateHeightMm, 2 * maxAbsY + 20, 60)
        : autoH;
    return { layoutMode: 'custom', bolts, plateWidthMm, plateHeightMm };
  }

  if (layoutMode === 'staggered') {
    const staggerOffset = input.staggerOffsetMm ?? Math.round(pitch / 2);
    const trimOdd = (input.staggerTrimOddCols ?? true) && nRows >= 2 && nCols >= 2;
    const raw: Array<{ id: string; row: number; col: number; plateXMm: number; plateYMm: number }> = [];
    let counter = 1;
    for (let c = 0; c < nCols; c++) {
      const x = edgeH + c * gage;
      if (c % 2 === 1 && trimOdd) {
        const count = nRows - 1;
        for (let r = 0; r < count; r++) {
          const y = ((count - 1) / 2 - r) * pitch + (staggerOffset - pitch / 2);
          raw.push({ id: `b-${counter++}`, row: r + 1, col: c + 1, plateXMm: x, plateYMm: y });
        }
      } else {
        const shift = c % 2 === 1 ? staggerOffset : 0;
        for (let r = 0; r < nRows; r++) {
          const y = ((nRows - 1) / 2 - r) * pitch + shift;
          raw.push({ id: `b-${counter++}`, row: r + 1, col: c + 1, plateXMm: x, plateYMm: y });
        }
      }
    }
    const minY = Math.min(...raw.map((b) => b.plateYMm));
    const maxY = Math.max(...raw.map((b) => b.plateYMm));
    const midY = (minY + maxY) / 2;
    const bolts = raw.map((b) => ({
      ...b,
      plateYMm: Math.round((b.plateYMm - midY) * 10) / 10,
    }));
    const plateWidthMm = (nCols - 1) * gage + 2 * edgeH;
    const plateHeightMm = Math.round((maxY - minY + 2 * edgeV) * 10) / 10;
    return { layoutMode: 'staggered', bolts, plateWidthMm, plateHeightMm };
  }

  // Default rectangular grid
  const plateHeightMm = (nRows - 1) * pitch + 2 * edgeV;
  const plateWidthMm = (nCols - 1) * gage + 2 * edgeH;
  const bolts: Array<{ id: string; row: number; col: number; plateXMm: number; plateYMm: number }> = [];
  let counter = 1;
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols; c++) {
      bolts.push({
        id: `b-${counter++}`,
        row: r + 1,
        col: c + 1,
        plateXMm: edgeH + c * gage,
        plateYMm: ((nRows - 1) / 2 - r) * pitch,
      });
    }
  }
  return { layoutMode: 'grid', bolts, plateWidthMm, plateHeightMm };
}

/** 產生常見自訂螺栓群範本（回傳自訂座標與建議板尺寸） */
export function buildCustomBoltPreset(
  preset: 'from-current' | 'staggered' | 'c-shape' | 'l-shape',
  input: SteelConnectionInput
): { bolts: CustomBoltCoord[]; plateWidthMm: number; plateHeightMm: number } {
  const pitch = Math.max(input.pitchMm, 60);
  const gage = Math.max(input.gageMm, 60);
  const edgeV = Math.max(input.edgeDistVertMm, 35);
  const edgeH = Math.max(input.edgeDistHorizMm, 35);

  if (preset === 'from-current') {
    const geom = generateConnectionBoltLayout(input);
    return {
      bolts: geom.bolts.map((b, idx) => ({
        id: `b-${idx + 1}`,
        xMm: Math.round(b.plateXMm),
        yMm: Math.round(b.plateYMm),
      })),
      plateWidthMm: Math.round(geom.plateWidthMm),
      plateHeightMm: Math.round(geom.plateHeightMm),
    };
  }

  if (preset === 'staggered') {
    const geom = generateConnectionBoltLayout({
      ...input,
      layoutMode: 'staggered',
      boltRows: Math.max(input.boltRows, 4),
      boltCols: Math.max(input.boltCols, 2),
      staggerOffsetMm: Math.round(pitch / 2),
      staggerTrimOddCols: true,
    });
    return {
      bolts: geom.bolts.map((b, idx) => ({
        id: `b-${idx + 1}`,
        xMm: Math.round(b.plateXMm),
        yMm: Math.round(b.plateYMm),
      })),
      plateWidthMm: Math.round(geom.plateWidthMm),
      plateHeightMm: Math.round(geom.plateHeightMm),
    };
  }

  if (preset === 'c-shape') {
    const rows = Math.max(input.boltRows, 5);
    const cols = Math.max(input.boltCols, 2);
    const bolts: CustomBoltCoord[] = [];
    let idx = 1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // Leave inner side middle bolts open (e.g. avoid beam web stiffener or piping)
        const isMiddleRow = r > 0 && r < rows - 1;
        if (c === cols - 1 && isMiddleRow) continue;
        bolts.push({
          id: `b-${idx++}`,
          xMm: Math.round(edgeH + c * gage),
          yMm: Math.round(((rows - 1) / 2 - r) * pitch),
        });
      }
    }
    return {
      bolts,
      plateWidthMm: Math.round((cols - 1) * gage + 2 * edgeH),
      plateHeightMm: Math.round((rows - 1) * pitch + 2 * edgeV),
    };
  }

  // 'l-shape'
  const rows = Math.max(input.boltRows, 4);
  const cols = Math.max(input.boltCols, 3);
  const bolts: CustomBoltCoord[] = [];
  let idx = 1;
  for (let r = 0; r < rows; r++) {
    bolts.push({
      id: `b-${idx++}`,
      xMm: Math.round(edgeH),
      yMm: Math.round(((rows - 1) / 2 - r) * pitch),
    });
  }
  for (let c = 1; c < cols; c++) {
    bolts.push({
      id: `b-${idx++}`,
      xMm: Math.round(edgeH + c * gage),
      yMm: Math.round(-((rows - 1) / 2) * pitch),
    });
  }
  return {
    bolts,
    plateWidthMm: Math.round((cols - 1) * gage + 2 * edgeH),
    plateHeightMm: Math.round((rows - 1) * pitch + 2 * edgeV),
  };
}

/** 依據目前螺栓位置自動貼合接合板尺寸（保持最小邊距並垂直置中） */
export function autoFitPlateToBolts(
  bolts: CustomBoltCoord[],
  edgeH: number,
  edgeV: number
): { bolts: CustomBoltCoord[]; plateWidthMm: number; plateHeightMm: number } {
  if (bolts.length === 0) {
    return { bolts: [], plateWidthMm: 2 * edgeH, plateHeightMm: 2 * edgeV };
  }
  const minX = Math.min(...bolts.map((b) => b.xMm));
  const maxX = Math.max(...bolts.map((b) => b.xMm));
  const minY = Math.min(...bolts.map((b) => b.yMm));
  const maxY = Math.max(...bolts.map((b) => b.yMm));
  const shiftX = edgeH - minX;
  const midY = (minY + maxY) / 2;
  const fitted = bolts.map((b) => ({
    ...b,
    xMm: Math.round((b.xMm + shiftX) * 10) / 10,
    yMm: Math.round((b.yMm - midY) * 10) / 10,
  }));
  const plateWidthMm = Math.max(Math.round(maxX - minX + 2 * edgeH), 80);
  const plateHeightMm = Math.max(Math.round(maxY - minY + 2 * edgeV), 80);
  return { bolts: fitted, plateWidthMm, plateHeightMm };
}

export function analyzeSteelConnection(
  input: SteelConnectionInput,
  method: SteelDesignMethod,
  unit: SteelUnitSystem
): SteelConnectionResult {
  const boltGrade = getBoltGrade(input.boltGradeId);
  const boltStrength = getBoltStrengthForCode(input.boltGradeId);
  const plateMat = getEffectivePlateSteelMaterial(input.plateMaterialId, input.plateThicknessMm);
  const electrode = getWeldElectrode(input.weldElectrodeId);

  const geom = generateConnectionBoltLayout(input);
  const { layoutMode, bolts: rawBolts, plateHeightMm, plateWidthMm } = geom;
  const totalBolts = Math.max(rawBolts.length, 1);
  const db = input.boltDiaMm;
  // 台灣 LRFD 表 10.3-5 標準孔徑為 d + 1.5 mm（淨面積另加 1.5 mm）
  const dh = db + 1.5;
  const netHoleWidth = dh + 1.5;
  const abMm2 = (Math.PI * db * db) / 4;

  // True bolt group centroid in plate-local coordinates
  const centroidXMm =
    rawBolts.reduce((acc, b) => acc + b.plateXMm, 0) / totalBolts;
  const centroidYMm =
    rawBolts.reduce((acc, b) => acc + b.plateYMm, 0) / totalBolts;

  // Actual spacing & edge distances across all bolts
  let minActualSpacingMm = Infinity;
  let maxActualSpacingMm = 0;
  let minSpacingPair: { aId: string; bId: string; distMm: number } | null = null;
  let maxSpacingPair: { aId: string; bId: string; distMm: number } | null = null;

  if (rawBolts.length > 1) {
    // Pairwise minimum center-to-center distance
    for (let i = 0; i < rawBolts.length; i++) {
      for (let j = i + 1; j < rawBolts.length; j++) {
        const dist = Math.hypot(
          rawBolts[i].plateXMm - rawBolts[j].plateXMm,
          rawBolts[i].plateYMm - rawBolts[j].plateYMm
        );
        if (dist < minActualSpacingMm) {
          minActualSpacingMm = dist;
          minSpacingPair = { aId: rawBolts[i].id, bId: rawBolts[j].id, distMm: dist };
        }
      }
    }

    // Maximum adjacent spacing via Prim's MST (accurate for grid, staggered, C/L-shape & custom clusters)
    const n = rawBolts.length;
    const inTree = new Array<boolean>(n).fill(false);
    const bestDist = new Array<number>(n).fill(Infinity);
    const parent = new Array<number>(n).fill(-1);
    inTree[0] = true;
    for (let j = 1; j < n; j++) {
      bestDist[j] = Math.hypot(
        rawBolts[0].plateXMm - rawBolts[j].plateXMm,
        rawBolts[0].plateYMm - rawBolts[j].plateYMm
      );
      parent[j] = 0;
    }
    for (let step = 1; step < n; step++) {
      let nextIdx = -1;
      let dMin = Infinity;
      for (let j = 0; j < n; j++) {
        if (!inTree[j] && bestDist[j] < dMin) {
          dMin = bestDist[j];
          nextIdx = j;
        }
      }
      if (nextIdx === -1) break;
      inTree[nextIdx] = true;
      if (dMin > maxActualSpacingMm) {
        maxActualSpacingMm = dMin;
        maxSpacingPair = {
          aId: rawBolts[parent[nextIdx]].id,
          bId: rawBolts[nextIdx].id,
          distMm: dMin,
        };
      }
      for (let j = 0; j < n; j++) {
        if (!inTree[j]) {
          const d = Math.hypot(
            rawBolts[nextIdx].plateXMm - rawBolts[j].plateXMm,
            rawBolts[nextIdx].plateYMm - rawBolts[j].plateYMm
          );
          if (d < bestDist[j]) {
            bestDist[j] = d;
            parent[j] = nextIdx;
          }
        }
      }
    }

    if (layoutMode === 'grid') {
      const nRows = Math.max(Math.round(input.boltRows), 1);
      const nCols = Math.max(Math.round(input.boltCols), 1);
      maxActualSpacingMm = Math.max(
        nRows > 1 ? input.pitchMm : 0,
        nCols > 1 ? input.gageMm : 0
      );
    }
  } else {
    minActualSpacingMm = 0;
    maxActualSpacingMm = 0;
  }

  const minBoltX = Math.min(...rawBolts.map((b) => b.plateXMm));
  const maxBoltX = Math.max(...rawBolts.map((b) => b.plateXMm));
  const minBoltY = Math.min(...rawBolts.map((b) => b.plateYMm));
  const maxBoltY = Math.max(...rawBolts.map((b) => b.plateYMm));

  const edgeLeftMm = Math.max(minBoltX, 0);
  const edgeRightMm = Math.max(plateWidthMm - maxBoltX, 0);
  const edgeTopMm = Math.max(plateHeightMm / 2 - maxBoltY, 0);
  const edgeBottomMm = Math.max(plateHeightMm / 2 + minBoltY, 0);

  let minActualEdgeMm = Infinity;
  for (const b of rawBolts) {
    const eLeft = b.plateXMm;
    const eRight = plateWidthMm - b.plateXMm;
    const eTop = plateHeightMm / 2 - b.plateYMm;
    const eBot = plateHeightMm / 2 + b.plateYMm;
    minActualEdgeMm = Math.min(minActualEdgeMm, eLeft, eRight, eTop, eBot);
  }
  const maxActualEdgeMm =
    layoutMode === 'grid'
      ? Math.max(input.edgeDistVertMm, input.edgeDistHorizMm)
      : Math.max(edgeLeftMm, edgeRightMm, edgeTopMm, edgeBottomMm);

  const vu = Math.abs(input.vuKN);
  const nu = Math.max(input.nuKN, 0);
  const perBoltTensionKN = nu / totalBolts;

  // Bolt nominal shear capacity (台灣 LRFD §10.3.1 表 10.3-2)
  const fnv = input.boltThreadsInShearPlane
    ? boltStrength.fnvThreadsInMpa
    : boltStrength.fnvMpa;
  const rnShearKN = (fnv * abMm2 * input.shearPlanes) / 1000;
  const phiRnShearKN = applyFactor(rnShearKN, method, 0.75);

  // Bolt hole bearing & tearout on shear tab plate (台灣 LRFD §10.3.9 式 10.3-2)
  const lcEdge = Math.max(minActualEdgeMm - dh / 2, 1);
  const lcInner =
    rawBolts.length > 1 ? Math.max(minActualSpacingMm - dh, 1) : 1e6;
  const lcMin = Math.min(lcEdge, lcInner);
  const rnBearingKN =
    Math.min(
      1.2 * lcMin * input.plateThicknessMm * plateMat.fuMpa,
      2.4 * db * input.plateThicknessMm * plateMat.fuMpa
    ) / 1000;
  const phiRnBearingKN = applyFactor(rnBearingKN, method, 0.75);

  // Slip-critical capacity (台灣 LRFD §10.3.6 式 10.3-1 & §10.3.7 拉剪折減)
  const mu = input.fayingSurfaceClass === 'B' ? 0.5 : 0.33;
  const du = 1.13;
  const hf = 1.0;
  const tbKN = getBoltMinPretensionKN(input.boltGradeId, db);
  const slipTensionFactor =
    nu > 0.01 ? Math.max(1 - nu / (du * tbKN * totalBolts), 0) : 1.0;
  const rnSlipKN = mu * du * hf * tbKN * input.shearPlanes * slipTensionFactor;
  const phiRnSlipKN = applyFactor(rnSlipKN, method, 1.0);

  const phiRnBoltEffKN = input.checkSlipCritical
    ? Math.min(phiRnShearKN, phiRnBearingKN, phiRnSlipKN)
    : Math.min(phiRnShearKN, phiRnBearingKN);

  // Bolt nominal tension capacity (台灣 LRFD §10.3.1 表 10.3-2)
  const rnTensionKN = (boltStrength.fntMpa * abMm2) / 1000;
  const phiRnTensionKN = applyFactor(rnTensionKN, method, 0.75);

  // Eccentric bolt group forces (Exact elastic vector superposition about true centroid)
  const relCoords = rawBolts.map((b) => ({
    ...b,
    dx: b.plateXMm - centroidXMm,
    dy: b.plateYMm - centroidYMm,
  }));
  const sumR2 = relCoords.reduce((acc, pt) => acc + pt.dx * pt.dx + pt.dy * pt.dy, 0);
  const mEccKNmm = vu * Math.abs(input.eccentricityMm);

  let maxBoltShearKN = 0;
  const boltForces: BoltForcePoint[] = relCoords.map((pt) => {
    const directVy = vu / totalBolts;
    const directVx = 0;
    const rotVx = sumR2 > 1e-6 ? (mEccKNmm * pt.dy) / sumR2 : 0;
    const rotVy = sumR2 > 1e-6 ? (mEccKNmm * pt.dx) / sumR2 : 0;
    const vx = directVx + rotVx;
    const vy = directVy + rotVy;
    const resultant = Math.hypot(vx, vy);
    if (resultant > maxBoltShearKN) maxBoltShearKN = resultant;
    return {
      id: pt.id,
      row: pt.row,
      col: pt.col,
      xMm: pt.dx,
      yMm: pt.dy,
      plateXMm: pt.plateXMm,
      plateYMm: pt.plateYMm,
      vxKN: vx,
      vyKN: vy,
      resultantKN: resultant,
      utilization: phiRnBoltEffKN > 0 ? resultant / phiRnBoltEffKN : 99,
    };
  });

  // Combined Tension + Shear Interaction (台灣 LRFD §10.3.4 表 10.3-3 / C10.3-3)
  const shearUtil = phiRnBoltEffKN > 0 ? maxBoltShearKN / phiRnBoltEffKN : 99;
  const tensUtil = phiRnTensionKN > 0 ? perBoltTensionKN / phiRnTensionKN : 0;
  let boltInteractionRatio = shearUtil;
  if (perBoltTensionKN > 0.01) {
    // 表 10.3-3 / 表 C10.3-3 線性互制式：ft <= φFt (φ=0.75, 單位 tf/cm²)
    const abCm2 = abMm2 / 100;
    const fvTfCm2 = maxBoltShearKN / Math.max(input.shearPlanes, 1) / KN_PER_TF / abCm2;
    const ftTfCm2 = perBoltTensionKN / KN_PER_TF / abCm2;
    const slope = input.boltThreadsInShearPlane ? 2.5 : 2.0;
    const [cInt, fCap] =
      boltGrade.id === 'F10T'
        ? [9.8, 7.5]
        : boltGrade.id === 'A325'
          ? [8.19, 6.3]
          : [10.29, 7.9];
    const ftLimitTfCm2 = Math.min(cInt - slope * fvTfCm2, fCap);
    const phiFtTfCm2 = 0.75 * Math.max(ftLimitTfCm2, 0);
    const twTensShearRatio = phiFtTfCm2 > 1e-6 ? ftTfCm2 / phiFtTfCm2 : 99;
    boltInteractionRatio = Math.max(shearUtil, tensUtil, twTensShearRatio);
  }

  // Minimum & maximum spacing / edge distance (台灣 LRFD §10.3.11, §10.3.12 表 10.3-7, §10.3.13)
  const plateEdgeType = input.plateEdgeType ?? 'rolled';
  const corrosionCondition = input.corrosionCondition ?? 'painted';
  const minPitchMm = Math.ceil(3.0 * db);
  const twEdges = getTwBoltMinEdgeDistMm(db);
  const minEdgeMm =
    plateEdgeType === 'sheared' ? twEdges.sheared : twEdges.rolledOrThermal;
  const maxEdgeMm = Math.min(12 * input.plateThicknessMm, 150);
  // §10.3.13 (1) 塗裝/不受腐蝕：min(24t, 300)；(2) 未塗裝暴露耐候鋼：min(14t, 180)
  const maxPitchMm =
    corrosionCondition === 'weathering'
      ? Math.min(14 * input.plateThicknessMm, 180)
      : Math.min(24 * input.plateThicknessMm, 300);
  const spacingOk =
    rawBolts.length <= 1 ||
    (minActualSpacingMm >= minPitchMm - 1e-6 && maxActualSpacingMm <= maxPitchMm + 1e-6);
  const edgeOk =
    minActualEdgeMm >= minEdgeMm - 1e-6 && maxActualEdgeMm <= maxEdgeMm + 1e-6;
  const geometryOk = spacingOk && edgeOk;
  const minPitchRatio =
    rawBolts.length > 1 ? minPitchMm / Math.max(minActualSpacingMm, 0.1) : 0;
  const maxPitchRatio =
    rawBolts.length > 1 ? maxActualSpacingMm / Math.max(maxPitchMm, 1) : 0;
  const minEdgeRatio = minEdgeMm / Math.max(minActualEdgeMm, 0.1);
  const maxEdgeRatio = maxActualEdgeMm / Math.max(maxEdgeMm, 1);
  const geomRatio = Math.max(minPitchRatio, maxPitchRatio, minEdgeRatio, maxEdgeRatio);
  const geomViolations: string[] = [];
  if (rawBolts.length > 1 && minActualSpacingMm < minPitchMm - 1e-6) {
    geomViolations.push(`最小孔距 ${minActualSpacingMm.toFixed(1)} < ${minPitchMm} mm`);
  }
  if (rawBolts.length > 1 && maxActualSpacingMm > maxPitchMm + 1e-6) {
    geomViolations.push(`最大孔距 ${maxActualSpacingMm.toFixed(1)} > ${maxPitchMm} mm`);
  }
  if (minActualEdgeMm < minEdgeMm - 1e-6) {
    geomViolations.push(`最小邊距 ${minActualEdgeMm.toFixed(1)} < ${minEdgeMm} mm`);
  }
  if (maxActualEdgeMm > maxEdgeMm + 1e-6) {
    const overEdges: string[] = [];
    if (edgeLeftMm > maxEdgeMm + 1e-6) overEdges.push(`左 ${edgeLeftMm.toFixed(0)}`);
    if (edgeRightMm > maxEdgeMm + 1e-6) overEdges.push(`右 ${edgeRightMm.toFixed(0)}`);
    if (edgeTopMm > maxEdgeMm + 1e-6) overEdges.push(`上 ${edgeTopMm.toFixed(0)}`);
    if (edgeBottomMm > maxEdgeMm + 1e-6) overEdges.push(`下 ${edgeBottomMm.toFixed(0)}`);
    geomViolations.push(
      `最大邊距超限（${overEdges.join('/')} > ${maxEdgeMm} mm${layoutMode === 'custom' ? '，可點「貼合板尺寸」' : ''}）`
    );
  }

  // Cluster bolts by X-line (tolerance = dh) for accurate net shear & block shear on arbitrary layouts
  const numberedBolts = rawBolts.map((b, idx) => ({
    num: idx + 1,
    id: b.id,
    xMm: b.plateXMm,
    yMm: b.plateYMm,
  }));
  const xClusters: Array<{
    xAvg: number;
    count: number;
    bolts: Array<{ num: number; id: string; xMm: number; yMm: number }>;
  }> = [];
  for (const b of [...numberedBolts].sort((a, c) => a.xMm - c.xMm)) {
    const last = xClusters[xClusters.length - 1];
    if (last && Math.abs(b.xMm - last.xAvg) <= dh) {
      last.xAvg = (last.xAvg * last.count + b.xMm) / (last.count + 1);
      last.count += 1;
      last.bolts.push(b);
    } else {
      xClusters.push({ xAvg: b.xMm, count: 1, bolts: [b] });
    }
  }
  for (const cl of xClusters) {
    cl.bolts.sort((a, c) => c.yMm - a.yMm);
  }
  const controllingNetCluster = xClusters.reduce(
    (best, cl) => (cl.count > best.count ? cl : best),
    xClusters[0] ?? { xAvg: minBoltX, count: 1, bolts: [] }
  );
  const leftmostCluster = xClusters[0] ?? { xAvg: minBoltX, count: 1, bolts: [] };
  const maxBoltsInLine = Math.max(controllingNetCluster.count, 1);
  const leftmostLineCount = Math.max(leftmostCluster.count, 1);
  const distinctColCount = Math.max(xClusters.length, 1);

  // Shear Tab Plate Checks (台灣 LRFD §10.5.2 式 10.5-3 剪力降伏 φ=0.90, 式 10.5-4 剪力斷裂 φ=0.75)
  const agvMm2 = plateHeightMm * input.plateThicknessMm;
  const anvMm2 = Math.max(
    (plateHeightMm - maxBoltsInLine * netHoleWidth) * input.plateThicknessMm,
    1
  );
  const rnGrossShearKN = (0.6 * plateMat.fyMpa * agvMm2) / 1000;
  const rnNetShearKN = (0.6 * plateMat.fuMpa * anvMm2) / 1000;
  const plateGrossShearCapKN = applyFactor(rnGrossShearKN, method, 0.9);
  const plateNetShearCapKN = applyFactor(rnNetShearKN, method, 0.75);

  // Block Shear Rupture (台灣 LRFD §10.4 (3) 式 10.4-3 / 10.4-4)
  const lvBlock = Math.max(plateHeightMm / 2 + maxBoltY, 1);
  const ltBlock = Math.max(plateWidthMm - minBoltX, 1);
  const agvBlock = lvBlock * input.plateThicknessMm;
  const agtBlock = ltBlock * input.plateThicknessMm;
  const anvBlock = Math.max(
    (lvBlock - (leftmostLineCount - 0.5) * netHoleWidth) * input.plateThicknessMm,
    1
  );
  const antBlock = Math.max(
    (ltBlock - (distinctColCount - 0.5) * netHoleWidth) * input.plateThicknessMm,
    1
  );
  let rnBlockKN: number;
  let blockEqNote = '';
  let blockFormulaCase: '10.4-3' | '10.4-4';
  let blockBranchTermKN = 0;
  const fuAnt = plateMat.fuMpa * antBlock;
  const shearRupt = 0.6 * plateMat.fuMpa * anvBlock;
  const upperBound = shearRupt + fuAnt;
  if (fuAnt >= shearRupt) {
    // 式 (10.4-3)：Fu Ant >= 0.6 Fu Anv
    blockFormulaCase = '10.4-3';
    blockBranchTermKN = (0.6 * plateMat.fyMpa * agvBlock + fuAnt) / 1000;
    rnBlockKN = Math.min(blockBranchTermKN, upperBound / 1000);
    blockEqNote = 'Fu·Ant ≥ 0.6Fu·Anv，採式 (10.4-3) 剪力降伏＋張力斷裂';
  } else {
    // 式 (10.4-4)：0.6 Fu Anv >= Fu Ant
    blockFormulaCase = '10.4-4';
    blockBranchTermKN = (shearRupt + plateMat.fyMpa * agtBlock) / 1000;
    rnBlockKN = Math.min(blockBranchTermKN, upperBound / 1000);
    blockEqNote = '0.6Fu·Anv ≥ Fu·Ant，採式 (10.4-4) 剪力斷裂＋張力降伏';
  }
  const blockUpperBoundKN = upperBound / 1000;
  const blockUpperBoundGoverns = blockUpperBoundKN < blockBranchTermKN - 1e-6;
  const blockShearCapKN = applyFactor(rnBlockKN, method, 0.75);

  const tensionRowBolts = numberedBolts
    .filter((b) => Math.abs(b.yMm - maxBoltY) <= dh)
    .sort((a, c) => a.xMm - c.xMm);

  // Fillet Weld Checks (台灣 LRFD §10.2.2 表 10.2-4 & §10.2.4 表 10.2-5)
  const minWeldLegMm =
    input.plateThicknessMm <= 6
      ? 3
      : input.plateThicknessMm <= 12
        ? 5
        : input.plateThicknessMm <= 19
          ? 6
          : 8;
  const maxWeldLegMm =
    input.plateThicknessMm > 6
      ? Number((input.plateThicknessMm - 1.5).toFixed(1))
      : input.plateThicknessMm;
  const weldLegOk = input.weldLegMm >= minWeldLegMm && input.weldLegMm <= maxWeldLegMm;

  const weldEffectiveThroatMm = 0.7071 * input.weldLegMm;
  // 台灣 LRFD 表 10.2-5 填角銲一律採 Fw = 0.6 F_EXX (φ=0.75)，不計入方向強度提升係數
  const fnwMpa = 0.6 * electrode.fexxMpa;
  const rnWeldMetalKN =
    (fnwMpa * weldEffectiveThroatMm * input.weldLengthMm * input.weldSides) / 1000;
  const weldMetalCapKN = applyFactor(rnWeldMetalKN, method, 0.75);
  // 表 10.2-5 註[f] & §10.5.2：同時檢核接合母材剪力面強度 φF_BM = 0.90 × 0.6Fy (LRFD)
  const rnBaseMetalShearKN = (0.6 * plateMat.fyMpa * input.plateThicknessMm * input.weldLengthMm) / 1000;
  const baseMetalShearCapKN = applyFactor(rnBaseMetalShearKN, method, 0.9);
  const weldCapKN = Math.min(weldMetalCapKN, baseMetalShearCapKN);
  const baseMetalGovernsWeld = baseMetalShearCapKN < weldMetalCapKN;

  const weldDemandDirectKN = Math.hypot(vu, nu);
  const weldMomentFactor =
    input.weldLengthMm > 0
      ? Math.sqrt(1 + Math.pow((6 * input.eccentricityMm) / input.weldLengthMm, 2))
      : 1;
  const weldDemandKN = weldDemandDirectKN * weldMomentFactor;
  const weldRatio = weldCapKN > 0 ? weldDemandKN / weldCapKN : 99;

  const grossRatio = plateGrossShearCapKN > 0 ? vu / plateGrossShearCapKN : 99;
  const netRatio = plateNetShearCapKN > 0 ? vu / plateNetShearCapKN : 99;
  const blockRatio = blockShearCapKN > 0 ? vu / blockShearCapKN : 99;

  const plateGoverningMode: 'gross' | 'net' | 'block' =
    blockRatio >= netRatio && blockRatio >= grossRatio
      ? 'block'
      : netRatio >= grossRatio
        ? 'net'
        : 'gross';

  const halfPlateH = plateHeightMm / 2;
  const fmtBoltList = (list: Array<{ num: number }>) =>
    list.length > 0 ? list.map((b) => `#${b.num}`).join(' → ') : '—';

  const plateFailurePaths: SteelConnectionResult['plateFailurePaths'] = {
    dhMm: dh,
    netHoleWidthMm: netHoleWidth,
    plateThicknessMm: input.plateThicknessMm,
    governingMode: plateGoverningMode,
    grossShear: {
      xMm: 0,
      yTopMm: halfPlateH,
      yBotMm: -halfPlateH,
      lengthMm: plateHeightMm,
      agvMm2,
      phi: 0.9,
      rnKN: rnGrossShearKN,
      capKN: plateGrossShearCapKN,
      ratio: grossRatio,
      pass: grossRatio <= 1.0,
      routeDesc: `A-A 垂直全斷面（焊道側 x = 0 mm）：由上板緣 (0, +${halfPlateH.toFixed(0)}) 垂直貫穿至下板緣 (0, -${halfPlateH.toFixed(0)})，全長 H = ${plateHeightMm.toFixed(0)} mm（無開孔扣除）`,
    },
    netShear: {
      xMm: controllingNetCluster.xAvg,
      yTopMm: halfPlateH,
      yBotMm: -halfPlateH,
      lengthMm: plateHeightMm,
      holeCount: maxBoltsInLine,
      bolts: controllingNetCluster.bolts,
      anvMm2,
      phi: 0.75,
      rnKN: rnNetShearKN,
      capKN: plateNetShearCapKN,
      ratio: netRatio,
      pass: netRatio <= 1.0,
      routeDesc: `B-B 垂直淨斷面（最不利螺栓列 x = ${controllingNetCluster.xAvg.toFixed(1)} mm）：上板緣 (y = +${halfPlateH.toFixed(0)}) → 經螺栓 ${fmtBoltList(controllingNetCluster.bolts)} → 下板緣 (y = -${halfPlateH.toFixed(0)})，扣除 ${maxBoltsInLine} 孔 × (dh+1.5 = ${netHoleWidth.toFixed(1)} mm)`,
    },
    blockShear: {
      xShearMm: minBoltX,
      yTopMm: maxBoltY,
      yBotMm: -halfPlateH,
      xRightMm: plateWidthMm,
      lvMm: lvBlock,
      ltMm: ltBlock,
      shearHoleCount: leftmostLineCount,
      tensionHoleCount: distinctColCount,
      shearBolts: leftmostCluster.bolts,
      tensionBolts: tensionRowBolts,
      agvMm2: agvBlock,
      anvMm2: anvBlock,
      agtMm2: agtBlock,
      antMm2: antBlock,
      fuAntKN: fuAnt / 1000,
      shearRuptKN: shearRupt / 1000,
      branchTermKN: blockBranchTermKN,
      upperBoundKN: blockUpperBoundKN,
      upperBoundGoverns: blockUpperBoundGoverns,
      formulaCase: blockFormulaCase,
      eqNote: blockEqNote,
      phi: 0.75,
      rnKN: rnBlockKN,
      capKN: blockShearCapKN,
      ratio: blockRatio,
      pass: blockRatio <= 1.0,
      shearRouteDesc: `C-V 剪力面（垂直線 x = ${minBoltX.toFixed(1)} mm）：由最上角螺栓 (y = ${maxBoltY >= 0 ? '+' : ''}${maxBoltY.toFixed(1)}) 經 ${fmtBoltList(leftmostCluster.bolts)} 向下至下板緣 (y = -${halfPlateH.toFixed(0)})，Lv = ${lvBlock.toFixed(1)} mm，扣 (${leftmostLineCount} - 0.5) 孔`,
      tensionRouteDesc: `C-T 張力面（水平線 y = ${maxBoltY >= 0 ? '+' : ''}${maxBoltY.toFixed(1)} mm）：由最左角螺栓 (x = ${minBoltX.toFixed(1)}) 經 ${fmtBoltList(tensionRowBolts)} 向右至右自由緣 (x = ${plateWidthMm.toFixed(0)})，Lt = ${ltBlock.toFixed(1)} mm，扣 (${distinctColCount} - 0.5) 孔`,
    },
  };

  const governingRatio = Math.max(
    boltInteractionRatio,
    grossRatio,
    netRatio,
    blockRatio,
    weldRatio
  );
  const overallPass = governingRatio <= 1.0 && geometryOk && weldLegOk;

  const geomDemandStr =
    layoutMode === 'grid'
      ? `距 p=${input.pitchMm} / g=${input.gageMm} · 邊距 ${input.edgeDistVertMm}/${input.edgeDistHorizMm} mm`
      : `實測孔距 ${rawBolts.length > 1 ? `${minActualSpacingMm.toFixed(0)}~${maxActualSpacingMm.toFixed(0)}` : '單栓'} · 邊距 ${minActualEdgeMm.toFixed(0)}~${maxActualEdgeMm.toFixed(0)} mm`;

  const checks: SteelCheckItem[] = [
    {
      id: 'bolt-group',
      title: `高強度螺栓群受力檢核 (${totalBolts}-M${db} ${boltGrade.id})`,
      codeRef: '台灣 LRFD §10.3.1 / §10.3.4 / §10.3.6～7',
      demand: `單栓最大 Rmax=${formatForce(maxBoltShearKN, unit)}${perBoltTensionKN > 0 ? ` · T=${formatForce(perBoltTensionKN, unit)}` : ''}`,
      capacity: `有效承載 ${formatForce(phiRnBoltEffKN, unit)}/栓`,
      ratio: boltInteractionRatio,
      pass: boltInteractionRatio <= 1.0,
      note: input.checkSlipCritical
        ? `含摩阻型防滑 (Class ${input.fayingSurfaceClass}, μ=${mu}, Tb=${formatForce(tbKN, unit)}${slipTensionFactor < 0.999 ? `, 拉力折減 ${slipTensionFactor.toFixed(2)}` : ''})：剪力 ${formatForce(phiRnShearKN, unit)} / 承壓 ${formatForce(phiRnBearingKN, unit)} / 防滑 ${formatForce(phiRnSlipKN, unit)}`
        : `承壓型：單栓剪力 ${formatForce(phiRnShearKN, unit)} / 孔壁承壓 ${formatForce(phiRnBearingKN, unit)}${perBoltTensionKN > 0.01 ? '（含表10.3-3拉剪互制）' : ''}`,
    },
    {
      id: 'bolt-geom',
      title: '螺栓孔距與邊距規範限值',
      codeRef: '台灣 LRFD §10.3.11～§10.3.13 (表10.3-7)',
      demand: geomDemandStr,
      capacity: `孔距 [${minPitchMm}~${maxPitchMm}] · 邊距 [${minEdgeMm}~${maxEdgeMm}] mm`,
      ratio: geomRatio,
      pass: geometryOk,
      note: !geometryOk
        ? `超限項目：${geomViolations.join('；')}（標準孔 dh=${dh}mm）`
        : `標準孔 dh=${dh}mm；${plateEdgeType === 'sheared' ? '剪斷邊' : '軋壓/熱切邊'}≥${minEdgeMm}mm；最大邊距≤min(12t,150)；${corrosionCondition === 'weathering' ? '未塗裝耐候鋼≤min(14t,180)' : '塗裝/一般構材≤min(24t,300)'}`,
    },
    {
      id: 'plate-gross',
      title: '接合板全斷面剪力降伏',
      codeRef: '台灣 LRFD §10.5.2 (式10.5-3)',
      demand: formatForce(vu, unit),
      capacity: formatForce(plateGrossShearCapKN, unit),
      ratio: grossRatio,
      pass: grossRatio <= 1.0,
      note: `路線 A-A (x=0 mm)：H=${plateHeightMm.toFixed(0)}×t=${input.plateThicknessMm} ⇒ Agv=${agvMm2.toFixed(0)} mm²`,
    },
    {
      id: 'plate-net',
      title: '接合板淨斷面剪力斷裂',
      codeRef: '台灣 LRFD §10.5.2 (式10.5-4)',
      demand: formatForce(vu, unit),
      capacity: formatForce(plateNetShearCapKN, unit),
      ratio: netRatio,
      pass: netRatio <= 1.0,
      note: `路線 B-B (x=${controllingNetCluster.xAvg.toFixed(0)} mm，經 ${fmtBoltList(controllingNetCluster.bolts)})：扣 ${maxBoltsInLine}×${netHoleWidth.toFixed(1)}mm ⇒ Anv=${anvMm2.toFixed(0)} mm²`,
    },
    {
      id: 'block-shear',
      title: '接合板塊狀剪力撕裂 (Block Shear)',
      codeRef: '台灣 LRFD §10.4 (式10.4-3/4)',
      demand: formatForce(vu, unit),
      capacity: formatForce(blockShearCapKN, unit),
      ratio: blockRatio,
      pass: blockRatio <= 1.0,
      note: `路線 C (剪力面 Lv=${lvBlock.toFixed(0)} / 張力面 Lt=${ltBlock.toFixed(0)} mm)：${blockEqNote}`,
    },
    {
      id: 'weld-cap',
      title: `角焊道強度檢核 (${input.weldSides === 2 ? '雙面' : '單面'} w=${input.weldLegMm}mm × L=${input.weldLengthMm}mm)`,
      codeRef: '台灣 LRFD §10.2.2 / §10.2.4 (表10.2-5)',
      demand: `含偏心等效 ${formatForce(weldDemandKN, unit)}`,
      capacity: `${formatForce(weldCapKN, unit)} (${baseMetalGovernsWeld ? '母材剪力控制' : electrode.id})`,
      ratio: weldRatio,
      pass: weldRatio <= 1.0 && weldLegOk,
      note: weldLegOk
        ? `有效喉厚 te=${weldEffectiveThroatMm.toFixed(1)}mm，焊腳符合 [${minWeldLegMm}~${maxWeldLegMm}] mm（表10.2-5 採 0.6FEXX，無方向提升）`
        : `焊腳尺寸 w=${input.weldLegMm}mm 超出規範建議範圍 [${minWeldLegMm}~${maxWeldLegMm}] mm`,
    },
  ];

  return {
    boltGrade,
    plateMaterial: plateMat,
    weldElectrode: electrode,
    layoutMode,
    totalBolts,
    plateHeightMm,
    plateWidthMm,
    centroidXMm,
    centroidYMm,
    sumR2Mm2: sumR2,
    abMm2,
    phiRnShearKN,
    phiRnBearingKN,
    phiRnSlipKN,
    phiRnBoltEffKN,
    phiRnTensionKN,
    maxBoltShearKN,
    perBoltTensionKN,
    boltInteractionRatio,
    boltForces,
    minPitchMm,
    maxPitchMm,
    minEdgeMm,
    maxEdgeMm,
    minActualSpacingMm: Number.isFinite(minActualSpacingMm) ? minActualSpacingMm : 0,
    maxActualSpacingMm,
    minActualEdgeMm: Number.isFinite(minActualEdgeMm) ? minActualEdgeMm : 0,
    maxActualEdgeMm,
    edgeLeftMm,
    edgeRightMm,
    edgeTopMm,
    edgeBottomMm,
    minSpacingPair,
    maxSpacingPair,
    geomRatio,
    geomViolations,
    geometryOk,
    plateGrossShearCapKN,
    plateNetShearCapKN,
    blockShearCapKN,
    plateFailurePaths,
    minWeldLegMm,
    maxWeldLegMm,
    weldLegOk,
    weldEffectiveThroatMm,
    weldCapKN,
    weldDemandKN,
    weldRatio,
    governingRatio,
    overallPass,
    checks,
  };
}

/**
 * 依據排布模式（雙側對稱 / 四邊環排 / 自由自訂）生成柱底板中心座標系之錨栓位置 (xMm, yMm)
 * 座標定義：
 * - xMm：距底板中心之水平座標 (mm，左側負值為 +Mu 受拉側，右側正值為受壓側)
 * - yMm：距底板中心之垂直座標 (mm，向上為正)
 */
export function generateBasePlateAnchorLayout(
  input: SteelBasePlateInput
): CustomAnchorCoord[] {
  const mode: BasePlateAnchorLayoutMode = input.anchorLayoutMode ?? 'two-side';
  const N = Math.max(input.plateNMm, 100);
  const B = Math.max(input.plateBMm, 100);
  const edgeX = Math.min(Math.max(input.anchorEdgeXMm ?? input.anchorEdgeDistMm, 15), N * 0.45);
  const edgeY = Math.min(Math.max(input.anchorEdgeYMm ?? input.anchorEdgeDistMm, 15), B * 0.45);
  const halfX = N / 2 - edgeX;
  const halfY = B / 2 - edgeY;

  if (mode === 'custom' && input.customAnchors && input.customAnchors.length > 0) {
    const maxAbsX = Math.max(N / 2 - 12, 10);
    const maxAbsY = Math.max(B / 2 - 12, 10);
    return input.customAnchors.map((a, idx) => ({
      id: a.id || `a-${idx + 1}`,
      xMm: Math.round(Math.min(Math.max(Number.isFinite(a.xMm) ? a.xMm : -halfX, -maxAbsX), maxAbsX) * 10) / 10,
      yMm: Math.round(Math.min(Math.max(Number.isFinite(a.yMm) ? a.yMm : 0, -maxAbsY), maxAbsY) * 10) / 10,
    }));
  }

  if (mode === 'perimeter') {
    const nx = Math.max(Math.round(input.anchorColsX ?? 4), 2);
    const ny = Math.max(Math.round(input.anchorRowsY ?? 4), 2);
    const anchors: CustomAnchorCoord[] = [];
    let counter = 1;
    // Left & right edges (including 4 corners)
    for (let iy = 0; iy < ny; iy++) {
      const y = ny === 1 ? 0 : halfY - (2 * halfY * iy) / (ny - 1);
      anchors.push({
        id: `a-${counter++}`,
        xMm: Math.round(-halfX * 10) / 10,
        yMm: Math.round(y * 10) / 10,
      });
      anchors.push({
        id: `a-${counter++}`,
        xMm: Math.round(halfX * 10) / 10,
        yMm: Math.round(y * 10) / 10,
      });
    }
    // Top & bottom intermediate anchors along X (excluding corners)
    for (let ix = 1; ix < nx - 1; ix++) {
      const x = -halfX + (2 * halfX * ix) / (nx - 1);
      anchors.push({
        id: `a-${counter++}`,
        xMm: Math.round(x * 10) / 10,
        yMm: Math.round(halfY * 10) / 10,
      });
      anchors.push({
        id: `a-${counter++}`,
        xMm: Math.round(x * 10) / 10,
        yMm: Math.round(-halfY * 10) / 10,
      });
    }
    return anchors;
  }

  // Default 'two-side': left & right symmetric columns along X, ny anchors along Y
  const ny = Math.max(
    Math.round(input.anchorRowsY ?? Math.max(Math.floor(input.anchorTotalCount / 2), 1)),
    1
  );
  const anchors: CustomAnchorCoord[] = [];
  let counter = 1;
  for (let iy = 0; iy < ny; iy++) {
    const y = ny === 1 ? 0 : halfY - (2 * halfY * iy) / (ny - 1);
    anchors.push({
      id: `a-${counter++}`,
      xMm: Math.round(-halfX * 10) / 10,
      yMm: Math.round(y * 10) / 10,
    });
    anchors.push({
      id: `a-${counter++}`,
      xMm: Math.round(halfX * 10) / 10,
      yMm: Math.round(y * 10) / 10,
    });
  }
  return anchors;
}

/** 產生常見柱底板錨栓群範本（回傳底板中心座標） */
export function buildBasePlateAnchorPreset(
  preset: 'from-current' | 'two-side' | 'perimeter' | 'four-corner' | 'cross-8',
  input: SteelBasePlateInput
): CustomAnchorCoord[] {
  const N = Math.max(input.plateNMm, 100);
  const B = Math.max(input.plateBMm, 100);
  const edgeX = Math.min(Math.max(input.anchorEdgeXMm ?? input.anchorEdgeDistMm, 20), N * 0.45);
  const edgeY = Math.min(Math.max(input.anchorEdgeYMm ?? input.anchorEdgeDistMm, 20), B * 0.45);
  const halfX = Math.round(N / 2 - edgeX);
  const halfY = Math.round(B / 2 - edgeY);

  if (preset === 'from-current') {
    return generateBasePlateAnchorLayout(input).map((a, idx) => ({
      id: `a-${idx + 1}`,
      xMm: Math.round(a.xMm),
      yMm: Math.round(a.yMm),
    }));
  }
  if (preset === 'two-side') {
    return generateBasePlateAnchorLayout({
      ...input,
      anchorLayoutMode: 'two-side',
      anchorRowsY: Math.max(input.anchorRowsY ?? 4, 2),
    });
  }
  if (preset === 'perimeter') {
    return generateBasePlateAnchorLayout({
      ...input,
      anchorLayoutMode: 'perimeter',
      anchorColsX: Math.max(input.anchorColsX ?? 4, 3),
      anchorRowsY: Math.max(input.anchorRowsY ?? 4, 3),
    });
  }
  if (preset === 'four-corner') {
    return [
      { id: 'a-1', xMm: -halfX, yMm: halfY },
      { id: 'a-2', xMm: halfX, yMm: halfY },
      { id: 'a-3', xMm: -halfX, yMm: -halfY },
      { id: 'a-4', xMm: halfX, yMm: -halfY },
    ];
  }
  // 'cross-8': 4 corners + 4 mid-edge anchors (symmetric in X and Y)
  return [
    { id: 'a-1', xMm: -halfX, yMm: halfY },
    { id: 'a-2', xMm: 0, yMm: halfY },
    { id: 'a-3', xMm: halfX, yMm: halfY },
    { id: 'a-4', xMm: -halfX, yMm: 0 },
    { id: 'a-5', xMm: halfX, yMm: 0 },
    { id: 'a-6', xMm: -halfX, yMm: -halfY },
    { id: 'a-7', xMm: 0, yMm: -halfY },
    { id: 'a-8', xMm: halfX, yMm: -halfY },
  ];
}

/** 依台灣 LRFD §10.10.2 決定埋置物接觸面摩擦係數 μ（0.55 / 0.70 / 0.90） */
export function resolveTwContactMu(
  contactType: BasePlateContactType | undefined,
  fallbackMu: number
): { contactType: BasePlateContactType; mu: number } {
  if (contactType === 'embedded') return { contactType: 'embedded', mu: 0.9 };
  if (contactType === 'flush') return { contactType: 'flush', mu: 0.7 };
  if (contactType === 'grout_above') return { contactType: 'grout_above', mu: 0.55 };
  // Legacy fallback: infer closest Taiwan §10.10.2 category if contactSurfaceType was omitted
  if (fallbackMu >= 0.85) return { contactType: 'embedded', mu: fallbackMu };
  if (fallbackMu >= 0.65) return { contactType: 'flush', mu: fallbackMu };
  return { contactType: 'grout_above', mu: fallbackMu > 0 ? fallbackMu : 0.55 };
}

/**
 * 台灣 LRFD §10.10.2 解說(1) 圖 C10.10-1 / C10.10-2：
 * 計算受拉錨栓群 45° 混凝土應力錐在基座表面之有效投影面積 Ap,eff (mm²)
 * 自動扣除各錨栓應力錐重疊部分與超出混凝土基座邊緣 [-N2/2, N2/2] × [-B2/2, B2/2] 之面積
 */
function computeConcreteConeProjectedAreaMm2(
  tensionAnchors: CustomAnchorCoord[],
  hefMm: number,
  pedNMm: number,
  pedBMm: number
): number {
  if (tensionAnchors.length === 0 || hefMm <= 0) return 0;
  const r = hefMm;
  const r2 = r * r;
  const halfN2 = pedNMm / 2;
  const halfB2 = pedBMm / 2;

  const minX = Math.max(-halfN2, Math.min(...tensionAnchors.map((a) => a.xMm - r)));
  const maxX = Math.min(halfN2, Math.max(...tensionAnchors.map((a) => a.xMm + r)));
  const minY = Math.max(-halfB2, Math.min(...tensionAnchors.map((a) => a.yMm - r)));
  const maxY = Math.min(halfB2, Math.max(...tensionAnchors.map((a) => a.yMm + r)));
  if (maxX <= minX || maxY <= minY) return 0;

  const gridN = 64;
  const dx = (maxX - minX) / gridN;
  const dy = (maxY - minY) / gridN;
  const cellArea = dx * dy;
  let insideCount = 0;

  for (let ix = 0; ix < gridN; ix++) {
    const x = minX + (ix + 0.5) * dx;
    for (let iy = 0; iy < gridN; iy++) {
      const y = minY + (iy + 0.5) * dy;
      for (let k = 0; k < tensionAnchors.length; k++) {
        const ddx = x - tensionAnchors[k].xMm;
        const ddy = y - tensionAnchors[k].yMm;
        if (ddx * ddx + ddy * ddy <= r2) {
          insideCount += 1;
          break;
        }
      }
    }
  }
  return insideCount * cellArea;
}

/**
 * 雙向壓彎（Pu + Mux + Muy）剛性底板平衡求解器（混凝土僅受壓纖維 + 錨栓僅受拉彈簧）
 * - 未傳入 lrfdFpMaxMpa：線性三角形彈性開裂斷面分佈
 * - 傳入 lrfdFpMaxMpa：均勻矩形承壓應力塊（達 fpMaxMpa 塑性平台）
 * 求解應力平面 σ(x,y) = c0 + cx*x + cy*y 滿足 ΣRz = Pu, Σ(x·Rz) = +Muy, Σ(y·Rz) = -Mux
 */
function solveBiaxialBasePlate(params: {
  N: number;
  B: number;
  puN: number;
  muxNmm: number;
  muyNmm: number;
  anchors: CustomAnchorCoord[];
  anchorAtMm2: number;
  fcMpa: number;
  lrfdFpMaxMpa?: number;
}): {
  maxBearingStressMpa: number;
  compressionAreaRatio: number;
  bearingLengthXMm: number;
  bearingLengthBMm: number;
  bearingPlaneC0: number;
  bearingPlaneCx: number;
  bearingPlaneCy: number;
  anchorTensionsKN: number[];
  totalTensionKN: number;
} {
  const { N, B, puN, muxNmm, muyNmm, anchors, anchorAtMm2, fcMpa, lrfdFpMaxMpa } = params;
  const useLrfdBlock = typeof lrfdFpMaxMpa === 'number' && lrfdFpMaxMpa > 0;
  const fpCap = lrfdFpMaxMpa ?? 0;
  const sYield = useLrfdBlock ? Math.max(0.08 * fpCap, 0.5) : 1;
  const kCompElas = useLrfdBlock ? fpCap / sYield : 1;
  const kCompHard = 0.015;

  const gridN = 24;
  const dx = N / gridN;
  const dy = B / gridN;
  const dA = dx * dy;
  const ecMpa = 4700 * Math.sqrt(Math.max(fcMpa, 15));
  const modularRatio = 200000 / Math.max(ecMpa, 10000);
  const kAnchor = modularRatio * anchorAtMm2;

  const fibersX: number[] = [];
  const fibersY: number[] = [];
  for (let ix = 0; ix < gridN; ix++) {
    const x = -N / 2 + (ix + 0.5) * dx;
    for (let iy = 0; iy < gridN; iy++) {
      const y = -B / 2 + (iy + 0.5) * dy;
      fibersX.push(x);
      fibersY.push(y);
    }
  }
  const nFibers = fibersX.length;

  // 右手定則外力座標系（+X 向右、+Y 向上、+Z 出紙面向上）：
  //   ΣRz = +Pu          （+Pu 向下壓、-Pu 向上拉）
  //   Σ(y·Rz) = -Mux     （+Mux 繞 +X 軸右手定則：-Y 下側受壓、+Y 上側受拉）
  //   Σ(x·Rz) = +Muy     （+Muy 繞 +Y 軸右手定則：+X 右側受壓、-X 左側受拉）
  const targetX = muyNmm;
  const targetY = -muxNmm;

  const area = N * B;
  const ixPlate = (B * Math.pow(N, 3)) / 12; // ∫ x² dA
  const iyPlate = (N * Math.pow(B, 3)) / 12; // ∫ y² dA
  const anchorKTotal = Math.max(anchors.length * kAnchor, 1);
  let c0 = puN >= 0 ? (useLrfdBlock ? Math.min(puN / area, fpCap) / kCompElas : puN / area) : puN / anchorKTotal;
  let cx = targetX / (ixPlate * kCompElas);
  let cy = targetY / (iyPlate * kCompElas);

  const evalResiduals = (v0: number, vx: number, vy: number) => {
    let fP = 0;
    let fX = 0; // Σ(x · Rz) -> targetX = +Muy
    let fY = 0; // Σ(y · Rz) -> targetY = -Mux
    let j00 = 0, j01 = 0, j02 = 0;
    let j11 = 0, j12 = 0, j22 = 0;

    for (let i = 0; i < nFibers; i++) {
      const x = fibersX[i];
      const y = fibersY[i];
      const s = v0 + vx * x + vy * y;
      if (s > 0) {
        let sig = s;
        let dSig = 1;
        if (useLrfdBlock) {
          if (s <= sYield) {
            sig = kCompElas * s;
            dSig = kCompElas;
          } else {
            sig = fpCap + kCompHard * (s - sYield);
            dSig = kCompHard;
          }
        }
        const f = sig * dA;
        const df = dSig * dA;
        fP += f;
        fX += f * x;
        fY += f * y;
        j00 += df;
        j01 += df * x;
        j02 += df * y;
        j11 += df * x * x;
        j12 += df * x * y;
        j22 += df * y * y;
      }
    }
    for (let i = 0; i < anchors.length; i++) {
      const x = anchors[i].xMm;
      const y = anchors[i].yMm;
      const s = v0 + vx * x + vy * y;
      if (s < 0) {
        const f = s * kAnchor;
        fP += f;
        fX += f * x;
        fY += f * y;
        j00 += kAnchor;
        j01 += kAnchor * x;
        j02 += kAnchor * y;
        j11 += kAnchor * x * x;
        j12 += kAnchor * x * y;
        j22 += kAnchor * y * y;
      }
    }
    const r0 = fP - puN;
    const r1 = fX - targetX;
    const r2 = fY - targetY;
    return { r0, r1, r2, j00, j01, j02, j11, j12, j22 };
  };

  const scaleP = Math.max(Math.abs(puN), 1e4);
  const scaleX = Math.max(Math.abs(targetX), scaleP * N * 0.1, 1e6);
  const scaleY = Math.max(Math.abs(targetY), scaleP * B * 0.1, 1e6);

  const errNorm = (r0: number, r1: number, r2: number) =>
    Math.hypot(r0 / scaleP, r1 / scaleX, r2 / scaleY);

  // Damped Newton-Raphson iterations
  const maxIter = useLrfdBlock ? 60 : 40;
  for (let iter = 0; iter < maxIter; iter++) {
    const res = evalResiduals(c0, cx, cy);
    const curErr = errNorm(res.r0, res.r1, res.r2);
    if (curErr < 1e-5) break;

    const reg0 = 1e-6 * area;
    const reg1 = 1e-6 * ixPlate;
    const reg2 = 1e-6 * iyPlate;
    const a00 = res.j00 + reg0;
    const a01 = res.j01;
    const a02 = res.j02;
    const a11 = res.j11 + reg1;
    const a12 = res.j12;
    const a22 = res.j22 + reg2;

    const det =
      a00 * (a11 * a22 - a12 * a12) -
      a01 * (a01 * a22 - a12 * a02) +
      a02 * (a01 * a12 - a11 * a02);
    if (Math.abs(det) < 1e-18) break;

    const b0 = -res.r0;
    const b1 = -res.r1;
    const b2 = -res.r2;

    const d0 =
      (b0 * (a11 * a22 - a12 * a12) -
        a01 * (b1 * a22 - a12 * b2) +
        a02 * (b1 * a12 - a11 * b2)) /
      det;
    const d1 =
      (a00 * (b1 * a22 - a12 * b2) -
        b0 * (a01 * a22 - a12 * a02) +
        a02 * (a01 * b2 - b1 * a02)) /
      det;
    const d2 =
      (a00 * (a11 * b2 - b1 * a12) -
        a01 * (a01 * b2 - b1 * a02) +
        b0 * (a01 * a12 - a11 * a02)) /
      det;

    let alpha = 1.0;
    for (let ls = 0; ls < 14; ls++) {
      const nextRes = evalResiduals(c0 + alpha * d0, cx + alpha * d1, cy + alpha * d2);
      if (errNorm(nextRes.r0, nextRes.r1, nextRes.r2) < curErr || alpha < 0.005) {
        c0 += alpha * d0;
        cx += alpha * d1;
        cy += alpha * d2;
        break;
      }
      alpha *= 0.5;
    }
  }

  // Extract peak bearing stress, compressed area ratio & effective lengths
  const evalConcreteStress = (s: number) => {
    if (s <= 0) return 0;
    if (!useLrfdBlock) return s;
    return s <= sYield ? kCompElas * s : fpCap + kCompHard * (s - sYield);
  };
  const cornerStresses = [
    evalConcreteStress(c0 + cx * (N / 2) + cy * (B / 2)),
    evalConcreteStress(c0 + cx * (N / 2) - cy * (B / 2)),
    evalConcreteStress(c0 - cx * (N / 2) + cy * (B / 2)),
    evalConcreteStress(c0 - cx * (N / 2) - cy * (B / 2)),
  ];
  const maxBearingStressMpa = Math.max(...cornerStresses, 0);

  let compCount = 0;
  let minCompX = N / 2;
  let maxCompX = -N / 2;
  let minCompY = B / 2;
  let maxCompY = -B / 2;
  for (let i = 0; i < nFibers; i++) {
    const x = fibersX[i];
    const y = fibersY[i];
    if (c0 + cx * x + cy * y > 0) {
      compCount += 1;
      if (x - dx / 2 < minCompX) minCompX = x - dx / 2;
      if (x + dx / 2 > maxCompX) maxCompX = x + dx / 2;
      if (y - dy / 2 < minCompY) minCompY = y - dy / 2;
      if (y + dy / 2 > maxCompY) maxCompY = y + dy / 2;
    }
  }
  const compressionAreaRatio = compCount / nFibers;
  const bearingLengthXMm = compCount > 0 ? Math.max(maxCompX - minCompX, 10) : 0;
  const bearingLengthBMm = compCount > 0 ? Math.max(maxCompY - minCompY, 10) : 0;

  const anchorTensionsKN = anchors.map((a) => {
    const s = c0 + cx * a.xMm + cy * a.yMm;
    return s < 0 ? (-s * kAnchor) / 1000 : 0;
  });
  const totalTensionKN = anchorTensionsKN.reduce((acc, t) => acc + t, 0);

  return {
    maxBearingStressMpa,
    compressionAreaRatio,
    bearingLengthXMm,
    bearingLengthBMm,
    bearingPlaneC0: c0,
    bearingPlaneCx: cx,
    bearingPlaneCy: cy,
    anchorTensionsKN,
    totalTensionKN,
  };
}

/**
 * LRFD 單向壓彎（或純彎）均勻矩形承壓應力塊解析解（對齊 AISC Design Guide 1 §3.3）
 * - 小偏心（Pu > 0 且 e ≤ e_crit）：Y = L - 2e，均勻承壓 fp = Pu / (W·Y) ≤ fp,max，Tu = 0
 * - 大偏心／純彎（Pu ≤ 0 或 e > e_crit）：Y² - 2(f + L/2)Y + 2(Pu·f + M)/qmax = 0（DG1 式 3.3.14），
 *   受壓長度 Y 與中性軸隨彎矩 M 增大向內擴張移動。
 */
function solveLrfdUniaxialBasePlate(params: {
  axis: 'X' | 'Y'; // 'X' = 繞 Y 軸彎矩 Muy（沿 X 方向壓彎）；'Y' = 繞 X 軸彎矩 Mux（沿 Y 方向壓彎）
  N: number;
  B: number;
  puN: number;
  mSignedNmm: number; // axis 'X' 傳入 +Muy；axis 'Y' 傳入 -Mux（正值代表 +座標側受壓、-座標側受拉）
  anchors: CustomAnchorCoord[];
  fpMaxMpa: number;
}): {
  maxBearingStressMpa: number;
  compressionAreaRatio: number;
  bearingLengthXMm: number;
  bearingLengthBMm: number;
  bearingPlaneC0: number;
  bearingPlaneCx: number;
  bearingPlaneCy: number;
  anchorTensionsKN: number[];
  totalTensionKN: number;
} {
  const { axis, N, B, puN, mSignedNmm, anchors, fpMaxMpa } = params;
  const L = axis === 'X' ? N : B;
  const W = axis === 'X' ? B : N;
  const sgn: 1 | -1 = mSignedNmm >= 0 ? 1 : -1;
  const M = Math.abs(mSignedNmm);
  const qMax = fpMaxMpa * W;
  const getCoord = (a: CustomAnchorCoord) => (axis === 'X' ? a.xMm : a.yMm);

  // 1. 小偏心受壓（Pu > 0 且 e ≤ e_crit）：無錨栓拉力，受壓區長度 Y = L - 2e
  if (puN > 1e-3) {
    const e = M / puN;
    const eCrit = Math.max(L / 2 - puN / (2 * qMax), 0);
    if (e <= eCrit + 1e-6) {
      const Y = Math.max(Math.min(L - 2 * e, L), 1);
      const fp = puN / (W * Y);
      const xNA = sgn * (L / 2 - Y);
      let cu = 0;
      let c0 = fp;
      if (Y < L - 0.5) {
        cu = (sgn * fp) / Y;
        c0 = -cu * xNA;
      } else if (M > 1e-3) {
        const S = (W * L * L) / 6;
        cu = (sgn * (M / S)) / (L / 2);
        c0 = puN / (L * W);
      }
      return {
        maxBearingStressMpa: fp,
        compressionAreaRatio: Math.min(Y / L, 1),
        bearingLengthXMm: axis === 'X' ? Y : N,
        bearingLengthBMm: axis === 'Y' ? Y : B,
        bearingPlaneC0: c0,
        bearingPlaneCx: axis === 'X' ? cu : 0,
        bearingPlaneCy: axis === 'Y' ? cu : 0,
        anchorTensionsKN: anchors.map(() => 0),
        totalTensionKN: 0,
      };
    }
  }

  // 2. 大偏心壓彎／純彎（AISC DG1 式 3.3.14）：受壓側均勻達 fp,max，由受拉側錨栓平衡
  const tensSideAnchors = anchors.filter((a) => sgn * getCoord(a) < -1e-3);
  const fallbackF = L * 0.4;
  let fEff =
    tensSideAnchors.length > 0
      ? tensSideAnchors.reduce((acc, a) => acc + Math.abs(getCoord(a)), 0) / tensSideAnchors.length
      : fallbackF;

  let Y = 0;
  let fp = fpMaxMpa;
  let TuN = 0;
  let xNA = sgn * (L / 2);
  let anchorTensionsN = anchors.map(() => 0);

  for (let iter = 0; iter < 5; iter++) {
    const bTerm = fEff + L / 2;
    const rhs = puN * fEff + M;
    if (rhs <= 1e-3) {
      Y = 0;
      fp = 0;
      TuN = Math.max(-puN, 0);
      xNA = sgn * (L / 2);
      anchorTensionsN = anchors.map(() => TuN / Math.max(anchors.length, 1));
      break;
    }
    const disc = bTerm * bTerm - (2 * rhs) / qMax;
    if (disc >= 0) {
      Y = Math.max(bTerm - Math.sqrt(disc), 1e-2);
      fp = fpMaxMpa;
      TuN = Math.max(qMax * Y - puN, 0);
    } else {
      Y = bTerm;
      const qReq = (2 * rhs) / (bTerm * bTerm);
      fp = qReq / W;
      TuN = Math.max(qReq * Y - puN, 0);
    }
    xNA = sgn * (L / 2 - Y);

    // 僅對受拉側（sgn * coord < 0）且位於中性軸受拉側之錨栓分配拉力（依距中性軸距離比例）
    const weights = anchors.map((a) => {
      const coord = getCoord(a);
      if (sgn * coord >= -1e-3) return 0;
      return Math.max(sgn * (xNA - coord), 0);
    });
    const sumW = weights.reduce((acc, w) => acc + w, 0);
    if (sumW > 1e-6 && TuN > 1e-3) {
      anchorTensionsN = weights.map((w) => (TuN * w) / sumW);
      const nextF =
        anchors.reduce((acc, a, i) => acc + anchorTensionsN[i] * (-sgn * getCoord(a)), 0) / TuN;
      if (Math.abs(nextF - fEff) < 0.05) break;
      fEff = Math.max(nextF, 10);
    } else {
      anchorTensionsN = anchors.map(() => 0);
      break;
    }
  }

  const cu = Y > 1e-3 ? (sgn * fp) / Y : 0;
  const c0 = Y > 1e-3 ? -cu * xNA : -1.0;

  return {
    maxBearingStressMpa: fp,
    compressionAreaRatio: Math.min(Y / L, 1),
    bearingLengthXMm: axis === 'X' ? Y : Y > 0 ? N : 0,
    bearingLengthBMm: axis === 'Y' ? Y : Y > 0 ? B : 0,
    bearingPlaneC0: c0,
    bearingPlaneCx: axis === 'X' ? cu : 0,
    bearingPlaneCy: axis === 'Y' ? cu : 0,
    anchorTensionsKN: anchorTensionsN.map((t) => t / 1000),
    totalTensionKN: TuN / 1000,
  };
}

/**
 * 4. 柱底板 (Base Plate) 與基礎錨栓 (Anchor Rod) 雙向載重設計檢核
 * 依據：台灣鋼構造建築物鋼結構設計技術規範 §10.9、§10.10（含表 10.3-2 / 表 10.3-3）與 112 年《混凝土結構設計規範》第十七章（§17.1～§17.11）
 */
export function analyzeSteelBasePlate(
  input: SteelBasePlateInput,
  method: SteelDesignMethod,
  unit: SteelUnitSystem
): SteelBasePlateResult {
  const colItem = getSteelSectionItem(input.columnSectionId);
  const colSec = computeSectionProperties(colItem);
  const plateMat = getEffectivePlateSteelMaterial(input.plateMaterialId, input.plateThicknessMm);
  const anchorGrade = getAnchorRodEffectiveStrength(input.anchorGradeId, input.anchorDiaMm);

  const columnOrientation: BasePlateColumnOrientation = input.columnOrientation ?? 'X';
  const anchorLayoutMode: BasePlateAnchorLayoutMode = input.anchorLayoutMode ?? 'two-side';
  const shearTransferMode: BasePlateShearMode = input.shearTransferMode ?? 'anchor_only';
  const threadsInShearPlane = input.anchorThreadsInShearPlane ?? true;
  const { contactType: contactSurfaceType, mu: effectiveMu } = resolveTwContactMu(
    input.contactSurfaceType,
    input.frictionCoeff
  );

  // Column effective dimensions along N (X-dir) and B (Y-dir) depending on orientation
  const isRotatedY = columnOrientation === 'Y';
  const dAlongN = isRotatedY ? colSec.bfMm : colSec.dMm;
  const bAlongB = isRotatedY ? colSec.dMm : colSec.bfMm;

  const N = Math.max(input.plateNMm, dAlongN + 40);
  const B = Math.max(input.plateBMm, bAlongB + 40);
  const plateAreaMm2 = N * B;
  const pedN = Math.max(input.pedestalNMm, N);
  const pedB = Math.max(input.pedestalBMm, B);
  const pedHeightMm = Math.max(
    input.pedestalHeightMm ?? Math.max(input.anchorEmbedmentMm + 200, 600),
    150
  );

  // 無收縮水泥砂漿層厚度 tg 與與混凝土基座接觸面尺寸 Ng × Bg（無灌漿層時退化為鋼底板 N × B）
  const groutThicknessMm =
    input.groutThicknessMm !== undefined
      ? Math.max(0, input.groutThicknessMm)
      : contactSurfaceType === 'grout_above'
        ? 50
        : 0;
  const groutNMm =
    groutThicknessMm > 0
      ? Math.min(Math.max(input.groutNMm ?? N + 2 * groutThicknessMm, N), pedN)
      : N;
  const groutBMm =
    groutThicknessMm > 0
      ? Math.min(Math.max(input.groutBMm ?? B + 2 * groutThicknessMm, B), pedB)
      : B;

  // 承載面積 A1 採鋼柱底板接觸面面積 N × B；
  // 截頭錐面積 A2 依台灣混凝土規範 圖 R22.8.3.2（1 垂直 : 2 水平、平面四角 45°）完全包含於基座內之最大面積
  const a1Mm2 = N * B;
  const a2SpreadMm = Math.max(
    Math.min((pedN - N) / 2, (pedB - B) / 2, 2 * pedHeightMm),
    0
  );
  const a2NMm = N + 2 * a2SpreadMm;
  const a2BMm = B + 2 * a2SpreadMm;
  const a2Mm2 = Math.max(a2NMm * a2BMm, a1Mm2);
  const sqrtA2A1 = Math.min(Math.sqrt(a2Mm2 / a1Mm2), 2.0);

  // Generate actual anchor layout in plate-center coordinates (xMm, yMm)
  const anchors = generateBasePlateAnchorLayout({ ...input, plateNMm: N, plateBMm: B });
  const totalAnchorCount = Math.max(anchors.length, 1);

  // Biaxial shears & shear lug eccentric moment (§10.10.2 解說(7) & §17.11.2 — 含無收縮水泥層厚 tg)
  const vuXKN = input.vuKN;
  const vuYKN = input.vuyKN ?? 0;
  const vuResultantKN = Math.hypot(vuXKN, vuYKN);
  const shearLugDepthMm = Math.max(input.shearLugDepthMm ?? 150, 50);
  const hefSlMm = Math.max(shearLugDepthMm - groutThicknessMm, 25);
  const lugEccArmM = (groutThicknessMm + hefSlMm / 2 + input.plateThicknessMm) / 1000;
  const shearLugEccentricMomentKNm =
    shearTransferMode === 'shear_lug' ? vuResultantKN * lugEccArmM : 0;

  // 右手定則外力彎矩（+X向右、+Y向上、+Z出紙面）：
  // 剪力榫偏心彎矩 r × V = (0,0,+e_lug) × (Vux, Vuy, 0) = (-e_lug·Vuy, +e_lug·Vux, 0)
  const muXRawKNm = input.muKNm;
  const muYRawKNm = input.muyKNm ?? 0;
  const muXKNm =
    shearTransferMode === 'shear_lug'
      ? muXRawKNm - vuYKN * lugEccArmM
      : muXRawKNm;
  const muYKNm =
    shearTransferMode === 'shear_lug'
      ? muYRawKNm + vuXKN * lugEccArmM
      : muYRawKNm;
  const hasMux = Math.abs(muXKNm) > 1e-3;
  const hasMuy = Math.abs(muYKNm) > 1e-3;
  const isBiaxialMoment = hasMux && hasMuy;

  // Anchor rod areas: Ab (nominal) & At = Avf ≈ 0.75 Ab (threaded net tensile area per TW LRFD §10.3.3 & §10.10.2)
  const anchorAreaMm2 = (Math.PI * input.anchorDiaMm * input.anchorDiaMm) / 4;
  const anchorTensionAreaAtMm2 = 0.75 * anchorAreaMm2;

  // Concrete bearing strength fp_max (台灣 LRFD §10.9: φc = 0.60)
  const fpNominalMpa = 0.85 * input.concreteFcMpa * sqrtA2A1;
  const fpMaxMpa = 0.6 * fpNominalMpa;

  const puSignedN = input.puKN * 1000; // 壓正 (+)、拉負 (-)
  const puAbsN = Math.max(Math.abs(puSignedN), 1);
  const muXSignedNmm = muXKNm * 1e6; // 繞 +X 軸 (+Mux => -Y受壓、+Y受拉；-Mux => +Y受壓、-Y受拉)
  const muYSignedNmm = muYKNm * 1e6; // 繞 +Y 軸 (+Muy => +X受壓、-X受拉；-Muy => -X受壓、+X受拉)
  // 偏心距：ex = |Muy|/Pu（沿 X 方向偏心，由繞 Y 軸彎矩產生）；ey = |Mux|/Pu（沿 Y 方向偏心，由繞 X 軸彎矩產生）
  const eccentricityMm = Math.abs(muYSignedNmm) / puAbsN;
  const eccentricityYMm = Math.abs(muXSignedNmm) / puAbsN;

  // Critical eccentricity along X & Y
  const qMaxX_NPerMm = fpMaxMpa * B;
  const qMaxY_NPerMm = fpMaxMpa * N;
  const eCritXMm = puSignedN > 0 ? Math.max(N / 2 - puSignedN / (2 * qMaxX_NPerMm), 0) : 0;
  const eCritYMm = puSignedN > 0 ? Math.max(B / 2 - puSignedN / (2 * qMaxY_NPerMm), 0) : 0;
  const eCritMm = hasMux && !hasMuy ? eCritYMm : eCritXMm;

  // Reference tension-side anchors following Right-Hand Rule (+Mux => -Y壓/+Y拉, +Muy => +X壓/-X拉)
  const pickRefTensAnchorsX = (compSignX: 1 | -1) => {
    const tensSide = anchors.filter((a) => compSignX * a.xMm < -1e-3);
    if (tensSide.length > 0) return tensSide;
    const extX = compSignX > 0 ? Math.min(...anchors.map((a) => a.xMm)) : Math.max(...anchors.map((a) => a.xMm));
    return anchors.filter((a) => Math.abs(a.xMm - extX) <= 1.0);
  };
  const pickRefTensAnchorsY = (compSignY: 1 | -1) => {
    const tensSide = anchors.filter((a) => compSignY * a.yMm < -1e-3);
    if (tensSide.length > 0) return tensSide;
    const extY = compSignY > 0 ? Math.min(...anchors.map((a) => a.yMm)) : Math.max(...anchors.map((a) => a.yMm));
    return anchors.filter((a) => Math.abs(a.yMm - extY) <= 1.0);
  };

  const defaultCompSignX: 1 | -1 = muYKNm < -1e-3 ? -1 : 1; // +Muy => +X壓 / -X拉；-Muy => -X壓 / +X拉
  const defaultCompSignY: 1 | -1 = muXKNm >= -1e-3 ? -1 : 1; // +Mux => -Y壓 / +Y拉；-Mux => +Y壓 / -Y拉
  const refTensAnchorsFallback =
    hasMux && !hasMuy
      ? pickRefTensAnchorsY(defaultCompSignY)
      : pickRefTensAnchorsX(defaultCompSignX);

  let fMm = Math.max(N / 2 - input.anchorEdgeDistMm, dAlongN * 0.35);
  let caseLabel: SteelBasePlateResult['caseLabel'] = '純壓／同心受壓';
  let bearingLengthYMm = N;
  let bearingLengthBMm = B;
  let bearingStressMpa = Math.max(puSignedN, 0) / plateAreaMm2;
  let compressionAreaRatio = puSignedN > 1e-3 ? 1.0 : 0.0;
  let bearingPlaneC0 = puSignedN > 1e-3 ? puSignedN / plateAreaMm2 : puSignedN < -1e-3 ? -1.0 : 0;
  let bearingPlaneCx = 0;
  let bearingPlaneCy = 0;
  let tensionForceTuKN = 0;
  let anchorTensionsKN: number[] = anchors.map(() => 0);

  if (!hasMux && !hasMuy && Math.abs(puSignedN) <= 1e-3) {
    // 無軸力與彎矩
    caseLabel = '純壓／同心受壓';
    bearingLengthYMm = N;
    bearingLengthBMm = B;
    bearingStressMpa = 0;
    compressionAreaRatio = 0;
    bearingPlaneC0 = 0;
    bearingPlaneCx = 0;
    bearingPlaneCy = 0;
  } else if (puSignedN > 1e-3 && !hasMux && !hasMuy) {
    // 純壓／同心受壓
    caseLabel = '純壓／同心受壓';
    bearingLengthYMm = N;
    bearingLengthBMm = B;
    bearingStressMpa = puSignedN / plateAreaMm2;
    compressionAreaRatio = 1.0;
    bearingPlaneC0 = puSignedN / plateAreaMm2;
    bearingPlaneCx = 0;
    bearingPlaneCy = 0;
  } else if (puSignedN < -1e-3 && !hasMux && !hasMuy) {
    // 純軸拉／上拔（全斷面受拉）
    caseLabel = '大偏心壓彎（錨栓受拉）';
    bearingLengthYMm = 0;
    bearingLengthBMm = 0;
    bearingStressMpa = 0;
    compressionAreaRatio = 0;
    tensionForceTuKN = -puSignedN / 1000;
    anchorTensionsKN = anchors.map(() => tensionForceTuKN / totalAnchorCount);
    bearingPlaneC0 = -1.0;
    bearingPlaneCx = 0;
    bearingPlaneCy = 0;
  } else {
    // 計算模式：剛性底板假設＋混凝土僅受壓線性彈性支承＋錨栓僅受拉彈性開裂斷面
    // 採 2D 纖維斷面 Newton-Raphson 求解線性應力平面 s(x,y) = c0 + cx·x + cy·y（統一適用單向／雙向壓彎）
    const biax = solveBiaxialBasePlate({
      N,
      B,
      puN: puSignedN,
      muxNmm: muXSignedNmm,
      muyNmm: muYSignedNmm,
      anchors,
      anchorAtMm2: anchorTensionAreaAtMm2,
      fcMpa: input.concreteFcMpa,
    });
    bearingStressMpa = biax.maxBearingStressMpa;
    compressionAreaRatio = biax.compressionAreaRatio;
    bearingLengthYMm = biax.bearingLengthXMm;
    bearingLengthBMm = biax.bearingLengthBMm;
    bearingPlaneC0 = biax.bearingPlaneC0;
    bearingPlaneCx = biax.bearingPlaneCx;
    bearingPlaneCy = biax.bearingPlaneCy;
    anchorTensionsKN = biax.anchorTensionsKN;
    tensionForceTuKN = biax.totalTensionKN;

    if (tensionForceTuKN > 0.1 || compressionAreaRatio < 0.995) {
      caseLabel = '大偏心壓彎（錨栓受拉）';
    } else if (eccentricityMm < 1.0 && eccentricityYMm < 1.0 && puSignedN > 0) {
      caseLabel = '純壓／同心受壓';
    } else {
      caseLabel = '小偏心受壓（全斷面受壓）';
    }

    if (tensionForceTuKN > 0.1) {
      const fWeighted = anchors.reduce(
        (acc, a, i) => acc + anchorTensionsKN[i] * Math.hypot(a.xMm, a.yMm),
        0
      );
      fMm = Math.max(fWeighted / tensionForceTuKN, Math.min(dAlongN, bAlongB) * 0.35);
    }
  }

  const bearingRatio = fpMaxMpa > 0 ? bearingStressMpa / fpMaxMpa : 99;

  // Active tension anchors (actual tension > 0, or reference tension-side set if Tu = 0)
  const activeTensionAnchors = anchors.filter((_, i) => anchorTensionsKN[i] > 1e-3);
  const tensionGroupAnchors =
    activeTensionAnchors.length > 0 ? activeTensionAnchors : refTensAnchorsFallback;
  const tensionAnchorCount = Math.max(tensionGroupAnchors.length, 1);
  const maxSingleAnchorTensionKN = Math.max(...anchorTensionsKN, 0);
  const effectiveTensionAnchorCount =
    maxSingleAnchorTensionKN > 1e-3
      ? Math.max(tensionForceTuKN / maxSingleAnchorTensionKN, 1)
      : Math.max(
          (() => {
            const xMax = Math.max(...tensionGroupAnchors.map((a) => Math.abs(a.xMm)), 10);
            return tensionGroupAnchors.reduce((acc, a) => acc + Math.abs(a.xMm) / xMax, 0);
          })(),
          1
        );

  // Base plate cantilever lengths m (along N/X), n (along B/Y), lambda*n'
  const dEff =
    colSec.category === 'BOX'
      ? 0.95 * dAlongN
      : colSec.category === 'PIPE'
        ? 0.8 * dAlongN
        : isRotatedY
          ? 0.8 * dAlongN
          : 0.95 * dAlongN;
  const bfEff =
    colSec.category === 'BOX'
      ? 0.95 * bAlongB
      : colSec.category === 'PIPE'
        ? 0.8 * bAlongB
        : isRotatedY
          ? 0.95 * bAlongB
          : 0.8 * bAlongB;
  const mMm = Math.max((N - dEff) / 2, 1);
  const nMm = Math.max((B - bfEff) / 2, 1);
  const nPrimeMm = Math.sqrt(dAlongN * bAlongB) / 4;
  const xParam = Math.min(
    ((4 * dAlongN * bAlongB) / Math.pow(dAlongN + bAlongB, 2)) *
      Math.min(bearingRatio, 1.0),
    1.0
  );
  const lambdaFactor = Math.min((2 * Math.sqrt(xParam)) / (1 + Math.sqrt(1 - xParam)), 1.0);
  const lambdaNPrimeMm =
    colSec.category === 'BOX' || colSec.category === 'PIPE' ? 0 : lambdaFactor * nPrimeMm;

  // Tension-side anchor lever reference (kept for geometry display)
  const flangeHalfAlongN =
    colSec.category === 'BOX' || colSec.category === 'PIPE'
      ? dAlongN / 2 - colSec.twMm / 2
      : isRotatedY
        ? 0.4 * dAlongN
        : dAlongN / 2 - colSec.tfMm / 2;
  const xAnchorLeverMm = Math.max(fMm - flangeHalfAlongN, 10);

  // 2D 板有限元素法 (2D Plate FEM) 求解底板單位寬度彎矩 Mxx, Myy, Mxy 與剪力 Vxx, Vyy
  const femMeshType = input.femMeshType ?? 'smoothed_anchor';
  const femSupportMode = input.femSupportMode ?? 'rigid_contact';
  const ecMpa = 4700 * Math.sqrt(Math.max(input.concreteFcMpa, 14));
  const pedHForKs = Math.max(input.pedestalHeightMm ?? 800, 300);
  const autoKsNPerMm3 = ecMpa / pedHForKs; // Ec / ha (N/mm³)
  const winklerKsNPerMm3 =
    input.femWinklerKsKgfCm3 && input.femWinklerKsKgfCm3 > 0
      ? input.femWinklerKsKgfCm3 / 101.97162
      : autoKsNPerMm3;

  const femResult = solveBasePlateFem2D({
    N,
    B,
    tpMm: input.plateThicknessMm,
    colCategory: colSec.category,
    colOrientation: columnOrientation,
    dAlongN,
    bAlongB,
    bearingC0: bearingPlaneC0,
    bearingCx: bearingPlaneCx,
    bearingCy: bearingPlaneCy,
    anchors,
    anchorTensionsKN,
    anchorDiaMm: input.anchorDiaMm,
    targetMeshSize:
      input.femMeshSize === 16 || input.femMeshSize === 24 || input.femMeshSize === 30
        ? input.femMeshSize
        : 30,
    meshType: femMeshType,
    supportMode: femSupportMode,
    winklerKsNPerMm3,
    puN: puSignedN,
    muxNmm: muXSignedNmm,
    muyNmm: muYSignedNmm,
    anchorAtMm2: anchorTensionAreaAtMm2,
    anchorEmbedmentMm: input.anchorEmbedmentMm,
    groutThicknessMm,
  });

  const femMxxKNmPerM = femResult.mxxMaxKNmPerM;
  const femMyyKNmPerM = femResult.myyMaxKNmPerM;
  const femMxyKNmPerM = femResult.mxyMaxKNmPerM;
  const femMPrincipalKNmPerM = femResult.mPrincipalMaxKNmPerM;
  const femMDesignKNmPerM = femResult.mDesignKNmPerM;
  const femVxxKNPerM = femResult.vxxMaxKNPerM;
  const femVyyKNPerM = femResult.vyyMaxKNPerM;
  const femMaxDeflectionMm = femResult.maxDeflectionMm;
  const femMeshLabel = `${femResult.meshNx}×${femResult.meshNy}`;
  const femWinklerKsNPerMm3 = femResult.winklerKsNPerMm3;
  const femWinklerIterations = femResult.winklerIterations;
  const femWinklerQMaxMpa = femResult.winklerQMaxMpa;
  const femWinklerBearingRatio =
    femSupportMode === 'winkler' && fpMaxMpa > 0 ? femWinklerQMaxMpa / fpMaxMpa : 0;
  const femContour = femResult.contour;

  // 單位寬度底板抗彎設計強度（台灣 LRFD: φb·Fy·tp²/4, φb=0.90），單位 kN·m/m
  const tpAct = Math.max(input.plateThicknessMm, 1);
  const femPlateCapKNmPerM = (0.9 * plateMat.fyMpa * tpAct * tpAct) / 4000;

  // 由 2D FEM 壓側／拉側最大彎矩反算需求板厚 tp,req (mm)
  const tpCompReqMm = Math.sqrt(
    (4 * Math.max(femResult.mCompMaxKNmPerM, 0) * 1000) / (0.9 * plateMat.fyMpa)
  );
  const tpTensReqMm = Math.sqrt(
    (4 * Math.max(femResult.mTensMaxKNmPerM, 0) * 1000) / (0.9 * plateMat.fyMpa)
  );

  const tpReqMm = Math.max(tpCompReqMm, tpTensReqMm, 12);
  const plateThicknessRatio = tpReqMm / tpAct;

  // ================= 台灣規範 §10.10.1 & §10.10.2 錨栓完整分析 =================
  // 1. 錨栓鋼材抗拉設計強度（表 10.3-2: Fnt = 0.75Fu, φ = 0.75）
  const fntMpa = 0.75 * anchorGrade.fuMpa;
  const perAnchorTensCapKN = applyFactor(
    (fntMpa * anchorAreaMm2) / 1000,
    method,
    0.75
  );
  const anchorTensCapTotalKN = perAnchorTensCapKN * effectiveTensionAnchorCount;

  // 2. 台灣 LRFD §10.10.2 解說(1)：混凝土應力錐抗拉出設計強度
  //    混凝土抗拉標稱應力強度 = 1.06√fc' (kg/cm²)；φ = 0.75；有效投影面積扣除重疊與基座邊界
  const fcKgCm2 = input.concreteFcMpa * 10.197162;
  const concreteConeStrengthMpa = (1.06 * Math.sqrt(fcKgCm2)) / 10.197162; // ≈ 0.33194√fc' (MPa)
  const concreteConeProjAreaMm2 = computeConcreteConeProjectedAreaMm2(
    tensionGroupAnchors,
    input.anchorEmbedmentMm,
    pedN,
    pedB
  );
  const concreteConeNominalKN = (concreteConeStrengthMpa * concreteConeProjAreaMm2) / 1000;
  const concreteBreakoutCapKN = applyFactor(concreteConeNominalKN, method, 0.75);

  // 3. 台灣 LRFD §10.10.2 解說(1) 韌性設計檢核：φRn,cone ≥ Fu · At（群組以有效受拉支數比較）
  const anchorSteelFuAtTotalKN =
    (anchorGrade.fuMpa * anchorTensionAreaAtMm2 * effectiveTensionAnchorCount) / 1000;
  const ductilityRatio =
    concreteBreakoutCapKN > 0 ? anchorSteelFuAtTotalKN / concreteBreakoutCapKN : 99;
  const ductilityCheckOk = concreteBreakoutCapKN >= anchorSteelFuAtTotalKN;

  // Anchor tension governing D/C (checks both max single anchor steel & group concrete cone)
  const singleSteelTensRatio =
    maxSingleAnchorTensionKN > 0 ? maxSingleAnchorTensionKN / Math.max(perAnchorTensCapKN, 0.1) : 0;
  const coneTensRatio =
    tensionForceTuKN > 0 ? tensionForceTuKN / Math.max(concreteBreakoutCapKN, 0.1) : 0;
  const anchorTensRatio = Math.max(singleSteelTensRatio, coneTensRatio);

  // 4. 台灣 LRFD §10.10.2 剪力傳遞（式 10.10-1 底板摩擦 + 解說(3) 錨栓剪力摩擦 + 表 10.3-2 直接抗剪 + 解說(4) 基座邊緣半圓錐）
  const frictionShearCapKN = applyFactor(
    effectiveMu * Math.max(input.puKN, 0),
    method,
    0.75
  );
  const residualShearKN =
    shearTransferMode === 'shear_lug'
      ? 0
      : shearTransferMode === 'anchor_only'
        ? vuResultantKN
        : Math.max(vuResultantKN - frictionShearCapKN, 0);

  // 解說(3) 錨栓剪力摩擦設計強度：φ · Avf · μ · Fy (φ = 0.75, Avf = At)
  const perAnchorShearFrictionKN = applyFactor(
    (anchorTensionAreaAtMm2 * effectiveMu * anchorGrade.fyMpa) / 1000,
    method,
    0.75
  );
  const anchorShearFrictionCapKN = perAnchorShearFrictionKN * totalAnchorCount;

  // 表 10.3-2 螺牙桿件直接抗剪強度：螺紋在剪力面 0.40Fu，不在剪力面 0.50Fu (φ = 0.75)
  const fnvCoeff = threadsInShearPlane ? 0.4 : 0.5;
  const fnvMpa = fnvCoeff * anchorGrade.fuMpa;
  const perAnchorDirectShearKN = applyFactor(
    (fnvMpa * anchorAreaMm2) / 1000,
    method,
    0.75
  );
  const anchorDirectShearCapKN = perAnchorDirectShearKN * totalAnchorCount;

  // Minimum concrete pedestal edge distance ca,min across all anchors
  const minPedestalEdgeDistMm = Math.max(
    Math.min(
      ...anchors.map((a) =>
        Math.min(
          pedN / 2 + a.xMm,
          pedN / 2 - a.xMm,
          pedB / 2 + a.yMm,
          pedB / 2 - a.yMm
        )
      )
    ),
    15
  );

  // 解說(4) 混凝土基座邊緣受剪半圓錐劈開強度：φ × (1.06√fc') × (½π·ca² 依受剪側寬度群組放大)
  const singleEdgeHalfConeAreaMm2 = 0.5 * Math.PI * minPedestalEdgeDistMm * minPedestalEdgeDistMm;
  const edgeSpanWidthMm = Math.max(
    Math.max(...anchors.map((a) => a.yMm)) - Math.min(...anchors.map((a) => a.yMm)),
    Math.max(...anchors.map((a) => a.xMm)) - Math.min(...anchors.map((a) => a.xMm))
  );
  const groupEdgeWidthFactor = Math.min(
    1 + edgeSpanWidthMm / Math.max(2 * minPedestalEdgeDistMm, 100),
    totalAnchorCount
  );
  const concreteEdgeShearCapKN = applyFactor(
    (concreteConeStrengthMpa * singleEdgeHalfConeAreaMm2 * groupEdgeWidthFactor) / 1000,
    method,
    0.75
  );

  // Governing anchor group shear capacity
  const anchorSteelShearCapTotalKN = Math.min(anchorShearFrictionCapKN, anchorDirectShearCapKN);
  const anchorShearCapTotalKN = Math.min(anchorSteelShearCapTotalKN, concreteEdgeShearCapKN);

  const shearRatio =
    shearTransferMode === 'shear_lug'
      ? 0
      : shearTransferMode === 'anchor_only'
        ? vuResultantKN / Math.max(anchorShearCapTotalKN, 1)
        : residualShearKN <= 0
          ? vuResultantKN / Math.max(frictionShearCapKN, 1)
          : residualShearKN / Math.max(anchorShearCapTotalKN, 1);

  // 5. 台灣 LRFD §10.10.2 解說(2) 錨頭側向爆開（Side-Face Blowout）邊距檢核
  //    當 hef > 2.5 ca,min (即 ca,min < 0.4 hef) 且受拉時須檢核側向爆開強度
  const blowoutEdgeReqMm = 0.4 * input.anchorEmbedmentMm;
  const abrgMm2 = 1.5 * anchorAreaMm2;
  const blowoutCapKN = applyFactor(
    (13 * minPedestalEdgeDistMm * Math.sqrt(abrgMm2) * Math.sqrt(input.concreteFcMpa)) / 1000,
    method,
    0.75
  );
  const sideFaceBlowoutTriggered = minPedestalEdgeDistMm < blowoutEdgeReqMm && maxSingleAnchorTensionKN > 0;
  const sideFaceBlowoutRatio = sideFaceBlowoutTriggered
    ? maxSingleAnchorTensionKN / Math.max(blowoutCapKN, 0.1)
    : blowoutEdgeReqMm / Math.max(minPedestalEdgeDistMm, 1);
  const sideFaceBlowoutOk = !sideFaceBlowoutTriggered || sideFaceBlowoutRatio <= 1.0;

  // 6. 每支錨栓雙向受力明細 & 台灣 LRFD §10.3.4 表 10.3-3 鋼材拉剪合應力檢核
  const resFrac = vuResultantKN > 1e-6 ? residualShearKN / vuResultantKN : 0;
  const perAnchorShearXKN = (vuXKN * resFrac) / totalAnchorCount;
  const perAnchorShearYKN = (vuYKN * resFrac) / totalAnchorCount;
  const perAnchorShearKN = Math.hypot(perAnchorShearXKN, perAnchorShearYKN);

  const phiVal = 0.75;
  const tableSlopeR = fntMpa / Math.max(phiVal * fnvMpa, 1); // TW LRFD: 2.50 (threads-in) / 2.00 (threads-out)

  const anchorForces: AnchorForceDetail[] = anchors.map((a, idx) => {
    const tKN = anchorTensionsKN[idx] ?? 0;
    const ftMpa = (tKN * 1000) / anchorAreaMm2;
    const fvMpa = (perAnchorShearKN * 1000) / anchorAreaMm2;
    const fvRatio = fvMpa / Math.max(phiVal * fnvMpa, 0.1);
    let steelInter = 0;
    if (ftMpa > 1e-4 && fvMpa > 1e-4) {
      // 表 10.3-3 / C10.3-3 線性合應力：Ft' = min(1.3*Fnt - R*fv, Fnt)
      const ftPrimeMpa = Math.max(Math.min(1.3 * fntMpa - tableSlopeR * fvMpa, fntMpa), 0.01);
      steelInter = Math.max(ftMpa / (phiVal * ftPrimeMpa), fvRatio);
    } else {
      steelInter = Math.max(ftMpa / Math.max(phiVal * fntMpa, 0.1), fvRatio);
    }
    return {
      id: a.id,
      xMm: a.xMm,
      yMm: a.yMm,
      tensionKN: tKN,
      shearXKN: perAnchorShearXKN,
      shearYKN: perAnchorShearYKN,
      shearResultantKN: perAnchorShearKN,
      steelInteractionRatio: steelInter,
    };
  });

  const steelInteractionRatio = Math.max(...anchorForces.map((af) => af.steelInteractionRatio), 0);

  // 7. 台灣 LRFD §10.10.2 解說(6) 混凝土應力錐拉剪互制檢核
  const concShearRatio =
    residualShearKN > 0 ? residualShearKN / Math.max(concreteEdgeShearCapKN, 0.1) : 0;
  const concreteInteractionRatio =
    coneTensRatio > 0 && concShearRatio > 0
      ? Math.pow(coneTensRatio, 5 / 3) + Math.pow(concShearRatio, 5 / 3)
      : Math.max(coneTensRatio, concShearRatio);

  const anchorInteractionRatio = Math.max(steelInteractionRatio, concreteInteractionRatio);

  // 8. 台灣 112 年《混凝土結構設計規範》第十七章（§17.1～§17.11）完整錨栓分析與全破壞模式檢核
  const concreteCh17 = analyzeConcreteCh17Anchors({
    input,
    anchors,
    anchorForces,
    anchorGrade,
    anchorAreaMm2,
    anchorTensionAreaAtMm2,
    pedNMm: pedN,
    pedBMm: pedB,
    contactSurfaceType,
    shearTransferMode,
    totalTensionKN: tensionForceTuKN,
    maxSingleTensionKN: maxSingleAnchorTensionKN,
    residualShearKN,
    residualShearXKN: vuXKN * resFrac,
    residualShearYKN: vuYKN * resFrac,
    frictionShearCapKN,
    vuResultantKN,
    unit,
  });

  const governingRatio = Math.max(
    bearingRatio,
    plateThicknessRatio,
    anchorTensRatio,
    shearRatio,
    anchorInteractionRatio,
    sideFaceBlowoutTriggered ? sideFaceBlowoutRatio : 0,
    concreteCh17.governingRatio
  );
  const overallPass = governingRatio <= 1.0 && sideFaceBlowoutOk && concreteCh17.overallPass;

  const contactLabelMap: Record<BasePlateContactType, string> = {
    grout_above: '高於基座灌漿面 (μ=0.55)',
    flush: '與混凝土表面齊平 (μ=0.70)',
    embedded: '埋置大於底板厚 (μ=0.90)',
  };

  const checks: SteelCheckItem[] = [
    {
      id: 'bp-bearing',
      title: `混凝土線性彈性承壓檢核 (${caseLabel}${isBiaxialMoment ? '·雙向' : ''})`,
      codeRef: '線性接觸分析 · 台灣 LRFD §10.9 (φc=0.60)',
      demand: `fp,max = ${formatStress(bearingStressMpa, 1)} (受壓面積 ${(compressionAreaRatio * 100).toFixed(0)}%, Y=${bearingLengthYMm.toFixed(0)} mm)`,
      capacity: `fp,allow = ${formatStress(fpMaxMpa, 1)} (0.60×0.85×${mpaToKgfCm2(input.concreteFcMpa).toFixed(0)}×${sqrtA2A1.toFixed(2)})`,
      ratio: bearingRatio,
      pass: bearingRatio <= 1.0,
      note: `剛性底板線性開裂斷面（僅受壓混凝土＋僅受拉錨栓）；偏心距 ex=${eccentricityMm.toFixed(0)} mm${isBiaxialMoment ? `, ey=${eccentricityYMm.toFixed(0)} mm` : ''}（鋼柱 ${columnOrientation} 向${shearLugEccentricMomentKNm > 0 ? `；含剪力榫偏心彎矩 +${formatMoment(shearLugEccentricMomentKNm, unit, 1)}` : ''}）`,
    },
    {
      id: 'bp-thickness',
      title: '柱底板 2D Plate FEM 抗彎厚度檢核',
      codeRef: '2D 板 FEM · φb·Fy·tp²/4 (φb=0.90)',
      demand: `FEM M_max = ${formatUnitMoment(femMDesignKNmPerM, 2)} → tp,req = ${tpReqMm.toFixed(1)} mm (壓側 ${tpCompReqMm.toFixed(1)} / 拉側 ${tpTensReqMm.toFixed(1)})`,
      capacity: `配置 tp = ${input.plateThicknessMm.toFixed(1)} mm (${plateMat.id}，φMn = ${formatUnitMoment(femPlateCapKNmPerM, 2)})`,
      ratio: plateThicknessRatio,
      pass: plateThicknessRatio <= 1.0,
      note: `Mindlin-Reissner Q4 ${femMeshLabel}（${femMeshType === 'smoothed_anchor' ? '錨栓貼合平滑網格' : '正交網格'} · ${femSupportMode === 'winkler' ? `Winkler 彈性基礎 ks=${(femWinklerKsNPerMm3 * 101.97162).toFixed(0)} kgf/cm³, ${femWinklerIterations} iter` : '剛性線性接觸'} · 節點平均）：Mxx=${knToTonf(femMxxKNmPerM).toFixed(2)}, Myy=${knToTonf(femMyyKNmPerM).toFixed(2)}, Mxy=${knToTonf(femMxyKNmPerM).toFixed(2)} tonf·m/m，最大相對撓度 ${femMaxDeflectionMm.toFixed(2)} mm`,
    },
    {
      id: 'anchor-tension',
      title: `錨栓鋼材抗拉與混凝土應力錐抗拉出 (${tensionAnchorCount}-M${input.anchorDiaMm} 受拉)`,
      codeRef: '台灣 LRFD §10.10.1 / §10.10.2(1) / 表10.3-2',
      demand: `總拉力 Tu = ${formatForce(tensionForceTuKN, unit)}（單支最大 ${formatForce(maxSingleAnchorTensionKN, unit)}）`,
      capacity: `單栓鋼材 ${formatForce(perAnchorTensCapKN, unit)} · 群組應力錐 φRn=${formatForce(concreteBreakoutCapKN, unit)}`,
      ratio: anchorTensRatio,
      pass: anchorTensRatio <= 1.0,
      note: `§10.10.2(1) 應力錐有效投影面積 Ap=${(concreteConeProjAreaMm2 / 100).toFixed(0)} cm²（已扣重疊與基座邊界），1.06√fc'=${formatStress(concreteConeStrengthMpa, 1)}，φ=0.75`,
    },
    {
      id: 'anchor-ductility',
      title: '錨栓韌性設計檢核（混凝土應力錐 φRn ≥ 鋼材 Fu·At）',
      codeRef: '台灣 LRFD §10.10.2 解說(1)',
      demand: `受拉錨栓最小抗拉強度 Fu·At = ${formatForce(anchorSteelFuAtTotalKN, unit)}`,
      capacity: `混凝土應力錐抗拉出強度 φRn = ${formatForce(concreteBreakoutCapKN, unit)}`,
      ratio: ductilityRatio,
      pass: ductilityCheckOk,
      note: ductilityCheckOk
        ? `滿足韌性條件（鋼材先降伏、非混凝土脆性拉出，hef=${input.anchorEmbedmentMm} mm, 基座 ${pedN}×${pedB} mm）`
        : `未達韌性條件（§10.10.2(5)：建議增加埋深 hef、加大混凝土基座或配置補強鋼筋）`,
    },
    {
      id: 'anchor-shear',
      title:
        shearTransferMode === 'shear_lug'
          ? '柱底雙向剪力傳遞（配置剪力榫 Shear Lug）'
          : shearTransferMode === 'anchor_only'
            ? '柱底雙向剪力傳遞（錨栓直接抗剪 · 不計底板摩擦）'
            : '柱底雙向剪力傳遞（底板摩擦＋錨栓剪力摩擦／直接抗剪）',
      codeRef: '台灣 LRFD §10.10.2 式(10.10-1) / 解說(3)(4)(7) / 表10.3-2',
      demand: `合剪力 Vu = ${formatForce(vuResultantKN, unit)} (Vx=${formatForce(vuXKN, unit, 0)}, Vy=${formatForce(vuYKN, unit, 0)})`,
      capacity:
        shearTransferMode === 'shear_lug'
          ? `由剪力榫承受（偏心彎矩 ΔM=${formatMoment(shearLugEccentricMomentKNm, unit, 1)} 已計入底板）`
          : shearTransferMode === 'anchor_only'
            ? `螺桿直接抗剪 ${formatForce(anchorDirectShearCapKN, unit)} · 錨栓剪力摩擦 ${formatForce(anchorShearFrictionCapKN, unit)} · 基座邊緣半圓錐 ${formatForce(concreteEdgeShearCapKN, unit)}`
            : `底板摩擦 ${formatForce(frictionShearCapKN, unit)} · 錨栓剪力摩擦 ${formatForce(anchorShearFrictionCapKN, unit)} · 螺桿抗剪 ${formatForce(anchorDirectShearCapKN, unit)}`,
      ratio: shearRatio,
      pass: shearRatio <= 1.0,
      note:
        shearTransferMode === 'shear_lug'
          ? `§10.10.2(7) 剪力由剪力榫（深 ${shearLugDepthMm} mm）傳遞至基座，錨栓不承擔剪力，偏心彎矩已併入基板分析`
          : shearTransferMode === 'anchor_only'
            ? `保守設計不計底板摩擦，全部剪力 ${formatForce(vuResultantKN, unit)} 由 ${totalAnchorCount} 支錨栓分擔（單栓 ${formatForce(perAnchorShearKN, unit)}）；基座最小邊距 ca=${minPedestalEdgeDistMm.toFixed(0)} mm`
            : residualShearKN <= 0
              ? `${contactLabelMap[contactSurfaceType]}：底板軸壓摩擦力已足夠抵抗全部雙向基底剪力`
              : `扣除摩擦後剩餘剪力 ${formatForce(residualShearKN, unit)} 由 ${totalAnchorCount} 支錨栓分擔（單栓 ${formatForce(perAnchorShearKN, unit)}）；基座最小邊距 ca=${minPedestalEdgeDistMm.toFixed(0)} mm，邊緣半圓錐 φVcb=${formatForce(concreteEdgeShearCapKN, unit)}`,
    },
    {
      id: 'anchor-interaction',
      title: '錨栓拉剪合應力與混凝土應力錐拉剪互制檢核',
      codeRef: '台灣 LRFD §10.3.4 表10.3-3 / §10.10.2 解說(6)',
      demand: `鋼材合應力比 ${steelInteractionRatio.toFixed(3)} · 混凝土應力錐互制 ${concreteInteractionRatio.toFixed(3)}`,
      capacity: `限值 ≤ 1.000（表10.3-3 斜率 R=${tableSlopeR.toFixed(2)}, ${threadsInShearPlane ? '螺紋在剪力面' : '螺紋不在剪力面'}）`,
      ratio: anchorInteractionRatio,
      pass: anchorInteractionRatio <= 1.0,
      note: `最不利單支錨栓：Tu,max=${formatForce(maxSingleAnchorTensionKN, unit, 1)}, Vu,bolt=${formatForce(perAnchorShearKN, unit, 1)}；§10.10.2(2) 側向爆開檢核 ca=${minPedestalEdgeDistMm.toFixed(0)} mm ${sideFaceBlowoutTriggered ? `(< 0.4hef=${blowoutEdgeReqMm.toFixed(0)} mm, 爆開比=${sideFaceBlowoutRatio.toFixed(2)})` : `(≥ 0.4hef=${blowoutEdgeReqMm.toFixed(0)} mm OK)`}`,
    },
    ...concreteCh17.modes
      .filter((m) => m.applicable)
      .map<SteelCheckItem>((m) => ({
        id: m.id,
        title: m.name,
        codeRef: m.codeRef,
        demand: m.demandLabel,
        capacity: m.capacityLabel,
        ratio: m.ratio,
        pass: m.pass,
        note: m.note,
      })),
  ];

  return {
    colSection: colSec,
    columnOrientation,
    anchorLayoutMode,
    anchors,
    anchorForces,
    totalAnchorCount,
    effectiveTensionAnchorCount,
    effectiveFMm: fMm,
    plateMaterial: plateMat,
    anchorGrade,
    muXKNm,
    muYKNm,
    vuXKN,
    vuYKN,
    vuResultantKN,
    isBiaxialMoment,
    eccentricityMm,
    eccentricityYMm,
    eCritMm,
    groutThicknessMm,
    groutNMm,
    groutBMm,
    a1Mm2,
    a2NMm,
    a2BMm,
    a2SpreadMm,
    a2Mm2,
    sqrtA2A1,
    fpMaxMpa,
    caseLabel,
    bearingLengthYMm,
    bearingLengthBMm,
    bearingStressMpa,
    bearingRatio,
    compressionAreaRatio,
    bearingPlaneC0,
    bearingPlaneCx,
    bearingPlaneCy,
    tensionForceTuKN,
    maxSingleAnchorTensionKN,
    mMm,
    nMm,
    lambdaNPrimeMm,
    xAnchorLeverMm,
    tpCompReqMm,
    tpTensReqMm,
    tpReqMm,
    plateThicknessRatio,
    femMxxKNmPerM,
    femMyyKNmPerM,
    femMxyKNmPerM,
    femMPrincipalKNmPerM,
    femMDesignKNmPerM,
    femVxxKNPerM,
    femVyyKNPerM,
    femPlateCapKNmPerM,
    femMaxDeflectionMm,
    femMeshLabel,
    femMeshType,
    femSupportMode,
    femWinklerKsNPerMm3,
    femWinklerIterations,
    femWinklerQMaxMpa,
    femWinklerBearingRatio,
    femContour,
    tensionAnchorCount,
    anchorAreaMm2,
    anchorTensionAreaAtMm2,
    perAnchorTensCapKN,
    anchorTensCapTotalKN,
    concreteConeProjAreaMm2,
    concreteConeStrengthMpa,
    concreteBreakoutCapKN,
    anchorSteelFuAtTotalKN,
    ductilityCheckOk,
    ductilityRatio,
    anchorTensRatio,
    contactSurfaceType,
    shearTransferMode,
    effectiveMu,
    frictionShearCapKN,
    residualShearKN,
    perAnchorShearKN,
    anchorShearFrictionCapKN,
    anchorDirectShearCapKN,
    anchorShearCapTotalKN,
    minPedestalEdgeDistMm,
    concreteEdgeShearCapKN,
    sideFaceBlowoutOk,
    shearLugEccentricMomentKNm,
    shearRatio,
    steelInteractionRatio,
    concreteInteractionRatio,
    anchorInteractionRatio,
    concreteCh17,
    governingRatio,
    overallPass,
    checks,
  };
}

/** 預設範例庫 */
export const STEEL_MEMBER_PRESETS: Array<{
  id: string;
  label: string;
  desc: string;
  input: SteelMemberInput;
}> = [
  {
    id: 'box-col-smf',
    label: 'BOX 600×600×28 耐震箱型柱',
    desc: 'SN490B · 高韌性耐震柱雙軸壓彎檢核',
    input: {
      sectionId: 'BOX-600x600x28',
      useCustomSection: false,
      customCategory: 'BOX',
      customD: 600,
      customBf: 600,
      customTw: 28,
      customTf: 28,
      customR: 0,
      materialId: 'SN490B',
      puKN: 4800,
      muxKNm: 980,
      muyKNm: 420,
      vuxKN: 380,
      vuyKN: 190,
      lxM: 4.2,
      kx: 1.0,
      lyM: 4.2,
      ky: 1.0,
      lzM: 4.2,
      lbM: 4.2,
      cb: 1.0,
      seismicDuctility: 'hd',
    },
  },
  {
    id: 'rh-beam-ltb',
    label: 'RH 588×300×12×20 大跨度主梁 (LTB)',
    desc: 'SN490B · 無側撐長 Lb=4.5m 側向扭轉挫屈檢核',
    input: {
      sectionId: 'RH-588x300x12x20',
      useCustomSection: false,
      customCategory: 'RH',
      customD: 588,
      customBf: 300,
      customTw: 12,
      customTf: 20,
      customR: 24,
      materialId: 'SN490B',
      puKN: 120,
      muxKNm: 780,
      muyKNm: 35,
      vuxKN: 340,
      vuyKN: 20,
      lxM: 9.0,
      kx: 1.0,
      lyM: 4.5,
      ky: 1.0,
      lzM: 4.5,
      lbM: 4.5,
      cb: 1.14,
      seismicDuctility: 'md',
    },
  },
  {
    id: 'bh-girder',
    label: 'BH 800×300×14×28 焊接大梁',
    desc: 'SM570M · 廠房重載主梁抗彎與剪力檢核',
    input: {
      sectionId: 'BH-800x300x14x28',
      useCustomSection: false,
      customCategory: 'BH',
      customD: 800,
      customBf: 300,
      customTw: 14,
      customTf: 28,
      customR: 0,
      materialId: 'SM570M',
      puKN: 250,
      muxKNm: 2250,
      muyKNm: 80,
      vuxKN: 720,
      vuyKN: 45,
      lxM: 12.0,
      kx: 1.0,
      lyM: 4.0,
      ky: 1.0,
      lzM: 4.0,
      lbM: 4.0,
      cb: 1.25,
      seismicDuctility: 'none',
    },
  },
];

export function createDefaultSteelModel(): import('../types/steel').SteelDesignModel {
  return {
    title: '鋼構主結構與 RBS 抗彎接頭設計',
    description: '台灣鋼構造建築物鋼結構設計技術規範構件 PMM、LTB、RBS 剛接、螺栓群與柱底板計算',
    designCode: 'TW_STEEL',
    designMethod: 'LRFD',
    unitSystem: 'tf-m',
    subTab: 'member',
    member: { ...STEEL_MEMBER_PRESETS[0].input },
    rbs: {
      connectionType: 'RBS',
      beamSectionId: 'RH-588x300x12x20',
      beamMaterialId: 'SN490B',
      columnSectionId: 'BOX-600x600x28',
      columnMaterialId: 'SM570M',
      beamClearSpanM: 8.4,
      storyHeightM: 4.2,
      jointSide: 'interior',
      vGravityKN: 185,
      colAxialPuKN: 4200,
      rbsAMm: 180,
      rbsBMm: 440,
      rbsCMm: 60,
      continuityPlateThicknessMm: 25,
      doublerPlateThicknessMm: 0,
      webConnType: 'CJP',
      webBoltGradeId: 'F10T',
      webBoltDiaMm: 22,
      webBoltCount: 6,
    },
    connection: {
      vuKN: 460,
      nuKN: 60,
      eccentricityMm: 85,
      boltGradeId: 'F10T',
      boltDiaMm: 22,
      boltThreadsInShearPlane: false,
      shearPlanes: 1,
      checkSlipCritical: true,
      fayingSurfaceClass: 'A',
      boltRows: 5,
      boltCols: 2,
      pitchMm: 75,
      gageMm: 75,
      edgeDistVertMm: 45,
      edgeDistHorizMm: 45,
      plateMaterialId: 'SN490B',
      plateThicknessMm: 16,
      weldElectrodeId: 'E70XX',
      weldLegMm: 10,
      weldSides: 2,
      weldLengthMm: 380,
      weldLoadAngleDeg: 0,
    },
    baseplate: {
      columnSectionId: 'BOX-600x600x28',
      puKN: 3600,
      muKNm: 0,
      muyKNm: 780,
      vuKN: 420,
      vuyKN: 0,
      plateNMm: 900,
      plateBMm: 900,
      plateThicknessMm: 55,
      plateMaterialId: 'SN490B',
      pedestalNMm: 1800,
      pedestalBMm: 1800,
      pedestalHeightMm: 1000,
      concreteFcMpa: Number((280 * MPA_PER_KGF_CM2).toFixed(4)),
      concreteLambda: 1.0,
      concreteCracked: true,
      anchorGradeId: 'F1554-55',
      anchorDiaMm: 42,
      anchorInstallType: 'cast_headed',
      supplementaryReinf: 'd13',
      postInstallCategory: 1,
      seismicDesignCh17: false,
      anchorTotalCount: 8,
      anchorEdgeDistMm: 75,
      anchorEmbedmentMm: 750,
      frictionCoeff: 0.55,
      contactSurfaceType: 'grout_above',
      anchorThreadsInShearPlane: true,
      shearTransferMode: 'anchor_only',
      shearLugDepthMm: 150,
      shearLugWidthMm: 300,
      groutThicknessMm: 50,
      femMeshSize: 30,
    },
  };
}
