import type {
  BuriedPipeInput,
  BuriedPipeResult,
  MinCoverAnalysis,
  PipeCase1Result,
  PipeCase2Result,
  PipeCoverCurvePoint,
  PipeLiningType,
  PipeSharedStiffness,
} from '../types/pipe';

function clampPositive(val: number, min: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, val);
}

export function getAllowableDeflectionPct(
  liningType: PipeLiningType,
  customPct: number
): number {
  switch (liningType) {
    case 'flexible':
      return 5.0;
    case 'mortar_coated':
      return 3.0;
    case 'mortar_lined':
      return 2.0;
    case 'custom':
      return Math.min(10.0, Math.max(0.5, Number.isFinite(customPct) ? customPct : 3.0));
  }
}

export function computeSharedStiffness(input: BuriedPipeInput): PipeSharedStiffness {
  const diameterMm = clampPositive(input.diameterMm, 50, 1200);
  const thicknessMm = clampPositive(input.thicknessMm, 1, 12);
  const elasticModulusMpa = clampPositive(input.elasticModulusMpa, 1000, 206000);
  const yieldStrengthMpa = clampPositive(input.yieldStrengthMpa, 50, 245);
  const soilModulusMpa = clampPositive(input.soilReactionModulusMpa, 0.1, 14);
  const fsYield = clampPositive(input.fsYield, 1.0, 2.0);

  const diameterM = diameterMm / 1000;
  const thicknessM = thicknessMm / 1000;
  const elasticModulusKpa = elasticModulusMpa * 1000;
  const yieldStrengthKpa = yieldStrengthMpa * 1000;
  const soilModulusKpa = soilModulusMpa * 1000;

  // I = t^3 / 12 (m^4/m)
  const momentOfInertiaM4PerM = Math.pow(thicknessM, 3) / 12;
  const dOverT = diameterM / thicknessM;

  // EI / D^3 (kPa)
  const eiOverD3Kpa = (elasticModulusKpa * momentOfInertiaM4PerM) / Math.pow(diameterM, 3);
  const pipeStiffnessKpa = 8 * eiOverD3Kpa;
  const soilStiffnessKpa = 0.061 * soilModulusKpa;
  const totalStiffnessKpa = pipeStiffnessKpa + soilStiffnessKpa;

  const allowableDeflectionPct = getAllowableDeflectionPct(
    input.liningType,
    input.customAllowableDeflectionPct
  );
  const allowableDeflectionMm = (allowableDeflectionPct / 100) * diameterMm;
  const allowableStressKpa = yieldStrengthKpa / fsYield;
  const allowableStressMpa = allowableStressKpa / 1000;

  return {
    diameterM,
    thicknessM,
    elasticModulusKpa,
    yieldStrengthKpa,
    soilModulusKpa,
    momentOfInertiaM4PerM,
    dOverT,
    eiOverD3Kpa,
    pipeStiffnessKpa,
    soilStiffnessKpa,
    totalStiffnessKpa,
    allowableDeflectionPct,
    allowableDeflectionMm,
    allowableStressMpa,
    allowableStressKpa,
    peakingRisk: dOverT > 120,
  };
}

export function computeEffectiveCompactorForceKN(input: BuriedPipeInput): number {
  const staticKN = clampPositive(input.compactorStaticKN, 0, 60);
  if (input.compactorLoadMode === 'static') {
    return staticKN;
  }
  if (input.compactorLoadMode === 'centrifugal') {
    const centrifugalKN = clampPositive(input.compactorCentrifugalKN, 0, 30);
    return staticKN + centrifugalKN;
  }
  const impactFactor = clampPositive(input.compactorImpactFactor, 1.0, 1.5);
  return staticKN * impactFactor;
}

export function evaluateCase1AtCover(
  input: BuriedPipeInput,
  shared: PipeSharedStiffness,
  coverDepthM: number
): PipeCase1Result {
  const H1 = clampPositive(coverDepthM, 0.05, 0.5);
  const gamma = clampPositive(input.soilUnitWeightKNm3, 1, 19);
  const K = clampPositive(input.beddingConstantK, 0.05, 0.1);
  const DL1 = clampPositive(input.deflectionLag1, 0.5, 1.0);
  const B1 = clampPositive(input.compactorWidthM, 0.1, 2.0);
  const L1 = clampPositive(input.compactorLengthM, 0.1, 0.3);
  const alpha1 = clampPositive(input.stressSpreadAlpha1, 0.1, 1.15);
  const hw = Math.max(0, Number.isFinite(input.groundwaterHeightM) ? input.groundwaterHeightM : 0);
  const fsBuckling = clampPositive(input.fsBuckling, 1.0, 2.5);

  // 步驟 1-1：覆土靜載重
  const deadLoadKpa = gamma * H1;

  // 步驟 1-2：夯實機具活載重
  const effectiveForceKN = computeEffectiveCompactorForceKN(input);
  const spreadWidthM = B1 + alpha1 * H1;
  const spreadLengthM = L1 + alpha1 * H1;
  const spreadAreaM2 = spreadWidthM * spreadLengthM;
  const liveLoadKpa = effectiveForceKN / spreadAreaM2;
  const totalPressureKpa = deadLoadKpa + liveLoadKpa;

  // 步驟 1-3：修正愛荷華徑向變形率（短期載重 DL1）
  const deflectionRatio =
    (DL1 * K * deadLoadKpa + K * liveLoadKpa) / shared.totalStiffnessKpa;
  const deflectionPct = deflectionRatio * 100;
  const deflectionMm = deflectionRatio * shared.diameterM * 1000;
  const deflectionUtilization = deflectionPct / shared.allowableDeflectionPct;
  const deflectionPass = deflectionPct <= shared.allowableDeflectionPct;
  const constructionControlAdvisory =
    deflectionPass && deflectionPct > shared.allowableDeflectionPct * 0.7;

  // 步驟 1-4：管壁環向壓應力
  const hoopStressKpa = (totalPressureKpa * shared.diameterM) / (2 * shared.thicknessM);
  const hoopStressMpa = hoopStressKpa / 1000;
  const hoopStressUtilization = hoopStressKpa / shared.allowableStressKpa;
  const hoopStressPass = hoopStressKpa <= shared.allowableStressKpa;

  // 步驟 1-5：環向挫屈（AWWA M11）
  const effectiveHwM = Math.min(hw, H1);
  const buoyancyFactorRw = H1 > 0 ? 1 - 0.33 * (effectiveHwM / H1) : 1.0;
  const empiricalSupportBPrime = 1 / (1 + 4 * Math.exp(-0.213 * H1));
  const allowableBucklingKpa =
    (1 / fsBuckling) *
    Math.sqrt(
      32 *
        buoyancyFactorRw *
        empiricalSupportBPrime *
        shared.soilModulusKpa *
        shared.eiOverD3Kpa
    );
  const bucklingUtilization =
    allowableBucklingKpa > 0 ? totalPressureKpa / allowableBucklingKpa : 999;
  const bucklingPass = totalPressureKpa <= allowableBucklingKpa;

  return {
    coverDepthM: H1,
    effectiveForceKN,
    spreadWidthM,
    spreadLengthM,
    spreadAreaM2,
    deadLoadKpa,
    liveLoadKpa,
    totalPressureKpa,
    deflectionRatio,
    deflectionPct,
    deflectionMm,
    deflectionUtilization,
    deflectionPass,
    constructionControlAdvisory,
    hoopStressKpa,
    hoopStressMpa,
    hoopStressUtilization,
    hoopStressPass,
    effectiveHwM,
    buoyancyFactorRw,
    empiricalSupportBPrime,
    allowableBucklingKpa,
    bucklingUtilization,
    bucklingPass,
    overallPass: deflectionPass && hoopStressPass && bucklingPass,
  };
}

export function evaluateCase2AtCover(
  input: BuriedPipeInput,
  shared: PipeSharedStiffness,
  coverDepthM: number
): PipeCase2Result {
  const H2 = clampPositive(coverDepthM, 0.05, 1.5);
  const gamma = clampPositive(input.soilUnitWeightKNm3, 1, 19);
  const K = clampPositive(input.beddingConstantK, 0.05, 0.1);
  const DL2 = clampPositive(input.deflectionLag2, 1.0, 1.25);
  const Pw = clampPositive(input.wheelLoadKN, 0, 72.5);
  const b0 = clampPositive(input.tireWidthM, 0.05, 0.51);
  const l0 = clampPositive(input.tireLengthM, 0.05, 0.25);
  const Sw = clampPositive(input.wheelSpacingM, 0.2, 1.8);
  const lldf = clampPositive(input.lldf, 0.1, 1.15);
  const hw = Math.max(0, Number.isFinite(input.groundwaterHeightM) ? input.groundwaterHeightM : 0);
  const fsBuckling = clampPositive(input.fsBuckling, 1.0, 2.5);

  // 步驟 2-1：最終覆土靜載重
  const deadLoadKpa = gamma * H2;

  // 步驟 2-2：車輛活載重（AASHTO LRFD）
  const impactFactorIM = Math.max(0, 0.33 * (1 - 0.41 * H2));
  const impactFactorPct = impactFactorIM * 100;
  const spreadWidthM = b0 + lldf * H2;
  const spreadLengthM = l0 + lldf * H2;
  const isOverlapping = spreadWidthM > Sw;
  const effectiveTotalWidthM = isOverlapping ? Sw + spreadWidthM : spreadWidthM;
  const effectiveAxleFactor: 1 | 2 = isOverlapping ? 2 : 1;
  const effectiveAreaM2 = effectiveTotalWidthM * spreadLengthM;
  const liveLoadKpa = (effectiveAxleFactor * Pw * (1 + impactFactorIM)) / effectiveAreaM2;
  const totalPressureKpa = deadLoadKpa + liveLoadKpa;

  // 步驟 2-3：長期徑向變形率（DL2 僅乘於靜載重 Pd2，不乘於瞬時車輛活載重 PL2）
  const deflectionRatio =
    (DL2 * K * deadLoadKpa + K * liveLoadKpa) / shared.totalStiffnessKpa;
  const deflectionPct = deflectionRatio * 100;
  const deflectionMm = deflectionRatio * shared.diameterM * 1000;
  const deflectionUtilization = deflectionPct / shared.allowableDeflectionPct;
  const deflectionPass = deflectionPct <= shared.allowableDeflectionPct;

  // 步驟 2-4：管壁環向壓應力
  const hoopStressKpa = (totalPressureKpa * shared.diameterM) / (2 * shared.thicknessM);
  const hoopStressMpa = hoopStressKpa / 1000;
  const hoopStressUtilization = hoopStressKpa / shared.allowableStressKpa;
  const hoopStressPass = hoopStressKpa <= shared.allowableStressKpa;

  // 步驟 2-5：環向挫屈
  const effectiveHwM = Math.min(hw, H2);
  const buoyancyFactorRw = H2 > 0 ? 1 - 0.33 * (effectiveHwM / H2) : 1.0;
  const empiricalSupportBPrime = 1 / (1 + 4 * Math.exp(-0.213 * H2));
  const allowableBucklingKpa =
    (1 / fsBuckling) *
    Math.sqrt(
      32 *
        buoyancyFactorRw *
        empiricalSupportBPrime *
        shared.soilModulusKpa *
        shared.eiOverD3Kpa
    );
  const bucklingUtilization =
    allowableBucklingKpa > 0 ? totalPressureKpa / allowableBucklingKpa : 999;
  const bucklingPass = totalPressureKpa <= allowableBucklingKpa;

  return {
    coverDepthM: H2,
    deadLoadKpa,
    impactFactorIM,
    impactFactorPct,
    spreadWidthM,
    spreadLengthM,
    isOverlapping,
    effectiveTotalWidthM,
    effectiveAreaM2,
    effectiveAxleFactor,
    liveLoadKpa,
    totalPressureKpa,
    deflectionRatio,
    deflectionPct,
    deflectionMm,
    deflectionUtilization,
    deflectionPass,
    hoopStressKpa,
    hoopStressMpa,
    hoopStressUtilization,
    hoopStressPass,
    effectiveHwM,
    buoyancyFactorRw,
    empiricalSupportBPrime,
    allowableBucklingKpa,
    bucklingUtilization,
    bucklingPass,
    overallPass: deflectionPass && hoopStressPass && bucklingPass,
  };
}

function getDominantCheck(
  r: PipeCase1Result
): 'deflection' | 'stress' | 'buckling' {
  const maxU = Math.max(
    r.deflectionUtilization,
    r.hoopStressUtilization,
    r.bucklingUtilization
  );
  if (r.bucklingUtilization >= maxU) return 'buckling';
  if (r.hoopStressUtilization >= maxU) return 'stress';
  return 'deflection';
}

export function solveMinSafeCoverCase1(
  input: BuriedPipeInput,
  shared: PipeSharedStiffness
): MinCoverAnalysis {
  const searchedMaxM = 6.0;
  let minSafeCoverStep01M: number | null = null;
  let minSafeCoverPreciseM: number | null = null;
  let lastFailResult: PipeCase1Result | null = null;

  // 0.30 m 起以 0.05 m 細化反算
  for (let step = 6; step <= 120; step += 1) {
    const h = Number((step * 0.05).toFixed(2));
    const res = evaluateCase1AtCover(input, shared, h);
    if (res.overallPass) {
      minSafeCoverPreciseM = h;
      break;
    } else {
      lastFailResult = res;
    }
  }

  // 規範步驟 1-6：0.3 m 起以 0.1 m 遞增
  for (let step = 3; step <= 60; step += 1) {
    const h = Number((step * 0.1).toFixed(1));
    const res = evaluateCase1AtCover(input, shared, h);
    if (res.overallPass) {
      minSafeCoverStep01M = h;
      break;
    }
  }

  let controllingLimitState: MinCoverAnalysis['controllingLimitState'] = 'none';
  if (lastFailResult) {
    controllingLimitState = getDominantCheck(lastFailResult);
  } else if (minSafeCoverStep01M !== null) {
    const atMin = evaluateCase1AtCover(input, shared, minSafeCoverStep01M);
    controllingLimitState = getDominantCheck(atMin);
  }

  const currentCoverSufficient =
    minSafeCoverPreciseM !== null && input.coverDepth1M >= minSafeCoverPreciseM;

  return {
    found: minSafeCoverStep01M !== null,
    minSafeCoverStep01M,
    minSafeCoverPreciseM,
    controllingLimitState,
    currentCoverSufficient,
    searchedMaxM,
  };
}

export function generateCoverSensitivityCurve(
  input: BuriedPipeInput,
  shared: PipeSharedStiffness
): PipeCoverCurvePoint[] {
  const maxCover = Math.min(
    8.0,
    Math.max(4.0, Math.ceil(Math.max(input.coverDepth1M, input.coverDepth2M) + 0.8))
  );
  const points: PipeCoverCurvePoint[] = [];
  const totalSteps = Math.round((maxCover - 0.3) / 0.1);
  for (let i = 0; i <= totalSteps; i += 1) {
    const h = Number((0.3 + i * 0.1).toFixed(1));
    const c1 = evaluateCase1AtCover(input, shared, h);
    const c2 = evaluateCase2AtCover(input, shared, h);
    points.push({
      coverDepthM: h,
      case1DeflectionPct: c1.deflectionPct,
      case2DeflectionPct: c2.deflectionPct,
      case1TotalPressureKpa: c1.totalPressureKpa,
      case2TotalPressureKpa: c2.totalPressureKpa,
      case1AllowableBucklingKpa: c1.allowableBucklingKpa,
      case2AllowableBucklingKpa: c2.allowableBucklingKpa,
      case1HoopStressMpa: c1.hoopStressMpa,
      case2HoopStressMpa: c2.hoopStressMpa,
      case1Pass: c1.overallPass,
      case2Pass: c2.overallPass,
    });
  }
  return points;
}

export function runBuriedPipeAnalysis(input: BuriedPipeInput): BuriedPipeResult {
  const shared = computeSharedStiffness(input);
  const case1 = evaluateCase1AtCover(input, shared, input.coverDepth1M);
  const case2 = evaluateCase2AtCover(input, shared, input.coverDepth2M);
  const minCover = solveMinSafeCoverCase1(input, shared);
  const curvePoints = generateCoverSensitivityCurve(input, shared);

  const c1MaxU = Math.max(
    case1.deflectionUtilization,
    case1.hoopStressUtilization,
    case1.bucklingUtilization
  );
  const c2MaxU = Math.max(
    case2.deflectionUtilization,
    case2.hoopStressUtilization,
    case2.bucklingUtilization
  );

  const governingCase: 'case1' | 'case2' = c1MaxU >= c2MaxU ? 'case1' : 'case2';
  const maxUtilization = Math.max(c1MaxU, c2MaxU);
  const maxDeflectionPct = Math.max(case1.deflectionPct, case2.deflectionPct);
  const overallPass = case1.overallPass && case2.overallPass;

  const warnings: string[] = [];
  if (shared.peakingRisk) {
    warnings.push(
      `徑厚比 D/t = ${shared.dOverT.toFixed(1)} > 120：屬薄壁大口徑鋼管，管側分層夯實易產生向上隆起（Peaking），建議於管內設置臨時米字撐（Stulling）並全程監測管徑變化。`
    );
  }
  if (!case1.overallPass) {
    if (minCover.minSafeCoverStep01M !== null) {
      warnings.push(
        `工況一（臨時覆土 H1 = ${case1.coverDepthM.toFixed(2)} m）未通過結構檢核！建議至少填築至安全最小覆土 Hmin = ${minCover.minSafeCoverStep01M.toFixed(1)} m 以上再啟用本夯實機具，或改採小型蛙夯／靜壓模式。`
      );
    } else {
      warnings.push(
        `工況一在覆土 0.3~${minCover.searchedMaxM.toFixed(1)} m 範圍內均無法滿足檢核，請提高回填壓實度（提升 E'）、加厚管壁 t 或降低夯實機具重量。`
      );
    }
  } else if (case1.constructionControlAdvisory) {
    warnings.push(
      `工況一變形率 ${case1.deflectionPct.toFixed(2)}% 已超過允許值（${shared.allowableDeflectionPct.toFixed(1)}%）之 70%，實務施工建議控制在允許值之 50%~70% 以內以保留長期營運裕度。`
    );
  }
  if (!case2.overallPass) {
    warnings.push(
      `工況二（最終覆土 H2 = ${case2.coverDepthM.toFixed(2)} m）通車檢核未通過，請檢視管側回填反力模數 E'、增加最終覆土深度或設置混凝土保護套管／承載板。`
    );
  }
  if (input.groundwaterHeightM > 0) {
    warnings.push(
      `已計入管頂上方地下水位 hw = ${input.groundwaterHeightM.toFixed(2)} m 之浮力折減效應（Rw1 = ${case1.buoyancyFactorRw.toFixed(3)}, Rw2 = ${case2.buoyancyFactorRw.toFixed(3)}），降低環向挫屈抗力。`
    );
  }
  if (input.coverDepth1M > input.coverDepth2M) {
    warnings.push(
      `注意：施工臨時覆土 H1 (${input.coverDepth1M.toFixed(2)} m) 大於最終設計覆土 H2 (${input.coverDepth2M.toFixed(2)} m)，請確認輸入深度是否正確。`
    );
  }

  return {
    shared,
    case1,
    case2,
    minCover,
    curvePoints,
    overallPass,
    governingCase,
    maxDeflectionPct,
    maxUtilization,
    warnings,
  };
}
