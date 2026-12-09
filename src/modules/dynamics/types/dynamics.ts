import type { BuildingClass, PeriodMethod } from '../../seismic/types/spectrum';

export type DynamicsUnitSystem = 'kN-m' | 'tf-m';
export type StiffnessInputMode = 'direct' | 'column';
export type ModeNormalization = 'top_one' | 'unit_mass';
export type ModalComboMethod5 = 'CQC' | 'SRSS';
export type ColumnEndCondition = 'fixed-fixed' | 'fixed-pinned';

export interface StoryDynamicsInput {
  id: string;
  label: string;
  /** 層高 h_i (m) */
  heightM: number;
  /** 樓層地震重量 W_i (kN)，質量 m_i = W_i / g (ton = kN·s²/m) */
  weightKN: number;
  /** 樓層側向勁度 k_i (kN/m) */
  stiffnessKNm: number;
  /** 柱斷面計算模式參數（選用） */
  columnCount: number;
  columnE_MPa: number;
  columnI_cm4: number;
  endCondition: ColumnEndCondition;
}

export interface DynamicsSpectrumConfig {
  city: string;
  district: string;
  village: string;
  soilType: 1 | 2 | 3;
  customSsD: number;
  customS1D: number;
  buildingClass: BuildingClass;
  structuralSystemId: string;
  customR: number;
  alphaY: number;
  dampingPct: number;
  periodMethod: PeriodMethod;
  isRegularBuilding: boolean;
  includeModesCount: number;
  normalizeMode: ModeNormalization;
  combinationMethod: ModalComboMethod5;
}

export interface ShearBuildingModel {
  title: string;
  description?: string;
  unitSystem: DynamicsUnitSystem;
  stiffnessInputMode: StiffnessInputMode;
  stories: StoryDynamicsInput[];
  spectrumConfig: DynamicsSpectrumConfig;
  sourceLink?: {
    fromModule: '01' | '03' | 'preset';
    sourceName: string;
  };
}

export interface DynamicsModeResult {
  modeNumber: number;
  omega: number; // rad/s
  omegaSq: number; // (rad/s)^2
  freqHz: number; // Hz
  periodSec: number; // s
  /** 依使用者選擇正規化之振形向量（由 1F 至 RF） */
  phi: number[];
  /** 頂層歸一化振形 (phi_N = 1) */
  phiTopOne: number[];
  /** 質量正交歸一化振形 (phi^T M phi = 1) */
  phiUnitMass: number[];
  /** 廣義質量 M_n* = phi^T M phi (ton) */
  generalizedMass: number;
  /** 廣義勁度 K_n* = phi^T K phi (kN/m) */
  generalizedStiffness: number;
  /** 激振因子 L_n = phi^T M {1} (ton) */
  modalExcitationL: number;
  /** 振態參與係數 Γ_n = L_n / M_n* */
  participationFactor: number;
  /** 有效模態質量 M_n^eff = L_n^2 / M_n* (ton) */
  effectiveMassTon: number;
  /** 有效模態質量比 (%) */
  effectiveMassPct: number;
  /** 累計有效質量比 (%) */
  cumEffectiveMassPct: number;
  /** 台灣規範彈性譜加速度 SaD(T_n)（含阻尼修正, g） */
  SaElasticG: number;
  /** 結構系統地震力折減係數 Fu(T_n) */
  Fu: number;
  /** 設計譜加速度 Sa_design(T_n) = I*SaD / (1.4 * alphaY * Fu) (g) */
  SaDesignG: number;
  /** 譜位移 Sd(T_n) = Sa_design * g / omega^2 (mm) */
  SdMm: number;
  /** 該振態各層尖峰位移 u_{i,n} (mm, 未標定) */
  modalDispMm: number[];
  /** 該振態各層層間變位角 Δ_{i,n} / h_i */
  modalDriftRatio: number[];
  /** 該振態各層等值靜力 f_{i,n} (kN, 未標定) */
  modalForceKN: number[];
  /** 該振態各層層剪力 V_{j,n} (kN, 未標定) */
  modalShearKN: number[];
  /** 該振態各層傾倒力矩 M_{j,n} (kN·m, 未標定) */
  modalMomentKNm: number[];
  /** 該振態基底剪力 V_{b,n} (kN) */
  baseShearKN: number;
}

export interface DynamicsStoryCombinedRow {
  storyIndex: number;
  label: string;
  elevationM: number;
  heightM: number;
  weightKN: number;
  massTon: number;
  stiffnessKNm: number;
  /** 未標定模態組合位移 (mm) */
  dispSrssMm: number;
  dispCqcMm: number;
  dispAbsMm: number;
  /** 未標定模態組合層間變位角 */
  driftSrss: number;
  driftCqc: number;
  /** 未標定模態組合樓層水平地震力 (kN) */
  forceSrssKN: number;
  forceCqcKN: number;
  /** 01 號模組靜力分析法豎向分配地震力 F_x (kN) */
  forceStaticKN: number;
  /** 未標定模態組合層剪力 (kN) */
  shearSrssKN: number;
  shearCqcKN: number;
  shearAbsKN: number;
  /** 01 號模組靜力分析法層剪力 (kN) */
  shearStaticKN: number;
  /** 傾倒力矩 (kN·m) */
  momentSrssKNm: number;
  momentCqcKNm: number;
  momentStaticKNm: number;
  /** 經耐震規範 §3.6 標定後設計值 */
  scaledShearCqcKN: number;
  scaledShearSrssKN: number;
  scaledDispCqcMm: number;
  scaledDispSrssMm: number;
  scaledDriftCqc: number;
  scaledDriftSrss: number;
  driftOkCqc: boolean;
  driftOkSrss: boolean;
}

export interface DynamicsSpectrumCurvePoint {
  T: number;
  SaElastic: number;
  SaDesign: number;
}

export interface DynamicsAnalysisResult {
  storyCount: number;
  totalHeightM: number;
  totalWeightKN: number;
  totalMassTon: number;
  /** N×N 質量矩陣 [M] (ton = kN·s²/m) */
  massMatrix: number[][];
  /** N×N 剪力屋架勁度矩陣 [K] (kN/m) */
  stiffnessMatrix: number[][];
  /** 正交性檢核 [Φ]^T [M] [Φ] */
  orthogonalityM: number[][];
  /** 正交性檢核 [Φ]^T [K] [Φ] */
  orthogonalityK: number[][];
  /** Der Kiureghian CQC 模態相關係數矩陣 [ρ_ij] */
  cqcRhoMatrix: number[][];
  modes: DynamicsModeResult[];
  includedModesCount: number;
  cumMassPctIncluded: number;
  passes90PctRule: boolean;
  spectrum: {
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
    Ta: number;
    /** 01 號模組靜力分析法基底剪力 V_static (kN) */
    VstaticKN: number;
    /** 未標定 SRSS / CQC / ABSSUM 基底剪力 (kN) */
    VdynSrssKN: number;
    VdynCqcKN: number;
    VdynAbsKN: number;
    /** §3.6 下限比例 (0.8 或 0.9) */
    minDynamicRatio: number;
    scaleFactorCqc: number;
    scaleFactorSrss: number;
    VdynScaledCqcKN: number;
    VdynScaledSrssKN: number;
    curve: DynamicsSpectrumCurvePoint[];
  };
  stories: DynamicsStoryCombinedRow[];
  maxDriftCqc: number;
  maxDriftSrss: number;
  solveTimeMs: number;
  warnings: string[];
}

export interface SavedDynamicsRecord {
  id: string;
  name: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  model: ShearBuildingModel;
  summary: {
    storyCount: number;
    t1Sec: number;
    vCqcKN: number;
    locationLabel: string;
    unitSystem: DynamicsUnitSystem;
  };
}
