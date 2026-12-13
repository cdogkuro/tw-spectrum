import type {
  DirectStiffnessCondensedNode,
  DirectStiffnessDerivation,
  DirectStiffnessDofSpec,
  DirectStiffnessModifiedMember,
  DirectStiffnessUnitCase,
  DirectStiffnessUnitMemberEffect,
  FrameModel,
  MemberFemStepDetail,
  MemberResult,
} from '../types/frame';
import {
  computeMemberFlexuralParams,
  getActiveNodeSprings,
  getEffectiveInternalJoint,
  getSupportRestraints,
  releaseHasShear,
  solveFrameDSM,
} from './femEngine';
import { buildMemberFemDetail } from './femDetailBuilder';
import { cleanZero, fmtNum, solveLinearSystem, zeros } from './matrixMath';
import {
  buildRigidKinematicReduction,
  computeSwaySpringMatrix,
  extractSwayModes,
} from './slopeDeflectionSolver';

function formatSumExprLatex(terms: Array<{ label: string; value: number }>): string {
  if (terms.length === 0) return '0';
  const parts: string[] = [];
  for (const t of terms) {
    const v = cleanZero(t.value, 1e-6);
    if (v === 0) continue;
    if (parts.length === 0) {
      parts.push(t.label);
    } else {
      parts.push(t.label.startsWith('-') ? `- ${t.label.slice(1).trim()}` : `+ ${t.label}`);
    }
  }
  return parts.length === 0 ? '0' : parts.join(' ');
}

interface EffectiveMemberState {
  member: MemberResult;
  origHingeStart: boolean;
  origHingeEnd: boolean;
  condStart: boolean;
  condEnd: boolean;
  effHingeStart: boolean;
  effHingeEnd: boolean;
  isShearReleased: boolean;
  /** Original FEM (CW+) from femEngine before new condensation */
  femIJ0: number;
  femJI0: number;
  /** Modified FEM (CW+) after zero-moment condensation */
  femIJ: number;
  femJI: number;
  /** Modified local fixed-end shears (local +y) after zero-moment condensation */
  viMod: number;
  vjMod: number;
  niMod: number;
  njMod: number;
}

/**
 * Hand-Calculation Direct Stiffness Method (直接勁度法 / 單位變位勁度法)
 * with Zero-Moment Static Condensation, Rigid-Member (EI = ∞) Kinematic Reduction,
 * & Member Stiffness Modification.
 */
export function solveDirectStiffness(
  model: FrameModel,
  members: MemberResult[]
): DirectStiffnessDerivation {
  const fUnit = model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const rawSwayModes = extractSwayModes(model, members);
  const hasAnyRigidMember = members.some((m) => m.isRigid);
  const inextMembers =
    hasAnyRigidMember && !model.ignoreAxialDeformation
      ? solveFrameDSM({ ...model, ignoreAxialDeformation: true }).members
      : members;
  const inextMemberMap = new Map(inextMembers.map((m) => [m.memberId, m]));

  // 1. Identify zero-moment condensed nodes (internal hinges, exterior pin/roller supports,
  //    or nodes with member-end hinge leaving <= 1 rigid member end, without k_theta)
  const condensedNodeIds = new Set<string>();
  const condensedNodes: DirectStiffnessCondensedNode[] = [];
  const freeRotNodes: string[] = [];
  const rotIndexMap = new Map<string, number>();

  for (const node of model.nodes) {
    const [, , mRestrained] = getSupportRestraints(node.support);
    if (mRestrained) continue;

    const [, , kTheta] = getActiveNodeSprings(node);
    const allIncident = members.filter(
      (m) => m.startNodeId === node.id || m.endNodeId === node.id
    );
    const rigidIncident = members.filter(
      (m) =>
        (m.startNodeId === node.id && !m.hingeStart) ||
        (m.endNodeId === node.id && !m.hingeEnd)
    );

    // Case A: All incident members are already hinged at this node (internal hinge / member hinges)
    if (rigidIncident.length === 0) {
      if (allIncident.length > 0) {
        const effJoint = getEffectiveInternalJoint(node);
        condensedNodes.push({
          nodeId: node.id,
          kind: effJoint === 'hinge' ? 'internal_hinge' : 'member_hinge',
          reason:
            effJoint === 'hinge'
              ? `節點 ${node.id} 為內鉸接（M = 0），不計轉角自由度`
              : `節點 ${node.id} 所連桿端均為鉸接（M = 0），不計轉角自由度`,
        });
      }
      continue;
    }

    // Case B: Exactly 1 non-hinged member end connected, no rotational spring, and
    //         node is pin support, roller support, or shares a joint with another hinged member
    if (rigidIncident.length === 1 && kTheta <= 0) {
      const targetMember = rigidIncident[0];
      const isShearRel =
        releaseHasShear(targetMember.releaseStart) || releaseHasShear(targetMember.releaseEnd);
      const isPinSupport = node.support === 'pin';
      const isRollerSupport = node.support === 'roller_x' || node.support === 'roller_y';
      const hasOtherHingedMember = allIncident.length > 1;

      if (!isShearRel && (isPinSupport || isRollerSupport || hasOtherHingedMember)) {
        condensedNodeIds.add(node.id);
        const kind: DirectStiffnessCondensedNode['kind'] = isPinSupport
          ? 'pin_support'
          : isRollerSupport
            ? 'roller_support'
            : 'member_hinge';
        const kindLabel = isPinSupport
          ? '外端鉸支承'
          : isRollerSupport
            ? '外端滾支承'
            : '內鉸接相鄰單桿端';
        condensedNodes.push({
          nodeId: node.id,
          kind,
          reason: `節點 ${node.id} 為${kindLabel}（M = 0），不計轉角自由度 θ_${node.id}，並修正桿 ${targetMember.memberId}`,
          modifiedMemberId: targetMember.memberId,
        });
        continue;
      }
    }

    // Otherwise keep as a candidate rotational DOF
    rotIndexMap.set(node.id, freeRotNodes.length);
    freeRotNodes.push(node.id);
  }

  // Helper: CW+ external nodal moment at a node (nl.mz is CW+)
  const getExtMomentCW = (nodeId: string): number => {
    const extMzCW = model.nodalLoads
      .filter((nl) => nl.nodeId === nodeId)
      .reduce((acc, nl) => acc + nl.mz, 0);
    return cleanZero(extMzCW, 1e-8);
  };

  // Build modified member states (stiffness & modified FEM / modified fixed-end shears)
  const modifiedMembers: DirectStiffnessModifiedMember[] = [];
  const femDetails: MemberFemStepDetail[] = [];
  const effHingeMap = new Map<string, { start: boolean; end: boolean }>();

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

  const effMembers: EffectiveMemberState[] = members.map((m) => {
    const isShearReleased = releaseHasShear(m.releaseStart) || releaseHasShear(m.releaseEnd);
    const origHingeStart = m.hingeStart;
    const origHingeEnd = m.hingeEnd;
    const condStart = !isShearReleased && !origHingeStart && condensedNodeIds.has(m.startNodeId);
    const condEnd = !isShearReleased && !origHingeEnd && condensedNodeIds.has(m.endNodeId);
    const effHingeStart = origHingeStart || condStart;
    const effHingeEnd = origHingeEnd || condEnd;
    effHingeMap.set(m.memberId, { start: effHingeStart, end: effHingeEnd });

    const [Ni, Vi, miCCW, Nj, Vj, mjCCW] = m.femLocal;
    const femIJ0 = cleanZero(-miCCW, 1e-8);
    const femJI0 = cleanZero(-mjCCW, 1e-8);

    const m0Start = condStart ? getExtMomentCW(m.startNodeId) : 0;
    const m0End = condEnd ? getExtMomentCW(m.endNodeId) : 0;

    const det = buildMemberFemDetail(model, m, {
      condStart,
      condEnd,
      extMomentStartCW: m0Start,
      extMomentEndCW: m0End,
    });
    femDetails.push(det);

    const femIJ = det.finalFemIJ;
    const femJI = det.finalFemJI;
    const viMod = det.finalVi;
    const vjMod = det.finalVj;

    const fp = computeMemberFlexuralParams(m, effHingeStart, effHingeEnd);
    if (effHingeStart || effHingeEnd || fp.hasSemiRigid) {
      const iStr = Math.abs(m.iRel - 1) < 1e-6 ? '' : `${fmtNum(m.iRel, 2)}`;
      const lStr = fmtNum(m.length, 2);
      let reason = '';
      let stiffnessNote = '';
      let femNote = '';

      if (effHingeStart && effHingeEnd) {
        reason = `兩端（${m.startNodeId}、${m.endNodeId}）皆為零彎矩鉸端`;
        stiffnessNote = m.isRigid
          ? '剛性桿（EI = ∞）兩端鉸接：彎矩勁度 = 0，無撓曲變形'
          : '兩端鉸接桿：彎矩勁度 = 0，側移剪力勁度 = 0';
        femNote = `FEM*_{${m.startNodeId}${m.endNodeId}} = ${fmtNum(femIJ, 2)}，FEM*_{${m.endNodeId}${m.startNodeId}} = ${fmtNum(femJI, 2)}`;
      } else if (effHingeStart) {
        reason = fp.hasSemiRigid
          ? `起點 ${m.startNodeId} 為零彎矩端，終點 ${m.endNodeId} 為半剛接（p_${m.endNodeId} = ${fmtNum(fp.pEnd, 3)}）`
          : `起點 ${m.startNodeId} 為零彎矩端（${condStart ? '支承／鉸端修正' : '內鉸接'}），終點 ${m.endNodeId} 剛接`;
        stiffnessNote = m.isRigid
          ? `剛性桿（EI = ∞）：起點 M=0，終點轉角與弦轉角耦合 θ_${m.endNodeId} = ψ_${m.memberId}`
          : `修正勁度：K^*_{${m.endNodeId}${m.startNodeId}} = ${fmtNum(fp.sjj, 3)}(${iStr}EI)/${lStr}，側移彎矩 -${fmtNum(fp.sjj, 3)}EIψ/L`;
        femNote = `FEM*_{${m.endNodeId}${m.startNodeId}} = ${fmtNum(femJI, 2)} ${mUnit}`;
      } else if (effHingeEnd) {
        reason = fp.hasSemiRigid
          ? `終點 ${m.endNodeId} 為零彎矩端，起點 ${m.startNodeId} 為半剛接（p_${m.startNodeId} = ${fmtNum(fp.pStart, 3)}）`
          : `終點 ${m.endNodeId} 為零彎矩端（${condEnd ? '支承／鉸端修正' : '內鉸接'}），起點 ${m.startNodeId} 剛接`;
        stiffnessNote = m.isRigid
          ? `剛性桿（EI = ∞）：終點 M=0，起點轉角與弦轉角耦合 θ_${m.startNodeId} = ψ_${m.memberId}`
          : `修正勁度：K^*_{${m.startNodeId}${m.endNodeId}} = ${fmtNum(fp.sii, 3)}(${iStr}EI)/${lStr}，側移彎矩 -${fmtNum(fp.sii, 3)}EIψ/L`;
        femNote = `FEM*_{${m.startNodeId}${m.endNodeId}} = ${fmtNum(femIJ, 2)} ${mUnit}`;
      } else {
        reason = `半剛接旋轉彈簧（p_${m.startNodeId} = ${fmtNum(fp.pStart, 3)}，p_${m.endNodeId} = ${fmtNum(fp.pEnd, 3)}）`;
        stiffnessNote = `半剛接修正勁度：sᵢᵢ = ${fmtNum(fp.sii, 3)}、sᵢⱼ = ${fmtNum(fp.sij, 3)}、sⱼⱼ = ${fmtNum(fp.sjj, 3)}（乘以 ${iStr}EI/${lStr}）`;
        femNote = `FEM*_{${m.startNodeId}${m.endNodeId}} = ${fmtNum(femIJ, 2)}，FEM*_{${m.endNodeId}${m.startNodeId}} = ${fmtNum(femJI, 2)} ${mUnit}`;
      }

      modifiedMembers.push({
        memberId: m.memberId,
        startNodeId: m.startNodeId,
        endNodeId: m.endNodeId,
        effHingeStart,
        effHingeEnd,
        newlyCondensedStart: condStart,
        newlyCondensedEnd: condEnd,
        reason,
        stiffnessNote,
        femNote,
      });
    }

    return {
      member: m,
      origHingeStart,
      origHingeEnd,
      condStart,
      condEnd,
      effHingeStart,
      effHingeEnd,
      isShearReleased,
      femIJ0,
      femJI0,
      femIJ,
      femJI,
      viMod: cleanZero(viMod, 1e-8),
      vjMod: cleanZero(vjMod, 1e-8),
      niMod: Ni,
      njMod: Nj,
    };
  });

  const nRot = freeRotNodes.length;
  const nRawSway = rawSwayModes.length;
  const nRawDof = nRot + nRawSway;

  // Apply rigid-member (EI = infinity) kinematic reduction
  const red = buildRigidKinematicReduction(
    model,
    members,
    freeRotNodes,
    rotIndexMap,
    rawSwayModes,
    effHingeMap
  );
  const nDof = red.basis.length;
  const swayModes = red.reducedSwayModes.map((rs) => rs.mode);
  const swayModeByBasisCol = new Map(
    red.reducedSwayModes.map((rs) => [rs.basisColIndex, rs.mode])
  );

  // Record rotational DOFs eliminated or coupled by EI = infinity rigid members
  if (red.hasRigidConstraints) {
    const freeSet = new Set(red.freeCols);
    freeRotNodes.forEach((nodeId, rIdx) => {
      if (!freeSet.has(rIdx)) {
        const isCoupledToOther = red.basis.some((vec) => Math.abs(vec[rIdx]) > 1e-7);
        condensedNodes.push({
          nodeId,
          kind: 'member_hinge',
          reason: isCoupledToOther
            ? `節點 ${nodeId} 連接剛性桿（EI = ∞），轉角 θ_${nodeId} 與側移／相鄰節點轉角剛體耦合，不列獨立轉角自由度`
            : `節點 ${nodeId} 連接剛性桿（EI = ∞），轉角受剛體束制 θ_${nodeId} = 0，不計轉角自由度`,
        });
      }
    });
  }

  // 2. Build unreduced load vectors {P0_raw}, {PF_raw} and project onto reduced independent DOFs {D}
  const P0raw = new Array<number>(nRawDof).fill(0);
  const PFraw = new Array<number>(nRawDof).fill(0);
  const rawFormulaNotes = new Array<string>(nRawDof).fill('');
  const rawPFLatexExprs = new Array<string>(nRawDof).fill('');

  freeRotNodes.forEach((nodeId, rIdx) => {
    const p0Val = getExtMomentCW(nodeId);
    let pfSum = 0;
    const femTerms: string[] = [];
    const symParts: string[] = [];
    const numParts: string[] = [];
    for (const em of effMembers) {
      const m = em.member;
      if (m.startNodeId === nodeId && !em.effHingeStart) {
        const f = em.femIJ;
        pfSum += f;
        const star = em.effHingeEnd || em.isShearReleased ? '^*' : '^0';
        symParts.push(`FEM_{${m.startNodeId}${m.endNodeId}}${star}`);
        numParts.push(fmtParenVal(f));
        if (Math.abs(f) > 1e-6) {
          femTerms.push(`FEM${em.condEnd ? '*' : ''}_{${m.startNodeId}${m.endNodeId}}=${fmtNum(f, 2)}`);
        }
      }
      if (m.endNodeId === nodeId && !em.effHingeEnd) {
        const f = em.femJI;
        pfSum += f;
        const star = em.effHingeStart || em.isShearReleased ? '^*' : '^0';
        symParts.push(`FEM_{${m.endNodeId}${m.startNodeId}}${star}`);
        numParts.push(fmtParenVal(f));
        if (Math.abs(f) > 1e-6) {
          femTerms.push(`FEM${em.condStart ? '*' : ''}_{${m.endNodeId}${m.startNodeId}}=${fmtNum(f, 2)}`);
        }
      }
    }
    P0raw[rIdx] = p0Val;
    PFraw[rIdx] = cleanZero(pfSum, 1e-8);
    rawFormulaNotes[rIdx] =
      femTerms.length > 0
        ? `固端彎矩加總（${femTerms.join('，')}）`
        : '連接桿端無外載重固端彎矩（P_F = 0）';
    rawPFLatexExprs[rIdx] =
      symParts.length > 0
        ? `${symParts.join(' + ')} = ${numParts.join(' + ')} = ${fmtSignedRes(pfSum)}\\;\\text{${mUnit}}`
        : `0`;
  });

  rawSwayModes.forEach((mode, sIdx) => {
    const dIdx = nRot + sIdx;
    let p0Val = 0;
    for (const nl of model.nodalLoads) {
      const pat = mode.nodalPattern[nl.nodeId];
      if (!pat) continue;
      p0Val += nl.fx * pat.ux + nl.fy * pat.uy;
    }

    let pfVal = 0;
    const shearTerms: string[] = [];
    const swaySymParts: string[] = [];
    const swayNumParts: string[] = [];
    for (const em of effMembers) {
      const m = em.member;
      const pi = mode.nodalPattern[m.startNodeId] ?? { ux: 0, uy: 0 };
      const pj = mode.nodalPattern[m.endNodeId] ?? { ux: 0, uy: 0 };
      const ui = m.cos * pi.ux + m.sin * pi.uy;
      const vi = -m.sin * pi.ux + m.cos * pi.uy;
      const uj = m.cos * pj.ux + m.sin * pj.uy;
      const vj = -m.sin * pj.ux + m.cos * pj.uy;
      const contrib = cleanZero(
        em.niMod * ui + em.viMod * vi + em.njMod * uj + em.vjMod * vj,
        1e-8
      );
      pfVal += contrib;
      if (Math.abs(contrib) > 1e-6) {
        const isMod = em.effHingeStart || em.effHingeEnd || em.isShearReleased;
        const modTag = em.condStart || em.condEnd ? '（修正剪力）' : '';
        shearTerms.push(`桿 ${m.memberId}${modTag}: ${fmtNum(contrib, 2)}`);
        const vSup = isMod ? '^*' : '^0';
        swaySymParts.push(`W_{F,\\text{桿}${m.memberId}}${vSup}`);
        swayNumParts.push(fmtParenVal(contrib));
      }
    }

    P0raw[dIdx] = cleanZero(p0Val, 1e-8);
    PFraw[dIdx] = cleanZero(pfVal, 1e-8);
    rawFormulaNotes[dIdx] =
      shearTerms.length > 0
        ? `固端剪力／節點束制力虛功（${shearTerms.join('，')}）`
        : '桿件載重於此側移方向無固端剪力貢獻（P_F = 0）';
    rawPFLatexExprs[dIdx] =
      swaySymParts.length > 0
        ? `${swaySymParts.join(' + ')} = ${swayNumParts.join(' + ')} = ${fmtSignedRes(pfVal)}\\;\\text{${fUnit}}`
        : `0`;
  });

  const dofs: DirectStiffnessDofSpec[] = [];
  const P0 = new Array<number>(nDof).fill(0);
  const PF = new Array<number>(nDof).fill(0);
  const P = new Array<number>(nDof).fill(0);

  red.freeCols.forEach((fc, k) => {
    const vec = red.basis[k];
    let p0Val = 0;
    let pfVal = 0;
    for (let u = 0; u < nRawDof; u++) {
      p0Val += vec[u] * P0raw[u];
      pfVal += vec[u] * PFraw[u];
    }
    p0Val = cleanZero(p0Val, 1e-8);
    pfVal = cleanZero(pfVal, 1e-8);
    const pEq = cleanZero(p0Val - pfVal, 1e-8);
    P0[k] = p0Val;
    PF[k] = pfVal;
    P[k] = pEq;

    const isCoupledVec = vec.filter((v) => Math.abs(v) > 1e-7).length > 1;

    if (fc < nRot) {
      const nodeId = freeRotNodes[fc];
      const pFLatex = isCoupledVec
        ? `P_{F,${k + 1}}\\;(\\theta_{${nodeId}}) = ${fmtSignedRes(pfVal)}\\;\\text{${mUnit}}`
        : `P_{F,${k + 1}}\\;(\\theta_{${nodeId}}) = ${rawPFLatexExprs[fc]}`;
      const pEqLatex = `P_{${k + 1}} = P_{0,${k + 1}} - P_{F,${k + 1}} = ${fmtParenVal(p0Val)} - ${fmtParenVal(pfVal)} = ${fmtSignedRes(pEq)}\\;\\text{${mUnit}}`;
      dofs.push({
        index: k,
        kind: 'rotation',
        symbol: `\\theta_{${nodeId}}`,
        description: isCoupledVec
          ? `節點 ${nodeId} 順時針轉角（含剛性桿轉角耦合）`
          : `節點 ${nodeId} 順時針轉角`,
        unitLabel: mUnit,
        nodeId,
        p0: p0Val,
        pF: pfVal,
        pEq,
        pFormulaNote: isCoupledVec
          ? `廣義節點彎矩與固端彎矩耦合合成（P_F = ${fmtNum(pfVal, 2)}）`
          : rawFormulaNotes[fc],
        pFLatex,
        pEqLatex,
      });
    } else {
      const sm = swayModeByBasisCol.get(k)!;
      const pFLatex = isCoupledVec
        ? `P_{F,${k + 1}}\\;( ${sm.symbol} ) = ${fmtSignedRes(pfVal)}\\;\\text{${fUnit}}`
        : `P_{F,${k + 1}}\\;( ${sm.symbol} ) = ${rawPFLatexExprs[fc]}`;
      const pEqLatex = `P_{${k + 1}} = P_{0,${k + 1}} - P_{F,${k + 1}} = ${fmtParenVal(p0Val)} - ${fmtParenVal(pfVal)} = ${fmtSignedRes(pEq)}\\;\\text{${fUnit}}`;
      dofs.push({
        index: k,
        kind: 'sway',
        symbol: sm.symbol,
        description: sm.description,
        unitLabel: fUnit,
        swayModeIndex: sm.index,
        p0: p0Val,
        pF: pfVal,
        pEq,
        pFormulaNote: isCoupledVec
          ? `廣義側移虛功與剛性桿耦合節點力矩合成（P_F = ${fmtNum(pfVal, 2)}）`
          : rawFormulaNotes[fc],
        pFLatex,
        pEqLatex,
      });
    }
  });

  // 3. Build normalized symmetric stiffness matrix [S_bar] = [S] / EI_0 column-by-column via Unit Displacements!
  const Sbar = zeros(nDof, nDof);
  const KspringRaw = computeSwaySpringMatrix(model, rawSwayModes);
  const unitCases: DirectStiffnessUnitCase[] = [];

  const memberUnitIJ: Record<string, number[]> = {};
  const memberUnitJI: Record<string, number[]> = {};
  for (const m of members) {
    memberUnitIJ[m.memberId] = new Array<number>(nDof).fill(0);
    memberUnitJI[m.memberId] = new Array<number>(nDof).fill(0);
  }

  for (let j = 0; j < nDof; j++) {
    const dof = dofs[j];
    const vecJ = red.basis[j];
    const colBar = new Array<number>(nDof).fill(0);
    const rowTerms: Array<Array<{ label: string; value: number }>> = Array.from(
      { length: nDof },
      () => []
    );
    const memberEffects: DirectStiffnessUnitMemberEffect[] = [];
    const springNotes: string[] = [];

    const nodalPattern: Record<string, { ux: number; uy: number; thetaCW: number }> = {};
    for (const n of model.nodes) {
      let ux = 0;
      let uy = 0;
      for (let s = 0; s < nRawSway; s++) {
        const pat = rawSwayModes[s].nodalPattern[n.id];
        if (pat && Math.abs(vecJ[nRot + s]) > 1e-12) {
          ux += vecJ[nRot + s] * pat.ux;
          uy += vecJ[nRot + s] * pat.uy;
        }
      }
      const rIdx = rotIndexMap.get(n.id);
      const thetaCW = rIdx !== undefined ? vecJ[rIdx] : 0;
      nodalPattern[n.id] = {
        ux: cleanZero(ux, 1e-8),
        uy: cleanZero(uy, 1e-8),
        thetaCW: cleanZero(thetaCW, 1e-8),
      };
    }

    // Populate condensed pin/roller rotation on rigid members for crisp unit-displacement SVG diagram
    for (const em of effMembers) {
      if (!em.member.isRigid) continue;
      let psi = 0;
      if (!em.isShearReleased) {
        for (let s = 0; s < nRawSway; s++) {
          psi += vecJ[nRot + s] * (rawSwayModes[s].memberChordRotations[em.member.memberId] ?? 0);
        }
      }
      if (em.condStart && !em.origHingeStart) {
        nodalPattern[em.member.startNodeId].thetaCW = cleanZero(psi, 1e-8);
      }
      if (em.condEnd && !em.origHingeEnd) {
        nodalPattern[em.member.endNodeId].thetaCW = cleanZero(psi, 1e-8);
      }
    }

    for (const em of effMembers) {
      const m = em.member;
      if (m.isRigid) continue;

      const rStart = rotIndexMap.get(m.startNodeId);
      const rEnd = rotIndexMap.get(m.endNodeId);
      const thI = rStart !== undefined && !em.effHingeStart ? vecJ[rStart] : 0;
      const thJ = rEnd !== undefined && !em.effHingeEnd ? vecJ[rEnd] : 0;
      let psi = 0;
      if (!em.isShearReleased) {
        for (let s = 0; s < nRawSway; s++) {
          psi += vecJ[nRot + s] * (rawSwayModes[s].memberChordRotations[m.memberId] ?? 0);
        }
      }
      psi = cleanZero(psi, 1e-9);

      if (Math.abs(thI) < 1e-9 && Math.abs(thJ) < 1e-9 && Math.abs(psi) < 1e-9) continue;

      const kBase = m.iRel / m.length;
      const iStr = Math.abs(m.iRel - 1) < 1e-6 ? '' : `${fmtNum(m.iRel, 2)}`;
      const lStr = fmtNum(m.length, 2);

      let mij = 0;
      let mji = 0;
      let formulaNote = '';

      const fp = computeMemberFlexuralParams(m, em.effHingeStart, em.effHingeEnd);
      if (em.isShearReleased) {
        if (!em.effHingeStart && !em.effHingeEnd) {
          mij = kBase * (fp.sii * thI + fp.sij * thJ);
          mji = kBase * (fp.sij * thI + fp.sjj * thJ);
          formulaNote = fp.hasSemiRigid
            ? `剪力滑接＋半剛接：±${fmtNum(fp.sii, 3)}(${iStr}EI)/${lStr}`
            : `剪力滑接桿：±${iStr}EI/${lStr}`;
        }
      } else if (em.effHingeStart && em.effHingeEnd) {
        mij = 0;
        mji = 0;
      } else if (em.effHingeStart) {
        mij = 0;
        mji = fp.sjj * kBase * (thJ - psi);
        const sStr = fmtNum(fp.sjj, 3);
        formulaNote =
          Math.abs(psi) > 1e-9 && Math.abs(thJ) < 1e-9
            ? `起點零彎矩修正：ψ=${fmtNum(psi, 4)} → M_${m.endNodeId}${m.startNodeId} = -${sStr}(${iStr}EI)ψ/${lStr} = ${fmtNum(mji, 3)}EI₀`
            : Math.abs(psi) < 1e-9 && Math.abs(thJ - 1) < 1e-7
              ? `遠端零彎矩${fp.hasSemiRigid ? '＋半剛接' : ''}修正：${sStr}(${iStr}EI)/${lStr} = ${fmtNum(mji, 3)}EI₀`
              : `起點零彎矩修正：${sStr}(${iStr}EI)/${lStr}·(θ_${m.endNodeId} - ψ) = ${fmtNum(mji, 3)}EI₀`;
      } else if (em.effHingeEnd) {
        mij = fp.sii * kBase * (thI - psi);
        mji = 0;
        const sStr = fmtNum(fp.sii, 3);
        formulaNote =
          Math.abs(psi) > 1e-9 && Math.abs(thI) < 1e-9
            ? `終點零彎矩修正：ψ=${fmtNum(psi, 4)} → M_${m.startNodeId}${m.endNodeId} = -${sStr}(${iStr}EI)ψ/${lStr} = ${fmtNum(mij, 3)}EI₀`
            : Math.abs(psi) < 1e-9 && Math.abs(thI - 1) < 1e-7
              ? `遠端零彎矩${fp.hasSemiRigid ? '＋半剛接' : ''}修正：${sStr}(${iStr}EI)/${lStr} = ${fmtNum(mij, 3)}EI₀`
              : `終點零彎矩修正：${sStr}(${iStr}EI)/${lStr}·(θ_${m.startNodeId} - ψ) = ${fmtNum(mij, 3)}EI₀`;
      } else {
        mij = kBase * (fp.sii * thI + fp.sij * thJ - (fp.sii + fp.sij) * psi);
        mji = kBase * (fp.sij * thI + fp.sjj * thJ - (fp.sij + fp.sjj) * psi);
        const tag = fp.hasSemiRigid
          ? `半剛接 (p_${m.startNodeId}=${fmtNum(fp.pStart, 2)}, p_${m.endNodeId}=${fmtNum(fp.pEnd, 2)})`
          : '兩端剛接';
        if (Math.abs(psi) < 1e-9 && Math.abs(thI - 1) < 1e-7 && Math.abs(thJ) < 1e-9) {
          formulaNote = `${tag}：近端 ${fmtNum(fp.sii, 3)}(${iStr}EI)/${lStr} = ${fmtNum(mij, 3)}EI₀、遠端 ${fmtNum(fp.sij, 3)}(${iStr}EI)/${lStr} = ${fmtNum(mji, 3)}EI₀`;
        } else if (Math.abs(psi) < 1e-9 && Math.abs(thJ - 1) < 1e-7 && Math.abs(thI) < 1e-9) {
          formulaNote = `${tag}：近端 ${fmtNum(fp.sjj, 3)}(${iStr}EI)/${lStr} = ${fmtNum(mji, 3)}EI₀、遠端 ${fmtNum(fp.sij, 3)}(${iStr}EI)/${lStr} = ${fmtNum(mij, 3)}EI₀`;
        } else if (Math.abs(thI) < 1e-9 && Math.abs(thJ) < 1e-9) {
          formulaNote = `${tag}：ψ=${fmtNum(psi, 4)} → M_${m.startNodeId}${m.endNodeId} = ${fmtNum(mij, 3)}EI₀、M_${m.endNodeId}${m.startNodeId} = ${fmtNum(mji, 3)}EI₀`;
        } else {
          formulaNote = `耦合單位變位：M_${m.startNodeId}${m.endNodeId} = ${fmtNum(mij, 3)}EI₀、M_${m.endNodeId}${m.startNodeId} = ${fmtNum(mji, 3)}EI₀`;
        }
      }

      mij = cleanZero(mij, 1e-8);
      mji = cleanZero(mji, 1e-8);
      if (mij === 0 && mji === 0) continue;

      memberUnitIJ[m.memberId][j] = mij;
      memberUnitJI[m.memberId][j] = mji;

      memberEffects.push({
        memberId: m.memberId,
        startNodeId: m.startNodeId,
        endNodeId: m.endNodeId,
        length: m.length,
        iRel: m.iRel,
        isRigid: m.isRigid,
        mijEI: mij,
        mjiEI: mji,
        formulaNote,
      });

      // Assemble virtual-work stiffness contribution onto every reduced row i
      for (let i = 0; i < nDof; i++) {
        const vecI = red.basis[i];
        const thIRow = rStart !== undefined && !em.effHingeStart ? vecI[rStart] : 0;
        const thJRow = rEnd !== undefined && !em.effHingeEnd ? vecI[rEnd] : 0;
        let psiRow = 0;
        if (!em.isShearReleased) {
          for (let s = 0; s < nRawSway; s++) {
            psiRow += vecI[nRot + s] * (rawSwayModes[s].memberChordRotations[m.memberId] ?? 0);
          }
        }
        const val = cleanZero(mij * (thIRow - psiRow) + mji * (thJRow - psiRow), 1e-8);
        if (Math.abs(val) > 1e-9) {
          colBar[i] += val;
          const lbl =
            red.freeCols[i] < nRot && Math.abs(psiRow) < 1e-9
              ? Math.abs(thIRow - 1) < 1e-7 && Math.abs(thJRow) < 1e-9
                ? `${fmtNum(val, 3)}\\,(M_{${m.startNodeId}${m.endNodeId}})`
                : Math.abs(thJRow - 1) < 1e-7 && Math.abs(thIRow) < 1e-9
                  ? `${fmtNum(val, 3)}\\,(M_{${m.endNodeId}${m.startNodeId}})`
                  : `${fmtNum(val, 3)}\\,(\\text{桿}${m.memberId})`
              : `${fmtNum(val, 3)}\\,(\\text{桿}${m.memberId})`;
          rowTerms[i].push({ label: lbl, value: val });
        }
      }
    }

    // Rotational spring contributions
    freeRotNodes.forEach((nodeId, rIdx) => {
      if (Math.abs(vecJ[rIdx]) < 1e-9) return;
      const nodeObj = model.nodes.find((n) => n.id === nodeId);
      const [, , kTheta] = nodeObj ? getActiveNodeSprings(nodeObj) : [0, 0, 0];
      if (kTheta <= 0) return;
      const kRelBase = kTheta / model.baseEI;
      springNotes.push(
        `節點 ${nodeId} 抗彎彈簧 k_θ = ${fmtNum(kTheta, 1)} → 貢獻 ${fmtNum(kRelBase * vecJ[rIdx], 4)} EI₀`
      );
      for (let i = 0; i < nDof; i++) {
        const wI = red.basis[i][rIdx];
        if (Math.abs(wI) < 1e-9) continue;
        const val = cleanZero(kRelBase * vecJ[rIdx] * wI, 1e-8);
        if (Math.abs(val) > 1e-9) {
          colBar[i] += val;
          rowTerms[i].push({
            label: `${fmtNum(val, 4)}\\,(k_{\\theta,${nodeId}}/EI_0)`,
            value: val,
          });
        }
      }
    });

    // Translational spring & axial-force member (EA/L) contributions
    const hasAxialMembers = members.some((m) => m.isAxial);
    for (let i = 0; i < nDof; i++) {
      let spSum = 0;
      for (let r = 0; r < nRawSway; r++) {
        const wI = red.basis[i][nRot + r];
        if (Math.abs(wI) < 1e-9) continue;
        for (let c = 0; c < nRawSway; c++) {
          const wJ = vecJ[nRot + c];
          if (Math.abs(wJ) < 1e-9) continue;
          spSum += wI * KspringRaw[r][c] * wJ;
        }
      }
      if (Math.abs(spSum) > 1e-9) {
        const kRel = cleanZero(spSum / model.baseEI, 1e-8);
        colBar[i] += kRel;
        const kTag = hasAxialMembers ? 'k_{\\text{軸力桿/彈簧}}' : 'k_{\\text{彈簧}}';
        rowTerms[i].push({
          label: `${fmtNum(kRel, 4)}\\,(${kTag}/EI_0)`,
          value: kRel,
        });
        if (i === j) {
          springNotes.push(
            `${hasAxialMembers ? '軸力桿 (EA/L)／彈簧' : '平移彈簧'}勁度貢獻（對應 ${dofs[i].symbol}）：${fmtNum(spSum, 1)} / EI₀ = ${fmtNum(kRel, 4)} EI₀`
          );
        }
      }
    }

    const columnExplanations: DirectStiffnessUnitCase['columnExplanations'] = [];
    for (let i = 0; i < nDof; i++) {
      const val = cleanZero(colBar[i], 1e-7);
      colBar[i] = val;
      Sbar[i][j] = val;
      if (Math.abs(val) > 1e-7) {
        columnExplanations.push({
          rowIndex: i,
          rowSymbol: dofs[i].symbol,
          valueBar: val,
          exprLatex: `K_{${i + 1},${j + 1}} = \\left(${formatSumExprLatex(rowTerms[i])}\\right) EI_0 = ${fmtNum(val, 4)}\\,EI_0`,
        });
      }
    }

    const swayModeForCase = dof.kind === 'sway' ? swayModeByBasisCol.get(j) : undefined;
    unitCases.push({
      dofIndex: j,
      symbol: dof.symbol,
      description: dof.description,
      kind: dof.kind,
      memberEffects,
      springNotes,
      columnBar: colBar,
      columnExplanations,
      nodalPattern,
      primaryNodeId: swayModeForCase?.primaryNodeId,
      primaryDir: swayModeForCase?.primaryDir,
    });
  }

  // 4. Solve EI_0 * [S_bar] * {D} = {P}
  const solEI = nDof === 0 ? [] : solveLinearSystem(Sbar, P);
  if (!solEI) {
    return {
      applicable: false,
      warning:
        '無法以忽略軸向變形之手算直接勁度法建立滿秩結構勁度矩陣 [K]（可能含軸向機構或自由度不足），請參考傳統結構矩陣法結果。',
      dofs,
      condensedNodes,
      modifiedMembers,
      femDetails,
      swayModes,
      Sbar,
      P0,
      PF,
      P,
      DEI: [],
      DActual: [],
      unitCases,
      memberSuperposition: [],
      endMoments: {},
      nodalDisplacements: {},
    };
  }

  const DEI = solEI.map((v) => cleanZero(v, 1e-6));
  const DActual = solEI.map((v) => cleanZero(v / model.baseEI, 1e-10));

  // Reconstruct unreduced actual displacements q_raw = T_red * DActual
  const rawDActual = new Array<number>(nRawDof).fill(0);
  for (let k = 0; k < nDof; k++) {
    for (let u = 0; u < nRawDof; u++) {
      rawDActual[u] += red.basis[k][u] * (solEI[k] / model.baseEI);
    }
  }

  // 5. Superpose final member end moments: M_ij = FEM*_ij + sum_j m_ij^(j) * (EI_0 * D_j)
  const endMoments: Record<string, { mij: number; mji: number }> = {};
  const memberSuperposition: DirectStiffnessDerivation['memberSuperposition'] = effMembers.map(
    (em) => {
      const m = em.member;
      const uIJ = memberUnitIJ[m.memberId];
      const uJI = memberUnitJI[m.memberId];
      const contribIJ = uIJ.map((c, j) => cleanZero(c * DEI[j], 1e-6));
      const contribJI = uJI.map((c, j) => cleanZero(c * DEI[j], 1e-6));

      let finalMIJ: number;
      let finalMJI: number;
      if (m.isRigid) {
        const refM = inextMemberMap.get(m.memberId) ?? m;
        finalMIJ = cleanZero(-refM.endForcesLocal[2], 1e-6);
        finalMJI = cleanZero(-refM.endForcesLocal[5], 1e-6);
      } else {
        finalMIJ = cleanZero(
          em.femIJ + contribIJ.reduce((acc, v) => acc + v, 0),
          1e-6
        );
        finalMJI = cleanZero(
          em.femJI + contribJI.reduce((acc, v) => acc + v, 0),
          1e-6
        );
      }
      endMoments[m.memberId] = { mij: finalMIJ, mji: finalMJI };
      return {
        memberId: m.memberId,
        startNodeId: m.startNodeId,
        endNodeId: m.endNodeId,
        isRigid: m.isRigid,
        isAxial: m.isAxial,
        femIJ: em.femIJ,
        femJI: em.femJI,
        unitCoeffIJ: uIJ,
        unitCoeffJI: uJI,
        contribIJ,
        contribJI,
        finalMIJ,
        finalMJI,
      };
    }
  );

  // 6. Reconstruct full nodal displacements & rotations (ux right+, uy up+, theta CCW+),
  //    including exact back-solved rotations at condensed pin/roller nodes!
  const thetaCWMap: Record<string, number> = {};
  for (const node of model.nodes) {
    const rIdx = rotIndexMap.get(node.id);
    thetaCWMap[node.id] = rIdx !== undefined ? rawDActual[rIdx] : 0;
  }

  // Back-solve rotations at condensed zero-moment nodes from exact slope-deflection inverse (or chord angle for rigid members!)
  for (const em of effMembers) {
    if (!em.condStart && !em.condEnd) continue;
    const m = em.member;

    let psi = 0;
    for (let s = 0; s < nRawSway; s++) {
      psi += (rawSwayModes[s].memberChordRotations[m.memberId] ?? 0) * rawDActual[nRot + s];
    }

    if (m.isRigid) {
      if (em.condStart && !em.origHingeStart) {
        thetaCWMap[m.startNodeId] = psi;
      }
      if (em.condEnd && !em.origHingeEnd) {
        thetaCWMap[m.endNodeId] = psi;
      }
      continue;
    }

    const EI = model.baseEI * m.iRel;
    if (EI <= 0) continue;

    const finalM = endMoments[m.memberId];
    const dMi = finalM.mij - em.femIJ0;
    const dMj = finalM.mji - em.femJI0;

    if (em.condStart && em.condEnd) {
      thetaCWMap[m.startNodeId] = psi + (m.length / (6 * EI)) * (2 * dMi - dMj);
      thetaCWMap[m.endNodeId] = psi + (m.length / (6 * EI)) * (2 * dMj - dMi);
    } else if (em.condStart) {
      if (em.origHingeEnd) {
        thetaCWMap[m.startNodeId] = psi + (m.length / (3 * EI)) * dMi;
      } else {
        const thJ = thetaCWMap[m.endNodeId] ?? 0;
        thetaCWMap[m.startNodeId] = 0.5 * (3 * psi - thJ + (m.length / (2 * EI)) * dMi);
      }
    } else if (em.condEnd) {
      if (em.origHingeStart) {
        thetaCWMap[m.endNodeId] = psi + (m.length / (3 * EI)) * dMj;
      } else {
        const thI = thetaCWMap[m.startNodeId] ?? 0;
        thetaCWMap[m.endNodeId] = 0.5 * (3 * psi - thI + (m.length / (2 * EI)) * dMj);
      }
    }
  }

  const nodalDisplacements: Record<string, { ux: number; uy: number; theta: number }> = {};
  for (const node of model.nodes) {
    let ux = 0;
    let uy = 0;
    for (let s = 0; s < nRawSway; s++) {
      const deltaActual = rawDActual[nRot + s];
      const pat = rawSwayModes[s].nodalPattern[node.id];
      if (pat) {
        ux += pat.ux * deltaActual;
        uy += pat.uy * deltaActual;
      }
    }
    nodalDisplacements[node.id] = {
      ux: cleanZero(ux, 1e-10),
      uy: cleanZero(uy, 1e-10),
      theta: cleanZero(-(thetaCWMap[node.id] ?? 0), 1e-10),
    };
  }

  const warning = !model.ignoreAxialDeformation
    ? '手算直接勁度法依結構學考試慣例忽略軸向變形（EA→∞）以精簡自由度；目前模型啟用了軸向變形，故與傳統結構矩陣法數值可能略有微小差異。'
    : undefined;

  return {
    applicable: true,
    warning,
    dofs,
    condensedNodes,
    modifiedMembers,
    femDetails,
    swayModes,
    Sbar,
    P0,
    PF,
    P,
    DEI,
    DActual,
    unitCases,
    memberSuperposition,
    endMoments,
    nodalDisplacements,
  };
}
