import type {
  FrameAnalysisResult,
  PolySegment,
  RedundantSpec,
  SupportType,
} from '../types/frame';
import { getActiveNodeSprings, getSupportRestraints } from './femEngine';
import {
  cleanZero,
  combinePiecewise,
  formatPiecewiseLatex,
  integratePiecewiseProduct,
  solveLinearSystem,
} from './matrixMath';
import type { TrussCastiglianoEffects } from './trussCastiglianoSolver';

export interface FrameCastiglianoMemberRow {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  length: number;
  iRel: number;
  aRel: number;
  isRigid: boolean;
  isAxial: boolean;
  /** Uniform temperature rise ΔT_m (°C) */
  tempUniformC: number;
  /** Section temperature gradient ΔT_g = T_bottom - T_top (°C) */
  tempGradC: number;
  /** Section depth h (m) */
  depthM: number;
  /** Fabrication length error e0 (mm) */
  errorMm: number;
  /** Final superposed bending moment polynomial M(x) (or axial polynomial N(x) for pure axial bar) */
  finalMPoly: PolySegment[];
  finalMLatex: string;
  /** Final superposed axial force polynomial N(x) */
  finalNPoly: PolySegment[];
  /** Final member end moments (CW+ convention, matching ForceEnergyDerivation.endMoments) */
  mij: number;
  mji: number;
  /** Peak bending moment (for beams/frames) or axial force (for axial bars) */
  maxAbsM: number;
  axialForce: number;
}

export interface FrameCastiglianoReactionRow {
  nodeId: string;
  support: SupportType;
  hasSpring: boolean;
  rx: number;
  ry: number;
  mz: number;
}

export interface FrameCastiglianoResult {
  applicable: boolean;
  reason?: string;
  indeterminacy: number;
  redundants: Array<RedundantSpec & { generalizedValue: number; baseValue: number }>;
  /** Flexibility matrix δ_ij (actual physical units, i.e. deltaMatrixEI / baseEI) */
  flexMatrix: number[][];
  /** Flexibility matrix multiplied by EI_0 (δ_ij * EI_0) */
  flexMatrixEI: number[][];
  /** External load primary displacement Δ_{i0} (actual physical units) */
  deltaLoad: number[];
  /** Section temperature gradient displacement Δ_{iT,bend} = Σ ∫ m_i (α ΔT_g / h) dx */
  deltaTempBend: number[];
  /** Uniform axial temperature displacement Δ_{iT,axial} = Σ ∫ n_i (α ΔT_m) dx */
  deltaTempAxial: number[];
  /** Total thermal displacement Δ_{iT} = Δ_{iT,bend} + Δ_{iT,axial} */
  deltaTemp: number[];
  /** Fabrication length error displacement Δ_{ie} = Σ (1/L ∫ n_i dx) · e_0 */
  deltaError: number[];
  /** Support prescribed displacement work Δ_{i,sup} = δW*_ext,i (RHS contribution) */
  deltaSupport: number[];
  /** Right-hand side of [δ]{X} = {rhs}, i.e. Δ_sup - Δ_0 - Δ_T - Δ_e */
  rhs: number[];
  /** Solved generalized redundant vector {X} */
  solvedX: number[];
  /** Whether any non-zero generalized effect (settlement, thermal, fabrication error) is active */
  hasActiveEffects: boolean;
  /** Final member rows (with superposed M(x), N(x), end moments) */
  memberRows: FrameCastiglianoMemberRow[];
  /** Final bending moment polynomials by memberId (ready for ForceEnergyStepDiagramSvg) */
  finalMPolysByMember: Record<string, PolySegment[]>;
  /** Final support reactions at all supported / spring-supported nodes */
  finalReactions: FrameCastiglianoReactionRow[];
  /** Global equilibrium check residual against the balanced primary structure */
  equilibriumResidual: { sumFx: number; sumFy: number; sumMz: number };
}

function integrateSinglePoly(segs: PolySegment[]): number {
  if (segs.length === 0) return 0;
  const x0 = segs[0].x0;
  const x1 = segs[segs.length - 1].x1;
  return integratePiecewiseProduct(segs, [{ x0, x1, coeffs: [1] }]).total;
}

function sampleMaxAbsPoly(segs: PolySegment[]): number {
  let maxVal = 0;
  for (const s of segs) {
    const steps = 16;
    for (let k = 0; k <= steps; k++) {
      const x = s.x0 + ((s.x1 - s.x0) * k) / steps;
      let val = 0;
      let xp = 1;
      for (let p = 0; p < s.coeffs.length; p++) {
        val += s.coeffs[p] * xp;
        xp *= x;
      }
      if (Math.abs(val) > maxVal) maxVal = Math.abs(val);
    }
  }
  return cleanZero(maxVal, 1e-6);
}

/**
 * Generalized Castigliano's Second Theorem solver for planar beams, frames, and composite structures.
 * Solves:
 *   [δ]{X} = {Δ_sup} - {Δ_0} - {Δ_T,bend} - {Δ_T,axial} - {Δ_e}
 * where:
 *   - δ_ij = ∫ m_i m_j / (EI) dx + Σ ∫ n_i n_j / (EA) dx + Σ r_{s,i} r_{s,j} / k_s
 *   - Δ_0,i = ∫ m_i M_0 / (EI) dx + Σ ∫ n_i N_0 / (EA) dx + Σ r_{s,i} R_{s,0} / k_s
 *   - Δ_T,bend,i = Σ ∫ m_i (α ΔT_g / h) dx, with ΔT_g = T_bottom - T_top (°C)
 *   - Δ_T,axial,i = Σ ∫ n_i (α ΔT_m) dx, with ΔT_m = uniform temperature rise (°C)
 *   - Δ_e,i = Σ (1/L ∫ n_i dx) · e_0, with e_0 = fabrication length error (m)
 *   - Δ_sup,i = δ_self,i + Σ_{p ∈ retained} (r_{px,i} u_p + r_{py,i} v_p + r_{pmz,i} θ_p)
 */
export function solveFrameGeneralizedCastigliano(
  result: FrameAnalysisResult,
  effects: TrussCastiglianoEffects
): FrameCastiglianoResult {
  const fe = result.forceEnergy;
  const baseEI = Math.max(1e-6, result.model.baseEI);

  const emptyResult = (reason: string): FrameCastiglianoResult => ({
    applicable: false,
    reason,
    indeterminacy: fe.indeterminacy,
    redundants: [],
    flexMatrix: [],
    flexMatrixEI: [],
    deltaLoad: [],
    deltaTempBend: [],
    deltaTempAxial: [],
    deltaTemp: [],
    deltaError: [],
    deltaSupport: [],
    rhs: [],
    solvedX: [],
    hasActiveEffects: false,
    memberRows: [],
    finalMPolysByMember: {},
    finalReactions: [],
    equilibriumResidual: { sumFx: 0, sumFy: 0, sumMz: 0 },
  });

  if (!fe.applicable) {
    return emptyResult(
      fe.warning ?? '目前結構無法自動建立靜定基本結構，無法執行廣義卡二定理求解，請改選贅力組合或參考位移法。'
    );
  }

  const r = fe.redundants.length;
  if (r <= 0) {
    return emptyResult(
      '本結構目前為靜定結構（靜不定度 r = 0），無多餘贅力；支承沉陷、溫差或製作誤差僅引起自由剛體變形，不會產生額外自應力。'
    );
  }

  const alpha = Number.isFinite(effects.alpha) ? effects.alpha : 1.2e-5;
  const primaryReactions = fe.primarySupportReactions ?? {};
  const unitReactions = fe.unitSupportReactions ?? [];
  const primaryEnds = fe.primaryMemberEndMoments ?? {};
  const unitEnds = fe.unitMemberEndMoments ?? [];
  const primaryAxial = fe.primaryAxialPolys ?? {};
  const unitAxial = fe.unitAxialPolys ?? [];

  const flexMatrixEI = fe.deltaMatrixEI.map((row) => [...row]);
  const flexMatrix = flexMatrixEI.map((row) => row.map((v) => v / baseEI));
  const deltaLoad = fe.delta0VectorEI.map((v) => v / baseEI);
  const deltaTempBend = new Array<number>(r).fill(0);
  const deltaTempAxial = new Array<number>(r).fill(0);
  const deltaError = new Array<number>(r).fill(0);
  const deltaSupport = new Array<number>(r).fill(0);

  let hasActiveEffects = false;

  // Check if any user effect is non-zero
  for (const d of Object.values(effects.supportDisplacementsMm)) {
    if (
      Math.abs(d.dx || 0) > 1e-12 ||
      Math.abs(d.dy || 0) > 1e-12 ||
      Math.abs(d.thetaMrad || 0) > 1e-12
    ) {
      hasActiveEffects = true;
    }
  }
  for (const v of Object.values(effects.memberTempC)) {
    if (Math.abs(v || 0) > 1e-12) hasActiveEffects = true;
  }
  for (const v of Object.values(effects.memberTempGradC ?? {})) {
    if (Math.abs(v || 0) > 1e-12) hasActiveEffects = true;
  }
  for (const v of Object.values(effects.memberErrorsMm)) {
    if (Math.abs(v || 0) > 1e-12) hasActiveEffects = true;
  }

  // Compute thermal gradient, uniform thermal, fabrication error, and prescribed support displacement terms
  for (let i = 0; i < r; i++) {
    const red = fe.redundants[i];

    // 1. Member thermal gradient (bending curvature) & uniform axial temperature & fabrication length error
    let dTBend = 0;
    let dTAxial = 0;
    let dErr = 0;

    for (const mf of fe.memberFunctions) {
      const mId = mf.memberId;
      const L = Math.max(1e-9, mf.length);

      // 1a. Section temperature gradient ΔT_g = T_bottom - T_top (°C) -> κ_T = α ΔT_g / h (positive = bottom hotter = positive M curvature)
      const dTg = effects.memberTempGradC?.[mId] ?? 0;
      const hM = Math.max(1e-3, effects.memberDepthM?.[mId] ?? 0.5);
      if (!mf.isAxial && Math.abs(dTg) > 1e-12) {
        const miPoly = mf.miPolys[i] ?? [];
        const intMi = integrateSinglePoly(miPoly);
        dTBend += intMi * ((alpha * dTg) / hM);
      }

      // 1b. Uniform temperature rise ΔT_m (°C) -> ε_T = α ΔT_m (tension+ axial elongation)
      const dTm = effects.memberTempC[mId] ?? 0;
      const e0M = (effects.memberErrorsMm[mId] ?? 0) / 1000;
      if (Math.abs(dTm) > 1e-12 || Math.abs(e0M) > 1e-12) {
        const niPoly = unitAxial[i]?.[mId] ?? (mf.isAxial ? mf.miPolys[i] ?? [] : []);
        const intNi = integrateSinglePoly(niPoly);
        if (Math.abs(dTm) > 1e-12) {
          dTAxial += intNi * alpha * dTm;
        }
        if (Math.abs(e0M) > 1e-12) {
          dErr += (intNi / L) * e0M;
        }
      }
    }

    deltaTempBend[i] = cleanZero(dTBend, 1e-12);
    deltaTempAxial[i] = cleanZero(dTAxial, 1e-12);
    deltaError[i] = cleanZero(dErr, 1e-12);

    // 2. Support displacement complementary virtual work δW*_ext,i
    let dSup = 0;
    // 2a. Released support/spring DOF itself (virtual force = +1 in +X / +Y / +CCW)
    const selfDisp = effects.supportDisplacementsMm[red.targetId];
    if (selfDisp) {
      if (red.kind === 'support_rx' || red.kind === 'spring_kx') {
        dSup += (selfDisp.dx || 0) / 1000;
      } else if (red.kind === 'support_ry' || red.kind === 'spring_ky') {
        dSup += (selfDisp.dy || 0) / 1000;
      } else if (red.kind === 'support_mz' || red.kind === 'spring_ktheta') {
        dSup += (selfDisp.thetaMrad || 0) / 1000;
      }
    }
    // 2b. All retained supports (virtual reactions r_{px,i}, r_{py,i}, r_{pmz,i} in +X / +Y / +CCW)
    const urMap = unitReactions[i] ?? {};
    for (const [nodeId, disp] of Object.entries(effects.supportDisplacementsMm)) {
      const ur = urMap[nodeId];
      if (!ur) continue;
      dSup +=
        ur.rx * ((disp.dx || 0) / 1000) +
        ur.ry * ((disp.dy || 0) / 1000) +
        ur.mz * ((disp.thetaMrad || 0) / 1000);
    }

    deltaSupport[i] = cleanZero(dSup, 1e-12);
  }

  const deltaTemp = deltaTempBend.map((v, i) => cleanZero(v + deltaTempAxial[i], 1e-12));
  const rhs = deltaSupport.map((dSup, i) =>
    cleanZero(dSup - deltaLoad[i] - deltaTemp[i] - deltaError[i], 1e-12)
  );

  // Solve [δ]{X} = {rhs} (scale both sides by baseEI for better numerical conditioning)
  const rhsEI = rhs.map((v) => v * baseEI);
  const sol = solveLinearSystem(flexMatrixEI, rhsEI);
  if (!sol) {
    return emptyResult('廣義卡二柔度矩陣 [δ] 奇異，無法求解，請確認贅力組合是否線性獨立。');
  }
  const solvedX = sol.map((v) => cleanZero(v, 1e-6));

  const redundants = fe.redundants.map((red, idx) => ({
    ...red,
    baseValue: red.solvedValue,
    generalizedValue: solvedX[idx],
    solvedValue: solvedX[idx],
  }));

  // Superpose final M(x), N(x), and end moments
  const memberRows: FrameCastiglianoMemberRow[] = [];
  const finalMPolysByMember: Record<string, PolySegment[]> = {};

  for (const mf of fe.memberFunctions) {
    const mId = mf.memberId;
    const mItems: Array<{ weight: number; segs: PolySegment[] }> = [{ weight: 1, segs: mf.m0Poly }];
    for (let k = 0; k < r; k++) {
      mItems.push({ weight: solvedX[k], segs: mf.miPolys[k] ?? [] });
    }
    const finalMPoly = combinePiecewise(mItems);
    finalMPolysByMember[mId] = finalMPoly;

    const n0Segs = primaryAxial[mId] ?? (mf.isAxial ? mf.m0Poly : []);
    const nItems: Array<{ weight: number; segs: PolySegment[] }> = [{ weight: 1, segs: n0Segs }];
    for (let k = 0; k < r; k++) {
      const nkSegs = unitAxial[k]?.[mId] ?? (mf.isAxial ? mf.miPolys[k] ?? [] : []);
      nItems.push({ weight: solvedX[k], segs: nkSegs });
    }
    const finalNPoly = combinePiecewise(nItems);

    let mij = primaryEnds[mId]?.mij ?? 0;
    let mji = primaryEnds[mId]?.mji ?? 0;
    for (let k = 0; k < r; k++) {
      mij += solvedX[k] * (unitEnds[k]?.[mId]?.mij ?? 0);
      mji += solvedX[k] * (unitEnds[k]?.[mId]?.mji ?? 0);
    }

    const avgN = mf.length > 1e-9 ? integrateSinglePoly(finalNPoly) / mf.length : 0;

    memberRows.push({
      memberId: mId,
      startNodeId: mf.startNodeId,
      endNodeId: mf.endNodeId,
      length: mf.length,
      iRel: mf.iRel,
      aRel: mf.aRel ?? 1,
      isRigid: Boolean(mf.isRigid),
      isAxial: Boolean(mf.isAxial),
      tempUniformC: effects.memberTempC[mId] ?? 0,
      tempGradC: effects.memberTempGradC?.[mId] ?? 0,
      depthM: effects.memberDepthM?.[mId] ?? 0.5,
      errorMm: effects.memberErrorsMm[mId] ?? 0,
      finalMPoly,
      finalMLatex: mf.isAxial
        ? `N = ${formatPiecewiseLatex(finalMPoly, 3)}`
        : formatPiecewiseLatex(finalMPoly, 2),
      finalNPoly,
      mij: cleanZero(mij, 1e-5),
      mji: cleanZero(mji, 1e-5),
      maxAbsM: mf.isAxial ? 0 : sampleMaxAbsPoly(finalMPoly),
      axialForce: cleanZero(avgN, 1e-4),
    });
  }

  // Superpose final support reactions at every supported or spring-supported node
  const modelNodeMap = new Map(result.model.nodes.map((n) => [n.id, n]));
  const finalReactions: FrameCastiglianoReactionRow[] = [];

  for (const nr of result.nodes) {
    const mn = modelNodeMap.get(nr.nodeId);
    const [rxRest, ryRest, mzRest] = getSupportRestraints(nr.support);
    const [kx, ky, kt] = mn ? getActiveNodeSprings(mn) : [0, 0, 0];
    const hasSupport = rxRest || ryRest || mzRest;
    const hasSpring = kx > 0 || ky > 0 || kt > 0;
    if (!hasSupport && !hasSpring) continue;

    let rx = primaryReactions[nr.nodeId]?.rx ?? 0;
    let ry = primaryReactions[nr.nodeId]?.ry ?? 0;
    let mz = primaryReactions[nr.nodeId]?.mz ?? 0;

    for (let k = 0; k < r; k++) {
      const red = fe.redundants[k];
      const ur = unitReactions[k]?.[nr.nodeId];
      if (ur) {
        rx += solvedX[k] * ur.rx;
        ry += solvedX[k] * ur.ry;
        mz += solvedX[k] * ur.mz;
      }
      if (red.targetId === nr.nodeId) {
        if (red.kind === 'support_rx' || red.kind === 'spring_kx') rx += solvedX[k];
        else if (red.kind === 'support_ry' || red.kind === 'spring_ky') ry += solvedX[k];
        else if (red.kind === 'support_mz' || red.kind === 'spring_ktheta') mz += solvedX[k];
      }
    }

    finalReactions.push({
      nodeId: nr.nodeId,
      support: nr.support,
      hasSpring,
      rx: cleanZero(rx, 1e-5),
      ry: cleanZero(ry, 1e-5),
      mz: cleanZero(mz, 1e-5),
    });
  }

  // Global equilibrium check: compare total superposed reactions against balanced primary0 reactions
  const nodeCoordMap = new Map(result.nodes.map((n) => [n.nodeId, { x: n.x, y: n.y }]));
  let diffFx = 0;
  let diffFy = 0;
  let diffMz = 0;
  for (const fr of finalReactions) {
    const p0 = primaryReactions[fr.nodeId] ?? { rx: 0, ry: 0, mz: 0 };
    const coord = nodeCoordMap.get(fr.nodeId) ?? { x: 0, y: 0 };
    const drx = fr.rx - p0.rx;
    const dry = fr.ry - p0.ry;
    const dmz = fr.mz - p0.mz;
    diffFx += drx;
    diffFy += dry;
    diffMz += dmz + coord.x * dry - coord.y * drx;
  }

  return {
    applicable: true,
    indeterminacy: r,
    redundants,
    flexMatrix,
    flexMatrixEI,
    deltaLoad,
    deltaTempBend,
    deltaTempAxial,
    deltaTemp,
    deltaError,
    deltaSupport,
    rhs,
    solvedX,
    hasActiveEffects,
    memberRows,
    finalMPolysByMember,
    finalReactions,
    equilibriumResidual: {
      sumFx: cleanZero(diffFx, 1e-5),
      sumFy: cleanZero(diffFy, 1e-5),
      sumMz: cleanZero(diffMz, 1e-5),
    },
  };
}
