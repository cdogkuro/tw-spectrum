import type {
  DirectStiffnessCondensedNode,
  DirectStiffnessDerivation,
  DirectStiffnessDofSpec,
  DirectStiffnessModifiedMember,
  DirectStiffnessUnitCase,
  DirectStiffnessUnitMemberEffect,
  FrameModel,
  MemberResult,
} from '../types/frame';
import { getActiveNodeSprings, getSupportRestraints, releaseHasShear } from './femEngine';
import { cleanZero, fmtNum, solveLinearSystem, zeros } from './matrixMath';
import { computeSwaySpringMatrix, extractSwayModes } from './slopeDeflectionSolver';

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
 * with Zero-Moment Static Condensation & Member Stiffness Modification:
 *
 *   - Internal hinges, exterior pin supports, and exterior roller supports (without
 *     rotational spring k_theta) have statically known end moment (M = 0 or M_0), so
 *     their rotational DOFs are NOT counted in kinematic indeterminacy {D}.
 *   - Incident members are automatically modified to fixed-pinned (3EI/L, 3EI/L^2,
 *     3EI/L^3) or pin-pin (0) stiffness, with modified fixed-end moments
 *     FEM* = FEM_far - 1/2 * FEM_pin (plus 1/2 * M_0 if external moment exists)
 *     and modified fixed-end shears V*.
 *   - Rotations at condensed pin/roller nodes are back-solved exactly from the
 *     zero-moment condition after solving EI_0 * [S_bar]{D} = {P}.
 */
export function solveDirectStiffness(
  model: FrameModel,
  members: MemberResult[]
): DirectStiffnessDerivation {
  const fUnit = model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const swayModes = extractSwayModes(model, members);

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
        condensedNodes.push({
          nodeId: node.id,
          kind: node.internalJoint === 'hinge' ? 'internal_hinge' : 'member_hinge',
          reason:
            node.internalJoint === 'hinge'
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

    // Otherwise keep as an active rotational DOF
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
  const effMembers: EffectiveMemberState[] = members.map((m) => {
    const isShearReleased = releaseHasShear(m.releaseStart) || releaseHasShear(m.releaseEnd);
    const origHingeStart = m.hingeStart;
    const origHingeEnd = m.hingeEnd;
    const condStart = !isShearReleased && !origHingeStart && condensedNodeIds.has(m.startNodeId);
    const condEnd = !isShearReleased && !origHingeEnd && condensedNodeIds.has(m.endNodeId);
    const effHingeStart = origHingeStart || condStart;
    const effHingeEnd = origHingeEnd || condEnd;

    const [Ni, Vi, miCCW, Nj, Vj, mjCCW] = m.femLocal;
    const femIJ0 = cleanZero(-miCCW, 1e-8);
    const femJI0 = cleanZero(-mjCCW, 1e-8);

    let femIJ = femIJ0;
    let femJI = femJI0;
    let viMod = Vi;
    let vjMod = Vj;

    const m0Start = condStart ? getExtMomentCW(m.startNodeId) : 0;
    const m0End = condEnd ? getExtMomentCW(m.endNodeId) : 0;

    if (condStart && condEnd) {
      const dMij = m0Start - femIJ0;
      const dMji = m0End - femJI0;
      femIJ = m0Start;
      femJI = m0End;
      const dVj = (dMij + dMji) / m.length;
      vjMod = Vj + dVj;
      viMod = Vi - dVj;
    } else if (condStart) {
      const dMij = m0Start - femIJ0;
      const dMji = origHingeEnd ? 0 : 0.5 * dMij;
      femIJ = m0Start;
      femJI = origHingeEnd ? 0 : femJI0 + dMji;
      const dVj = (dMij + dMji) / m.length;
      vjMod = Vj + dVj;
      viMod = Vi - dVj;
    } else if (condEnd) {
      const dMji = m0End - femJI0;
      const dMij = origHingeStart ? 0 : 0.5 * dMji;
      femIJ = origHingeStart ? 0 : femIJ0 + dMij;
      femJI = m0End;
      const dVj = (dMij + dMji) / m.length;
      vjMod = Vj + dVj;
      viMod = Vi - dVj;
    }

    femIJ = cleanZero(femIJ, 1e-8);
    femJI = cleanZero(femJI, 1e-8);
    viMod = cleanZero(viMod, 1e-8);
    vjMod = cleanZero(vjMod, 1e-8);

    if (effHingeStart || effHingeEnd) {
      const iStr = Math.abs(m.iRel - 1) < 1e-6 ? '' : `${fmtNum(m.iRel, 2)}`;
      const lStr = fmtNum(m.length, 2);
      let reason = '';
      let stiffnessNote = '';
      let femNote = '';

      if (effHingeStart && effHingeEnd) {
        reason = `兩端（${m.startNodeId}、${m.endNodeId}）皆為零彎矩鉸端`;
        stiffnessNote = '兩端鉸接桿：彎矩勁度 = 0，側移剪力勁度 = 0';
        femNote = `FEM*_{${m.startNodeId}${m.endNodeId}} = ${fmtNum(femIJ, 2)}，FEM*_{${m.endNodeId}${m.startNodeId}} = ${fmtNum(femJI, 2)}`;
      } else if (effHingeStart) {
        reason = `起點 ${m.startNodeId} 為零彎矩端（${condStart ? '支承／鉸端修正' : '內鉸接'}），終點 ${m.endNodeId} 剛接`;
        stiffnessNote = `修正勁度：K^*_{${m.endNodeId}${m.startNodeId}} = 3(${iStr}EI)/${lStr}，側移彎矩 -3EIψ/L，側移剪力 3EI/L³`;
        femNote =
          condStart && Math.abs(femIJ0) > 1e-6
            ? `FEM*_{${m.endNodeId}${m.startNodeId}} = ${fmtNum(femJI0, 2)} - ½(${fmtNum(femIJ0, 2)}) = ${fmtNum(femJI, 2)} ${mUnit}`
            : `FEM*_{${m.endNodeId}${m.startNodeId}} = ${fmtNum(femJI, 2)} ${mUnit}（FEM*_{${m.startNodeId}${m.endNodeId}} = ${fmtNum(femIJ, 2)}）`;
      } else {
        reason = `終點 ${m.endNodeId} 為零彎矩端（${condEnd ? '支承／鉸端修正' : '內鉸接'}），起點 ${m.startNodeId} 剛接`;
        stiffnessNote = `修正勁度：K^*_{${m.startNodeId}${m.endNodeId}} = 3(${iStr}EI)/${lStr}，側移彎矩 -3EIψ/L，側移剪力 3EI/L³`;
        femNote =
          condEnd && Math.abs(femJI0) > 1e-6
            ? `FEM*_{${m.startNodeId}${m.endNodeId}} = ${fmtNum(femIJ0, 2)} - ½(${fmtNum(femJI0, 2)}) = ${fmtNum(femIJ, 2)} ${mUnit}`
            : `FEM*_{${m.startNodeId}${m.endNodeId}} = ${fmtNum(femIJ, 2)} ${mUnit}（FEM*_{${m.endNodeId}${m.startNodeId}} = ${fmtNum(femJI, 2)}）`;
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
      viMod,
      vjMod,
      niMod: Ni,
      njMod: Nj,
    };
  });

  const nRot = freeRotNodes.length;
  const nSway = swayModes.length;
  const nDof = nRot + nSway;

  // 2. Build DOF specifications and locked-structure equivalent nodal load vector {P} = {P_0} - {P_F}
  const dofs: DirectStiffnessDofSpec[] = [];
  const P0 = new Array<number>(nDof).fill(0);
  const PF = new Array<number>(nDof).fill(0);
  const P = new Array<number>(nDof).fill(0);

  freeRotNodes.forEach((nodeId, rIdx) => {
    const p0Val = getExtMomentCW(nodeId);

    let pfSum = 0;
    const femTerms: string[] = [];
    for (const em of effMembers) {
      const m = em.member;
      if (m.startNodeId === nodeId && !em.effHingeStart) {
        const f = em.femIJ;
        pfSum += f;
        if (Math.abs(f) > 1e-6) {
          const star = em.condEnd ? '^*' : '';
          femTerms.push(`FEM${star}_{${m.startNodeId}${m.endNodeId}}=${fmtNum(f, 2)}`);
        }
      }
      if (m.endNodeId === nodeId && !em.effHingeEnd) {
        const f = em.femJI;
        pfSum += f;
        if (Math.abs(f) > 1e-6) {
          const star = em.condStart ? '^*' : '';
          femTerms.push(`FEM${star}_{${m.endNodeId}${m.startNodeId}}=${fmtNum(f, 2)}`);
        }
      }
    }
    pfSum = cleanZero(pfSum, 1e-8);
    const pEq = cleanZero(p0Val - pfSum, 1e-8);

    P0[rIdx] = p0Val;
    PF[rIdx] = pfSum;
    P[rIdx] = pEq;

    dofs.push({
      index: rIdx,
      kind: 'rotation',
      symbol: `\\theta_{${nodeId}}`,
      description: `節點 ${nodeId} 順時針轉角`,
      unitLabel: mUnit,
      nodeId,
      p0: p0Val,
      pF: pfSum,
      pEq,
      pFormulaNote:
        femTerms.length > 0
          ? `固端彎矩加總（${femTerms.join('，')}）`
          : '連接桿端無外載重固端彎矩（P_F = 0）',
    });
  });

  swayModes.forEach((mode, sIdx) => {
    const dIdx = nRot + sIdx;
    let p0Val = 0;
    for (const nl of model.nodalLoads) {
      const pat = mode.nodalPattern[nl.nodeId];
      if (!pat) continue;
      p0Val += nl.fx * pat.ux + nl.fy * pat.uy;
    }

    let pfVal = 0;
    const shearTerms: string[] = [];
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
        const modTag = em.condStart || em.condEnd ? '（修正剪力）' : '';
        shearTerms.push(`桿 ${m.memberId}${modTag}: ${fmtNum(contrib, 2)}`);
      }
    }

    p0Val = cleanZero(p0Val, 1e-8);
    pfVal = cleanZero(pfVal, 1e-8);
    const pEq = cleanZero(p0Val - pfVal, 1e-8);

    P0[dIdx] = p0Val;
    PF[dIdx] = pfVal;
    P[dIdx] = pEq;

    dofs.push({
      index: dIdx,
      kind: 'sway',
      symbol: mode.symbol,
      description: mode.description,
      unitLabel: fUnit,
      swayModeIndex: sIdx,
      p0: p0Val,
      pF: pfVal,
      pEq,
      pFormulaNote:
        shearTerms.length > 0
          ? `固端剪力／節點束制力虛功（${shearTerms.join('，')}）`
          : '桿件載重於此側移方向無固端剪力貢獻（P_F = 0）',
    });
  });

  // 3. Build normalized symmetric stiffness matrix [S_bar] = [S] / EI_0 column-by-column via Unit Displacements!
  const Sbar = zeros(nDof, nDof);
  const Kspring = computeSwaySpringMatrix(model, swayModes);
  const unitCases: DirectStiffnessUnitCase[] = [];

  const memberUnitIJ: Record<string, number[]> = {};
  const memberUnitJI: Record<string, number[]> = {};
  for (const m of members) {
    memberUnitIJ[m.memberId] = new Array<number>(nDof).fill(0);
    memberUnitJI[m.memberId] = new Array<number>(nDof).fill(0);
  }

  for (let j = 0; j < nDof; j++) {
    const dof = dofs[j];
    const colBar = new Array<number>(nDof).fill(0);
    const rowTerms: Array<Array<{ label: string; value: number }>> = Array.from(
      { length: nDof },
      () => []
    );
    const memberEffects: DirectStiffnessUnitMemberEffect[] = [];
    const springNotes: string[] = [];

    const nodalPattern: Record<string, { ux: number; uy: number; thetaCW: number }> = {};
    for (const n of model.nodes) {
      nodalPattern[n.id] = { ux: 0, uy: 0, thetaCW: 0 };
    }

    if (dof.kind === 'rotation' && dof.nodeId) {
      const nodeId = dof.nodeId;
      nodalPattern[nodeId].thetaCW = 1;

      for (const em of effMembers) {
        const m = em.member;
        const isStart = m.startNodeId === nodeId;
        const isEnd = m.endNodeId === nodeId;
        if (!isStart && !isEnd) continue;

        const kBase = m.iRel / m.length;
        const iStr = Math.abs(m.iRel - 1) < 1e-6 ? '' : `${fmtNum(m.iRel, 2)}`;
        const lStr = fmtNum(m.length, 2);

        let mij = 0;
        let mji = 0;
        let formulaNote = '';

        if (em.isShearReleased) {
          if (!em.effHingeStart && !em.effHingeEnd) {
            mij = isStart ? kBase : -kBase;
            mji = isStart ? -kBase : kBase;
            formulaNote = `剪力滑接桿：±${iStr}EI/${lStr}`;
          }
        } else if (em.effHingeStart && em.effHingeEnd) {
          mij = 0;
          mji = 0;
        } else if (isStart) {
          if (em.effHingeStart) {
            mij = 0;
            mji = 0;
          } else if (em.effHingeEnd) {
            mij = 3 * kBase;
            mji = 0;
            formulaNote = `遠端零彎矩修正：3(${iStr}EI)/${lStr} = ${fmtNum(mij, 3)}EI₀`;
          } else {
            mij = 4 * kBase;
            mji = 2 * kBase;
            formulaNote = `兩端剛接：近端 4(${iStr}EI)/${lStr} = ${fmtNum(mij, 3)}EI₀、遠端 2(${iStr}EI)/${lStr} = ${fmtNum(mji, 3)}EI₀`;
          }
        } else {
          if (em.effHingeEnd) {
            mij = 0;
            mji = 0;
          } else if (em.effHingeStart) {
            mij = 0;
            mji = 3 * kBase;
            formulaNote = `遠端零彎矩修正：3(${iStr}EI)/${lStr} = ${fmtNum(mji, 3)}EI₀`;
          } else {
            mij = 2 * kBase;
            mji = 4 * kBase;
            formulaNote = `兩端剛接：近端 4(${iStr}EI)/${lStr} = ${fmtNum(mji, 3)}EI₀、遠端 2(${iStr}EI)/${lStr} = ${fmtNum(mij, 3)}EI₀`;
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
          mijEI: mij,
          mjiEI: mji,
          formulaNote,
        });

        const rStart = rotIndexMap.get(m.startNodeId);
        const rEnd = rotIndexMap.get(m.endNodeId);
        if (rStart !== undefined && !em.effHingeStart && Math.abs(mij) > 1e-9) {
          colBar[rStart] += mij;
          rowTerms[rStart].push({
            label: `${fmtNum(mij, 3)}\\,(M_{${m.startNodeId}${m.endNodeId}})`,
            value: mij,
          });
        }
        if (rEnd !== undefined && !em.effHingeEnd && Math.abs(mji) > 1e-9) {
          colBar[rEnd] += mji;
          rowTerms[rEnd].push({
            label: `${fmtNum(mji, 3)}\\,(M_{${m.endNodeId}${m.startNodeId}})`,
            value: mji,
          });
        }

        if (!em.isShearReleased) {
          for (let s = 0; s < nSway; s++) {
            const psi = swayModes[s].memberChordRotations[m.memberId] ?? 0;
            if (Math.abs(psi) < 1e-9) continue;
            const val = cleanZero(-(mij + mji) * psi, 1e-8);
            if (Math.abs(val) > 1e-9) {
              colBar[nRot + s] += val;
              rowTerms[nRot + s].push({
                label: `${fmtNum(val, 3)}\\,(\\text{桿}${m.memberId})`,
                value: val,
              });
            }
          }
        }
      }

      const nodeObj = model.nodes.find((n) => n.id === nodeId);
      const [, , kTheta] = nodeObj ? getActiveNodeSprings(nodeObj) : [0, 0, 0];
      if (kTheta > 0) {
        const kRel = cleanZero(kTheta / model.baseEI, 1e-8);
        colBar[j] += kRel;
        rowTerms[j].push({
          label: `${fmtNum(kRel, 4)}\\,(k_{\\theta,${nodeId}}/EI_0)`,
          value: kRel,
        });
        springNotes.push(
          `節點 ${nodeId} 抗彎彈簧 k_θ = ${fmtNum(kTheta, 1)} → 貢獻 ${fmtNum(kRel, 4)} EI₀`
        );
      }
    } else if (dof.kind === 'sway' && dof.swayModeIndex !== undefined) {
      const sIdx = dof.swayModeIndex;
      const mode = swayModes[sIdx];

      for (const n of model.nodes) {
        const pat = mode.nodalPattern[n.id];
        if (pat) {
          nodalPattern[n.id].ux = pat.ux;
          nodalPattern[n.id].uy = pat.uy;
        }
      }

      for (const em of effMembers) {
        const m = em.member;
        if (em.isShearReleased) continue;
        const psi = mode.memberChordRotations[m.memberId] ?? 0;
        if (Math.abs(psi) < 1e-9) continue;

        const kBase = m.iRel / m.length;
        const iStr = Math.abs(m.iRel - 1) < 1e-6 ? '' : `${fmtNum(m.iRel, 2)}`;
        const lStr = fmtNum(m.length, 2);

        let mij = 0;
        let mji = 0;
        let formulaNote = '';

        if (em.effHingeStart && em.effHingeEnd) {
          mij = 0;
          mji = 0;
        } else if (em.effHingeStart) {
          mij = 0;
          mji = -3 * kBase * psi;
          formulaNote = `起點零彎矩修正：ψ=${fmtNum(psi, 4)} → M_${m.endNodeId}${m.startNodeId} = -3(${iStr}EI)ψ/${lStr} = ${fmtNum(mji, 3)}EI₀`;
        } else if (em.effHingeEnd) {
          mij = -3 * kBase * psi;
          mji = 0;
          formulaNote = `終點零彎矩修正：ψ=${fmtNum(psi, 4)} → M_${m.startNodeId}${m.endNodeId} = -3(${iStr}EI)ψ/${lStr} = ${fmtNum(mij, 3)}EI₀`;
        } else {
          mij = -6 * kBase * psi;
          mji = -6 * kBase * psi;
          formulaNote = `兩端剛接：ψ=${fmtNum(psi, 4)} → 兩端彎矩 -6(${iStr}EI)ψ/${lStr} = ${fmtNum(mij, 3)}EI₀`;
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
          mijEI: mij,
          mjiEI: mji,
          formulaNote,
        });

        const rStart = rotIndexMap.get(m.startNodeId);
        const rEnd = rotIndexMap.get(m.endNodeId);
        if (rStart !== undefined && !em.effHingeStart && Math.abs(mij) > 1e-9) {
          colBar[rStart] += mij;
          rowTerms[rStart].push({
            label: `${fmtNum(mij, 3)}\\,(M_{${m.startNodeId}${m.endNodeId}})`,
            value: mij,
          });
        }
        if (rEnd !== undefined && !em.effHingeEnd && Math.abs(mji) > 1e-9) {
          colBar[rEnd] += mji;
          rowTerms[rEnd].push({
            label: `${fmtNum(mji, 3)}\\,(M_{${m.endNodeId}${m.startNodeId}})`,
            value: mji,
          });
        }

        for (let r = 0; r < nSway; r++) {
          const psiR = swayModes[r].memberChordRotations[m.memberId] ?? 0;
          if (Math.abs(psiR) < 1e-9) continue;
          const val = cleanZero(-(mij + mji) * psiR, 1e-8);
          if (Math.abs(val) > 1e-9) {
            colBar[nRot + r] += val;
            rowTerms[nRot + r].push({
              label: `${fmtNum(val, 3)}\\,(\\text{桿}${m.memberId})`,
              value: val,
            });
          }
        }
      }

      for (let r = 0; r < nSway; r++) {
        const krs = cleanZero(Kspring[r][sIdx], 1e-9);
        if (Math.abs(krs) > 1e-9) {
          const kRel = cleanZero(krs / model.baseEI, 1e-8);
          colBar[nRot + r] += kRel;
          rowTerms[nRot + r].push({
            label: `${fmtNum(kRel, 4)}\\,(k_{\\text{彈簧}}/EI_0)`,
            value: kRel,
          });
          springNotes.push(
            `平移彈簧勁度貢獻（對應 ${swayModes[r].symbol}）：${fmtNum(krs, 1)} / EI₀ = ${fmtNum(kRel, 4)} EI₀`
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

  // 5. Superpose final member end moments: M_ij = FEM*_ij + sum_j m_ij^(j) * (EI_0 * D_j)
  const endMoments: Record<string, { mij: number; mji: number }> = {};
  const memberSuperposition: DirectStiffnessDerivation['memberSuperposition'] = effMembers.map(
    (em) => {
      const m = em.member;
      const uIJ = memberUnitIJ[m.memberId];
      const uJI = memberUnitJI[m.memberId];
      const contribIJ = uIJ.map((c, j) => cleanZero(c * DEI[j], 1e-6));
      const contribJI = uJI.map((c, j) => cleanZero(c * DEI[j], 1e-6));
      const finalMIJ = cleanZero(
        em.femIJ + contribIJ.reduce((acc, v) => acc + v, 0),
        1e-6
      );
      const finalMJI = cleanZero(
        em.femJI + contribJI.reduce((acc, v) => acc + v, 0),
        1e-6
      );
      endMoments[m.memberId] = { mij: finalMIJ, mji: finalMJI };
      return {
        memberId: m.memberId,
        startNodeId: m.startNodeId,
        endNodeId: m.endNodeId,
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
    thetaCWMap[node.id] = rIdx !== undefined ? DActual[rIdx] : 0;
  }

  // Back-solve rotations at condensed zero-moment nodes from exact slope-deflection inverse
  for (const em of effMembers) {
    if (!em.condStart && !em.condEnd) continue;
    const m = em.member;
    const EI = model.baseEI * m.iRel;
    if (EI <= 0) continue;

    let psi = 0;
    for (let s = 0; s < nSway; s++) {
      psi += (swayModes[s].memberChordRotations[m.memberId] ?? 0) * DActual[nRot + s];
    }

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
    for (let s = 0; s < nSway; s++) {
      const deltaActual = DActual[nRot + s];
      const pat = swayModes[s].nodalPattern[node.id];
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
