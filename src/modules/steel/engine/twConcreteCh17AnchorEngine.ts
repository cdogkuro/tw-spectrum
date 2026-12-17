/**
 * 台灣 112 年《混凝土結構設計規範》第十七章〈混凝土結構用錨栓〉完整檢核引擎
 * 涵蓋：
 * - §17.2.4 輕質混凝土修正係數 λa (表 17.2.4.1)
 * - §17.3 設計限制 (fc', da, hef)
 * - §17.5.2 & 表 17.5.2 全破壞模式設計強度檢核
 * - §17.5.3 強度折減係數 φ (表 17.5.3a / 17.5.3b / 17.5.3c)
 * - §17.6.1 鋼材拉力強度 Nsa
 * - §17.6.2 混凝土拉破強度 Ncb / Ncbg (含 §17.6.2.1.2 有效埋深縮減與精確投影面積 ANc)
 * - §17.6.3 單根拔出強度 Npn (擴頭 8·Abrg·fc'、J/L 彎鉤 0.9·fc'·eh·da、後置試驗基準)
 * - §17.6.4 擴頭錨栓邊緣脹破強度 Nsb / Nsbg (hef > 2.5·ca1)
 * - §17.6.5 黏結式錨栓拉力握裹強度 Na / Nag 與 §17.5.2.2 持續拉力檢核
 * - §17.7.1 鋼材剪力強度 Vsa (含 §17.7.1.2.1 注漿墊層 0.80 折減)
 * - §17.7.2 雙向混凝土剪破強度 Vcb / Vcbg (含前排/全群控制與表 17.7.2.5.1 / 厚度 ψh,V)
 * - §17.7.3 混凝土剪力撬破強度 Vcp / Vcpg (kcp = 1.0 / 2.0)
 * - §17.8 拉力和剪力互制作用 (0.2 門檻與 RN + RV ≤ 1.2)
 * - §17.9 避免劈裂之最小間距、邊距與構材厚度檢核 (表 17.9.2a/b & §17.9.4)
 * - §17.10 耐震設計需求 (0.75 混凝土拉力折減 & §17.10.5.3(a) 鋼材先降伏韌性檢核)
 * - §17.11 具剪力榫之基板 (承壓強度 Vbrg,sl、混凝土剪破 Vcb,sl 與幾何規定)
 */

import type {
  AnchorAdhesiveEnv,
  AnchorForceDetail,
  AnchorInstallType,
  AnchorRodGradeSpec,
  AnchorSupplementaryReinf,
  BasePlateContactType,
  BasePlateShearMode,
  ConcreteCh17AnchorResult,
  ConcreteCh17ModeSummary,
  CustomAnchorCoord,
  SteelBasePlateInput,
  SteelUnitSystem,
} from '../types/steel';

const KN_PER_TF = 9.80665;
const MPA_PER_KGF_CM2 = 0.0980665;
const KGF_CM2_PER_MPA = 1 / MPA_PER_KGF_CM2;

function fmtForce(kN: number, _unit: SteelUnitSystem, d = 1): string {
  return `${(kN / KN_PER_TF).toFixed(d)} tonf`;
}

function fmtStress(mpa: number, d = 0): string {
  return `${(mpa * KGF_CM2_PER_MPA).toFixed(d)} kgf/cm²`;
}

/** 錨栓型式中文標籤 (§17.1.2) */
export const ANCHOR_INSTALL_TYPE_OPTIONS: Array<{
  id: AnchorInstallType;
  label: string;
  shortLabel: string;
  isCastIn: boolean;
}> = [
  { id: 'cast_headed', label: '預埋式擴頭螺栓 (Cast-in Headed Bolt)', shortLabel: '預埋擴頭螺栓', isCastIn: true },
  { id: 'cast_hook', label: '預埋式 J/L 彎鉤螺栓 (Cast-in Hooked Bolt)', shortLabel: '預埋彎鉤螺栓', isCastIn: true },
  { id: 'cast_stud', label: '預埋式熔焊剪力釘 (Cast-in Headed Stud)', shortLabel: '預埋熔焊剪力釘', isCastIn: true },
  { id: 'post_expansion_torque', label: '後置扭力控制膨脹錨栓', shortLabel: '後置扭力膨脹', isCastIn: false },
  { id: 'post_expansion_disp', label: '後置位移控制膨脹錨栓', shortLabel: '後置位移膨脹', isCastIn: false },
  { id: 'post_undercut', label: '後置擴底式錨栓 (Undercut)', shortLabel: '後置擴底錨栓', isCastIn: false },
  { id: 'post_screw', label: '後置螺紋錨栓 (Screw Anchor)', shortLabel: '後置螺紋錨栓', isCastIn: false },
  { id: 'post_adhesive', label: '後置黏結式錨栓 (化學植筋/錨栓)', shortLabel: '後置黏結式', isCastIn: false },
];

/**
 * 精確計算多個軸對齊矩形在混凝土基座範圍 [-pedN/2, pedN/2] × [-pedB/2, pedB/2] 內的併集面積 (mm²)
 * 用於混凝土拉破 ANc (±1.5 hef) 與黏結式握裹 ANa (±cNa)
 */
export function computeRectUnionAreaMm2(
  anchors: CustomAnchorCoord[],
  halfSizeMm: number,
  pedNMm: number,
  pedBMm: number
): number {
  if (anchors.length === 0 || halfSizeMm <= 0) return 0;
  const halfN = pedNMm / 2;
  const halfB = pedBMm / 2;
  const rects = anchors
    .map((a) => ({
      x1: Math.max(-halfN, a.xMm - halfSizeMm),
      x2: Math.min(halfN, a.xMm + halfSizeMm),
      y1: Math.max(-halfB, a.yMm - halfSizeMm),
      y2: Math.min(halfB, a.yMm + halfSizeMm),
    }))
    .filter((r) => r.x2 > r.x1 + 1e-6 && r.y2 > r.y1 + 1e-6);

  if (rects.length === 0) return 0;

  const xs = Array.from(new Set(rects.flatMap((r) => [r.x1, r.x2]))).sort((a, b) => a - b);
  const ys = Array.from(new Set(rects.flatMap((r) => [r.y1, r.y2]))).sort((a, b) => a - b);

  let area = 0;
  for (let i = 0; i < xs.length - 1; i++) {
    const dx = xs[i + 1] - xs[i];
    if (dx <= 1e-6) continue;
    const mx = 0.5 * (xs[i] + xs[i + 1]);
    for (let j = 0; j < ys.length - 1; j++) {
      const dy = ys[j + 1] - ys[j];
      if (dy <= 1e-6) continue;
      const my = 0.5 * (ys[j] + ys[j + 1]);
      for (let k = 0; k < rects.length; k++) {
        const r = rects[k];
        if (mx >= r.x1 && mx <= r.x2 && my >= r.y1 && my <= r.y2) {
          area += dx * dy;
          break;
        }
      }
    }
  }
  return area;
}

/** 計算一維線段集合在 [-limit, +limit] 內的併集長度 (mm)，用於剪破投影面積 AVc */
function computeIntervalUnionLenMm(
  centers: number[],
  halfWidthMm: number,
  halfLimitMm: number
): number {
  if (centers.length === 0 || halfWidthMm <= 0) return 0;
  const intervals = centers
    .map((c) => [Math.max(-halfLimitMm, c - halfWidthMm), Math.min(halfLimitMm, c + halfWidthMm)] as [number, number])
    .filter(([a, b]) => b > a + 1e-6)
    .sort((a, b) => a[0] - b[0]);
  if (intervals.length === 0) return 0;

  let total = 0;
  let [curS, curE] = intervals[0];
  for (let i = 1; i < intervals.length; i++) {
    const [s, e] = intervals[i];
    if (s <= curE) {
      curE = Math.max(curE, e);
    } else {
      total += curE - curS;
      curS = s;
      curE = e;
    }
  }
  total += curE - curS;
  return total;
}

/** 計算兩兩錨栓最小與最大間距 (mm) */
function computeAnchorSpacingStats(anchors: CustomAnchorCoord[]): {
  minSpacingMm: number;
  maxSpacingMm: number;
} {
  if (anchors.length < 2) {
    return { minSpacingMm: 9999, maxSpacingMm: 0 };
  }
  let minS = Infinity;
  let maxS = 0;
  for (let i = 0; i < anchors.length; i++) {
    for (let j = i + 1; j < anchors.length; j++) {
      const d = Math.hypot(anchors[i].xMm - anchors[j].xMm, anchors[i].yMm - anchors[j].yMm);
      if (d < minS) minS = d;
      if (d > maxS) maxS = d;
    }
  }
  return {
    minSpacingMm: Number.isFinite(minS) ? minS : 9999,
    maxSpacingMm: maxS,
  };
}

/** 估算預埋擴頭螺栓 / 重型六角螺帽支承淨面積 Abrg (mm², 依 ASME B18.2.1 / B18.2.6) */
function estimateHeadBearingAreaMm2(daMm: number, abMm2: number): number {
  // Heavy hex head flat-to-flat W ≈ 1.5*da + 3mm; Hex area = (√3/2)*W²; Abrg = Ahex - Ab
  const wMm = 1.5 * daMm + 3;
  const aHexMm2 = (Math.sqrt(3) / 2) * wMm * wMm;
  return Math.max(aHexMm2 - abMm2, 1.2 * abMm2);
}

/** 判斷錨栓鋼材是否屬韌性鋼材（表 17.5.3a：伸長率 ≥ 14%、斷面縮減率 ≥ 30%） */
function isDuctileAnchorGrade(gradeId: string): boolean {
  // F1554-105、A449 與 SCM435-8.8 高強度淬火回火螺栓實務上按非韌性鋼材處理，其餘屬韌性鋼材
  return gradeId !== 'F1554-105' && gradeId !== 'A449' && gradeId !== 'SCM435-8.8';
}

export interface ConcreteCh17AnalyzeParams {
  input: SteelBasePlateInput;
  anchors: CustomAnchorCoord[];
  anchorForces: AnchorForceDetail[];
  anchorGrade: AnchorRodGradeSpec;
  anchorAreaMm2: number;
  anchorTensionAreaAtMm2: number;
  pedNMm: number;
  pedBMm: number;
  contactSurfaceType: BasePlateContactType;
  shearTransferMode: BasePlateShearMode;
  totalTensionKN: number;
  maxSingleTensionKN: number;
  residualShearKN: number;
  residualShearXKN: number;
  residualShearYKN: number;
  frictionShearCapKN?: number;
  vuResultantKN: number;
  unit: SteelUnitSystem;
}

/**
 * 執行台灣 112 年《混凝土結構設計規範》第十七章完整錨栓分析與強度檢核
 */
export function analyzeConcreteCh17Anchors(
  params: ConcreteCh17AnalyzeParams
): ConcreteCh17AnchorResult {
  const {
    input,
    anchors,
    anchorForces,
    anchorGrade,
    anchorAreaMm2,
    anchorTensionAreaAtMm2,
    pedNMm,
    pedBMm,
    contactSurfaceType,
    shearTransferMode,
    totalTensionKN,
    maxSingleTensionKN,
    residualShearKN,
    residualShearXKN,
    residualShearYKN,
    frictionShearCapKN = 0,
    vuResultantKN,
    unit,
  } = params;

  const installType: AnchorInstallType = input.anchorInstallType ?? 'cast_headed';
  const isCastIn =
    installType === 'cast_headed' || installType === 'cast_hook' || installType === 'cast_stud';
  const isHeaded = installType === 'cast_headed' || installType === 'cast_stud';
  const isAdhesive = installType === 'post_adhesive';
  const isDuctileSteel = isDuctileAnchorGrade(anchorGrade.id);
  const concreteCracked = input.concreteCracked ?? true;
  const lambda = Math.max(0.75, Math.min(1.0, input.concreteLambda ?? 1.0));
  const supplementaryReinf: AnchorSupplementaryReinf = input.supplementaryReinf ?? 'd13';
  const hasSuppReinf = supplementaryReinf !== 'none';
  const postInstallCategory: 1 | 2 | 3 = input.postInstallCategory ?? 1;
  const seismicDesign = Boolean(input.seismicDesignCh17);
  const seismicTensionFactor = seismicDesign ? 0.75 : 1.0; // §17.10.5.4

  const daMm = Math.max(input.anchorDiaMm, 6);
  const hefInputMm = Math.max(input.anchorEmbedmentMm, 40);
  const pedestalHeightMm = Math.max(input.pedestalHeightMm ?? Math.max(hefInputMm + 250, 900), 150);
  const totalAnchorCount = Math.max(anchors.length, 1);

  // §17.2.4 表 17.2.4.1 輕質混凝土修正係數 λa
  const lambdaAConcrete =
    isCastIn || installType === 'post_undercut' ? 1.0 * lambda : 0.8 * lambda;
  const lambdaABond = 0.6 * lambda;

  // §17.3.1 規範計算用 fc' 上限（台灣 112 年規範：預埋 700 kgf/cm²，後置 560 kgf/cm²）
  const fcLimitMpa = (isCastIn ? 700 : 560) * MPA_PER_KGF_CM2;
  const fcEffMpa = Math.min(Math.max(input.concreteFcMpa, 175 * MPA_PER_KGF_CM2), fcLimitMpa);

  // §17.3 設計限制檢核
  const designLimitViolations: string[] = [];
  if (input.concreteFcMpa > fcLimitMpa) {
    designLimitViolations.push(
      `fc'=${fmtStress(input.concreteFcMpa, 0)} 超過 §17.3.1 ${isCastIn ? '預埋 700' : '後置 560'} kgf/cm² 上限（計算採 ${fmtStress(fcLimitMpa, 0)}）`
    );
  }
  if (daMm > 100) {
    designLimitViolations.push(`錨栓直徑 da=${daMm} mm 超過 §17.3.2 上限 100 mm`);
  }
  if (isAdhesive && (hefInputMm < 4 * daMm || hefInputMm > 20 * daMm)) {
    designLimitViolations.push(
      `黏結式埋深 hef=${hefInputMm} mm 不在 §17.3.3 範圍 [4da=${4 * daMm}, 20da=${20 * daMm}] mm`
    );
  }
  if (installType === 'post_screw' && (hefInputMm < Math.max(5 * daMm, 40) || hefInputMm > 10 * daMm)) {
    designLimitViolations.push(
      `螺紋錨栓埋深 hef=${hefInputMm} mm 不在 §17.3.4 範圍 [${Math.max(5 * daMm, 40)}, ${10 * daMm}] mm`
    );
  }
  if (isAdhesive && input.concreteFcMpa < 17) {
    designLimitViolations.push(`黏結式錨栓最小混凝土強度須 ≥ 175 kgf/cm² (§17.6.5.2.5)`);
  }

  // §17.5.3 強度折減係數 φ (表 17.5.3a / 17.5.3b / 17.5.3c)
  const phiSteelTens = isDuctileSteel ? 0.75 : 0.65;
  const phiSteelShear = isDuctileSteel ? 0.65 : 0.6;

  let phiConcBreakoutTens = 0.7;
  if (isCastIn) {
    phiConcBreakoutTens = hasSuppReinf ? 0.75 : 0.7;
  } else if (hasSuppReinf) {
    phiConcBreakoutTens = postInstallCategory === 1 ? 0.75 : postInstallCategory === 2 ? 0.65 : 0.55;
  } else {
    phiConcBreakoutTens = postInstallCategory === 1 ? 0.65 : postInstallCategory === 2 ? 0.55 : 0.45;
  }
  const phiConcBreakoutShear = phiConcBreakoutTens;

  const phiPullout = isCastIn
    ? 0.7
    : postInstallCategory === 1
      ? 0.65
      : postInstallCategory === 2
        ? 0.55
        : 0.45;
  const phiPryout = phiPullout;

  // 幾何統計：間距與基座四邊邊距
  const allSpacing = computeAnchorSpacingStats(anchors);
  const edgeDistsAll = anchors.map((a) => ({
    left: Math.max(pedNMm / 2 + a.xMm, 10),
    right: Math.max(pedNMm / 2 - a.xMm, 10),
    bottom: Math.max(pedBMm / 2 + a.yMm, 10),
    top: Math.max(pedBMm / 2 - a.yMm, 10),
  }));
  const caMinMm = Math.min(
    ...edgeDistsAll.map((e) => Math.min(e.left, e.right, e.bottom, e.top))
  );
  const ca1XMm = Math.min(...edgeDistsAll.map((e) => Math.min(e.left, e.right)));
  const ca1YMm = Math.min(...edgeDistsAll.map((e) => Math.min(e.bottom, e.top)));
  const ca2XMm = ca1YMm;
  const ca2YMm = ca1XMm;

  // 實際受拉錨栓群（若全斷面受壓則以 -X 側錨栓作為參考受拉群供強度評估）
  const activeTensIdx: number[] = [];
  anchorForces.forEach((af, i) => {
    if (af.tensionKN > 1e-3) activeTensIdx.push(i);
  });
  let tensAnchors: CustomAnchorCoord[];
  let tensForcesKN: number[];
  if (activeTensIdx.length > 0) {
    tensAnchors = activeTensIdx.map((i) => anchors[i]);
    tensForcesKN = activeTensIdx.map((i) => anchorForces[i].tensionKN);
  } else {
    const negX = anchors.filter((a) => a.xMm < -1e-3);
    tensAnchors = negX.length > 0 ? negX : anchors;
    tensForcesKN = tensAnchors.map(() => 0);
  }
  const nTens = Math.max(tensAnchors.length, 1);

  // 臨界邊距 cac (§17.9.5 表 17.9.5)
  const cacMm =
    installType === 'post_adhesive'
      ? 2.0 * hefInputMm
      : installType === 'post_undercut'
        ? 2.5 * hefInputMm
        : 4.0 * hefInputMm;

  // ============================================================================
  // §17.6.1 錨栓之鋼材拉力強度 Nsa（台灣 112 年規範 §17.6.1.2：futa ≤ min(1.9 fya, 8,600 kgf/cm²)）
  const futaMpa = Math.min(anchorGrade.fuMpa, 1.9 * anchorGrade.fyMpa, 8600 * MPA_PER_KGF_CM2);
  const nsaSingleKN = (anchorTensionAreaAtMm2 * futaMpa) / 1000;
  const phiNsaSingleKN = phiSteelTens * nsaSingleKN;
  const steelTensRatio = maxSingleTensionKN > 0 ? maxSingleTensionKN / Math.max(phiNsaSingleKN, 0.1) : 0;

  // ============================================================================
  // §17.6.2 錨栓之混凝土拉破強度 Ncb / Ncbg
  // ============================================================================
  // 檢查 §17.6.2.1.2：若受拉錨栓群有三邊或更多邊距 < 1.5*hef，須縮減有效埋深 hef
  const isReferenceGroup = activeTensIdx.length === 0;
  const minLeftT = Math.min(...tensAnchors.map((a) => Math.max(pedNMm / 2 + a.xMm, 10)));
  const minRightT = Math.min(...tensAnchors.map((a) => Math.max(pedNMm / 2 - a.xMm, 10)));
  const minBotT = Math.min(...tensAnchors.map((a) => Math.max(pedBMm / 2 + a.yMm, 10)));
  const minTopT = Math.min(...tensAnchors.map((a) => Math.max(pedBMm / 2 - a.yMm, 10)));
  const fourEdgesT = [minLeftT, minRightT, minBotT, minTopT];
  const tightEdgesT = fourEdgesT.filter((d) => d < 1.5 * hefInputMm);
  const caMaxTightMm = tightEdgesT.length > 0 ? Math.max(...tightEdgesT) : 0;
  const tensSpacing = computeAnchorSpacingStats(tensAnchors);
  let hefEffectiveMm = hefInputMm;
  let hefReducedByEdges = false;
  if (tightEdgesT.length >= 3) {
    const reduced = Math.max(caMaxTightMm / 1.5, tensSpacing.maxSpacingMm / 3);
    if (reduced < hefInputMm) {
      hefEffectiveMm = Math.max(reduced, 40);
      hefReducedByEdges = true;
    }
  }

  const aNcoMm2 = 9 * hefEffectiveMm * hefEffectiveMm;
  const aNcRawUnionMm2 = computeRectUnionAreaMm2(
    tensAnchors,
    1.5 * hefEffectiveMm,
    pedNMm,
    pedBMm
  );
  const aNcCapMm2 = nTens * aNcoMm2;
  const aNcMm2 = Math.min(aNcRawUnionMm2, aNcCapMm2);

  // 外包投影寬度與長度（供工程師手算 ANc 核對）
  const projMinX = Math.max(
    -pedNMm / 2,
    Math.min(...tensAnchors.map((a) => a.xMm - 1.5 * hefEffectiveMm))
  );
  const projMaxX = Math.min(
    pedNMm / 2,
    Math.max(...tensAnchors.map((a) => a.xMm + 1.5 * hefEffectiveMm))
  );
  const projMinY = Math.max(
    -pedBMm / 2,
    Math.min(...tensAnchors.map((a) => a.yMm - 1.5 * hefEffectiveMm))
  );
  const projMaxY = Math.min(
    pedBMm / 2,
    Math.max(...tensAnchors.map((a) => a.yMm + 1.5 * hefEffectiveMm))
  );
  const projSpanXMm = Math.max(projMaxX - projMinX, 0);
  const projSpanYMm = Math.max(projMaxY - projMinY, 0);

  // §17.6.2.2 單根基本拉破強度 Nb（台灣 112 年規範公制 kgf, cm, kgf/cm²：
  // 式 17.6.2.2.1：Nb = kc · λa · √fc' · hef^1.5，預埋 kc=10、後置 kc=7；
  // 式 17.6.2.2.3：預埋擴頭且 28 cm ≤ hef ≤ 63.5 cm 時 Nb = 5.8 · λa · √fc' · hef^(5/3)）
  const kc = isCastIn ? 10 : 7;
  const useDeepCastFormula = isHeaded && hefEffectiveMm >= 280 && hefEffectiveMm <= 635;
  const fcEffKgfCm2 = fcEffMpa * KGF_CM2_PER_MPA;
  const hefEffCm = hefEffectiveMm / 10;
  const nbKgf = useDeepCastFormula
    ? 5.8 * lambdaAConcrete * Math.sqrt(fcEffKgfCm2) * Math.pow(hefEffCm, 5 / 3)
    : kc * lambdaAConcrete * Math.sqrt(fcEffKgfCm2) * Math.pow(hefEffCm, 1.5);
  const nbKN = (nbKgf / 1000) * KN_PER_TF;

  // §17.6.2.3 偏心修正因數 ψec,N（兩正交軸分別計算相乘）
  let eNxMm = 0;
  let eNyMm = 0;
  if (nTens > 1 && totalTensionKN > 1e-3) {
    const cxGeo = tensAnchors.reduce((s, a) => s + a.xMm, 0) / nTens;
    const cyGeo = tensAnchors.reduce((s, a) => s + a.yMm, 0) / nTens;
    const sumT = tensForcesKN.reduce((s, t) => s + t, 0);
    if (sumT > 1e-3) {
      const cxRes = tensAnchors.reduce((s, a, i) => s + a.xMm * tensForcesKN[i], 0) / sumT;
      const cyRes = tensAnchors.reduce((s, a, i) => s + a.yMm * tensForcesKN[i], 0) / sumT;
      eNxMm = Math.abs(cxRes - cxGeo);
      eNyMm = Math.abs(cyRes - cyGeo);
    }
  }
  const psiEcNx = Math.min(1 / (1 + eNxMm / (1.5 * hefEffectiveMm)), 1.0);
  const psiEcNy = Math.min(1 / (1 + eNyMm / (1.5 * hefEffectiveMm)), 1.0);
  const psiEcN = nTens > 1 ? psiEcNx * psiEcNy : 1.0;

  // §17.6.2.4 邊距修正因數 ψed,N
  const caMinTensMm = Math.min(...fourEdgesT);
  const psiEdN =
    caMinTensMm >= 1.5 * hefEffectiveMm
      ? 1.0
      : 0.7 + (0.3 * caMinTensMm) / (1.5 * hefEffectiveMm);

  // §17.6.2.5 開裂修正因數 ψc,N
  const psiCN = concreteCracked ? 1.0 : isCastIn ? 1.25 : 1.4;

  // §17.6.2.6 劈裂修正因數 ψcp,N
  const psiCpN =
    !isCastIn && !concreteCracked && !hasSuppReinf
      ? caMinTensMm >= cacMm
        ? 1.0
        : Math.max(caMinTensMm / cacMm, (1.5 * hefEffectiveMm) / cacMm)
      : 1.0;

  const ncbgKN = (aNcMm2 / Math.max(aNcoMm2, 1)) * psiEcN * psiEdN * psiCN * psiCpN * nbKN;
  const phiNcbgKN = seismicTensionFactor * phiConcBreakoutTens * ncbgKN;
  const concBreakoutTensRatio = totalTensionKN > 0 ? totalTensionKN / Math.max(phiNcbgKN, 0.1) : 0;

  const tensionBreakoutDetail = {
    isReferenceGroup,
    nTens,
    totalTensionKN,
    fcInputMpa: input.concreteFcMpa,
    fcLimitMpa,
    fcEffMpa,
    edgeLeftMm: minLeftT,
    edgeRightMm: minRightT,
    edgeBottomMm: minBotT,
    edgeTopMm: minTopT,
    tightEdgeCount: tightEdgesT.length,
    caMaxTightMm,
    tensMaxSpacingMm: tensSpacing.maxSpacingMm,
    hefInputMm,
    hefEffectiveMm,
    hefReducedByEdges,
    projSpanXMm,
    projSpanYMm,
    aNcRawUnionMm2,
    aNcCapMm2,
    aNcMm2,
    aNcoMm2,
    kc,
    useDeepCastFormula,
    lambdaA: lambdaAConcrete,
    nbKN,
    eNxMm,
    eNyMm,
    psiEcNx,
    psiEcNy,
    psiEcN,
    caMinTensMm,
    psiEdN,
    psiCN,
    cacMm,
    psiCpN,
    ncbgKN,
    phi: phiConcBreakoutTens,
    seismicFactor: seismicTensionFactor,
    phiNcbgKN,
    ratio: concBreakoutTensRatio,
  };

  // ============================================================================
  // §17.6.3 單根拔出強度 Npn (擴頭 / 彎鉤 / 後置膨脹、螺紋、擴底)
  // ============================================================================
  const abrgMm2 = estimateHeadBearingAreaMm2(daMm, anchorAreaMm2);
  const psiCP = concreteCracked ? 1.0 : 1.4;
  let npKN = 0;
  let pulloutNote = '';
  if (isHeaded) {
    // 式 (17.6.3.2.2a): Np = 8 * Abrg * fc'
    npKN = (8 * abrgMm2 * fcEffMpa) / 1000;
    pulloutNote = `式(17.6.3.2.2a) 擴頭支承 Abrg=${abrgMm2.toFixed(0)} mm², ψc,P=${psiCP.toFixed(1)}`;
  } else if (installType === 'cast_hook') {
    // 式 (17.6.3.2.2b): Np = 0.9 * fc' * eh * da (3da ≤ eh ≤ 4.5da)
    const rawEh = input.anchorHookEhMm ?? 4 * daMm;
    const ehEff = Math.max(3 * daMm, Math.min(4.5 * daMm, rawEh));
    npKN = (0.9 * fcEffMpa * ehEff * daMm) / 1000;
    pulloutNote = `式(17.6.3.2.2b) J/L 彎鉤 eh=${ehEff.toFixed(0)} mm (限 3~4.5da), ψc,P=${psiCP.toFixed(1)}`;
  } else if (!isAdhesive) {
    // 後置機械式錨栓依 §17.6.3.2.1 應由 ACI 355.2 試驗 5% 分位數決定，此處採保守估算基準並提示驗證
    const coeff = installType === 'post_undercut' ? 6.0 : 4.0;
    npKN = (coeff * (0.9 * anchorAreaMm2) * fcEffMpa) / 1000;
    pulloutNote = `§17.6.3.2.1 後置式拔出估算基準（設計定案應依 ACI 355.2 試驗報告 5% 分位數驗證）`;
  }
  const pulloutApplicable = !isAdhesive;
  const phiNpnSingleKN = pulloutApplicable
    ? seismicTensionFactor * phiPullout * psiCP * npKN
    : Infinity;
  const pulloutRatio =
    pulloutApplicable && maxSingleTensionKN > 0
      ? maxSingleTensionKN / Math.max(phiNpnSingleKN, 0.1)
      : 0;

  // ============================================================================
  // §17.6.4 受拉擴頭錨栓之混凝土邊緣脹破強度 Nsb / Nsbg (hef > 2.5 * ca1)
  // ============================================================================
  // 取受拉側錨栓至基座最近邊距 ca1 與垂直邊距 ca2
  let blowoutCa1Mm = Infinity;
  let blowoutCa2Mm = Infinity;
  let blowoutEdgeDir: 'X' | 'Y' = 'X';
  tensAnchors.forEach((a) => {
    const dx = Math.min(Math.max(pedNMm / 2 + a.xMm, 10), Math.max(pedNMm / 2 - a.xMm, 10));
    const dy = Math.min(Math.max(pedBMm / 2 + a.yMm, 10), Math.max(pedBMm / 2 - a.yMm, 10));
    if (dx <= dy) {
      if (dx < blowoutCa1Mm) {
        blowoutCa1Mm = dx;
        blowoutCa2Mm = dy;
        blowoutEdgeDir = 'X';
      }
    } else {
      if (dy < blowoutCa1Mm) {
        blowoutCa1Mm = dy;
        blowoutCa2Mm = dx;
        blowoutEdgeDir = 'Y';
      }
    }
  });
  if (!Number.isFinite(blowoutCa1Mm)) {
    blowoutCa1Mm = caMinMm;
    blowoutCa2Mm = caMinMm;
  }

  const sideFaceBlowoutApplicable = isHeaded && hefInputMm > 2.5 * blowoutCa1Mm;
  // 式 (17.6.4.1): Nsb = 13 * ca1 * √Abrg * λa * √fc' (N, mm, MPa)
  let nsbSingleKN =
    (13 * blowoutCa1Mm * Math.sqrt(abrgMm2) * lambdaAConcrete * Math.sqrt(fcEffMpa)) / 1000;
  // §17.6.4.1.1 角隅折減
  if (blowoutCa2Mm < 3 * blowoutCa1Mm) {
    const ratioC2C1 = Math.max(1.0, Math.min(3.0, blowoutCa2Mm / Math.max(blowoutCa1Mm, 1)));
    nsbSingleKN *= (1 + ratioC2C1) / 4;
  }
  // §17.6.4.2 多根受拉錨栓沿該邊距間距 s < 6*ca1
  const edgeRowCoords = tensAnchors
    .filter((a) => {
      const dist =
        blowoutEdgeDir === 'X'
          ? Math.min(pedNMm / 2 + a.xMm, pedNMm / 2 - a.xMm)
          : Math.min(pedBMm / 2 + a.yMm, pedBMm / 2 - a.yMm);
      return Math.abs(dist - blowoutCa1Mm) <= 50;
    })
    .map((a) => (blowoutEdgeDir === 'X' ? a.yMm : a.xMm))
    .sort((u, v) => u - v);

  let nsbgKN = nsbSingleKN;
  let blowoutDemandKN = maxSingleTensionKN;
  if (edgeRowCoords.length > 1) {
    const sOuter = edgeRowCoords[edgeRowCoords.length - 1] - edgeRowCoords[0];
    if (sOuter < 6 * blowoutCa1Mm) {
      nsbgKN = (1 + sOuter / (6 * blowoutCa1Mm)) * nsbSingleKN;
      // 該排錨栓總拉力
      blowoutDemandKN = tensAnchors.reduce((acc, a, i) => {
        const dist =
          blowoutEdgeDir === 'X'
            ? Math.min(pedNMm / 2 + a.xMm, pedNMm / 2 - a.xMm)
            : Math.min(pedBMm / 2 + a.yMm, pedBMm / 2 - a.yMm);
        return Math.abs(dist - blowoutCa1Mm) <= 50 ? acc + tensForcesKN[i] : acc;
      }, 0);
    }
  }
  const phiNsbgKN = seismicTensionFactor * phiConcBreakoutTens * nsbgKN;
  const blowoutRatio =
    sideFaceBlowoutApplicable && blowoutDemandKN > 0
      ? blowoutDemandKN / Math.max(phiNsbgKN, 0.1)
      : 0;

  // ============================================================================
  // §17.6.5 黏結式錨栓之拉力握裹強度 Na / Nag 與 §17.5.2.2 持續拉力檢核
  // ============================================================================
  const adhesiveEnv: AnchorAdhesiveEnv = input.adhesiveEnv ?? 'indoor_dry';
  const baseTauCr = adhesiveEnv === 'indoor_dry' ? 2.1 : 1.4; // MPa (表 17.6.5.2.5)
  const baseTauUncr = adhesiveEnv === 'indoor_dry' ? 7.0 : 4.5;
  const tauCrEff = seismicDesign ? baseTauCr * 0.8 : baseTauCr; // 表 17.6.5.2.5 註 2
  const tauUncrEff = seismicDesign ? baseTauUncr * 0.4 : baseTauUncr;
  const tauUsedMpa = concreteCracked ? tauCrEff : tauUncrEff;

  const cNaMm = 10 * daMm * Math.sqrt(Math.max(baseTauUncr, 0.5) / 7.6); // 式 (17.6.5.1.2b)
  const aNaoMm2 = 4 * cNaMm * cNaMm; // (2*cNa)²
  const aNaMm2 = isAdhesive
    ? Math.min(computeRectUnionAreaMm2(tensAnchors, cNaMm, pedNMm, pedBMm), nTens * aNaoMm2)
    : 0;
  const nbaSingleKN = (lambdaABond * tauUsedMpa * Math.PI * daMm * hefInputMm) / 1000; // 式 (17.6.5.2.1)
  const psiEcNaX = Math.min(1 / (1 + eNxMm / Math.max(cNaMm, 1)), 1.0);
  const psiEcNaY = Math.min(1 / (1 + eNyMm / Math.max(cNaMm, 1)), 1.0);
  const psiEcNa = nTens > 1 ? psiEcNaX * psiEcNaY : 1.0;
  const psiEdNa = caMinTensMm >= cNaMm ? 1.0 : 0.7 + (0.3 * caMinTensMm) / Math.max(cNaMm, 1);
  const psiCpNa =
    !concreteCracked && !hasSuppReinf
      ? caMinTensMm >= cacMm
        ? 1.0
        : Math.max(caMinTensMm / cacMm, cNaMm / cacMm)
      : 1.0;
  const nagKN = isAdhesive
    ? (aNaMm2 / Math.max(aNaoMm2, 1)) * psiEcNa * psiEdNa * psiCpNa * nbaSingleKN
    : 0;
  const phiNbaSingleKN = phiConcBreakoutTens * nbaSingleKN;
  const phiNagKN = isAdhesive ? seismicTensionFactor * phiConcBreakoutTens * nagKN : Infinity;
  const bondGroupRatio =
    isAdhesive && totalTensionKN > 0 ? totalTensionKN / Math.max(phiNagKN, 0.1) : 0;

  // §17.5.2.2 持續拉力檢核：0.55 * φ * Nba ≥ Nua,s
  const sustainedRatio = Math.max(0, Math.min(1, input.sustainedTensionRatio ?? 0.3));
  const sustainedDemandKN = maxSingleTensionKN * sustainedRatio;
  const sustainedCapKN = 0.55 * phiNbaSingleKN;
  const sustainedBondRatio =
    isAdhesive && sustainedDemandKN > 0 ? sustainedDemandKN / Math.max(sustainedCapKN, 0.1) : 0;
  const sustainedBondPass = !isAdhesive || sustainedBondRatio <= 1.0;
  const bondRatio = Math.max(bondGroupRatio, sustainedBondRatio);

  // ============================================================================
  // §17.7.1 錨栓之鋼材剪力強度 Vsa（含 §17.7.1.2.1 注漿折減 0.80）
  // ============================================================================
  const groutThicknessMm =
    input.groutThicknessMm !== undefined
      ? Math.max(0, input.groutThicknessMm)
      : contactSurfaceType === 'grout_above'
        ? 50
        : 0;
  const hasGroutPad = contactSurfaceType === 'grout_above' || groutThicknessMm > 0;
  const groutShearFactor = hasGroutPad ? 0.8 : 1.0; // §17.7.1.2.1
  const vsaCoeff = installType === 'cast_stud' ? 1.0 : 0.6; // 式 17.7.1.2a vs 17.7.1.2b
  const threadsInShearPlane = input.anchorThreadsInShearPlane ?? true;
  // 有效受剪斷面積 Ase,V：預埋擴頭錨釘或螺紋不在剪力面時採全斷面 Ab，否則採螺紋淨面積 At
  const aseVMm2 =
    installType === 'cast_stud' || !threadsInShearPlane
      ? anchorAreaMm2
      : anchorTensionAreaAtMm2;
  const vsaSingleKN = (vsaCoeff * aseVMm2 * futaMpa * groutShearFactor) / 1000;
  const phiVsaSingleKN = phiSteelShear * vsaSingleKN;
  const frictionAbsorbedAllShear =
    shearTransferMode === 'anchor_friction' &&
    residualShearKN <= 1e-4 &&
    vuResultantKN > 1e-4;
  const perAnchorShearKN =
    shearTransferMode === 'shear_lug' ? 0 : residualShearKN / totalAnchorCount;
  const steelShearRatio =
    shearTransferMode === 'shear_lug' || perAnchorShearKN <= 1e-4
      ? 0
      : perAnchorShearKN / Math.max(phiVsaSingleKN, 0.1);

  // ============================================================================
  // §17.7.2 錨栓之混凝土剪破強度 Vcb / Vcbg（X / Y 雙向完整評估）
  // ============================================================================
  // 表 17.7.2.5.1 開裂修正因數 ψc,V
  const psiCV = !concreteCracked
    ? 1.4
    : supplementaryReinf === 'd13_stirrup100'
      ? 1.4
      : supplementaryReinf === 'd13'
        ? 1.2
        : 1.0;
  const leMm = Math.min(hefInputMm, 8 * daMm);

  const evalShearBreakoutDir = (dir: 'X' | 'Y', shearKN: number) => {
    const pedDir = dir === 'X' ? pedNMm : pedBMm;
    const pedPerp = dir === 'X' ? pedBMm : pedNMm;
    const dirSign = shearKN < -1e-4 ? -1 : 1; // +1: 指向 +X/+Y 前緣；-1: 指向 -X/-Y 前緣
    // 沿實際受剪方向各錨栓至前緣的距離
    const anchorEdgeDists = anchors.map((a) => ({
      a,
      dFront: Math.max(pedDir / 2 - dirSign * (dir === 'X' ? a.xMm : a.yMm), 15),
      perpCoord: dir === 'X' ? a.yMm : a.xMm,
    }));
    const minFront = Math.min(...anchorEdgeDists.map((item) => item.dFront));
    const maxFront = Math.max(...anchorEdgeDists.map((item) => item.dFront));

    const computeCase = (ca1: number, subset: typeof anchorEdgeDists, shareFrac: number) => {
      const nSub = Math.max(subset.length, 1);
      const aVco = 4.5 * ca1 * ca1; // 式 (17.7.2.1.3)
      const hProj = Math.min(pedestalHeightMm, 1.5 * ca1);
      const wProj = computeIntervalUnionLenMm(
        subset.map((item) => item.perpCoord),
        1.5 * ca1,
        pedPerp / 2
      );
      const aVc = Math.min(wProj * hProj, nSub * aVco);

      // 式 (17.7.2.2.1a) & (17.7.2.2.1b)
      const vbA =
        (0.6 * Math.pow(leMm / daMm, 0.2) * Math.sqrt(daMm) * lambdaAConcrete * Math.sqrt(fcEffMpa) * Math.pow(ca1, 1.5)) /
        1000;
      const vbB =
        (3.7 * lambdaAConcrete * Math.sqrt(fcEffMpa) * Math.pow(ca1, 1.5)) / 1000;
      const vb = Math.min(vbA, vbB);

      // 側邊距 ca2 (垂直受剪方向)
      const ca2 = Math.min(
        ...subset.map((item) =>
          Math.min(Math.max(pedPerp / 2 + item.perpCoord, 15), Math.max(pedPerp / 2 - item.perpCoord, 15))
        )
      );
      const psiEdV = ca2 >= 1.5 * ca1 ? 1.0 : 0.7 + (0.3 * ca2) / (1.5 * ca1);
      const psiHV = Math.max(Math.sqrt((1.5 * ca1) / Math.max(pedestalHeightMm, 50)), 1.0);
      const vcbg = (aVc / Math.max(aVco, 1)) * psiEdV * psiCV * psiHV * vb;
      const phiVcbg = phiConcBreakoutShear * vcbg;
      // 換算成總剪力等效承載力（若僅前排承擔 shareFrac 比例剪力，則等效全群容量 = phiVcbg / shareFrac）
      const equivTotalPhiVcbg = phiVcbg / Math.max(shareFrac, 0.1);
      return { ca1, aVc, aVco, vb, psiEdV, psiHV, phiVcbg, equivTotalPhiVcbg };
    };

    // Case 1: 前排（最靠近受剪前緣的錨栓列）承擔其支數比例剪力
    const frontRow = anchorEdgeDists.filter((item) => Math.abs(item.dFront - minFront) <= 25);
    const frontShare = frontRow.length / totalAnchorCount;
    const caseFront = computeCase(minFront, frontRow, frontShare);

    // Case 2: 後排（全體錨栓共同作用，以最遠軸線 ca1 計 §17.7.2.1.3）
    const caseBack =
      Math.abs(maxFront - minFront) > 25
        ? computeCase(maxFront, anchorEdgeDists, 1.0)
        : caseFront;

    // 取控制者（等效承載力較小者）
    const gov =
      caseFront.equivTotalPhiVcbg <= caseBack.equivTotalPhiVcbg ? caseFront : caseBack;

    // §17.7.2.1(c)(d) 平行邊緣 2× 檢核（當角隅側邊距非常小時）
    const caSide = Math.min(
      ...anchorEdgeDists.map((item) =>
        Math.min(Math.max(pedPerp / 2 + item.perpCoord, 15), Math.max(pedPerp / 2 - item.perpCoord, 15))
      )
    );
    const sideRow = anchorEdgeDists.filter(
      (item) =>
        Math.abs(
          Math.min(pedPerp / 2 + item.perpCoord, pedPerp / 2 - item.perpCoord) - caSide
        ) <= 25
    );
    const vbSide =
      (Math.min(0.6 * Math.pow(leMm / daMm, 0.2) * Math.sqrt(daMm), 3.7) *
        lambdaAConcrete *
        Math.sqrt(fcEffMpa) *
        Math.pow(caSide, 1.5)) /
      1000;
    const hProjS = Math.min(pedestalHeightMm, 1.5 * caSide);
    const wProjS = computeIntervalUnionLenMm(
      sideRow.map((item) => (dir === 'X' ? item.a.xMm : item.a.yMm)),
      1.5 * caSide,
      pedDir / 2
    );
    const aVcS = Math.min(wProjS * hProjS, sideRow.length * 4.5 * caSide * caSide);
    const psiHVS = Math.max(Math.sqrt((1.5 * caSide) / Math.max(pedestalHeightMm, 50)), 1.0);
    const phiParallelCap =
      2.0 *
      phiConcBreakoutShear *
      (aVcS / Math.max(4.5 * caSide * caSide, 1)) *
      psiCV *
      psiHVS *
      vbSide;

    const finalPhiCapKN = Math.min(gov.equivTotalPhiVcbg, phiParallelCap / Math.max(sideRow.length / totalAnchorCount, 0.1));
    return {
      aVcMm2: gov.aVc,
      aVcoMm2: gov.aVco,
      vbKN: gov.vb,
      psiEdV: gov.psiEdV,
      psiHV: gov.psiHV,
      phiVcbgKN: finalPhiCapKN,
    };
  };

  const shearXRes = evalShearBreakoutDir('X', residualShearXKN);
  const shearYRes = evalShearBreakoutDir('Y', residualShearYKN);

  const concShearRatioX =
    shearTransferMode === 'shear_lug' || Math.abs(residualShearXKN) <= 1e-4
      ? 0
      : Math.abs(residualShearXKN) / Math.max(shearXRes.phiVcbgKN, 0.1);
  const concShearRatioY =
    shearTransferMode === 'shear_lug' || Math.abs(residualShearYKN) <= 1e-4
      ? 0
      : Math.abs(residualShearYKN) / Math.max(shearYRes.phiVcbgKN, 0.1);
  // 雙向剪破採向量/線性保守組合檢核
  const concBreakoutShearRatio =
    concShearRatioX > 0 && concShearRatioY > 0
      ? Math.hypot(concShearRatioX, concShearRatioY)
      : Math.max(concShearRatioX, concShearRatioY);

  // ============================================================================
  // §17.7.3 錨栓之混凝土剪力撬破強度 Vcp / Vcpg
  // ============================================================================
  const kcp = hefInputMm < 65 ? 1.0 : 2.0; // §17.7.3.1
  // 全體抗剪錨栓群的混凝土拉破強度 Ncbg,all（不含偏心折減 ψec,N=1.0）
  const aNcAllMm2 = Math.min(
    computeRectUnionAreaMm2(anchors, 1.5 * hefEffectiveMm, pedNMm, pedBMm),
    totalAnchorCount * aNcoMm2
  );
  const psiEdNAll =
    caMinMm >= 1.5 * hefEffectiveMm ? 1.0 : 0.7 + (0.3 * caMinMm) / (1.5 * hefEffectiveMm);
  const ncbgAllKN = (aNcAllMm2 / Math.max(aNcoMm2, 1)) * psiEdNAll * psiCN * psiCpN * nbKN;
  let ncpgAllKN = ncbgAllKN;
  if (isAdhesive) {
    const aNaAllMm2 = Math.min(
      computeRectUnionAreaMm2(anchors, cNaMm, pedNMm, pedBMm),
      totalAnchorCount * aNaoMm2
    );
    const psiEdNaAll = caMinMm >= cNaMm ? 1.0 : 0.7 + (0.3 * caMinMm) / Math.max(cNaMm, 1);
    const nagAllKN = (aNaAllMm2 / Math.max(aNaoMm2, 1)) * psiEdNaAll * psiCpNa * nbaSingleKN;
    ncpgAllKN = Math.min(nagAllKN, ncbgAllKN); // §17.7.3.1.2
  }
  const vcpgKN = kcp * ncpgAllKN;
  const phiVcpgKN = phiPryout * vcpgKN;
  const pryoutRatio =
    shearTransferMode === 'shear_lug' || residualShearKN <= 1e-4
      ? 0
      : residualShearKN / Math.max(phiVcpgKN, 0.1);

  // ============================================================================
  // §17.8 拉力和剪力互制作用
  // ============================================================================
  const tensCandidates = [
    { name: '鋼材拉力 (§17.6.1)', ratio: steelTensRatio },
    { name: '混凝土拉破 (§17.6.2)', ratio: concBreakoutTensRatio },
    ...(pulloutApplicable ? [{ name: '混凝土拔出 (§17.6.3)', ratio: pulloutRatio }] : []),
    ...(sideFaceBlowoutApplicable ? [{ name: '邊緣脹破 (§17.6.4)', ratio: blowoutRatio }] : []),
    ...(isAdhesive ? [{ name: '黏結握裹 (§17.6.5)', ratio: bondRatio }] : []),
  ];
  const govTens = tensCandidates.reduce((a, b) => (b.ratio > a.ratio ? b : a), tensCandidates[0]);

  const shearCandidates = [
    { name: '鋼材剪力 (§17.7.1)', ratio: steelShearRatio },
    { name: '混凝土剪破 (§17.7.2)', ratio: concBreakoutShearRatio },
    { name: '剪力撬破 (§17.7.3)', ratio: pryoutRatio },
  ];
  const govShear = shearCandidates.reduce((a, b) => (b.ratio > a.ratio ? b : a), shearCandidates[0]);

  const interactionIgnored = govTens.ratio <= 0.2 || govShear.ratio <= 0.2; // §17.8.2
  const interactionSum = govTens.ratio + govShear.ratio;
  const interactionRatio = interactionIgnored
    ? Math.max(govTens.ratio, govShear.ratio)
    : interactionSum / 1.2; // §17.8.3: RN + RV ≤ 1.2
  const interactionPass = interactionRatio <= 1.0;

  // ============================================================================
  // §17.9 避免劈裂破壞之最小間距、邊距和構材厚度檢核
  // ============================================================================
  const minSpacingReqMm = isCastIn
    ? 4 * daMm
    : installType === 'post_screw'
      ? Math.max(0.6 * hefInputMm, 6 * daMm)
      : 6 * daMm; // 表 17.9.2a

  const minEdgeReqMm = isCastIn
    ? 75 // 基礎接觸土壤保護層要求 (表 17.9.2a 鋼筋保護層要求)
    : installType === 'post_expansion_torque'
      ? 8 * daMm
      : installType === 'post_expansion_disp'
        ? 10 * daMm
        : 6 * daMm; // 表 17.9.2b

  const isPostExpOrUndercut =
    installType === 'post_expansion_torque' ||
    installType === 'post_expansion_disp' ||
    installType === 'post_undercut';
  // §17.9.4: hef ≤ max(2/3 ha, ha - 100) => ha ≥ min(1.5*hef, hef + 100)
  const minThicknessReqMm = isPostExpOrUndercut
    ? Math.min(1.5 * hefInputMm, hefInputMm + 100)
    : hefInputMm + 100;

  const geometryViolations: string[] = [];
  if (anchors.length > 1 && allSpacing.minSpacingMm < minSpacingReqMm - 0.5) {
    geometryViolations.push(
      `最小錨栓間距 ${allSpacing.minSpacingMm.toFixed(0)} mm < 規定 ${minSpacingReqMm.toFixed(0)} mm (表17.9.2a)`
    );
  }
  if (caMinMm < minEdgeReqMm - 0.5) {
    geometryViolations.push(
      `最小基座邊距 ca,min=${caMinMm.toFixed(0)} mm < 規定 ${minEdgeReqMm.toFixed(0)} mm (${isCastIn ? '保護層要求' : '表17.9.2b'})`
    );
  }
  if (pedestalHeightMm < minThicknessReqMm - 0.5) {
    geometryViolations.push(
      `基座厚度 ha=${pedestalHeightMm.toFixed(0)} mm < 規定 ${minThicknessReqMm.toFixed(0)} mm (§17.9.4)`
    );
  }
  const geometryPass = geometryViolations.length === 0;
  const geometryRatio = Math.max(
    anchors.length > 1 ? minSpacingReqMm / Math.max(allSpacing.minSpacingMm, 1) : 0,
    minEdgeReqMm / Math.max(caMinMm, 1),
    minThicknessReqMm / Math.max(pedestalHeightMm, 1)
  );

  // ============================================================================
  // §17.10 耐震設計需求：§17.10.5.3(a) 鋼材先降伏韌性檢核
  // ============================================================================
  const govConcTensRatio = Math.max(
    concBreakoutTensRatio,
    pulloutApplicable ? pulloutRatio : 0,
    sideFaceBlowoutApplicable ? blowoutRatio : 0,
    isAdhesive ? bondRatio : 0
  );
  // 若全斷面無拉力，以 100% 標稱容量比（單栓鋼材 φNsa vs 混凝土群組控制強度/有效受拉支數）評估韌性
  const effTensCount =
    maxSingleTensionKN > 1e-3 ? Math.max(totalTensionKN / maxSingleTensionKN, 1) : nTens;
  const minConcTensCapKN = Math.min(
    phiNcbgKN,
    pulloutApplicable ? phiNpnSingleKN * effTensCount : Infinity,
    sideFaceBlowoutApplicable ? phiNsbgKN : Infinity,
    isAdhesive ? phiNagKN : Infinity
  );
  const steelGroupTensCapKN = phiNsaSingleKN * effTensCount;
  const seismicDuctilityRatio =
    totalTensionKN > 1e-3
      ? govConcTensRatio / Math.max(steelTensRatio, 1e-4)
      : steelGroupTensCapKN / Math.max(minConcTensCapKN, 0.1);
  const seismicDuctilityOk = !seismicDesign || seismicDuctilityRatio <= 1.0;
  const seismicDuctilityNote = !seismicDesign
    ? '未啟用耐震設計模式（地震力拉力占比 ≤ 20%，依 §17.10.5.1 免額外折減）'
    : seismicDuctilityOk
      ? '符合 §17.10.5.3(a)：鋼材先降伏（混凝土控制強度大於鋼材強度，且拉力混凝土項已乘 0.75）'
      : '未達 §17.10.5.3(a) 韌性控制（混凝土破壞先於鋼材降伏：建議增加埋深 hef、加大基座、改用 Ωo 放大載重設計或配置錨定鋼筋 §17.5.2.1）';

  // ============================================================================
  // §17.11 具剪力榫之基板 (Shear Lug)
  // ============================================================================
  const shearLugApplicable = shearTransferMode === 'shear_lug';
  const hslMm = Math.max(input.shearLugDepthMm ?? 150, 50);
  const bslMm = Math.max(input.shearLugWidthMm ?? 300, 80);
  const hefSlMm = Math.max(hslMm - groutThicknessMm, 25); // 混凝土面下方有效埋深
  const shearLugAefMm2 = bslMm * hefSlMm;

  // §17.11.2.2.1 承壓軸力修正係數 ψbrg,sl
  const aBpMm2 = Math.max(input.plateNMm * input.plateBMm, 1);
  const shearLugPsiBrg =
    input.puKN > 0
      ? Math.min(1 + (4 * input.puKN * 1000) / (aBpMm2 * fcEffMpa), 2.0)
      : input.puKN < 0
        ? Math.max(Math.min(1 + (input.puKN * 1000) / (totalAnchorCount * nsaSingleKN * 1000), 1.0), 0.1)
        : 1.0;

  // §17.11.2.1 承壓強度 φVbrg,sl (φ = 0.65)
  const phiVbrgSlKN = (0.65 * 1.7 * fcEffMpa * shearLugAefMm2 * shearLugPsiBrg) / 1000;

  // §17.11.3 剪力榫混凝土剪破強度 φVcb,sl (φ = 0.65)
  const ca1SlMm = Math.max(Math.min(pedNMm, pedBMm) / 2 - 20, 50); // 剪力榫位於底板中央，距基座前緣距離
  const perpPedSlMm = Math.min(pedNMm, pedBMm);
  const aVcoSlMm2 = 4.5 * ca1SlMm * ca1SlMm;
  const aVcSlMm2 = Math.max(
    Math.min(perpPedSlMm, bslMm + 3 * ca1SlMm) *
      Math.min(pedestalHeightMm, hefSlMm + 1.5 * ca1SlMm) -
      shearLugAefMm2,
    1
  );
  const ca2SlMm = Math.max((perpPedSlMm - bslMm) / 2, 20);
  const psiEdVSl = ca2SlMm >= 1.5 * ca1SlMm ? 1.0 : 0.7 + (0.3 * ca2SlMm) / (1.5 * ca1SlMm);
  const psiHVSl = Math.max(Math.sqrt((1.5 * ca1SlMm) / Math.max(pedestalHeightMm, 50)), 1.0);
  const vbSlKN = (3.7 * lambdaAConcrete * Math.sqrt(fcEffMpa) * Math.pow(ca1SlMm, 1.5)) / 1000;
  const phiVcbSlKN =
    0.65 * (aVcSlMm2 / Math.max(aVcoSlMm2, 1)) * psiEdVSl * psiCV * psiHVSl * vbSlKN;

  // §17.11.1.1.2 (≥4 支錨栓) & §17.11.1.1.8 (受拉時 hef/hsl ≥ 2.5)
  const shearLugAnchorCountOk = totalAnchorCount >= 4;
  const shearLugDepthRatioOk = totalTensionKN <= 1e-3 || hefInputMm / hslMm >= 2.5;
  const shearLugGeomOk = shearLugAnchorCountOk && shearLugDepthRatioOk;
  const shearLugBrgRatio = shearLugApplicable ? vuResultantKN / Math.max(phiVbrgSlKN, 0.1) : 0;
  const shearLugBreakoutRatio = shearLugApplicable ? vuResultantKN / Math.max(phiVcbSlKN, 0.1) : 0;
  const shearLugRatio = shearLugApplicable
    ? Math.max(shearLugBrgRatio, shearLugBreakoutRatio)
    : 0;

  // ============================================================================
  // 彙整表 17.5.2 全破壞模式 + §17.8~17.11 檢核項目
  // ============================================================================
  const modes: ConcreteCh17ModeSummary[] = [
    {
      id: 'ch17-steel-tens',
      category: 'tension',
      name: '錨栓鋼材拉力強度 (φNsa)',
      codeRef: '混凝土規範 §17.6.1 / 表17.5.3a',
      applicable: true,
      phi: phiSteelTens,
      nominalKN: nsaSingleKN,
      designCapKN: phiNsaSingleKN,
      demandKN: maxSingleTensionKN,
      demandLabel: `單栓最大 Nua,i = ${fmtForce(maxSingleTensionKN, unit)}`,
      capacityLabel: `φNsa = ${fmtForce(phiNsaSingleKN, unit)} (φ=${phiSteelTens.toFixed(2)})`,
      ratio: steelTensRatio,
      pass: steelTensRatio <= 1.0,
      note: `${isDuctileSteel ? '韌性鋼材' : '脆性鋼材'}，Ase,N=${anchorTensionAreaAtMm2.toFixed(0)} mm²，futa=min(Fu,1.9Fy,8600)=${fmtStress(futaMpa, 0)}`,
    },
    {
      id: 'ch17-conc-breakout-tens',
      category: 'tension',
      name: '混凝土拉破強度 (φNcbg)',
      codeRef: '混凝土規範 §17.6.2 / 表17.5.3b',
      applicable: true,
      phi: phiConcBreakoutTens * seismicTensionFactor,
      nominalKN: ncbgKN,
      designCapKN: phiNcbgKN,
      demandKN: totalTensionKN,
      demandLabel: `受拉群 Nua,g = ${fmtForce(totalTensionKN, unit)} (${nTens}支)`,
      capacityLabel: `${seismicDesign ? '0.75' : ''}φNcbg = ${fmtForce(phiNcbgKN, unit)}`,
      ratio: concBreakoutTensRatio,
      pass: concBreakoutTensRatio <= 1.0,
      note: `ANc/ANco=${(aNcMm2 / Math.max(aNcoMm2, 1)).toFixed(2)} (${(aNcMm2 / 100).toFixed(0)}/${(aNcoMm2 / 100).toFixed(0)} cm²), ψec=${psiEcN.toFixed(2)}, ψed=${psiEdN.toFixed(2)}, ψc=${psiCN.toFixed(2)}, ψcp=${psiCpN.toFixed(2)}, Nb=${fmtForce(nbKN, unit)}${hefReducedByEdges ? `；依§17.6.2.1.2 縮減 hef=${hefEffectiveMm.toFixed(0)}mm` : ''}`,
    },
    {
      id: 'ch17-pullout',
      category: 'tension',
      name: '單根混凝土拔出強度 (φNpn)',
      codeRef: '混凝土規範 §17.6.3 / 表17.5.3c',
      applicable: pulloutApplicable,
      phi: phiPullout * seismicTensionFactor,
      nominalKN: pulloutApplicable ? psiCP * npKN : undefined,
      designCapKN: pulloutApplicable ? phiNpnSingleKN : undefined,
      demandKN: maxSingleTensionKN,
      demandLabel: `單栓最大 Nua,i = ${fmtForce(maxSingleTensionKN, unit)}`,
      capacityLabel: pulloutApplicable
        ? `${seismicDesign ? '0.75' : ''}φNpn = ${fmtForce(phiNpnSingleKN, unit)}`
        : '不適用（黏結式改依 §17.6.5）',
      ratio: pulloutRatio,
      pass: !pulloutApplicable || pulloutRatio <= 1.0,
      note: pulloutApplicable ? pulloutNote : '黏結式錨栓依 §17.6.5 握裹強度檢核',
    },
    {
      id: 'ch17-side-blowout',
      category: 'tension',
      name: '混凝土邊緣脹破強度 (φNsb/φNsbg)',
      codeRef: '混凝土規範 §17.6.4 / 表17.5.3b',
      applicable: sideFaceBlowoutApplicable,
      phi: phiConcBreakoutTens * seismicTensionFactor,
      nominalKN: nsbgKN,
      designCapKN: phiNsbgKN,
      demandKN: blowoutDemandKN,
      demandLabel: sideFaceBlowoutApplicable
        ? `近邊受拉 ${fmtForce(blowoutDemandKN, unit)}`
        : `hef=${hefInputMm} ≤ 2.5ca1=${(2.5 * blowoutCa1Mm).toFixed(0)}mm`,
      capacityLabel: sideFaceBlowoutApplicable
        ? `${seismicDesign ? '0.75' : ''}φNsbg = ${fmtForce(phiNsbgKN, unit)}`
        : '免檢核（不構成深埋近邊條件）',
      ratio: blowoutRatio,
      pass: !sideFaceBlowoutApplicable || blowoutRatio <= 1.0,
      note: sideFaceBlowoutApplicable
        ? `深埋近邊觸發 (hef=${hefInputMm} > 2.5ca1=${(2.5 * blowoutCa1Mm).toFixed(0)} mm)，ca1=${blowoutCa1Mm.toFixed(0)}mm, ca2=${blowoutCa2Mm.toFixed(0)}mm`
        : isHeaded
          ? `最小邊距 ca1=${blowoutCa1Mm.toFixed(0)} mm 滿足 hef ≤ 2.5ca1，無邊緣脹破疑慮`
          : '非預埋擴頭錨栓，不適用 §17.6.4',
    },
    {
      id: 'ch17-adhesive-bond',
      category: 'tension',
      name: '黏結式錨栓握裹與持續拉力 (φNag)',
      codeRef: '混凝土規範 §17.6.5 / §17.5.2.2',
      applicable: isAdhesive,
      phi: phiConcBreakoutTens * seismicTensionFactor,
      nominalKN: isAdhesive ? nagKN : undefined,
      designCapKN: isAdhesive ? phiNagKN : undefined,
      demandKN: totalTensionKN,
      demandLabel: isAdhesive
        ? `群組 ${fmtForce(totalTensionKN, unit)} · 持續 ${fmtForce(sustainedDemandKN, unit)}`
        : '不適用（非黏結式錨栓）',
      capacityLabel: isAdhesive
        ? `${seismicDesign ? '0.75' : ''}φNag = ${fmtForce(phiNagKN, unit)} · 0.55φNba=${fmtForce(sustainedCapKN, unit)}`
        : '—',
      ratio: bondRatio,
      pass: !isAdhesive || (bondRatio <= 1.0 && sustainedBondPass),
      note: isAdhesive
        ? `表17.6.5.2.5 τ=${fmtStress(tauUsedMpa, 1)}, cNa=${cNaMm.toFixed(0)} mm, ANa/ANao=${(aNaMm2 / Math.max(aNaoMm2, 1)).toFixed(2)}, λa=${lambdaABond.toFixed(2)}`
        : '僅於選擇「後置黏結式錨栓」時檢核',
    },
    {
      id: 'ch17-steel-shear',
      category: 'shear',
      name: '錨栓鋼材剪力強度 (φVsa)',
      codeRef: '混凝土規範 §17.7.1 / 表17.5.3a',
      applicable: !shearLugApplicable,
      phi: phiSteelShear,
      nominalKN: vsaSingleKN,
      designCapKN: phiVsaSingleKN,
      demandKN: perAnchorShearKN,
      demandLabel: shearLugApplicable
        ? '剪力由剪力榫承受 (§17.11)'
        : frictionAbsorbedAllShear
          ? `單栓 Vua,i = 0.0 tonf（底板摩擦 ${fmtForce(frictionShearCapKN, unit, 0)} ≥ Vu）`
          : `單栓 Vua,i = ${fmtForce(perAnchorShearKN, unit)}（總剪 ${fmtForce(residualShearKN, unit, 0)} ÷ ${totalAnchorCount}支）`,
      capacityLabel: `單栓 φVsa = ${fmtForce(phiVsaSingleKN, unit)} (φ=${phiSteelShear.toFixed(2)}) · 群組 ${fmtForce(phiVsaSingleKN * totalAnchorCount, unit, 0)}`,
      ratio: steelShearRatio,
      pass: shearLugApplicable || steelShearRatio <= 1.0,
      note: `Vsa = ${vsaCoeff.toFixed(1)}·Ase,V(${aseVMm2.toFixed(0)}mm²)·futa(${fmtStress(futaMpa, 0)})${hasGroutPad ? ' × 0.80 (無收縮水泥層 §17.7.1.2.1)' : ''} = ${fmtForce(vsaSingleKN, unit)}${frictionAbsorbedAllShear ? `；若不計摩擦則單栓 ${fmtForce(vuResultantKN / totalAnchorCount, unit)}` : ''}`,
    },
    {
      id: 'ch17-conc-breakout-shear',
      category: 'shear',
      name: '混凝土剪破強度 (φVcbg, X/Y雙向)',
      codeRef: '混凝土規範 §17.7.2 / 表17.5.3b',
      applicable: !shearLugApplicable,
      phi: phiConcBreakoutShear,
      nominalKN: Math.min(shearXRes.phiVcbgKN, shearYRes.phiVcbgKN) / Math.max(phiConcBreakoutShear, 0.1),
      designCapKN: Math.min(shearXRes.phiVcbgKN, shearYRes.phiVcbgKN),
      demandKN: residualShearKN,
      demandLabel: shearLugApplicable
        ? '剪力由剪力榫承受 (§17.11)'
        : frictionAbsorbedAllShear
          ? `剩餘剪力 0（底板摩擦已全額承擔 Vu=${fmtForce(vuResultantKN, unit, 0)}）`
          : `剪力需求 Vx=${fmtForce(residualShearXKN, unit, 0)}, Vy=${fmtForce(residualShearYKN, unit, 0)}`,
      capacityLabel: `φVcbg,X=${fmtForce(shearXRes.phiVcbgKN, unit, 0)} · φVcbg,Y=${fmtForce(shearYRes.phiVcbgKN, unit, 0)}`,
      ratio: concBreakoutShearRatio,
      pass: shearLugApplicable || concBreakoutShearRatio <= 1.0,
      note: `ψc,V=${psiCV.toFixed(1)} (表17.7.2.5.1), ψh,V=${Math.max(shearXRes.psiHV, shearYRes.psiHV).toFixed(2)} (ha=${pedestalHeightMm}mm), ℓe=${leMm.toFixed(0)}mm`,
    },
    {
      id: 'ch17-conc-pryout',
      category: 'shear',
      name: '混凝土剪力撬破強度 (φVcpg)',
      codeRef: '混凝土規範 §17.7.3 / 表17.5.3c',
      applicable: !shearLugApplicable,
      phi: phiPryout,
      nominalKN: vcpgKN,
      designCapKN: phiVcpgKN,
      demandKN: residualShearKN,
      demandLabel: shearLugApplicable
        ? '剪力由剪力榫承受 (§17.11)'
        : frictionAbsorbedAllShear
          ? `剩餘總剪力 0（底板摩擦已全額承擔 Vu=${fmtForce(vuResultantKN, unit, 0)}）`
          : `總剪力 Vua,g = ${fmtForce(residualShearKN, unit)}`,
      capacityLabel: `φVcpg = ${fmtForce(phiVcpgKN, unit)} (kcp=${kcp.toFixed(1)})`,
      ratio: pryoutRatio,
      pass: shearLugApplicable || pryoutRatio <= 1.0,
      note: `式(17.7.3.1b) Vcpg = kcp·Ncpg，hef=${hefInputMm}mm ${hefInputMm >= 65 ? '≥ 65mm → kcp=2.0' : '< 65mm → kcp=1.0'}，φ=${phiPryout.toFixed(2)}`,
    },
    {
      id: 'ch17-interaction',
      category: 'interaction',
      name: '第十七章拉剪互制檢核 (RN + RV ≤ 1.2)',
      codeRef: '混凝土規範 §17.8.2 / §17.8.3',
      applicable: true,
      phi: 1.0,
      demandLabel: `RN=${govTens.ratio.toFixed(3)} (${govTens.name.split(' ')[0]}) + RV=${govShear.ratio.toFixed(3)} (${govShear.name.split(' ')[0]})`,
      capacityLabel: interactionIgnored
        ? 'RN≤0.2 或 RV≤0.2，互制免計 (§17.8.2)'
        : `RN+RV = ${interactionSum.toFixed(3)} ≤ 1.200`,
      ratio: interactionRatio,
      pass: interactionPass,
      note: interactionIgnored
        ? '依 §17.8.2，拉力比或剪力比 ≤ 0.20 時得忽略互制效應'
        : `依 §17.8.3 式(17.8.3)：Nua/(φNn) + Vua/(φVn) = ${interactionSum.toFixed(3)} ${interactionSum <= 1.2 ? '≤ 1.20 (OK)' : '> 1.20 (NG)'}`,
    },
    {
      id: 'ch17-splitting-geom',
      category: 'geometry',
      name: '避免劈裂之最小間距、邊距、厚度與限制',
      codeRef: '混凝土規範 §17.3 / §17.9 (表17.9.2a/b)',
      applicable: true,
      phi: 1.0,
      demandLabel: `s_min=${anchors.length > 1 ? allSpacing.minSpacingMm.toFixed(0) : '—'}, ca=${caMinMm.toFixed(0)}, ha=${pedestalHeightMm.toFixed(0)} mm`,
      capacityLabel: `限 s≥${minSpacingReqMm.toFixed(0)}, ca≥${minEdgeReqMm.toFixed(0)}, ha≥${minThicknessReqMm.toFixed(0)} mm`,
      ratio: geometryPass && designLimitViolations.length === 0 ? Math.min(geometryRatio, 1.0) : Math.max(geometryRatio, 1.05),
      pass: geometryPass && designLimitViolations.length === 0,
      note:
        geometryViolations.length === 0 && designLimitViolations.length === 0
          ? '符合 §17.3 適用範圍及 §17.9 避免劈裂之最小間距、邊距與構材厚度規定'
          : [...geometryViolations, ...designLimitViolations].join('；'),
    },
  ];

  if (seismicDesign) {
    modes.push({
      id: 'ch17-seismic',
      category: 'seismic',
      name: '耐震錨栓韌性控制檢核 (§17.10.5.3a)',
      codeRef: '混凝土規範 §17.10.5.3 / §17.10.5.4',
      applicable: true,
      phi: 0.75,
      demandLabel: `混凝土/鋼材強度比 = ${seismicDuctilityRatio.toFixed(2)}`,
      capacityLabel: '鋼材先降伏 (比值 ≤ 1.00)，混凝土項已 ×0.75',
      ratio: seismicDuctilityRatio,
      pass: seismicDuctilityOk,
      note: seismicDuctilityNote,
    });
  }

  if (shearLugApplicable) {
    modes.push({
      id: 'ch17-shearlug',
      category: 'shearlug',
      name: '剪力榫承壓與混凝土剪破檢核 (φVbrg,sl / φVcb,sl)',
      codeRef: '混凝土規範 §17.11.1～§17.11.3 (φ=0.65)',
      applicable: true,
      phi: 0.65,
      designCapKN: Math.min(phiVbrgSlKN, phiVcbSlKN),
      demandKN: vuResultantKN,
      demandLabel: `Vu = ${fmtForce(vuResultantKN, unit)} (bsl=${bslMm}×hef,sl=${hefSlMm}mm)`,
      capacityLabel: `承壓 φVbrg,sl=${fmtForce(phiVbrgSlKN, unit, 0)} · 剪破 φVcb,sl=${fmtForce(phiVcbSlKN, unit, 0)}`,
      ratio: shearLugGeomOk ? shearLugRatio : Math.max(shearLugRatio, 1.05),
      pass: shearLugRatio <= 1.0 && shearLugGeomOk,
      note: `ψbrg,sl=${shearLugPsiBrg.toFixed(2)}, Aef,sl=${(shearLugAefMm2 / 100).toFixed(0)} cm²${!shearLugAnchorCountOk ? '；NG：§17.11.1.1.2 須至少 4 支錨栓' : ''}${!shearLugDepthRatioOk ? `；NG：§17.11.1.1.8 受拉時 hef/hsl=${(hefInputMm / hslMm).toFixed(2)} < 2.5` : ''}`,
    });
  }

  const applicableModes = modes.filter((m) => m.applicable);
  const governingRatio = Math.max(...applicableModes.map((m) => m.ratio), 0);
  const overallPass = applicableModes.every((m) => m.pass);

  return {
    installType,
    isCastIn,
    isDuctileSteel,
    concreteCracked,
    lambda,
    lambdaAConcrete,
    lambdaABond,
    supplementaryReinf,
    postInstallCategory,
    seismicDesign,
    seismicTensionFactor,
    phiSteelTens,
    phiSteelShear,
    phiConcBreakoutTens,
    phiConcBreakoutShear,
    phiPullout,
    phiPryout,
    pedestalNMm: pedNMm,
    pedestalBMm: pedBMm,
    pedestalHeightMm,
    hefInputMm,
    hefEffectiveMm,
    hefReducedByEdges,
    minSpacingMm: allSpacing.minSpacingMm,
    caMinMm,
    ca1XMm,
    ca1YMm,
    ca2XMm,
    ca2YMm,
    abrgMm2,
    futaMpa,
    phiNsaSingleKN,
    aNcMm2,
    aNcoMm2,
    nbKN,
    psiEcN,
    psiEdN,
    psiCN,
    psiCpN,
    phiNcbgKN,
    tensionBreakoutDetail,
    psiCP,
    phiNpnSingleKN,
    sideFaceBlowoutApplicable,
    phiNsbgKN,
    adhesiveApplicable: isAdhesive,
    cNaMm,
    aNaMm2,
    aNaoMm2,
    phiNbaSingleKN,
    phiNagKN,
    sustainedBondPass,
    groutShearFactor,
    phiVsaSingleKN,
    aVcXMm2: shearXRes.aVcMm2,
    aVcoXMm2: shearXRes.aVcoMm2,
    vbXKN: shearXRes.vbKN,
    phiVcbgXKN: shearXRes.phiVcbgKN,
    aVcYMm2: shearYRes.aVcMm2,
    aVcoYMm2: shearYRes.aVcoMm2,
    vbYKN: shearYRes.vbKN,
    phiVcbgYKN: shearYRes.phiVcbgKN,
    psiEdV: Math.min(shearXRes.psiEdV, shearYRes.psiEdV),
    psiCV,
    psiHV: Math.max(shearXRes.psiHV, shearYRes.psiHV),
    kcp,
    phiVcpgKN,
    governingTensionRatio: govTens.ratio,
    governingTensionMode: govTens.name,
    governingShearRatio: govShear.ratio,
    governingShearMode: govShear.name,
    interactionIgnored,
    interactionSum,
    interactionRatio,
    interactionPass,
    minSpacingReqMm,
    minEdgeReqMm,
    minThicknessReqMm,
    geometryViolations,
    geometryPass,
    designLimitViolations,
    designLimitsPass: designLimitViolations.length === 0,
    seismicDuctilityOk,
    seismicDuctilityNote,
    shearLugApplicable,
    shearLugAefMm2,
    shearLugPsiBrg,
    phiVbrgSlKN,
    phiVcbSlKN,
    shearLugGeomOk,
    shearLugRatio,
    modes,
    governingRatio,
    overallPass,
  };
}
