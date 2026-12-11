import type { BuildingClass, FaultSelection, PeriodMethod, SpectrumResult } from '../../seismic/types/spectrum';

export type DynamicsUnitSystem = 'kN-m' | 'tf-m';
export type StiffnessInputMode = 'direct' | 'column';
export type ModeNormalization = 'top_one' | 'unit_mass';
export type ModalComboMethod5 = 'CQC' | 'SRSS';
export type ColumnEndCondition = 'fixed-fixed' | 'fixed-pinned';
export type StaticPeriodMode = 'dynamic_t1' | 'module01';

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
  customSsM?: number;
  customS1M?: number;
  nearFaultEnabled?: boolean;
  faultSelections?: FaultSelection[];
  buildingClass: BuildingClass;
  structuralSystemId: string;
  customR: number;
  alphaY: number;
  dampingPct: number;
  periodMethod: PeriodMethod;
  /** 01 號模組自訂結構基本週期 T (s)，空白代表採用經驗週期 Ta */
  customPeriod?: string;
  /** 靜力基底剪力 V_d 採計週期來源：'module01' 完全沿用 01 號模組週期（Ta 或自訂 T），'dynamic_t1' 依 §3.3 採用 min(T1, 1.4Ta) */
  staticPeriodMode?: StaticPeriodMode;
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
  /** 依 01 號模組主控水準採計之彈性譜加速度（僅 DBE SaD 或 MCE SaM，含阻尼修正, g） */
  SaElasticG: number;
  /** 結構系統地震力折減係數（設計地震 Fu(Ra)、中小度地震 §2.10.1 消去計 1.0、最大考量地震 FuM(R)） */
  Fu: number;
  /** 對應主控水準之調整係數（設計地震 I/(1.4αyFu)、中小度地震 §2.10.1 I/(4.2αy) 或臺北盆地 I/(3.5αy)、最大考量地震 I/(1.4αyFuM)） */
  adjustmentFactor: number;
  /** 設計譜加速度 Sa_design(T_n) = adjustmentFactor × SaElasticG (g) */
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
  /** 經耐震規範 §3.3 內力標定後設計值 */
  scaledShearCqcKN: number;
  scaledShearSrssKN: number;
  scaledDispCqcMm: number;
  scaledDispSrssMm: number;
  scaledDriftCqc: number;
  scaledDriftSrss: number;
  /** 經耐震規範 §2.15 / §3.5 檢核用位移與層間變位角（不受 1.4Ta 上限與 VM 限制） */
  driftDispCqcMm: number;
  driftDispSrssMm: number;
  driftCheckCqc: number;
  driftCheckSrss: number;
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
    Sms: number;
    Sm1: number;
    T0Mce: number;
    nearFaultActive: boolean;
    nearFaultSummary: string;
    I: number;
    R: number;
    Ra: number;
    alphaY: number;
    dampingPct: number;
    Ta: number;
    /** 靜力分析採計週期（依 staticPeriodMode 為 01 模組週期或 min(T1, 1.4 Ta)） */
    Tstatic: number;
    staticPeriodMode: StaticPeriodMode;
    staticPeriodSourceLabel: string;
    /** 01 號模組三水準靜力總橫力 (kN)：設計地震 V、中小度地震 V*、最大考量地震 VM */
    VdesignKN: number;
    VstarKN: number;
    VmceKN: number;
    controllingStaticKey: 'V' | 'V_star' | 'Vm';
    controllingStaticLabel: string;
    /** 依 01 號模組主控地震水準採計之彈性反應譜名稱與參數（僅 DBE SaD 或 MCE SaM；V* 依 §2.10.1 採 DBE 譜） */
    activeSpectrumShortLabel: string;
    activeSpectrumSymbol: 'SaD' | 'SaM';
    activeFuSymbol: 'Fu' | '1.0' | 'FuM';
    activeAdjustmentFormulaLabel: string;
    activeSshort: number;
    activeS1: number;
    activeT0: number;
    /** 01 號模組靜力分析法控制設計總橫力 V_d = max(V, V*, VM) (kN) */
    VstaticKN: number;
    /** 規範 §2.15 層間變位角檢核用靜力基準 max(V(T1), V*(T1))，不受 1.4Ta 上限與 VM 限制 (kN) */
    VdriftRefKN: number;
    /** 未標定 SRSS / CQC / ABSSUM 基底剪力 (kN) */
    VdynSrssKN: number;
    VdynCqcKN: number;
    VdynAbsKN: number;
    /** §3.3 下限比例（規則性建築 0.9、不規則性建築 1.0） */
    minDynamicRatio: number;
    /** §3.3 內力標定係數 */
    scaleFactorCqc: number;
    scaleFactorSrss: number;
    /** §2.15 / §3.5 層間變位角檢核標定係數（不受 1.4Ta 上限與 VM 限制） */
    driftScaleFactorCqc: number;
    driftScaleFactorSrss: number;
    VdynScaledCqcKN: number;
    VdynScaledSrssKN: number;
    /** 01 號模組靜力計算完整中間參數明細（供完整計算書逐項詳列） */
    mod01Detail: SpectrumResult;
    /** §2.15 層間變位角檢核在 T1 處之 01 號模組完整結果明細 */
    driftMod01Detail: SpectrumResult;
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
