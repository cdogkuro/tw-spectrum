import type { BuildingClass } from '../../seismic/types/spectrum';

export type UnitSystem3D = 'kN-m' | 'tf-m';

export type ElementRole3D = 'column' | 'beam' | 'brace';
export type SectionShape3D = 'rect' | 'i_beam' | 'box' | 'circle';
export type ModalComboMethod = 'CQC' | 'SRSS';
export type DirectionalComboMethod = '100_30' | 'SRSS_XY';

export interface Material3D {
  id: string;
  name: string;
  /** 彈性模數 E (GPa) */
  E_GPa: number;
  /** 柏松比 ν */
  poisson: number;
  /** 單位重 γ (kN/m³) */
  densityKNm3: number;
}

export interface Section3D {
  id: string;
  name: string;
  shape: SectionShape3D;
  /** 寬度 b (m) 或圓形直徑 D (m) */
  b: number;
  /** 深度 h (m) */
  h: number;
  /** 腹板/壁厚 tw (m, 適用 i_beam / box) */
  tw?: number;
  /** 翼板厚 tf (m, 適用 i_beam / box) */
  tf?: number;
}

export interface SectionProps3D {
  A: number;
  Iy: number;
  Iz: number;
  J: number;
}

export interface Node3D {
  id: string;
  /** 工程座標 X (m, 平面東西向) */
  x: number;
  /** 工程座標 Y (m, 平面南北向) */
  y: number;
  /** 工程座標 Z (m, 垂直高程，0 為地面基面) */
  z: number;
  /** 6 自由度支承束制 [Ux, Uy, Uz, Rx, Ry, Rz] */
  restraint: [boolean, boolean, boolean, boolean, boolean, boolean];
  /** 節點額外集中重量 (kN，自動轉為質量 m = W/g) */
  extraWeightKN?: number;
}

export interface Element3D {
  id: string;
  iNodeId: string;
  jNodeId: string;
  materialId: string;
  sectionId: string;
  role: ElementRole3D;
  /** 桿件繞局部 x 軸旋轉角 β (deg) */
  betaDeg?: number;
  /** 桿件均佈垂直重力載重 w_z (kN/m，正值代表向下 -Z) */
  udlGravityKNm?: number;
}

export interface NodalLoad3D {
  id: string;
  nodeId: string;
  /** 均以 kN / kN·m 內部儲存，介面依 unitSystem 換算顯示 */
  fx: number;
  fy: number;
  fz: number;
  mx: number;
  my: number;
  mz: number;
}

export interface SeismicSpectrumConfig3D {
  city: string;
  district: string;
  village: string;
  soilType: 1 | 2 | 3;
  buildingClass: BuildingClass;
  structuralSystemId: string;
  alphaY: number;
  /** 阻尼比 ξ (%, 預設 5%) */
  dampingRatioPct: number;
  modalCombination: ModalComboMethod;
  directionalCombo: DirectionalComboMethod;
  /** 台灣耐震規範 §3.6 動力基底剪力調整（規則 0.8V / 不規則 0.9V） */
  enableCodeBaseShearScaling: boolean;
  isIrregularBuilding: boolean;
  /** 欲提取之模態階數 */
  numModes: number;
  /** 樓板面載重（靜載＋活載質量，kN/m²），自動依柱跨分攤至各層節點 */
  floorLoadKNm2: number;
  /** 是否計入梁柱桿件自重 */
  includeSelfWeight: boolean;
}

export interface Model3D {
  title: string;
  description: string;
  unitSystem: UnitSystem3D;
  materials: Material3D[];
  sections: Section3D[];
  nodes: Node3D[];
  elements: Element3D[];
  nodalLoads: NodalLoad3D[];
  spectrumConfig: SeismicSpectrumConfig3D;
}

export interface NodeDisplacement3D {
  nodeId: string;
  ux: number; // m
  uy: number; // m
  uz: number; // m
  rx: number; // rad
  ry: number; // rad
  rz: number; // rad
  totalTransMm: number;
}

/** 桿件局部座標 12 桿端力（kN 與 kN·m） */
export interface ElementEndForces3D {
  elementId: string;
  role: ElementRole3D;
  iNodeId: string;
  jNodeId: string;
  length: number;
  /** 軸力 N (kN，拉力為正；在 RSA 中為正值包絡) */
  Ni: number;
  Nj: number;
  /** 局部 y 向剪力 Vy (kN) */
  Vyi: number;
  Vyj: number;
  /** 局部 z 向剪力 Vz (kN) */
  Vzi: number;
  Vzj: number;
  /** 扭矩 T (kN·m) */
  Ti: number;
  Tj: number;
  /** 繞局部 y 軸彎矩 My (kN·m) */
  Myi: number;
  Myj: number;
  /** 繞局部 z 軸彎矩 Mz (kN·m) */
  Mzi: number;
  Mzj: number;
  maxAxial: number;
  maxShear: number;
  maxMoment: number;
}

export interface ModalModeResult3D {
  modeNumber: number;
  omega: number; // rad/s
  freqHz: number;
  periodSec: number;
  /** 完整系統所有節點 6 DOF 振形向量（按 nodes 順序展開，長度 6*N） */
  fullShape: number[];
  /** 歸一化顯示用最大平移位移 */
  maxDisp: number;
  /** 模態參與因子 Γx, Γy, Γz */
  gammaX: number;
  gammaY: number;
  gammaZ: number;
  /** 有效模態質量 (ton = kN·s²/m) */
  effMassX: number;
  effMassY: number;
  effMassZ: number;
  /** 有效模態質量參與比 (%) */
  massRatioX: number;
  massRatioY: number;
  massRatioZ: number;
  /** 累計參與比 (%) */
  cumMassRatioX: number;
  cumMassRatioY: number;
  /** 振態主導行為 */
  dominantType: 'X 平移' | 'Y 平移' | '扭轉 / 耦合' | '垂直';
  /** 該振態對應之彈性與設計譜加速度 (g) */
  SaElasticG: number;
  SaDesignG: number;
  Fu: number;
  /** 該單一振態之基底剪力 (kN) */
  modalBaseShearX: number;
  modalBaseShearY: number;
}

export interface StoryResponseRow3D {
  levelIndex: number;
  label: string;
  elevationM: number;
  storyHeightM: number;
  storyWeightKN: number;
  /** 設計反應譜層剪力 (已含 §3.6 標定, kN) */
  shearX_KN: number;
  shearY_KN: number;
  /** 層平均側向位移 (mm) */
  dispX_mm: number;
  dispY_mm: number;
  /** 層間變位角 (Δ / h) */
  driftRatioX: number;
  driftRatioY: number;
  driftOkX: boolean;
  driftOkY: boolean;
}

export interface SpectrumCurvePoint3D {
  T: number;
  SaElastic: number;
  SaDesign: number;
}

export type LoadCaseKey3D = 'gravity' | 'rsa_x' | 'rsa_y' | 'combo_xy' | 'combo_yx';

export interface Fem3DAnalysisResult {
  totalNodes: number;
  totalElements: number;
  totalDofs: number;
  freeDofs: number;
  masterMassDofs: number;
  /** 結構總有效地震重量 W (kN) */
  totalSeismicWeightKN: number;
  /** 建築總高 H (m) */
  buildingHeightM: number;
  /** 模態分析結果 */
  modes: ModalModeResult3D[];
  totalCumMassRatioX: number;
  totalCumMassRatioY: number;
  passes90PctMassRule: boolean;
  /** 台灣耐震規範反應譜摘要 */
  spectrumSummary: {
    locationLabel: string;
    soilLabel: string;
    isTaipei: boolean;
    Sds: number;
    Sd1: number;
    T0: number;
    I: number;
    R: number;
    Ra: number;
    alphaY: number;
    dampingPct: number;
    /** 經驗週期 Ta 與靜力分析法週期 T_static */
    Ta: number;
    /** 靜力分析法設計基底剪力 V_static (kN) */
    VstaticKN: number;
    /** 未標定 CQC/SRSS 動力基底剪力 (kN) */
    VdynRawX_KN: number;
    VdynRawY_KN: number;
    /** §3.6 最小下限比例 (0.8 或 0.9) */
    minDynamicRatio: number;
    /** §3.6 調整放大係數 */
    scaleFactorX: number;
    scaleFactorY: number;
    /** 標定後設計動力基底剪力 (kN) */
    VdynScaledX_KN: number;
    VdynScaledY_KN: number;
    curve: SpectrumCurvePoint3D[];
  };
  /** 各載重工況節點位移 */
  displacements: Record<LoadCaseKey3D, Record<string, NodeDisplacement3D>>;
  /** 各載重工況桿端內力 */
  elementForces: Record<LoadCaseKey3D, ElementEndForces3D[]>;
  /** 各樓層剪力與層間變位角 */
  stories: StoryResponseRow3D[];
  /** 最大指標摘要 */
  maxDriftRatio: number;
  maxGravityDispMm: number;
  maxComboDispMm: number;
  maxElementMomentKNm: number;
  solveTimeMs: number;
  warnings: string[];
}

export interface SavedFem3DRecord {
  id: string;
  name: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  model: Model3D;
  summary: {
    nodeCount: number;
    elementCount: number;
    t1Sec: number;
    baseShearXKN: number;
    locationLabel: string;
    unitSystem: UnitSystem3D;
  };
}
