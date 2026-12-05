import type {
  FrameModel,
  MemberResult,
  MomentDistributionDerivation,
  SyntheticMdColumn,
  SyntheticMdEquation,
  SyntheticMdJointUnknown,
  SyntheticMdSwayModeParam,
  SyntheticMdTableRow,
} from '../types/frame';
import { getActiveNodeSprings, getSupportRestraints, releaseHasShear } from './femEngine';
import { cleanZero, fmtNum, solveLinearSystem, zeros } from './matrixMath';
import {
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
  kRel: number; // relative K / EI_0 (4*I/L, 3*I/L, 1*I/L, or k_theta/EI_0)
  coFactor: number; // 0.5, -1, or 0
  df: number;
  isPinModified: boolean;
  isHingedAtThisEnd: boolean;
  isSpring?: boolean;
  springKtheta?: number;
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

    // Start end (i -> j)
    let kStart = (4 * m.iRel) / m.length;
    let coStart = 0.5;
    let modStart = false;
    if (isShearReleased) {
      if (startHinged || endHinged) {
        kStart = 0;
        coStart = 0;
      } else {
        kStart = m.iRel / m.length;
        coStart = -1;
        modStart = true;
      }
    } else if (startHinged) {
      kStart = 0;
      coStart = 0;
    } else if (endHinged) {
      kStart = (3 * m.iRel) / m.length;
      coStart = 0;
      modStart = true;
    }

    // End end (j -> i)
    let kEnd = (4 * m.iRel) / m.length;
    let coEnd = 0.5;
    let modEnd = false;
    if (isShearReleased) {
      if (startHinged || endHinged) {
        kEnd = 0;
        coEnd = 0;
      } else {
        kEnd = m.iRel / m.length;
        coEnd = -1;
        modEnd = true;
      }
    } else if (endHinged) {
      kEnd = 0;
      coEnd = 0;
    } else if (startHinged) {
      kEnd = (3 * m.iRel) / m.length;
      coEnd = 0;
      modEnd = true;
    }

    ends.push({
      key: `${m.startNodeId}${m.endNodeId}`,
      memberId: m.memberId,
      nodeId: m.startNodeId,
      farNodeId: m.endNodeId,
      isStart: true,
      farKey: `${m.endNodeId}${m.startNodeId}`,
      length: m.length,
      iRel: m.iRel,
      kRel: kStart,
      coFactor: coStart,
      df: 0,
      isPinModified: modStart,
      isHingedAtThisEnd: startHinged,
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
      kRel: kEnd,
      coFactor: coEnd,
      df: 0,
      isPinModified: modEnd,
      isHingedAtThisEnd: endHinged,
    });
  }

  const jointStiffnessTable: MomentDistributionDerivation['jointStiffnessTable'] = [];
  const freeJointIds: string[] = [];
  const jointSumKRel: Record<string, number> = {};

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
    const sumK = nodeEnds.reduce((acc, e) => acc + e.kRel, 0);
    jointSumKRel[node.id] = sumK;
    const isFixed = mRestrained;
    const isPinLeaf = pinEndNodes.has(node.id);

    if (!isFixed && !isPinLeaf && sumK > 1e-12) {
      freeJointIds.push(node.id);
    }

    for (const e of nodeEnds) {
      if (isFixed || e.isHingedAtThisEnd) {
        e.df = 0;
      } else if (isPinLeaf) {
        e.df = 1;
      } else {
        e.df = sumK > 1e-12 ? e.kRel / sumK : 0;
      }
    }

    jointStiffnessTable.push({
      nodeId: node.id,
      support: node.support,
      sumKRel: cleanZero(sumK, 1e-6),
      members: nodeEnds.map((e) => ({
        memberId: e.memberId,
        farNodeId: e.farNodeId,
        length: e.length,
        iRel: e.iRel,
        stiffnessFactor: cleanZero(e.kRel, 1e-6),
        stiffnessFormula: e.isSpring
          ? `kθ / EI₀ = ${fmtNum(e.springKtheta ?? 0, 1)} / ${fmtNum(model.baseEI, 0)}（抗彎彈簧）`
          : e.isHingedAtThisEnd
            ? '0（鉸端）'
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

  return { ends, jointStiffnessTable, freeJointIds, jointSumKRel, pinEndNodes };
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
 *
 * Instead of traditional iterative Hardy Cross cycles (第1次分配、第1次傳遞...第8次傳遞),
 * this method synthesizes all infinite distribution/carry-over cycles into exact
 * total joint balancing moments D_i and sway fixed-end moment unknowns S_s,
 * solves the compact synthetic balance equations once, and builds a single exact
 * 綜合彎矩分配總表 with zero truncation error:
 *
 *   M_ij = FEM_ij^0 + sum_s (phi_ij^(s) * S_s) + DF_ij * D_i + COF_ji * DF_ji * D_j
 */
export function solveMomentDistribution(
  model: FrameModel,
  members: MemberResult[]
): MomentDistributionDerivation {
  const swayModes = extractSwayModes(model, members);
  const { ends, jointStiffnessTable, freeJointIds, jointSumKRel, pinEndNodes } = buildMemberEnds(
    model,
    members
  );

  const endByKey = new Map<string, EndDescriptor>();
  for (const e of ends) endByKey.set(e.key, e);

  const freeJointIndex = new Map<string, number>();
  freeJointIds.forEach((id, i) => freeJointIndex.set(id, i));

  // 1. Load fixed-end moments FEM^0 (CW+ convention, with pin-leaf release)
  const fem0: Record<string, number> = {};
  for (const e of ends) fem0[e.key] = 0;

  for (const m of members) {
    const startKey = `${m.startNodeId}${m.endNodeId}`;
    const endKey = `${m.endNodeId}${m.startNodeId}`;
    const startDesc = endByKey.get(startKey);
    const endDesc = endByKey.get(endKey);

    let fIJ = cleanZero(-m.femLocal[2], 1e-8);
    let fJI = cleanZero(-m.femLocal[5], 1e-8);

    // If start end is a modified pin leaf (not already condensed as internal hinge), release it into far end
    if (startDesc?.isHingedAtThisEnd && !m.hingeStart) {
      if (!endDesc?.isHingedAtThisEnd) {
        fJI -= 0.5 * fIJ;
      }
      fIJ = 0;
    }
    if (endDesc?.isHingedAtThisEnd && !m.hingeEnd) {
      if (!startDesc?.isHingedAtThisEnd) {
        fIJ -= 0.5 * fJI;
      }
      fJI = 0;
    }

    fem0[startKey] = cleanZero(fIJ, 1e-8);
    fem0[endKey] = cleanZero(fJI, 1e-8);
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
    const mode = swayModes[s];
    const rawMap: Record<string, number> = {};
    let maxRaw = 0;

    for (const m of members) {
      const startKey = `${m.startNodeId}${m.endNodeId}`;
      const endKey = `${m.endNodeId}${m.startNodeId}`;
      const startDesc = endByKey.get(startKey);
      const endDesc = endByKey.get(endKey);
      const psi = mode.memberChordRotations[m.memberId] ?? 0;

      let rIJ = 0;
      let rJI = 0;
      if (releaseHasShear(m.releaseStart) || releaseHasShear(m.releaseEnd)) {
        rIJ = 0;
        rJI = 0;
      } else if (startDesc?.isHingedAtThisEnd && endDesc?.isHingedAtThisEnd) {
        rIJ = 0;
        rJI = 0;
      } else if (startDesc?.isHingedAtThisEnd) {
        rIJ = 0;
        rJI = (-3 * m.iRel * psi) / m.length;
      } else if (endDesc?.isHingedAtThisEnd) {
        rIJ = (-3 * m.iRel * psi) / m.length;
        rJI = 0;
      } else {
        rIJ = (-6 * m.iRel * psi) / m.length;
        rJI = (-6 * m.iRel * psi) / m.length;
      }

      rawMap[startKey] = rIJ;
      rawMap[endKey] = rJI;
      maxRaw = Math.max(maxRaw, Math.abs(rIJ), Math.abs(rJI));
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

  // 3a. Joint total-distribution equilibrium equations:
  //     D_i + sum_j (COF_ji * DF_ji) * D_j + sum_s (sum_{e in i} phi_e^(s)) * S_s = -U_i^0
  const initialUnbalMap: Record<string, number> = {};
  for (let i = 0; i < nJ; i++) {
    const jId = freeJointIds[i];
    const jEnds = ends.filter((e) => e.nodeId === jId);
    const extCW = extJointMomentsCW[jId] ?? 0;
    const sumFem0 = jEnds.reduce((acc, e) => acc + (fem0[e.key] ?? 0), 0);
    const U0 = cleanZero(sumFem0 - extCW, 1e-8);
    initialUnbalMap[jId] = U0;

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

  // 3b. Sway shear / virtual-work equilibrium equations:
  //     sum_m -(M_ij + M_ji) * psi_m^(r) + sum_s (K_spring[r][s] / (scale_s * EI_0)) * S_s = W_ext^(r)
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

      // Symbolic shear term: -(psi) * (M_ij + M_ji)
      const cPsi = -psi;
      const absPsi = Math.abs(cPsi);
      const mPair = `(M_{${startKey}} + M_{${endKey}})`;
      const termSym = `${fmtNum(absPsi, 3)}\\,${mPair}`;
      if (symParts.length === 0) {
        symParts.push(cPsi < 0 ? `-${termSym}` : termSym);
      } else {
        symParts.push(cPsi < 0 ? `- ${termSym}` : `+ ${termSym}`);
      }

      // Constant load FEM part moved to RHS: -psi*(FEM_ij + FEM_ji) on LHS => +psi*(FEM_ij + FEM_ji) on RHS
      rhsVal += psi * ((fem0[startKey] ?? 0) + (fem0[endKey] ?? 0));

      // Joint D_i (start node) contribution to M_ij + M_ji: (1 + COF_ij) * DF_ij * D_i
      if (startDesc && !startDesc.isHingedAtThisEnd) {
        const iIdx = freeJointIndex.get(startDesc.nodeId);
        if (iIdx !== undefined) {
          A[row][iIdx] += -psi * (1 + startDesc.coFactor) * startDesc.df;
        }
      }

      // Joint D_j (end node) contribution to M_ij + M_ji: (1 + COF_ji) * DF_ji * D_j
      if (endDesc && !endDesc.isHingedAtThisEnd) {
        const jIdx = freeJointIndex.get(endDesc.nodeId);
        if (jIdx !== undefined) {
          A[row][jIdx] += -psi * (1 + endDesc.coFactor) * endDesc.df;
        }
      }

      // Sway S_s contribution to M_ij + M_ji: (phi_ij^(s) + phi_ji^(s)) * S_s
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
        warning: '綜合彎矩分配聯立方程式矩陣奇異，無法求解，請確認結構邊界條件或參考結構矩陣法。',
        hasSway: nS > 0,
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

  const solvedD: Record<string, number> = {};
  const jointUnknowns: SyntheticMdJointUnknown[] = freeJointIds.map((id, idx) => {
    const dVal = solvedVec[idx] ?? 0;
    solvedD[id] = dVal;
    const sumK = jointSumKRel[id] ?? 1;
    return {
      nodeId: id,
      symbol: `D_{${id}}`,
      sumKRel: cleanZero(sumK, 1e-6),
      initialUnbalanced: cleanZero(initialUnbalMap[id] ?? 0, 1e-6),
      externalMomentCW: cleanZero(extJointMomentsCW[id] ?? 0, 1e-6),
      solvedD: cleanZero(dVal, 1e-6),
      solvedThetaCW: cleanZero(dVal / (sumK * model.baseEI), 1e-9),
    };
  });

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

    // Sway algebraic expression & exact numerical value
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

    // Exact total distributed moment: Sigma DM_ij = DF_ij * D_i
    const di = solvedD[e.nodeId] ?? 0;
    totalDistValues[e.key] = cleanZero(e.df * di, 1e-6);
  }

  // Exact total carry-over moment: Sigma CM_ij = COF_ji * Sigma DM_ji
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

  // Back-solve rotations at condensed true pin-leaf nodes (where K* = 3EI/L was applied)
  for (const pinNodeId of pinEndNodes) {
    const incMember = members.find(
      (m) => m.startNodeId === pinNodeId || m.endNodeId === pinNodeId
    );
    if (!incMember) continue;
    const isStart = incMember.startNodeId === pinNodeId;
    const isThisHinged = isStart ? incMember.hingeStart : incMember.hingeEnd;
    if (isThisHinged) continue; // explicit internal hinge -> nodal theta is dummy 0
    if (releaseHasShear(incMember.releaseStart) || releaseHasShear(incMember.releaseEnd)) continue;

    const farNodeId = isStart ? incMember.endNodeId : incMember.startNodeId;
    const isFarHinged = isStart ? incMember.hingeEnd : incMember.hingeStart;
    if (isFarHinged) continue;

    let psi = 0;
    for (let s = 0; s < nS; s++) {
      psi += (swayModes[s].memberChordRotations[incMember.memberId] ?? 0) * swayParams[s].solvedDelta;
    }

    const fRawStartCW = -incMember.femLocal[2];
    const fRawEndCW = -incMember.femLocal[5];
    const fThisCW = isStart ? fRawStartCW : fRawEndCW;
    const fFarCW = isStart ? fRawEndCW : fRawStartCW;

    if (pinEndNodes.has(farNodeId)) {
      // Both ends are unrestrained pin leaves (e.g. single-span simply supported beam)
      thetaCWMap[pinNodeId] =
        psi + (incMember.length / (6 * incMember.EI)) * (-2 * fThisCW + fFarCW);
    } else {
      const thetaFarCW = thetaCWMap[farNodeId] ?? 0;
      thetaCWMap[pinNodeId] =
        -0.5 * thetaFarCW + 1.5 * psi - (incMember.length / (4 * incMember.EI)) * fThisCW;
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
