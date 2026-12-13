import type {
  FrameModel,
  MemberFemStepDetail,
  MemberResult,
  MomentDistributionDerivation,
  SyntheticMdColumn,
  SyntheticMdDisplacementStep,
  SyntheticMdEquation,
  SyntheticMdJointUnknown,
  SyntheticMdPropagationStep,
  SyntheticMdSeedVar,
  SyntheticMdSwayFemMemberStep,
  SyntheticMdSwayModeParam,
  SyntheticMdTableRow,
} from '../types/frame';
import {
  computeMemberFlexuralParams,
  getActiveNodeSprings,
  getSupportRestraints,
  releaseHasShear,
  solveFrameDSM,
} from './femEngine';
import { buildMemberFemDetail } from './femDetailBuilder';
import { cleanZero, fmtNum, solveLinearSystem, zeros } from './matrixMath';
import {
  buildRigidKinematicReduction,
  computeSwayExternalRhs,
  computeSwaySpringMatrix,
  extractSwayModes,
} from './slopeDeflectionSolver';

interface EndDescriptor {
  key: string; // e.g., "BA" or "S_B" for rotational spring
  memberId: string;
  nodeId: string;
  farNodeId: string;
  isStart: boolean;
  farKey: string;
  length: number;
  iRel: number;
  isRigid: boolean;
  isAxial?: boolean;
  kRel: number; // relative K / EI_0 (4*I/L, 3*I/L, 1*I/L, or k_theta/EI_0)
  coFactor: number; // 0.5, -1, or 0
  df: number;
  isPinModified: boolean;
  isHingedAtThisEnd: boolean;
  isSpring?: boolean;
  springKtheta?: number;
  semiRigidStiffCoeff?: number;
  semiRigidFixity?: number;
}

/** Exact affine symbolic expression: constTerm + sum(xCoeffs[p] * x_p) + sum(sCoeffs[s] * S_s) */
interface AffineExpr {
  constTerm: number;
  xCoeffs: number[];
  sCoeffs: number[];
}

const CIRCLED_NUMS = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';

function arrowBadge(index: number): string {
  if (index >= 1 && index <= CIRCLED_NUMS.length) {
    return CIRCLED_NUMS[index - 1];
  }
  return `(${index})`;
}

function affineZero(nS: number): AffineExpr {
  return { constTerm: 0, xCoeffs: [], sCoeffs: new Array<number>(nS).fill(0) };
}

function affineConst(c: number, nS: number): AffineExpr {
  return { constTerm: cleanZero(c, 1e-10), xCoeffs: [], sCoeffs: new Array<number>(nS).fill(0) };
}

function affineSeed(seedIdx: number, coeff: number, nS: number): AffineExpr {
  const xCoeffs = new Array<number>(seedIdx + 1).fill(0);
  xCoeffs[seedIdx] = cleanZero(coeff, 1e-10);
  return { constTerm: 0, xCoeffs, sCoeffs: new Array<number>(nS).fill(0) };
}

function affineAdd(a: AffineExpr, b: AffineExpr): AffineExpr {
  const lenX = Math.max(a.xCoeffs.length, b.xCoeffs.length);
  const lenS = Math.max(a.sCoeffs.length, b.sCoeffs.length);
  const xCoeffs = new Array<number>(lenX).fill(0);
  const sCoeffs = new Array<number>(lenS).fill(0);
  for (let i = 0; i < lenX; i++) {
    xCoeffs[i] = cleanZero((a.xCoeffs[i] ?? 0) + (b.xCoeffs[i] ?? 0), 1e-10);
  }
  for (let i = 0; i < lenS; i++) {
    sCoeffs[i] = cleanZero((a.sCoeffs[i] ?? 0) + (b.sCoeffs[i] ?? 0), 1e-10);
  }
  return {
    constTerm: cleanZero(a.constTerm + b.constTerm, 1e-10),
    xCoeffs,
    sCoeffs,
  };
}

function affineSub(a: AffineExpr, b: AffineExpr): AffineExpr {
  return affineAdd(a, affineScale(b, -1));
}

function affineScale(a: AffineExpr, k: number): AffineExpr {
  return {
    constTerm: cleanZero(a.constTerm * k, 1e-10),
    xCoeffs: a.xCoeffs.map((v) => cleanZero(v * k, 1e-10)),
    sCoeffs: a.sCoeffs.map((v) => cleanZero(v * k, 1e-10)),
  };
}

function affineMaxAbsCoeff(a: AffineExpr): number {
  let m = 0;
  for (const v of a.xCoeffs) m = Math.max(m, Math.abs(v));
  for (const v of a.sCoeffs) m = Math.max(m, Math.abs(v));
  return m;
}

function affineEval(a: AffineExpr, xVals: number[], sVals: number[]): number {
  let sum = a.constTerm;
  for (let i = 0; i < a.xCoeffs.length; i++) {
    sum += a.xCoeffs[i] * (xVals[i] ?? 0);
  }
  for (let i = 0; i < a.sCoeffs.length; i++) {
    sum += a.sCoeffs[i] * (sVals[i] ?? 0);
  }
  return cleanZero(sum, 1e-7);
}

/** Format a number cleanly without trailing zeros (exact integer when close to int) */
function fmtCleanCoeff(val: number, decimals = 3): string {
  const c = cleanZero(val, 1e-6);
  if (Math.abs(c - Math.round(c)) < 1e-5) {
    return String(Math.round(c));
  }
  return fmtNum(c, decimals);
}

function formatAffineLatex(
  expr: AffineExpr,
  xSymbolsLatex: string[],
  sSymbolsLatex: string[],
  decimals = 3
): string {
  const parts: string[] = [];
  const pushVarTerm = (coeff: number, sym: string) => {
    const c = cleanZero(coeff, 1e-6);
    if (c === 0) return;
    const absC = Math.abs(c);
    const coeffStr = Math.abs(absC - 1) < 1e-5 ? '' : `${fmtCleanCoeff(absC, decimals)}\\,`;
    const term = `${coeffStr}${sym}`;
    if (parts.length === 0) {
      parts.push(c < 0 ? `-${term}` : term);
    } else {
      parts.push(c < 0 ? `- ${term}` : `+ ${term}`);
    }
  };

  for (let i = 0; i < xSymbolsLatex.length; i++) {
    pushVarTerm(expr.xCoeffs[i] ?? 0, xSymbolsLatex[i]);
  }
  for (let s = 0; s < sSymbolsLatex.length; s++) {
    pushVarTerm(expr.sCoeffs[s] ?? 0, sSymbolsLatex[s]);
  }
  const cConst = cleanZero(expr.constTerm, 1e-6);
  if (cConst !== 0) {
    const absConst = Math.abs(cConst);
    const constStr = fmtCleanCoeff(absConst, decimals);
    if (parts.length === 0) {
      parts.push(cConst < 0 ? `-${constStr}` : constStr);
    } else {
      parts.push(cConst < 0 ? `- ${constStr}` : `+ ${constStr}`);
    }
  }
  return parts.length === 0 ? '0' : parts.join(' ');
}

function formatAffinePlain(
  expr: AffineExpr,
  xSymbolsPlain: string[],
  sSymbolsPlain: string[],
  decimals = 2
): string {
  const parts: string[] = [];
  const pushVarTerm = (coeff: number, sym: string) => {
    const c = cleanZero(coeff, 1e-6);
    if (c === 0) return;
    const absC = Math.abs(c);
    const coeffStr = Math.abs(absC - 1) < 1e-5 ? '' : fmtCleanCoeff(absC, decimals);
    const term = `${coeffStr}${sym}`;
    if (parts.length === 0) {
      parts.push(c < 0 ? `-${term}` : term);
    } else {
      parts.push(c < 0 ? ` - ${term}` : ` + ${term}`);
    }
  };

  for (let i = 0; i < xSymbolsPlain.length; i++) {
    pushVarTerm(expr.xCoeffs[i] ?? 0, xSymbolsPlain[i]);
  }
  for (let s = 0; s < sSymbolsPlain.length; s++) {
    pushVarTerm(expr.sCoeffs[s] ?? 0, sSymbolsPlain[s]);
  }
  const cConst = cleanZero(expr.constTerm, 1e-6);
  if (cConst !== 0) {
    const absConst = Math.abs(cConst);
    const constStr = fmtCleanCoeff(absConst, decimals);
    if (parts.length === 0) {
      parts.push(cConst < 0 ? `-${constStr}` : constStr);
    } else {
      parts.push(cConst < 0 ? ` - ${constStr}` : ` + ${constStr}`);
    }
  }
  return parts.length === 0 ? '0' : parts.join('');
}

/**
 * Pick a textbook-clean scale factor M for a starting joint ("出發點") so that
 * (ΣD.M)_ei = (DF_ei * M) * x has clean integer coefficients and carrying half (COF = 0.5)
 * also stays integer whenever possible (e.g. μ = 1/3:1/3:1/3 -> 2x, 2x, 2x -> CO = x).
 */
function chooseCleanSeedScale(jointEnds: EndDescriptor[]): number {
  const active = jointEnds.filter((e) => e.df > 1e-7);
  if (active.length === 0) return 1;

  for (let denom = 1; denom <= 24; denom++) {
    let allInt = true;
    const ints: number[] = [];
    for (const e of active) {
      const scaled = e.df * denom;
      const rounded = Math.round(scaled);
      if (Math.abs(scaled - rounded) > 1e-4 || rounded <= 0) {
        allInt = false;
        break;
      }
      ints.push(rounded);
    }
    if (allInt) {
      // Check if any end with COF = ±0.5 has an odd integer coefficient -> double it just like textbook (2x -> x)
      const needsDouble = active.some(
        (e, idx) => Math.abs(Math.abs(e.coFactor) - 0.5) < 1e-5 && ints[idx] % 2 !== 0
      );
      return needsDouble ? denom * 2 : denom;
    }
  }

  return 1;
}

function getSeedSymbols(count: number): { latex: string[]; plain: string[] } {
  if (count <= 0) return { latex: [], plain: [] };
  if (count === 1) return { latex: ['x'], plain: ['x'] };
  if (count === 2) return { latex: ['x', 'y'], plain: ['x', 'y'] };
  if (count === 3) return { latex: ['x', 'y', 'z'], plain: ['x', 'y', 'z'] };
  return {
    latex: Array.from({ length: count }, (_, i) => `x_{${i + 1}}`),
    plain: Array.from({ length: count }, (_, i) => `x${i + 1}`),
  };
}

/**
 * Determine whether a node is a "true pin end" (degree-1 non-fixed node with no external nodal moment)
 * so we can apply the classic textbook 3/4 modified stiffness factor K* = 3EI/L (COF = 0).
 */
function isModifiedPinEndNode(
  model: FrameModel,
  members: MemberResult[],
  nodeId: string
): boolean {
  const node = model.nodes.find((n) => n.id === nodeId);
  if (!node) return false;
  const [, , mRestrained] = getSupportRestraints(node.support);
  if (mRestrained) return false;
  const [, , kTheta] = getActiveNodeSprings(node);
  if (kTheta > 0) return false;
  const incident = members.filter((m) => m.startNodeId === nodeId || m.endNodeId === nodeId);
  if (incident.length !== 1) return false;
  const extMz = model.nodalLoads
    .filter((nl) => nl.nodeId === nodeId)
    .reduce((acc, nl) => acc + nl.mz, 0);
  return Math.abs(extMz) < 1e-8;
}

function buildMemberEnds(
  model: FrameModel,
  members: MemberResult[]
): {
  ends: EndDescriptor[];
  jointStiffnessTable: MomentDistributionDerivation['jointStiffnessTable'];
  freeJointIds: string[];
  jointSumKRel: Record<string, number>;
  pinEndNodes: Set<string>;
  rigidLockedJoints: Set<string>;
} {
  const pinEndNodes = new Set<string>();
  for (const node of model.nodes) {
    if (isModifiedPinEndNode(model, members, node.id)) {
      pinEndNodes.add(node.id);
    }
  }

  const ends: EndDescriptor[] = [];

  for (const m of members) {
    const startHinged = m.hingeStart || pinEndNodes.has(m.startNodeId);
    const endHinged = m.hingeEnd || pinEndNodes.has(m.endNodeId);
    const isShearReleased = releaseHasShear(m.releaseStart) || releaseHasShear(m.releaseEnd);
    const fp = computeMemberFlexuralParams(m, startHinged, endHinged);

    // Start end (i -> j)
    const kStart = (fp.sii * m.iRel) / m.length;
    const coStart = fp.cofIJ;
    const modStart = !startHinged && (endHinged || isShearReleased || fp.hasSemiRigid);

    // End end (j -> i)
    const kEnd = (fp.sjj * m.iRel) / m.length;
    const coEnd = fp.cofJI;
    const modEnd = !endHinged && (startHinged || isShearReleased || fp.hasSemiRigid);

    const startIsRigid = Boolean(m.isRigid) && kStart > 1e-12;
    const endIsRigid = Boolean(m.isRigid) && kEnd > 1e-12;

    ends.push({
      key: `${m.startNodeId}${m.endNodeId}`,
      memberId: m.memberId,
      nodeId: m.startNodeId,
      farNodeId: m.endNodeId,
      isStart: true,
      farKey: `${m.endNodeId}${m.startNodeId}`,
      length: m.length,
      iRel: m.iRel,
      isRigid: startIsRigid,
      isAxial: m.isAxial,
      kRel: kStart,
      coFactor: coStart,
      df: 0,
      isPinModified: modStart,
      isHingedAtThisEnd: startHinged,
      semiRigidStiffCoeff: fp.hasSemiRigid ? fp.sii : undefined,
      semiRigidFixity: fp.hasSemiRigid ? fp.pStart : undefined,
    });

    ends.push({
      key: `${m.endNodeId}${m.startNodeId}`,
      memberId: m.memberId,
      nodeId: m.endNodeId,
      farNodeId: m.startNodeId,
      isStart: false,
      farKey: `${m.startNodeId}${m.endNodeId}`,
      length: m.length,
      iRel: m.iRel,
      isRigid: endIsRigid,
      isAxial: m.isAxial,
      kRel: kEnd,
      coFactor: coEnd,
      df: 0,
      isPinModified: modEnd,
      isHingedAtThisEnd: endHinged,
      semiRigidStiffCoeff: fp.hasSemiRigid ? fp.sjj : undefined,
      semiRigidFixity: fp.hasSemiRigid ? fp.pEnd : undefined,
    });
  }

  const jointStiffnessTable: MomentDistributionDerivation['jointStiffnessTable'] = [];
  const freeJointIds: string[] = [];
  const jointSumKRel: Record<string, number> = {};
  const rigidLockedJoints = new Set<string>();

  for (const node of model.nodes) {
    const [, , mRestrained] = getSupportRestraints(node.support);
    const [, , kTheta] = getActiveNodeSprings(node);
    const memberEndsAtNode = ends.filter((e) => e.nodeId === node.id);
    if (memberEndsAtNode.length === 0) continue;

    const hasRigidMemberEnd = memberEndsAtNode.some((e) => !e.isHingedAtThisEnd);
    if (!mRestrained && kTheta > 0 && hasRigidMemberEnd) {
      ends.push({
        key: `S_${node.id}`,
        memberId: `彈簧 kθ`,
        nodeId: node.id,
        farNodeId: '(kθ)',
        isStart: true,
        farKey: '',
        length: 0,
        iRel: 0,
        isRigid: false,
        kRel: kTheta / model.baseEI,
        coFactor: 0,
        df: 0,
        isPinModified: false,
        isHingedAtThisEnd: false,
        isSpring: true,
        springKtheta: kTheta,
      });
    }

    const nodeEnds = ends.filter((e) => e.nodeId === node.id);
    const hasInfRigidEnd = nodeEnds.some((e) => e.isRigid);
    const sumK = nodeEnds.reduce((acc, e) => acc + e.kRel, 0);
    const sumRigidK = nodeEnds
      .filter((e) => e.isRigid)
      .reduce((acc, e) => acc + e.kRel, 0);
    jointSumKRel[node.id] = sumK;
    const isFixed = mRestrained;
    const isPinLeaf = pinEndNodes.has(node.id);

    if (!isFixed && !isPinLeaf && (sumK > 1e-12 || hasInfRigidEnd)) {
      freeJointIds.push(node.id);
      if (hasInfRigidEnd) {
        rigidLockedJoints.add(node.id);
      }
    }

    for (const e of nodeEnds) {
      if (isFixed || e.isHingedAtThisEnd) {
        e.df = 0;
      } else if (isPinLeaf) {
        e.df = 1;
      } else if (hasInfRigidEnd) {
        e.df = e.isRigid && sumRigidK > 1e-12 ? e.kRel / sumRigidK : 0;
      } else {
        e.df = sumK > 1e-12 ? e.kRel / sumK : 0;
      }
    }

    jointStiffnessTable.push({
      nodeId: node.id,
      support: node.support,
      sumKRel: cleanZero(sumK, 1e-6),
      hasRigidMember: hasInfRigidEnd,
      members: nodeEnds.map((e) => ({
        memberId: e.memberId,
        farNodeId: e.farNodeId,
        length: e.length,
        iRel: e.iRel,
        isRigid: e.isRigid,
        isAxial: e.isAxial,
        stiffnessFactor: cleanZero(e.kRel, 1e-6),
        stiffnessFormula: e.isSpring
          ? `kθ / EI₀ = ${fmtNum(e.springKtheta ?? 0, 1)} / ${fmtNum(model.baseEI, 0)}（抗彎彈簧）`
          : e.isAxial
            ? '0（軸力桿，計軸向變形 EA）'
            : e.isHingedAtThisEnd
              ? '0（鉸端）'
              : e.isRigid
                ? '∞（剛性桿 EI = ∞）'
                : e.semiRigidStiffCoeff !== undefined
                  ? `${fmtNum(e.semiRigidStiffCoeff, 3)}(${fmtNum(e.iRel, 2)}EI)/${fmtNum(e.length, 2)}（半剛接 p=${fmtNum(e.semiRigidFixity ?? 1, 2)}）`
                  : e.coFactor === -1
                    ? `1(${fmtNum(e.iRel, 2)}EI)/${fmtNum(e.length, 2)}（滑接）`
                    : e.isPinModified
                      ? `3(${fmtNum(e.iRel, 2)}EI)/${fmtNum(e.length, 2)}`
                      : `4(${fmtNum(e.iRel, 2)}EI)/${fmtNum(e.length, 2)}`,
        df: cleanZero(e.df, 1e-6),
        cof: cleanZero(e.coFactor, 1e-6),
        isPinModified: e.isPinModified,
        isSpring: e.isSpring,
      })),
    });
  }

  // Sort columns grouped by node for textbook-clean synthetic table
  const nodeOrder = new Map<string, number>();
  model.nodes.forEach((n, i) => nodeOrder.set(n.id, i));
  ends.sort((a, b) => (nodeOrder.get(a.nodeId) ?? 0) - (nodeOrder.get(b.nodeId) ?? 0));

  return { ends, jointStiffnessTable, freeJointIds, jointSumKRel, pinEndNodes, rigidLockedJoints };
}

function formatLinearTermsLatex(
  terms: Array<{ coeff: number; symbol: string }>,
  decimals = 3
): string {
  const parts: string[] = [];
  for (const { coeff, symbol } of terms) {
    const c = cleanZero(coeff, 1e-6);
    if (c === 0) continue;
    const absC = Math.abs(c);
    const coeffStr = Math.abs(absC - 1) < 1e-5 ? '' : `${fmtCleanCoeff(absC, decimals)}\\,`;
    const term = `${coeffStr}${symbol}`;
    if (parts.length === 0) {
      parts.push(c < 0 ? `-${term}` : term);
    } else {
      parts.push(c < 0 ? `- ${term}` : `+ ${term}`);
    }
  }
  return parts.length === 0 ? '0' : parts.join(' ');
}

function formatLinearTermsPlain(
  terms: Array<{ coeff: number; symbol: string }>,
  decimals = 3
): string {
  const parts: string[] = [];
  for (const { coeff, symbol } of terms) {
    const c = cleanZero(coeff, 1e-6);
    if (c === 0) continue;
    const absC = Math.abs(c);
    const coeffStr = Math.abs(absC - 1) < 1e-5 ? '' : fmtCleanCoeff(absC, decimals);
    const term = `${coeffStr}${symbol}`;
    if (parts.length === 0) {
      parts.push(c < 0 ? `-${term}` : term);
    } else {
      parts.push(c < 0 ? ` - ${term}` : ` + ${term}`);
    }
  }
  return parts.length === 0 ? '0' : parts.join('');
}

interface RawPropagationEvent {
  arrowIndex: number;
  kind: SyntheticMdPropagationStep['kind'];
  jointId: string;
  targetJointId?: string;
  title: string;
  build: (xLatex: string[], sLatex: string[]) => {
    description: string;
    formulasLatex: string[];
  };
}

/**
 * Authentic Taiwanese Synthetic Moment Distribution Method (綜合彎矩分配法 — 出發點假設 ΣD.M、近端分配、遠端傳遞倒推法).
 *
 * Workflow:
 *   1. Compute stiffness factors K, distribution factors DF (μ), and carry-over factors COF.
 *   2. Compute fixed-end moments FEM⁰ (and sway FEM^Δ(S) if sway exists).
 *   3. Fill the symbolic 綜合彎矩分配表 FIRST via starting-point propagation (箭頭 ①→②→③→④→⑤→⑥→⑦→⑧):
 *      - Pick starting joint ("出發點"), assign ΣD.M proportionally to μ in terms of x, carry over to far ends (ΣC.O.M).
 *      - Sum known end moments at origin, use origin moment balance to deduce connecting end ΣM, and back-calculate incoming ΣC.O.M.
 *      - Divide by COF (×2 when COF=1/2) to infer arrival joint's ΣD.M, scale by arrival joint's μ to fill other ends, and carry over to far ends.
 *      - Sum all ends at arrival joint(s).
 *   4. ONLY AFTER the symbolic table is completely filled, write arrival joint moment equilibrium (and sway shear equilibrium) to solve x (and S).
 *   5. Substitute solved x (and S) back into the symbolic table to obtain exact numerical end moments and verify joint balance.
 *   6. Back-calculate nodal rotations and displacements from total distributed moments ΣD_i and S.
 */
export function solveMomentDistribution(
  model: FrameModel,
  members: MemberResult[]
): MomentDistributionDerivation {
  const rawSwayModes = extractSwayModes(model, members);
  const hasAnyRigidMember = members.some((m) => m.isRigid);
  const inextMembers =
    hasAnyRigidMember && !model.ignoreAxialDeformation
      ? solveFrameDSM({ ...model, ignoreAxialDeformation: true }).members
      : members;

  const {
    ends,
    jointStiffnessTable,
    freeJointIds,
    jointSumKRel,
    pinEndNodes,
    rigidLockedJoints,
  } = buildMemberEnds(model, members);

  const endByKey = new Map<string, EndDescriptor>();
  for (const e of ends) endByKey.set(e.key, e);

  const endsByNode = new Map<string, EndDescriptor[]>();
  for (const e of ends) {
    const arr = endsByNode.get(e.nodeId) ?? [];
    arr.push(e);
    endsByNode.set(e.nodeId, arr);
  }

  const freeJointIndex = new Map<string, number>();
  freeJointIds.forEach((id, i) => freeJointIndex.set(id, i));
  const freeJointSet = new Set(freeJointIds);

  // Reduce sway modes with rigid-member kinematic constraints
  const effHingeMap = new Map<string, { start: boolean; end: boolean }>();
  for (const m of members) {
    effHingeMap.set(m.memberId, {
      start: m.hingeStart || pinEndNodes.has(m.startNodeId),
      end: m.hingeEnd || pinEndNodes.has(m.endNodeId),
    });
  }
  const red = buildRigidKinematicReduction(
    model,
    members,
    freeJointIds,
    freeJointIndex,
    rawSwayModes,
    effHingeMap
  );
  const swayModes = red.reducedSwayModes.map((rs) => rs.mode);

  // 1. Load fixed-end moments FEM^0 (CW+ convention, with pin-leaf release)
  const fem0: Record<string, number> = {};
  for (const e of ends) fem0[e.key] = 0;
  const femDetails: MemberFemStepDetail[] = [];

  for (const m of members) {
    const startKey = `${m.startNodeId}${m.endNodeId}`;
    const endKey = `${m.endNodeId}${m.startNodeId}`;
    const startDesc = endByKey.get(startKey);
    const endDesc = endByKey.get(endKey);
    const condStart = Boolean(startDesc?.isHingedAtThisEnd && !m.hingeStart);
    const condEnd = Boolean(endDesc?.isHingedAtThisEnd && !m.hingeEnd);

    const det = buildMemberFemDetail(model, m, {
      condStart,
      condEnd,
      skipRigidPinCarryOver: true,
    });
    femDetails.push(det);

    fem0[startKey] = det.finalFemIJ;
    fem0[endKey] = det.finalFemJI;
  }

  // External direct nodal moments in CW+ convention (nl.mz is CW+)
  const extJointMomentsCW: Record<string, number> = {};
  for (const nl of model.nodalLoads) {
    if (Math.abs(nl.mz) > 1e-9) {
      extJointMomentsCW[nl.nodeId] = (extJointMomentsCW[nl.nodeId] ?? 0) + nl.mz;
    }
  }

  // 2. Sway mode algebraic FEM coefficients phi_ij^(s) such that FEM_ij^Delta = sum_s phi_ij^(s) * S_s
  const nJ = freeJointIds.length;
  const nS = swayModes.length;

  const swayPhi: Array<Record<string, number>> = [];
  const swayScaleEI: number[] = [];
  const swaySymbolsLatex: string[] = [];
  const swaySymbolsPlain: string[] = [];
  const swayMemberStepsList: SyntheticMdSwayFemMemberStep[][] = [];
  const swayScaleReasons: string[] = [];

  for (let s = 0; s < nS; s++) {
    const rs = red.reducedSwayModes[s];
    const mode = rs.mode;
    const vec = red.basis[rs.basisColIndex];
    const rawMap: Record<string, number> = {};
    let maxRaw = 0;
    const sSym = nS === 1 ? 'S' : `S_${s + 1}`;
    const dSym = mode.symbol;

    const getForcedThetaCW = (nodeId: string): number => {
      const jIdx = freeJointIndex.get(nodeId);
      return jIdx !== undefined ? vec[jIdx] : 0;
    };

    const memberRawRecords: Array<{
      m: MemberResult;
      startKey: string;
      endKey: string;
      psi: number;
      thI: number;
      thJ: number;
      sii: number;
      sij: number;
      sjj: number;
      rIJ: number;
      rJI: number;
      isStartHinged: boolean;
      isEndHinged: boolean;
      hasShearRel: boolean;
    }> = [];

    for (const m of members) {
      const startKey = `${m.startNodeId}${m.endNodeId}`;
      const endKey = `${m.endNodeId}${m.startNodeId}`;
      const startDesc = endByKey.get(startKey);
      const endDesc = endByKey.get(endKey);
      const psi = mode.memberChordRotations[m.memberId] ?? 0;
      const isStartHinged = Boolean(startDesc?.isHingedAtThisEnd);
      const isEndHinged = Boolean(endDesc?.isHingedAtThisEnd);
      const hasShearRel = releaseHasShear(m.releaseStart) || releaseHasShear(m.releaseEnd);

      let rIJ = 0;
      let rJI = 0;
      let thI = 0;
      let thJ = 0;
      let sii = 4;
      let sij = 2;
      let sjj = 4;

      if (m.isRigid) {
        rIJ = 0;
        rJI = 0;
      } else {
        thI = isStartHinged ? 0 : getForcedThetaCW(m.startNodeId);
        thJ = isEndHinged ? 0 : getForcedThetaCW(m.endNodeId);
        const fp = computeMemberFlexuralParams(m, isStartHinged, isEndHinged);
        sii = fp.sii;
        sij = fp.sij;
        sjj = fp.sjj;
        const kBase = m.iRel / m.length;

        if (hasShearRel) {
          if (!isStartHinged && !isEndHinged) {
            rIJ = kBase * (fp.sii * thI + fp.sij * thJ);
            rJI = kBase * (fp.sij * thI + fp.sjj * thJ);
          }
        } else if (isStartHinged && isEndHinged) {
          rIJ = 0;
          rJI = 0;
        } else {
          rIJ = kBase * (fp.sii * thI + fp.sij * thJ - (fp.sii + fp.sij) * psi);
          rJI = kBase * (fp.sij * thI + fp.sjj * thJ - (fp.sij + fp.sjj) * psi);
        }
      }

      rawMap[startKey] = rIJ;
      rawMap[endKey] = rJI;
      maxRaw = Math.max(maxRaw, Math.abs(rIJ), Math.abs(rJI));
      memberRawRecords.push({
        m,
        startKey,
        endKey,
        psi,
        thI,
        thJ,
        sii,
        sij,
        sjj,
        rIJ,
        rJI,
        isStartHinged,
        isEndHinged,
        hasShearRel,
      });
    }

    for (const e of ends) {
      if (!e.isSpring) continue;
      const thNode = getForcedThetaCW(e.nodeId);
      if (Math.abs(thNode) > 1e-9) {
        const spRaw = e.kRel * thNode;
        rawMap[e.key] = spRaw;
        maxRaw = Math.max(maxRaw, Math.abs(spRaw));
      }
    }

    const scale = maxRaw > 1e-9 ? maxRaw : 1;
    const phiMap: Record<string, number> = {};
    for (const e of ends) {
      phiMap[e.key] = cleanZero((rawMap[e.key] ?? 0) / scale, 1e-8);
    }

    const memberSteps: SyntheticMdSwayFemMemberStep[] = [];
    for (const rec of memberRawRecords) {
      const { m, startKey, endKey, psi, thI, thJ, sii, sij, sjj, rIJ, rJI, isStartHinged, isEndHinged } = rec;
      if (Math.abs(rIJ) < 1e-9 && Math.abs(rJI) < 1e-9) continue;

      const lenStr = fmtNum(m.length, 3);
      const iRelLabel = Math.abs(m.iRel - 1) < 1e-6 ? 'I₀' : `${fmtNum(m.iRel, 3)}I₀`;
      const iRelFactor = Math.abs(m.iRel - 1) < 1e-6 ? '' : `\\cdot ${fmtNum(m.iRel, 3)}`;
      const memberLabel = `桿件 ${startKey}（L = ${lenStr} m, I = ${iRelLabel}）`;

      const deltaPerp = Math.abs(psi) * m.length;
      const hasPsi = Math.abs(psi) > 1e-9;
      const psiSignLead = psi < 0 ? '-' : '';
      const psiSignExplicit = psi < 0 ? '-' : '+';
      const psiFracNoPlus =
        !hasPsi
          ? '0'
          : Math.abs(deltaPerp - 1) < 1e-4
            ? `${psiSignLead}\\frac{${dSym}}{${lenStr}}`
            : `${psiSignLead}\\frac{${fmtNum(deltaPerp, 3)}\\,${dSym}}{${lenStr}}`;
      const chordRotationLatex = !hasPsi
        ? `\\psi_{${startKey}} = 0`
        : Math.abs(deltaPerp - 1) < 1e-4
          ? `\\psi_{${startKey}} = ${psiSignExplicit}\\frac{${dSym}}{${lenStr}}`
          : `\\psi_{${startKey}} = ${psiSignExplicit}\\frac{${fmtNum(deltaPerp, 3)}\\,${dSym}}{${lenStr}}`;

      const hasForcedTheta = Math.abs(thI) > 1e-9 || Math.abs(thJ) > 1e-9;
      const cPsiI = cleanZero(sii + sij, 1e-5);
      const cPsiJ = cleanZero(sij + sjj, 1e-5);

      let endConditionNote = '兩端剛接（無凝縮鉸端）';
      let rawFemLatex = '';

      if (hasForcedTheta) {
        endConditionNote = '含剛性桿強迫轉角耦合';
        const parts: string[] = [];
        if (Math.abs(rIJ) > 1e-9) {
          parts.push(`FEM_{${startKey}}^{\\Delta} = ${fmtNum(rIJ, 4)}\\,EI_0\\,${dSym}`);
        }
        if (Math.abs(rJI) > 1e-9) {
          parts.push(`FEM_{${endKey}}^{\\Delta} = ${fmtNum(rJI, 4)}\\,EI_0\\,${dSym}`);
        }
        rawFemLatex = parts.join(', \\qquad ');
      } else if (!isStartHinged && !isEndHinged && Math.abs(cPsiI - 6) < 1e-4 && Math.abs(cPsiJ - 6) < 1e-4) {
        endConditionNote = '兩端剛接（無凝縮鉸端）';
        rawFemLatex = `FEM_{${startKey}}^{\\Delta} = FEM_{${endKey}}^{\\Delta} = -\\frac{6\\,EI}{L}\\psi_{${startKey}} = -\\frac{6${iRelFactor}\\,EI_0}{${lenStr}}\\left(${psiFracNoPlus}\\right) = ${fmtNum(rIJ, 4)}\\,EI_0\\,${dSym}`;
      } else if (isEndHinged && !isStartHinged && Math.abs(cPsiI - 3) < 1e-4) {
        endConditionNote = `${m.endNodeId} 端為凝縮鉸支／滾支（採修正勁度 K* = 3EI/L，遠端彎矩為 0）`;
        rawFemLatex = `FEM_{${startKey}}^{\\Delta*} = -\\frac{3\\,EI}{L}\\psi_{${startKey}} = -\\frac{3${iRelFactor}\\,EI_0}{${lenStr}}\\left(${psiFracNoPlus}\\right) = ${fmtNum(rIJ, 4)}\\,EI_0\\,${dSym}, \\qquad FEM_{${endKey}}^{\\Delta*} = 0`;
      } else if (isStartHinged && !isEndHinged && Math.abs(cPsiJ - 3) < 1e-4) {
        endConditionNote = `${m.startNodeId} 端為凝縮鉸支／滾支（採修正勁度 K* = 3EI/L，遠端彎矩為 0）`;
        rawFemLatex = `FEM_{${endKey}}^{\\Delta*} = -\\frac{3\\,EI}{L}\\psi_{${startKey}} = -\\frac{3${iRelFactor}\\,EI_0}{${lenStr}}\\left(${psiFracNoPlus}\\right) = ${fmtNum(rJI, 4)}\\,EI_0\\,${dSym}, \\qquad FEM_{${startKey}}^{\\Delta*} = 0`;
      } else if (Math.abs(cPsiI - cPsiJ) < 1e-4 && !isStartHinged && !isEndHinged) {
        endConditionNote = '含半剛性接頭（採修正桿端勁度係數）';
        rawFemLatex = `FEM_{${startKey}}^{\\Delta} = FEM_{${endKey}}^{\\Delta} = -\\frac{${fmtNum(cPsiI, 3)}\\,EI}{L}\\psi_{${startKey}} = -\\frac{${fmtNum(cPsiI, 3)}${iRelFactor}\\,EI_0}{${lenStr}}\\left(${psiFracNoPlus}\\right) = ${fmtNum(rIJ, 4)}\\,EI_0\\,${dSym}`;
      } else {
        endConditionNote = isStartHinged || isEndHinged ? '含半剛性／鉸支修正端' : '含非對稱半剛性接頭';
        const parts: string[] = [];
        if (Math.abs(rIJ) > 1e-9) {
          parts.push(
            `FEM_{${startKey}}^{\\Delta} = -\\frac{${fmtNum(cPsiI, 3)}${iRelFactor}\\,EI_0}{${lenStr}}\\left(${psiFracNoPlus}\\right) = ${fmtNum(rIJ, 4)}\\,EI_0\\,${dSym}`
          );
        } else {
          parts.push(`FEM_{${startKey}}^{\\Delta} = 0`);
        }
        if (Math.abs(rJI) > 1e-9) {
          parts.push(
            `FEM_{${endKey}}^{\\Delta} = -\\frac{${fmtNum(cPsiJ, 3)}${iRelFactor}\\,EI_0}{${lenStr}}\\left(${psiFracNoPlus}\\right) = ${fmtNum(rJI, 4)}\\,EI_0\\,${dSym}`
          );
        } else {
          parts.push(`FEM_{${endKey}}^{\\Delta} = 0`);
        }
        rawFemLatex = parts.join(', \\qquad ');
      }

      const phiIJ = phiMap[startKey] ?? 0;
      const phiJI = phiMap[endKey] ?? 0;
      const exprIJ = formatLinearTermsLatex([{ coeff: phiIJ, symbol: sSym }], 3);
      const exprJI = formatLinearTermsLatex([{ coeff: phiJI, symbol: sSym }], 3);

      let ratioLatex = '';
      if (Math.abs(rIJ - rJI) < 1e-7 && Math.abs(rIJ) > 1e-9) {
        ratioLatex = `FEM_{${startKey}}^{\\Delta} = FEM_{${endKey}}^{\\Delta} = \\frac{${fmtNum(rIJ, 4)}}{${fmtNum(scale, 4)}}\\,${sSym} = ${exprIJ}`;
      } else if (Math.abs(rIJ) > 1e-9 && Math.abs(rJI) <= 1e-9) {
        ratioLatex = `FEM_{${startKey}}^{\\Delta*} = \\frac{${fmtNum(rIJ, 4)}}{${fmtNum(scale, 4)}}\\,${sSym} = ${exprIJ}, \\qquad FEM_{${endKey}}^{\\Delta*} = 0`;
      } else if (Math.abs(rJI) > 1e-9 && Math.abs(rIJ) <= 1e-9) {
        ratioLatex = `FEM_{${endKey}}^{\\Delta*} = \\frac{${fmtNum(rJI, 4)}}{${fmtNum(scale, 4)}}\\,${sSym} = ${exprJI}, \\qquad FEM_{${startKey}}^{\\Delta*} = 0`;
      } else {
        ratioLatex = `FEM_{${startKey}}^{\\Delta} = \\frac{${fmtNum(rIJ, 4)}}{${fmtNum(scale, 4)}}\\,${sSym} = ${exprIJ}, \\qquad FEM_{${endKey}}^{\\Delta} = \\frac{${fmtNum(rJI, 4)}}{${fmtNum(scale, 4)}}\\,${sSym} = ${exprJI}`;
      }

      memberSteps.push({
        memberId: m.memberId,
        memberLabel,
        endConditionNote,
        chordRotationLatex,
        rawFemLatex,
        ratioLatex,
      });
    }

    const scaleReasonLatex =
      maxRaw > 1e-9
        ? `c_{\\max} = \\max |c_{ij}| = ${fmtNum(scale, 4)} \\;\\Longrightarrow\\; \\text{令 } ${sSym} = ${fmtNum(scale, 4)}\\,EI_0\\,${dSym}`
        : `${sSym} = EI_0\\,${dSym}`;

    swayScaleEI.push(scale);
    swayPhi.push(phiMap);
    swaySymbolsLatex.push(sSym);
    swaySymbolsPlain.push(nS === 1 ? 'S' : `S${s + 1}`);
    swayMemberStepsList.push(memberSteps);
    swayScaleReasons.push(scaleReasonLatex);
  }

  // Initial unbalanced moments U_i^0 (for reference in Step 2)
  const mUnit = model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const fmtSignedRes = (v: number): string => {
    const c = cleanZero(v, 1e-7);
    if (c === 0) return '0';
    return c > 0 ? `+${fmtNum(c, 3)}` : fmtNum(c, 3);
  };
  const fmtParenVal = (v: number): string => {
    const c = cleanZero(v, 1e-7);
    if (c === 0) return '0';
    return `(${fmtSignedRes(c)})`;
  };

  const initialUnbalMap: Record<string, number> = {};
  const initialUnbalLatexMap: Record<string, string> = {};
  for (const jId of freeJointIds) {
    const jEnds = endsByNode.get(jId) ?? [];
    const mEnds = jEnds.filter((e) => !e.isSpring);
    const extCW = extJointMomentsCW[jId] ?? 0;
    const sumFem0 = jEnds.reduce((acc, e) => acc + (fem0[e.key] ?? 0), 0);
    const U0 = cleanZero(sumFem0 - extCW, 1e-8);
    initialUnbalMap[jId] = U0;

    const symFemParts = mEnds.map(
      (e) => `FEM_{${e.key}}^{${e.isPinModified || e.isHingedAtThisEnd ? '0*' : '0'}}`
    );
    const numFemParts = mEnds.map((e) => fmtParenVal(fem0[e.key] ?? 0));
    const hasExt = Math.abs(extCW) > 1e-6;
    const symExpr =
      (symFemParts.length > 0 ? symFemParts.join(' + ') : '0') +
      (hasExt ? ` - M_{${jId},\\text{外}}` : '');
    const numExpr =
      (numFemParts.length > 0 ? numFemParts.join(' + ') : '0') +
      (hasExt ? ` - ${fmtParenVal(extCW)}` : '');
    initialUnbalLatexMap[jId] =
      `U_{${jId}}^0 = ${symExpr} = ${numExpr} = ${fmtSignedRes(U0)}\\;\\text{${mUnit}}`;
  }

  // =========================================================================
  // 3. AUTHENTIC STARTING-POINT PROPAGATION (綜合彎矩分配：近端分配 → 遠端傳遞 → 平衡倒推 → 到達點)
  // =========================================================================

  // Precompute FEM_total(e) = FEM^0_e + sum_s phi_e^(s) * S_s as AffineExpr
  const femTotalExpr: Record<string, AffineExpr> = {};
  for (const e of ends) {
    const sCoeffs = new Array<number>(nS).fill(0);
    for (let s = 0; s < nS; s++) {
      sCoeffs[s] = cleanZero(swayPhi[s][e.key] ?? 0, 1e-10);
    }
    femTotalExpr[e.key] = {
      constTerm: cleanZero(fem0[e.key] ?? 0, 1e-10),
      xCoeffs: [],
      sCoeffs,
    };
  }

  // Helper: find ends at joint u that receive a non-zero carry-over from another free joint
  const getIncomingCoupledEnds = (u: string): Array<{ end: EndDescriptor; far: EndDescriptor }> => {
    const res: Array<{ end: EndDescriptor; far: EndDescriptor }> = [];
    for (const e of endsByNode.get(u) ?? []) {
      if (e.isSpring || e.isHingedAtThisEnd || !e.farKey) continue;
      const far = endByKey.get(e.farKey);
      if (!far || far.isHingedAtThisEnd) continue;
      if (!freeJointSet.has(far.nodeId) || far.nodeId === u) continue;
      if (far.df > 1e-9 && Math.abs(far.coFactor) > 1e-9) {
        res.push({ end: e, far });
      }
    }
    return res;
  };

  // Symbolic table cell storage (AffineExpr per end key)
  const dmExpr: Record<string, AffineExpr> = {};
  const coExpr: Record<string, AffineExpr> = {};
  const totalExpr: Record<string, AffineExpr> = {};
  const jointDExpr: Record<string, AffineExpr> = {};
  for (const e of ends) {
    dmExpr[e.key] = affineZero(nS);
    coExpr[e.key] = affineZero(nS);
    totalExpr[e.key] = affineZero(nS);
  }

  // Cell badges (①, ②, ③, ④, ⑤, ⑥, ⑦, ⑧) per row type & end key
  const dmBadges: Record<string, string> = {};
  const coBadges: Record<string, string> = {};
  const totalBadges: Record<string, string> = {};

  const assignedJoints = new Set<string>();
  const balancedJoints = new Set<string>();
  const originJointIds: string[] = [];
  const seedMeta: Array<{
    index: number;
    originJointId: string;
    scaleFactor: number;
    assignedEnds: Array<{ key: string; coeff: number }>;
  }> = [];
  const rawEvents: RawPropagationEvent[] = [];
  let arrowCounter = 0;

  const nextArrow = (): number => {
    arrowCounter += 1;
    return arrowCounter;
  };

  // Helper: compute unassigned incoming neighbor count for a joint
  const countUnassignedIncoming = (u: string): number => {
    const incoming = getIncomingCoupledEnds(u);
    const uniq = new Set<string>();
    for (const item of incoming) {
      if (!assignedJoints.has(item.far.nodeId)) {
        uniq.add(item.far.nodeId);
      }
    }
    return uniq.size;
  };

  // Helper: assign a seed variable at an unassigned joint u ("出發點") and carry over to far ends
  const seedJoint = (u: string) => {
    const seedIdx = seedMeta.length;
    const jEnds = endsByNode.get(u) ?? [];
    const scale = chooseCleanSeedScale(jEnds);
    const dExpr = affineSeed(seedIdx, scale, nS);
    jointDExpr[u] = dExpr;

    const assignedEnds: Array<{ key: string; coeff: number }> = [];
    const carriedFarEnds: Array<{ fromKey: string; toKey: string; cof: number; expr: AffineExpr }> = [];
    const aNum = nextArrow();
    const badge = arrowBadge(aNum);

    for (const e of jEnds) {
      const coeff = cleanZero(e.df * scale, 1e-8);
      if (Math.abs(coeff) > 1e-9) {
        const eDm = affineSeed(seedIdx, coeff, nS);
        dmExpr[e.key] = eDm;
        dmBadges[e.key] = badge;
        assignedEnds.push({ key: e.key, coeff });

        if (!e.isSpring && !e.isHingedAtThisEnd && e.farKey && Math.abs(e.coFactor) > 1e-9) {
          const far = endByKey.get(e.farKey);
          if (far && !far.isHingedAtThisEnd) {
            const coVal = affineScale(eDm, e.coFactor);
            coExpr[far.key] = coVal;
            coBadges[far.key] = badge;
            carriedFarEnds.push({
              fromKey: e.key,
              toKey: far.key,
              cof: e.coFactor,
              expr: coVal,
            });
          }
        }
      }
    }

    assignedJoints.add(u);
    originJointIds.push(u);
    seedMeta.push({
      index: seedIdx,
      originJointId: u,
      scaleFactor: scale,
      assignedEnds,
    });

    const isFirstOrigin = seedIdx === 0;
    rawEvents.push({
      arrowIndex: aNum,
      kind: 'seed_assign_and_co',
      jointId: u,
      title: isFirstOrigin
        ? `取節點 ${u} 為「出發點」，依分配係數假設 ΣD.M 並傳遞至遠端（ΣC.O.M）`
        : `另取節點 ${u} 為輔助「出發點」，假設 ΣD.M 並傳遞至遠端（ΣC.O.M）`,
      build: (xLatex, sLatex) => {
        const symX = xLatex[seedIdx];
        const ratioNames = assignedEnds.map((a) => `\\mu_{${a.key}}`).join(' : ');
        const ratioVals = assignedEnds.map((a) => fmtCleanCoeff(a.coeff, 3)).join(' : ');
        const dmList = assignedEnds
          .map((a) => `(\\Sigma\\text{D.M})_{${a.key}} = ${formatAffineLatex(dmExpr[a.key], xLatex, sLatex)}`)
          .join(',\\quad ');
        const formulas: string[] = [
          assignedEnds.length > 1
            ? `${ratioNames} = ${ratioVals} \\;\\Longrightarrow\\; ${dmList}`
            : dmList,
        ];
        if (carriedFarEnds.length > 0) {
          const coList = carriedFarEnds
            .map(
              (c) =>
                `(\\Sigma\\text{C.O.M})_{${c.toKey}} = ${fmtCleanCoeff(c.cof, 2)}\\,(\\Sigma\\text{D.M})_{${c.fromKey}} = ${formatAffineLatex(c.expr, xLatex, sLatex)}`
            )
            .join(',\\quad ');
          formulas.push(coList);
        }
        return {
          description: isFirstOrigin
            ? `任取自由節點 ${u} 為「出發點」，依各桿分配係數比例假設該節點近端分配彎矩總和 ΣD.M（以未知數 ${symX} 表示），再乘以各桿傳遞係數 COF 傳遞至遠端形成 ΣC.O.M。`
            : `因結構含多分支／閉合迴路，另取自由節點 ${u} 為輔助「出發點」，以獨立未知數 ${symX} 依分配係數比例假設近端 ΣD.M，並傳遞至遠端形成 ΣC.O.M。`,
          formulasLatex: formulas,
        };
      },
    });
  };

  // Maximum coefficient magnitude guard so ultra-long chains never lose floating-point accuracy
  const MAX_PROPAGATION_COEFF = 1e5;

  // Main propagation loop until all free joints are assigned
  while (assignedJoints.size < freeJointIds.length) {
    // 1. Try to find an assigned (not yet balanced) joint u with EXACTLY ONE unassigned incoming-CO end (u -> v)
    let propCandidate: { u: string; connEnd: EndDescriptor; farEnd: EndDescriptor; v: string } | null = null;

    for (const u of freeJointIds) {
      if (!assignedJoints.has(u) || balancedJoints.has(u)) continue;
      const incoming = getIncomingCoupledEnds(u);
      const unassignedIncoming = incoming.filter((item) => !assignedJoints.has(item.far.nodeId));
      if (unassignedIncoming.length !== 1) continue;
      const { end: connEnd, far: farEnd } = unassignedIncoming[0];
      const v = farEnd.nodeId;
      // Ensure v is connected to u by only this single incoming end (no parallel double member)
      // and check conditioning before committing
      const uEnds = endsByNode.get(u) ?? [];
      const extCW = extJointMomentsCW[u] ?? 0;

      let sumKnown = affineZero(nS);
      for (const e of uEnds) {
        if (e.key === connEnd.key) continue;
        const mE = affineAdd(affineAdd(femTotalExpr[e.key], dmExpr[e.key]), coExpr[e.key]);
        sumKnown = affineAdd(sumKnown, mE);
      }
      const mConn = affineSub(affineConst(extCW, nS), sumKnown);
      const coConn = affineSub(affineSub(mConn, femTotalExpr[connEnd.key]), dmExpr[connEnd.key]);
      const dmFar = affineScale(coConn, 1 / farEnd.coFactor);
      const dV = affineScale(dmFar, 1 / farEnd.df);

      if (affineMaxAbsCoeff(dV) > MAX_PROPAGATION_COEFF) {
        continue; // avoid numerical blow-up on extremely long chains; start fresh seed instead
      }

      propCandidate = { u, connEnd, farEnd, v };
      break;
    }

    if (propCandidate) {
      const { u, connEnd, farEnd, v } = propCandidate;
      const uEnds = endsByNode.get(u) ?? [];
      const extCW = extJointMomentsCW[u] ?? 0;

      // Arrow ②: Sum known end moments at origin joint u (plus any fixed far ends connected to u)
      const knownEndsAtU: Array<{ key: string; expr: AffineExpr }> = [];
      const fixedSupportEndsFromU: Array<{ key: string; expr: AffineExpr }> = [];
      let sumKnown = affineZero(nS);

      const aSum = nextArrow();
      const badgeSum = arrowBadge(aSum);

      for (const e of uEnds) {
        if (e.key === connEnd.key) continue;
        const mE = affineAdd(affineAdd(femTotalExpr[e.key], dmExpr[e.key]), coExpr[e.key]);
        totalExpr[e.key] = mE;
        totalBadges[e.key] = badgeSum;
        knownEndsAtU.push({ key: e.key, expr: mE });
        sumKnown = affineAdd(sumKnown, mE);

        // Also sum far fixed-support end if it receives carry-over only from u (like (ΣM)_AB = x in textbook!)
        if (!e.isSpring && e.farKey) {
          const farSupportEnd = endByKey.get(e.farKey);
          if (farSupportEnd && !freeJointSet.has(farSupportEnd.nodeId)) {
            const mFarSup = affineAdd(
              affineAdd(femTotalExpr[farSupportEnd.key], dmExpr[farSupportEnd.key]),
              coExpr[farSupportEnd.key]
            );
            totalExpr[farSupportEnd.key] = mFarSup;
            totalBadges[farSupportEnd.key] = badgeSum;
            fixedSupportEndsFromU.push({ key: farSupportEnd.key, expr: mFarSup });
          }
        }
      }

      rawEvents.push({
        arrowIndex: aSum,
        kind: 'origin_sum_known',
        jointId: u,
        title: `將節點 ${u} 已知各桿端彎矩加總（ΣM）`,
        build: (xLatex, sLatex) => {
          const items = [
            ...fixedSupportEndsFromU.map(
              (f) => `(\\Sigma M)_{${f.key}} = ${formatAffineLatex(f.expr, xLatex, sLatex)}`
            ),
            ...knownEndsAtU.map(
              (k) => `(\\Sigma M)_{${k.key}} = ${formatAffineLatex(k.expr, xLatex, sLatex)}`
            ),
          ];
          return {
            description: `將節點 ${u} 除連接端 ${connEnd.key} 外之各桿端固端彎矩、近端分配彎矩與已知傳遞彎矩逐欄加總，求得各已知桿端彎矩 ΣM。`,
            formulasLatex: items.length > 0 ? [items.join(',\\quad ')] : ['\\text{（其餘已知桿端彎矩總和為 } 0 \\text{）}'],
          };
        },
      });

      // Arrow ③: Use joint u moment equilibrium to deduce (ΣM)_{connEnd}
      const aBal = nextArrow();
      const badgeBal = arrowBadge(aBal);
      const mConn = affineSub(affineConst(extCW, nS), sumKnown);
      totalExpr[connEnd.key] = mConn;
      totalBadges[connEnd.key] = badgeBal;

      rawEvents.push({
        arrowIndex: aBal,
        kind: 'origin_balance_deduce',
        jointId: u,
        targetJointId: v,
        title: `由節點 ${u} 彎矩平衡求連接桿端彎矩 (ΣM)_{${connEnd.key}}`,
        build: (xLatex, sLatex) => {
          const allKeys = uEnds.map((e) => `(\\Sigma M)_{${e.key}}`).join(' + ');
          const rhsStr = fmtCleanCoeff(extCW, 3);
          const mConnStr = formatAffineLatex(mConn, xLatex, sLatex);
          return {
            description:
              Math.abs(extCW) < 1e-7
                ? `因節點 ${u} 無外加集中彎矩（ΣM_${u} = 0），由結點彎矩平衡直接求得承受他端傳遞彎矩之桿端總彎矩 (ΣM)_{${connEnd.key}}。`
                : `因節點 ${u} 受外加集中彎矩 ${fmtNum(extCW, 2)} ${mUnit}，由結點彎矩平衡 ΣM_${u} = ${rhsStr} 求得桿端總彎矩 (ΣM)_{${connEnd.key}}。`,
            formulasLatex: [
              `${allKeys} = ${rhsStr} \\;\\Longrightarrow\\; (\\Sigma M)_{${connEnd.key}} = ${mConnStr}`,
            ],
          };
        },
      });

      // Arrow ④: Back-calculate incoming carry-over (ΣC.O.M)_{connEnd} from far joint v
      const aBackCo = nextArrow();
      const badgeBackCo = arrowBadge(aBackCo);
      const coConn = affineSub(affineSub(mConn, femTotalExpr[connEnd.key]), dmExpr[connEnd.key]);
      coExpr[connEnd.key] = coConn;
      coBadges[connEnd.key] = badgeBackCo;

      rawEvents.push({
        arrowIndex: aBackCo,
        kind: 'origin_backcalc_co',
        jointId: u,
        targetJointId: v,
        title: `倒推遠端（節點 ${v}）傳遞至節點 ${u} 之傳遞彎矩 (ΣC.O.M)_{${connEnd.key}}`,
        build: (xLatex, sLatex) => {
          const femStr = formatAffineLatex(femTotalExpr[connEnd.key], xLatex, sLatex);
          const dmStr = formatAffineLatex(dmExpr[connEnd.key], xLatex, sLatex);
          const mStr = formatAffineLatex(mConn, xLatex, sLatex);
          const coStr = formatAffineLatex(coConn, xLatex, sLatex);
          return {
            description: `由桿端總彎矩等於固端彎矩、近端分配彎矩與遠端傳遞彎矩之和，倒推出他端（節點 ${v}）傳遞至 ${u} 端之傳遞彎矩 (ΣC.O.M)_{${connEnd.key}}。`,
            formulasLatex: [
              `(\\Sigma\\text{C.O.M})_{${connEnd.key}} = (\\Sigma M)_{${connEnd.key}} - \\text{FEM}_{${connEnd.key}} - (\\Sigma\\text{D.M})_{${connEnd.key}} = (${mStr}) - (${femStr}) - (${dmStr}) = ${coStr}`,
            ],
          };
        },
      });

      // Arrow ⑤: Infer arrival joint v's near-end ΣD.M from carry-over relation
      const aInferDm = nextArrow();
      const badgeInferDm = arrowBadge(aInferDm);
      const dmFar = affineScale(coConn, 1 / farEnd.coFactor);
      const dV = affineScale(dmFar, 1 / farEnd.df);
      jointDExpr[v] = dV;
      dmExpr[farEnd.key] = dmFar;
      dmBadges[farEnd.key] = badgeInferDm;

      const isHalfCof = Math.abs(farEnd.coFactor - 0.5) < 1e-5;
      const isNegOneCof = Math.abs(farEnd.coFactor + 1) < 1e-5;

      rawEvents.push({
        arrowIndex: aInferDm,
        kind: 'arrival_infer_dm',
        jointId: v,
        targetJointId: u,
        title: `由傳遞關係反推「到達點」節點 ${v} 之近端分配彎矩 (ΣD.M)_{${farEnd.key}}`,
        build: (xLatex, sLatex) => {
          const coStr = formatAffineLatex(coConn, xLatex, sLatex);
          const dmFarStr = formatAffineLatex(dmFar, xLatex, sLatex);
          const invFactorLatex = isHalfCof
            ? '2'
            : isNegOneCof
              ? '(-1)'
              : `\\frac{1}{${fmtCleanCoeff(farEnd.coFactor, 3)}}`;
          return {
            description: isHalfCof
              ? `因出發點 ${u} 所接收之傳遞彎矩恆為他端「到達點」${v} 近端分配彎矩之一半（COF = 1/2），乘以 2 即可反推 (ΣD.M)_{${farEnd.key}}。`
              : `由遠端傳遞關係 (ΣC.O.M)_{${connEnd.key}} = COF_{${farEnd.key}} · (ΣD.M)_{${farEnd.key}}，反推到達點 ${v} 之近端分配彎矩。`,
            formulasLatex: [
              `(\\Sigma\\text{D.M})_{${farEnd.key}} = ${invFactorLatex}\\,(\\Sigma\\text{C.O.M})_{${connEnd.key}} = ${invFactorLatex}\\,(${coStr}) = ${dmFarStr}`,
            ],
          };
        },
      });

      // Arrow ⑥: Fill other member ends' ΣD.M at arrival joint v by DF (μ) ratio
      const vEnds = endsByNode.get(v) ?? [];
      const otherActiveVEnds: Array<{ e: EndDescriptor; expr: AffineExpr; ratio: number }> = [];
      for (const ve of vEnds) {
        if (ve.key === farEnd.key) continue;
        if (ve.df > 1e-9) {
          const ratio = ve.df / farEnd.df;
          const veDm = affineScale(dmFar, ratio);
          dmExpr[ve.key] = veDm;
          otherActiveVEnds.push({ e: ve, expr: veDm, ratio });
        }
      }

      if (otherActiveVEnds.length > 0) {
        const aRatio = nextArrow();
        const badgeRatio = arrowBadge(aRatio);
        for (const item of otherActiveVEnds) {
          dmBadges[item.e.key] = badgeRatio;
        }
        rawEvents.push({
          arrowIndex: aRatio,
          kind: 'arrival_ratio_dm',
          jointId: v,
          title: `依到達點節點 ${v} 分配係數比例求其餘桿端分配彎矩 ΣD.M`,
          build: (xLatex, sLatex) => {
            const parts = otherActiveVEnds.map(
              (item) =>
                `(\\Sigma\\text{D.M})_{${item.e.key}} = \\frac{\\mu_{${item.e.key}}}{\\mu_{${farEnd.key}}}(\\Sigma\\text{D.M})_{${farEnd.key}} = ${fmtCleanCoeff(item.ratio, 4)}\\,(${formatAffineLatex(dmFar, xLatex, sLatex)}) = ${formatAffineLatex(item.expr, xLatex, sLatex)}`
            );
            return {
              description: `同一節點各桿端之總分配彎矩與其分配係數 μ 成正比，由 (ΣD.M)_{${farEnd.key}} 依比例求得節點 ${v} 其餘桿端分配彎矩。`,
              formulasLatex: parts,
            };
          },
        });
      }

      // Arrow ⑦: Carry over from arrival joint v to all other far ends (excluding connEnd already filled in ④)
      const carriedFromV: Array<{ fromKey: string; toKey: string; cof: number; expr: AffineExpr }> = [];
      for (const ve of vEnds) {
        if (ve.key === farEnd.key) continue;
        if (ve.isSpring || ve.isHingedAtThisEnd || !ve.farKey || Math.abs(ve.coFactor) < 1e-9) continue;
        if (ve.df <= 1e-9) continue;
        const vFar = endByKey.get(ve.farKey);
        if (!vFar || vFar.isHingedAtThisEnd) continue;
        const coVal = affineScale(dmExpr[ve.key], ve.coFactor);
        coExpr[vFar.key] = coVal;
        carriedFromV.push({
          fromKey: ve.key,
          toKey: vFar.key,
          cof: ve.coFactor,
          expr: coVal,
        });
      }

      if (carriedFromV.length > 0) {
        const aCoFar = nextArrow();
        const badgeCoFar = arrowBadge(aCoFar);
        for (const c of carriedFromV) {
          coBadges[c.toKey] = badgeCoFar;
        }
        rawEvents.push({
          arrowIndex: aCoFar,
          kind: 'arrival_co_far',
          jointId: v,
          title: `將到達點節點 ${v} 近端分配彎矩傳遞至其他遠端（ΣC.O.M）`,
          build: (xLatex, sLatex) => {
            const parts = carriedFromV.map(
              (c) =>
                `(\\Sigma\\text{C.O.M})_{${c.toKey}} = ${fmtCleanCoeff(c.cof, 2)}\\,(\\Sigma\\text{D.M})_{${c.fromKey}} = ${formatAffineLatex(c.expr, xLatex, sLatex)}`
            );
            return {
              description: `將節點 ${v} 各桿端近端分配彎矩乘以傳遞係數 COF 傳遞至各遠端。`,
              formulasLatex: [parts.join(',\\quad ')],
            };
          },
        });
      }

      assignedJoints.add(v);
      balancedJoints.add(u);
      continue;
    }

    // 2. No single-unknown propagation available -> pick best next seed joint ("出發點")
    //    Priority:
    //      (a) If an already-assigned unbalanced joint u has unassigned neighbors (e.g. a branch/loop),
    //          pick one of u's unassigned neighbors so u's remaining degree drops toward 1!
    //      (b) Otherwise, pick an unassigned joint with degree === 1 (chain endpoint, e.g., B in B-C-D),
    //          then degree === 0 (isolated joint), then lowest unassigned degree.
    let chosenSeed: string | null = null;

    // Check (a): neighbor of an already-assigned unbalanced joint with smallest unassigned degree >= 2
    let bestAssignedDeg = Infinity;
    for (const u of freeJointIds) {
      if (!assignedJoints.has(u) || balancedJoints.has(u)) continue;
      const incoming = getIncomingCoupledEnds(u).filter((it) => !assignedJoints.has(it.far.nodeId));
      if (incoming.length > 0 && incoming.length < bestAssignedDeg) {
        bestAssignedDeg = incoming.length;
        chosenSeed = incoming[0].far.nodeId;
      }
    }

    if (!chosenSeed) {
      const unassigned = freeJointIds.filter((id) => !assignedJoints.has(id));
      // Prefer degree 1 (chain endpoint) first, then degree 0 (isolated), then minimum degree
      const deg1 = unassigned.find((id) => countUnassignedIncoming(id) === 1);
      if (deg1) {
        chosenSeed = deg1;
      } else {
        const deg0 = unassigned.find((id) => countUnassignedIncoming(id) === 0);
        if (deg0) {
          chosenSeed = deg0;
        } else {
          let minDeg = Infinity;
          for (const id of unassigned) {
            const d = countUnassignedIncoming(id);
            if (d < minDeg) {
              minDeg = d;
              chosenSeed = id;
            }
          }
        }
      }
    }

    if (!chosenSeed) break;
    seedJoint(chosenSeed);
  }

  // Remaining unbalanced joints are the "到達點" (arrival joints) whose equilibrium solves x (and y, ...)
  const arrivalJointIds = freeJointIds.filter((id) => !balancedJoints.has(id));

  // Arrow ⑧ (final summation): Sum all remaining ends (at arrival joints and any remaining fixed supports)
  if (arrivalJointIds.length > 0) {
    const aArrSum = nextArrow();
    const badgeArrSum = arrowBadge(aArrSum);
    const summedArrivalEnds: Array<{ key: string; expr: AffineExpr }> = [];

    for (const e of ends) {
      if (totalBadges[e.key]) continue;
      const mE = affineAdd(affineAdd(femTotalExpr[e.key], dmExpr[e.key]), coExpr[e.key]);
      totalExpr[e.key] = mE;
      totalBadges[e.key] = badgeArrSum;
      if (arrivalJointIds.includes(e.nodeId) || !freeJointSet.has(e.nodeId)) {
        summedArrivalEnds.push({ key: e.key, expr: mE });
      }
    }

    rawEvents.push({
      arrowIndex: aArrSum,
      kind: 'arrival_sum_total',
      jointId: arrivalJointIds[0],
      title: `將「到達點」節點 ${arrivalJointIds.join('、')} 各桿端彎矩加總（ΣM）`,
      build: (xLatex, sLatex) => {
        const items = summedArrivalEnds.map(
          (item) => `(\\Sigma M)_{${item.key}} = ${formatAffineLatex(item.expr, xLatex, sLatex)}`
        );
        return {
          description: `將到達點節點 ${arrivalJointIds.join('、')}（及其相連固定支承端）各欄之固端彎矩、近端分配彎矩與遠端傳遞彎矩加總，得到以未知數表示之桿端總彎矩 ΣM，即可於下一步由到達點彎矩平衡求解。`,
          formulasLatex: items.length > 0 ? [items.join(',\\quad ')] : [],
        };
      },
    });
  } else {
    // No free joints (nJ === 0): simply compute totalExpr = femTotalExpr
    for (const e of ends) {
      totalExpr[e.key] = femTotalExpr[e.key];
    }
  }

  // Finalize seed variable symbols now that we know total nX
  const nX = seedMeta.length;
  const { latex: xSymbolsLatex, plain: xSymbolsPlain } = getSeedSymbols(nX);

  const propagationSteps: SyntheticMdPropagationStep[] = rawEvents.map((ev) => {
    const built = ev.build(xSymbolsLatex, swaySymbolsLatex);
    return {
      arrowIndex: ev.arrowIndex,
      arrowBadge: arrowBadge(ev.arrowIndex),
      kind: ev.kind,
      jointId: ev.jointId,
      targetJointId: ev.targetJointId,
      title: ev.title,
      description: built.description,
      formulasLatex: built.formulasLatex,
    };
  });

  // =========================================================================
  // 4. ASSEMBLE FINAL EQUILIBRIUM EQUATIONS AFTER FILLING THE SYMBOLIC TABLE
  //    (nX arrival-joint moment balance equations + nS sway shear equations)
  // =========================================================================
  const nCompact = nX + nS;
  const A = zeros(nCompact, nCompact);
  const b = new Array<number>(nCompact).fill(0);
  const equations: SyntheticMdEquation[] = [];
  const compactSymbolsLatex = [...xSymbolsLatex, ...swaySymbolsLatex];

  // 4a. Arrival joint moment balance equations: sum_{e at j} (ΣM)_e = M_{j,ext}
  for (let i = 0; i < arrivalJointIds.length; i++) {
    const jId = arrivalJointIds[i];
    const jEnds = endsByNode.get(jId) ?? [];
    const extCW = extJointMomentsCW[jId] ?? 0;

    let sumExpr = affineZero(nS);
    for (const e of jEnds) {
      sumExpr = affineAdd(sumExpr, totalExpr[e.key]);
    }

    for (let p = 0; p < nX; p++) {
      A[i][p] = cleanZero(sumExpr.xCoeffs[p] ?? 0, 1e-10);
    }
    for (let s = 0; s < nS; s++) {
      A[i][nX + s] = cleanZero(sumExpr.sCoeffs[s] ?? 0, 1e-10);
    }
    b[i] = cleanZero(extCW - sumExpr.constTerm, 1e-10);

    const symLeft = jEnds.map((e) => `(\\Sigma M)_{${e.key}}`).join(' + ');
    const sumTermsWithParens = jEnds
      .map((e) => {
        const s = formatAffineLatex(totalExpr[e.key], xSymbolsLatex, swaySymbolsLatex, 3);
        return s.includes(' + ') || s.includes(' - ') ? `(${s})` : s;
      })
      .join(' + ');
    const lhsExpanded = formatLinearTermsLatex(
      A[i].map((c, idx) => ({ coeff: c, symbol: compactSymbolsLatex[idx] })),
      4
    );

    equations.push({
      kind: 'joint',
      title: `到達點節點 ${jId} 彎矩平衡（\\sum M_{${jId}} = ${fmtCleanCoeff(extCW, 2)}）`,
      symbolicLatex: `${symLeft} = ${fmtCleanCoeff(extCW, 3)} \\;\\Longrightarrow\\; ${sumTermsWithParens} = ${fmtCleanCoeff(extCW, 3)}`,
      expandedLatex: `${lhsExpanded} = ${fmtNum(b[i], 3)}`,
    });
  }

  // 4b. Sway shear / virtual-work equilibrium equations using the symbolic (ΣM) from the table!
  const Kspring = computeSwaySpringMatrix(model, swayModes);

  for (let r = 0; r < nS; r++) {
    const row = nX + r;
    const mode = swayModes[r];
    const { rhs: wExt } = computeSwayExternalRhs(model, members, mode);

    let swayLhsExpr = affineZero(nS);
    const symParts: string[] = [];

    for (const m of members) {
      if (releaseHasShear(m.releaseStart) || releaseHasShear(m.releaseEnd)) continue;
      const psi = mode.memberChordRotations[m.memberId] ?? 0;
      if (Math.abs(psi) < 1e-9) continue;

      const startKey = `${m.startNodeId}${m.endNodeId}`;
      const endKey = `${m.endNodeId}${m.startNodeId}`;
      const cPsi = -psi;
      const deltaPerp = Math.abs(cPsi) * m.length;
      const lenStr = fmtNum(m.length, 3);
      const termSym =
        Math.abs(deltaPerp - 1) < 1e-4
          ? `\\frac{M_{${startKey}} + M_{${endKey}}}{${lenStr}}`
          : `\\frac{${fmtNum(deltaPerp, 3)}\\,(M_{${startKey}} + M_{${endKey}})}{${lenStr}}`;
      if (symParts.length === 0) {
        symParts.push(cPsi < 0 ? `-${termSym}` : termSym);
      } else {
        symParts.push(cPsi < 0 ? `- ${termSym}` : `+ ${termSym}`);
      }

      const pairExpr = affineAdd(totalExpr[startKey], totalExpr[endKey]);
      swayLhsExpr = affineAdd(swayLhsExpr, affineScale(pairExpr, cPsi));
    }

    // Translational springs contribution
    for (let s = 0; s < nS; s++) {
      const krs = Kspring[r][s];
      if (Math.abs(krs) > 1e-9) {
        const springCoeff = krs / (swayScaleEI[s] * model.baseEI);
        swayLhsExpr.sCoeffs[s] = cleanZero((swayLhsExpr.sCoeffs[s] ?? 0) + springCoeff, 1e-10);
        const absK = Math.abs(krs);
        const spTerm = `${fmtNum(absK, 2)}\\,${swayModes[s].symbol}`;
        if (symParts.length === 0) {
          symParts.push(krs < 0 ? `-${spTerm}` : spTerm);
        } else {
          symParts.push(krs < 0 ? `- ${spTerm}` : `+ ${spTerm}`);
        }
      }
    }

    for (let p = 0; p < nX; p++) {
      A[row][p] = cleanZero(swayLhsExpr.xCoeffs[p] ?? 0, 1e-10);
    }
    for (let s = 0; s < nS; s++) {
      A[row][nX + s] = cleanZero(swayLhsExpr.sCoeffs[s] ?? 0, 1e-10);
    }
    b[row] = cleanZero(wExt - swayLhsExpr.constTerm, 1e-10);

    const lhsExpanded = formatLinearTermsLatex(
      A[row].map((c, idx) => ({ coeff: c, symbol: compactSymbolsLatex[idx] })),
      4
    );

    equations.push({
      kind: 'sway',
      title: `側移模態 ${r + 1} 剪力平衡（${mode.symbol}）`,
      symbolicLatex: `${symParts.length > 0 ? symParts.join(' ') : '0'} = ${fmtNum(wExt, 3)}`,
      expandedLatex: `${lhsExpanded} = ${fmtNum(b[row], 3)}`,
    });
  }

  // Solve the compact arrival-joint (+ sway) linear system for [x_1..x_nX, S_1..S_nS]
  let solvedVec: number[] = [];
  if (nCompact > 0) {
    const sol = solveLinearSystem(A, b);
    if (!sol) {
      return {
        applicable: false,
        warning: hasAnyRigidMember
          ? '此結構含剛性桿（EI = ∞）閉合迴路或滑接耦合，傳統彎矩分配傳遞係數不適用，請參閱傾角變位法、直接勁度法或結構矩陣法。'
          : '綜合彎矩分配到達點平衡方程式矩陣奇異，無法求解，請確認結構邊界條件或參考結構矩陣法。',
        hasSway: nS > 0,
        femDetails,
        jointStiffnessTable,
        seedVars: [],
        originJointIds,
        arrivalJointIds,
        propagationSteps,
        symbolicTableRows: [],
        jointUnknowns: [],
        swayParams: [],
        equations,
        columns: [],
        tableRows: [],
        jointBalanceChecks: [],
        displacementSteps: [],
        endMoments: {},
        nodalDisplacements: {},
      };
    }
    solvedVec = sol.map((v) => cleanZero(v, 1e-9));
  }

  const solvedX = solvedVec.slice(0, nX);
  const solvedS = solvedVec.slice(nX, nX + nS);

  const seedVars: SyntheticMdSeedVar[] = seedMeta.map((sm, idx) => ({
    index: idx,
    symbol: xSymbolsLatex[idx],
    plainSymbol: xSymbolsPlain[idx],
    originJointId: sm.originJointId,
    scaleFactor: sm.scaleFactor,
    solvedValue: cleanZero(solvedX[idx] ?? 0, 1e-6),
    assignmentSummaryLatex: sm.assignedEnds
      .map((a) => `(\\Sigma\\text{D.M})_{${a.key}} = ${formatAffineLatex(dmExpr[a.key], xSymbolsLatex, swaySymbolsLatex)}`)
      .join(',\\; '),
  }));

  const swayParams: SyntheticMdSwayModeParam[] = swayModes.map((mode, s) => {
    const sVal = solvedS[s] ?? 0;
    const scale = swayScaleEI[s];
    const deltaVal = cleanZero(sVal / (scale * model.baseEI), 1e-9);
    const swayFemLatex: Array<{ key: string; expr: string; phi: number }> = [];
    for (const e of ends) {
      if (e.isSpring) continue;
      const phi = swayPhi[s][e.key] ?? 0;
      if (Math.abs(phi) > 1e-6) {
        swayFemLatex.push({
          key: e.key,
          phi,
          expr: formatLinearTermsLatex([{ coeff: phi, symbol: swaySymbolsLatex[s] }], 3),
        });
      }
    }

    return {
      modeIndex: s,
      symbol: swaySymbolsLatex[s],
      swaySymbol: mode.symbol,
      description: mode.description,
      scaleEI: cleanZero(scale, 1e-6),
      relationLatex: `${swaySymbolsLatex[s]} = ${fmtNum(scale, 4)}\\,EI_0\\,${mode.symbol}`,
      scaleReasonLatex: swayScaleReasons[s],
      memberSteps: swayMemberStepsList[s] ?? [],
      swayFemLatex,
      solvedS: cleanZero(sVal, 1e-6),
      solvedDelta: deltaVal,
    };
  });

  // Reconstruct total distributed moment D_i at every free joint by substituting solvedX & solvedS
  const solvedD: Record<string, number> = {};
  const jointUnknowns: SyntheticMdJointUnknown[] = freeJointIds.map((id, idx) => {
    const dVal = jointDExpr[id] ? affineEval(jointDExpr[id], solvedX, solvedS) : 0;
    solvedD[id] = dVal;
    const sumK = jointSumKRel[id] ?? 1;
    let thetaCW = 0;
    if (rigidLockedJoints.has(id)) {
      for (let s = 0; s < nS; s++) {
        const vec = red.basis[red.reducedSwayModes[s].basisColIndex];
        thetaCW += vec[idx] * swayParams[s].solvedDelta;
      }
    } else {
      thetaCW = dVal / (sumK * model.baseEI);
    }
    return {
      nodeId: id,
      symbol: `D_{${id}}`,
      sumKRel: cleanZero(sumK, 1e-6),
      initialUnbalanced: cleanZero(initialUnbalMap[id] ?? 0, 1e-6),
      externalMomentCW: cleanZero(extJointMomentsCW[id] ?? 0, 1e-6),
      unbalancedLatex: initialUnbalLatexMap[id] ?? '',
      solvedD: cleanZero(dVal, 1e-6),
      solvedThetaCW: cleanZero(thetaCW, 1e-9),
    };
  });

  // =========================================================================
  // 5. BUILD SYMBOLIC TABLE (Step 3) AND FINAL NUMERICAL TABLE (Step 5)
  // =========================================================================
  const columns: SyntheticMdColumn[] = ends.map((e) => ({
    key: e.key,
    nodeId: e.nodeId,
    memberId: e.memberId,
    farNodeId: e.farNodeId,
    df: cleanZero(e.df, 1e-6),
    cof: cleanZero(e.coFactor, 1e-6),
    kRel: cleanZero(e.kRel, 1e-6),
    isRigid: e.isRigid,
    isPinModified: e.isPinModified,
    isSpring: e.isSpring,
  }));

  const dfValues: Record<string, number> = {};
  const cofValues: Record<string, number> = {};
  const fem0Values: Record<string, number> = {};
  const swayExprValues: Record<string, string> = {};
  const swayNumValues: Record<string, number> = {};
  const symDmValues: Record<string, string> = {};
  const symCoValues: Record<string, string> = {};
  const symTotalValues: Record<string, string> = {};
  const totalDistValues: Record<string, number> = {};
  const totalCoValues: Record<string, number> = {};
  const finalValues: Record<string, number> = {};

  for (const e of ends) {
    dfValues[e.key] = cleanZero(e.df, 1e-6);
    cofValues[e.key] = cleanZero(e.coFactor, 1e-6);
    fem0Values[e.key] = cleanZero(fem0[e.key] ?? 0, 1e-6);

    let swayVal = 0;
    const swayTerms: Array<{ coeff: number; symbol: string }> = [];
    for (let s = 0; s < nS; s++) {
      const phi = swayPhi[s][e.key] ?? 0;
      if (Math.abs(phi) > 1e-6) {
        swayTerms.push({ coeff: phi, symbol: swaySymbolsPlain[s] });
        swayVal += phi * (solvedS[s] ?? 0);
      }
    }
    swayExprValues[e.key] = formatLinearTermsPlain(swayTerms, 3);
    swayNumValues[e.key] = cleanZero(swayVal, 1e-6);

    symDmValues[e.key] = formatAffinePlain(dmExpr[e.key], xSymbolsPlain, swaySymbolsPlain, 2);
    symCoValues[e.key] = formatAffinePlain(coExpr[e.key], xSymbolsPlain, swaySymbolsPlain, 2);
    symTotalValues[e.key] = formatAffinePlain(totalExpr[e.key], xSymbolsPlain, swaySymbolsPlain, 2);

    totalDistValues[e.key] = cleanZero(affineEval(dmExpr[e.key], solvedX, solvedS), 1e-6);
    totalCoValues[e.key] = cleanZero(affineEval(coExpr[e.key], solvedX, solvedS), 1e-6);
    finalValues[e.key] = cleanZero(affineEval(totalExpr[e.key], solvedX, solvedS), 1e-6);
  }

  // Recover fixed-base rigid member support moments if rigid members locked out sway modes
  if (hasAnyRigidMember && rawSwayModes.length > nS) {
    const fixedRigidEnds = ends.filter((e) => {
      if (!e.isRigid || e.isHingedAtThisEnd || e.isSpring) return false;
      if (freeJointIndex.has(e.nodeId) || pinEndNodes.has(e.nodeId)) return false;
      return rawSwayModes.some(
        (rm) => Math.abs(rm.memberChordRotations[e.memberId] ?? 0) > 1e-9
      );
    });

    const nFix = fixedRigidEnds.length;
    if (nFix > 0 && nFix <= rawSwayModes.length) {
      const fixedKeyIdx = new Map<string, number>();
      fixedRigidEnds.forEach((e, idx) => fixedKeyIdx.set(e.key, idx));

      const solvedNodeTrans: Record<string, { ux: number; uy: number }> = {};
      for (const node of model.nodes) {
        let ux = 0;
        let uy = 0;
        for (let s = 0; s < nS; s++) {
          const pat = swayModes[s].nodalPattern[node.id];
          if (pat) {
            ux += pat.ux * swayParams[s].solvedDelta;
            uy += pat.uy * swayParams[s].solvedDelta;
          }
        }
        solvedNodeTrans[node.id] = { ux, uy };
      }

      const nRawS = rawSwayModes.length;
      const Mraw = zeros(nRawS, nFix);
      const rhsRaw = new Array<number>(nRawS).fill(0);

      for (let r = 0; r < nRawS; r++) {
        const rm = rawSwayModes[r];
        const { rhs: wExt } = computeSwayExternalRhs(model, members, rm);
        let springWork = 0;
        for (const node of model.nodes) {
          const [kx, ky] = getActiveNodeSprings(node);
          if (kx <= 0 && ky <= 0) continue;
          const pat = rm.nodalPattern[node.id] ?? { ux: 0, uy: 0 };
          const tr = solvedNodeTrans[node.id] ?? { ux: 0, uy: 0 };
          springWork += kx * pat.ux * tr.ux + ky * pat.uy * tr.uy;
        }

        let knownSum = 0;
        for (const m of members) {
          if (releaseHasShear(m.releaseStart) || releaseHasShear(m.releaseEnd)) continue;
          const psi = rm.memberChordRotations[m.memberId] ?? 0;
          if (Math.abs(psi) < 1e-9) continue;
          const sKey = `${m.startNodeId}${m.endNodeId}`;
          const eKey = `${m.endNodeId}${m.startNodeId}`;
          const sFix = fixedKeyIdx.get(sKey);
          const eFix = fixedKeyIdx.get(eKey);
          if (sFix !== undefined) {
            Mraw[r][sFix] += -psi;
          } else {
            knownSum += -psi * (finalValues[sKey] ?? 0);
          }
          if (eFix !== undefined) {
            Mraw[r][eFix] += -psi;
          } else {
            knownSum += -psi * (finalValues[eKey] ?? 0);
          }
        }
        rhsRaw[r] = wExt - springWork - knownSum;
      }

      const MtM = zeros(nFix, nFix);
      const Mtr = new Array<number>(nFix).fill(0);
      for (let i = 0; i < nFix; i++) {
        for (let r = 0; r < nRawS; r++) {
          Mtr[i] += Mraw[r][i] * rhsRaw[r];
          for (let j = 0; j < nFix; j++) {
            MtM[i][j] += Mraw[r][i] * Mraw[r][j];
          }
        }
      }

      const solFix = solveLinearSystem(MtM, Mtr);
      if (solFix) {
        fixedRigidEnds.forEach((e, idx) => {
          const exactM = cleanZero(solFix[idx], 1e-6);
          finalValues[e.key] = exactM;
          totalCoValues[e.key] = cleanZero(
            exactM -
              (fem0Values[e.key] ?? 0) -
              (swayNumValues[e.key] ?? 0) -
              (totalDistValues[e.key] ?? 0),
            1e-6
          );
          equations.push({
            kind: 'sway',
            title: `剛性桿固定端支承彎矩平衡（鎖定側移靜力平衡求 M_{${e.key}}）`,
            symbolicLatex: `\\sum_m (-\\psi_m)(M_{ij} + M_{ji}) = \\delta W_{\\text{ext}}`,
            expandedLatex: `M_{${e.key}} = ${fmtNum(exactM, 3)}`,
          });
        });
      }
    }
  }

  // Verify against inextensible reference when multiple rigid members interact in an over-constrained loop
  if (hasAnyRigidMember) {
    let maxRigidDiscrepancy = 0;
    for (const refM of inextMembers) {
      const mIJ = finalValues[`${refM.startNodeId}${refM.endNodeId}`] ?? 0;
      const mJI = finalValues[`${refM.endNodeId}${refM.startNodeId}`] ?? 0;
      maxRigidDiscrepancy = Math.max(
        maxRigidDiscrepancy,
        Math.abs(mIJ - -refM.endForcesLocal[2]),
        Math.abs(mJI - -refM.endForcesLocal[5])
      );
    }
    if (maxRigidDiscrepancy > 1e-3) {
      return {
        applicable: false,
        warning:
          '此結構含多根剛性桿（EI = ∞）形成剛性超靜定迴路或剛體耦合，傳統彎矩分配傳遞係數（COF = 1/2）不適用，請參閱傾角變位法、直接勁度法或傳統結構矩陣法。',
        hasSway: nS > 0,
        femDetails,
        jointStiffnessTable,
        seedVars: [],
        originJointIds: [],
        arrivalJointIds: [],
        propagationSteps: [],
        symbolicTableRows: [],
        jointUnknowns: [],
        swayParams: [],
        equations,
        columns: [],
        tableRows: [],
        jointBalanceChecks: [],
        displacementSteps: [],
        endMoments: {},
        nodalDisplacements: {},
      };
    }
  }

  // Symbolic table rows (Step 3: filled BEFORE solving for x, S!)
  const symbolicTableRows: SyntheticMdTableRow[] = [
    { label: '分配係數 DF (μ)', type: 'df', values: dfValues },
    { label: '傳遞係數 COF', type: 'cof', values: cofValues },
    { label: '固端彎矩 FEM⁰', type: 'fem', values: fem0Values },
  ];
  if (nS > 0) {
    symbolicTableRows.push({
      label: '側移固端彎矩 FEM^Δ',
      type: 'sway_expr',
      textValues: swayExprValues,
    });
  }
  symbolicTableRows.push(
    {
      label: '近端分配彎矩 ΣD.M',
      type: 'sym_dist',
      textValues: symDmValues,
      cellBadges: dmBadges,
    },
    {
      label: '遠端傳遞彎矩 ΣC.O.M',
      type: 'sym_co',
      textValues: symCoValues,
      cellBadges: coBadges,
    },
    {
      label: '桿端總彎矩 ΣM（代數式）',
      type: 'sym_total',
      textValues: symTotalValues,
      cellBadges: totalBadges,
    }
  );

  // Numerical final table rows (Step 5: obtained by substituting solved x, S into the symbolic table!)
  const tableRows: SyntheticMdTableRow[] = [
    { label: '分配係數 DF (μ)', type: 'df', values: dfValues },
    { label: '傳遞係數 COF', type: 'cof', values: cofValues },
    { label: '固端彎矩 FEM⁰', type: 'fem', values: fem0Values },
  ];
  if (nS > 0) {
    tableRows.push({
      label: '側移固端彎矩 FEM^Δ',
      type: 'sway_val',
      values: swayNumValues,
    });
  }
  tableRows.push(
    { label: '近端分配彎矩 ΣD.M', type: 'dist', values: totalDistValues },
    { label: '遠端傳遞彎矩 ΣC.O.M', type: 'co', values: totalCoValues },
    { label: '最終桿端彎矩 ΣM', type: 'total', values: finalValues }
  );

  // Equilibrium check at every free joint
  const jointBalanceChecks = freeJointIds.map((jId) => {
    const jEnds = endsByNode.get(jId) ?? [];
    const sumM = cleanZero(
      jEnds.reduce((acc, e) => acc + (finalValues[e.key] ?? 0), 0),
      1e-6
    );
    const extCW = cleanZero(extJointMomentsCW[jId] ?? 0, 1e-6);
    return {
      nodeId: jId,
      sumMoment: sumM,
      externalMomentCW: extCW,
      residual: cleanZero(sumM - extCW, 1e-6),
    };
  });

  // Member end moments summary
  const endMoments: Record<string, { mij: number; mji: number }> = {};
  for (const m of members) {
    endMoments[m.memberId] = {
      mij: finalValues[`${m.startNodeId}${m.endNodeId}`] ?? 0,
      mji: finalValues[`${m.endNodeId}${m.startNodeId}`] ?? 0,
    };
  }

  // Reconstruct complete nodal displacements & rotations (ux, uy, theta CCW+)
  // and record detailed step-by-step derivations for Step 6!
  const displacementSteps: SyntheticMdDisplacementStep[] = [];
  const thetaCWMap: Record<string, number> = {};
  for (const ju of jointUnknowns) {
    thetaCWMap[ju.nodeId] = ju.solvedThetaCW;
  }

  // (A) Free joint total distributed moments D_i & rotations theta_i
  if (jointUnknowns.length > 0) {
    const rotFormulas: string[] = [];
    jointUnknowns.forEach((ju, idx) => {
      const jEnds = endsByNode.get(ju.nodeId) ?? [];
      const dmSumSym = jEnds
        .map((e) => `(\\Sigma\\text{D.M})_{${e.key}}`)
        .join(' + ');
      const dmSumNum = jEnds
        .map((e) => fmtParenVal(totalDistValues[e.key] ?? 0))
        .join(' + ');
      const dVal = cleanZero(ju.solvedD, 1e-6);
      const eiTheta = cleanZero(ju.solvedThetaCW * model.baseEI, 1e-6);
      const dirArrow =
        Math.abs(ju.solvedThetaCW) < 1e-10
          ? ''
          : ju.solvedThetaCW > 0
            ? '\\;(\\circlearrowright)'
            : '\\;(\\circlearrowleft)';

      rotFormulas.push(
        `D_{${ju.nodeId}} = ${dmSumSym} = ${dmSumNum} = ${fmtNum(dVal, 3)}\\;\\text{${mUnit}}`
      );

      if (rigidLockedJoints.has(ju.nodeId)) {
        const rigidTerms: string[] = [];
        for (let s = 0; s < nS; s++) {
          const vec = red.basis[red.reducedSwayModes[s].basisColIndex];
          const c = cleanZero(vec[idx] ?? 0, 1e-6);
          if (Math.abs(c) > 1e-7) {
            rigidTerms.push(`${fmtNum(c, 4)}\\,(${fmtNum(swayParams[s].solvedDelta, 6)})`);
          }
        }
        rotFormulas.push(
          `\\theta_{${ju.nodeId}}^{\\text{CW}} = ${rigidTerms.length > 0 ? rigidTerms.join(' + ') : '0'} = \\frac{${fmtNum(eiTheta, 3)}}{EI_0} = ${fmtNum(ju.solvedThetaCW, 6)}\\;\\text{rad}${dirArrow}`
        );
      } else {
        const sumKStr = fmtNum(ju.sumKRel, 4);
        rotFormulas.push(
          `\\theta_{${ju.nodeId}}^{\\text{CW}} = \\frac{D_{${ju.nodeId}}}{\\sum K_{${ju.nodeId}}} = \\frac{${fmtNum(dVal, 3)}}{${sumKStr}\\,EI_0} = \\frac{${fmtNum(eiTheta, 3)}}{EI_0} = ${fmtNum(ju.solvedThetaCW, 6)}\\;\\text{rad}${dirArrow}`
        );
      }
    });

    displacementSteps.push({
      category: 'free_joint_rotation',
      title: '1. 由各自由節點總分配彎矩 Dᵢ 反求節點轉角 θᵢ',
      description: `將步驟 5 表中各自由節點相連桿端之近端分配彎矩 ΣD.M 加總得 Dᵢ，再除以該節點之總抗彎勁度 ΣKᵢ = (ΣK_rel)·EI₀（本模型 EI₀ = ${fmtNum(model.baseEI, 1)}）：`,
      formulasLatex: rotFormulas,
    });
  }

  // (B) Sway displacements Delta_s from solved sway parameter S_s
  if (swayParams.length > 0) {
    const swayFormulas: string[] = [];
    for (const sp of swayParams) {
      const eiDelta = cleanZero(sp.solvedDelta * model.baseEI, 1e-6);
      const deltaMm = cleanZero(sp.solvedDelta * 1000, 1e-6);
      swayFormulas.push(
        `${sp.swaySymbol} = \\frac{${sp.symbol}}{${fmtNum(sp.scaleEI, 4)}\\,EI_0} = \\frac{${fmtNum(sp.solvedS, 3)}}{${fmtNum(sp.scaleEI, 4)}\\,EI_0} = \\frac{${fmtNum(eiDelta, 3)}}{EI_0} = ${fmtNum(sp.solvedDelta, 6)}\\;\\text{m} = ${fmtNum(deltaMm, 3)}\\;\\text{mm}`
      );
    }
    displacementSteps.push({
      category: 'sway_displacement',
      title: `${displacementSteps.length + 1}. 由側移參數 S 反求獨立側移位移量 Δ`,
      description: '由步驟 2 定義之側移固端彎矩參數關係 S = c·EI₀·Δ，代入步驟 4 解得之 S 值反求實際側移量：',
      formulasLatex: swayFormulas,
    });
  }

  // (C) Back-solve rotations at condensed true pin-leaf nodes (including when far end is internally hinged)
  const pinRotFormulas: string[] = [];
  for (const pinNodeId of pinEndNodes) {
    const incMember = members.find(
      (m) => m.startNodeId === pinNodeId || m.endNodeId === pinNodeId
    );
    if (!incMember) continue;
    const isStart = incMember.startNodeId === pinNodeId;
    const isThisHinged = isStart ? incMember.hingeStart : incMember.hingeEnd;
    if (isThisHinged) continue;
    if (releaseHasShear(incMember.releaseStart) || releaseHasShear(incMember.releaseEnd)) continue;

    let psi = 0;
    for (let s = 0; s < nS; s++) {
      psi += (swayModes[s].memberChordRotations[incMember.memberId] ?? 0) * swayParams[s].solvedDelta;
    }

    const farNodeId = isStart ? incMember.endNodeId : incMember.startNodeId;
    const endKey = `${pinNodeId}${farNodeId}`;

    if (incMember.isRigid) {
      thetaCWMap[pinNodeId] = psi;
      const eiTh = cleanZero(psi * model.baseEI, 1e-6);
      pinRotFormulas.push(
        `\\theta_{${pinNodeId}}^{\\text{CW}} = \\psi_{${endKey}} = \\frac{${fmtNum(eiTh, 3)}}{EI_0} = ${fmtNum(psi, 6)}\\;\\text{rad}`
      );
      continue;
    }

    const isFarHinged = isStart ? incMember.hingeEnd : incMember.hingeStart;

    const fRawStartCW = -incMember.femLocal[2];
    const fRawEndCW = -incMember.femLocal[5];
    const fThisCW = isStart ? fRawStartCW : fRawEndCW;
    const fFarCW = isStart ? fRawEndCW : fRawStartCW;

    const fpRec = computeMemberFlexuralParams(
      incMember,
      isFarHinged ? false : incMember.hingeStart,
      isFarHinged ? false : incMember.hingeEnd
    );
    const sThis = isStart ? fpRec.sii : fpRec.sjj;
    const sFar = isStart ? fpRec.sjj : fpRec.sii;
    const sOff = fpRec.sij;
    if (pinEndNodes.has(farNodeId) || isFarHinged) {
      const det = sThis * sFar - sOff * sOff;
      if (Math.abs(det) > 1e-12) {
        const rhsThis = -fThisCW;
        const rhsFar = -fFarCW;
        const thVal =
          psi + (incMember.length / incMember.EI) * ((sFar * rhsThis - sOff * rhsFar) / det);
        thetaCWMap[pinNodeId] = thVal;
        const eiTh = cleanZero(thVal * model.baseEI, 1e-6);
        const eiPsi = cleanZero(psi * model.baseEI, 1e-6);
        const dirArrow =
          Math.abs(thVal) < 1e-10 ? '' : thVal > 0 ? '\\;(\\circlearrowright)' : '\\;(\\circlearrowleft)';
        pinRotFormulas.push(
          `M_{${endKey}}=0,\\;M_{${farNodeId}${pinNodeId}}=0 \\;\\Rightarrow\\; EI_0\\theta_{${pinNodeId}}^{\\text{CW}} = ${fmtNum(eiPsi, 3)} + \\frac{${fmtNum(incMember.length, 2)}}{${fmtNum(incMember.iRel, 2)}}\\cdot\\frac{${fmtNum(sFar, 2)}(${fmtNum(rhsThis, 3)}) - ${fmtNum(sOff, 2)}(${fmtNum(rhsFar, 3)})}{${fmtNum(det, 2)}} = ${fmtNum(eiTh, 3)} \\;\\Rightarrow\\; \\theta_{${pinNodeId}}^{\\text{CW}} = ${fmtNum(thVal, 6)}\\;\\text{rad}${dirArrow}`
        );
      }
    } else if (sThis > 1e-12) {
      const thetaFarCW = thetaCWMap[farNodeId] ?? 0;
      const cofThis = sOff / sThis;
      const thVal =
        -cofThis * thetaFarCW + (1 + cofThis) * psi - (incMember.length / (sThis * incMember.EI)) * fThisCW;
      thetaCWMap[pinNodeId] = thVal;
      const eiTh = cleanZero(thVal * model.baseEI, 1e-6);
      const eiFar = cleanZero(thetaFarCW * model.baseEI, 1e-6);
      const eiPsi = cleanZero(psi * model.baseEI, 1e-6);
      const femTermEI = cleanZero((incMember.length / (sThis * incMember.iRel)) * fThisCW, 1e-6);
      const dirArrow =
        Math.abs(thVal) < 1e-10 ? '' : thVal > 0 ? '\\;(\\circlearrowright)' : '\\;(\\circlearrowleft)';
      const psiPart =
        Math.abs(eiPsi) > 1e-6 ? ` + ${fmtCleanCoeff(1 + cofThis, 3)}(${fmtNum(eiPsi, 3)})` : '';
      const femPart =
        Math.abs(femTermEI) > 1e-6
          ? ` - \\frac{${fmtNum(incMember.length, 2)}}{${fmtCleanCoeff(sThis, 2)}\\cdot${fmtNum(incMember.iRel, 2)}}(${fmtNum(fThisCW, 3)})`
          : '';
      pinRotFormulas.push(
        `M_{${endKey}}=0 \\;\\Rightarrow\\; EI_0\\theta_{${pinNodeId}}^{\\text{CW}} = -${fmtCleanCoeff(cofThis, 3)}\\,EI_0\\theta_{${farNodeId}}^{\\text{CW}}${Math.abs(eiPsi) > 1e-6 ? ` + ${fmtCleanCoeff(1 + cofThis, 3)}\\,EI_0\\psi_{${endKey}}` : ''}${Math.abs(femTermEI) > 1e-6 ? ` - \\frac{L}{${fmtCleanCoeff(sThis, 2)}I_{\\text{rel}}}FEM_{${endKey}}^0` : ''} = -${fmtCleanCoeff(cofThis, 3)}(${fmtNum(eiFar, 3)})${psiPart}${femPart} = ${fmtNum(eiTh, 3)}`
      );
      pinRotFormulas.push(
        `\\theta_{${pinNodeId}}^{\\text{CW}} = \\frac{${fmtNum(eiTh, 3)}}{EI_0} = ${fmtNum(thVal, 6)}\\;\\text{rad}${dirArrow}`
      );
    }
  }

  if (pinRotFormulas.length > 0) {
    displacementSteps.push({
      category: 'pin_end_rotation',
      title: `${displacementSteps.length + 1}. 凝縮鉸支／滾支端（K* = 3EI/L）轉角回代`,
      description: '採修正勁度凝縮之真實鉸支端或滾支端，由桿端彎矩 M = 0 之傾角變位關係回代求得端點轉角：',
      formulasLatex: pinRotFormulas,
    });
  }

  // (D) Nodal translations (ux, uy) assembled from sway modes
  const nodalDisplacements: Record<string, { ux: number; uy: number; theta: number }> = {};
  const transFormulas: string[] = [];
  for (const node of model.nodes) {
    let ux = 0;
    let uy = 0;
    const uxParts: string[] = [];
    const uyParts: string[] = [];
    for (let s = 0; s < nS; s++) {
      const pat = swayModes[s].nodalPattern[node.id];
      if (pat) {
        if (Math.abs(pat.ux) > 1e-9) {
          ux += pat.ux * swayParams[s].solvedDelta;
          const coeffStr = Math.abs(pat.ux - 1) < 1e-5 ? '' : Math.abs(pat.ux + 1) < 1e-5 ? '-' : `${fmtCleanCoeff(pat.ux, 3)}\\,`;
          uxParts.push(`${coeffStr}${swayParams[s].swaySymbol}`);
        }
        if (Math.abs(pat.uy) > 1e-9) {
          uy += pat.uy * swayParams[s].solvedDelta;
          const coeffStr = Math.abs(pat.uy - 1) < 1e-5 ? '' : Math.abs(pat.uy + 1) < 1e-5 ? '-' : `${fmtCleanCoeff(pat.uy, 3)}\\,`;
          uyParts.push(`${coeffStr}${swayParams[s].swaySymbol}`);
        }
      }
    }
    const cleanUx = cleanZero(ux, 1e-10);
    const cleanUy = cleanZero(uy, 1e-10);
    const thetaCCW = -(thetaCWMap[node.id] ?? 0);
    nodalDisplacements[node.id] = {
      ux: cleanUx,
      uy: cleanUy,
      theta: cleanZero(thetaCCW, 1e-10),
    };

    if (uxParts.length > 0 && Math.abs(cleanUx) > 1e-10) {
      const eiUx = cleanZero(cleanUx * model.baseEI, 1e-6);
      transFormulas.push(
        `u_{x,${node.id}} = ${uxParts.join(' + ')} = \\frac{${fmtNum(eiUx, 3)}}{EI_0} = ${fmtNum(cleanUx * 1000, 3)}\\;\\text{mm}`
      );
    }
    if (uyParts.length > 0 && Math.abs(cleanUy) > 1e-10) {
      const eiUy = cleanZero(cleanUy * model.baseEI, 1e-6);
      transFormulas.push(
        `u_{y,${node.id}} = ${uyParts.join(' + ')} = \\frac{${fmtNum(eiUy, 3)}}{EI_0} = ${fmtNum(cleanUy * 1000, 3)}\\;\\text{mm}`
      );
    }
  }

  if (transFormulas.length > 0) {
    displacementSteps.push({
      category: 'nodal_translation',
      title: `${displacementSteps.length + 1}. 各節點平移位移（uₓ, uᵧ）組裝`,
      description: '依各側移模態之幾何變位向量疊加求得各節點之水平與垂直位移：',
      formulasLatex: transFormulas,
    });
  }

  const warning = !model.ignoreAxialDeformation
    ? '綜合彎矩分配法假設桿件無軸向變形（EA→∞）；目前模型啟用了軸向變形，故結果與矩陣法略有差異。'
    : undefined;

  return {
    applicable: true,
    warning,
    hasSway: nS > 0,
    femDetails,
    jointStiffnessTable,
    seedVars,
    originJointIds,
    arrivalJointIds,
    propagationSteps,
    symbolicTableRows,
    jointUnknowns,
    swayParams,
    equations,
    columns,
    tableRows,
    jointBalanceChecks,
    displacementSteps,
    endMoments,
    nodalDisplacements,
  };
}
