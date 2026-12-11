import {
  DEFAULT_SPECTRUM_INPUT,
  calculateEmpiricalPeriod,
  calculateFu,
  calculateSaWithDamping,
  calculateSpectrum,
} from '../../seismic/engine/spectrumEngine';
import type { SpectrumInput } from '../../seismic/types/spectrum';
import { computeColumnStoryStiffnessKNm } from '../data/dynamicsPresets';
import type {
  DynamicsAnalysisResult,
  DynamicsModeResult,
  DynamicsSpectrumCurvePoint,
  DynamicsStoryCombinedRow,
  ShearBuildingModel,
  StaticPeriodMode,
} from '../types/dynamics';

export const G_ACCEL = 9.80665; // m/s²
export const MAX_DYNAMICS_STORIES = 80; // 與 01 號模組最大樓層數（80 層）一致

/**
 * Exact Cyclic Jacobi eigensolver for real symmetric N×N matrix A (N <= 80).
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
    let maxDiag = 1;
    for (let p = 0; p < n; p++) {
      const appAbs = Math.abs(A[p][p]);
      if (appAbs > maxDiag) maxDiag = appAbs;
      for (let q = p + 1; q < n; q++) {
        const apq = Math.abs(A[p][q]);
        if (apq > maxOff) maxOff = apq;
      }
    }
    const tol = Math.max(1e-12, maxDiag * 1e-12);
    if (maxOff <= tol) break;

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
  if (n < 1 || n > MAX_DYNAMICS_STORIES) {
    return { result: null, error: `剪力屋架樓層數須介於 1 至 ${MAX_DYNAMICS_STORIES} 層之間。` };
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

  // 4. Directly invoke Module 01 Taiwan Seismic Design Spectrum Engine (100% consistent with Module 01)
  const cfg = model.spectrumConfig;
  const staticPeriodMode: StaticPeriodMode = cfg.staticPeriodMode ?? 'dynamic_t1';
  const totalWeightTf = totalWeightKN / G_ACCEL;

  // Fundamental period T1 from the shear-building eigenproblem (needed when staticPeriodMode === 'dynamic_t1')
  const omegaSq0 = Math.max(1e-9, omegaSqList[0] ?? 1);
  const T1Preliminary = (2 * Math.PI) / Math.sqrt(omegaSq0);
  const TaEmpirical = calculateEmpiricalPeriod(totalHeightM, cfg.periodMethod);
  const TstaticDynamic = Math.min(T1Preliminary, 1.4 * TaEmpirical);

  const baseMod01Input: SpectrumInput = {
    ...DEFAULT_SPECTRUM_INPUT,
    city: cfg.city,
    district: cfg.district,
    village: cfg.village,
    soilType: cfg.soilType,
    customSsD: cfg.customSsD,
    customS1D: cfg.customS1D,
    customSsM: cfg.customSsM ?? 0.9,
    customS1M: cfg.customS1M ?? 0.5,
    nearFaultEnabled: Boolean(cfg.nearFaultEnabled),
    faultSelections: (cfg.faultSelections ?? []).map((f) => ({ ...f })),
    buildingClass: cfg.buildingClass,
    structuralSystemId: cfg.structuralSystemId,
    customR: cfg.customR,
    alphaY: cfg.alphaY,
    dampingRatio: cfg.dampingPct || 5,
    periodMethod: cfg.periodMethod,
    buildingHeight: totalHeightM,
    storyCount: n,
    customStories: [],
    weight: totalWeightTf,
    customPeriod:
      staticPeriodMode === 'module01' ? (cfg.customPeriod ?? '') : String(TstaticDynamic),
  };

  const mod01StaticResult = calculateSpectrum(baseMod01Input);

  const isTaipei = mod01StaticResult.isTaipei;
  const dampingPct = mod01StaticResult.dampingRatio;
  const dampingRatio = dampingPct / 100;
  const Sds = mod01StaticResult.Sds;
  const Sd1 = mod01StaticResult.Sd1;
  const T0 = mod01StaticResult.T0Damped;
  const Sms = mod01StaticResult.Sms;
  const Sm1 = mod01StaticResult.Sm1;
  const T0Mce = mod01StaticResult.T0MceDamped;
  const nearFaultActive = mod01StaticResult.nearFaultActive;
  const nearFaultSummary = nearFaultActive
    ? mod01StaticResult.faultDetails.map((f) => `${f.name}(${f.distanceKm}km)`).join('、')
    : '未啟用';
  const locationLabel = mod01StaticResult.locationLabel;
  const soilLabel = mod01StaticResult.soilLabel;
  const I = mod01StaticResult.importanceFactor;
  const R = mod01StaticResult.R;
  const Ra = mod01StaticResult.Ra;
  const alphaY = mod01StaticResult.alphaY;
  const controllingStaticKey = mod01StaticResult.controllingKey;

  // 依 01 號模組三水準（設計地震 V / 中小度地震 V* / 最大考量地震 VM）之主控結果，
  // 採用規範定義之彈性反應譜曲線與對應調整係數（皆不另做 (Sa/Fu)m 修正）：
  // - 設計地震 V 主控（公式 2-1）：採用設計地震譜 (DBE) SaD(T)，折減係數 Fu(Ra, T0)，調整係數 I / (1.4 * αy * Fu)
  // - 中小度地震 V* 主控（規範 §2.10.1，公式 2-16a/2-16b）：台灣規範無獨立中小度反應譜，直接採用設計地震譜 (DBE) SaD(T)
  //   （近斷層區域不計 NA、NV 放大，取 NA=NV=1.0），不另做 (Sa/Fu)m 修正時 Fu 消去，調整係數為一般/近斷層 I / (4.2 * αy)、臺北盆地 I / (3.5 * αy)
  // - 最大考量地震 VM 主控（規範 §2.10.2，公式 2-16c）：採用最大考量地震譜 (MCE) SaM(T)，折減係數 FuM(R, T0M)，調整係數 I / (1.4 * αy * FuM)
  const moderateDivisor = mod01StaticResult.moderateDivisor; // 3.5 (臺北盆地) or 4.2 (一般/近斷層)
  const baseSdsForModerate =
    nearFaultActive && !isTaipei && mod01StaticResult.baseSds !== null
      ? mod01StaticResult.baseSds
      : Sds;
  const baseSd1ForModerate =
    nearFaultActive && !isTaipei && mod01StaticResult.baseSd1 !== null
      ? mod01StaticResult.baseSd1
      : Sd1;
  const baseT0OrigForModerate =
    nearFaultActive && !isTaipei && mod01StaticResult.baseT0 !== null
      ? mod01StaticResult.baseT0
      : mod01StaticResult.T0;

  const activeSpectrumSymbol: 'SaD' | 'SaM' =
    controllingStaticKey === 'Vm' ? 'SaM' : 'SaD';
  const activeFuSymbol: 'Fu' | '1.0' | 'FuM' =
    controllingStaticKey === 'V_star' ? '1.0' : controllingStaticKey === 'Vm' ? 'FuM' : 'Fu';
  const activeSpectrumShortLabel =
    controllingStaticKey === 'V_star'
      ? `設計地震譜 SaD(T)${nearFaultActive && !isTaipei ? '（不含近斷層）' : ''}`
      : controllingStaticKey === 'Vm'
        ? '最大考量地震譜 SaM(T)'
        : '設計地震譜 SaD(T)';
  const activeAdjustmentFormulaLabel =
    controllingStaticKey === 'V_star'
      ? `I / (${moderateDivisor} αy)`
      : controllingStaticKey === 'Vm'
        ? 'I / (1.4 αy FuM(T))'
        : 'I / (1.4 αy Fu(T))';
  const activeSshort =
    controllingStaticKey === 'V_star'
      ? baseSdsForModerate
      : controllingStaticKey === 'Vm'
        ? Sms
        : Sds;
  const activeS1 =
    controllingStaticKey === 'V_star'
      ? baseSd1ForModerate
      : controllingStaticKey === 'Vm'
        ? Sm1
        : Sd1;
  const activeT0 =
    controllingStaticKey === 'V_star'
      ? nearFaultActive && !isTaipei && mod01StaticResult.baseT0Damped !== null
        ? mod01StaticResult.baseT0Damped
        : T0
      : controllingStaticKey === 'Vm'
        ? T0Mce
        : T0;

  const evalSpectrumAtT = (T: number) => {
    const safeT = Math.max(0, T);
    if (controllingStaticKey === 'V_star') {
      const SaElasticG = calculateSaWithDamping(
        safeT,
        baseSdsForModerate,
        baseSd1ForModerate,
        baseT0OrigForModerate,
        mod01StaticResult.bs,
        mod01StaticResult.b1,
        isTaipei
      );
      const Fu = 1.0;
      const adjustmentFactor = I / (moderateDivisor * alphaY);
      const SaDesignG = adjustmentFactor * SaElasticG;
      return { SaElasticG, Fu, adjustmentFactor, SaDesignG };
    }
    if (controllingStaticKey === 'Vm') {
      const SaElasticG = calculateSaWithDamping(
        safeT,
        Sms,
        Sm1,
        mod01StaticResult.T0Mce,
        mod01StaticResult.bs,
        mod01StaticResult.b1,
        isTaipei
      );
      const Fu = calculateFu(safeT, T0Mce, R);
      const adjustmentFactor = Fu > 1e-9 ? I / (1.4 * alphaY * Fu) : I / (1.4 * alphaY);
      const SaDesignG = adjustmentFactor * SaElasticG;
      return { SaElasticG, Fu, adjustmentFactor, SaDesignG };
    }
    const SaElasticG = calculateSaWithDamping(
      safeT,
      Sds,
      Sd1,
      mod01StaticResult.T0,
      mod01StaticResult.bs,
      mod01StaticResult.b1,
      isTaipei
    );
    const Fu = calculateFu(safeT, T0, Ra);
    const adjustmentFactor = Fu > 1e-9 ? I / (1.4 * alphaY * Fu) : I / (1.4 * alphaY);
    const SaDesignG = adjustmentFactor * SaElasticG;
    return { SaElasticG, Fu, adjustmentFactor, SaDesignG };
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

    // Taiwan Response Spectrum evaluation at T_n (using Module 01 controlling level)
    const { SaElasticG, Fu, adjustmentFactor, SaDesignG } = evalSpectrumAtT(periodSec);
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
      adjustmentFactor,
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
  // Precompute K * φ_b using tridiagonal structure of [K] so even N = 80 runs in < 1 ms
  const kPhiList: number[][] = modes.map((m) => {
    const phi = m.phi;
    const out = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      let val = K[i][i] * phi[i];
      if (i > 0) val += K[i][i - 1] * phi[i - 1];
      if (i < n - 1) val += K[i][i + 1] * phi[i + 1];
      out[i] = val;
    }
    return out;
  });
  const orthogonalityM: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  const orthogonalityK: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  for (let a = 0; a < n; a++) {
    const phiA = modes[a].phi;
    for (let b = a; b < n; b++) {
      const phiB = modes[b].phi;
      const kPhiB = kPhiList[b];
      let mVal = 0;
      let kVal = 0;
      for (let i = 0; i < n; i++) {
        mVal += phiA[i] * massesTon[i] * phiB[i];
        kVal += phiA[i] * kPhiB[i];
      }
      orthogonalityM[a][b] = mVal;
      orthogonalityM[b][a] = mVal;
      orthogonalityK[a][b] = kVal;
      orthogonalityK[b][a] = kVal;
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
  const Ta = mod01StaticResult.empiricalPeriod;
  const T1 = modes[0]?.periodSec ?? Ta;
  const Tstatic = mod01StaticResult.usedPeriod;
  const staticPeriodSourceLabel =
    staticPeriodMode === 'module01'
      ? mod01StaticResult.isCustomPeriod
        ? '01 自訂週期 T'
        : '01 經驗週期 Ta'
      : '§3.3 min(T1, 1.4Ta)';

  const VdesignKN = mod01StaticResult.V * G_ACCEL;
  const VstarKN = mod01StaticResult.VStar * G_ACCEL;
  const VmceKN = mod01StaticResult.Vm * G_ACCEL;
  const VstaticKN = mod01StaticResult.Vd * G_ACCEL;

  const controllingStaticLabel =
    controllingStaticKey === 'V_star'
      ? isTaipei
        ? '中小度地震 V*（公式 2-16b）'
        : '中小度地震 V*（公式 2-16a）'
      : controllingStaticKey === 'Vm'
        ? '最大考量地震 VM（公式 2-16c）'
        : '設計地震 V（公式 2-1）';

  // §2.15 層間變位角檢核基準：以結構實際基本週期 T1 計算，不受 1.4Ta 上限與最大考量地震 VM 限制，但不得小於中小度地震 V*
  const driftStaticAtT1 = calculateSpectrum({
    ...baseMod01Input,
    customPeriod: String(T1),
  });
  const VdriftRefKN = Math.max(driftStaticAtT1.V, driftStaticAtT1.VStar) * G_ACCEL;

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
      `依規範 §2.10 三水準靜力總橫力檢核，本案由「${controllingStaticLabel}」主控，動力反應譜分析已同步採用「${activeSpectrumShortLabel}」及對應調整係數 ${activeAdjustmentFormulaLabel}。`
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

  // 12. Sample Controlling Taiwan Response Spectrum Curve (0 .. max(3.5, T1*1.6))
  const tMax = Math.max(3.5, Math.ceil((T1 * 1.6 + 0.3) * 2) / 2);
  const curve: DynamicsSpectrumCurvePoint[] = [];
  const sampleTs = new Set<number>([
    0,
    0.05,
    0.2 * activeT0,
    0.6 * activeT0,
    activeT0,
    1.5 * activeT0,
    2.5 * activeT0,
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
        staticPeriodMode,
        staticPeriodSourceLabel,
        VdesignKN,
        VstarKN,
        VmceKN,
        controllingStaticKey,
        controllingStaticLabel,
        activeSpectrumShortLabel,
        activeSpectrumSymbol,
        activeFuSymbol,
        activeAdjustmentFormulaLabel,
        activeSshort,
        activeS1,
        activeT0,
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
        mod01Detail: mod01StaticResult,
        driftMod01Detail: driftStaticAtT1,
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
