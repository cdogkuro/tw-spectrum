import type {
  BuildingClass,
  FaultSelection,
  PeriodMethod,
} from '../../seismic/types/spectrum';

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

export type Restraint6 = [boolean, boolean, boolean, boolean, boolean, boolean];

export interface Node3D {
  id: string;
  /** 工程座標 X (m, 平面東西向) */
  x: number;
  /** 工程座標 Y (m, 平面南北向) */
  y: number;
  /** 工程座標 Z (m, 垂直高程，0 為地面基面) */
  z: number;
  /** 6 自由度支承束制 [Ux, Uy, Uz, Rx, Ry, Rz] */
  restraint: Restraint6;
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

export type DiaphragmType3D = 'rigid' | 'none';

export interface Diaphragm3D {
  id: string;
  label: string;
  /** 對應樓層高程 Z (m, 容許 ±0.15 m) */
  elevationM: number;
  /** 橫隔版類型：rigid（剛性橫隔版，耦合樓層平面內 Ux/Uy/Rz）或 none（無橫隔版 / 撓性樓板） */
  type: DiaphragmType3D;
  /** 可選：該樓層樓板面載重 (kN/m²) */
  slabLoadKNm2?: number;
}

export interface SeismicSpectrumConfig3D {
  city: string;
  district: string;
  village: string;
  soilType: 1 | 2 | 3;
  /** 自訂震區參數（當 city === '自訂' 時使用，對應模組 01） */
  customSsD?: number;
  customS1D?: number;
  customSsM?: number;
  customS1M?: number;
  /** 近斷層效應設定（對應模組 01 活動斷層多斷層包絡） */
  nearFaultEnabled?: boolean;
  faultSelections?: FaultSelection[];
  buildingClass: BuildingClass;
  structuralSystemId: string;
  /** 自訂韌性容量 R（當 structuralSystemId === 'custom' 時使用） */
  customR?: number;
  /** 經驗基本週期公式類型（對應模組 01 公式 2-7 / 2-8 / 2-9） */
  periodMethod?: PeriodMethod;
  /** 可選：靜力法週期覆寫 T (s)，空白代表自動採用 min(T1, 1.4 Ta) */
  customPeriod?: string;
  alphaY: number;
  /** 阻尼比 ξ (%, 預設 5%) */
  dampingRatioPct: number;
  modalCombination: ModalComboMethod;
  directionalCombo: DirectionalComboMethod;
  /** 台灣耐震規範 §3.3 動力基底剪力調整（規則 90% V / 不規則 100% V） */
  enableCodeBaseShearScaling: boolean;
  isIrregularBuilding: boolean;
  /** 欲提取之模態階數 */
  numModes: number;
  /** 樓板面載重（靜載＋活載質量，kN/m²），用於自動分攤至各層梁 */
  floorLoadKNm2: number;
  /** 是否計入梁柱桿件自重 */
  includeSelfWeight: boolean;
  /** 是否將節點向下集中載重 (Fz < 0) 自動轉為地震質量（比照 MIDAS Gen Loads to Masses） */
  convertNodalFzToMass?: boolean;
  /** 若由模組 01 同步而來，記錄來源名稱 */
  sourceLabel?: string;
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
  /** 各樓層橫隔版設定（省略時預設不啟用剛性橫隔版以相容舊模型） */
  diaphragms?: Diaphragm3D[];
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
  /** 該層是否啟用剛性橫隔版 */
  isRigidDiaphragm?: boolean;
  /** 該層質心座標 (m) */
  centerOfMassX?: number;
  centerOfMassY?: number;
  /** 反應譜組合樓層平面扭轉角 (mrad) */
  rotZ_mrad?: number;
  /** 設計反應譜層剪力 (已含 §3.3 標定, kN) */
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
  /** 實際啟用剛性橫隔版之樓層數 */
  activeRigidDiaphragms?: number;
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
    Sms: number;
    Sm1: number;
    T0Mce: number;
    faD: number | null;
    fvD: number | null;
    bs: number;
    b1: number;
    nearFaultActive: boolean;
    nearFaultSummary: string;
    I: number;
    R: number;
    Ra: number;
    alphaY: number;
    dampingPct: number;
    /** 經驗週期 Ta 與靜力分析法週期 T_static */
    Ta: number;
    TstaticUsed: number;
    /** 模組 01 §2.10 三水準靜力總橫力 (kN) */
    VdesignKN: number;
    VstarKN: number;
    VmceKN: number;
    controllingStaticKey: 'V' | 'V_star' | 'Vm';
    controllingStaticLabel: string;
    /** 靜力分析法控制設計基底剪力 V_static = max(V, V*, Vm) (kN) */
    VstaticKN: number;
    /** 模組 01 §2.16.1 層間變位角檢核地震力基準 V_drift (kN) */
    VdriftRefKN: number;
    /** 未標定 CQC/SRSS 動力基底剪力 (kN) */
    VdynRawX_KN: number;
    VdynRawY_KN: number;
    /** §3.3 最小下限比例 (規則 0.9 / 不規則 1.0) */
    minDynamicRatio: number;
    /** §3.3 調整放大係數 */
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
