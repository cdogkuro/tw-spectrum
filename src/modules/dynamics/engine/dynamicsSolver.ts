import {
  SOIL_TYPES,
  calculateEmpiricalPeriod,
  calculateFu,
  calculateSaWithDamping,
  getB1,
  getBs,
  getFa,
  getFv,
  getImportanceFactor,
  getRaFactor,
  interpolateFaultCoefficient,
  lookupLocationData,
} from '../../seismic/engine/spectrumEngine';
import { computeColumnStoryStiffnessKNm } from '../data/dynamicsPresets';
import type {
  DynamicsAnalysisResult,
  DynamicsModeResult,
  DynamicsSpectrumCurvePoint,
  DynamicsStoryCombinedRow,
  ShearBuildingModel,
} from '../types/dynamics';

export const G_ACCEL = 9.80665; // m/s²

/**
 * Exact Cyclic Jacobi eigensolver for real symmetric N×N matrix A (N <= 12).
 * Returns eigenvalues sorted ascending and corresponding orthonormal eigenvectors (columns).
 */
function jacobiSymmetricEigen(A0: number[][]): {
  values: number[];
  vectors: number[][];
} {
  const n = A0.length;
  const A = A0.map((row) => [...row]);
  const V: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))
  );

  const maxSweeps = 120;
  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let maxOff = 0;
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = Math.abs(A[p][q]);
        if (apq > maxOff) maxOff = apq;
      }
    }
    if (maxOff < 1e-13) break;

    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = A[p][q];
        if (Math.abs(apq) < 1e-14) continue;
        const app = A[p][p];
        const aqq = A[q][q];
        const tau = (aqq - app) / (2 * apq);
        const t =
          tau >= 0
            ? 1 / (tau + Math.sqrt(1 + tau * tau))
            : -1 / (-tau + Math.sqrt(1 + tau * tau));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = t * c;

        A[p][p] = app - t * apq;
        A[q][q] = aqq + t * apq;
        A[p][q] = 0;
        A[q][p] = 0;

        for (let r = 0; r < n; r++) {
          if (r === p || r === q) continue;
          const arp = A[r][p];
          const arq = A[r][q];
          const nrp = c * arp - s * arq;
          const nrq = s * arp + c * arq;
          A[r][p] = nrp;
          A[p][r] = nrp;
          A[r][q] = nrq;
          A[q][r] = nrq;
        }

        for (let r = 0; r < n; r++) {
          const vrp = V[r][p];
          const vrq = V[r][q];
          V[r][p] = c * vrp - s * vrq;
          V[r][q] = s * vrp + c * vrq;
        }
      }
    }
  }

  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => A[a][a] - A[b][b]);
  const values = order.map((idx) => Math.max(0, A[idx][idx]));
  // vectors[modeIdx][rowIdx]
  const vectors = order.map((idx) => Array.from({ length: n }, (_, r) => V[r][idx]));
  return { values, vectors };
}

/**
 * Der Kiureghian (1981) CQC cross-modal correlation coefficient ρ_ij
 */
export function computeCqcRho(omegaI: number, omegaJ: number, dampingRatio: number): number {
  if (omegaI <= 0 || omegaJ <= 0) return 0;
  const r = omegaJ / omegaI;
  const xi = Math.max(0.005, Math.min(0.4, dampingRatio));
  const num = 8 * xi * xi * (1 + r) * Math.pow(r, 1.5);
  const den = Math.pow(1 - r * r, 2) + 4 * xi * xi * r * Math.pow(1 + r, 2);
  if (den <= 1e-15) return 1;
  return Math.max(0, Math.min(1, num / den));
}

function combineModalResponses(
  modalValues: number[],
  rhoMatrix: number[][]
): { srss: number; cqc: number; abs: number } {
  let sumSq = 0;
  let sumAbs = 0;
  let sumCqc = 0;
  const m = modalValues.length;
  for (let i = 0; i < m; i++) {
    const ri = modalValues[i];
    sumSq += ri * ri;
    sumAbs += Math.abs(ri);
    for (let j = 0; j < m; j++) {
      sumCqc += rhoMatrix[i][j] * ri * modalValues[j];
    }
  }
  return {
    srss: Math.sqrt(Math.max(0, sumSq)),
    cqc: Math.sqrt(Math.max(0, sumCqc)),
    abs: sumAbs,
  };
}

export function runDynamicsAnalysis(model: ShearBuildingModel): {
  result: DynamicsAnalysisResult | null;
  error: string | null;
} {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const warnings: string[] = [];

  const n = model.stories.length;
  if (n < 1 || n > 12) {
    return { result: null, error: '剪力屋架樓層數須介於 1 至 12 層之間。' };
  }

  // 1. Resolve story heights, weights, masses, and lateral stiffnesses
  const heights: number[] = [];
  const elevations: number[] = [];
  const weightsKN: number[] = [];
  const massesTon: number[] = [];
  const stiffnessesKNm: number[] = [];

  let cumH = 0;
  for (let i = 0; i < n; i++) {
    const s = model.stories[i];
    const h = Number(s.heightM);
    const w = Number(s.weightKN);
    const k =
      model.stiffnessInputMode === 'column'
        ? computeColumnStoryStiffnessKNm(
            s.columnCount,
            s.columnE_MPa,
            s.columnI_cm4,
            h,
            s.endCondition
          )
        : Number(s.stiffnessKNm);

    if (!Number.isFinite(h) || h <= 0) {
      return { result: null, error: `第 ${i + 1} 層層高須大於 0。` };
    }
    if (!Number.isFinite(w) || w <= 0) {
      return { result: null, error: `第 ${i + 1} 層重量須大於 0。` };
    }
    if (!Number.isFinite(k) || k <= 0) {
      return { result: null, error: `第 ${i + 1} 層側向勁度須大於 0。` };
    }

    cumH += h;
    heights.push(h);
    elevations.push(cumH);
    weightsKN.push(w);
    massesTon.push(w / G_ACCEL);
    stiffnessesKNm.push(k);
  }

  const totalHeightM = cumH;
  const totalWeightKN = weightsKN.reduce((acc, v) => acc + v, 0);
  const totalMassTon = massesTon.reduce((acc, v) => acc + v, 0);

  // 2. Assemble N×N Mass Matrix [M] and Tridiagonal Shear-Building Stiffness Matrix [K]
  const M: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? massesTon[i] : 0))
  );
  const K: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    const kBelow = stiffnessesKNm[i];
    const kAbove = i < n - 1 ? stiffnessesKNm[i + 1] : 0;
    K[i][i] = kBelow + kAbove;
    if (i < n - 1) {
      K[i][i + 1] = -kAbove;
      K[i + 1][i] = -kAbove;
    }
  }

  // 3. Transform to standard symmetric eigenproblem A = M^{-1/2} K M^{-1/2}
  const invSqrtM = massesTon.map((m) => 1 / Math.sqrt(m));
  const A: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => K[i][j] * invSqrtM[i] * invSqrtM[j])
  );

  const { values: omegaSqList, vectors: yVectors } = jacobiSymmetricEigen(A);

  // 4. Lookup Module 01 Taiwan Seismic Design Spectrum parameters (incl. near-fault & MCE)
  const cfg = model.spectrumConfig;
  const locData = lookupLocationData(cfg.city, cfg.district, cfg.village);
  const isTaipei = Boolean(locData && locData[0] === 'Taipei');
  const dampingPct = Math.max(2, Math.min(30, cfg.dampingPct || 5));
  const dampingRatio = dampingPct / 100;
  const Bs = getBs(dampingPct);
  const B1 = getB1(dampingPct);

  let baseSsD = Math.max(0.05, cfg.customSsD || 0.7);
  let baseS1D = Math.max(0.05, cfg.customS1D || 0.4);
  let baseSsM = Math.max(0.05, cfg.customSsM ?? 0.9);
  let baseS1M = Math.max(0.05, cfg.customS1M ?? 0.5);
  let soilLabel: string;

  let Sds = 0.7;
  let Sd1 = 0.4;
  let T0Original = 0.57;
  let Sms = 0.9;
  let Sm1 = 0.5;
  let T0MceOriginal = 0.56;

  // Base (non-near-fault) parameters for moderate earthquake V* (規範 §2.10 解說：中小度地震不含近斷層效應)
  let baseSds = Sds;
  let baseSd1 = Sd1;
  let baseT0Original = T0Original;

  const activeFaultInputs =
    !isTaipei && locData && typeof locData[0] === 'number' && cfg.nearFaultEnabled
      ? (cfg.faultSelections ?? []).filter(
          (f) => f.enabled && Number.isFinite(f.distanceKm) && f.distanceKm >= 0
        )
      : [];
  const nearFaultActive = activeFaultInputs.length > 0;
  const faultLocationKey = `${cfg.city}-${cfg.district}`;
  const activeFaultLabels: string[] = [];

  if (isTaipei && locData) {
    const zone = locData[1] as 1 | 2 | 3;
    Sds = 0.6;
    Sms = 0.8;
    T0Original = zone === 1 ? 1.6 : zone === 2 ? 1.3 : 1.05;
    T0MceOriginal = T0Original;
    Sd1 = Sds * T0Original;
    Sm1 = Sms * T0MceOriginal;
    baseSds = Sds;
    baseSd1 = Sd1;
    baseT0Original = T0Original;
    soilLabel = `臺北盆地第 ${zone} 分區`;
  } else {
    if (locData && typeof locData[0] === 'number') {
      baseSsD = locData[0];
      baseS1D = locData[1];
      baseSsM = locData[2];
      baseS1M = locData[3];
    }

    let ssD = baseSsD;
    let s1D = baseS1D;
    let ssM = baseSsM;
    let s1M = baseS1M;

    if (nearFaultActive) {
      for (const f of activeFaultInputs) {
        const fSSD =
          interpolateFaultCoefficient(f.distanceKm, f.faultName, 'SSD', faultLocationKey) ?? baseSsD;
        const fS1D =
          interpolateFaultCoefficient(f.distanceKm, f.faultName, 'S1D', faultLocationKey) ?? baseS1D;
        const fSSM =
          interpolateFaultCoefficient(f.distanceKm, f.faultName, 'SSM', faultLocationKey) ?? baseSsM;
        const fS1M =
          interpolateFaultCoefficient(f.distanceKm, f.faultName, 'S1M', faultLocationKey) ?? baseS1M;
        ssD = Math.max(ssD, fSSD);
        s1D = Math.max(s1D, fS1D);
        ssM = Math.max(ssM, fSSM);
        s1M = Math.max(s1M, fS1M);
        activeFaultLabels.push(`${f.faultName}(${f.distanceKm}km)`);
      }
    }

    const FaD = getFa(ssD, cfg.soilType).value;
    const FvD = getFv(s1D, cfg.soilType).value;
    Sds = ssD * FaD;
    Sd1 = s1D * FvD;
    T0Original = Sds > 1e-6 ? Sd1 / Sds : 0.6;

    const FaM = getFa(ssM, cfg.soilType).value;
    const FvM = getFv(s1M, cfg.soilType).value;
    Sms = ssM * FaM;
    Sm1 = s1M * FvM;
    T0MceOriginal = Sms > 1e-6 ? Sm1 / Sms : 0.6;

    const baseFaD = getFa(baseSsD, cfg.soilType).value;
    const baseFvD = getFv(baseS1D, cfg.soilType).value;
    baseSds = baseSsD * baseFaD;
    baseSd1 = baseS1D * baseFvD;
    baseT0Original = baseSds > 1e-6 ? baseSd1 / baseSds : 0.6;

    soilLabel = SOIL_TYPES[cfg.soilType];
  }

  const T0 = isTaipei
    ? (T0Original * Bs) / B1
    : Sds * B1 > 1e-6
      ? (Sd1 * Bs) / (Sds * B1)
      : T0Original;

  const T0Mce = isTaipei
    ? (T0MceOriginal * Bs) / B1
    : Sms * B1 > 1e-6
      ? (Sm1 * Bs) / (Sms * B1)
      : T0MceOriginal;

  const nearFaultSummary = nearFaultActive ? activeFaultLabels.join('、') : '未啟用';

  const locationLabel = !locData
    ? '自訂震區參數'
    : `${cfg.city}${cfg.district}${cfg.village ? `·${cfg.village}` : ''}`;

  const I = getImportanceFactor(cfg.buildingClass);
  const { R, Ra } = getRaFactor(cfg.structuralSystemId, isTaipei, Math.max(1.0, cfg.customR || 4.8));
  const alphaY = Math.max(1.0, cfg.alphaY || 1.5);

  const modifyRatio = (rawRatio: number) =>
    rawRatio <= 0.3
      ? rawRatio
      : rawRatio < 0.8
        ? 0.52 * rawRatio + 0.144
        : 0.7 * rawRatio;

  const evalSpectrumAtT = (T: number) => {
    const safeT = Math.max(0, T);
    const SaElasticG = calculateSaWithDamping(safeT, Sds, Sd1, T0Original, Bs, B1, isTaipei);
    const Fu = calculateFu(safeT, T0, Ra);
    const rawRatio = Fu > 1e-6 ? SaElasticG / Fu : SaElasticG;
    const modRatio = modifyRatio(rawRatio);
    const SaDesignG = (I / (1.4 * alphaY)) * modRatio;
    return { SaElasticG, Fu, SaDesignG };
  };

  /** 依規範 §2.10 計算三水準靜力設計總橫力（設計地震 V、中小度地震 V*、最大考量地震 VM） */
  const evalThreeLevelStaticAtT = (T: number) => {
    const safeT = Math.max(0, T);
    const saD = calculateSaWithDamping(safeT, Sds, Sd1, T0Original, Bs, B1, isTaipei);
    const baseSaD = nearFaultActive
      ? calculateSaWithDamping(safeT, baseSds, baseSd1, baseT0Original, Bs, B1, false)
      : saD;
    const saM = calculateSaWithDamping(safeT, Sms, Sm1, T0MceOriginal, Bs, B1, isTaipei);

    const fuDbe = calculateFu(safeT, T0, Ra);
    const fuMce = calculateFu(safeT, T0Mce, R);

    const sadFuM = modifyRatio(fuDbe > 1e-6 ? saD / fuDbe : saD);
    const baseSadFuM = modifyRatio(fuDbe > 1e-6 ? baseSaD / fuDbe : baseSaD);
    const samFumM = modifyRatio(fuMce > 1e-6 ? saM / fuMce : saM);

    const VdesignKN = (I / (1.4 * alphaY)) * sadFuM * totalWeightKN;
    const VstarKN =
      ((I * fuDbe) / ((isTaipei ? 3.5 : 4.2) * alphaY)) * baseSadFuM * totalWeightKN;
    const VmceKN = (I / (1.4 * alphaY)) * samFumM * totalWeightKN;

    return { VdesignKN, VstarKN, VmceKN };
  };

  // 5. Build Modal Results (for all N modes)
  const modes: DynamicsModeResult[] = [];
  let cumMassPct = 0;

  for (let mIdx = 0; mIdx < n; mIdx++) {
    const omegaSq = Math.max(1e-9, omegaSqList[mIdx]);
    const omega = Math.sqrt(omegaSq);
    const freqHz = omega / (2 * Math.PI);
    const periodSec = (2 * Math.PI) / omega;

    // Unit-mass normalized mode shape: phi = M^{-1/2} y
    const phiUnit = yVectors[mIdx].map((yv, i) => yv * invSqrtM[i]);

    // Consistent sign convention: top floor positive (or max-abs component positive)
    const topVal = phiUnit[n - 1];
    let sign = 1;
    if (Math.abs(topVal) > 1e-9) {
      sign = topVal >= 0 ? 1 : -1;
    } else {
      let maxAbsIdx = 0;
      for (let i = 1; i < n; i++) {
        if (Math.abs(phiUnit[i]) > Math.abs(phiUnit[maxAbsIdx])) maxAbsIdx = i;
      }
      sign = phiUnit[maxAbsIdx] >= 0 ? 1 : -1;
    }
    const phiUnitMass = phiUnit.map((v) => v * sign);

    const refTop = Math.abs(phiUnitMass[n - 1]) > 1e-9 ? phiUnitMass[n - 1] : 1;
    const phiTopOne = phiUnitMass.map((v) => v / refTop);
    const phi = cfg.normalizeMode === 'unit_mass' ? phiUnitMass : phiTopOne;

    // Generalized mass, generalized stiffness, excitation factor, participation factor
    let genM = 0;
    let L = 0;
    for (let i = 0; i < n; i++) {
      genM += massesTon[i] * phi[i] * phi[i];
      L += massesTon[i] * phi[i];
    }
    const genK = omegaSq * genM;
    const gamma = genM > 1e-12 ? L / genM : 0;
    const effMassTon = genM > 1e-12 ? (L * L) / genM : 0;
    const effMassPct = totalMassTon > 1e-12 ? (effMassTon / totalMassTon) * 100 : 0;
    cumMassPct += effMassPct;

    // Taiwan Response Spectrum evaluation at T_n
    const { SaElasticG, Fu, SaDesignG } = evalSpectrumAtT(periodSec);
    const SaDesignMs2 = SaDesignG * G_ACCEL; // m/s²
    const SdM = SaDesignMs2 / omegaSq; // m
    const SdMm = SdM * 1000;

    // Modal floor displacements, drifts, equivalent static lateral forces, story shears, moments
    const modalDispMm: number[] = [];
    const modalDriftRatio: number[] = [];
    const modalForceKN: number[] = [];

    for (let i = 0; i < n; i++) {
      const uiM = gamma * phi[i] * SdM;
      const uPrevM = i === 0 ? 0 : gamma * phi[i - 1] * SdM;
      modalDispMm.push(uiM * 1000);
      modalDriftRatio.push((uiM - uPrevM) / heights[i]);
      // Equivalent static lateral force: f_{i,n} = Γ_n m_i φ_{i,n} Sa_design * g (kN)
      modalForceKN.push(gamma * massesTon[i] * phi[i] * SaDesignMs2);
    }

    const modalShearKN = Array(n).fill(0);
    const modalMomentKNm = Array(n).fill(0);
    for (let j = n - 1; j >= 0; j--) {
      modalShearKN[j] = modalForceKN[j] + (j < n - 1 ? modalShearKN[j + 1] : 0);
      const zBase = j === 0 ? 0 : elevations[j - 1];
      let mom = 0;
      for (let r = j; r < n; r++) {
        mom += modalForceKN[r] * (elevations[r] - zBase);
      }
      modalMomentKNm[j] = mom;
    }

    modes.push({
      modeNumber: mIdx + 1,
      omega,
      omegaSq,
      freqHz,
      periodSec,
      phi,
      phiTopOne,
      phiUnitMass,
      generalizedMass: genM,
      generalizedStiffness: genK,
      modalExcitationL: L,
      participationFactor: gamma,
      effectiveMassTon: effMassTon,
      effectiveMassPct: effMassPct,
      cumEffectiveMassPct: cumMassPct,
      SaElasticG,
      Fu,
      SaDesignG,
      SdMm,
      modalDispMm,
      modalDriftRatio,
      modalForceKN,
      modalShearKN,
      modalMomentKNm,
      baseShearKN: modalShearKN[0] ?? 0,
    });
  }

  // 6. Orthogonality Verification Matrices [Φ]^T [M] [Φ] and [Φ]^T [K] [Φ]
  const orthogonalityM: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  const orthogonalityK: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  for (let a = 0; a < n; a++) {
    for (let b = 0; b < n; b++) {
      let mVal = 0;
      let kVal = 0;
      for (let i = 0; i < n; i++) {
        mVal += modes[a].phi[i] * massesTon[i] * modes[b].phi[i];
        let kPhiB = 0;
        for (let j = 0; j < n; j++) {
          kPhiB += K[i][j] * modes[b].phi[j];
        }
        kVal += modes[a].phi[i] * kPhiB;
      }
      orthogonalityM[a][b] = mVal;
      orthogonalityK[a][b] = kVal;
    }
  }

  // 7. CQC Correlation Matrix [ρ_ij]
  const cqcRhoMatrix: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => computeCqcRho(modes[i].omega, modes[j].omega, dampingRatio))
  );

  // 8. Select included modes for SRSS / CQC combination
  const includedModesCount = Math.max(1, Math.min(n, Math.round(cfg.includeModesCount || n)));
  const activeModes = modes.slice(0, includedModesCount);
  const activeRho = cqcRhoMatrix
    .slice(0, includedModesCount)
    .map((row) => row.slice(0, includedModesCount));
  const cumMassPctIncluded = activeModes[activeModes.length - 1]?.cumEffectiveMassPct ?? 0;
  const passes90PctRule = cumMassPctIncluded >= 90 - 1e-6;
  if (!passes90PctRule) {
    warnings.push(
      `目前納入前 ${includedModesCount} 階振態之累計有效模態質量比為 ${cumMassPctIncluded.toFixed(1)}%，尚未達台灣耐震規範 §3.5 要求之 90% 下限，建議增加納入振態數。`
    );
  }

  // 9. Module 01 Static Analysis Method (§2.10 三水準總橫力 V, V*, VM 與 §2.11 豎向分配，供 §3.3 標定)
  const Ta = calculateEmpiricalPeriod(totalHeightM, cfg.periodMethod);
  const T1 = modes[0]?.periodSec ?? Ta;
  const Tstatic = Math.min(T1, 1.4 * Ta);
  const { VdesignKN, VstarKN, VmceKN } = evalThreeLevelStaticAtT(Tstatic);
  const VstaticKN = Math.max(VdesignKN, VstarKN, VmceKN);

  let controllingStaticKey: 'V' | 'V_star' | 'Vm' = 'V';
  let controllingStaticLabel = '設計地震 V（公式 2-1）';
  if (VstaticKN === VstarKN && VstarKN > VdesignKN + 1e-6 && VstarKN >= VmceKN) {
    controllingStaticKey = 'V_star';
    controllingStaticLabel = isTaipei
      ? '中小度地震 V*（公式 2-13b）'
      : '中小度地震 V*（公式 2-13a）';
  } else if (VstaticKN === VmceKN && VmceKN > VdesignKN + 1e-6 && VmceKN > VstarKN) {
    controllingStaticKey = 'Vm';
    controllingStaticLabel = '最大考量地震 VM（公式 2-13c）';
  }

  // §2.15 層間變位角檢核基準：以結構實際基本週期 T1 計算，不受 1.4Ta 上限與最大考量地震 VM 限制，但不得小於中小度地震 V*
  const driftStaticAtT1 = evalThreeLevelStaticAtT(T1);
  const VdriftRefKN = Math.max(driftStaticAtT1.VdesignKN, driftStaticAtT1.VstarKN);

  // §2.11 Vertical distribution of static base shear V_d
  const Ft = Tstatic > 0.7 ? Math.min(0.07 * Tstatic * VstaticKN, 0.25 * VstaticKN) : 0;
  const sumWh = weightsKN.reduce((acc, w, i) => acc + w * elevations[i], 0);
  const forceStaticList = weightsKN.map((w, i) => {
    const base = sumWh > 1e-9 ? ((VstaticKN - Ft) * (w * elevations[i])) / sumWh : 0;
    return i === n - 1 ? base + Ft : base;
  });
  const shearStaticList = Array(n).fill(0);
  const momentStaticList = Array(n).fill(0);
  for (let j = n - 1; j >= 0; j--) {
    shearStaticList[j] = forceStaticList[j] + (j < n - 1 ? shearStaticList[j + 1] : 0);
    const zBase = j === 0 ? 0 : elevations[j - 1];
    let mom = 0;
    for (let r = j; r < n; r++) {
      mom += forceStaticList[r] * (elevations[r] - zBase);
    }
    momentStaticList[j] = mom;
  }

  // 10. Base shear combination & §3.3 總橫力之調整（規則性建築 ≥ 90% Vd、不規則性建築 ≥ 100% Vd）
  const baseShearCombo = combineModalResponses(
    activeModes.map((m) => m.baseShearKN),
    activeRho
  );
  const VdynSrssKN = baseShearCombo.srss;
  const VdynCqcKN = baseShearCombo.cqc;
  const VdynAbsKN = baseShearCombo.abs;

  const minDynamicRatio = cfg.isRegularBuilding ? 0.9 : 1.0;
  const minRequiredV = minDynamicRatio * VstaticKN;
  const scaleFactorCqc = VdynCqcKN > 1e-9 ? Math.max(1.0, minRequiredV / VdynCqcKN) : 1.0;
  const scaleFactorSrss = VdynSrssKN > 1e-9 ? Math.max(1.0, minRequiredV / VdynSrssKN) : 1.0;
  const VdynScaledCqcKN = VdynCqcKN * scaleFactorCqc;
  const VdynScaledSrssKN = VdynSrssKN * scaleFactorSrss;

  // §2.15 / §3.5 層間變位角檢核標定係數（不受 1.4Ta 上限與 VM 限制）
  const minRequiredDriftV = minDynamicRatio * VdriftRefKN;
  const driftScaleFactorCqc =
    VdynCqcKN > 1e-9 ? Math.max(1.0, minRequiredDriftV / VdynCqcKN) : 1.0;
  const driftScaleFactorSrss =
    VdynSrssKN > 1e-9 ? Math.max(1.0, minRequiredDriftV / VdynSrssKN) : 1.0;

  if (scaleFactorCqc > 1.001) {
    warnings.push(
      `依台灣耐震規範 §3.3，未標定 CQC 動力基底剪力小於 ${(minDynamicRatio * 100).toFixed(0)}% 靜力控制總橫力 V_d（由${controllingStaticLabel}控制），系統已自動套用內力放大標定係數 ${scaleFactorCqc.toFixed(3)}×。`
    );
  }
  if (controllingStaticKey !== 'V') {
    warnings.push(
      `依規範 §2.10 三水準靜力總橫力檢核，本案由「${controllingStaticLabel}」控制靜力基準 V_d（大於一般設計地震 V）。`
    );
  }

  // Check if any off-diagonal CQC correlation is notable (> 0.15)
  let maxOffRho = 0;
  for (let i = 0; i < includedModesCount; i++) {
    for (let j = i + 1; j < includedModesCount; j++) {
      if (cqcRhoMatrix[i][j] > maxOffRho) maxOffRho = cqcRhoMatrix[i][j];
    }
  }
  if (maxOffRho > 0.15) {
    warnings.push(
      `偵測到相鄰振態頻率接近（最大跨模態相關係數 ρ_ij = ${maxOffRho.toFixed(3)}），SRSS 忽略交互項會產生誤差，建議依規範 §3.5 採用 CQC 組合。`
    );
  }

  // 11. Combine Story-Level Responses
  const stories: DynamicsStoryCombinedRow[] = [];
  let maxDriftCqc = 0;
  let maxDriftSrss = 0;

  for (let i = 0; i < n; i++) {
    const dispC = combineModalResponses(
      activeModes.map((m) => m.modalDispMm[i]),
      activeRho
    );
    const driftC = combineModalResponses(
      activeModes.map((m) => m.modalDriftRatio[i]),
      activeRho
    );
    const forceC = combineModalResponses(
      activeModes.map((m) => m.modalForceKN[i]),
      activeRho
    );
    const shearC = combineModalResponses(
      activeModes.map((m) => m.modalShearKN[i]),
      activeRho
    );
    const momentC = combineModalResponses(
      activeModes.map((m) => m.modalMomentKNm[i]),
      activeRho
    );

    const scaledDriftCqc = driftC.cqc * scaleFactorCqc;
    const scaledDriftSrss = driftC.srss * scaleFactorSrss;
    const driftCheckCqc = driftC.cqc * driftScaleFactorCqc;
    const driftCheckSrss = driftC.srss * driftScaleFactorSrss;
    if (driftCheckCqc > maxDriftCqc) maxDriftCqc = driftCheckCqc;
    if (driftCheckSrss > maxDriftSrss) maxDriftSrss = driftCheckSrss;

    stories.push({
      storyIndex: i,
      label: model.stories[i].label,
      elevationM: elevations[i],
      heightM: heights[i],
      weightKN: weightsKN[i],
      massTon: massesTon[i],
      stiffnessKNm: stiffnessesKNm[i],
      dispSrssMm: dispC.srss,
      dispCqcMm: dispC.cqc,
      dispAbsMm: dispC.abs,
      driftSrss: driftC.srss,
      driftCqc: driftC.cqc,
      forceSrssKN: forceC.srss,
      forceCqcKN: forceC.cqc,
      forceStaticKN: forceStaticList[i],
      shearSrssKN: shearC.srss,
      shearCqcKN: shearC.cqc,
      shearAbsKN: shearC.abs,
      shearStaticKN: shearStaticList[i],
      momentSrssKNm: momentC.srss,
      momentCqcKNm: momentC.cqc,
      momentStaticKNm: momentStaticList[i],
      scaledShearCqcKN: shearC.cqc * scaleFactorCqc,
      scaledShearSrssKN: shearC.srss * scaleFactorSrss,
      scaledDispCqcMm: dispC.cqc * scaleFactorCqc,
      scaledDispSrssMm: dispC.srss * scaleFactorSrss,
      scaledDriftCqc,
      scaledDriftSrss,
      driftDispCqcMm: dispC.cqc * driftScaleFactorCqc,
      driftDispSrssMm: dispC.srss * driftScaleFactorSrss,
      driftCheckCqc,
      driftCheckSrss,
      driftOkCqc: driftCheckCqc <= 0.005,
      driftOkSrss: driftCheckSrss <= 0.005,
    });
  }

  // 12. Sample Taiwan Design Response Spectrum Curve (0 .. max(3.5, T1*1.6))
  const tMax = Math.max(3.5, Math.ceil((T1 * 1.6 + 0.3) * 2) / 2);
  const curve: DynamicsSpectrumCurvePoint[] = [];
  const sampleTs = new Set<number>([
    0,
    0.05,
    0.2 * T0,
    0.6 * T0,
    T0,
    1.5 * T0,
    2.5 * T0,
    Tstatic,
    ...modes.map((m) => m.periodSec),
  ]);
  for (let t = 0; t <= tMax + 1e-6; t += 0.05) {
    sampleTs.add(Number(t.toFixed(4)));
  }
  const sortedTs = Array.from(sampleTs)
    .filter((t) => t >= 0 && t <= tMax + 0.01)
    .sort((a, b) => a - b);
  for (const T of sortedTs) {
    const pt = evalSpectrumAtT(T);
    curve.push({
      T,
      SaElastic: pt.SaElasticG,
      SaDesign: pt.SaDesignG,
    });
  }

  const solveTimeMs =
    (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart;

  return {
    result: {
      storyCount: n,
      totalHeightM,
      totalWeightKN,
      totalMassTon,
      massMatrix: M,
      stiffnessMatrix: K,
      orthogonalityM,
      orthogonalityK,
      cqcRhoMatrix,
      modes,
      includedModesCount,
      cumMassPctIncluded,
      passes90PctRule,
      spectrum: {
        locationLabel,
        soilLabel,
        isTaipei,
        Sds,
        Sd1,
        T0,
        Sms,
        Sm1,
        T0Mce,
        nearFaultActive,
        nearFaultSummary,
        I,
        R,
        Ra,
        alphaY,
        dampingPct,
        Ta,
        Tstatic,
        VdesignKN,
        VstarKN,
        VmceKN,
        controllingStaticKey,
        controllingStaticLabel,
        VstaticKN,
        VdriftRefKN,
        VdynSrssKN,
        VdynCqcKN,
        VdynAbsKN,
        minDynamicRatio,
        scaleFactorCqc,
        scaleFactorSrss,
        driftScaleFactorCqc,
        driftScaleFactorSrss,
        VdynScaledCqcKN,
        VdynScaledSrssKN,
        curve,
      },
      stories,
      maxDriftCqc,
      maxDriftSrss,
      solveTimeMs,
      warnings,
    },
    error: null,
  };
}
