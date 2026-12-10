import type { UnitSystem } from '../types/shearwall';

// ============================================================================
// Part A: 剪力牆受力分析與側向載重分配 (Shear Wall Lateral Load Distribution)
// ============================================================================

export type WallOrientation = 'X' | 'Y';
export type WallBoundary = 'cantilever' | 'fixed_fixed';
export type AccidentalTorsionMode = 'none' | 'plus' | 'minus';

export interface ShearWallItem {
  id: string;
  label: string;
  orientation: WallOrientation;
  /** 牆體中心 X 座標 (m) */
  x: number;
  /** 牆體中心 Y 座標 (m) */
  y: number;
  /** 牆長 Lw (m) */
  length: number;
  /** 牆厚 tw (m) */
  thickness: number;
  /** 牆高 / 層高 H (m) */
  height: number;
  /** 邊界條件：懸臂（頂部自由轉動）或 兩端固定（雙曲率反曲點於中點） */
  boundary: WallBoundary;
  /** 彈性模數 E (GPa) */
  E_GPa: number;
  /** 柏松比 ν (RC 預設 0.2) */
  poisson: number;
  /** 有效勁度折減係數 α_eff (如開裂折減 0.7 或開孔折減，預設 1.0) */
  stiffnessFactor: number;
}

export interface ShearWallSystemInput {
  unitSystem: UnitSystem;
  walls: ShearWallItem[];
  /** 樓層平面寬度 Bx (m, X 向尺寸，用於計算 5% 意外偏心) */
  planWidthX: number;
  /** 樓層平面深度 By (m, Y 向尺寸，用於計算 5% 意外偏心) */
  planDepthY: number;
  /** 載重作用點 / 質心 CM X 座標 (m) */
  loadX: number;
  /** 載重作用點 / 質心 CM Y 座標 (m) */
  loadY: number;
  /** 樓層 X 向側向力 Vx (kN 或 tf) */
  Vx: number;
  /** 樓層 Y 向側向力 Vy (kN 或 tf) */
  Vy: number;
  /** 額外外加扭矩 T_ext (kN·m 或 tf·m，逆時針 CCW 為正) */
  T_ext: number;
  /** 意外扭矩模式（台灣耐震規範 ±5% 意外偏心） */
  accidentalTorsion: AccidentalTorsionMode;
}

export interface ShearWallResultRow {
  id: string;
  label: string;
  orientation: WallOrientation;
  x: number;
  y: number;
  length: number;
  thickness: number;
  height: number;
  boundary: WallBoundary;
  /** 牆體面積 A = tw * Lw (m²) */
  area: number;
  /** 強軸慣性矩 I = tw * Lw³ / 12 (m⁴) */
  inertia: number;
  /** 高寬比 H / Lw */
  aspectRatio: number;
  /** 牆體行為分類 */
  wallBehavior: 'squat' | 'intermediate' | 'slender';
  /** 撓曲柔度 δ_f (m / forceUnit) */
  flexuralFlexibility: number;
  /** 剪力柔度 δ_v (m / forceUnit) */
  shearFlexibility: number;
  /** 總柔度 δ = (δ_f + δ_v) / α_eff */
  totalFlexibility: number;
  /** 剪力變形佔比 (%) */
  shearDeformationPct: number;
  /** 單牆側向勁度 Ki (forceUnit / m) */
  stiffnessK: number;
  /** 同方向勁度佔比 (%) */
  stiffnessSharePct: number;
  /** 相對剛心垂直力臂 d_i (X牆為 yi - yR，Y牆為 xi - xR) (m) */
  leverArm: number;
  /** 扭轉勁度貢獻 Ki * d_i² (forceUnit·m / rad) */
  torsionalContribution: number;
  /** 直接剪力分配 V_direct (forceUnit) */
  vDirect: number;
  /** 扭轉剪力分配 V_torsion (forceUnit) */
  vTorsion: number;
  /** 總分配剪力 V_total = V_direct + V_torsion (forceUnit) */
  vTotal: number;
  /** 總分配剪力佔同向總載重百分比 (%) */
  loadSharePct: number;
  /** 牆底傾倒彎矩 M_base (forceUnit·m) */
  baseMoment: number;
  /** 平均剪應力 τ = |V| / (tw * Lw) (MPa) */
  avgShearStressMPa: number;
  /** 牆頂側向位移 δ (mm) */
  driftMm: number;
  /** 層間變位角 δ / H */
  driftRatio: number;
}

export interface ShearWallSystemResult {
  unitSystem: UnitSystem;
  forceUnit: string;
  momentUnit: string;
  stiffnessUnit: string;
  walls: ShearWallResultRow[];
  /** X 向總勁度 ΣKx */
  sumKx: number;
  /** Y 向總勁度 ΣKy */
  sumKy: number;
  /** 剛心 CR X 座標 (m) */
  xR: number;
  /** 剛心 CR Y 座標 (m) */
  yR: number;
  /** 扭轉勁度 JR (forceUnit·m / rad) */
  JR: number;
  /** 幾何偏心 ex = xM - xR (m) */
  ex: number;
  /** 幾何偏心 ey = yM - yR (m) */
  ey: number;
  /** 自然扭矩 T_nat = ex*Vy - ey*Vx + T_ext (CCW 為正) */
  T_natural: number;
  /** 意外扭矩 T_acc (CCW 為正) */
  T_accidental: number;
  /** 總設計扭矩 T_total = T_nat + T_acc (CCW 為正) */
  T_total: number;
  /** 剛心 X 向平移 uR (mm) */
  uR_mm: number;
  /** 剛心 Y 向平移 vR (mm) */
  vR_mm: number;
  /** 樓板剛體轉角 θz (mrad, CCW 為正) */
  thetaZ_mrad: number;
  /** 整體平衡檢核 */
  equilibrium: {
    sumVxWalls: number;
    sumVyWalls: number;
    sumMomentCR: number;
    errVx: number;
    errVy: number;
    errT: number;
    passed: boolean;
  };
  /** 最大層間變位角檢核 */
  maxDriftRatio: number;
  maxShearWallId: string;
  warnings: string[];
}

export interface ShearWallPreset {
  id: string;
  name: string;
  subtitle: string;
  input: Omit<ShearWallSystemInput, 'unitSystem'>;
}

export const SHEAR_WALL_PRESETS: ShearWallPreset[] = [
  {
    id: 'asymmetric_core',
    name: '偏心核心筒剪力牆平面',
    subtitle: '含電梯間偏心核心牆與邊界剪力牆，展現顯著扭轉效應',
    input: {
      planWidthX: 20,
      planDepthY: 14,
      loadX: 10,
      loadY: 7,
      Vx: 1200,
      Vy: 400,
      T_ext: 0,
      accidentalTorsion: 'none',
      walls: [
        {
          id: 'WX1',
          label: '北側外牆',
          orientation: 'X',
          x: 10,
          y: 13.5,
          length: 5.0,
          thickness: 0.3,
          height: 3.6,
          boundary: 'cantilever',
          E_GPa: 25,
          poisson: 0.2,
          stiffnessFactor: 1.0,
        },
        {
          id: 'WX2',
          label: '核心北牆',
          orientation: 'X',
          x: 5.5,
          y: 9.0,
          length: 4.5,
          thickness: 0.35,
          height: 3.6,
          boundary: 'cantilever',
          E_GPa: 25,
          poisson: 0.2,
          stiffnessFactor: 1.0,
        },
        {
          id: 'WX3',
          label: '南側剪力牆',
          orientation: 'X',
          x: 13.0,
          y: 0.5,
          length: 3.2,
          thickness: 0.25,
          height: 3.6,
          boundary: 'cantilever',
          E_GPa: 25,
          poisson: 0.2,
          stiffnessFactor: 1.0,
        },
        {
          id: 'WY1',
          label: '核心西牆',
          orientation: 'Y',
          x: 3.2,
          y: 7.0,
          length: 4.8,
          thickness: 0.35,
          height: 3.6,
          boundary: 'cantilever',
          E_GPa: 25,
          poisson: 0.2,
          stiffnessFactor: 1.0,
        },
        {
          id: 'WY2',
          label: '核心東牆',
          orientation: 'Y',
          x: 7.8,
          y: 7.0,
          length: 4.0,
          thickness: 0.3,
          height: 3.6,
          boundary: 'cantilever',
          E_GPa: 25,
          poisson: 0.2,
          stiffnessFactor: 1.0,
        },
        {
          id: 'WY3',
          label: '東側邊牆',
          orientation: 'Y',
          x: 19.5,
          y: 7.0,
          length: 3.5,
          thickness: 0.25,
          height: 3.6,
          boundary: 'cantilever',
          E_GPa: 25,
          poisson: 0.2,
          stiffnessFactor: 1.0,
        },
      ],
    },
  },
  {
    id: 'symmetric_box',
    name: '對稱四向剪力牆配置',
    subtitle: '剛心與質心重合（ex=ey=0），可切換 ±5% 意外扭矩觀察差異',
    input: {
      planWidthX: 18,
      planDepthY: 12,
      loadX: 9,
      loadY: 6,
      Vx: 1000,
      Vy: 0,
      T_ext: 0,
      accidentalTorsion: 'plus',
      walls: [
        {
          id: 'WX1',
          label: '北側對稱牆',
          orientation: 'X',
          x: 9,
          y: 11.5,
          length: 4.5,
          thickness: 0.3,
          height: 3.5,
          boundary: 'fixed_fixed',
          E_GPa: 24.8,
          poisson: 0.2,
          stiffnessFactor: 1.0,
        },
        {
          id: 'WX2',
          label: '南側對稱牆',
          orientation: 'X',
          x: 9,
          y: 0.5,
          length: 4.5,
          thickness: 0.3,
          height: 3.5,
          boundary: 'fixed_fixed',
          E_GPa: 24.8,
          poisson: 0.2,
          stiffnessFactor: 1.0,
        },
        {
          id: 'WY1',
          label: '西側對稱牆',
          orientation: 'Y',
          x: 0.5,
          y: 6,
          length: 4.0,
          thickness: 0.3,
          height: 3.5,
          boundary: 'fixed_fixed',
          E_GPa: 24.8,
          poisson: 0.2,
          stiffnessFactor: 1.0,
        },
        {
          id: 'WY2',
          label: '東側對稱牆',
          orientation: 'Y',
          x: 17.5,
          y: 6,
          length: 4.0,
          thickness: 0.3,
          height: 3.5,
          boundary: 'fixed_fixed',
          E_GPa: 24.8,
          poisson: 0.2,
          stiffnessFactor: 1.0,
        },
      ],
    },
  },
  {
    id: 'squat_vs_slender',
    name: '矮牆 vs. 細長牆並聯比較',
    subtitle: '比較剪力主控矮牆與撓曲主控細長牆在同層側力下的剛度分配',
    input: {
      planWidthX: 16,
      planDepthY: 12,
      loadX: 8,
      loadY: 6,
      Vx: 900,
      Vy: 0,
      T_ext: 0,
      accidentalTorsion: 'none',
      walls: [
        {
          id: 'W1',
          label: '長矮牆 (H/Lw=0.5)',
          orientation: 'X',
          x: 8,
          y: 11.0,
          length: 7.0,
          thickness: 0.3,
          height: 3.5,
          boundary: 'cantilever',
          E_GPa: 25,
          poisson: 0.2,
          stiffnessFactor: 1.0,
        },
        {
          id: 'W2',
          label: '中高牆 (H/Lw=1.4)',
          orientation: 'X',
          x: 8,
          y: 6.0,
          length: 2.5,
          thickness: 0.3,
          height: 3.5,
          boundary: 'cantilever',
          E_GPa: 25,
          poisson: 0.2,
          stiffnessFactor: 1.0,
        },
        {
          id: 'W3',
          label: '細長牆 (H/Lw=2.9)',
          orientation: 'X',
          x: 8,
          y: 1.0,
          length: 1.2,
          thickness: 0.3,
          height: 3.5,
          boundary: 'cantilever',
          E_GPa: 25,
          poisson: 0.2,
          stiffnessFactor: 1.0,
        },
        {
          id: 'WY1',
          label: '西向穩定牆',
          orientation: 'Y',
          x: 1.0,
          y: 6.0,
          length: 3.5,
          thickness: 0.25,
          height: 3.5,
          boundary: 'cantilever',
          E_GPa: 25,
          poisson: 0.2,
          stiffnessFactor: 1.0,
        },
        {
          id: 'WY2',
          label: '東向穩定牆',
          orientation: 'Y',
          x: 15.0,
          y: 6.0,
          length: 3.5,
          thickness: 0.25,
          height: 3.5,
          boundary: 'cantilever',
          E_GPa: 25,
          poisson: 0.2,
          stiffnessFactor: 1.0,
        },
      ],
    },
  },
];

const TF_TO_KN = 9.80665;

export function analyzeShearWallSystem(
  input: ShearWallSystemInput
): ShearWallSystemResult {
  const isTf = input.unitSystem === 'tf-m';
  const forceUnit = isTf ? 'tf' : 'kN';
  const momentUnit = isTf ? 'tf·m' : 'kN·m';
  const stiffnessUnit = isTf ? 'tf/m' : 'kN/m';
  const kappa = 1.2; // 矩形斷面剪力形狀係數

  const warnings: string[] = [];

  // 1. 計算各剪力牆斷面性質與側向勁度 Ki（含撓曲變形 + 剪力變形）
  const rawWalls = input.walls.map((w) => {
    const L = Math.max(0.2, w.length);
    const t = Math.max(0.08, w.thickness);
    const H = Math.max(0.5, w.height);
    const E_kNm2 = Math.max(1, w.E_GPa) * 1e6;
    const E = isTf ? E_kNm2 / TF_TO_KN : E_kNm2;
    const nu = Math.min(0.45, Math.max(0.05, w.poisson));
    const G = E / (2 * (1 + nu));
    const alpha = Math.min(1.5, Math.max(0.1, w.stiffnessFactor));

    const area = t * L;
    const inertia = (t * Math.pow(L, 3)) / 12;
    const aspectRatio = H / L;
    const wallBehavior: 'squat' | 'intermediate' | 'slender' =
      aspectRatio <= 1.5 ? 'squat' : aspectRatio <= 2.5 ? 'intermediate' : 'slender';

    const flexuralCoeff = w.boundary === 'fixed_fixed' ? 12 : 3;
    const flexuralFlexibility = Math.pow(H, 3) / (flexuralCoeff * E * inertia);
    const shearFlexibility = (kappa * H) / (G * area);
    const baseFlexibility = flexuralFlexibility + shearFlexibility;
    const totalFlexibility = baseFlexibility / alpha;
    const stiffnessK = totalFlexibility > 0 ? 1 / totalFlexibility : 0;
    const shearDeformationPct =
      baseFlexibility > 0 ? (shearFlexibility / baseFlexibility) * 100 : 0;

    return {
      ...w,
      length: L,
      thickness: t,
      height: H,
      area,
      inertia,
      aspectRatio,
      wallBehavior,
      flexuralFlexibility,
      shearFlexibility,
      totalFlexibility,
      shearDeformationPct,
      stiffnessK,
    };
  });

  // 2. 計算總勁度與剛心 CR (xR, yR)
  const xWalls = rawWalls.filter((w) => w.orientation === 'X');
  const yWalls = rawWalls.filter((w) => w.orientation === 'Y');

  const sumKx = xWalls.reduce((acc, w) => acc + w.stiffnessK, 0);
  const sumKy = yWalls.reduce((acc, w) => acc + w.stiffnessK, 0);

  if (xWalls.length === 0 && Math.abs(input.Vx) > 1e-6) {
    warnings.push('目前缺少 X 向剪力牆，無法有效抵抗 X 向側力 Vx。');
  }
  if (yWalls.length === 0 && Math.abs(input.Vy) > 1e-6) {
    warnings.push('目前缺少 Y 向剪力牆，無法有效抵抗 Y 向側力 Vy。');
  }

  const yR =
    sumKx > 1e-9
      ? xWalls.reduce((acc, w) => acc + w.stiffnessK * w.y, 0) / sumKx
      : input.loadY;
  const xR =
    sumKy > 1e-9
      ? yWalls.reduce((acc, w) => acc + w.stiffnessK * w.x, 0) / sumKy
      : input.loadX;

  // 3. 計算抗扭剛度 JR
  let JR = 0;
  for (const w of rawWalls) {
    const d = w.orientation === 'X' ? w.y - yR : w.x - xR;
    JR += w.stiffnessK * d * d;
  }

  if (JR < 1e-6) {
    warnings.push('剪力牆佈置缺乏抗扭力臂（JR ≈ 0），結構對扭轉不穩定，請增加正交或分散佈置之剪力牆。');
  }

  // 4. 偏心距與扭矩（逆時針 CCW 為正）
  const ex = input.loadX - xR;
  const ey = input.loadY - yR;
  // r × V = ex * Vy - ey * Vx
  const T_natural = ex * input.Vy - ey * input.Vx + input.T_ext;

  let T_accidental = 0;
  if (input.accidentalTorsion !== 'none') {
    const sign = input.accidentalTorsion === 'plus' ? 1 : -1;
    const eAccX = 0.05 * Math.max(0, input.planWidthX);
    const eAccY = 0.05 * Math.max(0, input.planDepthY);
    T_accidental = sign * (Math.abs(input.Vy) * eAccX + Math.abs(input.Vx) * eAccY);
  }
  const T_total = T_natural + T_accidental;

  // 5. 剛性樓板位移與轉角
  const uR = sumKx > 1e-9 ? input.Vx / sumKx : 0; // m
  const vR = sumKy > 1e-9 ? input.Vy / sumKy : 0; // m
  const thetaZ = JR > 1e-9 ? T_total / JR : 0; // rad (CCW+)

  // 6. 各牆分配剪力、傾倒彎矩、剪應力與側向變位
  let sumVxWalls = 0;
  let sumVyWalls = 0;
  let sumMomentCR = 0;
  let maxDriftRatio = 0;
  let maxShearAbs = -1;
  let maxShearWallId = '';

  const walls: ShearWallResultRow[] = rawWalls.map((w) => {
    const isX = w.orientation === 'X';
    const dirSumK = isX ? sumKx : sumKy;
    const dirV = isX ? input.Vx : input.Vy;
    const stiffnessSharePct = dirSumK > 1e-9 ? (w.stiffnessK / dirSumK) * 100 : 0;

    // 力臂 d_i：X 牆為 yi - yR，Y 牆為 xi - xR
    const leverArm = isX ? w.y - yR : w.x - xR;
    const torsionalContribution = w.stiffnessK * leverArm * leverArm;

    const vDirect = dirSumK > 1e-9 ? dirV * (w.stiffnessK / dirSumK) : 0;
    // CCW 轉角 θz > 0 時：
    // X 牆（位於 CR 上方 yi > yR）受 -X 位移 => vTorsion = -T_total * Ki * (yi - yR) / JR
    // Y 牆（位於 CR 右側 xi > xR）受 +Y 位移 => vTorsion = +T_total * Ki * (xi - xR) / JR
    const vTorsion =
      JR > 1e-9
        ? (isX ? -1 : 1) * T_total * ((w.stiffnessK * leverArm) / JR)
        : 0;
    const vTotal = vDirect + vTorsion;

    const loadSharePct =
      Math.abs(dirV) > 1e-9 ? (vTotal / dirV) * 100 : 0;

    // 平衡加總
    if (isX) {
      sumVxWalls += vTotal;
      sumMomentCR += -leverArm * vTotal;
    } else {
      sumVyWalls += vTotal;
      sumMomentCR += leverArm * vTotal;
    }

    const baseMoment =
      w.boundary === 'fixed_fixed'
        ? (Math.abs(vTotal) * w.height) / 2
        : Math.abs(vTotal) * w.height;

    const vKN = isTf ? Math.abs(vTotal) * TF_TO_KN : Math.abs(vTotal);
    const avgShearStressMPa = w.area > 0 ? vKN / (w.area * 1000) : 0;

    const deltaM = w.stiffnessK > 1e-9 ? vTotal / w.stiffnessK : 0;
    const driftMm = deltaM * 1000;
    const driftRatio = w.height > 0 ? Math.abs(deltaM) / w.height : 0;

    if (driftRatio > maxDriftRatio) maxDriftRatio = driftRatio;
    if (Math.abs(vTotal) > maxShearAbs) {
      maxShearAbs = Math.abs(vTotal);
      maxShearWallId = w.id;
    }

    return {
      id: w.id,
      label: w.label,
      orientation: w.orientation,
      x: w.x,
      y: w.y,
      length: w.length,
      thickness: w.thickness,
      height: w.height,
      boundary: w.boundary,
      area: w.area,
      inertia: w.inertia,
      aspectRatio: w.aspectRatio,
      wallBehavior: w.wallBehavior,
      flexuralFlexibility: w.flexuralFlexibility,
      shearFlexibility: w.shearFlexibility,
      totalFlexibility: w.totalFlexibility,
      shearDeformationPct: w.shearDeformationPct,
      stiffnessK: w.stiffnessK,
      stiffnessSharePct,
      leverArm,
      torsionalContribution,
      vDirect,
      vTorsion,
      vTotal,
      loadSharePct,
      baseMoment,
      avgShearStressMPa,
      driftMm,
      driftRatio,
    };
  });

  if (maxDriftRatio > 0.005) {
    warnings.push(
      `最大層間變位角達 ${(maxDriftRatio * 1000).toFixed(2)}‰（超過 5.0‰ 規範限值），建議增加牆長或牆厚。`
    );
  }

  const errVx = sumKx > 1e-9 ? Math.abs(sumVxWalls - input.Vx) : 0;
  const errVy = sumKy > 1e-9 ? Math.abs(sumVyWalls - input.Vy) : 0;
  const errT = JR > 1e-9 ? Math.abs(sumMomentCR - T_total) : 0;
  const tol = 1e-3 * Math.max(1, Math.abs(input.Vx) + Math.abs(input.Vy) + Math.abs(T_total));

  return {
    unitSystem: input.unitSystem,
    forceUnit,
    momentUnit,
    stiffnessUnit,
    walls,
    sumKx,
    sumKy,
    xR,
    yR,
    JR,
    ex,
    ey,
    T_natural,
    T_accidental,
    T_total,
    uR_mm: uR * 1000,
    vR_mm: vR * 1000,
    thetaZ_mrad: thetaZ * 1000,
    equilibrium: {
      sumVxWalls,
      sumVyWalls,
      sumMomentCR,
      errVx,
      errVy,
      errT,
      passed: errVx <= tol && errVy <= tol && errT <= tol,
    },
    maxDriftRatio,
    maxShearWallId,
    warnings,
  };
}

// ============================================================================
// Part B: 深樑受力分析 (Deep Beam: Timoshenko Shear + ACI 318 Strut-and-Tie)
// ============================================================================

export type DeepBeamLoadType = 'single_point' | 'two_point_sym' | 'udl';

export interface DeepBeamInput {
  unitSystem: UnitSystem;
  /** 支承中心距跨度 L (m) */
  spanL: number;
  /** 支承承壓板寬度 lb (m) */
  bearingWidth: number;
  /** 深樑總深 h (m) */
  depthH: number;
  /** 樑寬 bw (m) */
  widthB: number;
  /** 底部主筋重心保護層 cb (m) */
  bottomCover: number;
  /** 頂部節點壓桿重心距頂緣 ct (m) */
  topCover: number;
  /** 混凝土規定抗壓強度 f'c (MPa) */
  fcMPa: number;
  /** 鋼筋降伏強度 fy (MPa) */
  fyMPa: number;
  /** 柏松比 ν */
  poisson: number;
  /** 載重類型 */
  loadType: DeepBeamLoadType;
  /** 集中載重 P (kN 或 tf) — single_point 為單點、two_point_sym 為每點 */
  pointLoadP: number;
  /** 集中載重距左支承中心距離 a (m) */
  loadPosA: number;
  /** 均佈載重 w (kN/m 或 tf/m) — udl 模式使用 */
  udlW: number;
}

export interface DeepBeamDeflectionPoint {
  x: number;
  yBendingMm: number;
  yShearMm: number;
  yTotalMm: number;
}

export interface DeepBeamResult {
  unitSystem: UnitSystem;
  forceUnit: string;
  momentUnit: string;
  udlUnit: string;
  /** 淨跨 ln = L - lb (m) */
  clearSpanLn: number;
  /** 有效深度 d = h - cb (m) */
  effectiveDepthD: number;
  /** 跨深比 ln / h 與 L / h */
  clearSpanToDepthRatio: number;
  spanToDepthRatio: number;
  /** 規範深樑判定 (ACI 318 §9.9.1.1 / 台灣混凝土規範) */
  isDeepBeamBySpan: boolean;
  isDeepBeamByLoadPos: boolean;
  isDeepBeam: boolean;
  /** 材料性質 */
  Ec_MPa: number;
  G_MPa: number;
  areaM2: number;
  inertiaM4: number;
  /** 支承反力與最大內力 */
  RA: number;
  RB: number;
  Vmax: number;
  Mmax: number;
  /** Timoshenko vs Euler-Bernoulli 變位對比（於關鍵點） */
  criticalX: number;
  criticalLabel: string;
  deltaBendingMm: number;
  deltaShearMm: number;
  deltaTotalMm: number;
  shearDeflectionPct: number;
  timoshenkoAmplification: number;
  profile: DeepBeamDeflectionPoint[];
  /** Strut-and-Tie Model (STM 壓拉桿模式) */
  stm: {
    /** 內力臂 z (m) */
    leverArmZ: number;
    /** 淺樑線性內力臂參考 0.9d (m) */
    shallowLeverArm: number;
    /** 左/右壓桿水平投影 aL, aR (m) */
    aLeft: number;
    aRight: number;
    /** 左/右斜壓桿傾角 θL, θR (度) */
    thetaLeftDeg: number;
    thetaRightDeg: number;
    /** 最小壓桿傾角 (需 >= 25°) */
    minThetaDeg: number;
    angleOk: boolean;
    /** 左斜壓桿軸壓力 FsL (forceUnit) */
    FsLeft: number;
    /** 右斜壓桿軸壓力 FsR (forceUnit) */
    FsRight: number;
    /** 控制壓桿壓力 FsMax (forceUnit) */
    FsMax: number;
    /** 底部拉桿拉力 Ft (forceUnit) */
    Ft: number;
    /** 頂部水平壓桿壓力 Ftop (僅雙點載重顯著，單點時等於水平分力) */
    Ftop: number;
    /** 強度折減係數 φ (STM = 0.75) */
    phi: number;
    /** 所需主拉力鋼筋面積 As_req (cm²) */
    AsReqCm2: number;
    /** 建議 D25 (#8, 5.067 cm²) 支數 */
    suggestedD25Count: number;
    /** 壓桿有效寬度 ws (m) 與有效強度 fce_s (MPa) */
    strutWidthWs: number;
    fceStrutMPa: number;
    phiFnStrut: number;
    strutDCR: number;
    strutOk: boolean;
    /** CCT 支承節點承壓強度檢核 */
    fceNodeMPa: number;
    phiFnBearing: number;
    bearingDCR: number;
    bearingOk: boolean;
    /** ACI 318 §9.9.2.1 斷面剪力上限檢核 Vu <= φ * 0.83 * sqrt(f'c) * bw * d */
    phiVnMax: number;
    shearLimitDCR: number;
    shearLimitOk: boolean;
    /** 最小雙向腹筋檢核 (ρ >= 0.0025) */
    minWebSteelCm2PerM: number;
    maxWebSpacingMm: number;
  };
  warnings: string[];
}

export interface DeepBeamPreset {
  id: string;
  name: string;
  subtitle: string;
  input: Omit<DeepBeamInput, 'unitSystem'>;
}

export const DEEP_BEAM_PRESETS: DeepBeamPreset[] = [
  {
    id: 'transfer_two_point',
    name: '雙點載重轉換深樑（Transfer Girder）',
    subtitle: '跨度 6.0 m、樑深 2.4 m（ln/h=2.25），承受兩根上層柱傳遞集中力',
    input: {
      spanL: 6.0,
      bearingWidth: 0.6,
      depthH: 2.4,
      widthB: 0.5,
      bottomCover: 0.15,
      topCover: 0.15,
      fcMPa: 35,
      fyMPa: 420,
      poisson: 0.2,
      loadType: 'two_point_sym',
      pointLoadP: 1800,
      loadPosA: 1.8,
      udlW: 300,
    },
  },
  {
    id: 'single_asymmetric',
    name: '偏心單點集中載重深樑',
    subtitle: '跨度 4.8 m、樑深 2.0 m，柱位偏心作用，比較左右不等傾角斜壓桿',
    input: {
      spanL: 4.8,
      bearingWidth: 0.5,
      depthH: 2.0,
      widthB: 0.45,
      bottomCover: 0.12,
      topCover: 0.12,
      fcMPa: 28,
      fyMPa: 420,
      poisson: 0.2,
      loadType: 'single_point',
      pointLoadP: 2200,
      loadPosA: 1.6,
      udlW: 250,
    },
  },
  {
    id: 'udl_deep_wall_beam',
    name: '均佈載重牆式深樑（ln/h = 1.6）',
    subtitle: '極短跨深比深樑，剪力變形佔比顯著超過彎曲變形',
    input: {
      spanL: 4.0,
      bearingWidth: 0.4,
      depthH: 2.2,
      widthB: 0.4,
      bottomCover: 0.12,
      topCover: 0.12,
      fcMPa: 28,
      fyMPa: 420,
      poisson: 0.2,
      loadType: 'udl',
      pointLoadP: 1200,
      loadPosA: 1.5,
      udlW: 650,
    },
  },
];

export function analyzeDeepBeam(input: DeepBeamInput): DeepBeamResult {
  const isTf = input.unitSystem === 'tf-m';
  const forceUnit = isTf ? 'tf' : 'kN';
  const momentUnit = isTf ? 'tf·m' : 'kN·m';
  const udlUnit = isTf ? 'tf/m' : 'kN/m';
  const kappa = 1.2;

  const L = Math.max(0.8, input.spanL);
  const lb = Math.min(L * 0.35, Math.max(0.15, input.bearingWidth));
  const h = Math.max(0.3, input.depthH);
  const bw = Math.max(0.15, input.widthB);
  const cb = Math.min(h * 0.25, Math.max(0.05, input.bottomCover));
  const ct = Math.min(h * 0.25, Math.max(0.05, input.topCover));
  const fcMPa = Math.max(14, input.fcMPa);
  const fyMPa = Math.max(240, input.fyMPa);
  const nu = Math.min(0.4, Math.max(0.1, input.poisson));

  const clearSpanLn = Math.max(0.2, L - lb);
  const effectiveDepthD = Math.max(0.15, h - cb);
  const clearSpanToDepthRatio = clearSpanLn / h;
  const spanToDepthRatio = L / h;

  // ACI 318: Ec = 4700 * sqrt(f'c) MPa
  const Ec_MPa = 4700 * Math.sqrt(fcMPa);
  const G_MPa = Ec_MPa / (2 * (1 + nu));
  const Ec_kNm2 = Ec_MPa * 1000;
  const G_kNm2 = G_MPa * 1000;
  const Ec = isTf ? Ec_kNm2 / TF_TO_KN : Ec_kNm2;
  const G = isTf ? G_kNm2 / TF_TO_KN : G_kNm2;

  const areaM2 = bw * h;
  const inertiaM4 = (bw * Math.pow(h, 3)) / 12;

  // 限制載重作用位置 a 在合法區間內
  const safeA =
    input.loadType === 'two_point_sym'
      ? Math.min(L * 0.48, Math.max(lb * 0.55, input.loadPosA))
      : Math.min(L - lb * 0.55, Math.max(lb * 0.55, input.loadPosA));

  let RA = 0;
  let RB = 0;
  let Vmax = 0;
  let Mmax = 0;
  let criticalX = L / 2;
  let criticalLabel = '跨中 x = L/2';
  let deltaBendingM = 0;
  let deltaShearM = 0;

  let aLeft = safeA;
  let aRight = L - safeA;

  const P = Math.max(0, input.pointLoadP);
  const w = Math.max(0, input.udlW);

  if (input.loadType === 'single_point') {
    const a = safeA;
    const b = L - a;
    RA = (P * b) / L;
    RB = (P * a) / L;
    Vmax = Math.max(RA, RB);
    Mmax = (P * a * b) / L;
    criticalX = a;
    criticalLabel = `載重處 x = ${a.toFixed(2)} m`;
    deltaBendingM = (P * a * a * b * b) / (3 * Ec * inertiaM4 * L);
    deltaShearM = (kappa * P * a * b) / (G * areaM2 * L);
    aLeft = a;
    aRight = b;
  } else if (input.loadType === 'two_point_sym') {
    const a = safeA;
    RA = P;
    RB = P;
    Vmax = P;
    Mmax = P * a;
    criticalX = L / 2;
    criticalLabel = '跨中 x = L/2';
    deltaBendingM = (P * a * (3 * L * L - 4 * a * a)) / (24 * Ec * inertiaM4);
    deltaShearM = (kappa * P * a) / (G * areaM2);
    aLeft = a;
    aRight = a;
  } else {
    RA = (w * L) / 2;
    RB = (w * L) / 2;
    Vmax = RA;
    Mmax = (w * L * L) / 8;
    criticalX = L / 2;
    criticalLabel = '跨中 x = L/2';
    deltaBendingM = (5 * w * Math.pow(L, 4)) / (384 * Ec * inertiaM4);
    deltaShearM = (kappa * w * L * L) / (8 * G * areaM2);
    // 均佈載重等值雙拱壓拉桿：半跨合力 wL/2 作用於距支承 L/4 處
    aLeft = L / 4;
    aRight = L / 4;
  }

  // 規範深樑判定 (ACI 318-19 §9.9.1.1)
  const isDeepBeamBySpan = clearSpanToDepthRatio <= 4.0;
  const minClearShearSpan = Math.max(0, Math.min(aLeft, aRight) - lb / 2);
  const isDeepBeamByLoadPos =
    input.loadType !== 'udl' && minClearShearSpan <= 2.0 * h;
  const isDeepBeam = isDeepBeamBySpan || isDeepBeamByLoadPos;

  // 繪製全跨變形曲線（Euler-Bernoulli vs Timoshenko）
  const N_PTS = 40;
  const profile: DeepBeamDeflectionPoint[] = [];
  for (let i = 0; i <= N_PTS; i++) {
    const x = (L * i) / N_PTS;
    let yb = 0;
    let ys = 0;

    if (input.loadType === 'single_point') {
      const a = safeA;
      const b = L - a;
      if (x <= a) {
        yb = (P * b * x * (L * L - b * b - x * x)) / (6 * Ec * inertiaM4 * L);
        ys = (kappa * RA * x) / (G * areaM2);
      } else {
        const xr = L - x;
        yb = (P * a * xr * (L * L - a * a - xr * xr)) / (6 * Ec * inertiaM4 * L);
        ys = (kappa * RB * xr) / (G * areaM2);
      }
    } else if (input.loadType === 'two_point_sym') {
      const a = safeA;
      if (x <= a) {
        yb = (P * x * (3 * L * a - 3 * a * a - x * x)) / (6 * Ec * inertiaM4);
        ys = (kappa * P * x) / (G * areaM2);
      } else if (x <= L - a) {
        yb = (P * a * (3 * L * x - 3 * x * x - a * a)) / (6 * Ec * inertiaM4);
        ys = (kappa * P * a) / (G * areaM2);
      } else {
        const xr = L - x;
        yb = (P * xr * (3 * L * a - 3 * a * a - xr * xr)) / (6 * Ec * inertiaM4);
        ys = (kappa * P * xr) / (G * areaM2);
      }
    } else {
      yb = (w * x * (Math.pow(L, 3) - 2 * L * x * x + Math.pow(x, 3))) / (24 * Ec * inertiaM4);
      // ∫_0^x (wL/2 - wξ) dξ = w/2 * x * (L - x)
      ys = (kappa * w * x * (L - x)) / (2 * G * areaM2);
    }

    profile.push({
      x,
      yBendingMm: yb * 1000,
      yShearMm: ys * 1000,
      yTotalMm: (yb + ys) * 1000,
    });
  }

  const deltaBendingMm = deltaBendingM * 1000;
  const deltaShearMm = deltaShearM * 1000;
  const deltaTotalMm = deltaBendingMm + deltaShearMm;
  const shearDeflectionPct =
    deltaTotalMm > 1e-9 ? (deltaShearMm / deltaTotalMm) * 100 : 0;
  const timoshenkoAmplification =
    deltaBendingMm > 1e-9 ? deltaTotalMm / deltaBendingMm : 1;

  // Strut-and-Tie Model (STM) 壓拉桿模式計算
  const geomLeverArm = Math.max(0.15, h - cb - ct);
  const shallowLeverArm = 0.9 * effectiveDepthD;
  // CEB-FIP / 規範深樑非線性內力臂上限修正（當 L/h <= 2 時考慮拱效應內力臂縮減）
  let codeLeverArm = geomLeverArm;
  if (spanToDepthRatio < 1.0) {
    codeLeverArm = Math.min(geomLeverArm, 0.6 * L);
  } else if (spanToDepthRatio <= 2.0) {
    codeLeverArm = Math.min(geomLeverArm, 0.2 * (L + 2 * h));
  }
  const leverArmZ = Math.max(0.15, codeLeverArm);

  const thetaLeftRad = Math.atan2(leverArmZ, aLeft);
  const thetaRightRad = Math.atan2(leverArmZ, aRight);
  const thetaLeftDeg = (thetaLeftRad * 180) / Math.PI;
  const thetaRightDeg = (thetaRightRad * 180) / Math.PI;
  const minThetaDeg = Math.min(thetaLeftDeg, thetaRightDeg);
  const angleOk = minThetaDeg >= 25.0;

  const FsLeft = Math.sin(thetaLeftRad) > 1e-6 ? RA / Math.sin(thetaLeftRad) : 0;
  const FsRight = Math.sin(thetaRightRad) > 1e-6 ? RB / Math.sin(thetaRightRad) : 0;
  const FsMax = Math.max(FsLeft, FsRight);
  const Ft = Math.max(
    Math.tan(thetaLeftRad) > 1e-6 ? RA / Math.tan(thetaLeftRad) : 0,
    Math.tan(thetaRightRad) > 1e-6 ? RB / Math.tan(thetaRightRad) : 0
  );
  const Ftop = Ft;

  const phi = 0.75; // ACI 318-19 Table 21.2.1 壓拉桿強度折減係數
  const Ft_kN = isTf ? Ft * TF_TO_KN : Ft;
  // As = Ft(N) / (phi * fy(MPa)) = (Ft_kN * 1000) / (phi * fyMPa) mm² -> /100 cm²
  const AsReqCm2 = (Ft_kN * 10) / (phi * fyMPa);
  const D25_AREA_CM2 = 5.067;
  const suggestedD25Count = Math.max(2, Math.ceil(AsReqCm2 / D25_AREA_CM2));

  // 控制側壓桿有效寬度 ws = wt * cos(θ) + lb * sin(θ)，wt = 2 * cb
  const govThetaRad = FsLeft >= FsRight ? thetaLeftRad : thetaRightRad;
  const wt = 2 * cb;
  const strutWidthWs = wt * Math.cos(govThetaRad) + lb * Math.sin(govThetaRad);

  // 瓶狀斜壓桿（含最小雙向腹筋 βs = 0.75）
  const betaS = 0.75;
  const fceStrutMPa = 0.85 * betaS * fcMPa;
  const phiFnStrut_kN = phi * fceStrutMPa * 1000 * bw * strutWidthWs;
  const phiFnStrut = isTf ? phiFnStrut_kN / TF_TO_KN : phiFnStrut_kN;
  const strutDCR = phiFnStrut > 1e-9 ? FsMax / phiFnStrut : 0;
  const strutOk = strutDCR <= 1.0;

  // CCT 支承節點承壓強度（βn = 0.80）
  const betaN = 0.8;
  const fceNodeMPa = 0.85 * betaN * fcMPa;
  const phiFnBearing_kN = phi * fceNodeMPa * 1000 * bw * lb;
  const phiFnBearing = isTf ? phiFnBearing_kN / TF_TO_KN : phiFnBearing_kN;
  const bearingDCR = phiFnBearing > 1e-9 ? Vmax / phiFnBearing : 0;
  const bearingOk = bearingDCR <= 1.0;

  // ACI 318 §9.9.2.1 斷面剪力上限：Vu <= φ * 0.83 * sqrt(f'c) * bw * d
  const phiVnMax_kN = phi * 0.83 * Math.sqrt(fcMPa) * 1000 * bw * effectiveDepthD;
  const phiVnMax = isTf ? phiVnMax_kN / TF_TO_KN : phiVnMax_kN;
  const shearLimitDCR = phiVnMax > 1e-9 ? Vmax / phiVnMax : 0;
  const shearLimitOk = shearLimitDCR <= 1.0;

  // ACI 318 §9.9.3.1 最小分佈腹筋 ρ >= 0.0025，間距 <= min(d/5, 300mm)
  const minWebSteelCm2PerM = 0.0025 * (bw * 100) * 100; // cm²/m
  const maxWebSpacingMm = Math.min(300, Math.floor((effectiveDepthD * 1000) / 5));

  const warnings: string[] = [];
  if (!isDeepBeam) {
    warnings.push(
      `目前跨深比 ln/h = ${clearSpanToDepthRatio.toFixed(2)} > 4.0 且載重未落於支承 2h 內，屬一般淺樑範疇，仍提供 Timoshenko 與壓拉桿對照供參考。`
    );
  }
  if (!angleOk) {
    warnings.push(
      `最小斜壓桿傾角 θ = ${minThetaDeg.toFixed(1)}° < 25°（違反 ACI 318 §23.2.7 限值），建議增加樑深或改採多格桁架模型。`
    );
  }
  if (!strutOk) {
    warnings.push(
      `斜壓桿承壓需求比 DCR = ${strutDCR.toFixed(2)} > 1.0，建議增加樑寬 bw、支承承壓寬度 lb 或混凝土強度 f'c。`
    );
  }
  if (!bearingOk) {
    warnings.push(
      `CCT 支承節點承壓不足（DCR = ${bearingDCR.toFixed(2)} > 1.0），請加大支承墊板寬度 lb 或樑寬 bw。`
    );
  }
  if (!shearLimitOk) {
    warnings.push(
      `設計剪力超過 ACI 318 §9.9.2.1 斷面剪力上限（DCR = ${shearLimitDCR.toFixed(2)} > 1.0），須加大斷面尺寸。`
    );
  }

  return {
    unitSystem: input.unitSystem,
    forceUnit,
    momentUnit,
    udlUnit,
    clearSpanLn,
    effectiveDepthD,
    clearSpanToDepthRatio,
    spanToDepthRatio,
    isDeepBeamBySpan,
    isDeepBeamByLoadPos,
    isDeepBeam,
    Ec_MPa,
    G_MPa,
    areaM2,
    inertiaM4,
    RA,
    RB,
    Vmax,
    Mmax,
    criticalX,
    criticalLabel,
    deltaBendingMm,
    deltaShearMm,
    deltaTotalMm,
    shearDeflectionPct,
    timoshenkoAmplification,
    profile,
    stm: {
      leverArmZ,
      shallowLeverArm,
      aLeft,
      aRight,
      thetaLeftDeg,
      thetaRightDeg,
      minThetaDeg,
      angleOk,
      FsLeft,
      FsRight,
      FsMax,
      Ft,
      Ftop,
      phi,
      AsReqCm2,
      suggestedD25Count,
      strutWidthWs,
      fceStrutMPa,
      phiFnStrut,
      strutDCR,
      strutOk,
      fceNodeMPa,
      phiFnBearing,
      bearingDCR,
      bearingOk,
      phiVnMax,
      shearLimitDCR,
      shearLimitOk,
      minWebSteelCm2PerM,
      maxWebSpacingMm,
    },
    warnings,
  };
}
