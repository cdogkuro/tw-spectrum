export type PeriodMethod = 'steel' | 'concrete' | 'other';
export type PeriodSource = 'empirical' | 'max_14' | 'dynamic';
export type BuildingClass = '第一類' | '第二類' | '第三類' | '第四類';
export type SpectrumDisplayMode = 'all' | 'both' | 'dbe' | 'mce';

export interface FaultSelection {
  faultName: string;
  enabled: boolean;
  distanceKm: number;
}

export interface StoryInput {
  storyHeight: number; // m (層高)
  weight: number; // tf (該層重量 Wi)
}

export type SoilLayerType = 'cohesive_qu' | 'cohesive' | 'sandy' | 'measured';

export interface SoilLayerInput {
  id: string;
  type: SoilLayerType;
  thickness: string;
  value: string;
}

export interface SoilLayerResult {
  index: number;
  type: SoilLayerType;
  usedThickness: number;
  value: number;
  vsi: number;
  formulaLabel: string;
  warning?: string;
}

export interface Vs30Result {
  layers: SoilLayerResult[];
  totalInputThickness: number;
  usedThickness: number;
  truncatedAt30m: boolean;
  insufficientDepth: boolean;
  warnings: string[];
  sumDiOverVsi: number;
  vs30: number;
  soilClass: 1 | 2 | 3;
  soilName: string;
}

export interface StructuralSystemOption {
  id: string;
  category: string;
  label: string;
  R: number;
  heightLimit: number | null;
}

export interface SpectrumInput {
  // 工址震區與地盤
  city: string;
  district: string;
  village: string;
  soilType: 1 | 2 | 3;
  customSsD: number;
  customS1D: number;
  customSsM: number;
  customS1M: number;

  // 結構參數（完整對齊 Python 專案）
  buildingHeight: number;
  storyCount: number; // 地上樓層數 n（規範 2.11 / 2.15 節）
  customStories?: StoryInput[]; // 空陣列代表均勻分配層高與層重
  periodMethod: PeriodMethod;
  periodSource?: PeriodSource; // 選用之擬靜力分析週期：'empirical' (經驗基本週期 T)、'max_14' (1.4T 上限)、'dynamic' (動力週期，上限 1.4T)
  customPeriod: string; // 動力週期輸入值（秒）
  bypassPeriodCap?: boolean; // 供 §2.15 層間變位角檢核等特殊情境（不受 1.4T 上限限制）
  buildingClass: BuildingClass;
  alphaY: number;
  structuralSystemId: string;
  customR: number;
  weight: number; // tf

  // 阻尼修正
  dampingRatio: number; // %

  // 近斷層效應
  nearFaultEnabled: boolean;
  faultSelections: FaultSelection[];

  // 地下部分檢核參數（規範 2.12 節）
  basementDepth: number; // H (m)
  basementWeight: number; // Wb (tf)

  // 圖表顯示控制
  spectrumDisplay: SpectrumDisplayMode;
  showBaseSpectrum: boolean;
  showIndividualFaults: boolean;
  showEnvelope: boolean;
}

export interface BasementDepthRow {
  depthM: number;
  effectiveDepthM: number;
  depthFactor: number; // 1 - H_eff / 40
  kDesign: number; // K (公式 2-16)
  kModerate: number; // K* (中小度地震)
  kMce: number; // K_M (最大考量地震)
}

export interface BasementForceResult {
  depthM: number;
  effectiveDepthM: number;
  cappedAt20m: boolean;
  depthFactor: number;
  basementWeight: number;
  baseSdsUsed: number;
  moderateDivisor: number; // 4.2 or 3.5
  kDesign: number;
  kModerate: number;
  kMce: number;
  forceDesign: number; // Fb = K * Wb (tf)
  forceModerate: number; // Fb* = K* * Wb (tf)
  forceMce: number; // Fb,M = KM * Wb (tf)
  depthTable: BasementDepthRow[];
}

export interface DriftForceResult {
  divisor: number; // 4.2 (規範 2.16.1 節)
  formulaRef: string;
  vDrift: number; // tf = [(I * Fu) / 4.2] * (SaD / Fu)_m * W
  cDrift: number; // V_drift / W
  scaleRatioToVd: number; // V_drift / Vd
  allowableDriftAngle: number; // 0.005
  inelasticAmplification: number; // 1.4 * alpha_y * Ra
  separationMultiplier: number; // 0.6 * 1.4 * alpha_y * Ra
}

export interface VerticalForceResult {
  siteCategory: 'taipei' | 'near_fault' | 'general';
  siteCategoryLabel: string; // '臺北盆地工址' | '近斷層工址' | '一般工址'
  isNearFaultZone: boolean; // 是否屬近斷層區域（規範表列近斷層行政區或已啟用近斷層分析）
  ratio: number; // 0.5 (一般/台北盆地) or 2/3 (近斷層)
  ratioLabel: string; // '1/2' or '2/3'
  regionNote: string; // 工址區位判定
  formulaText: string; // 0.40 × SDS × I / (2 × αy) 或 0.80 × SDS × I / (3 × αy)
  substitutionText: string; // 代入數值算式
  columnUnitLengthCoeff: number; // 柱垂直地震力單位長度重量係數
}

export interface StoryForceRow {
  level: number; // 1 .. n (1 = 2F slab / top of 1F story, n = RF roof)
  floorLabel: string; // '2F', '3F', ..., 'RF'
  storyLabel: string; // '1F', '2F', ..., 'nF' (column story below diaphragm)
  storyHeight: number; // m (Δh_x)
  elevation: number; // m (h_x above base)
  weight: number; // tf (W_x)
  wh: number; // tf·m (W_x * h_x)
  whRatio: number; // W_x * h_x / Σ(W_i * h_i)
  fx: number; // tf (公式 2-18 分配橫力，不含 Ft)
  ft: number; // tf (頂層集中橫力，僅屋頂層 > 0)
  totalForce: number; // tf (Fx + Ft)
  storyShear: number; // tf (Vx = Σ_{i=x}^n F_i,total)
  storiesAbove: number; // n - x
  tau: number; // 表 2-8 傾倒力矩折減因子
  overturningMomentUnreduced: number; // tf·m (未折減 Σ F_i*(h_i - h_x))
  overturningMoment: number; // tf·m (公式 2-21 Mx = τ * Σ F_i*(h_i - h_x))
}

export interface VerticalDistributionResult {
  storyCount: number; // n
  isCustomStories: boolean;
  totalHeight: number; // h_n (m)
  totalWeight: number; // ΣW_i (tf)
  sumWh: number; // Σ(W_i * h_i) (tf·m)
  baseShear: number; // V_base = Vd (tf)
  baseShearCoeff: number; // V_base / W
  ft: number; // 頂層集中橫力 Ft (公式 2-17)
  ftApplied: boolean; // T > 0.7s
  ftCapped: boolean; // 0.07*T*V > 0.25*V
  ftFormulaNote: string;
  distributedForceTotal: number; // Vd - Ft (tf)
  baseTau: number; // 基面 x=0 對應之折減因子 τ(n)
  baseOverturningMomentUnreduced: number; // tf·m (τ=1.0)
  baseOverturningMoment: number; // tf·m (公式 2-21 基面 M0)
  baseOverturningMomentNoFt: number; // tf·m (規則性建築基礎不計 Ft 參考)
  effectiveForceHeight: number; // H_eff = M0_unreduced / V_base (m)
  effectiveForceHeightRatio: number; // H_eff / h_n
  stories: StoryForceRow[]; // 由下而上 level 1..n
}

export interface FaultSpectrumDetail {
  name: string;
  distanceKm: number;
  SSD: number;
  S1D: number;
  SSM: number;
  S1M: number;
  Sds: number;
  Sd1: number;
  T0: number;
  T0Damped: number;
  Sms: number;
  Sm1: number;
  T0Mce: number;
  T0MceDamped: number;
  saDValues: number[];
  saMValues: number[];
}

export interface SpectrumResult {
  isTaipei: boolean;
  taipeiSubzone: 1 | 2 | 3 | null;
  taipeiZoneLabel: string | null;
  locationLabel: string;
  city: string;
  district: string;
  village: string;
  soilType: 1 | 2 | 3;
  soilLabel: string;

  // 基準震區係數（未含近斷層）
  baseSsD: number;
  baseS1D: number;
  baseSsM: number;
  baseS1M: number;

  // 採用震區係數（若啟用近斷層則為包絡值）
  ssD: number;
  s1D: number;
  ssM: number;
  s1M: number;

  // 工址放大係數（台北盆地為 null）
  faD: number | null;
  fvD: number | null;
  faM: number | null;
  fvM: number | null;
  baseFaD: number | null;
  baseFvD: number | null;
  baseFaM: number | null;
  baseFvM: number | null;
  clampedWarning: string | null;

  // 阻尼修正係數（表 3-1）
  dampingRatio: number;
  bs: number;
  b1: number;

  // 設計地震參數 (DBE)
  Sds: number;
  Sd1: number;
  SdsDamped: number;
  T0: number;
  T0Damped: number;
  tsD: number; // 0.2 * T0Damped
  tlD: number; // 2.5 * T0Damped

  // 最大考量地震參數 (MCE)
  Sms: number;
  Sm1: number;
  SmsDamped: number;
  T0Mce: number;
  T0MceDamped: number;
  tsM: number;
  tlM: number;

  // 規範 2.10.1 節中小度地震公式 (2-16a)/(2-16b) 與 2.12 節地下室 K* 除數（採 DBE 譜計算，無獨立中小度反應譜）
  moderateDivisor: number; // 3.5 (台北盆地) or 4.2 (一般/近斷層)

  // 結構參數與週期
  buildingHeight: number;
  periodMethod: PeriodMethod;
  periodSource: PeriodSource;
  periodSourceLabel: string;
  empiricalPeriod: number;
  rawDynamicPeriod: number | null;
  usedPeriod: number;
  isCustomPeriod: boolean;
  customPeriodExceedsLimit: boolean;
  maxAllowedPeriod: number;

  buildingClass: BuildingClass;
  importanceFactor: number;
  alphaY: number;
  structuralSystemLabel: string;
  R: number;
  Ra: number;
  heightLimit: number | null;
  heightExceedsLimit: boolean;
  weight: number;

  // 結構週期對應之譜加速度（僅 DBE 與 MCE）
  saDStruct: number;
  baseSaDStruct: number;
  saMStruct: number;

  // 折減係數與修正比值
  fuDbe: number;
  fuMce: number;
  sadFuRatio: number;
  sadFuM: number;
  baseSadFuRatio: number;
  baseSadFuM: number;
  samFumRatio: number;
  samFumM: number;

  // 三種設計地震力 (tf) 與控制值
  V: number;
  VStar: number;
  Vm: number;
  Vd: number;
  controllingKey: 'V' | 'V_star' | 'Vm';
  controllingFormula: string;

  // 延伸規範章節：樓層豎向分配與傾倒力矩 (2.11 & 2.15)、地下部分 (2.12)、位移角 (2.16)、垂直地震力 (2.18)
  verticalDistribution: VerticalDistributionResult;
  basementForce: BasementForceResult;
  driftForce: DriftForceResult;
  verticalForce: VerticalForceResult;

  // 近斷層資訊
  nearFaultActive: boolean;
  faultDetails: FaultSpectrumDetail[];
  baseSds: number | null;
  baseSd1: number | null;
  baseT0: number | null;
  baseT0Damped: number | null;
  baseSms: number | null;
  baseSm1: number | null;
  baseT0Mce: number | null;
  baseT0MceDamped: number | null;

  // 反應譜曲線數據（僅 DBE 與 MCE）
  tMax: number;
  tValues: number[];
  saDValues: number[];
  saMValues: number[];
  baseSaDValues: number[] | null;
  baseSaMValues: number[] | null;
}

export interface SavedSpectrumRecord {
  id: string;
  name: string;
  notes: string;
  createdAt: number;
  updatedAt: number;
  input: SpectrumInput;
  soilLayers: SoilLayerInput[];
  summary: {
    locationLabel: string;
    soilLabel: string;
    Sds: number;
    Sd1: number;
    T0Damped: number;
    Sms: number;
    dampingRatio: number;
    usedPeriod: number;
    saDStruct: number;
    saMStruct: number;
    Vd: number;
    controllingKey: 'V' | 'V_star' | 'Vm';
    nearFaultActive: boolean;
  };
}
