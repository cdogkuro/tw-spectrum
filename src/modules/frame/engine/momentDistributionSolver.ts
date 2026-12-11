import type {
  FrameModel,
  MemberFemStepDetail,
  MemberResult,
  MomentDistributionDerivation,
  SyntheticMdColumn,
  SyntheticMdEquation,
  SyntheticMdJointUnknown,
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
        // Infinite flexural rigidity absorbs 100% of joint unbalanced moment (DF = 0 on flexible members)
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
    const coeffStr = Math.abs(absC - 1) < 1e-5 ? '' : `${fmtNum(absC, decimals)}\\,`;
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
    const coeffStr = Math.abs(absC - 1) < 1e-5 ? '' : `${fmtNum(absC, decimals)}`;
    const term = `${coeffStr}${symbol}`;
    if (parts.length === 0) {
      parts.push(c < 0 ? `-${term}` : term);
    } else {
      parts.push(c < 0 ? ` - ${term}` : ` + ${term}`);
    }
  }
  return parts.length === 0 ? '0' : parts.join('');
}

/**
 * Exact Synthetic Moment Distribution Method (綜合彎矩分配法 / 精確一次分配法).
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

  const freeJointIndex = new Map<string, number>();
  freeJointIds.forEach((id, i) => freeJointIndex.set(id, i));

  // Reduce sway modes with rigid-member kinematic constraints (e.g., eliminating sway locked by a fixed rigid column,
  // or coupling joint rotation theta_B = psi_AB * Delta on a pinned rigid column / rigid overhang)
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
  //    where S_s = scaleEI_s * EI_0 * Delta_s
  const nJ = freeJointIds.length;
  const nS = swayModes.length;
  const nUnk = nJ + nS;

  const swayPhi: Array<Record<string, number>> = [];
  const swayScaleEI: number[] = [];
  const swaySymbolsLatex: string[] = [];
  const swaySymbolsPlain: string[] = [];

  for (let s = 0; s < nS; s++) {
    const rs = red.reducedSwayModes[s];
    const mode = rs.mode;
    const vec = red.basis[rs.basisColIndex];
    const rawMap: Record<string, number> = {};
    let maxRaw = 0;

    const getForcedThetaCW = (nodeId: string): number => {
      const jIdx = freeJointIndex.get(nodeId);
      return jIdx !== undefined ? vec[jIdx] : 0;
    };

    for (const m of members) {
      const startKey = `${m.startNodeId}${m.endNodeId}`;
      const endKey = `${m.endNodeId}${m.startNodeId}`;
      const startDesc = endByKey.get(startKey);
      const endDesc = endByKey.get(endKey);
      const psi = mode.memberChordRotations[m.memberId] ?? 0;

      let rIJ = 0;
      let rJI = 0;
      if (m.isRigid) {
        // Rigid member does not bend; its joint balancing moment is carried by D_i (DF = 1)
        rIJ = 0;
        rJI = 0;
      } else {
        const thI = startDesc?.isHingedAtThisEnd ? 0 : getForcedThetaCW(m.startNodeId);
        const thJ = endDesc?.isHingedAtThisEnd ? 0 : getForcedThetaCW(m.endNodeId);
        const fp = computeMemberFlexuralParams(
          m,
          Boolean(startDesc?.isHingedAtThisEnd),
          Boolean(endDesc?.isHingedAtThisEnd)
        );
        const kBase = m.iRel / m.length;

        if (releaseHasShear(m.releaseStart) || releaseHasShear(m.releaseEnd)) {
          if (!startDesc?.isHingedAtThisEnd && !endDesc?.isHingedAtThisEnd) {
            rIJ = kBase * (fp.sii * thI + fp.sij * thJ);
            rJI = kBase * (fp.sij * thI + fp.sjj * thJ);
          }
        } else if (startDesc?.isHingedAtThisEnd && endDesc?.isHingedAtThisEnd) {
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
    }

    // Rotational springs attached to rigid-coupled joints under sway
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

    swayScaleEI.push(scale);
    swayPhi.push(phiMap);
    swaySymbolsLatex.push(nS === 1 ? 'S' : `S_${s + 1}`);
    swaySymbolsPlain.push(nS === 1 ? 'S' : `S${s + 1}`);
  }

  // 3. Assemble unified exact synthetic system A * [D_1..D_nJ, S_1..S_nS]^T = b
  const A = zeros(nUnk, nUnk);
  const b = new Array<number>(nUnk).fill(0);
  const equations: SyntheticMdEquation[] = [];
  const allSymbolsLatex = [
    ...freeJointIds.map((id) => `D_{${id}}`),
    ...swaySymbolsLatex,
  ];

  // 3a. Joint total-distribution equilibrium equations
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
  for (let i = 0; i < nJ; i++) {
    const jId = freeJointIds[i];
    const jEnds = ends.filter((e) => e.nodeId === jId);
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

    A[i][i] = 1;
    b[i] = cleanZero(-U0, 1e-8);

    const symbolicTerms: string[] = [`D_{${jId}}`];

    // Carry-over coupling from neighbor free joints
    for (const e of jEnds) {
      if (e.isSpring || e.isHingedAtThisEnd || !e.farKey) continue;
      const far = endByKey.get(e.farKey);
      if (!far || far.isHingedAtThisEnd || Math.abs(far.coFactor) < 1e-9) continue;
      const jIdx = freeJointIndex.get(far.nodeId);
      if (jIdx === undefined) continue;
      const coeff = far.coFactor * far.df;
      if (Math.abs(coeff) < 1e-9) continue;
      A[i][jIdx] += coeff;
      const cofLabel =
        Math.abs(far.coFactor - 0.5) < 1e-6
          ? '\\tfrac{1}{2}'
          : Math.abs(far.coFactor + 1) < 1e-6
            ? '(-1)'
            : fmtNum(far.coFactor, 2);
      symbolicTerms.push(`+ ${cofLabel}\\,DF_{${far.key}}\\,D_{${far.nodeId}}`);
    }

    // Sway FEM contribution at joint i
    for (let s = 0; s < nS; s++) {
      const phiSum = cleanZero(
        jEnds.reduce((acc, e) => acc + (swayPhi[s][e.key] ?? 0), 0),
        1e-8
      );
      if (Math.abs(phiSum) > 1e-9) {
        A[i][nJ + s] += phiSum;
        const absP = Math.abs(phiSum);
        const pStr = Math.abs(absP - 1) < 1e-5 ? '' : `${fmtNum(absP, 3)}\\,`;
        symbolicTerms.push(
          phiSum < 0 ? `- ${pStr}${swaySymbolsLatex[s]}` : `+ ${pStr}${swaySymbolsLatex[s]}`
        );
      }
    }

    const lhsExpanded = formatLinearTermsLatex(
      A[i].map((c, idx) => ({ coeff: c, symbol: allSymbolsLatex[idx] })),
      4
    );

    equations.push({
      kind: 'joint',
      title: `節點 ${jId} 綜合總分配平衡（\\sum M_{${jId}} = ${fmtNum(extCW, 2)}）`,
      symbolicLatex: `${symbolicTerms.join(' ')} = -U_{${jId}}^0 = ${fmtNum(b[i], 3)}`,
      expandedLatex: `${lhsExpanded} = ${fmtNum(b[i], 3)}`,
    });
  }

  // 3b. Sway shear / virtual-work equilibrium equations
  const Kspring = computeSwaySpringMatrix(model, swayModes);

  for (let r = 0; r < nS; r++) {
    const row = nJ + r;
    const mode = swayModes[r];
    const { rhs: wExt } = computeSwayExternalRhs(model, members, mode);
    let rhsVal = wExt;

    const symParts: string[] = [];

    for (const m of members) {
      if (releaseHasShear(m.releaseStart) || releaseHasShear(m.releaseEnd)) continue;
      const psi = mode.memberChordRotations[m.memberId] ?? 0;
      if (Math.abs(psi) < 1e-9) continue;

      const startKey = `${m.startNodeId}${m.endNodeId}`;
      const endKey = `${m.endNodeId}${m.startNodeId}`;
      const startDesc = endByKey.get(startKey);
      const endDesc = endByKey.get(endKey);

      const cPsi = -psi;
      const absPsi = Math.abs(cPsi);
      const mPair = `(M_{${startKey}} + M_{${endKey}})`;
      const termSym = `${fmtNum(absPsi, 3)}\\,${mPair}`;
      if (symParts.length === 0) {
        symParts.push(cPsi < 0 ? `-${termSym}` : termSym);
      } else {
        symParts.push(cPsi < 0 ? `- ${termSym}` : `+ ${termSym}`);
      }

      const f0Sum = (fem0[startKey] ?? 0) + (fem0[endKey] ?? 0);
      rhsVal += psi * f0Sum;

      if (startDesc && !startDesc.isHingedAtThisEnd) {
        const iIdx = freeJointIndex.get(startDesc.nodeId);
        if (iIdx !== undefined) {
          A[row][iIdx] += -psi * (1 + startDesc.coFactor) * startDesc.df;
        }
      }

      if (endDesc && !endDesc.isHingedAtThisEnd) {
        const jIdx = freeJointIndex.get(endDesc.nodeId);
        if (jIdx !== undefined) {
          A[row][jIdx] += -psi * (1 + endDesc.coFactor) * endDesc.df;
        }
      }

      for (let s = 0; s < nS; s++) {
        const phiPair = (swayPhi[s][startKey] ?? 0) + (swayPhi[s][endKey] ?? 0);
        if (Math.abs(phiPair) > 1e-9) {
          A[row][nJ + s] += -psi * phiPair;
        }
      }
    }

    // Translational springs contribution
    for (let s = 0; s < nS; s++) {
      const krs = Kspring[r][s];
      if (Math.abs(krs) > 1e-9) {
        const springCoeff = krs / (swayScaleEI[s] * model.baseEI);
        A[row][nJ + s] += springCoeff;
        const absK = Math.abs(krs);
        const spTerm = `${fmtNum(absK, 2)}\\,${swayModes[s].symbol}`;
        if (symParts.length === 0) {
          symParts.push(krs < 0 ? `-${spTerm}` : spTerm);
        } else {
          symParts.push(krs < 0 ? `- ${spTerm}` : `+ ${spTerm}`);
        }
      }
    }

    b[row] = cleanZero(rhsVal, 1e-8);

    const lhsExpanded = formatLinearTermsLatex(
      A[row].map((c, idx) => ({ coeff: c, symbol: allSymbolsLatex[idx] })),
      4
    );

    equations.push({
      kind: 'sway',
      title: `側移模態 ${r + 1} 剪力平衡（${mode.symbol}）`,
      symbolicLatex: `${symParts.length > 0 ? symParts.join(' ') : '0'} = ${fmtNum(wExt, 3)}`,
      expandedLatex: `${lhsExpanded} = ${fmtNum(b[row], 3)}`,
    });
  }

  // 4. Solve compact synthetic linear system directly (zero iteration!)
  let solvedVec: number[] = [];
  if (nUnk > 0) {
    const sol = solveLinearSystem(A, b);
    if (!sol) {
      return {
        applicable: false,
        warning: hasAnyRigidMember
          ? '此結構含剛性桿（EI = ∞）閉合迴路或滑接耦合，傳統彎矩分配傳遞係數不適用，請參閱傾角變位法、直接勁度法或結構矩陣法。'
          : '綜合彎矩分配聯立方程式矩陣奇異，無法求解，請確認結構邊界條件或參考結構矩陣法。',
        hasSway: nS > 0,
        femDetails,
        jointStiffnessTable,
        jointUnknowns: [],
        swayParams: [],
        equations,
        columns: [],
        tableRows: [],
        jointBalanceChecks: [],
        endMoments: {},
        nodalDisplacements: {},
      };
    }
    solvedVec = sol.map((v) => cleanZero(v, 1e-8));
  }

  const solvedS: number[] = [];
  const swayParams: SyntheticMdSwayModeParam[] = swayModes.map((mode, s) => {
    const sVal = solvedVec[nJ + s] ?? 0;
    solvedS.push(sVal);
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
      swayFemLatex,
      solvedS: cleanZero(sVal, 1e-6),
      solvedDelta: deltaVal,
    };
  });

  const solvedD: Record<string, number> = {};
  const jointUnknowns: SyntheticMdJointUnknown[] = freeJointIds.map((id, idx) => {
    const dVal = solvedVec[idx] ?? 0;
    solvedD[id] = dVal;
    const sumK = jointSumKRel[id] ?? 1;
    let thetaCW = 0;
    if (rigidLockedJoints.has(id)) {
      // Joint connected to EI = infinity member: rotation is governed by rigid kinematic coupling (0 if non-swaying, or psi * Delta)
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

  // Optional 2-joint infinite geometric-series loop ratio highlight (when 2 coupled free joints & no sway)
  let twoJointLoopNote: MomentDistributionDerivation['twoJointLoopNote'];
  if (nS === 0 && nJ === 2) {
    const c01 = cleanZero(A[0][1], 1e-7);
    const c10 = cleanZero(A[1][0], 1e-7);
    const ratio = cleanZero(c01 * c10, 1e-7);
    if (Math.abs(ratio) > 1e-6 && Math.abs(1 - ratio) > 1e-6) {
      const jA = freeJointIds[0];
      const jB = freeJointIds[1];
      const amp = cleanZero(1 / (1 - ratio), 1e-6);
      twoJointLoopNote = {
        jointA: jA,
        jointB: jB,
        ratio,
        formulaLatex: `r_{${jA}${jB}} = (${fmtNum(c01, 4)})(${fmtNum(c10, 4)}) = ${fmtNum(ratio, 5)} \\quad\\Rightarrow\\quad \\text{無窮等比綜合放大係數 } \\frac{1}{1 - r_{${jA}${jB}}} = ${fmtNum(amp, 5)}`,
      };
    }
  }

  // 5. Build ONE exact unified 綜合彎矩分配總表 (no iterative cycles!)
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

    const di = solvedD[e.nodeId] ?? 0;
    totalDistValues[e.key] = cleanZero(e.df * di, 1e-6);
  }

  for (const e of ends) {
    let co = 0;
    if (!e.isSpring && !e.isHingedAtThisEnd && e.farKey) {
      const far = endByKey.get(e.farKey);
      if (far && !far.isHingedAtThisEnd && Math.abs(far.coFactor) > 1e-9) {
        co = far.coFactor * (totalDistValues[far.key] ?? 0);
      }
    }
    totalCoValues[e.key] = cleanZero(co, 1e-6);
    finalValues[e.key] = cleanZero(
      (fem0Values[e.key] ?? 0) +
        (swayNumValues[e.key] ?? 0) +
        (totalDistValues[e.key] ?? 0) +
        co,
      1e-6
    );
  }

  // If fixed-base rigid members locked out one or more sway modes, their fixed-support end moments carry
  // the unpropped story shear rather than 0.5*DM; recover them from the locked sway equilibrium equations.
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
        jointUnknowns: [],
        swayParams: [],
        equations,
        columns: [],
        tableRows: [],
        jointBalanceChecks: [],
        endMoments: {},
        nodalDisplacements: {},
      };
    }
  }

  const tableRows: SyntheticMdTableRow[] = [
    { label: '分配係數 DF', type: 'df', values: dfValues },
    { label: '傳遞係數 COF', type: 'cof', values: cofValues },
    { label: '載重固端彎矩 FEM⁰', type: 'fem', values: fem0Values },
  ];

  if (nS > 0) {
    tableRows.push({
      label: `側移固端代數式 FEM^Δ`,
      type: 'sway_expr',
      textValues: swayExprValues,
    });
    tableRows.push({
      label: '側移固端彎矩 FEM^Δ',
      type: 'sway_val',
      values: swayNumValues,
    });
  }

  tableRows.push(
    { label: '總分配彎矩 ΣDM (= DF·Dᵢ)', type: 'dist', values: totalDistValues },
    { label: '總傳遞彎矩 ΣCM (= COF·ΣDM遠)', type: 'co', values: totalCoValues },
    { label: '最終桿端彎矩 M（精確解）', type: 'total', values: finalValues }
  );

  // Equilibrium check at every free joint
  const jointBalanceChecks = freeJointIds.map((jId) => {
    const jEnds = ends.filter((e) => e.nodeId === jId);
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
  const thetaCWMap: Record<string, number> = {};
  for (const ju of jointUnknowns) {
    thetaCWMap[ju.nodeId] = ju.solvedThetaCW;
  }

  // Back-solve rotations at condensed true pin-leaf nodes (where K* = 3EI/L or rigid pin leaf was applied)
  for (const pinNodeId of pinEndNodes) {
    const incMember = members.find(
      (m) => m.startNodeId === pinNodeId || m.endNodeId === pinNodeId
    );
    if (!incMember) continue;
    const isStart = incMember.startNodeId === pinNodeId;
    const isThisHinged = isStart ? incMember.hingeStart : incMember.hingeEnd;
    if (isThisHinged) continue; // explicit internal hinge -> nodal theta is dummy 0
    if (releaseHasShear(incMember.releaseStart) || releaseHasShear(incMember.releaseEnd)) continue;

    let psi = 0;
    for (let s = 0; s < nS; s++) {
      psi += (swayModes[s].memberChordRotations[incMember.memberId] ?? 0) * swayParams[s].solvedDelta;
    }

    if (incMember.isRigid) {
      thetaCWMap[pinNodeId] = psi;
      continue;
    }

    const farNodeId = isStart ? incMember.endNodeId : incMember.startNodeId;
    const isFarHinged = isStart ? incMember.hingeEnd : incMember.hingeStart;
    if (isFarHinged) continue;

    const fRawStartCW = -incMember.femLocal[2];
    const fRawEndCW = -incMember.femLocal[5];
    const fThisCW = isStart ? fRawStartCW : fRawEndCW;
    const fFarCW = isStart ? fRawEndCW : fRawStartCW;

    const fpRec = computeMemberFlexuralParams(incMember, incMember.hingeStart, incMember.hingeEnd);
    const sThis = isStart ? fpRec.sii : fpRec.sjj;
    const sFar = isStart ? fpRec.sjj : fpRec.sii;
    const sOff = fpRec.sij;
    if (pinEndNodes.has(farNodeId)) {
      const det = sThis * sFar - sOff * sOff;
      if (Math.abs(det) > 1e-12) {
        const rhsThis = -fThisCW;
        const rhsFar = -fFarCW;
        thetaCWMap[pinNodeId] =
          psi + (incMember.length / incMember.EI) * ((sFar * rhsThis - sOff * rhsFar) / det);
      }
    } else if (sThis > 1e-12) {
      const thetaFarCW = thetaCWMap[farNodeId] ?? 0;
      const cofThis = sOff / sThis;
      thetaCWMap[pinNodeId] =
        -cofThis * thetaFarCW + (1 + cofThis) * psi - (incMember.length / (sThis * incMember.EI)) * fThisCW;
    }
  }

  const nodalDisplacements: Record<string, { ux: number; uy: number; theta: number }> = {};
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
    const thetaCCW = -(thetaCWMap[node.id] ?? 0);
    nodalDisplacements[node.id] = {
      ux: cleanZero(ux, 1e-10),
      uy: cleanZero(uy, 1e-10),
      theta: cleanZero(thetaCCW, 1e-10),
    };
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
    jointUnknowns,
    swayParams,
    twoJointLoopNote,
    equations,
    columns,
    tableRows,
    jointBalanceChecks,
    endMoments,
    nodalDisplacements,
  };
}
