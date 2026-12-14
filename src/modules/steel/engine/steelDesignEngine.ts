import {
  computeSectionProperties,
  getAnchorRodGrade,
  getBoltGrade,
  getBoltMinPretensionKN,
  getBoltStrengthForCode,
  getSteelMaterial,
  getSteelSectionItem,
  getTwBoltMinEdgeDistMm,
  getWeldElectrode,
} from '../data/steelCatalog';
import type {
  BoltForcePoint,
  BoltLayoutMode,
  ComputedSectionProps,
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

export function getSteelDesignCodeLabel(code: SteelDesignCode = 'TW_STEEL'): string {
  return code === 'TW_STEEL'
    ? '台灣鋼構造建築物鋼結構設計技術規範'
    : 'AISC 360-22 / 341-22 / 358-22';
}

export function getSteelDesignCodeShortLabel(code: SteelDesignCode = 'TW_STEEL'): string {
  return code === 'TW_STEEL' ? '台灣規範' : 'AISC 360';
}

export function formatForce(kn: number, unit: SteelUnitSystem, digits = 1): string {
  if (unit === 'tf-m') {
    return `${(kn / KN_PER_TF).toFixed(digits)} tf`;
  }
  return `${kn.toFixed(digits)} kN`;
}

export function formatMoment(knm: number, unit: SteelUnitSystem, digits = 1): string {
  if (unit === 'tf-m') {
    return `${(knm / KN_PER_TF).toFixed(digits)} tf·m`;
  }
  return `${knm.toFixed(digits)} kN·m`;
}

function applyFactor(nominal: number, method: SteelDesignMethod, phi: number, omega: number): number {
  return method === 'LRFD' ? nominal * phi : nominal / omega;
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
 * 依據：
 * - TW_STEEL：台灣鋼構造建築物鋼結構設計技術規範（§2, §3, §4, §5, §7, 第13章耐震）
 * - AISC_360：AISC 360-22 (Ch. B, D, E, F, G, H) & AISC 341-22 (Table D1.1)
 */
export function analyzeSteelMember(
  input: SteelMemberInput,
  method: SteelDesignMethod,
  unit: SteelUnitSystem,
  code: SteelDesignCode = 'TW_STEEL'
): SteelMemberResult {
  const isTw = code === 'TW_STEEL';
  const isTwLrfd = isTw && method === 'LRFD';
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

  // 殘餘應力 Fr（台灣 LRFD 表 4.5-1 註[b] & §7.2.2：熱軋 0.7 tf/cm²、銲接 1.16 tf/cm²；AISC 360 統一 FL = 0.7 Fy）
  const frTf = sec.category === 'BH' ? 1.16 : 0.7;
  const frMpa = isTwLrfd ? frTf * MPA_PER_TF_CM2 : sec.category === 'BH' ? 115 : 70;
  const flTf = Math.max(fyTf - frTf, 0.5 * fyTf);
  const fLMpa = isTwLrfd ? flTf * MPA_PER_TF_CM2 : isTw ? Math.max(Fy - frMpa, 0.5 * Fy) : 0.7 * Fy;

  // --- Width-Thickness Ratios (台灣 LRFD 表 4.5-1 / 台灣 ASD 表 2.1 / AISC 360 Table B4.1b) ---
  let flangeLambdaP = 0.38 * sqrtEFy;
  let flangeLambdaR = isTw ? 0.83 * Math.sqrt(E / fLMpa) : 1.0 * sqrtEFy;
  let webLambdaP = 3.76 * sqrtEFy;
  let webLambdaR = 5.7 * sqrtEFy;

  if (isTwLrfd) {
    const sqrtFyTf = Math.sqrt(fyTf);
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
  } else if (sec.category === 'BOX') {
    flangeLambdaP = 1.12 * sqrtEFy;
    flangeLambdaR = 1.4 * sqrtEFy;
    webLambdaP = 2.42 * sqrtEFy;
    webLambdaR = 5.7 * sqrtEFy;
  } else if (sec.category === 'BH') {
    const kc = Math.min(Math.max(4 / Math.sqrt(sec.webSlenderness), 0.35), 0.76);
    flangeLambdaP = 0.38 * sqrtEFy;
    flangeLambdaR = 0.95 * Math.sqrt((kc * E) / fLMpa);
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

  // Seismic ductility limits (台灣規範第 13 章表 13.1 / AISC 341 Table D1.1)
  let seismicLimitFlange: number | null = null;
  let seismicLimitWeb: number | null = null;
  let seismicDuctilityOk = true;
  if (input.seismicDuctility !== 'none') {
    const isHd = input.seismicDuctility === 'hd';
    if (sec.category === 'BOX') {
      seismicLimitFlange = (isHd ? (isTw ? 0.64 : 0.65) : 1.12) * sqrtEFy;
      seismicLimitWeb = (isHd ? (isTw ? 0.64 : 0.65) : 1.12) * sqrtEFy;
    } else {
      seismicLimitFlange = (isHd ? (isTw ? 0.30 : 0.32) : isTw ? 0.38 : 0.40) * sqrtEFy;
      const ca = Math.min(Math.abs(input.puKN * 1000) / (0.9 * Fy * sec.areaMm2), 1.0);
      if (isTw) {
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
      } else if (isHd) {
        seismicLimitWeb =
          ca <= 0.114
            ? 2.57 * sqrtEFy * (1 - 1.04 * ca)
            : Math.max(0.88 * sqrtEFy * (2.68 - ca), 1.57 * sqrtEFy);
      } else {
        seismicLimitWeb =
          ca <= 0.114
            ? 3.96 * sqrtEFy * (1 - 3.04 * ca)
            : Math.max(1.29 * sqrtEFy * (2.12 - ca), 1.57 * sqrtEFy);
      }
    }
    seismicDuctilityOk =
      sec.flangeSlenderness <= seismicLimitFlange && sec.webSlenderness <= seismicLimitWeb;
  }

  // --- Compression / Tension Strength (台灣規範 §4.2 / §3.1；AISC 360 Ch. E / Ch. D) ---
  const klxMm = Math.max(input.kx * input.lxM * 1000, 1);
  const klyMm = Math.max(input.ky * input.lyM * 1000, 1);
  const klzMm = Math.max(input.lzM * 1000, 1);

  const klRx = klxMm / sec.rxMm;
  const klRy = klyMm / sec.ryMm;

  const feX = (Math.PI * Math.PI * E) / (klRx * klRx);
  const feY = (Math.PI * Math.PI * E) / (klRy * klRy);

  // Elastic torsional buckling stress Fez (台灣規範 §4.2 / AISC Eq. E4-2)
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

  // Critical compression stress Fcr (台灣 LRFD §6.2 / §6.6 銲接箱型柱; AISC Eq. E3-2, E3-3)
  const lambdaC = Math.sqrt(Fy / Math.max(feMin, 1e-6));
  let fcrMpa: number;
  if (isTwLrfd && sec.category === 'BOX') {
    // 台灣 LRFD §6.6 銲接箱型受壓構材：式 (6.6-2) 與 式 (6.6-3)
    if (lambdaC <= 1.5) {
      fcrMpa =
        (0.211 * Math.pow(lambdaC, 3) - 0.57 * lambdaC * lambdaC - 0.06 * lambdaC + 1.0) * Fy;
    } else {
      fcrMpa = (0.764 / (lambdaC * lambdaC)) * Fy;
    }
  } else if (isTwLrfd) {
    // 台灣 LRFD §6.2 一般受壓構材：式 (6.2-2) 與 式 (6.2-3)
    if (lambdaC <= 1.5) {
      fcrMpa = Math.exp(-0.419 * lambdaC * lambdaC) * Fy;
    } else {
      fcrMpa = (0.877 / (lambdaC * lambdaC)) * Fy;
    }
  } else if (Fy / feMin <= 2.25) {
    fcrMpa = Math.pow(0.658, Fy / feMin) * Fy;
  } else {
    fcrMpa = 0.877 * feMin;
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
    const phiPnYieldKN = applyFactor(pnKN, method, 0.9, 1.67);
    if (isTwLrfd) {
      // 台灣 LRFD §4.2～§4.3 & §5.2 式 (5.2-1) 全斷面降伏 vs 式 (5.2-2) 淨斷面斷裂 (φt = 0.75)
      const anRatio = Math.min(Math.max(input.netAreaRatio ?? 1.0, 0.5), 1.0);
      const uFactor = Math.min(Math.max(input.shearLagU ?? 1.0, 0.5), 1.0);
      tensionAeMm2 = sec.areaMm2 * anRatio * uFactor;
      const phiPnRuptureKN = (0.75 * mat.fuMpa * tensionAeMm2) / 1000;
      tensionRuptureGoverns = phiPnRuptureKN < phiPnYieldKN;
      pcKN = Math.min(phiPnYieldKN, phiPnRuptureKN);
    } else {
      pcKN = phiPnYieldKN;
    }
  } else if (isTw && method === 'ASD') {
    // 台灣規範 ASD §4.2：依細長比 KL/r 與 Cc = sqrt(2π²E/Fy) 計算容許軸壓應力 Fa
    const klrEff = Math.sqrt((Math.PI * Math.PI * E) / Math.max(feMin, 1e-6));
    const cc = Math.sqrt((2 * Math.PI * Math.PI * E) / Fy);
    let faMpa: number;
    if (klrEff <= cc) {
      const rCc = klrEff / cc;
      const fs = 5 / 3 + (3 * rCc) / 8 - (rCc * rCc * rCc) / 8;
      faMpa = ((1 - (rCc * rCc) / 2) * Fy) / fs;
    } else {
      faMpa = (12 * Math.PI * Math.PI * E) / (23 * klrEff * klrEff);
    }
    pcKN = (faMpa * aeMm2) / 1000;
  } else {
    // 台灣規範 LRFD §4.2：φc = 0.85；AISC 360：φc = 0.90, Ωc = 1.67
    pcKN = applyFactor(pnKN, method, isTw ? 0.85 : 0.9, 1.67);
  }

  // --- Major-Axis Flexure & LTB (台灣 LRFD §7.2.1～§7.2.3 / 台灣 ASD §5.1 / AISC 360 Ch. F2, F3, F7) ---
  const mpXKNm = (Fy * sec.zxMm3) / 1e6;
  const m1m2 = Math.min(Math.max(input.momentRatioM1M2 ?? 0, -1), 1);
  const cb =
    isTwLrfd && input.autoCbFromM1M2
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

  if (isTwLrfd) {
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
  } else if (sec.category === 'BOX') {
    // Closed rectangular HSS / BOX
    const jaSqrt = Math.sqrt(sec.jMm4 * sec.areaMm2);
    lpMm = (0.13 * E * sec.ryMm * jaSqrt) / (Fy * sec.zxMm3);
    lrMm = (2.0 * E * sec.ryMm * jaSqrt) / (fLMpa * sec.sxMm3);
  } else {
    // Doubly symmetric I-shape
    lpMm = 1.76 * sec.ryMm * sqrtEFy;
    const jcSxh = (sec.jMm4 * 1.0) / (sec.sxMm3 * sec.hoMm);
    const term1 = (E / fLMpa) * jcSxh;
    const term2 = Math.sqrt(
      jcSxh * jcSxh + 6.76 * Math.pow(fLMpa / E, 2)
    );
    lrMm = 1.95 * sec.rtsMm * (E / fLMpa) * Math.sqrt(jcSxh + term2);
    if (!Number.isFinite(lrMm) || lrMm <= lpMm) {
      lrMm = Math.max(lpMm * 2.5, 1.95 * sec.rtsMm * Math.sqrt(term1));
    }
  }

  const evalLtbMnKNm = (lbTestMm: number): { mn: number; zone: 'Plastic' | 'Inelastic LTB' | 'Elastic LTB' } => {
    if (isTwLrfd && sec.category === 'PIPE') {
      return { mn: mpXKNm, zone: 'Plastic' };
    }
    if (isTwLrfd && sec.category === 'WT' && lbTestMm > 1) {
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
      if (isTwLrfd) {
        // 台灣 LRFD §7.2.3 式 (7.2-12)
        const mElasTfCm = (4000 * cb * Math.sqrt(jCm4 * aCm2)) / ((lbTestMm / 10) / ryCm);
        const mElasKNm = (mElasTfCm * KN_PER_TF) / 100;
        return { mn: Math.min(mElasKNm, mpXKNm), zone: 'Elastic LTB' };
      }
      const mElas =
        (2 * E * cb * Math.sqrt(sec.jMm4 * sec.areaMm2)) / (lbTestMm / sec.ryMm) / 1e6;
      return { mn: Math.min(mElas, mpXKNm), zone: 'Elastic LTB' };
    }
    if (lbTestMm <= lrMm) {
      const mn =
        cb *
        (mpXKNm -
          (mpXKNm - (fLMpa * sec.sxMm3) / 1e6) *
            ((lbTestMm - lpMm) / Math.max(lrMm - lpMm, 1)));
      return { mn: Math.min(mn, mpXKNm), zone: 'Inelastic LTB' };
    }
    // Elastic LTB
    if (isTwLrfd) {
      // 台灣 LRFD §7.2.3 式 (7.2-11)
      const lbCm = lbTestMm / 10;
      const mCrTfCm =
        cb *
        (Math.PI / lbCm) *
        Math.sqrt(eTf * iyCm4 * gTf * jCm4 + Math.pow((Math.PI * eTf) / lbCm, 2) * iyCm4 * cwCm6);
      const mCrKNm = (mCrTfCm * KN_PER_TF) / 100;
      return { mn: Math.min(mCrKNm, mpXKNm), zone: 'Elastic LTB' };
    }
    const lbRts = lbTestMm / sec.rtsMm;
    const jcSxh = sec.jMm4 / (sec.sxMm3 * sec.hoMm);
    const fcrLtb =
      ((cb * Math.PI * Math.PI * E) / (lbRts * lbRts)) *
      Math.sqrt(1 + 0.078 * jcSxh * lbRts * lbRts);
    const mn = Math.min((fcrLtb * sec.sxMm3) / 1e6, mpXKNm);
    return { mn, zone: 'Elastic LTB' };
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
  const mcxKNm = applyFactor(mnxKNm, method, 0.9, 1.67);

  // --- Minor-Axis Flexure (台灣 LRFD §7.2.6 上限 1.5My; AISC 360 F6 上限 1.6My) ---
  const minorAxisCapFactor = isTwLrfd ? 1.5 : 1.6;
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
  const mcyKNm = applyFactor(mnyKNm, method, 0.9, 1.67);

  // --- Shear Strength (台灣 LRFD §7.3.2 式 7.3-1～3, kv=5.0, φv=0.90；台灣 ASD §5.2；AISC 360 Ch. G2) ---
  const hTw = sec.webSlenderness;
  const awXMm2 = sec.category === 'BOX' ? 2 * (sec.dMm - 2 * sec.tfMm) * sec.twMm : sec.dMm * sec.twMm;
  const awYMm2 = sec.category === 'BOX' ? 2 * (sec.bfMm - 2 * sec.twMm) * sec.tfMm : 2 * sec.bfMm * sec.tfMm * (5 / 6);

  let cv1: number;
  let vnxKN: number;
  let webKv: number | undefined;
  let stiffenerReqIcm4: number | undefined;
  if (isTwLrfd) {
    const stiffSpacingM = Math.max(input.stiffenerSpacingM ?? 0, 0);
    const hClearMm = Math.max(sec.dMm - 2 * sec.tfMm, 1);
    const aOverH = stiffSpacingM > 0 ? (stiffSpacingM * 1000) / hClearMm : Infinity;
    const kvTw =
      stiffSpacingM > 0 && aOverH <= 3.0 && aOverH <= Math.pow(260 / Math.max(hTw, 1), 2)
        ? 5 + 5 / (aOverH * aOverH)
        : 5.0;
    webKv = kvTw;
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
  } else {
    const kv = 5.34;
    const lim1 = 1.1 * Math.sqrt((kv * E) / Fy);
    cv1 = hTw <= lim1 ? 1.0 : Math.min(1.0, lim1 / hTw);
    vnxKN = (0.6 * Fy * awXMm2 * cv1) / 1000;
  }

  const isRolledFullPhiV = !isTw && sec.category === 'RH' && hTw <= 2.24 * sqrtEFy;
  const phiVx = isRolledFullPhiV ? 1.0 : 0.9;
  const omegaVx = isTw ? 1.5 : isRolledFullPhiV ? 1.5 : 1.67;

  const vcxKN = applyFactor(vnxKN, method, phiVx, omegaVx);
  const vnyKN = (0.6 * Fy * awYMm2 * 1.0) / 1000;
  const vcyKN = applyFactor(vnyKN, method, 0.9, isTw ? 1.5 : 1.67);

  // --- PMM Interaction (台灣 LRFD §8.2 含二階效應 B1*/B2；AISC 360 H1-1a / H1-1b) ---
  const prKN = Math.abs(input.puKN);
  let b1x: number | undefined;
  let b1y: number | undefined;
  let mrxKNm = Math.abs(input.muxKNm);
  let mryKNm = Math.abs(input.muyKNm);
  if (isTwLrfd && input.enableSecondOrder && !isTension && prKN > 0) {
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
  const tuKNm = isTwLrfd ? Math.abs(input.tuKNm ?? 0) : 0;
  let torsionCapKNm: number | undefined;
  let torsionRatio: number | undefined;
  if (isTwLrfd && tuKNm > 0) {
    const tnKNm =
      sec.category === 'BOX'
        ? (0.6 * Fy * 2 * Math.max((sec.dMm - sec.tfMm) * (sec.bfMm - sec.twMm), 1) * Math.min(sec.twMm, sec.tfMm)) / 1e6
        : (0.6 * Fy * sec.jMm4) / Math.max(sec.tfMm, sec.twMm, 1) / 1e6;
    torsionCapKNm = 0.9 * tnKNm;
    torsionRatio = torsionCapKNm > 0 ? tuKNm / torsionCapKNm : 99;
  }

  // Inelastic analysis unbraced length limit Lpd (台灣 LRFD §7.2.4 式 7.2-13 / 7.2-14)
  const lpdM = isTwLrfd
    ? Math.max(
        sec.category === 'BOX'
          ? Math.max(((350 + 210 * m1m2) / fyTf) * ryCm, (210 * ryCm) / fyTf) / 100
          : (((250 + 150 * m1m2) / fyTf) * ryCm) / 100,
        0
      )
    : undefined;

  const axialRatio = pcKN > 0 ? prKN / pcKN : 99;
  const flexXRatio = mcxKNm > 0 ? mrxKNm / mcxKNm : 99;
  const flexYRatio = mcyKNm > 0 ? mryKNm / mcyKNm : 99;
  const shearXRatio = vcxKN > 0 ? vrxKN / vcxKN : 99;
  const shearYRatio = vcyKN > 0 ? vryKN / vcyKN : 99;

  const pmmFormula: 'H1-1a' | 'H1-1b' = axialRatio >= 0.2 ? 'H1-1a' : 'H1-1b';
  const pmmRatio =
    axialRatio >= 0.2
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
      mcKNm: applyFactor(mnVal, method, 0.9, 1.67),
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

  const methodPrefix = method === 'LRFD' ? 'φ' : '1/Ω·';
  const pmmCodeRef = isTwLrfd
    ? pmmFormula === 'H1-1a'
      ? '台灣 LRFD §8.2 (式8.2-1a)'
      : '台灣 LRFD §8.2 (式8.2-1b)'
    : isTw
      ? pmmFormula === 'H1-1a'
        ? '台灣鋼構規範 §7.1 (式7.1-1a)'
        : '台灣鋼構規範 §7.1 (式7.1-1b)'
      : `AISC 360 ${pmmFormula}`;
  const pmmFormulaLabel = isTwLrfd
    ? pmmFormula === 'H1-1a'
      ? '式8.2-1a'
      : '式8.2-1b'
    : isTw
      ? pmmFormula === 'H1-1a'
        ? '式7.1-1a'
        : '式7.1-1b'
      : pmmFormula;
  const checks: SteelCheckItem[] = [
    {
      id: 'pmm',
      title: `雙軸壓彎互制比 (PMM · ${pmmFormulaLabel})`,
      codeRef: pmmCodeRef,
      demand: `Pr/Pc=${axialRatio.toFixed(2)}, Mrx/Mcx=${flexXRatio.toFixed(2)}, Mry/Mcy=${flexYRatio.toFixed(2)}`,
      capacity: '≤ 1.00',
      ratio: pmmRatio,
      pass: pmmRatio <= 1.0,
      note:
        (pmmFormula === 'H1-1a'
          ? `Pr/Pc ≥ 0.2，採${pmmFormulaLabel}`
          : `Pr/Pc < 0.2，採${pmmFormulaLabel}`) +
        (b1x !== undefined ? `（含二階放大 B1x=${b1x.toFixed(2)}, B1y=${b1y?.toFixed(2)}, B2=${(input.b2Factor ?? 1).toFixed(2)}）` : ''),
    },
    {
      id: 'axial',
      title: isTension
        ? isTwLrfd && tensionRuptureGoverns
          ? '軸向抗拉強度檢核（淨斷面斷裂控制）'
          : '軸向抗拉強度檢核'
        : `軸向抗壓挫屈檢核 (${governingBucklingMode})`,
      codeRef: isTwLrfd
        ? isTension
          ? tensionRuptureGoverns
            ? '台灣 LRFD §5.2 (式5.2-2, φt=0.75)'
            : '台灣 LRFD §5.2 (式5.2-1, φt=0.90)'
          : sec.category === 'BOX'
            ? '台灣 LRFD §6.6 銲接箱型柱 (式6.6-1～3, φc=0.85)'
            : '台灣 LRFD §6.2 (式6.2-1～4, φc=0.85)'
        : isTw
          ? isTension
            ? '台灣鋼構規範 §3.1'
            : `台灣鋼構規範 §4.2 (${method === 'LRFD' ? 'φc=0.85' : 'Fa'})`
          : isTension
            ? 'AISC 360 D2'
            : 'AISC 360 E3/E4',
      demand: formatForce(prKN, unit),
      capacity: `${isTw && method === 'ASD' && !isTension ? 'Fa·Ae' : `${methodPrefix}Pn`} = ${formatForce(pcKN, unit)}`,
      ratio: axialRatio,
      pass: axialRatio <= 1.0,
      note: isTension
        ? isTwLrfd
          ? `Ag=${(sec.areaMm2 / 100).toFixed(1)} cm², Ae=${(tensionAeMm2 / 100).toFixed(1)} cm²（An/Ag=${(input.netAreaRatio ?? 1).toFixed(2)}, U=${(input.shearLagU ?? 1).toFixed(2)}）`
          : `Ag=${(sec.areaMm2 / 100).toFixed(1)} cm²`
        : `KL/rx=${klRx.toFixed(1)}, KL/ry=${klRy.toFixed(1)}, λc=${lambdaC.toFixed(2)}, Fcr=${fcrMpa.toFixed(1)} MPa`,
    },
    {
      id: 'flex-x',
      title: `強軸抗彎與側向扭轉挫屈 (LTB · ${ltbZone})`,
      codeRef: isTwLrfd
        ? '台灣 LRFD §7.2.2～§7.2.4 (φb=0.90)'
        : isTw
          ? '台灣鋼構規範 §5.1'
          : sec.category === 'BOX'
            ? 'AISC 360 F7'
            : 'AISC 360 F2/F3',
      demand: formatMoment(mrxKNm, unit),
      capacity: `${methodPrefix}Mnx = ${formatMoment(mcxKNm, unit)}`,
      ratio: flexXRatio,
      pass: flexXRatio <= 1.0,
      note: `Lp=${(lpMm / 1000).toFixed(2)}m, Lr=${(lrMm / 1000).toFixed(2)}m${lpdM !== undefined ? `, Lpd=${lpdM.toFixed(2)}m` : ''}, Lb=${input.lbM.toFixed(2)}m, Cb=${cb.toFixed(2)}${isTw ? `, Fr=${frMpa.toFixed(0)}MPa` : ''}`,
    },
    {
      id: 'flex-y',
      title: '弱軸抗彎強度檢核',
      codeRef: isTwLrfd
        ? '台灣 LRFD §7.2.6 (Mn≤1.5My)'
        : isTw
          ? '台灣鋼構規範 §5.1'
          : sec.category === 'BOX'
            ? 'AISC 360 F7'
            : 'AISC 360 F6',
      demand: formatMoment(mryKNm, unit),
      capacity: `${methodPrefix}Mny = ${formatMoment(mcyKNm, unit)}`,
      ratio: flexYRatio,
      pass: flexYRatio <= 1.0,
    },
    {
      id: 'shear-x',
      title: '腹板強軸抗剪檢核',
      codeRef: isTwLrfd
        ? stiffenerReqIcm4 !== undefined
          ? '台灣 LRFD §7.3.2 / §7.4 (含橫向加勁板)'
          : '台灣 LRFD §7.3.2 (式7.3-1～3, φv=0.90)'
        : isTw
          ? '台灣鋼構規範 §5.2'
          : 'AISC 360 G2',
      demand: formatForce(vrxKN, unit),
      capacity: `${methodPrefix}Vnx = ${formatForce(vcxKN, unit)}`,
      ratio: shearXRatio,
      pass: shearXRatio <= 1.0,
      note: `h/tw=${sec.webSlenderness.toFixed(1)}, Cv1=${cv1.toFixed(2)}${webKv !== undefined ? `, kv=${webKv.toFixed(2)}` : ''}${stiffenerReqIcm4 !== undefined ? `, 加勁板 Ist≥${stiffenerReqIcm4.toFixed(1)} cm⁴` : ''}`,
    },
    {
      id: 'shear-y',
      title: '弱軸抗剪檢核',
      codeRef: isTwLrfd
        ? '台灣 LRFD §7.3.2 (φv=0.90)'
        : isTw
          ? '台灣鋼構規範 §5.2'
          : 'AISC 360 G2/G4',
      demand: formatForce(vryKN, unit),
      capacity: `${methodPrefix}Vny = ${formatForce(vcyKN, unit)}`,
      ratio: shearYRatio,
      pass: shearYRatio <= 1.0,
    },
  ];

  if (isTwLrfd && torsionCapKNm !== undefined && torsionRatio !== undefined) {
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

  if (isTwLrfd) {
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
  }

  if (input.seismicDuctility !== 'none' && seismicLimitFlange && seismicLimitWeb) {
    const flgR = sec.flangeSlenderness / seismicLimitFlange;
    const webR = sec.webSlenderness / seismicLimitWeb;
    checks.push({
      id: 'seismic-wt',
      title: `耐震斷面寬厚比檢核 (${input.seismicDuctility === 'hd' ? '高韌性 SMF' : '中韌性 IMF'})`,
      codeRef: isTw ? '台灣鋼構規範 表13.1' : 'AISC 341 Table D1.1',
      demand: `翼板=${sec.flangeSlenderness.toFixed(1)}, 腹板=${sec.webSlenderness.toFixed(1)}`,
      capacity: `限值 ${seismicLimitFlange.toFixed(1)} / ${seismicLimitWeb.toFixed(1)}`,
      ratio: Math.max(flgR, webR),
      pass: seismicDuctilityOk,
    });
  }

  return {
    section: sec,
    material: mat,
    designCode: code,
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
 * 依據：
 * - TW_STEEL：台灣鋼構造建築物鋼結構設計技術規範第 13 章 (§13.4 特殊抗彎構架 SMF / §9.7)
 * - AISC_360：AISC 358-22 Ch. 5 (RBS) / Ch. 8 (WUF-W) & AISC 341-22 (SMF)
 */
export function analyzeSteelRbsConnection(
  input: SteelRbsInput,
  unit: SteelUnitSystem,
  code: SteelDesignCode = 'TW_STEEL'
): SteelRbsResult {
  const isTw = code === 'TW_STEEL';
  const beamItem = getSteelSectionItem(input.beamSectionId);
  const colItem = getSteelSectionItem(input.columnSectionId);
  const beamSec = computeSectionProperties(beamItem);
  const colSec = computeSectionProperties(colItem);
  const beamMat = getSteelMaterial(input.beamMaterialId);
  const colMat = getSteelMaterial(input.columnMaterialId);

  // RBS Geometric Limits (台灣規範 §13.4.5 / AISC 358 §5.3.1)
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

  // Strong Column - Weak Beam (SCWB, 台灣規範 §13.4.3 / AISC 341 E3.4a)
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

  // Panel Zone Shear Check (台灣規範 §9.7 / §13.4.4: φv = 0.90; AISC 341 E3.6e: φv = 1.0)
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
  const phiPz = isTw ? 0.9 : 1.0;
  const pzCapacityVcKN = phiPz * rvPzKN;
  const pzRatio = pzCapacityVcKN > 0 ? pzDemandVuKN / pzCapacityVcKN : 99;

  // Continuity plate / Internal Diaphragm minimum thickness
  const minContinuityPlateMm =
    input.jointSide === 'interior'
      ? Math.max(beamSec.tfMm, 12)
      : Math.max(0.5 * beamSec.tfMm, 10);
  const continuityPlateOk = input.continuityPlateThicknessMm >= minContinuityPlateMm;

  // Beam Web Shear Connection Check for V_RBS (台灣 LRFD §10.2.4 / §10.3.1; AISC 358 φv = 1.0)
  let webConnCapacityKN = 0;
  if (input.webConnType === 'CJP') {
    const awWeb = (beamSec.dMm - 2 * beamSec.tfMm) * beamSec.twMm;
    webConnCapacityKN = ((isTw ? 0.9 : 1.0) * 0.6 * beamMat.fyMpa * awWeb) / 1000;
  } else {
    const boltStrength = getBoltStrengthForCode(input.webBoltGradeId, code);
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
      codeRef: isTw ? '台灣鋼構規範 §13.4.5' : 'AISC 358 §5.3.1',
      demand: `a=${a} / b=${b} / c=${c} mm`,
      capacity: `a[${aMinMm.toFixed(0)}~${aMaxMm.toFixed(0)}] · b[${bMinMm.toFixed(0)}~${bMaxMm.toFixed(0)}] · c[${cMinMm.toFixed(0)}~${cMaxMm.toFixed(0)}]`,
      ratio: geomOk ? 0.85 : 1.15,
      pass: geomOk,
      note: `切削圓弧半徑 R = ${cutRadiusMm.toFixed(1)} mm，ZRBS = ${(zRbsMm3 / 1e3).toFixed(0)} cm³`,
    });
    checks.push({
      id: 'rbs-face',
      title: '柱面需求彎矩檢核 (Mf ≤ φd·Mpe)',
      codeRef: isTw ? '台灣鋼構規範 §13.4.5' : 'AISC 358 §5.8 Step 6',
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
      codeRef: isTw ? '台灣鋼構規範 §13.4.3' : 'AISC 341 E3.4a',
      demand: `ΣM*pb = ${formatMoment(sumMpbKNm, unit)}`,
      capacity: `ΣM*pc = ${formatMoment(sumMpcKNm, unit)} (比值 ${scwbRatio.toFixed(2)})`,
      ratio: scwbInverseRatio,
      pass: scwbOk,
      note: input.jointSide === 'interior' ? '雙側內柱接頭' : '單側外柱接頭',
    },
    {
      id: 'panel-zone',
      title: '柱腹板接頭區抗剪檢核 (Panel Zone)',
      codeRef: isTw ? '台灣鋼構規範 §13.4.4 / LRFD §11.2.7 (φv=0.9)' : 'AISC 360 J10.6 / 341 E3.6e',
      demand: `Vu,pz = ${formatForce(pzDemandVuKN, unit)}`,
      capacity: `φRv = ${formatForce(pzCapacityVcKN, unit)}`,
      ratio: pzRatio,
      pass: pzRatio <= 1.0,
      note: `接頭區總腹板厚 tpz = ${tpzMm.toFixed(1)} mm（含補強板 ${input.doublerPlateThicknessMm} mm）`,
    },
    {
      id: 'continuity',
      title: colSec.category === 'BOX' ? '箱型柱內橫隔板厚度檢核' : '柱連續加勁板 (Continuity Plate) 厚度',
      codeRef: isTw ? '台灣鋼構規範 §13.4.4' : 'AISC 341 E3.6f',
      demand: `規範最小 ${minContinuityPlateMm.toFixed(1)} mm`,
      capacity: `配置 ${input.continuityPlateThicknessMm.toFixed(1)} mm`,
      ratio: minContinuityPlateMm / Math.max(input.continuityPlateThicknessMm, 1),
      pass: continuityPlateOk,
    },
    {
      id: 'web-conn',
      title: `梁腹板抗剪接合 (${input.webConnType === 'CJP' ? '全滲透焊接 CJP' : `高強度螺栓 ${input.webBoltCount}-M${input.webBoltDiaMm}`})`,
      codeRef: isTw
        ? input.webConnType === 'CJP'
          ? '台灣鋼構規範 §13.4.5 / LRFD §10.2.4'
          : '台灣鋼構規範 §13.4.5 / LRFD §10.3.1'
        : 'AISC 358 §5.8 Step 8',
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
 * 依據：
 * - TW_STEEL：台灣鋼構造建築物鋼結構設計技術規範（LRFD 第 10 章：§10.2 銲接、§10.3 螺栓、§10.4 斷裂與塊狀撕裂、§10.5 連接元件）
 * - AISC_360：AISC 360-22 Ch. J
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
  unit: SteelUnitSystem,
  code: SteelDesignCode = 'TW_STEEL'
): SteelConnectionResult {
  const isTw = code === 'TW_STEEL';
  const boltGrade = getBoltGrade(input.boltGradeId);
  const boltStrength = getBoltStrengthForCode(input.boltGradeId, code);
  const plateMat = getSteelMaterial(input.plateMaterialId);
  const electrode = getWeldElectrode(input.weldElectrodeId);

  const geom = generateConnectionBoltLayout(input);
  const { layoutMode, bolts: rawBolts, plateHeightMm, plateWidthMm } = geom;
  const totalBolts = Math.max(rawBolts.length, 1);
  const db = input.boltDiaMm;
  // 台灣 LRFD 表 10.3-5 標準孔徑為 d + 1.5 mm（淨面積另加 1.5 mm）；AISC 公制標準孔 d + 2 mm
  const dh = isTw ? db + 1.5 : db + 2;
  const netHoleWidth = isTw ? dh + 1.5 : dh + 2;
  const abMm2 = (Math.PI * db * db) / 4;

  // True bolt group centroid in plate-local coordinates
  const centroidXMm =
    rawBolts.reduce((acc, b) => acc + b.plateXMm, 0) / totalBolts;
  const centroidYMm =
    rawBolts.reduce((acc, b) => acc + b.plateYMm, 0) / totalBolts;

  // Actual spacing & edge distances across all bolts
  let minActualSpacingMm = Infinity;
  let maxActualSpacingMm = 0;
  if (rawBolts.length > 1) {
    for (let i = 0; i < rawBolts.length; i++) {
      let nearest = Infinity;
      for (let j = 0; j < rawBolts.length; j++) {
        if (i === j) continue;
        const dist = Math.hypot(
          rawBolts[i].plateXMm - rawBolts[j].plateXMm,
          rawBolts[i].plateYMm - rawBolts[j].plateYMm
        );
        if (dist < minActualSpacingMm) minActualSpacingMm = dist;
        if (dist < nearest) nearest = dist;
      }
      if (nearest > maxActualSpacingMm) maxActualSpacingMm = nearest;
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
      : Math.max(
          minBoltX,
          plateWidthMm - maxBoltX,
          plateHeightMm / 2 - maxBoltY,
          plateHeightMm / 2 + minBoltY
        );

  const vu = Math.abs(input.vuKN);
  const nu = Math.max(input.nuKN, 0);
  const perBoltTensionKN = nu / totalBolts;

  // Bolt nominal shear capacity (台灣 LRFD §10.3.1 表 10.3-2 / AISC J3.6)
  const fnv = input.boltThreadsInShearPlane
    ? boltStrength.fnvThreadsInMpa
    : boltStrength.fnvMpa;
  const rnShearKN = (fnv * abMm2 * input.shearPlanes) / 1000;
  const phiRnShearKN = applyFactor(rnShearKN, method, 0.75, 2.0);

  // Bolt hole bearing & tearout on shear tab plate (台灣 LRFD §10.3.9 式 10.3-2 / AISC J3.10)
  const lcEdge = Math.max(minActualEdgeMm - dh / 2, 1);
  const lcInner =
    rawBolts.length > 1 ? Math.max(minActualSpacingMm - dh, 1) : 1e6;
  const lcMin = Math.min(lcEdge, lcInner);
  const rnBearingKN =
    Math.min(
      1.2 * lcMin * input.plateThicknessMm * plateMat.fuMpa,
      2.4 * db * input.plateThicknessMm * plateMat.fuMpa
    ) / 1000;
  const phiRnBearingKN = applyFactor(rnBearingKN, method, 0.75, 2.0);

  // Slip-critical capacity (台灣 LRFD §10.3.6 式 10.3-1 & §10.3.7 拉剪折減 / AISC J3.8 & J3.9)
  const mu = input.fayingSurfaceClass === 'B' ? 0.5 : isTw ? 0.33 : 0.3;
  const du = 1.13;
  const hf = 1.0;
  const tbKN = getBoltMinPretensionKN(input.boltGradeId, db, code);
  const slipTensionFactor =
    nu > 0.01
      ? method === 'LRFD'
        ? Math.max(1 - nu / (du * tbKN * totalBolts), 0)
        : Math.max(1 - nu / (0.8 * tbKN * totalBolts), 0)
      : 1.0;
  const rnSlipKN = mu * du * hf * tbKN * input.shearPlanes * slipTensionFactor;
  const phiRnSlipKN = applyFactor(rnSlipKN, method, 1.0, 1.5);

  const phiRnBoltEffKN = input.checkSlipCritical
    ? Math.min(phiRnShearKN, phiRnBearingKN, phiRnSlipKN)
    : Math.min(phiRnShearKN, phiRnBearingKN);

  // Bolt nominal tension capacity (台灣 LRFD §10.3.1 表 10.3-2 / AISC J3.6)
  const rnTensionKN = (boltStrength.fntMpa * abMm2) / 1000;
  const phiRnTensionKN = applyFactor(rnTensionKN, method, 0.75, 2.0);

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

  // Combined Tension + Shear Interaction (台灣 LRFD §10.3.4 表 10.3-3 / C10.3-3；其餘採橢圓互制)
  const shearUtil = phiRnBoltEffKN > 0 ? maxBoltShearKN / phiRnBoltEffKN : 99;
  const tensUtil = phiRnTensionKN > 0 ? perBoltTensionKN / phiRnTensionKN : 0;
  let boltInteractionRatio = shearUtil;
  if (perBoltTensionKN > 0.01) {
    if (isTw && method === 'LRFD') {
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
    } else {
      boltInteractionRatio = Math.max(
        shearUtil,
        tensUtil,
        Math.hypot(shearUtil, tensUtil)
      );
    }
  }

  // Minimum & maximum spacing / edge distance (台灣 LRFD §10.3.11, §10.3.12 表 10.3-7, §10.3.13 / AISC J3.3~J3.5)
  const minPitchMm = Math.ceil((isTw ? 3.0 : 2.67) * db);
  const twEdges = getTwBoltMinEdgeDistMm(db);
  const minEdgeMm = isTw ? twEdges.rolledOrThermal : Math.ceil(1.5 * db);
  const maxEdgeMm = Math.min(12 * input.plateThicknessMm, 150);
  const maxPitchMm = Math.min(24 * input.plateThicknessMm, 300);
  const spacingOk =
    rawBolts.length <= 1 ||
    (minActualSpacingMm >= minPitchMm - 1e-6 && maxActualSpacingMm <= maxPitchMm + 1e-6);
  const edgeOk =
    minActualEdgeMm >= minEdgeMm - 1e-6 && maxActualEdgeMm <= maxEdgeMm + 1e-6;
  const geometryOk = spacingOk && edgeOk;

  // Cluster bolts by X-line (tolerance = dh) for accurate net shear & block shear on arbitrary layouts
  const xClusters: Array<{ xAvg: number; count: number }> = [];
  for (const b of [...rawBolts].sort((a, c) => a.plateXMm - c.plateXMm)) {
    const last = xClusters[xClusters.length - 1];
    if (last && Math.abs(b.plateXMm - last.xAvg) <= dh) {
      last.xAvg = (last.xAvg * last.count + b.plateXMm) / (last.count + 1);
      last.count += 1;
    } else {
      xClusters.push({ xAvg: b.plateXMm, count: 1 });
    }
  }
  const maxBoltsInLine = Math.max(...xClusters.map((cl) => cl.count), 1);
  const leftmostLineCount = xClusters[0]?.count ?? 1;
  const distinctColCount = Math.max(xClusters.length, 1);

  // Shear Tab Plate Checks (台灣 LRFD §10.5.2 式 10.5-3 剪力降伏 φ=0.90, 式 10.5-4 剪力斷裂 φ=0.75; AISC J4.2 φ=1.0)
  const agvMm2 = plateHeightMm * input.plateThicknessMm;
  const anvMm2 = Math.max(
    (plateHeightMm - maxBoltsInLine * netHoleWidth) * input.plateThicknessMm,
    1
  );
  const plateGrossShearCapKN = applyFactor(
    (0.6 * plateMat.fyMpa * agvMm2) / 1000,
    method,
    isTw ? 0.9 : 1.0,
    1.5
  );
  const plateNetShearCapKN = applyFactor(
    (0.6 * plateMat.fuMpa * anvMm2) / 1000,
    method,
    0.75,
    2.0
  );

  // Block Shear Rupture (台灣 LRFD §10.4 (3) 式 10.4-3 / 10.4-4；AISC 360 Eq. J4-5)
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
  if (isTw) {
    const fuAnt = plateMat.fuMpa * antBlock;
    const shearRupt = 0.6 * plateMat.fuMpa * anvBlock;
    const upperBound = shearRupt + fuAnt;
    if (fuAnt >= shearRupt) {
      // 式 (10.4-3)：Fu Ant >= 0.6 Fu Anv
      rnBlockKN = Math.min(0.6 * plateMat.fyMpa * agvBlock + fuAnt, upperBound) / 1000;
      blockEqNote = 'Fu·Ant ≥ 0.6Fu·Anv，採式 (10.4-3) 剪力降伏＋張力斷裂';
    } else {
      // 式 (10.4-4)：0.6 Fu Anv >= Fu Ant
      rnBlockKN = Math.min(shearRupt + plateMat.fyMpa * agtBlock, upperBound) / 1000;
      blockEqNote = '0.6Fu·Anv ≥ Fu·Ant，採式 (10.4-4) 剪力斷裂＋張力降伏';
    }
  } else {
    const ubs = distinctColCount === 1 ? 1.0 : 0.5;
    rnBlockKN =
      Math.min(
        0.6 * plateMat.fuMpa * anvBlock + ubs * plateMat.fuMpa * antBlock,
        0.6 * plateMat.fyMpa * agvBlock + ubs * plateMat.fuMpa * antBlock
      ) / 1000;
    blockEqNote = `AISC Eq. J4-5（Ubs = ${ubs.toFixed(1)}）`;
  }
  const blockShearCapKN = applyFactor(rnBlockKN, method, 0.75, 2.0);

  // Fillet Weld Checks (台灣 LRFD §10.2.2 表 10.2-4 & §10.2.4 表 10.2-5 / AISC J2.4)
  const minWeldLegMm = isTw
    ? input.plateThicknessMm <= 6
      ? 3
      : input.plateThicknessMm <= 12
        ? 5
        : input.plateThicknessMm <= 19
          ? 6
          : 8
    : input.plateThicknessMm <= 6
      ? 3
      : input.plateThicknessMm <= 13
        ? 5
        : input.plateThicknessMm <= 19
          ? 6
          : 8;
  const maxWeldLegMm = isTw
    ? input.plateThicknessMm > 6
      ? Number((input.plateThicknessMm - 1.5).toFixed(1))
      : input.plateThicknessMm
    : input.plateThicknessMm >= 6
      ? input.plateThicknessMm - 2
      : input.plateThicknessMm;
  const weldLegOk = input.weldLegMm >= minWeldLegMm && input.weldLegMm <= maxWeldLegMm;

  const weldEffectiveThroatMm = 0.7071 * input.weldLegMm;
  const thetaRad = (Math.min(Math.max(input.weldLoadAngleDeg, 0), 90) * Math.PI) / 180;
  // 台灣 LRFD 表 10.2-5 填角銲一律採 Fw = 0.6 F_EXX (φ=0.75)，不計入方向強度提升係數
  const directionalFactor = isTw ? 1.0 : 1 + 0.5 * Math.pow(Math.sin(thetaRad), 1.5);
  const fnwMpa = 0.6 * electrode.fexxMpa * directionalFactor;
  const rnWeldMetalKN =
    (fnwMpa * weldEffectiveThroatMm * input.weldLengthMm * input.weldSides) / 1000;
  const weldMetalCapKN = applyFactor(rnWeldMetalKN, method, 0.75, 2.0);
  // 表 10.2-5 註[f] & §10.5.2：同時檢核接合母材剪力面強度 φF_BM = 0.90 × 0.6Fy (LRFD)
  const rnBaseMetalShearKN = (0.6 * plateMat.fyMpa * input.plateThicknessMm * input.weldLengthMm) / 1000;
  const baseMetalShearCapKN = applyFactor(rnBaseMetalShearKN, method, isTw ? 0.9 : 1.0, 1.5);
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
      codeRef: isTw ? '台灣 LRFD §10.3.1 / §10.3.4 / §10.3.6～7' : 'AISC 360 J3.6 / J3.7 / J3.9',
      demand: `單栓最大 Rmax=${formatForce(maxBoltShearKN, unit)}${perBoltTensionKN > 0 ? ` · T=${formatForce(perBoltTensionKN, unit)}` : ''}`,
      capacity: `有效承載 ${formatForce(phiRnBoltEffKN, unit)}/栓`,
      ratio: boltInteractionRatio,
      pass: boltInteractionRatio <= 1.0,
      note: input.checkSlipCritical
        ? `含摩阻型防滑 (Class ${input.fayingSurfaceClass}, μ=${mu}, Tb=${formatForce(tbKN, unit)}${slipTensionFactor < 0.999 ? `, 拉力折減 ${slipTensionFactor.toFixed(2)}` : ''})：剪力 ${formatForce(phiRnShearKN, unit)} / 承壓 ${formatForce(phiRnBearingKN, unit)} / 防滑 ${formatForce(phiRnSlipKN, unit)}`
        : `承壓型：單栓剪力 ${formatForce(phiRnShearKN, unit)} / 孔壁承壓 ${formatForce(phiRnBearingKN, unit)}${perBoltTensionKN > 0.01 && isTw && method === 'LRFD' ? '（含表10.3-3拉剪互制）' : ''}`,
    },
    {
      id: 'bolt-geom',
      title: '螺栓孔距與邊距規範限值',
      codeRef: isTw ? '台灣 LRFD §10.3.11～§10.3.13 (表10.3-7)' : 'AISC 360 J3.3～J3.5',
      demand: geomDemandStr,
      capacity: `孔距 [${minPitchMm}~${maxPitchMm}] · 邊距 [${minEdgeMm}~${maxEdgeMm}] mm`,
      ratio: geometryOk ? 0.8 : 1.15,
      pass: geometryOk,
      note: isTw
        ? `標準孔 dh=${dh}mm；表10.3-7 軋壓/熱切邊≥${twEdges.rolledOrThermal}mm（剪斷邊≥${twEdges.sheared}mm）；最大邊距≤min(12t,150)`
        : undefined,
    },
    {
      id: 'plate-gross',
      title: '接合板全斷面剪力降伏',
      codeRef: isTw ? '台灣 LRFD §10.5.2 (式10.5-3)' : 'AISC 360 J4-3',
      demand: formatForce(vu, unit),
      capacity: formatForce(plateGrossShearCapKN, unit),
      ratio: grossRatio,
      pass: grossRatio <= 1.0,
    },
    {
      id: 'plate-net',
      title: '接合板淨斷面剪力斷裂',
      codeRef: isTw ? '台灣 LRFD §10.5.2 (式10.5-4)' : 'AISC 360 J4-4',
      demand: formatForce(vu, unit),
      capacity: formatForce(plateNetShearCapKN, unit),
      ratio: netRatio,
      pass: netRatio <= 1.0,
    },
    {
      id: 'block-shear',
      title: '接合板塊狀剪力撕裂 (Block Shear)',
      codeRef: isTw ? '台灣 LRFD §10.4 (式10.4-3/4)' : 'AISC 360 J4-5',
      demand: formatForce(vu, unit),
      capacity: formatForce(blockShearCapKN, unit),
      ratio: blockRatio,
      pass: blockRatio <= 1.0,
      note: blockEqNote,
    },
    {
      id: 'weld-cap',
      title: `角焊道強度檢核 (${input.weldSides === 2 ? '雙面' : '單面'} w=${input.weldLegMm}mm × L=${input.weldLengthMm}mm)`,
      codeRef: isTw ? '台灣 LRFD §10.2.2 / §10.2.4 (表10.2-5)' : 'AISC 360 J2.4',
      demand: `含偏心等效 ${formatForce(weldDemandKN, unit)}`,
      capacity: `${formatForce(weldCapKN, unit)} (${baseMetalGovernsWeld ? '母材剪力控制' : electrode.id})`,
      ratio: weldRatio,
      pass: weldRatio <= 1.0 && weldLegOk,
      note: weldLegOk
        ? `有效喉厚 te=${weldEffectiveThroatMm.toFixed(1)}mm，焊腳符合 [${minWeldLegMm}~${maxWeldLegMm}] mm${isTw ? '（表10.2-5 採 0.6FEXX，無方向提升）' : ''}`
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
    geometryOk,
    plateGrossShearCapKN,
    plateNetShearCapKN,
    blockShearCapKN,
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
 * 4. 柱底板 (Base Plate) 與基礎錨栓 (Anchor Rod) 設計檢核
 * 依據：
 * - TW_STEEL：台灣鋼構造建築物鋼結構設計技術規範 (§9.8 混凝土承壓、§9.3.2) & 混凝土結構設計規範第 17 章
 * - AISC_360：AISC Design Guide 1 (2nd Ed.) / AISC 360 J8 / ACI 318 Ch. 17
 */
export function analyzeSteelBasePlate(
  input: SteelBasePlateInput,
  method: SteelDesignMethod,
  unit: SteelUnitSystem,
  code: SteelDesignCode = 'TW_STEEL'
): SteelBasePlateResult {
  const isTw = code === 'TW_STEEL';
  const colItem = getSteelSectionItem(input.columnSectionId);
  const colSec = computeSectionProperties(colItem);
  const plateMat = getSteelMaterial(input.plateMaterialId);
  const anchorGrade = getAnchorRodGrade(input.anchorGradeId);

  const N = Math.max(input.plateNMm, colSec.dMm + 40);
  const B = Math.max(input.plateBMm, colSec.bfMm + 40);
  const a1Mm2 = N * B;
  const a2Mm2 = Math.max(input.pedestalNMm * input.pedestalBMm, a1Mm2);
  const sqrtA2A1 = Math.min(Math.sqrt(a2Mm2 / a1Mm2), 2.0);

  // Concrete bearing strength fp_max (台灣規範 §9.8: LRFD φc=0.60, ASD Fp=0.35fc'√(A2/A1); AISC J8: φc=0.65, Ω=2.31)
  const fpNominalMpa = 0.85 * input.concreteFcMpa * sqrtA2A1;
  const fpMaxMpa = isTw
    ? method === 'LRFD'
      ? 0.6 * fpNominalMpa
      : 0.35 * input.concreteFcMpa * sqrtA2A1
    : applyFactor(fpNominalMpa, method, 0.65, 2.31);

  const puN = Math.max(input.puKN * 1000, 1);
  const muNmm = Math.abs(input.muKNm) * 1e6;
  const eccentricityMm = muNmm / puN;

  // Critical eccentricity e_crit = N/2 - Pr / (2 * q_max)
  const qMaxNPerMm = fpMaxMpa * B;
  const eCritMm = Math.max(N / 2 - puN / (2 * qMaxNPerMm), 0);

  let caseLabel: SteelBasePlateResult['caseLabel'] = '純壓／同心受壓';
  let bearingLengthYMm = N;
  let bearingStressMpa = puN / a1Mm2;
  let tensionForceTuKN = 0;

  // Distance from column center to tension anchor rod f
  const fMm = Math.max(N / 2 - input.anchorEdgeDistMm, colSec.dMm / 2);

  if (eccentricityMm < 1.0) {
    caseLabel = '純壓／同心受壓';
    bearingLengthYMm = N;
    bearingStressMpa = puN / a1Mm2;
  } else if (eccentricityMm <= eCritMm) {
    caseLabel = '小偏心受壓（全斷面受壓）';
    bearingLengthYMm = Math.max(N - 2 * eccentricityMm, 1);
    bearingStressMpa = puN / (B * bearingLengthYMm);
  } else {
    caseLabel = '大偏心壓彎（錨栓受拉）';
    const bTerm = fMm + N / 2;
    const disc = bTerm * bTerm - (2 * puN * (eccentricityMm + fMm)) / qMaxNPerMm;
    if (disc >= 0) {
      bearingLengthYMm = Math.max(bTerm - Math.sqrt(disc), 10);
      bearingStressMpa = fpMaxMpa;
      tensionForceTuKN = Math.max((qMaxNPerMm * bearingLengthYMm - puN) / 1000, 0);
    } else {
      bearingLengthYMm = bTerm;
      const requiredQ = (2 * puN * (eccentricityMm + fMm)) / (bTerm * bTerm);
      bearingStressMpa = requiredQ / B;
      tensionForceTuKN = Math.max((requiredQ * bearingLengthYMm - puN) / 1000, 0);
    }
  }

  const bearingRatio = fpMaxMpa > 0 ? bearingStressMpa / fpMaxMpa : 99;

  // Base plate cantilever lengths m, n, lambda*n'
  const dEff = colSec.category === 'BOX' ? 0.95 * colSec.dMm : 0.95 * colSec.dMm;
  const bfEff = colSec.category === 'BOX' ? 0.95 * colSec.bfMm : 0.8 * colSec.bfMm;
  const mMm = Math.max((N - dEff) / 2, 1);
  const nMm = Math.max((B - bfEff) / 2, 1);
  const nPrimeMm = Math.sqrt(colSec.dMm * colSec.bfMm) / 4;
  const xParam = Math.min(
    ((4 * colSec.dMm * colSec.bfMm) / Math.pow(colSec.dMm + colSec.bfMm, 2)) *
      Math.min(bearingRatio, 1.0),
    1.0
  );
  const lambdaFactor = Math.min((2 * Math.sqrt(xParam)) / (1 + Math.sqrt(1 - xParam)), 1.0);
  const lambdaNPrimeMm = colSec.category === 'BOX' ? 0 : lambdaFactor * nPrimeMm;

  // Compression-side bending moment per unit width Mpl (N-mm/mm)
  const lMax = Math.max(mMm, nMm, lambdaNPrimeMm);
  const mplComp =
    bearingLengthYMm >= mMm
      ? (bearingStressMpa * lMax * lMax) / 2
      : bearingStressMpa * bearingLengthYMm * (mMm - bearingLengthYMm / 2);

  // 台灣規範 ASD 矩形底板容許彎曲應力 Fb = 0.75 Fy（對應 6*Mpl/(0.75*Fy) = 4*Mpl/(0.50*Fy)）；LRFD φb = 0.90
  const tpCompReqMm =
    isTw && method === 'ASD'
      ? Math.sqrt((6 * Math.max(mplComp, 0)) / (0.75 * plateMat.fyMpa))
      : Math.sqrt((4 * Math.max(mplComp, 0)) / ((method === 'LRFD' ? 0.9 : 1 / 1.67) * plateMat.fyMpa));

  // Tension-side bending moment at tension flange (lever arm x = f - d/2 + tf/2)
  const xAnchorLeverMm = Math.max(fMm - (colSec.dMm / 2 - colSec.tfMm / 2), 10);
  const mplTens = tensionForceTuKN > 0 ? (tensionForceTuKN * 1000 * xAnchorLeverMm) / B : 0;
  const tpTensReqMm =
    isTw && method === 'ASD'
      ? Math.sqrt((6 * Math.max(mplTens, 0)) / (0.75 * plateMat.fyMpa))
      : Math.sqrt((4 * Math.max(mplTens, 0)) / ((method === 'LRFD' ? 0.9 : 1 / 1.67) * plateMat.fyMpa));

  const tpReqMm = Math.max(tpCompReqMm, tpTensReqMm, 12);
  const plateThicknessRatio = tpReqMm / Math.max(input.plateThicknessMm, 1);

  // Anchor Rod Checks (Tension, Concrete Breakout, Shear)
  const tensionAnchorCount = Math.max(Math.floor(input.anchorTotalCount / 2), 1);
  const anchorAreaMm2 = (Math.PI * input.anchorDiaMm * input.anchorDiaMm) / 4;
  const perAnchorTensKN = applyFactor(
    (0.75 * anchorGrade.fuMpa * anchorAreaMm2) / 1000,
    method,
    0.75,
    2.0
  );
  const anchorTensCapTotalKN = perAnchorTensKN * tensionAnchorCount;

  const nbSingleKN = (10 * Math.sqrt(input.concreteFcMpa) * Math.pow(input.anchorEmbedmentMm, 1.5)) / 1000;
  const groupFactor = Math.min(1 + 0.45 * (tensionAnchorCount - 1), tensionAnchorCount * 0.85);
  const concreteBreakoutCapKN = applyFactor(nbSingleKN * groupFactor, method, 0.7, 2.15);

  const effTensCapKN = Math.min(anchorTensCapTotalKN, concreteBreakoutCapKN);
  const anchorTensRatio = tensionForceTuKN > 0 ? tensionForceTuKN / effTensCapKN : 0;

  // Base Shear Transfer: Friction (台灣 LRFD §10.10.2 式 10.10-1) + Anchor Rod Shear (表 10.3-2 螺紋內 0.40Fu)
  const frictionShearCapKN =
    applyFactor((input.frictionCoeff * puN) / 1000, method, 0.75, 2.0);
  const anchorShearCoeff = isTw ? 0.4 : 0.45;
  const perAnchorShearKN = applyFactor(
    (anchorShearCoeff * anchorGrade.fuMpa * anchorAreaMm2) / 1000,
    method,
    0.75,
    2.0
  );
  const anchorShearCapTotalKN = perAnchorShearKN * Math.max(input.anchorTotalCount, 2);
  const vuAbs = Math.abs(input.vuKN);
  const residualShearKN = Math.max(vuAbs - frictionShearCapKN, 0);
  const shearRatio =
    residualShearKN <= 0
      ? vuAbs / Math.max(frictionShearCapKN, 1)
      : residualShearKN / Math.max(anchorShearCapTotalKN, 1);

  const anchorShearOnlyRatio = residualShearKN / Math.max(anchorShearCapTotalKN, 1);
  const anchorInteractionRatio =
    anchorTensRatio > 0 && anchorShearOnlyRatio > 0
      ? Math.pow(anchorTensRatio, 5 / 3) + Math.pow(anchorShearOnlyRatio, 5 / 3)
      : Math.max(anchorTensRatio, anchorShearOnlyRatio);

  const governingRatio = Math.max(
    bearingRatio,
    plateThicknessRatio,
    anchorTensRatio,
    shearRatio,
    anchorInteractionRatio
  );
  const overallPass = governingRatio <= 1.0;

  const checks: SteelCheckItem[] = [
    {
      id: 'bp-bearing',
      title: `混凝土支承承壓檢核 (${caseLabel})`,
      codeRef: isTw
        ? method === 'LRFD'
          ? '台灣 LRFD §10.9 (φc=0.60)'
          : '台灣鋼構規範 ASD (Fp=0.35fc\')'
        : 'AISC 360 J8 / DG1',
      demand: `fp = ${bearingStressMpa.toFixed(2)} MPa (受壓長 Y=${bearingLengthYMm.toFixed(0)} mm)`,
      capacity: `fp,max = ${fpMaxMpa.toFixed(2)} MPa (√A2/A1=${sqrtA2A1.toFixed(2)})`,
      ratio: bearingRatio,
      pass: bearingRatio <= 1.0,
      note: `偏心距 e=${eccentricityMm.toFixed(0)} mm vs 臨界偏心 e_crit=${eCritMm.toFixed(0)} mm`,
    },
    {
      id: 'bp-thickness',
      title: '柱底板抗彎需求厚度檢核',
      codeRef: isTw ? '台灣 LRFD §10.9 / AISC DG1' : 'AISC DG1 §3.1 / §3.3',
      demand: `需求 tp,req = ${tpReqMm.toFixed(1)} mm (壓側 ${tpCompReqMm.toFixed(1)} / 拉側 ${tpTensReqMm.toFixed(1)})`,
      capacity: `配置 tp = ${input.plateThicknessMm.toFixed(1)} mm (${plateMat.id})`,
      ratio: plateThicknessRatio,
      pass: plateThicknessRatio <= 1.0,
      note: `懸臂長度 m=${mMm.toFixed(0)} mm, n=${nMm.toFixed(0)} mm`,
    },
    {
      id: 'anchor-tension',
      title: `受拉錨栓抗拉與混凝土錐體破壞 (${tensionAnchorCount}-M${input.anchorDiaMm} 受拉側)`,
      codeRef: isTw ? '台灣 LRFD §10.3.1 / §10.10.1～2 / 混凝土 Ch.17' : 'AISC J3.6 / ACI 318 Ch.17',
      demand: `Tu = ${formatForce(tensionForceTuKN, unit)}`,
      capacity: `鋼材 ${formatForce(anchorTensCapTotalKN, unit)} · 錐體 ${formatForce(concreteBreakoutCapKN, unit)}`,
      ratio: anchorTensRatio,
      pass: anchorTensRatio <= 1.0,
      note: `埋置深度 hef=${input.anchorEmbedmentMm} mm（表10.3-2 螺桿 0.75Fu, φ=0.75）`,
    },
    {
      id: 'anchor-shear',
      title: '柱底剪力傳遞（底板摩擦＋錨栓抗剪）',
      codeRef: isTw ? '台灣 LRFD §10.10.2 (式10.10-1) / 表10.3-2' : 'AISC DG1 §3.5',
      demand: `Vu = ${formatForce(vuAbs, unit)}`,
      capacity: `摩擦 ${formatForce(frictionShearCapKN, unit)} · 錨栓群 ${formatForce(anchorShearCapTotalKN, unit)}`,
      ratio: shearRatio,
      pass: shearRatio <= 1.0,
      note:
        residualShearKN <= 0
          ? `軸壓摩擦力（μ=${input.frictionCoeff}，§10.10.2 灌漿面 0.55 / 齊平 0.70 / 埋置 0.90）即足以抵抗基底剪力`
          : `扣除摩擦後由錨栓承受剩餘剪力 ${formatForce(residualShearKN, unit)}（${isTw ? '表10.3-2 螺紋內 0.40Fu' : 'AISC 0.45Fu'}）`,
    },
  ];

  return {
    colSection: colSec,
    plateMaterial: plateMat,
    anchorGrade,
    a1Mm2,
    a2Mm2,
    sqrtA2A1,
    fpMaxMpa,
    eccentricityMm,
    eCritMm,
    caseLabel,
    bearingLengthYMm,
    bearingStressMpa,
    bearingRatio,
    tensionForceTuKN,
    mMm,
    nMm,
    lambdaNPrimeMm,
    xAnchorLeverMm,
    tpCompReqMm,
    tpTensReqMm,
    tpReqMm,
    plateThicknessRatio,
    tensionAnchorCount,
    anchorAreaMm2,
    anchorTensCapTotalKN,
    concreteBreakoutCapKN,
    anchorTensRatio,
    frictionShearCapKN,
    anchorShearCapTotalKN,
    shearRatio,
    anchorInteractionRatio,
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
    description: '台灣鋼構規範 / AISC 360 & 341 構件 PMM、LTB、RBS 剛接、螺栓群與柱底板計算',
    designCode: 'TW_STEEL',
    designMethod: 'LRFD',
    unitSystem: 'kN-m',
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
      muKNm: 780,
      vuKN: 420,
      plateNMm: 900,
      plateBMm: 900,
      plateThicknessMm: 55,
      plateMaterialId: 'SN490B',
      pedestalNMm: 1200,
      pedestalBMm: 1200,
      concreteFcMpa: 28,
      anchorGradeId: 'F1554-55',
      anchorDiaMm: 42,
      anchorTotalCount: 8,
      anchorEdgeDistMm: 75,
      anchorEmbedmentMm: 650,
      frictionCoeff: 0.45,
    },
  };
}
