export type PipeLiningType = 'flexible' | 'mortar_coated' | 'mortar_lined' | 'custom';

export type CompactorLoadMode = 'vibratory' | 'static' | 'centrifugal';

export type SoilCompactionLevel = 'dumped' | 'slight' | 'moderate' | 'high';

export type PipeSubTab = 'analysis' | 'curves' | 'theory' | 'saved';

export interface BuriedPipeInput {
  projectName: string;

  // 共用鋼管幾何與材料
  diameterMm: number; // D (mm)
  thicknessMm: number; // t (mm)
  steelGradeId: string;
  elasticModulusMpa: number; // E (MPa), 1 MPa = 1000 kPa
  yieldStrengthMpa: number; // σy (MPa)
  liningType: PipeLiningType;
  customAllowableDeflectionPct: number; // %

  // 共用土壤、地下水與安全係數
  soilUnitWeightKNm3: number; // γ (kN/m³)
  soilReactionModulusMpa: number; // E' (MPa)
  beddingConstantK: number; // K (0.083 ~ 0.110)
  groundwaterHeightM: number; // hw (m), 管頂上方地下水位高度
  fsYield: number; // FSy (一般 2.0)
  fsBuckling: number; // FSb (一般 2.5)

  // 工況一：施工回填夯實階段
  coverDepth1M: number; // H1 (m)
  compactorPresetId: string;
  compactorLoadMode: CompactorLoadMode;
  compactorStaticKN: number; // F_static (kN)
  compactorImpactFactor: number; // If
  compactorCentrifugalKN: number; // 額定激振力 (kN)
  compactorWidthM: number; // B1 (m)
  compactorLengthM: number; // L1 (m)
  stressSpreadAlpha1: number; // α1 (1.0 ~ 1.15)
  deflectionLag1: number; // DL1 (短期 1.0)

  // 工況二：完工通車車輛經過階段
  coverDepth2M: number; // H2 (m)
  vehiclePresetId: string;
  wheelLoadKN: number; // Pw (kN) 單側雙輪組重
  tireWidthM: number; // b0 (m)
  tireLengthM: number; // l0 (m)
  wheelSpacingM: number; // Sw (m) 同軸左右輪中心距
  lldf: number; // LLDF (1.0 ~ 1.15)
  deflectionLag2: number; // DL2 (長期 1.0 ~ 1.5)
}

export interface PipeSharedStiffness {
  diameterM: number; // D (m)
  thicknessM: number; // t (m)
  elasticModulusKpa: number; // E (kPa)
  yieldStrengthKpa: number; // σy (kPa)
  soilModulusKpa: number; // E' (kPa)
  momentOfInertiaM4PerM: number; // I = t^3 / 12 (m⁴/m)
  dOverT: number; // D / t
  eiOverD3Kpa: number; // EI / D^3 (kPa)
  pipeStiffnessKpa: number; // S_pipe = 8EI / D^3 (kPa)
  soilStiffnessKpa: number; // S_soil = 0.061 * E' (kPa)
  totalStiffnessKpa: number; // S_total = S_pipe + S_soil (kPa)
  allowableDeflectionPct: number; // [Δx/D] (%)
  allowableDeflectionMm: number; // [Δx] (mm)
  allowableStressMpa: number; // σy / FSy (MPa)
  allowableStressKpa: number; // σy / FSy (kPa)
  peakingRisk: boolean; // D/t > 120
}

export interface PipeCase1Result {
  coverDepthM: number; // H1
  effectiveForceKN: number; // F1
  spreadWidthM: number; // B1 + α1 * H1
  spreadLengthM: number; // L1 + α1 * H1
  spreadAreaM2: number;
  deadLoadKpa: number; // Pd1
  liveLoadKpa: number; // PL1
  totalPressureKpa: number; // P_total,1
  deflectionRatio: number; // Δx1 / D (decimal)
  deflectionPct: number; // Δx1 / D (%)
  deflectionMm: number; // Δx1 (mm)
  deflectionUtilization: number; // (Δx1/D) / [Δx/D]
  deflectionPass: boolean;
  constructionControlAdvisory: boolean; // > 70% of allowable during construction
  hoopStressKpa: number; // σ1 (kPa)
  hoopStressMpa: number; // σ1 (MPa)
  hoopStressUtilization: number;
  hoopStressPass: boolean;
  effectiveHwM: number; // min(hw, H1)
  buoyancyFactorRw: number; // Rw1
  empiricalSupportBPrime: number; // B'1
  allowableBucklingKpa: number; // qa1
  bucklingUtilization: number; // P_total,1 / qa1
  bucklingPass: boolean;
  overallPass: boolean;
}

export interface PipeCase2Result {
  coverDepthM: number; // H2
  deadLoadKpa: number; // Pd2
  impactFactorIM: number; // IM
  impactFactorPct: number; // IM (%)
  spreadWidthM: number; // b_spread
  spreadLengthM: number; // l_spread
  isOverlapping: boolean; // b_spread > Sw
  effectiveTotalWidthM: number; // b_spread or Sw + b_spread
  effectiveAreaM2: number;
  effectiveAxleFactor: 1 | 2; // 1 = 單側輪組, 2 = 雙側重疊
  liveLoadKpa: number; // PL2
  totalPressureKpa: number; // P_total,2
  deflectionRatio: number; // Δx2 / D (decimal)
  deflectionPct: number; // Δx2 / D (%)
  deflectionMm: number; // Δx2 (mm)
  deflectionUtilization: number;
  deflectionPass: boolean;
  hoopStressKpa: number; // σ2 (kPa)
  hoopStressMpa: number; // σ2 (MPa)
  hoopStressUtilization: number;
  hoopStressPass: boolean;
  effectiveHwM: number; // min(hw, H2)
  buoyancyFactorRw: number; // Rw2
  empiricalSupportBPrime: number; // B'2
  allowableBucklingKpa: number; // qa2
  bucklingUtilization: number;
  bucklingPass: boolean;
  overallPass: boolean;
}

export interface MinCoverAnalysis {
  found: boolean;
  minSafeCoverStep01M: number | null; // 0.3 m 起以 0.1 m 遞增（對應規範步驟 1-6）
  minSafeCoverPreciseM: number | null; // 0.05 m 細化反算
  controllingLimitState: 'deflection' | 'stress' | 'buckling' | 'none';
  currentCoverSufficient: boolean;
  searchedMaxM: number;
}

export interface PipeCoverCurvePoint {
  coverDepthM: number;
  case1DeflectionPct: number;
  case2DeflectionPct: number;
  case1TotalPressureKpa: number;
  case2TotalPressureKpa: number;
  case1AllowableBucklingKpa: number;
  case2AllowableBucklingKpa: number;
  case1HoopStressMpa: number;
  case2HoopStressMpa: number;
  case1Pass: boolean;
  case2Pass: boolean;
}

export interface BuriedPipeResult {
  shared: PipeSharedStiffness;
  case1: PipeCase1Result;
  case2: PipeCase2Result;
  minCover: MinCoverAnalysis;
  curvePoints: PipeCoverCurvePoint[];
  overallPass: boolean;
  governingCase: 'case1' | 'case2';
  maxDeflectionPct: number;
  maxUtilization: number;
  warnings: string[];
}

export interface SavedPipeRecord {
  id: string;
  name: string;
  savedAt: string;
  updatedAt: number;
  input: BuriedPipeInput;
  summary: {
    diameterMm: number;
    thicknessMm: number;
    coverDepth1M: number;
    coverDepth2M: number;
    case1DeflectionPct: number;
    case2DeflectionPct: number;
    allowableDeflectionPct: number;
    minSafeCoverM: number | null;
    overallPass: boolean;
  };
}
