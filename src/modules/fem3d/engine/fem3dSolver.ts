import {
  DEFAULT_SPECTRUM_INPUT,
  calculateSpectrum,
  evaluateDesignSpectrumPoint,
} from '../../seismic/engine/spectrumEngine';
import type { PeriodMethod, SpectrumInput, SpectrumResult } from '../../seismic/types/spectrum';
import type {
  Element3D,
  ElementEndForces3D,
  Fem3DAnalysisResult,
  LoadCaseKey3D,
  Material3D,
  ModalModeResult3D,
  Model3D,
  Node3D,
  NodeDisplacement3D,
  Section3D,
  SectionProps3D,
  SpectrumCurvePoint3D,
  StoryResponseRow3D,
} from '../types/fem3d';

const G_ACCEL = 9.80665; // m/s²

// ============================================================================
// 1. Section Properties Calculator
// ============================================================================

export function computeSectionProps3D(sec: Section3D): SectionProps3D {
  const b = Math.max(0.02, sec.b);
  const h = Math.max(0.02, sec.h);

  if (sec.shape === 'circle') {
    const r = b / 2;
    const A = Math.PI * r * r;
    const I = (Math.PI * Math.pow(b, 4)) / 64;
    const J = 2 * I;
    return { A, Iy: I, Iz: I, J };
  }

  if (sec.shape === 'box') {
    const tw = Math.min(b * 0.45, Math.max(0.004, sec.tw ?? 0.016));
    const tf = Math.min(h * 0.45, Math.max(0.004, sec.tf ?? tw));
    const bi = Math.max(0.005, b - 2 * tw);
    const hi = Math.max(0.005, h - 2 * tf);
    const A = b * h - bi * hi;
    const Iy = (b * Math.pow(h, 3) - bi * Math.pow(hi, 3)) / 12;
    const Iz = (h * Math.pow(b, 3) - hi * Math.pow(bi, 3)) / 12;
    // Bredt-Batho closed thin-wall torsion constant
    const bm = b - tw;
    const hm = h - tf;
    const Am = bm * hm;
    const J = (4 * Am * Am) / (2 * bm / tf + 2 * hm / tw);
    return { A, Iy, Iz, J };
  }

  if (sec.shape === 'i_beam') {
    const tw = Math.min(b * 0.45, Math.max(0.004, sec.tw ?? 0.01));
    const tf = Math.min(h * 0.45, Math.max(0.004, sec.tf ?? 0.016));
    const hw = Math.max(0.01, h - 2 * tf);
    const A = 2 * b * tf + hw * tw;
    const Iy =
      (b * Math.pow(h, 3) - (b - tw) * Math.pow(hw, 3)) / 12;
    const Iz = (2 * tf * Math.pow(b, 3) + hw * Math.pow(tw, 3)) / 12;
    const J = (2 * b * Math.pow(tf, 3) + hw * Math.pow(tw, 3)) / 3;
    return { A, Iy, Iz, J };
  }

  // Default: solid rectangle (b along local y, h along local z)
  const A = b * h;
  const Iy = (b * Math.pow(h, 3)) / 12;
  const Iz = (h * Math.pow(b, 3)) / 12;
  // St. Venant torsion constant for rectangle
  const aLong = Math.max(b, h);
  const bShort = Math.min(b, h);
  const ratio = bShort / aLong;
  const J =
    aLong *
    Math.pow(bShort, 3) *
    (1 / 3 - 0.21 * ratio * (1 - Math.pow(ratio, 4) / 12));
  return { A, Iy, Iz, J };
}

// ============================================================================
// 2. 3D Space Frame Element Kinematics & 12x12 Stiffness
// ============================================================================

interface AssembledElementMeta {
  el: Element3D;
  iIdx: number;
  jIdx: number;
  length: number;
  R3: number[][]; // 3x3 orthogonal rotation matrix [ex; ey; ez]
  keLocal: Float64Array; // 12x12 flattened row-major
  feqLocal: Float64Array; // 12 equivalent nodal load vector in local coords (gravity)
  dofIndices: number[]; // length 12 global DOF indices
  weightKN: number;
}

function buildRotationMatrix3x3(
  dx: number,
  dy: number,
  dz: number,
  L: number,
  betaDeg: number
): number[][] {
  const cx = dx / L;
  const cy = dy / L;
  const cz = dz / L;

  let ey: [number, number, number];
  let ez: [number, number, number];

  if (Math.abs(cz) > 0.9999) {
    // Vertical column: ex = (0, 0, sign(cz))
    const s = cz >= 0 ? 1 : -1;
    ey = [0, 1, 0];
    ez = [-s, 0, 0];
  } else {
    // Non-vertical member: ey = normalize(Z x ex), ez = ex x ey
    const yx = -cy;
    const yy = cx;
    const yLen = Math.hypot(yx, yy);
    ey = [yx / yLen, yy / yLen, 0];
    ez = [
      cy * ey[2] - cz * ey[1],
      cz * ey[0] - cx * ey[2],
      cx * ey[1] - cy * ey[0],
    ];
  }

  if (Math.abs(betaDeg) > 1e-6) {
    const rad = (betaDeg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const eyRot: [number, number, number] = [
      c * ey[0] + s * ez[0],
      c * ey[1] + s * ez[1],
      c * ey[2] + s * ez[2],
    ];
    const ezRot: [number, number, number] = [
      -s * ey[0] + c * ez[0],
      -s * ey[1] + c * ez[1],
      -s * ey[2] + c * ez[2],
    ];
    ey = eyRot;
    ez = ezRot;
  }

  return [
    [cx, cy, cz],
    [ey[0], ey[1], ey[2]],
    [ez[0], ez[1], ez[2]],
  ];
}

function buildLocalStiffness12(
  E_kNm2: number,
  G_kNm2: number,
  props: SectionProps3D,
  L: number,
  isBrace: boolean
): Float64Array {
  const k = new Float64Array(144);
  const setSym = (r: number, c: number, val: number) => {
    k[r * 12 + c] = val;
    k[c * 12 + r] = val;
  };

  const eaL = (E_kNm2 * props.A) / L;
  setSym(0, 0, eaL);
  setSym(6, 6, eaL);
  setSym(0, 6, -eaL);

  // For braces, use small flexural/torsional stiffness (2%) to simulate pinned-end axial dominance without mechanism singularity
  const bendFactor = isBrace ? 0.02 : 1.0;

  const gjL = (G_kNm2 * props.J * bendFactor) / L;
  setSym(3, 3, gjL);
  setSym(9, 9, gjL);
  setSym(3, 9, -gjL);

  const L2 = L * L;
  const L3 = L2 * L;

  // Local x-y plane bending (about local z-axis: v' = +theta_z)
  const EIz = E_kNm2 * props.Iz * bendFactor;
  const kz12 = (12 * EIz) / L3;
  const kz6 = (6 * EIz) / L2;
  const kz4 = (4 * EIz) / L;
  const kz2 = (2 * EIz) / L;

  setSym(1, 1, kz12);
  setSym(1, 5, kz6);
  setSym(1, 7, -kz12);
  setSym(1, 11, kz6);
  setSym(5, 5, kz4);
  setSym(5, 7, -kz6);
  setSym(5, 11, kz2);
  setSym(7, 7, kz12);
  setSym(7, 11, -kz6);
  setSym(11, 11, kz4);

  // Local x-z plane bending (about local y-axis: w' = -theta_y)
  const EIy = E_kNm2 * props.Iy * bendFactor;
  const ky12 = (12 * EIy) / L3;
  const ky6 = (6 * EIy) / L2;
  const ky4 = (4 * EIy) / L;
  const ky2 = (2 * EIy) / L;

  setSym(2, 2, ky12);
  setSym(2, 4, -ky6);
  setSym(2, 8, -ky12);
  setSym(2, 10, -ky6);
  setSym(4, 4, ky4);
  setSym(4, 8, ky6);
  setSym(4, 10, ky2);
  setSym(8, 8, ky12);
  setSym(8, 10, ky6);
  setSym(10, 10, ky4);

  return k;
}

/** Transform 12-vector: v_local = T * v_global (using block-diagonal R3) */
function transformGlobalToLocal12(R3: number[][], vg: Float64Array): Float64Array {
  const vl = new Float64Array(12);
  for (let blk = 0; blk < 4; blk++) {
    const off = blk * 3;
    const x = vg[off];
    const y = vg[off + 1];
    const z = vg[off + 2];
    vl[off] = R3[0][0] * x + R3[0][1] * y + R3[0][2] * z;
    vl[off + 1] = R3[1][0] * x + R3[1][1] * y + R3[1][2] * z;
    vl[off + 2] = R3[2][0] * x + R3[2][1] * y + R3[2][2] * z;
  }
  return vl;
}

/** Transform 12-vector: v_global = T^T * v_local */
function transformLocalToGlobal12(R3: number[][], vl: Float64Array): Float64Array {
  const vg = new Float64Array(12);
  for (let blk = 0; blk < 4; blk++) {
    const off = blk * 3;
    const a = vl[off];
    const b = vl[off + 1];
    const c = vl[off + 2];
    vg[off] = R3[0][0] * a + R3[1][0] * b + R3[2][0] * c;
    vg[off + 1] = R3[0][1] * a + R3[1][1] * b + R3[2][1] * c;
    vg[off + 2] = R3[0][2] * a + R3[1][2] * b + R3[2][2] * c;
  }
  return vg;
}

/** Compute K_global = T^T * K_local * T exploiting 4 block-diagonal 3x3 rotations */
function transformStiffnessToGlobal12(R3: number[][], kLocal: Float64Array): Float64Array {
  const kGlobal = new Float64Array(144);
  const tmp = new Float64Array(9);

  for (let bi = 0; bi < 4; bi++) {
    for (let bj = bi; bj < 4; bj++) {
      // tmp = R3^T * K_sub(bi, bj)
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          let sum = 0;
          for (let m = 0; m < 3; m++) {
            sum += R3[m][r] * kLocal[(bi * 3 + m) * 12 + (bj * 3 + c)];
          }
          tmp[r * 3 + c] = sum;
        }
      }
      // block = tmp * R3
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          let sum = 0;
          for (let m = 0; m < 3; m++) {
            sum += tmp[r * 3 + m] * R3[m][c];
          }
          const gr = bi * 3 + r;
          const gc = bj * 3 + c;
          kGlobal[gr * 12 + gc] = sum;
          if (bi !== bj) {
            kGlobal[gc * 12 + gr] = sum;
          }
        }
      }
    }
  }
  return kGlobal;
}

// ============================================================================
// 3. Linear Algebra: Cholesky SPD Solver & Cyclic Jacobi Eigensolver
// ============================================================================

/** In-place Cholesky decomposition of symmetric positive definite matrix A (n x n flat) -> L (lower triangular) */
function choleskyDecompose(A: Float64Array, n: number): Float64Array | null {
  const L = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    const rowI = i * n;
    for (let j = 0; j <= i; j++) {
      const rowJ = j * n;
      let sum = A[rowI + j];
      for (let k = 0; k < j; k++) {
        sum -= L[rowI + k] * L[rowJ + k];
      }
      if (i === j) {
        if (sum <= 1e-12 || !Number.isFinite(sum)) return null;
        L[rowI + i] = Math.sqrt(sum);
      } else {
        L[rowI + j] = sum / L[rowJ + j];
      }
    }
  }
  return L;
}

function choleskySolveVector(L: Float64Array, n: number, b: Float64Array): Float64Array {
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const rowI = i * n;
    let sum = b[i];
    for (let k = 0; k < i; k++) {
      sum -= L[rowI + k] * y[k];
    }
    y[i] = sum / L[rowI + i];
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let sum = y[i];
    for (let k = i + 1; k < n; k++) {
      sum -= L[k * n + i] * x[k];
    }
    x[i] = sum / L[i * n + i];
  }
  return x;
}

/**
 * Cyclic Jacobi Eigenvalue Decomposition for symmetric matrix A (n x n).
 * Returns eigenvalues sorted ascending and corresponding orthonormal eigenvectors V (columns).
 */
function jacobiSymmetricEigen(
  AInput: Float64Array,
  n: number
): { eigenvalues: number[]; eigenvectors: Float64Array } {
  const A = new Float64Array(AInput);
  const V = new Float64Array(n * n);
  for (let i = 0; i < n; i++) V[i * n + i] = 1;

  const maxSweeps = 45;
  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let maxOff = 0;
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        const val = Math.abs(A[p * n + q]);
        if (val > maxOff) maxOff = val;
      }
    }
    if (maxOff < 1e-10) break;

    const threshold = sweep < 3 ? (0.2 * maxOff) / (n * n) : 0;

    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = A[p * n + q];
        if (Math.abs(apq) <= threshold) continue;
        const app = A[p * n + p];
        const aqq = A[q * n + q];
        if (Math.abs(apq) < 1e-14 * (Math.abs(app) + Math.abs(aqq))) {
          A[p * n + q] = 0;
          A[q * n + p] = 0;
          continue;
        }

        const tau = (aqq - app) / (2 * apq);
        const t =
          tau >= 0
            ? 1 / (tau + Math.sqrt(1 + tau * tau))
            : -1 / (-tau + Math.sqrt(1 + tau * tau));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = t * c;

        A[p * n + p] = app - t * apq;
        A[q * n + q] = aqq + t * apq;
        A[p * n + q] = 0;
        A[q * n + p] = 0;

        for (let r = 0; r < n; r++) {
          if (r === p || r === q) continue;
          const arp = A[r * n + p];
          const arq = A[r * n + q];
          const newArp = c * arp - s * arq;
          const newArq = s * arp + c * arq;
          A[r * n + p] = newArp;
          A[p * n + r] = newArp;
          A[r * n + q] = newArq;
          A[q * n + r] = newArq;
        }

        for (let r = 0; r < n; r++) {
          const vrp = V[r * n + p];
          const vrq = V[r * n + q];
          V[r * n + p] = c * vrp - s * vrq;
          V[r * n + q] = s * vrp + c * vrq;
        }
      }
    }
  }

  // Sort eigenvalues ascending
  const pairs = Array.from({ length: n }, (_, i) => ({
    val: Math.max(1e-8, A[i * n + i]),
    idx: i,
  })).sort((a, b) => a.val - b.val);

  const eigenvalues = pairs.map((p) => p.val);
  const sortedV = new Float64Array(n * n);
  for (let col = 0; col < n; col++) {
    const oldCol = pairs[col].idx;
    for (let r = 0; r < n; r++) {
      sortedV[r * n + col] = V[r * n + oldCol];
    }
  }

  return { eigenvalues, eigenvectors: sortedV };
}

// ============================================================================
// 4. Taiwan Seismic Design Spectrum Bridge (Directly Reusing Module 1 Engine)
// ============================================================================

interface TaiwanSpectrumEvaluator {
  mod01Result: SpectrumResult;
  nearFaultSummary: string;
  evalSaDesignG: (T: number) => { SaElasticG: number; SaDesignG: number; Fu: number };
  curve: SpectrumCurvePoint3D[];
}

function inferPeriodMethodFromSystem(structuralSystemId: string): PeriodMethod {
  const isSteel =
    structuralSystemId.includes('1_1') ||
    structuralSystemId.includes('2_1') ||
    structuralSystemId.includes('fr_3') ||
    structuralSystemId.includes('du_2');
  return isSteel ? 'steel' : 'concrete';
}

function buildModule01SpectrumInput(
  model: Model3D,
  buildingHeightM: number,
  storyCount: number,
  totalSeismicWeightKN: number,
  periodOverrideSec?: number
): SpectrumInput {
  const cfg = model.spectrumConfig;
  const periodMethod: PeriodMethod =
    cfg.periodMethod ?? inferPeriodMethodFromSystem(cfg.structuralSystemId);
  const weightTf = Math.max(0.1, totalSeismicWeightKN / G_ACCEL);
  return {
    ...DEFAULT_SPECTRUM_INPUT,
    city: cfg.city || DEFAULT_SPECTRUM_INPUT.city,
    district: cfg.district ?? '',
    village: cfg.village ?? '',
    soilType: cfg.soilType ?? 2,
    customSsD: cfg.customSsD ?? DEFAULT_SPECTRUM_INPUT.customSsD,
    customS1D: cfg.customS1D ?? DEFAULT_SPECTRUM_INPUT.customS1D,
    customSsM: cfg.customSsM ?? DEFAULT_SPECTRUM_INPUT.customSsM,
    customS1M: cfg.customS1M ?? DEFAULT_SPECTRUM_INPUT.customS1M,
    buildingHeight: Math.max(1, buildingHeightM),
    storyCount: Math.max(1, storyCount),
    customStories: [],
    periodMethod,
    customPeriod:
      periodOverrideSec !== undefined && Number.isFinite(periodOverrideSec) && periodOverrideSec > 0
        ? String(Number(periodOverrideSec.toFixed(4)))
        : (cfg.customPeriod ?? ''),
    buildingClass: cfg.buildingClass ?? '第四類',
    alphaY: Math.max(0.5, cfg.alphaY || 1.0),
    structuralSystemId: cfg.structuralSystemId || 'mf_1_2',
    customR: Math.max(1.0, cfg.customR ?? 4.8),
    weight: weightTf,
    dampingRatio: Math.max(0.5, Math.min(60, cfg.dampingRatioPct || 5.0)),
    nearFaultEnabled: Boolean(cfg.nearFaultEnabled),
    faultSelections: (cfg.faultSelections ?? []).map((f) => ({ ...f })),
  };
}

function buildTaiwanSpectrumEvaluator(
  model: Model3D,
  buildingHeightM: number,
  storyCount: number,
  totalSeismicWeightKN: number
): TaiwanSpectrumEvaluator {
  const mod01Input = buildModule01SpectrumInput(
    model,
    buildingHeightM,
    storyCount,
    totalSeismicWeightKN
  );
  const mod01Result = calculateSpectrum(mod01Input);

  const evalSaDesignG = (T: number) => evaluateDesignSpectrumPoint(mod01Result, T);

  const tMax = Math.max(3.0, Math.ceil((mod01Result.tlD + 0.5) * 2) / 2);
  const curve: SpectrumCurvePoint3D[] = [];
  for (let i = 0; i <= 80; i++) {
    const T = Number(((i / 80) * tMax).toFixed(4));
    const { SaElasticG, SaDesignG } = evalSaDesignG(T);
    curve.push({ T, SaElastic: SaElasticG, SaDesign: SaDesignG });
  }

  const nearFaultSummary =
    mod01Result.nearFaultActive && mod01Result.faultDetails.length > 0
      ? mod01Result.faultDetails.map((f) => `${f.name}(${f.distanceKm}km)`).join('、')
      : '未啟用';

  return {
    mod01Result,
    nearFaultSummary,
    evalSaDesignG,
    curve,
  };
}

/** Der Kiureghian CQC Modal Correlation Coefficient ρ_ij */
function cqcCorrelation(omegaI: number, omegaJ: number, zeta: number): number {
  if (omegaI <= 0 || omegaJ <= 0) return 0;
  const r = omegaJ <= omegaI ? omegaJ / omegaI : omegaI / omegaJ;
  const num = 8 * zeta * zeta * (1 + r) * Math.pow(r, 1.5);
  const den = Math.pow(1 - r * r, 2) + 4 * zeta * zeta * r * Math.pow(1 + r, 2);
  return den > 0 ? num / den : 0;
}

function combineModalScalars(
  values: number[],
  omegas: number[],
  method: 'CQC' | 'SRSS',
  zeta: number
): number {
  const m = values.length;
  if (m === 0) return 0;
  if (method === 'SRSS') {
    let s = 0;
    for (let i = 0; i < m; i++) s += values[i] * values[i];
    return Math.sqrt(s);
  }
  let s = 0;
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < m; j++) {
      const rho = i === j ? 1 : cqcCorrelation(omegas[i], omegas[j], zeta);
      s += rho * values[i] * values[j];
    }
  }
  return Math.sqrt(Math.max(0, s));
}

// ============================================================================
// 5. Main 3D FEM + Modal + Response Spectrum Analysis Entry Point
// ============================================================================

export function runFem3DAnalysis(model: Model3D): {
  result: Fem3DAnalysisResult | null;
  error: string | null;
} {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const warnings: string[] = [];

  if (model.nodes.length < 2 || model.elements.length < 1) {
    return { result: null, error: '至少需要 2 個節點與 1 根桿件才能進行 3D 有限元素求解。' };
  }

  const nodeIdxById = new Map<string, number>();
  model.nodes.forEach((n, idx) => nodeIdxById.set(n.id, idx));

  const matById = new Map<string, Material3D>();
  model.materials.forEach((m) => matById.set(m.id, m));

  const secById = new Map<string, Section3D>();
  model.sections.forEach((s) => secById.set(s.id, s));

  const nNodes = model.nodes.length;
  const totalDofs = nNodes * 6;

  // Map restrained DOFs
  const isRestrained = new Uint8Array(totalDofs);
  for (let i = 0; i < nNodes; i++) {
    const r = model.nodes[i].restraint;
    for (let d = 0; d < 6; d++) {
      if (r[d]) isRestrained[i * 6 + d] = 1;
    }
  }

  // First pass: accumulate gravity loads (FgGlobal), nodal seismic weights (nodeWeightKN),
  // and build element stiffnesses before diaphragm-reduced assembly.
  const FgGlobal = new Float64Array(totalDofs);
  const nodeWeightKN = new Float64Array(nNodes);
  const convertNodalFzToMass = model.spectrumConfig.convertNodalFzToMass ?? true;

  for (let i = 0; i < nNodes; i++) {
    nodeWeightKN[i] = Math.max(0, model.nodes[i].extraWeightKN ?? 0);
  }

  // Apply explicit nodal loads (Fx, Fy, Fz, Mx, My, Mz)
  for (const nl of model.nodalLoads) {
    const idx = nodeIdxById.get(nl.nodeId);
    if (idx === undefined) continue;
    const base = idx * 6;
    FgGlobal[base + 0] += nl.fx;
    FgGlobal[base + 1] += nl.fy;
    FgGlobal[base + 2] += nl.fz;
    FgGlobal[base + 3] += nl.mx;
    FgGlobal[base + 4] += nl.my;
    FgGlobal[base + 5] += nl.mz;
    // MIDAS Gen "Loads to Masses": downward vertical nodal force Fz < 0 adds seismic weight
    if (convertNodalFzToMass && nl.fz < 0) {
      nodeWeightKN[idx] += -nl.fz;
    }
  }

  const assembledElements: Array<AssembledElementMeta & { keGlobal: Float64Array }> = [];

  for (const el of model.elements) {
    const iIdx = nodeIdxById.get(el.iNodeId);
    const jIdx = nodeIdxById.get(el.jNodeId);
    if (iIdx === undefined || jIdx === undefined || iIdx === jIdx) continue;

    const ni = model.nodes[iIdx];
    const nj = model.nodes[jIdx];
    const dx = nj.x - ni.x;
    const dy = nj.y - ni.y;
    const dz = nj.z - ni.z;
    const L = Math.hypot(dx, dy, dz);
    if (L < 1e-4) continue;

    const mat = matById.get(el.materialId) ?? model.materials[0];
    const sec = secById.get(el.sectionId) ?? model.sections[0];
    const props = computeSectionProps3D(sec);

    const E_kNm2 = Math.max(1, mat.E_GPa) * 1e6;
    const G_kNm2 = E_kNm2 / (2 * (1 + Math.max(0.05, Math.min(0.45, mat.poisson))));

    const R3 = buildRotationMatrix3x3(dx, dy, dz, L, el.betaDeg ?? 0);
    const keLocal = buildLocalStiffness12(E_kNm2, G_kNm2, props, L, el.role === 'brace');
    const keGlobal = transformStiffnessToGlobal12(R3, keLocal);

    const dofIndices = [
      iIdx * 6,
      iIdx * 6 + 1,
      iIdx * 6 + 2,
      iIdx * 6 + 3,
      iIdx * 6 + 4,
      iIdx * 6 + 5,
      jIdx * 6,
      jIdx * 6 + 1,
      jIdx * 6 + 2,
      jIdx * 6 + 3,
      jIdx * 6 + 4,
      jIdx * 6 + 5,
    ];

    // Gravity load along global -Z (self-weight + beam UDL)
    const selfWeightPerM = model.spectrumConfig.includeSelfWeight
      ? mat.densityKNm3 * props.A
      : 0;
    const udlDownKNm = selfWeightPerM + Math.max(0, el.udlGravityKNm ?? 0);
    const totalElWeightKN = udlDownKNm * L;

    // Distribute tributary seismic weight to endpoints
    nodeWeightKN[iIdx] += totalElWeightKN * 0.5;
    nodeWeightKN[jIdx] += totalElWeightKN * 0.5;

    // Local fixed-end equivalent nodal load vector
    const feqLocal = new Float64Array(12);
    if (udlDownKNm > 0) {
      const qx = -udlDownKNm * R3[0][2];
      const qy = -udlDownKNm * R3[1][2];
      const qz = -udlDownKNm * R3[2][2];

      feqLocal[0] = (qx * L) / 2;
      feqLocal[6] = (qx * L) / 2;

      feqLocal[1] = (qy * L) / 2;
      feqLocal[7] = (qy * L) / 2;
      feqLocal[5] = (qy * L * L) / 12;
      feqLocal[11] = -(qy * L * L) / 12;

      feqLocal[2] = (qz * L) / 2;
      feqLocal[8] = (qz * L) / 2;
      feqLocal[4] = -(qz * L * L) / 12;
      feqLocal[10] = (qz * L * L) / 12;

      const feqGlobal = transformLocalToGlobal12(R3, feqLocal);
      for (let r = 0; r < 12; r++) {
        FgGlobal[dofIndices[r]] += feqGlobal[r];
      }
    }

    assembledElements.push({
      el,
      iIdx,
      jIdx,
      length: L,
      R3,
      keLocal,
      keGlobal,
      feqLocal,
      dofIndices,
      weightKN: totalElWeightKN,
    });
  }

  // === Build Exact Kinematic Master-Slave Rigid Diaphragm Transformation T_d ===
  // For each floor with type === 'rigid', all horizontally-free nodes at |z - elevationM| < 0.15
  // are kinematically coupled to 3 master diaphragm DOFs at the floor's center of mass:
  //   ux_i = Ux_d - (y_i - yc) * Rz_d
  //   uy_i = Uy_d + (x_i - xc) * Rz_d
  //   rz_i = Rz_d
  // Because (xc, yc) is mass-weighted, the diaphragm mass matrix diag(M_d, M_d, Izz_d) is exact & diagonal!
  interface ActiveDiaphragmRuntime {
    id: string;
    label: string;
    elevationM: number;
    nodeIndices: number[];
    xc: number;
    yc: number;
    massTon: number;
    izzTonM2: number;
    sysUx: number;
    sysUy: number;
    sysRz: number;
  }

  const activeDiaphragms: ActiveDiaphragmRuntime[] = [];
  const nodeDiaphragmIdx = new Int32Array(nNodes).fill(-1);

  for (const diaph of model.diaphragms ?? []) {
    if (diaph.type !== 'rigid') continue;
    const eligible: number[] = [];
    for (let i = 0; i < nNodes; i++) {
      if (nodeDiaphragmIdx[i] >= 0) continue;
      if (Math.abs(model.nodes[i].z - diaph.elevationM) >= 0.15) continue;
      const r = model.nodes[i].restraint;
      // Only couple horizontally-unrestrained elevated nodes
      if (r[0] || r[1] || r[5]) continue;
      eligible.push(i);
    }
    if (eligible.length < 2) continue;

    let wSum = 0;
    let wxSum = 0;
    let wySum = 0;
    let gxSum = 0;
    let gySum = 0;
    for (const idx of eligible) {
      const n = model.nodes[idx];
      const w = nodeWeightKN[idx];
      wSum += w;
      wxSum += w * n.x;
      wySum += w * n.y;
      gxSum += n.x;
      gySum += n.y;
    }
    const xc = wSum > 1e-6 ? wxSum / wSum : gxSum / eligible.length;
    const yc = wSum > 1e-6 ? wySum / wSum : gySum / eligible.length;

    let izz = 0;
    for (const idx of eligible) {
      const n = model.nodes[idx];
      const m = nodeWeightKN[idx] / G_ACCEL;
      const rx = n.x - xc;
      const ry = n.y - yc;
      izz += m * (rx * rx + ry * ry);
    }

    const dIdx = activeDiaphragms.length;
    for (const idx of eligible) nodeDiaphragmIdx[idx] = dIdx;
    activeDiaphragms.push({
      id: diaph.id,
      label: diaph.label,
      elevationM: diaph.elevationM,
      nodeIndices: eligible,
      xc,
      yc,
      massTon: wSum / G_ACCEL,
      izzTonM2: izz,
      sysUx: -1,
      sysUy: -1,
      sysRz: -1,
    });
  }

  interface DofTerm {
    sysIdx: number;
    coeff: number;
  }
  const globalToSys: DofTerm[][] = Array.from({ length: totalDofs }, () => []);
  let nSys = 0;

  // Allocate 3 master DOFs per active rigid diaphragm first
  for (const d of activeDiaphragms) {
    d.sysUx = nSys++;
    d.sysUy = nSys++;
    d.sysRz = nSys++;
  }

  // Track independent nodal DOFs (for non-diaphragm mass DOFs)
  const independentSysMeta = new Map<number, { nodeIdx: number; dofType: number }>();

  for (let i = 0; i < nNodes; i++) {
    const dIdx = nodeDiaphragmIdx[i];
    const n = model.nodes[i];
    for (let dofType = 0; dofType < 6; dofType++) {
      const gDof = i * 6 + dofType;
      if (isRestrained[gDof]) continue;

      if (dIdx >= 0 && (dofType === 0 || dofType === 1 || dofType === 5)) {
        const d = activeDiaphragms[dIdx];
        if (dofType === 0) {
          globalToSys[gDof].push({ sysIdx: d.sysUx, coeff: 1 });
          const dy = n.y - d.yc;
          if (Math.abs(dy) > 1e-12) globalToSys[gDof].push({ sysIdx: d.sysRz, coeff: -dy });
        } else if (dofType === 1) {
          globalToSys[gDof].push({ sysIdx: d.sysUy, coeff: 1 });
          const dx = n.x - d.xc;
          if (Math.abs(dx) > 1e-12) globalToSys[gDof].push({ sysIdx: d.sysRz, coeff: dx });
        } else {
          globalToSys[gDof].push({ sysIdx: d.sysRz, coeff: 1 });
        }
      } else {
        const sIdx = nSys++;
        globalToSys[gDof].push({ sysIdx: sIdx, coeff: 1 });
        independentSysMeta.set(sIdx, { nodeIdx: i, dofType });
      }
    }
  }

  const nFree = nSys;
  if (nFree === 0) {
    return { result: null, error: '所有節點自由度皆被束制，無可求解之自由度。' };
  }
  if (nFree > 720) {
    return {
      result: null,
      error: `目前縮減後系統自由度數 (${nFree}) 超過瀏覽器即時求解建議上限 (720 DOF)，請啟用剛性橫隔版或適度精簡跨數與樓層數。`,
    };
  }

  // Assemble reduced global stiffness Kff = T_d^T * K_global * T_d
  const Kff = new Float64Array(nFree * nFree);
  for (const ae of assembledElements) {
    const keG = ae.keGlobal;
    for (let r = 0; r < 12; r++) {
      const rTerms = globalToSys[ae.dofIndices[r]];
      if (rTerms.length === 0) continue;
      for (let c = 0; c < 12; c++) {
        const cTerms = globalToSys[ae.dofIndices[c]];
        if (cTerms.length === 0) continue;
        const kVal = keG[r * 12 + c];
        if (kVal === 0) continue;
        for (let rt = 0; rt < rTerms.length; rt++) {
          const rSys = rTerms[rt].sysIdx;
          const rCoeff = rTerms[rt].coeff;
          const rowOff = rSys * nFree;
          for (let ct = 0; ct < cTerms.length; ct++) {
            Kff[rowOff + cTerms[ct].sysIdx] += rCoeff * kVal * cTerms[ct].coeff;
          }
        }
      }
    }
  }

  // Factorize Kff via Cholesky
  const Lff = choleskyDecompose(Kff, nFree);
  if (!Lff) {
    return {
      result: null,
      error: '整體勁度矩陣非正定（結構可能不穩定、支承不足或有孤立節點），請檢查支承束制條件。',
    };
  }

  // Helper to expand reduced coordinates q (length nFree) -> full global 6*N DOFs via T_d
  const expandSysToGlobal = (qSys: Float64Array): Float64Array => {
    const uFull = new Float64Array(totalDofs);
    for (let g = 0; g < totalDofs; g++) {
      const terms = globalToSys[g];
      if (terms.length === 0) continue;
      let sum = 0;
      for (let t = 0; t < terms.length; t++) {
        sum += terms[t].coeff * qSys[terms[t].sysIdx];
      }
      uFull[g] = sum;
    }
    return uFull;
  };

  // === Solve Static Gravity Analysis: F_sys = T_d^T * F_global ===
  const FgFree = new Float64Array(nFree);
  for (let g = 0; g < totalDofs; g++) {
    const val = FgGlobal[g];
    if (val === 0) continue;
    const terms = globalToSys[g];
    for (let t = 0; t < terms.length; t++) {
      FgFree[terms[t].sysIdx] += terms[t].coeff * val;
    }
  }
  const ugFree = choleskySolveVector(Lff, nFree, FgFree);
  const ugFull = expandSysToGlobal(ugFree);

  // Helper to recover element 12-end forces for a full displacement vector
  const computeElementForcesForVector = (
    uFull: Float64Array | number[],
    includeGravityFeq: boolean
  ): ElementEndForces3D[] => {
    const dg = new Float64Array(12);
    return assembledElements.map((ae) => {
      for (let r = 0; r < 12; r++) dg[r] = uFull[ae.dofIndices[r]];
      const dl = transformGlobalToLocal12(ae.R3, dg);
      const fl = new Float64Array(12);
      for (let r = 0; r < 12; r++) {
        let sum = 0;
        const off = r * 12;
        for (let c = 0; c < 12; c++) sum += ae.keLocal[off + c] * dl[c];
        fl[r] = sum - (includeGravityFeq ? ae.feqLocal[r] : 0);
      }
      // Internal sign convention: tension positive => Ni = -fl[0], Nj = +fl[6]
      const Ni = -fl[0];
      const Nj = fl[6];
      const Vyi = fl[1];
      const Vyj = fl[7];
      const Vzi = fl[2];
      const Vzj = fl[8];
      const Ti = -fl[3];
      const Tj = fl[9];
      const Myi = fl[4];
      const Myj = fl[10];
      const Mzi = fl[5];
      const Mzj = fl[11];

      return {
        elementId: ae.el.id,
        role: ae.el.role,
        iNodeId: ae.el.iNodeId,
        jNodeId: ae.el.jNodeId,
        length: ae.length,
        Ni,
        Nj,
        Vyi,
        Vyj,
        Vzi,
        Vzj,
        Ti,
        Tj,
        Myi,
        Myj,
        Mzi,
        Mzj,
        maxAxial: Math.max(Math.abs(Ni), Math.abs(Nj)),
        maxShear: Math.max(Math.abs(Vyi), Math.abs(Vyj), Math.abs(Vzi), Math.abs(Vzj)),
        maxMoment: Math.max(Math.abs(Myi), Math.abs(Myj), Math.abs(Mzi), Math.abs(Mzj)),
      };
    });
  };

  // === Guyan Static Condensation for Exact 3D Modal Analysis ===
  // Master dynamic DOFs:
  // 1) Each active rigid diaphragm contributes 3 diagonal COM DOFs: (Ux, Uy, Rz) with (M_d, M_d, Izz_d)
  // 2) Non-diaphragm nodes with positive seismic weight contribute independent translational DOFs (Ux, Uy, and Uz if small)
  interface MasterEntry {
    sysIdx: number;
    mass: number;
    dir: number; // 0=X, 1=Y, 2=Z, 3=Rz (torsion)
  }

  const masterHorizAndTorsion: MasterEntry[] = [];
  const masterVertical: MasterEntry[] = [];

  for (const d of activeDiaphragms) {
    if (d.massTon > 1e-6) {
      masterHorizAndTorsion.push({ sysIdx: d.sysUx, mass: d.massTon, dir: 0 });
      masterHorizAndTorsion.push({ sysIdx: d.sysUy, mass: d.massTon, dir: 1 });
      if (d.izzTonM2 > 1e-8) {
        masterHorizAndTorsion.push({ sysIdx: d.sysRz, mass: d.izzTonM2, dir: 3 });
      }
    }
  }

  for (const [sysIdx, meta] of independentSysMeta.entries()) {
    const w = nodeWeightKN[meta.nodeIdx];
    if (w <= 1e-6) continue;
    if (meta.dofType === 0 || meta.dofType === 1) {
      masterHorizAndTorsion.push({ sysIdx, mass: w / G_ACCEL, dir: meta.dofType });
    } else if (meta.dofType === 2 && activeDiaphragms.length === 0) {
      // Keep vertical dynamic DOFs only for small non-diaphragm frames so horizontal+torsional modes dominate building RSA
      masterVertical.push({ sysIdx, mass: w / G_ACCEL, dir: 2 });
    }
  }

  const chosenMasters =
    masterHorizAndTorsion.length + masterVertical.length <= 90
      ? [...masterHorizAndTorsion, ...masterVertical]
      : masterHorizAndTorsion;

  const nMaster = chosenMasters.length;

  if (nMaster === 0) {
    return {
      result: null,
      error: '結構缺少自由節點質量（請確認有非支承樓層節點且樓板載重、集中重或桿件自重大於 0）。',
    };
  }

  const masterFreeIndices = chosenMasters.map((m) => m.sysIdx);
  const isMasterFree = new Uint8Array(nFree);
  const masterMass = new Float64Array(nMaster);
  const masterDir = new Uint8Array(nMaster); // 0=X, 1=Y, 2=Z, 3=Rz

  for (let k = 0; k < nMaster; k++) {
    isMasterFree[chosenMasters[k].sysIdx] = 1;
    masterMass[k] = chosenMasters[k].mass;
    masterDir[k] = chosenMasters[k].dir;
  }

  const slaveFreeIndices: number[] = [];
  for (let i = 0; i < nFree; i++) {
    if (!isMasterFree[i]) slaveFreeIndices.push(i);
  }
  const nSlave = slaveFreeIndices.length;

  // Build Kmm, Kss, Ksm
  const Kmm = new Float64Array(nMaster * nMaster);
  for (let r = 0; r < nMaster; r++) {
    const fr = masterFreeIndices[r];
    for (let c = 0; c < nMaster; c++) {
      Kmm[r * nMaster + c] = Kff[fr * nFree + masterFreeIndices[c]];
    }
  }

  // Guyan Transformation matrix T_sm = -Kss^{-1} * Ksm (size nSlave x nMaster)
  const Tsm = new Float64Array(nSlave * nMaster);
  const Kred = new Float64Array(Kmm);

  if (nSlave > 0) {
    const Kss = new Float64Array(nSlave * nSlave);
    for (let r = 0; r < nSlave; r++) {
      const fr = slaveFreeIndices[r];
      for (let c = 0; c < nSlave; c++) {
        Kss[r * nSlave + c] = Kff[fr * nFree + slaveFreeIndices[c]];
      }
    }
    const Lss = choleskyDecompose(Kss, nSlave);
    if (!Lss) {
      return {
        result: null,
        error: '模態靜力縮減時從屬自由度勁度矩陣奇異，請檢查是否有未連接桿件或無約束節點。',
      };
    }

    const colRhs = new Float64Array(nSlave);
    for (let m = 0; m < nMaster; m++) {
      const fm = masterFreeIndices[m];
      for (let s = 0; s < nSlave; s++) {
        colRhs[s] = Kff[slaveFreeIndices[s] * nFree + fm];
      }
      const sol = choleskySolveVector(Lss, nSlave, colRhs);
      for (let s = 0; s < nSlave; s++) {
        Tsm[s * nMaster + m] = -sol[s];
      }
      for (let r = 0; r < nMaster; r++) {
        const fr = masterFreeIndices[r];
        let dot = 0;
        for (let s = 0; s < nSlave; s++) {
          dot += Kff[fr * nFree + slaveFreeIndices[s]] * sol[s];
        }
        Kred[r * nMaster + m] -= dot;
      }
    }

    // Symmetrize Kred strictly
    for (let r = 0; r < nMaster; r++) {
      for (let c = r + 1; c < nMaster; c++) {
        const avg = 0.5 * (Kred[r * nMaster + c] + Kred[c * nMaster + r]);
        Kred[r * nMaster + c] = avg;
        Kred[c * nMaster + r] = avg;
      }
    }
  }

  // Mass-normalized standard symmetric eigenproblem: A = M^{-1/2} * Kred * M^{-1/2}
  const invSqrtM = new Float64Array(nMaster);
  for (let i = 0; i < nMaster; i++) invSqrtM[i] = 1 / Math.sqrt(masterMass[i]);

  const Astd = new Float64Array(nMaster * nMaster);
  for (let r = 0; r < nMaster; r++) {
    for (let c = 0; c < nMaster; c++) {
      Astd[r * nMaster + c] = invSqrtM[r] * Kred[r * nMaster + c] * invSqrtM[c];
    }
  }

  const { eigenvalues, eigenvectors } = jacobiSymmetricEigen(Astd, nMaster);

  // Total effective seismic mass along X and Y (only nodes/diaphragms with free Ux / Uy)
  let totalMassX = 0;
  let totalMassY = 0;
  let totalMassZ = 0;
  for (let i = 0; i < nMaster; i++) {
    if (masterDir[i] === 0) totalMassX += masterMass[i];
    else if (masterDir[i] === 1) totalMassY += masterMass[i];
    else if (masterDir[i] === 2) totalMassZ += masterMass[i];
  }
  const totalSeismicWeightKN = Math.max(totalMassX, totalMassY) * G_ACCEL;

  // Building height & Story Levels grouping
  const zSet = new Set<number>();
  for (const n of model.nodes) zSet.add(Number(n.z.toFixed(3)));
  const uniqueZs = Array.from(zSet).sort((a, b) => a - b);
  const baseZ = uniqueZs[0] ?? 0;
  const maxZ = uniqueZs[uniqueZs.length - 1] ?? 0;
  const buildingHeightM = Math.max(0.5, maxZ - baseZ);

  const storyCountForCode = Math.max(1, uniqueZs.length - 1);

  // Build Taiwan Response Spectrum Evaluator (100% directly powered by Module 01 calculateSpectrum)
  const specEval = buildTaiwanSpectrumEvaluator(
    model,
    buildingHeightM,
    storyCountForCode,
    totalSeismicWeightKN
  );
  if (specEval.mod01Result.clampedWarning) {
    warnings.push(`反應譜係數提醒：${specEval.mod01Result.clampedWarning}`);
  }
  const numModes = Math.min(nMaster, Math.max(1, model.spectrumConfig.numModes || 12));

  // Extract modes & compute modal participation factors, full 6-DOF mode shapes, and modal forces
  const modes: ModalModeResult3D[] = [];
  const modalDispXFull: Float64Array[] = [];
  const modalDispYFull: Float64Array[] = [];
  const modalElForcesX: ElementEndForces3D[][] = [];
  const modalElForcesY: ElementEndForces3D[][] = [];

  let cumMassRatioX = 0;
  let cumMassRatioY = 0;

  for (let k = 0; k < numModes; k++) {
    const lambda = eigenvalues[k];
    const omega = Math.sqrt(Math.max(1e-8, lambda));
    const freqHz = omega / (2 * Math.PI);
    const periodSec = 1 / freqHz;

    // Master mode shape φ_m = M^{-1/2} * ψ_k (automatically φ_m^T M φ_m = 1)
    const phiMaster = new Float64Array(nMaster);
    for (let i = 0; i < nMaster; i++) {
      phiMaster[i] = invSqrtM[i] * eigenvectors[i * nMaster + k];
    }

    // Participation factors Γ_dir = φ_m^T * M * r_dir (since φ_m^T M φ_m = 1)
    let gammaX = 0;
    let gammaY = 0;
    let gammaZ = 0;
    for (let i = 0; i < nMaster; i++) {
      const mPhi = masterMass[i] * phiMaster[i];
      if (masterDir[i] === 0) gammaX += mPhi;
      else if (masterDir[i] === 1) gammaY += mPhi;
      else if (masterDir[i] === 2) gammaZ += mPhi;
    }

    const effMassX = gammaX * gammaX;
    const effMassY = gammaY * gammaY;
    const effMassZ = gammaZ * gammaZ;
    const massRatioX = totalMassX > 1e-9 ? (effMassX / totalMassX) * 100 : 0;
    const massRatioY = totalMassY > 1e-9 ? (effMassY / totalMassY) * 100 : 0;
    const massRatioZ = totalMassZ > 1e-9 ? (effMassZ / totalMassZ) * 100 : 0;
    cumMassRatioX += massRatioX;
    cumMassRatioY += massRatioY;

    let dominantType: ModalModeResult3D['dominantType'] = '扭轉 / 耦合';
    if (massRatioZ > 40 && massRatioZ > massRatioX && massRatioZ > massRatioY) {
      dominantType = '垂直';
    } else if (massRatioX > 35 && massRatioX >= massRatioY * 1.4) {
      dominantType = 'X 平移';
    } else if (massRatioY > 35 && massRatioY >= massRatioX * 1.4) {
      dominantType = 'Y 平移';
    }

    // Recover reduced system vector qMode -> full 6*N global mode shape via T_d
    const qMode = new Float64Array(nFree);
    for (let m = 0; m < nMaster; m++) {
      qMode[masterFreeIndices[m]] = phiMaster[m];
    }
    for (let s = 0; s < nSlave; s++) {
      let val = 0;
      const sOff = s * nMaster;
      for (let m = 0; m < nMaster; m++) {
        val += Tsm[sOff + m] * phiMaster[m];
      }
      qMode[slaveFreeIndices[s]] = val;
    }
    const fullShapeTyped = expandSysToGlobal(qMode);
    const fullShape = Array.from(fullShapeTyped);

    let maxDisp = 1e-9;
    for (let i = 0; i < nNodes; i++) {
      const mag = Math.hypot(fullShape[i * 6], fullShape[i * 6 + 1], fullShape[i * 6 + 2]);
      if (mag > maxDisp) maxDisp = mag;
    }

    // Evaluate Taiwan Response Spectrum at periodSec
    const { SaElasticG, SaDesignG, Fu } = specEval.evalSaDesignG(periodSec);
    const SaDesignMS2 = SaDesignG * G_ACCEL;

    // Modal displacement vector under Design Spectrum X & Y: u_k = (Γ_k * Sa_design / ω_k²) * φ_k
    const ampX = (gammaX * SaDesignMS2) / (omega * omega);
    const ampY = (gammaY * SaDesignMS2) / (omega * omega);

    const uModeX = new Float64Array(totalDofs);
    const uModeY = new Float64Array(totalDofs);
    for (let d = 0; d < totalDofs; d++) {
      uModeX[d] = ampX * fullShape[d];
      uModeY[d] = ampY * fullShape[d];
    }

    modalDispXFull.push(uModeX);
    modalDispYFull.push(uModeY);
    modalElForcesX.push(computeElementForcesForVector(uModeX, false));
    modalElForcesY.push(computeElementForcesForVector(uModeY, false));

    // Modal base shear: V_k = effMass * Sa_design (kN)
    const modalBaseShearX = effMassX * SaDesignMS2;
    const modalBaseShearY = effMassY * SaDesignMS2;

    modes.push({
      modeNumber: k + 1,
      omega,
      freqHz,
      periodSec,
      fullShape,
      maxDisp,
      gammaX,
      gammaY,
      gammaZ,
      effMassX,
      effMassY,
      effMassZ,
      massRatioX,
      massRatioY,
      massRatioZ,
      cumMassRatioX: Math.min(100, cumMassRatioX),
      cumMassRatioY: Math.min(100, cumMassRatioY),
      dominantType,
      SaElasticG,
      SaDesignG,
      Fu,
      modalBaseShearX,
      modalBaseShearY,
    });
  }

  const totalCumMassRatioX = Math.min(100, cumMassRatioX);
  const totalCumMassRatioY = Math.min(100, cumMassRatioY);
  const passes90PctMassRule = totalCumMassRatioX >= 90 && totalCumMassRatioY >= 90;

  if (!passes90PctMassRule) {
    warnings.push(
      `累計有效模態質量參與比（X: ${totalCumMassRatioX.toFixed(1)}%、Y: ${totalCumMassRatioY.toFixed(1)}%）低於耐震規範 §3.5 之 90% 門檻，建議增加提取模態階數或啟用剛性橫隔版。`
    );
  }

  // === CQC / SRSS Base Shear & Taiwan Code §3.3 Scaling (111年版: Regular 90% V, Irregular 100% V) ===
  const omegas = modes.map((m) => m.omega);
  const zeta = Math.max(0.005, (model.spectrumConfig.dampingRatioPct || 5) / 100);
  const comboMethod = model.spectrumConfig.modalCombination;

  const VdynRawX_KN = combineModalScalars(
    modes.map((m) => m.modalBaseShearX),
    omegas,
    comboMethod,
    zeta
  );
  const VdynRawY_KN = combineModalScalars(
    modes.map((m) => m.modalBaseShearY),
    omegas,
    comboMethod,
    zeta
  );

  // Static code base shear via Module 01 §2.10 three-level calculation (V, V*, Vm -> Vd)
  const Ta = specEval.mod01Result.empiricalPeriod;
  const t1Dominant = modes[0]?.periodSec ?? Ta;
  const parsedCustomT = model.spectrumConfig.customPeriod?.trim()
    ? Number(model.spectrumConfig.customPeriod.trim())
    : NaN;
  const rawStaticT =
    Number.isFinite(parsedCustomT) && parsedCustomT > 0 ? parsedCustomT : t1Dominant;
  const TstaticUsed = Math.min(rawStaticT, 1.4 * Ta);
  const mod01Static = calculateSpectrum(
    buildModule01SpectrumInput(
      model,
      buildingHeightM,
      storyCountForCode,
      totalSeismicWeightKN,
      TstaticUsed
    )
  );
  const VdesignKN = mod01Static.V * G_ACCEL;
  const VstarKN = mod01Static.VStar * G_ACCEL;
  const VmceKN = mod01Static.Vm * G_ACCEL;
  const VstaticKN = mod01Static.Vd * G_ACCEL;
  const VdriftRefKN = mod01Static.driftForce.vDrift * G_ACCEL;

  // Taiwan Seismic Design Code (111年版) §3.3: Regular >= 0.9 V, Irregular >= 1.0 V
  const minDynamicRatio = model.spectrumConfig.isIrregularBuilding ? 1.0 : 0.9;
  const targetMinV = minDynamicRatio * VstaticKN;

  let scaleFactorX = 1.0;
  let scaleFactorY = 1.0;
  if (model.spectrumConfig.enableCodeBaseShearScaling) {
    if (VdynRawX_KN > 1e-6 && VdynRawX_KN < targetMinV) {
      scaleFactorX = targetMinV / VdynRawX_KN;
    }
    if (VdynRawY_KN > 1e-6 && VdynRawY_KN < targetMinV) {
      scaleFactorY = targetMinV / VdynRawY_KN;
    }
  }

  const VdynScaledX_KN = VdynRawX_KN * scaleFactorX;
  const VdynScaledY_KN = VdynRawY_KN * scaleFactorY;

  // === Combine Nodal Displacements for All 5 Load Cases ===
  const rsaDispXVec = new Float64Array(totalDofs);
  const rsaDispYVec = new Float64Array(totalDofs);
  for (let d = 0; d < totalDofs; d++) {
    const valsX = modalDispXFull.map((u) => u[d]);
    const valsY = modalDispYFull.map((u) => u[d]);
    rsaDispXVec[d] = combineModalScalars(valsX, omegas, comboMethod, zeta) * scaleFactorX;
    rsaDispYVec[d] = combineModalScalars(valsY, omegas, comboMethod, zeta) * scaleFactorY;
  }

  const packDisplacements = (vec: Float64Array): Record<string, NodeDisplacement3D> => {
    const out: Record<string, NodeDisplacement3D> = {};
    for (let i = 0; i < nNodes; i++) {
      const b = i * 6;
      const ux = vec[b];
      const uy = vec[b + 1];
      const uz = vec[b + 2];
      out[model.nodes[i].id] = {
        nodeId: model.nodes[i].id,
        ux,
        uy,
        uz,
        rx: vec[b + 3],
        ry: vec[b + 4],
        rz: vec[b + 5],
        totalTransMm: Math.hypot(ux, uy, uz) * 1000,
      };
    }
    return out;
  };

  // Directional combinations (100% + 30% or SRSS)
  const dirMode = model.spectrumConfig.directionalCombo;
  const comboXYVec = new Float64Array(totalDofs);
  const comboYXVec = new Float64Array(totalDofs);
  for (let d = 0; d < totalDofs; d++) {
    const ex = rsaDispXVec[d];
    const ey = rsaDispYVec[d];
    if (dirMode === 'SRSS_XY') {
      const eComb = Math.hypot(ex, ey);
      comboXYVec[d] = 1.2 * ugFull[d] + eComb;
      comboYXVec[d] = 1.2 * ugFull[d] + eComb;
    } else {
      comboXYVec[d] = 1.2 * ugFull[d] + ex + 0.3 * ey;
      comboYXVec[d] = 1.2 * ugFull[d] + 0.3 * ex + ey;
    }
  }

  const displacements: Record<LoadCaseKey3D, Record<string, NodeDisplacement3D>> = {
    gravity: packDisplacements(ugFull),
    rsa_x: packDisplacements(rsaDispXVec),
    rsa_y: packDisplacements(rsaDispYVec),
    combo_xy: packDisplacements(comboXYVec),
    combo_yx: packDisplacements(comboYXVec),
  };

  // === Combine Element 12 End Forces via CQC / SRSS ===
  const gravityElForces = computeElementForcesForVector(ugFull, true);

  const combineElForcesDir = (
    modalLists: ElementEndForces3D[][],
    scale: number
  ): ElementEndForces3D[] => {
    return assembledElements.map((ae, elIdx) => {
      const combField = (getter: (f: ElementEndForces3D) => number) =>
        combineModalScalars(
          modalLists.map((list) => getter(list[elIdx])),
          omegas,
          comboMethod,
          zeta
        ) * scale;

      const Ni = combField((f) => f.Ni);
      const Nj = combField((f) => f.Nj);
      const Vyi = combField((f) => f.Vyi);
      const Vyj = combField((f) => f.Vyj);
      const Vzi = combField((f) => f.Vzi);
      const Vzj = combField((f) => f.Vzj);
      const Ti = combField((f) => f.Ti);
      const Tj = combField((f) => f.Tj);
      const Myi = combField((f) => f.Myi);
      const Myj = combField((f) => f.Myj);
      const Mzi = combField((f) => f.Mzi);
      const Mzj = combField((f) => f.Mzj);

      return {
        elementId: ae.el.id,
        role: ae.el.role,
        iNodeId: ae.el.iNodeId,
        jNodeId: ae.el.jNodeId,
        length: ae.length,
        Ni,
        Nj,
        Vyi,
        Vyj,
        Vzi,
        Vzj,
        Ti,
        Tj,
        Myi,
        Myj,
        Mzi,
        Mzj,
        maxAxial: Math.max(Ni, Nj),
        maxShear: Math.max(Vyi, Vyj, Vzi, Vzj),
        maxMoment: Math.max(Myi, Myj, Mzi, Mzj),
      };
    });
  };

  const rsaXElForces = combineElForcesDir(modalElForcesX, scaleFactorX);
  const rsaYElForces = combineElForcesDir(modalElForcesY, scaleFactorY);

  const buildComboForces = (wx: number, wy: number): ElementEndForces3D[] =>
    gravityElForces.map((g, idx) => {
      const ex = rsaXElForces[idx];
      const ey = rsaYElForces[idx];
      const mix = (gv: number, xv: number, yv: number) => {
        const seis = dirMode === 'SRSS_XY' ? Math.hypot(xv, yv) : wx * xv + wy * yv;
        return Math.abs(1.2 * gv) + seis;
      };
      const Ni = mix(g.Ni, ex.Ni, ey.Ni);
      const Nj = mix(g.Nj, ex.Nj, ey.Nj);
      const Vyi = mix(g.Vyi, ex.Vyi, ey.Vyi);
      const Vyj = mix(g.Vyj, ex.Vyj, ey.Vyj);
      const Vzi = mix(g.Vzi, ex.Vzi, ey.Vzi);
      const Vzj = mix(g.Vzj, ex.Vzj, ey.Vzj);
      const Ti = mix(g.Ti, ex.Ti, ey.Ti);
      const Tj = mix(g.Tj, ex.Tj, ey.Tj);
      const Myi = mix(g.Myi, ex.Myi, ey.Myi);
      const Myj = mix(g.Myj, ex.Myj, ey.Myj);
      const Mzi = mix(g.Mzi, ex.Mzi, ey.Mzi);
      const Mzj = mix(g.Mzj, ex.Mzj, ey.Mzj);
      return {
        ...g,
        Ni,
        Nj,
        Vyi,
        Vyj,
        Vzi,
        Vzj,
        Ti,
        Tj,
        Myi,
        Myj,
        Mzi,
        Mzj,
        maxAxial: Math.max(Ni, Nj),
        maxShear: Math.max(Vyi, Vyj, Vzi, Vzj),
        maxMoment: Math.max(Myi, Myj, Mzi, Mzj),
      };
    });

  const comboXYElForces = buildComboForces(1.0, 0.3);
  const comboYXElForces = buildComboForces(0.3, 1.0);

  const elementForces: Record<LoadCaseKey3D, ElementEndForces3D[]> = {
    gravity: gravityElForces,
    rsa_x: rsaXElForces,
    rsa_y: rsaYElForces,
    combo_xy: comboXYElForces,
    combo_yx: comboYXElForces,
  };

  // === Story-by-Story Response (Exact Per-Mode Story Shear, Drift & Floor Torsion -> CQC/SRSS) ===
  const elevatedZs = uniqueZs.filter((z) => z > baseZ + 0.1);
  const stories: StoryResponseRow3D[] = elevatedZs.map((zLevel, sIdx) => {
    const prevZ = sIdx === 0 ? baseZ : elevatedZs[sIdx - 1];
    const storyH = Math.max(0.5, zLevel - prevZ);
    const floorNodesIdx = model.nodes
      .map((n, idx) => ({ n, idx }))
      .filter(({ n }) => Math.abs(n.z - zLevel) < 0.15);
    const prevNodesIdx = model.nodes
      .map((n, idx) => ({ n, idx }))
      .filter(({ n }) => Math.abs(n.z - prevZ) < 0.15);

    const matchedDiaph = activeDiaphragms.find((d) => Math.abs(d.elevationM - zLevel) < 0.15);
    const storyWeightKN = floorNodesIdx.reduce((acc, { idx }) => acc + nodeWeightKN[idx], 0);

    let comX = matchedDiaph?.xc ?? 0;
    let comY = matchedDiaph?.yc ?? 0;
    if (!matchedDiaph && floorNodesIdx.length > 0) {
      if (storyWeightKN > 1e-6) {
        comX =
          floorNodesIdx.reduce((acc, { n, idx }) => acc + n.x * nodeWeightKN[idx], 0) /
          storyWeightKN;
        comY =
          floorNodesIdx.reduce((acc, { n, idx }) => acc + n.y * nodeWeightKN[idx], 0) /
          storyWeightKN;
      } else {
        comX = floorNodesIdx.reduce((acc, { n }) => acc + n.x, 0) / floorNodesIdx.length;
        comY = floorNodesIdx.reduce((acc, { n }) => acc + n.y, 0) / floorNodesIdx.length;
      }
    }

    // Per-mode story shear = sum of inertial forces of all nodes at z >= zLevel
    const modeStoryShearX: number[] = [];
    const modeStoryShearY: number[] = [];
    const modeAvgDispX: number[] = [];
    const modeAvgDispY: number[] = [];
    const modeDriftX: number[] = [];
    const modeDriftY: number[] = [];
    const modeRotZX: number[] = [];
    const modeRotZY: number[] = [];

    for (let k = 0; k < modes.length; k++) {
      const mode = modes[k];
      const SaMS2 = mode.SaDesignG * G_ACCEL;
      let vx = 0;
      let vy = 0;
      for (let i = 0; i < nNodes; i++) {
        if (model.nodes[i].z >= zLevel - 0.15 && nodeWeightKN[i] > 0) {
          const mNode = nodeWeightKN[i] / G_ACCEL;
          vx += mNode * mode.gammaX * mode.fullShape[i * 6] * SaMS2;
          vy += mNode * mode.gammaY * mode.fullShape[i * 6 + 1] * SaMS2;
        }
      }
      modeStoryShearX.push(vx);
      modeStoryShearY.push(vy);

      const uModeX = modalDispXFull[k];
      const uModeY = modalDispYFull[k];
      const avgTopX =
        floorNodesIdx.length > 0
          ? floorNodesIdx.reduce((s, { idx }) => s + uModeX[idx * 6], 0) / floorNodesIdx.length
          : 0;
      const avgBotX =
        prevNodesIdx.length > 0
          ? prevNodesIdx.reduce((s, { idx }) => s + uModeX[idx * 6], 0) / prevNodesIdx.length
          : 0;
      const avgTopY =
        floorNodesIdx.length > 0
          ? floorNodesIdx.reduce((s, { idx }) => s + uModeY[idx * 6 + 1], 0) /
            floorNodesIdx.length
          : 0;
      const avgBotY =
        prevNodesIdx.length > 0
          ? prevNodesIdx.reduce((s, { idx }) => s + uModeY[idx * 6 + 1], 0) /
            prevNodesIdx.length
          : 0;

      const rotX = matchedDiaph
        ? uModeX[matchedDiaph.nodeIndices[0] * 6 + 5]
        : floorNodesIdx.length > 0
          ? floorNodesIdx.reduce((s, { idx }) => s + uModeX[idx * 6 + 5], 0) / floorNodesIdx.length
          : 0;
      const rotY = matchedDiaph
        ? uModeY[matchedDiaph.nodeIndices[0] * 6 + 5]
        : floorNodesIdx.length > 0
          ? floorNodesIdx.reduce((s, { idx }) => s + uModeY[idx * 6 + 5], 0) / floorNodesIdx.length
          : 0;

      modeAvgDispX.push(avgTopX);
      modeAvgDispY.push(avgTopY);
      modeDriftX.push((avgTopX - avgBotX) / storyH);
      modeDriftY.push((avgTopY - avgBotY) / storyH);
      modeRotZX.push(rotX);
      modeRotZY.push(rotY);
    }

    const shearX_KN =
      combineModalScalars(modeStoryShearX, omegas, comboMethod, zeta) * scaleFactorX;
    const shearY_KN =
      combineModalScalars(modeStoryShearY, omegas, comboMethod, zeta) * scaleFactorY;
    const dispX_mm =
      combineModalScalars(modeAvgDispX, omegas, comboMethod, zeta) * scaleFactorX * 1000;
    const dispY_mm =
      combineModalScalars(modeAvgDispY, omegas, comboMethod, zeta) * scaleFactorY * 1000;
    const driftRatioX =
      combineModalScalars(modeDriftX, omegas, comboMethod, zeta) * scaleFactorX;
    const driftRatioY =
      combineModalScalars(modeDriftY, omegas, comboMethod, zeta) * scaleFactorY;
    const rotZX = combineModalScalars(modeRotZX, omegas, comboMethod, zeta) * scaleFactorX;
    const rotZY = combineModalScalars(modeRotZY, omegas, comboMethod, zeta) * scaleFactorY;
    const rotZ_mrad = Math.max(rotZX, rotZY) * 1000;

    return {
      levelIndex: sIdx + 1,
      label: matchedDiaph?.label ?? (sIdx === elevatedZs.length - 1 ? 'RF' : `${sIdx + 2}F`),
      elevationM: zLevel,
      storyHeightM: storyH,
      storyWeightKN,
      isRigidDiaphragm: Boolean(matchedDiaph),
      centerOfMassX: comX,
      centerOfMassY: comY,
      rotZ_mrad,
      shearX_KN,
      shearY_KN,
      dispX_mm,
      dispY_mm,
      driftRatioX,
      driftRatioY,
      driftOkX: driftRatioX <= 0.005,
      driftOkY: driftRatioY <= 0.005,
    };
  });

  const maxDriftRatio = stories.reduce(
    (acc, s) => Math.max(acc, s.driftRatioX, s.driftRatioY),
    0
  );
  if (maxDriftRatio > 0.005) {
    warnings.push(
      `最大層間變位角達 ${(maxDriftRatio * 1000).toFixed(2)}‰（超過台灣耐震規範 5.0‰ 限值），建議加大柱斷面或配置斜撐。`
    );
  }

  const maxGravityDispMm = Math.max(
    0,
    ...Object.values(displacements.gravity).map((d) => d.totalTransMm)
  );
  const maxComboDispMm = Math.max(
    0,
    ...Object.values(displacements.combo_xy).map((d) => d.totalTransMm),
    ...Object.values(displacements.combo_yx).map((d) => d.totalTransMm)
  );
  const maxElementMomentKNm = Math.max(
    0,
    ...comboXYElForces.map((f) => f.maxMoment),
    ...comboYXElForces.map((f) => f.maxMoment)
  );

  const tEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    result: {
      totalNodes: nNodes,
      totalElements: assembledElements.length,
      totalDofs,
      freeDofs: nFree,
      masterMassDofs: nMaster,
      activeRigidDiaphragms: activeDiaphragms.length,
      totalSeismicWeightKN,
      buildingHeightM,
      modes,
      totalCumMassRatioX,
      totalCumMassRatioY,
      passes90PctMassRule,
      spectrumSummary: {
        locationLabel: specEval.mod01Result.locationLabel,
        soilLabel: specEval.mod01Result.soilLabel,
        isTaipei: specEval.mod01Result.isTaipei,
        Sds: specEval.mod01Result.Sds,
        Sd1: specEval.mod01Result.Sd1,
        T0: specEval.mod01Result.T0Damped,
        Sms: specEval.mod01Result.Sms,
        Sm1: specEval.mod01Result.Sm1,
        T0Mce: specEval.mod01Result.T0MceDamped,
        faD: specEval.mod01Result.faD,
        fvD: specEval.mod01Result.fvD,
        bs: specEval.mod01Result.bs,
        b1: specEval.mod01Result.b1,
        nearFaultActive: specEval.mod01Result.nearFaultActive,
        nearFaultSummary: specEval.nearFaultSummary,
        I: specEval.mod01Result.importanceFactor,
        R: specEval.mod01Result.R,
        Ra: specEval.mod01Result.Ra,
        alphaY: specEval.mod01Result.alphaY,
        dampingPct: specEval.mod01Result.dampingRatio,
        Ta,
        TstaticUsed,
        VdesignKN,
        VstarKN,
        VmceKN,
        controllingStaticKey: mod01Static.controllingKey,
        controllingStaticLabel: mod01Static.controllingFormula,
        VstaticKN,
        VdriftRefKN,
        VdynRawX_KN,
        VdynRawY_KN,
        minDynamicRatio,
        scaleFactorX,
        scaleFactorY,
        VdynScaledX_KN,
        VdynScaledY_KN,
        curve: specEval.curve,
      },
      displacements,
      elementForces,
      stories,
      maxDriftRatio,
      maxGravityDispMm,
      maxComboDispMm,
      maxElementMomentKNm,
      solveTimeMs: Math.max(1, Math.round(tEnd - tStart)),
      warnings,
    },
    error: null,
  };
}
