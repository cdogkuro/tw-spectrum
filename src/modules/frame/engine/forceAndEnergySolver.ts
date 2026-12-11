import type {
  ForceEnergyDerivation,
  ForceEnergyMemberFunctions,
  FrameModel,
  MemberEndRelease,
  MemberIntegralDetail,
  MemberResult,
  PolySegment,
  QueryDof,
  RedundantCandidateInfo,
  RedundantSpec,
} from '../types/frame';
import {
  type FemCoreOutput,
  getActiveNodeSprings,
  getSupportRestraints,
  releaseHasAxial,
  releaseHasMoment,
  resolveMemberEndReleases,
  resolveMemberSemiRigidStiffnesses,
  solveFrameDSM,
} from './femEngine';
import {
  cleanZero,
  combinePiecewise,
  fmtNum,
  formatPiecewiseLatex,
  formatPolyLatex,
  integratePiecewiseProduct,
  solveLinearSystem,
  zeros,
} from './matrixMath';

interface CandidateRelease {
  kind: RedundantSpec['kind'];
  targetId: string;
  label: string;
  shortLabel: string;
  description: string;
  category: 'support' | 'spring' | 'internal';
  unit: string;
  priority: number;
  springStiffness?: number;
}

interface ActiveSpringInfo {
  nodeId: string;
  dofIdx: 0 | 1 | 2;
  kind: 'spring_kx' | 'spring_ky' | 'spring_ktheta';
  stiffness: number;
  label: string;
  shortName: string;
  unit: string;
}

function collectActiveSprings(model: FrameModel): ActiveSpringInfo[] {
  const fU = getForceUnit(model);
  const mU = getMomentUnit(model);
  const list: ActiveSpringInfo[] = [];
  for (const n of model.nodes) {
    const [kx, ky, kt] = getActiveNodeSprings(n);
    if (kx > 0) {
      list.push({
        nodeId: n.id,
        dofIdx: 0,
        kind: 'spring_kx',
        stiffness: kx,
        label: `R_{sx,${n.id}}`,
        shortName: `水平彈簧 kx(${n.id})`,
        unit: fU,
      });
    }
    if (ky > 0) {
      list.push({
        nodeId: n.id,
        dofIdx: 1,
        kind: 'spring_ky',
        stiffness: ky,
        label: `R_{sy,${n.id}}`,
        shortName: `垂直彈簧 ky(${n.id})`,
        unit: fU,
      });
    }
    if (kt > 0) {
      list.push({
        nodeId: n.id,
        dofIdx: 2,
        kind: 'spring_ktheta',
        stiffness: kt,
        label: `M_{s,${n.id}}`,
        shortName: `抗彎彈簧 kθ(${n.id})`,
        unit: mU,
      });
    }
  }
  return list;
}

function getNodeReactionByDof(res: FemCoreOutput, nodeId: string, dofIdx: 0 | 1 | 2): number {
  const nr = res.nodes.find((n) => n.nodeId === nodeId);
  if (!nr) return 0;
  return dofIdx === 0 ? nr.rx : dofIdx === 1 ? nr.ry : nr.mz;
}

function getForceUnit(model: FrameModel): string {
  return model.unitSystem === 'tf-m' ? 'tf' : 'kN';
}

function getMomentUnit(model: FrameModel): string {
  return model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
}

function buildCandidateReleases(model: FrameModel): CandidateRelease[] {
  const fU = getForceUnit(model);
  const mU = getMomentUnit(model);
  const list: CandidateRelease[] = [];

  // Sort nodes so rightmost/interior supports are preferred as redundants (classic textbook choice!)
  const sortedNodes = [...model.nodes].sort((a, b) => {
    if (Math.abs(b.x - a.x) > 1e-6) return b.x - a.x;
    return a.y - b.y;
  });

  // Priority 0: Elastic spring supports (textbook preference: release spring force/moment as redundant X_i so delta_ii gets +1/k)
  for (const n of sortedNodes) {
    const [kx, ky, kt] = getActiveNodeSprings(n);
    if (kt > 0) {
      list.push({
        kind: 'spring_ktheta',
        targetId: n.id,
        label: `M_{s,${n.id}}`,
        shortLabel: `節點 ${n.id} 抗彎彈簧`,
        description: `切開節點 ${n.id} 抗彎彈簧（k_θ = ${fmtNum(kt, 1)}），以彈簧彎矩為贅力`,
        category: 'spring',
        unit: mU,
        priority: 0,
        springStiffness: kt,
      });
    }
    if (kx > 0) {
      list.push({
        kind: 'spring_kx',
        targetId: n.id,
        label: `R_{sx,${n.id}}`,
        shortLabel: `節點 ${n.id} 水平彈簧`,
        description: `切開節點 ${n.id} 水平軸力彈簧（k_x = ${fmtNum(kx, 1)}），以彈簧力為贅力`,
        category: 'spring',
        unit: fU,
        priority: 0,
        springStiffness: kx,
      });
    }
    if (ky > 0) {
      list.push({
        kind: 'spring_ky',
        targetId: n.id,
        label: `R_{sy,${n.id}}`,
        shortLabel: `節點 ${n.id} 垂直彈簧`,
        description: `切開節點 ${n.id} 垂直軸力彈簧（k_y = ${fmtNum(ky, 1)}），以彈簧力為贅力`,
        category: 'spring',
        unit: fU,
        priority: 0,
        springStiffness: ky,
      });
    }
  }

  // Priority 1: Support moment reactions (fixed -> pin)
  for (const n of sortedNodes) {
    const [, , mz] = getSupportRestraints(n.support);
    if (mz) {
      list.push({
        kind: 'support_mz',
        targetId: n.id,
        label: `M_${n.id}`,
        shortLabel: `節點 ${n.id} 固定端彎矩`,
        description: `釋放節點 ${n.id} 固定端彎矩反力（改為鉸支承）`,
        category: 'support',
        unit: mU,
        priority: 1,
      });
    }
  }

  // Priority 2: Support horizontal reactions (pin -> vertical-only roller)
  for (const n of sortedNodes) {
    const [rx] = getSupportRestraints(n.support);
    if (rx) {
      list.push({
        kind: 'support_rx',
        targetId: n.id,
        label: `H_${n.id}`,
        shortLabel: `節點 ${n.id} 水平反力`,
        description: `釋放節點 ${n.id} 水平支承反力（改為水平滾支承）`,
        category: 'support',
        unit: fU,
        priority: 2,
      });
    }
  }

  // Priority 3: Support vertical reactions (e.g., interior roller of continuous beam)
  for (const n of sortedNodes) {
    const [, ry] = getSupportRestraints(n.support);
    if (ry) {
      list.push({
        kind: 'support_ry',
        targetId: n.id,
        label: `V_${n.id}`,
        shortLabel: `節點 ${n.id} 垂直反力`,
        description: `釋放節點 ${n.id} 垂直支承反力`,
        category: 'support',
        unit: fU,
        priority: 3,
      });
    }
  }

  // Priority 4: Member end internal moment hinges (prefer flexible members over rigid EI=infinity members)
  // and axial-force member cuts (member_axial) for indeterminate trusses / braced frames
  const resolvedRel = resolveMemberEndReleases(model);
  const resolvedSemiK = resolveMemberSemiRigidStiffnesses(model, resolvedRel);
  const nodeById = new Map(model.nodes.map((n) => [n.id, n]));
  for (const m of model.members) {
    const rel = resolvedRel.get(m.id);
    const semiK = resolvedSemiK.get(m.id);
    if (m.isAxial || m.tensionOnly) {
      if (!rel || (!releaseHasAxial(rel.start) && !releaseHasAxial(rel.end))) {
        const ns = nodeById.get(m.startNodeId);
        const ne = nodeById.get(m.endNodeId);
        const L = ns && ne ? Math.hypot(ne.x - ns.x, ne.y - ns.y) : 1;
        const EA = Math.max(1e-6, Math.max(model.baseEA, 1) * Math.max(1e-6, m.aRel || 1));
        const barTitle = m.tensionOnly ? '只受拉桿' : '軸力桿';
        list.push({
          kind: 'member_axial',
          targetId: m.id,
          label: `N_{${m.id}}`,
          shortLabel: `${barTitle} ${m.id} 軸力`,
          description: `剖切${barTitle} ${m.id}（釋放軸力，計軸向柔度 L/EA）`,
          category: 'internal',
          unit: fU,
          priority: 4,
          springStiffness: L > 1e-9 ? EA / L : undefined,
        });
      }
      continue;
    }
    const prio = m.isRigid ? 5 : 4;
    if (!rel || !releaseHasMoment(rel.start)) {
      const isSemiStart = rel?.start === 'semi_rigid' && semiK && semiK.startK > 0;
      list.push({
        kind: 'member_hinge_start',
        targetId: m.id,
        label: `M_{${m.startNodeId}${m.endNodeId}}`,
        shortLabel: isSemiStart
          ? `桿 ${m.id} ${m.startNodeId}端半剛接彎矩`
          : `桿 ${m.id} ${m.startNodeId}端內鉸`,
        description: isSemiStart
          ? `釋放桿件 ${m.id} 之 ${m.startNodeId} 端半剛接旋轉彈簧（計自身彈簧柔度 1/kθ）`
          : `於桿件 ${m.id} 之 ${m.startNodeId} 端插入內鉸接`,
        category: isSemiStart ? 'spring' : 'internal',
        unit: mU,
        priority: prio,
        springStiffness: isSemiStart ? semiK.startK : undefined,
      });
    }
    if (!rel || !releaseHasMoment(rel.end)) {
      const isSemiEnd = rel?.end === 'semi_rigid' && semiK && semiK.endK > 0;
      list.push({
        kind: 'member_hinge_end',
        targetId: m.id,
        label: `M_{${m.endNodeId}${m.startNodeId}}`,
        shortLabel: isSemiEnd
          ? `桿 ${m.id} ${m.endNodeId}端半剛接彎矩`
          : `桿 ${m.id} ${m.endNodeId}端內鉸`,
        description: isSemiEnd
          ? `釋放桿件 ${m.id} 之 ${m.endNodeId} 端半剛接旋轉彈簧（計自身彈簧柔度 1/kθ）`
          : `於桿件 ${m.id} 之 ${m.endNodeId} 端插入內鉸接`,
        category: isSemiEnd ? 'spring' : 'internal',
        unit: mU,
        priority: prio,
        springStiffness: isSemiEnd ? semiK.endK : undefined,
      });
    }
  }

  return list.sort((a, b) => a.priority - b.priority);
}

function addMomentRelease(rel: MemberEndRelease): MemberEndRelease {
  if (rel === 'rigid' || rel === 'semi_rigid') return 'hinge';
  if (rel === 'slide_axial') return 'roller';
  return rel;
}

function addAxialRelease(rel: MemberEndRelease): MemberEndRelease {
  if (rel === 'rigid') return 'slide_axial';
  if (rel === 'hinge') return 'roller';
  return rel;
}

/**
 * Test if a candidate primary structure (with given released restraints & member releases) is kinematically stable.
 */
function isPrimaryStable(
  model: FrameModel,
  restraints: Map<string, [boolean, boolean, boolean]>,
  releases: Map<string, { start: MemberEndRelease; end: MemberEndRelease }>
): boolean {
  try {
    solveFrameDSM(model, {
      customRestraints: restraints,
      customReleases: releases,
      overrideNodalLoads: [],
      overrideMemberLoads: [],
      ignoreSprings: true,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Solve the primary structure under a unit redundant X_k = 1.
 * Note: For support/spring releases, applying unit force/moment at the released DOF is exact.
 * For internal hinge releases at a member end, applying opposing unit couples (+1 on member end, -1 on joint)
 * is handled via a concentrated moment at x = 0+ or x = L- plus opposite nodal moment!
 */
function solveUnitRedundantOnPrimary(
  model: FrameModel,
  restraints: Map<string, [boolean, boolean, boolean]>,
  releases: Map<string, { start: MemberEndRelease; end: MemberEndRelease }>,
  release: CandidateRelease
): FemCoreOutput {
  if (release.kind === 'support_rx' || release.kind === 'spring_kx') {
    return solveFrameDSM(model, {
      customRestraints: restraints,
      customReleases: releases,
      overrideNodalLoads: [{ nodeId: release.targetId, fx: 1, fy: 0, mz: 0 }],
      overrideMemberLoads: [],
      ignoreSprings: true,
    });
  }
  if (release.kind === 'support_ry' || release.kind === 'spring_ky') {
    return solveFrameDSM(model, {
      customRestraints: restraints,
      customReleases: releases,
      overrideNodalLoads: [{ nodeId: release.targetId, fx: 0, fy: 1, mz: 0 }],
      overrideMemberLoads: [],
      ignoreSprings: true,
    });
  }
  if (release.kind === 'support_mz' || release.kind === 'spring_ktheta') {
    return solveFrameDSM(model, {
      customRestraints: restraints,
      customReleases: releases,
      // Model mz is CW+; mz = -1 applies +1 CCW matching NodeResult.mz
      overrideNodalLoads: [{ nodeId: release.targetId, fx: 0, fy: 0, mz: -1 }],
      overrideMemberLoads: [],
      ignoreSprings: true,
    });
  }
  const mem = model.members.find((m) => m.id === release.targetId)!;
  const startNode = model.nodes.find((n) => n.id === mem.startNodeId)!;
  const endNode = model.nodes.find((n) => n.id === mem.endNodeId)!;
  const L = Math.hypot(endNode.x - startNode.x, endNode.y - startNode.y);

  if (release.kind === 'member_axial') {
    const cos = (endNode.x - startNode.x) / L;
    const sin = (endNode.y - startNode.y) / L;
    // Unit tension X_k = +1 pulls startNode toward endNode (+cos, +sin) and endNode toward startNode (-cos, -sin)
    return solveFrameDSM(model, {
      customRestraints: restraints,
      customReleases: releases,
      overrideNodalLoads: [
        { nodeId: mem.startNodeId, fx: cos, fy: sin, mz: 0 },
        { nodeId: mem.endNodeId, fx: -cos, fy: -sin, mz: 0 },
      ],
      overrideMemberLoads: [],
      ignoreSprings: true,
    });
  }

  // Internal moment hinge at start or end of member:
  // Apply +1 CCW (w = -1 CW+) moment on member just inside the hinge, and -1 CCW (mz = +1 CW+) moment on the joint node!
  const epsDist = Math.min(1e-5, L * 1e-5);

  if (release.kind === 'member_hinge_start') {
    return solveFrameDSM(model, {
      customRestraints: restraints,
      customReleases: releases,
      overrideNodalLoads: [{ nodeId: mem.startNodeId, fx: 0, fy: 0, mz: 1 }],
      overrideMemberLoads: [
        { id: '__unit_m', memberId: mem.id, type: 'moment', direction: 'local_perp', w: -1, a: epsDist },
      ],
      ignoreSprings: true,
    });
  }
  return solveFrameDSM(model, {
    customRestraints: restraints,
    customReleases: releases,
    overrideNodalLoads: [{ nodeId: mem.endNodeId, fx: 0, fy: 0, mz: 1 }],
    overrideMemberLoads: [
      { id: '__unit_m', memberId: mem.id, type: 'moment', direction: 'local_perp', w: -1, a: L - epsDist },
    ],
    ignoreSprings: true,
  });
}

function buildIntegralDetails(
  members: MemberResult[],
  polysA: PolySegment[][],
  polysB: PolySegment[][],
  baseEI: number,
  axialPolysA?: PolySegment[][],
  axialPolysB?: PolySegment[][]
): { totalEI: number; details: MemberIntegralDetail[] } {
  let totalEI = 0;
  const details: MemberIntegralDetail[] = [];

  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    if (m.isAxial && axialPolysA && axialPolysB) {
      // Axial-force member: M(x) = 0, exact axial virtual work = (EI_0 / EA) * int_0^L N_A(x) * N_B(x) dx
      const segA = axialPolysA[i];
      const segB = axialPolysB[i];
      const resAx = integratePiecewiseProduct(segA, segB);
      const valEI = cleanZero((resAx.total * baseEI) / m.EA, 1e-7);
      totalEI += valEI;
      details.push({
        memberId: m.memberId,
        startNodeId: m.startNodeId,
        endNodeId: m.endNodeId,
        length: m.length,
        iRel: m.iRel,
        aRel: m.aRel,
        isRigid: false,
        isAxial: true,
        mAPolyLatex: `N = ${formatPiecewiseLatex(segA, 3)}`,
        mBPolyLatex: `n = ${formatPiecewiseLatex(segB, 3)}`,
        integralEI: valEI,
        integralActual: cleanZero(valEI / baseEI, 1e-10),
        segmentDetails: resAx.segments.map((s) => ({
          x0: s.x0,
          x1: s.x1,
          mALatex: formatPolyLatex(s.coeffsA, 'x', 3),
          mBLatex: formatPolyLatex(s.coeffsB, 'x', 3),
          valueEI: cleanZero((s.value * baseEI) / m.EA, 1e-7),
        })),
      });
      continue;
    }

    const segA = polysA[i];
    const segB = polysB[i];
    const res = integratePiecewiseProduct(segA, segB);
    // Rigid member (EI = infinity) has 1 / EI = 0 -> zero flexural strain energy / flexibility contribution!
    const valEI = m.isRigid ? 0 : cleanZero(res.total / m.iRel, 1e-7);
    totalEI += valEI;
    details.push({
      memberId: m.memberId,
      startNodeId: m.startNodeId,
      endNodeId: m.endNodeId,
      length: m.length,
      iRel: m.iRel,
      isRigid: m.isRigid,
      isAxial: false,
      mAPolyLatex: formatPiecewiseLatex(segA, 2),
      mBPolyLatex: formatPiecewiseLatex(segB, 2),
      integralEI: valEI,
      integralActual: cleanZero(valEI / baseEI, 1e-10),
      segmentDetails: res.segments.map((s) => ({
        x0: s.x0,
        x1: s.x1,
        mALatex: formatPolyLatex(s.coeffsA, 'x', 2),
        mBLatex: formatPolyLatex(s.coeffsB, 'x', 2),
        valueEI: m.isRigid ? 0 : cleanZero(s.value / m.iRel, 1e-7),
      })),
    });
  }

  return { totalEI: cleanZero(totalEI, 1e-7), details };
}

function getQueryLabels(model: FrameModel, nodeId: string, dof: QueryDof) {
  const fU = getForceUnit(model);
  const mU = getMomentUnit(model);
  if (dof === 'ux') {
    return {
      dofLabel: `節點 ${nodeId} 水平位移 \\Delta_{${nodeId}x}（向右為正）`,
      unitLoadLabel: `於節點 ${nodeId} 施加單位水平力 P^* = 1\\,${fU}\\,(\\rightarrow)`,
      resultUnit: 'm',
    };
  }
  if (dof === 'uy') {
    return {
      dofLabel: `節點 ${nodeId} 垂直位移 \\Delta_{${nodeId}y}（向上為正）`,
      unitLoadLabel: `於節點 ${nodeId} 施加單位垂直力 P^* = 1\\,${fU}\\,(\\uparrow)`,
      resultUnit: 'm',
    };
  }
  return {
    dofLabel: `節點 ${nodeId} 轉角 \\theta_{${nodeId}}（順時鐘為正）`,
    unitLoadLabel: `於節點 ${nodeId} 施加單位順時鐘彎矩 M^* = 1\\,${mU}\\,(\\circlearrowright)`,
    resultUnit: 'rad',
  };
}

function buildSymbolicTotalMomentLatex(
  m0Poly: PolySegment[],
  miPolys: PolySegment[][],
  redundants: RedundantSpec[]
): string {
  const parts: string[] = [];
  const m0Str = formatPiecewiseLatex(m0Poly, 2);
  if (m0Str !== '0') {
    parts.push(m0Poly.length > 1 ? `M_0(x)` : `(${m0Str})`);
  }
  redundants.forEach((red, idx) => {
    const miStr = formatPiecewiseLatex(miPolys[idx], 2);
    if (miStr === '0') return;
    const body = miPolys[idx].length > 1 ? `m_${idx + 1}(x)` : `(${miStr})`;
    parts.push(`${parts.length > 0 ? '+ ' : ''}${red.symbol}\\,${body}`);
  });
  return parts.length === 0 ? '0' : parts.join(' ');
}

function maxAbsBendingMoment(members: MemberResult[]): number {
  let maxM = 0;
  for (const m of members) {
    for (const sp of m.samples) {
      const a = Math.abs(sp.M);
      if (a > maxM) maxM = a;
    }
    maxM = Math.max(maxM, Math.abs(m.endForcesLocal[2]), Math.abs(m.endForcesLocal[5]));
  }
  return maxM;
}

function maxFlexibleBendingMoment(members: MemberResult[]): number {
  let maxM = 0;
  for (const m of members) {
    if (m.isRigid) continue;
    for (const sp of m.samples) {
      const a = Math.abs(sp.M);
      if (a > maxM) maxM = a;
    }
    maxM = Math.max(maxM, Math.abs(m.endForcesLocal[2]), Math.abs(m.endForcesLocal[5]));
  }
  return maxM;
}

/**
 * Unified analytical Force & Energy Method solver covering:
 * - 諧合變位法 (Consistent Deformation Method)
 * - 最小功法 (Method of Least Work)
 * - 單位力法 (Unit Load / Virtual Work Method)
 * - 卡氏第二定理 (Castigliano's Second Theorem)
 */
export function solveForceAndEnergy(
  model: FrameModel,
  dsmMembers: MemberResult[],
  dsmNodeDisplacements: Map<string, { ux: number; uy: number; theta: number }>,
  flexuralIndeterminacy: number,
  axialIndeterminacy: number
): ForceEnergyDerivation {
  // Always work with inextensible primary structures matching textbook flexural-energy derivations
  const forceModel: FrameModel = { ...model, ignoreAxialDeformation: true };

  // Resolve valid displacement query node
  const queryNodeExists = model.nodes.some((n) => n.id === model.displacementQuery.nodeId);
  const fallbackFreeNode =
    model.nodes.find((n) => n.support === 'free') ??
    model.nodes.find((n) => n.support !== 'fixed') ??
    model.nodes[model.nodes.length - 1];
  const queryNodeId = queryNodeExists ? model.displacementQuery.nodeId : fallbackFreeNode.id;
  const queryDof: QueryDof = model.displacementQuery.dof;
  const queryMeta = getQueryLabels(model, queryNodeId, queryDof);

  const emptyFailure = (
    warning: string,
    availableRedundants: RedundantCandidateInfo[] = [],
    isCustomRedundants = false
  ): ForceEnergyDerivation => ({
    applicable: false,
    warning,
    isStaticallyDeterminate: flexuralIndeterminacy === 0,
    indeterminacy: flexuralIndeterminacy,
    axialRedundantNotes: [],
    redundants: [],
    availableRedundants,
    isCustomRedundants,
    primaryStructureNote: '',
    memberFunctions: [],
    deltaMatrixEI: [],
    delta0VectorEI: [],
    delta0Details: [],
    deltaIJDetails: [],
    solvedX: [],
    strainEnergyEI: 0,
    strainEnergyActual: 0,
    query: {
      nodeId: queryNodeId,
      dof: queryDof,
      ...queryMeta,
      valueEI: 0,
      valueActual: 0,
      dsmCheckActual: 0,
      memberDetails: [],
    },
    endMoments: {},
  });

  if (flexuralIndeterminacy < 0) {
    return emptyFailure('結構靜不定度小於 0（靜不穩定），無法建立靜定基本結構。');
  }

  // Step 1: Build mutable restraint & hinge maps (treat active springs as support reactions to be released or retained)
  const activeSprings = collectActiveSprings(model);
  const restraints = new Map<string, [boolean, boolean, boolean]>();
  for (const n of model.nodes) {
    const baseR = [...getSupportRestraints(n.support)] as [boolean, boolean, boolean];
    const [kx, ky, kt] = getActiveNodeSprings(n, baseR);
    if (kx > 0) baseR[0] = true;
    if (ky > 0) baseR[1] = true;
    if (kt > 0) baseR[2] = true;
    restraints.set(n.id, baseR);
  }
  const releases = new Map<string, { start: MemberEndRelease; end: MemberEndRelease }>();
  const resolvedInitialRel = resolveMemberEndReleases(model);
  for (const m of model.members) {
    const rel = resolvedInitialRel.get(m.id);
    releases.set(m.id, {
      start: rel ? rel.start : m.hingeStart ? 'hinge' : 'rigid',
      end: rel ? rel.end : m.hingeEnd ? 'hinge' : 'rigid',
    });
  }

  const candidates = buildCandidateReleases(model);
  const axialRedundantNotes: string[] = [];
  const usedCandidateKeys = new Set<string>();
  const candKey = (c: CandidateRelease) => `${c.kind}:${c.targetId}`;
  const candidateByKey = new Map(candidates.map((c) => [candKey(c), c]));
  const toCandidateInfo = (c: CandidateRelease): RedundantCandidateInfo => ({
    id: candKey(c),
    kind: c.kind,
    targetId: c.targetId,
    label: c.label,
    shortLabel: c.shortLabel,
    description: c.description,
    category: c.category,
    unit: c.unit,
    springStiffness: c.springStiffness,
  });

  // Check if user specified a valid-length set of custom redundants matching current topology
  const rawCustomIds = Array.from(new Set(model.customRedundantIds ?? []));
  const validCustomIds = rawCustomIds.filter((id) => candidateByKey.has(id));
  const useCustom =
    flexuralIndeterminacy > 0 &&
    rawCustomIds.length > 0 &&
    validCustomIds.length === rawCustomIds.length &&
    validCustomIds.length === flexuralIndeterminacy;
  const customSet = new Set(useCustom ? validCustomIds : []);

  const isSupportLikeRelease = (kind: RedundantSpec['kind']): boolean =>
    kind === 'support_rx' ||
    kind === 'support_ry' ||
    kind === 'support_mz' ||
    kind === 'spring_kx' ||
    kind === 'spring_ky' ||
    kind === 'spring_ktheta';

  const releaseDofIdx = (kind: RedundantSpec['kind']): 0 | 1 | 2 => {
    if (kind === 'support_rx' || kind === 'spring_kx') return 0;
    if (kind === 'support_ry' || kind === 'spring_ky') return 1;
    return 2;
  };

  // Purely axial redundants produce zero theoretical bending moment; allow small numerical leakage (O(1e-6)) from finite EA_eff penalty
  const PURE_AXIAL_M_TOL = 1e-3;

  // Phase 1: Decouple purely-axial over-restraints (support translational over-restraints AND internal diagonal/truss axial redundants)
  // A restraint/member-axial constraint is purely axial if releasing it keeps the structure stable AND applying a unit axial force produces zero bending moment everywhere!
  if (axialIndeterminacy > 0) {
    const transCandidates = candidates
      .filter(
        (c) =>
          c.kind === 'support_rx' ||
          c.kind === 'support_ry' ||
          c.kind === 'spring_kx' ||
          c.kind === 'spring_ky'
      )
      // Defer user-selected custom redundants so Phase 1 prefers releasing other axial over-restraints first
      .sort((a, b) => Number(customSet.has(candKey(a))) - Number(customSet.has(candKey(b))));
    for (const cand of transCandidates) {
      if (axialRedundantNotes.length >= axialIndeterminacy) break;
      const cur = restraints.get(cand.targetId)!;
      const idx = releaseDofIdx(cand.kind);
      if (!cur[idx]) continue;

      const nextR: [boolean, boolean, boolean] = [cur[0], cur[1], cur[2]];
      nextR[idx] = false;
      restraints.set(cand.targetId, nextR);

      if (isPrimaryStable(forceModel, restraints, releases)) {
        try {
          const unitRes = solveUnitRedundantOnPrimary(forceModel, restraints, releases, cand);
          if (maxAbsBendingMoment(unitRes.members) < PURE_AXIAL_M_TOL) {
            usedCandidateKeys.add(candKey(cand));
            axialRedundantNotes.push(`${cand.label}（${cand.description}，僅產生軸力不產生彎矩）`);
            continue;
          }
        } catch {
          // revert below
        }
      }
      restraints.set(cand.targetId, cur);
    }

    // Phase 1b: Internal axial redundants (e.g. X-braced diagonal members or closed truss-frame loops)
    if (axialRedundantNotes.length < axialIndeterminacy) {
      // Prefer double-hinged truss/brace members first, then other members
      const orderedMembers = [...model.members].sort((a, b) => {
        const ra = releases.get(a.id)!;
        const rb = releases.get(b.id)!;
        const aTruss = releaseHasMoment(ra.start) && releaseHasMoment(ra.end) ? 0 : 1;
        const bTruss = releaseHasMoment(rb.start) && releaseHasMoment(rb.end) ? 0 : 1;
        return aTruss - bTruss;
      });
      const nodeById = new Map(model.nodes.map((n) => [n.id, n]));

      for (const m of orderedMembers) {
        if (axialRedundantNotes.length >= axialIndeterminacy) break;
        if (m.isAxial) continue;
        const curRel = releases.get(m.id)!;
        if (releaseHasAxial(curRel.start) || releaseHasAxial(curRel.end)) continue;

        const ns = nodeById.get(m.startNodeId);
        const ne = nodeById.get(m.endNodeId);
        if (!ns || !ne) continue;
        const L = Math.hypot(ne.x - ns.x, ne.y - ns.y);
        if (L < 1e-6) continue;
        const cos = (ne.x - ns.x) / L;
        const sin = (ne.y - ns.y) / L;

        const nextRel = { start: addAxialRelease(curRel.start), end: curRel.end };
        releases.set(m.id, nextRel);

        if (isPrimaryStable(forceModel, restraints, releases)) {
          try {
            // Apply opposing unit axial forces along the released member to verify zero bending work
            const unitAxialRes = solveFrameDSM(forceModel, {
              customRestraints: restraints,
              customReleases: releases,
              overrideNodalLoads: [
                { nodeId: m.startNodeId, fx: cos, fy: sin, mz: 0 },
                { nodeId: m.endNodeId, fx: -cos, fy: -sin, mz: 0 },
              ],
              overrideMemberLoads: [],
              ignoreSprings: true,
            });
            if (maxAbsBendingMoment(unitAxialRes.members) < PURE_AXIAL_M_TOL) {
              axialRedundantNotes.push(
                `N_{${m.id}}（釋放桿 ${m.id} 軸力，屬閉合斜撐／桁架純軸力贅力，忽略軸向變形時不產生彎矩）`
              );
              continue;
            }
          } catch {
            // revert below
          }
        }
        releases.set(m.id, curRel);
      }
    }
  }

  // Phase 2: Select r_flex redundants (bending + springs + axial-force bars) to form a stable primary structure
  const chosenReleases: CandidateRelease[] = [];
  let sawRigidOnlyRedundant = false;

  const hasUnitComplianceWork = (unitRes: FemCoreOutput, hasSpringSelf: boolean): boolean => {
    if (hasSpringSelf) return true;
    if (maxFlexibleBendingMoment(unitRes.members) > PURE_AXIAL_M_TOL) return true;
    for (const um of unitRes.members) {
      if (um.isAxial && Math.abs(um.maxAbsN.value) > PURE_AXIAL_M_TOL) {
        return true;
      }
    }
    for (const sp of activeSprings) {
      const rNode = restraints.get(sp.nodeId);
      if (rNode && rNode[sp.dofIdx]) {
        if (Math.abs(getNodeReactionByDof(unitRes, sp.nodeId, sp.dofIdx)) > PURE_AXIAL_M_TOL) {
          return true;
        }
      }
    }
    return false;
  };

  // Expose candidate pool for UI selection (exclude restraints already consumed by Phase 1 axial decoupling unless selected by user)
  const availableRedundants: RedundantCandidateInfo[] = candidates
    .filter((c) => !usedCandidateKeys.has(candKey(c)) || customSet.has(candKey(c)))
    .map(toCandidateInfo);

  if (flexuralIndeterminacy > 0 && useCustom) {
    const customCandidates = validCustomIds.map((id) => candidateByKey.get(id)!);
    const chosenLabels = customCandidates.map((c) => c.shortLabel).join('、');

    for (const cand of customCandidates) {
      if (usedCandidateKeys.has(candKey(cand))) {
        return emptyFailure(
          `所選贅力「${cand.shortLabel}」屬純軸向多餘束制（不產生彎曲應變能），已於基本結構中先行解除，請改選其他贅力。`,
          availableRedundants,
          true
        );
      }
      if (isSupportLikeRelease(cand.kind)) {
        const cur = restraints.get(cand.targetId)!;
        const idx = releaseDofIdx(cand.kind);
        if (!cur[idx]) {
          return emptyFailure(
            `所選贅力「${cand.shortLabel}」目前無對應支承束制可釋放，請改選其他贅力。`,
            availableRedundants,
            true
          );
        }
        const nextR: [boolean, boolean, boolean] = [cur[0], cur[1], cur[2]];
        nextR[idx] = false;
        restraints.set(cand.targetId, nextR);
      } else if (cand.kind === 'member_axial') {
        const curRel = releases.get(cand.targetId)!;
        releases.set(cand.targetId, { start: addAxialRelease(curRel.start), end: curRel.end });
      } else {
        const curRel = releases.get(cand.targetId)!;
        const nextRel =
          cand.kind === 'member_hinge_start'
            ? { start: addMomentRelease(curRel.start), end: curRel.end }
            : { start: curRel.start, end: addMomentRelease(curRel.end) };
        releases.set(cand.targetId, nextRel);
      }
    }

    if (!isPrimaryStable(forceModel, restraints, releases)) {
      return emptyFailure(
        `所選贅力組合（${chosenLabels}）釋放後基本結構將成為不穩定機構（靜不穩定），無法建立靜定基本結構，請改選其他贅力組合。`,
        availableRedundants,
        true
      );
    }

    for (const cand of customCandidates) {
      try {
        const unitRes = solveUnitRedundantOnPrimary(forceModel, restraints, releases, cand);
        const hasSelfCompliance = cand.springStiffness !== undefined && cand.springStiffness > 0;
        if (!hasUnitComplianceWork(unitRes, hasSelfCompliance)) {
          return emptyFailure(
            `所選贅力「${cand.shortLabel}」於基本結構中不產生彎曲、軸力桿或彈簧應變能（屬純軸向或剛體束制），無法作為彎曲贅力，請改選其他贅力。`,
            availableRedundants,
            true
          );
        }
      } catch {
        return emptyFailure(
          `所選贅力組合（${chosenLabels}）無法求解單位贅力狀態，請改選其他贅力組合。`,
          availableRedundants,
          true
        );
      }
      chosenReleases.push(cand);
      usedCandidateKeys.add(candKey(cand));
    }
  } else if (flexuralIndeterminacy > 0) {
    for (const cand of candidates) {
      if (chosenReleases.length >= flexuralIndeterminacy) break;
      if (usedCandidateKeys.has(candKey(cand))) continue;

      if (isSupportLikeRelease(cand.kind)) {
        const cur = restraints.get(cand.targetId)!;
        const idx = releaseDofIdx(cand.kind);
        if (!cur[idx]) continue;
        const nextR: [boolean, boolean, boolean] = [cur[0], cur[1], cur[2]];
        nextR[idx] = false;
        restraints.set(cand.targetId, nextR);
        if (isPrimaryStable(forceModel, restraints, releases)) {
          try {
            const unitRes = solveUnitRedundantOnPrimary(forceModel, restraints, releases, cand);
            const hasSpringEnergy = cand.springStiffness !== undefined && cand.springStiffness > 0;
            if (hasUnitComplianceWork(unitRes, hasSpringEnergy)) {
              chosenReleases.push(cand);
              usedCandidateKeys.add(candKey(cand));
              continue;
            }
            if (maxAbsBendingMoment(unitRes.members) > PURE_AXIAL_M_TOL) {
              sawRigidOnlyRedundant = true;
            }
          } catch {
            // revert below
          }
        }
        restraints.set(cand.targetId, cur);
      } else if (cand.kind === 'member_axial') {
        const curRel = releases.get(cand.targetId)!;
        const nextRel = { start: addAxialRelease(curRel.start), end: curRel.end };
        releases.set(cand.targetId, nextRel);
        if (isPrimaryStable(forceModel, restraints, releases)) {
          try {
            const unitRes = solveUnitRedundantOnPrimary(forceModel, restraints, releases, cand);
            const hasAxialSelf = cand.springStiffness !== undefined && cand.springStiffness > 0;
            if (hasUnitComplianceWork(unitRes, hasAxialSelf)) {
              chosenReleases.push(cand);
              usedCandidateKeys.add(candKey(cand));
              continue;
            }
          } catch {
            // revert below
          }
        }
        releases.set(cand.targetId, curRel);
      } else {
        const curRel = releases.get(cand.targetId)!;
        const nextRel =
          cand.kind === 'member_hinge_start'
            ? { start: addMomentRelease(curRel.start), end: curRel.end }
            : { start: curRel.start, end: addMomentRelease(curRel.end) };
        releases.set(cand.targetId, nextRel);
        if (isPrimaryStable(forceModel, restraints, releases)) {
          try {
            const unitRes = solveUnitRedundantOnPrimary(forceModel, restraints, releases, cand);
            const hasSpringEnergy = cand.springStiffness !== undefined && cand.springStiffness > 0;
            if (hasUnitComplianceWork(unitRes, hasSpringEnergy)) {
              chosenReleases.push(cand);
              usedCandidateKeys.add(candKey(cand));
              continue;
            }
            if (maxAbsBendingMoment(unitRes.members) > PURE_AXIAL_M_TOL) {
              sawRigidOnlyRedundant = true;
            }
          } catch {
            // revert below
          }
        }
        releases.set(cand.targetId, curRel);
      }
    }

    if (chosenReleases.length < flexuralIndeterminacy) {
      if (sawRigidOnlyRedundant) {
        return emptyFailure(
          '此結構含有全剛性桿（EI = ∞）構成之超靜定閉合迴路（剛體彎曲應變能為 0，柔度係數 δ = 0，單憑剛體假設無法由力法／能量法唯一決定剛性迴路內力），請參考傳統結構矩陣法之極限剛度解答。',
          availableRedundants,
          false
        );
      }
      return emptyFailure(
        `此結構靜不定度為 ${flexuralIndeterminacy} 次，自動釋放支承、內鉸接與軸力桿仍不足以形成靜定基本結構（可能含多層閉合框架需剖切桿件），建議使用位移法（傾角變位法、彎矩分配法或結構矩陣法）。`,
        availableRedundants,
        false
      );
    }
  }

  // Identify retained springs (support springs + member-end semi-rigid rotational springs still active in primary structure)
  const retainedSprings = activeSprings.filter((sp) => {
    const rNode = restraints.get(sp.nodeId);
    return Boolean(rNode && rNode[sp.dofIdx]);
  });

  interface RetainedSemiRigidSpring {
    memberIdx: number;
    memberId: string;
    nodeId: string;
    isStart: boolean;
    stiffness: number;
    label: string;
    shortName: string;
  }
  const retainedSemiRigidSprings: RetainedSemiRigidSpring[] = [];
  dsmMembers.forEach((m, memberIdx) => {
    const primRel = releases.get(m.memberId);
    if (primRel?.start === 'semi_rigid' && m.semiRigidKthetaStart && m.semiRigidKthetaStart > 0) {
      retainedSemiRigidSprings.push({
        memberIdx,
        memberId: m.memberId,
        nodeId: m.startNodeId,
        isStart: true,
        stiffness: m.semiRigidKthetaStart,
        label: `M_{${m.startNodeId}${m.endNodeId}}`,
        shortName: `半剛接彈簧 kθ(${m.memberId}·${m.startNodeId}端)`,
      });
    }
    if (primRel?.end === 'semi_rigid' && m.semiRigidKthetaEnd && m.semiRigidKthetaEnd > 0) {
      retainedSemiRigidSprings.push({
        memberIdx,
        memberId: m.memberId,
        nodeId: m.endNodeId,
        isStart: false,
        stiffness: m.semiRigidKthetaEnd,
        label: `M_{${m.endNodeId}${m.startNodeId}}`,
        shortName: `半剛接彈簧 kθ(${m.memberId}·${m.endNodeId}端)`,
      });
    }
  });
  const getSemiRigidMoment = (res: FemCoreOutput, sp: RetainedSemiRigidSpring): number => {
    const mr = res.members[sp.memberIdx];
    if (!mr) return 0;
    return cleanZero(-(sp.isStart ? mr.endForcesLocal[2] : mr.endForcesLocal[5]), 1e-8);
  };

  // Step 2: Solve primary structure under external loads -> M_0(x), N_0(x) and retained spring reactions R_{s,0}
  const primary0 = solveFrameDSM(forceModel, {
    customRestraints: restraints,
    customReleases: releases,
    ignoreSprings: true,
  });

  // Step 3: Solve primary structure under each unit redundant X_i = 1 -> m_i(x), n_i(x) and retained spring reactions R_{s,i}
  const unitResultsList: FemCoreOutput[] = chosenReleases.map((rel) =>
    solveUnitRedundantOnPrimary(forceModel, restraints, releases, rel)
  );
  const unitMembersList: MemberResult[][] = unitResultsList.map((ur) => ur.members);

  // Step 4: Solve primary structure under unit dummy load Q = 1 at query node/DOF (Reduction Theorem!)
  // Model mz is CW+; mz = +1 applies +1 CW matching clockwise-positive nodal rotation
  const queryLoad = {
    nodeId: queryNodeId,
    fx: queryDof === 'ux' ? 1 : 0,
    fy: queryDof === 'uy' ? 1 : 0,
    mz: queryDof === 'theta' ? 1 : 0,
  };
  const primaryQuery = solveFrameDSM(forceModel, {
    customRestraints: restraints,
    customReleases: releases,
    overrideNodalLoads: [queryLoad],
    overrideMemberLoads: [],
    ignoreSprings: true,
  });

  // Step 5: Compute exact analytical flexibility matrix delta_ij and primary displacements Delta_i0 (bending + axial bars + springs)
  const r = chosenReleases.length;
  const m0Polys = primary0.members.map((m) => m.momentPoly);
  const n0Polys = primary0.members.map((m) => m.axialPoly);
  const miPolysList = unitMembersList.map((ms) => ms.map((m) => m.momentPoly));
  const niPolysList = unitMembersList.map((ms) => ms.map((m) => m.axialPoly));
  const mQueryPolys = primaryQuery.members.map((m) => m.momentPoly);
  const nQueryPolys = primaryQuery.members.map((m) => m.axialPoly);

  const deltaMatrixEI = zeros(r, r);
  const delta0VectorEI = new Array<number>(r).fill(0);
  const delta0Details: MemberIntegralDetail[][] = [];
  const deltaIJDetails: MemberIntegralDetail[][][] = Array.from({ length: r }, () =>
    new Array<MemberIntegralDetail[]>(r)
  );

  for (let i = 0; i < r; i++) {
    const d0 = buildIntegralDetails(
      dsmMembers,
      miPolysList[i],
      m0Polys,
      model.baseEI,
      niPolysList[i],
      n0Polys
    );
    let d0TotalEI = d0.totalEI;
    const d0Det = [...d0.details];

    for (const sp of retainedSprings) {
      const r0 = getNodeReactionByDof(primary0, sp.nodeId, sp.dofIdx);
      const ri = getNodeReactionByDof(unitResultsList[i], sp.nodeId, sp.dofIdx);
      const spValEI = cleanZero(((r0 * ri) / sp.stiffness) * model.baseEI, 1e-7);
      if (Math.abs(spValEI) > 1e-9) {
        d0TotalEI += spValEI;
        d0Det.push({
          memberId: sp.shortName,
          startNodeId: sp.nodeId,
          endNodeId: sp.nodeId,
          length: 0,
          iRel: 1,
          mAPolyLatex: `${sp.label}^{(${i + 1})} = ${fmtNum(ri, 3)}`,
          mBPolyLatex: `${sp.label}^{(0)} = ${fmtNum(r0, 3)}`,
          integralEI: spValEI,
          integralActual: cleanZero(spValEI / model.baseEI, 1e-10),
          segmentDetails: [],
        });
      }
    }

    for (const sp of retainedSemiRigidSprings) {
      const m0Val = getSemiRigidMoment(primary0, sp);
      const miVal = getSemiRigidMoment(unitResultsList[i], sp);
      const spValEI = cleanZero(((m0Val * miVal) / sp.stiffness) * model.baseEI, 1e-7);
      if (Math.abs(spValEI) > 1e-9) {
        d0TotalEI += spValEI;
        d0Det.push({
          memberId: sp.shortName,
          startNodeId: sp.nodeId,
          endNodeId: sp.nodeId,
          length: 0,
          iRel: 1,
          mAPolyLatex: `${sp.label}^{(${i + 1})} = ${fmtNum(miVal, 3)}`,
          mBPolyLatex: `${sp.label}^{(0)} = ${fmtNum(m0Val, 3)}`,
          integralEI: spValEI,
          integralActual: cleanZero(spValEI / model.baseEI, 1e-10),
          segmentDetails: [],
        });
      }
    }

    delta0VectorEI[i] = cleanZero(d0TotalEI, 1e-7);
    delta0Details.push(d0Det);

    for (let j = i; j < r; j++) {
      const dij = buildIntegralDetails(
        dsmMembers,
        miPolysList[i],
        miPolysList[j],
        model.baseEI,
        niPolysList[i],
        niPolysList[j]
      );
      let dijTotalEI = dij.totalEI;
      const dijDet = [...dij.details];

      // Retained springs compliance: sum (R_{s,i} * R_{s,j} / k_s) * EI_0
      for (const sp of retainedSprings) {
        const ri = getNodeReactionByDof(unitResultsList[i], sp.nodeId, sp.dofIdx);
        const rj = getNodeReactionByDof(unitResultsList[j], sp.nodeId, sp.dofIdx);
        const spValEI = cleanZero(((ri * rj) / sp.stiffness) * model.baseEI, 1e-7);
        if (Math.abs(spValEI) > 1e-9) {
          dijTotalEI += spValEI;
          dijDet.push({
            memberId: sp.shortName,
            startNodeId: sp.nodeId,
            endNodeId: sp.nodeId,
            length: 0,
            iRel: 1,
            mAPolyLatex: `${sp.label}^{(${i + 1})} = ${fmtNum(ri, 3)}`,
            mBPolyLatex: `${sp.label}^{(${j + 1})} = ${fmtNum(rj, 3)}`,
            integralEI: spValEI,
            integralActual: cleanZero(spValEI / model.baseEI, 1e-10),
            segmentDetails: [],
          });
        }
      }

      for (const sp of retainedSemiRigidSprings) {
        const miVal = getSemiRigidMoment(unitResultsList[i], sp);
        const mjVal = getSemiRigidMoment(unitResultsList[j], sp);
        const spValEI = cleanZero(((miVal * mjVal) / sp.stiffness) * model.baseEI, 1e-7);
        if (Math.abs(spValEI) > 1e-9) {
          dijTotalEI += spValEI;
          dijDet.push({
            memberId: sp.shortName,
            startNodeId: sp.nodeId,
            endNodeId: sp.nodeId,
            length: 0,
            iRel: 1,
            mAPolyLatex: `${sp.label}^{(${i + 1})} = ${fmtNum(miVal, 3)}`,
            mBPolyLatex: `${sp.label}^{(${j + 1})} = ${fmtNum(mjVal, 3)}`,
            integralEI: spValEI,
            integralActual: cleanZero(spValEI / model.baseEI, 1e-10),
            segmentDetails: [],
          });
        }
      }

      // Released spring or released axial-bar diagonal compliance: +(1 / k_i) * EI_0 when i === j
      if (i === j && chosenReleases[i].springStiffness && chosenReleases[i].springStiffness! > 0) {
        const ks = chosenReleases[i].springStiffness!;
        const spSelfEI = cleanZero(model.baseEI / ks, 1e-7);
        const isCutBar = chosenReleases[i].kind === 'member_axial';
        dijTotalEI += spSelfEI;
        dijDet.push({
          memberId: isCutBar
            ? `軸力桿自身柔度 L/EA (${chosenReleases[i].targetId})`
            : `彈簧柔度 1/k(${chosenReleases[i].targetId})`,
          startNodeId: chosenReleases[i].targetId,
          endNodeId: chosenReleases[i].targetId,
          length: 0,
          iRel: 1,
          isAxial: isCutBar,
          mAPolyLatex: '1',
          mBPolyLatex: isCutBar
            ? `L/EA = 1/${fmtNum(ks, 1)}`
            : `1/k = 1/${fmtNum(ks, 1)}`,
          integralEI: spSelfEI,
          integralActual: cleanZero(1 / ks, 1e-10),
          segmentDetails: [],
        });
      }

      const finalDijEI = cleanZero(dijTotalEI, 1e-7);
      deltaMatrixEI[i][j] = finalDijEI;
      deltaMatrixEI[j][i] = finalDijEI;
      deltaIJDetails[i][j] = dijDet;
      deltaIJDetails[j][i] = dijDet;
    }
  }

  let solvedX: number[] = [];
  if (r > 0) {
    const negDelta0 = delta0VectorEI.map((v) => -v);
    const sol = solveLinearSystem(deltaMatrixEI, negDelta0);
    if (!sol) {
      return emptyFailure(
        useCustom
          ? `所選贅力組合（${chosenReleases.map((c) => c.shortLabel).join('、')}）線性相依（柔度矩陣 [δ] 奇異），請改選獨立的贅力組合。`
          : dsmMembers.some((m) => m.isRigid)
            ? '此結構含有剛性桿（EI = ∞）構成之剛體超靜定迴路，導致柔度矩陣 [δ] 奇異，請參考傾角變位法、直接勁度法或傳統結構矩陣法。'
            : '柔度矩陣 [δ] 奇異，無法求解贅力，請改用位移法。',
        availableRedundants,
        useCustom
      );
    }
    solvedX = sol.map((v) => cleanZero(v, 1e-6));
  }

  const redundants: RedundantSpec[] = chosenReleases.map((rel, idx) => ({
    id: candKey(rel),
    index: idx,
    symbol: `X_${idx + 1}`,
    label: rel.label,
    description: rel.description,
    kind: rel.kind,
    targetId: rel.targetId,
    unit: rel.unit,
    solvedValue: solvedX[idx] ?? 0,
    springStiffness: rel.springStiffness,
  }));

  // Step 6: Superpose exact final bending moment M(x) and axial force N(x) polynomials
  const finalMPolys: PolySegment[][] = [];
  const finalNPolys: PolySegment[][] = [];
  const endMoments: Record<string, { mij: number; mji: number }> = {};

  for (let mIdx = 0; mIdx < dsmMembers.length; mIdx++) {
    const m = dsmMembers[mIdx];
    const itemsM: Array<{ weight: number; segs: PolySegment[] }> = [
      { weight: 1, segs: m0Polys[mIdx] },
    ];
    const itemsN: Array<{ weight: number; segs: PolySegment[] }> = [
      { weight: 1, segs: n0Polys[mIdx] },
    ];
    for (let i = 0; i < r; i++) {
      itemsM.push({ weight: solvedX[i], segs: miPolysList[i][mIdx] });
      itemsN.push({ weight: solvedX[i], segs: niPolysList[i][mIdx] });
    }
    finalMPolys.push(combinePiecewise(itemsM));
    finalNPolys.push(combinePiecewise(itemsN));

    const m0EndI = -primary0.members[mIdx].endForcesLocal[2];
    const m0EndJ = -primary0.members[mIdx].endForcesLocal[5];
    let mij = m0EndI;
    let mji = m0EndJ;
    for (let i = 0; i < r; i++) {
      const rel = chosenReleases[i];
      if (rel.kind === 'member_hinge_start' && rel.targetId === m.memberId) {
        mij += -solvedX[i];
      } else {
        mij += solvedX[i] * -unitMembersList[i][mIdx].endForcesLocal[2];
      }
      if (rel.kind === 'member_hinge_end' && rel.targetId === m.memberId) {
        mji += -solvedX[i];
      } else {
        mji += solvedX[i] * -unitMembersList[i][mIdx].endForcesLocal[5];
      }
    }
    endMoments[m.memberId] = {
      mij: cleanZero(mij, 1e-6),
      mji: cleanZero(mji, 1e-6),
    };
  }

  // Step 7: Total strain energy U = sum int M(x)^2/(2EI)dx + sum int N_ax(x)^2/(2EA)dx + sum R_s^2/(2k_s)
  const energyRes = buildIntegralDetails(
    dsmMembers,
    finalMPolys,
    finalMPolys,
    model.baseEI,
    finalNPolys,
    finalNPolys
  );
  let springEnergyEI = 0;
  // Released springs & released axial bars strain energy
  for (let i = 0; i < r; i++) {
    const ks = chosenReleases[i].springStiffness;
    if (ks && ks > 0) {
      springEnergyEI += 0.5 * ((solvedX[i] * solvedX[i]) / ks) * model.baseEI;
    }
  }
  // Retained springs strain energy
  for (const sp of retainedSprings) {
    let rActual = getNodeReactionByDof(primary0, sp.nodeId, sp.dofIdx);
    for (let i = 0; i < r; i++) {
      rActual += solvedX[i] * getNodeReactionByDof(unitResultsList[i], sp.nodeId, sp.dofIdx);
    }
    springEnergyEI += 0.5 * ((rActual * rActual) / sp.stiffness) * model.baseEI;
  }
  // Retained semi-rigid rotational springs strain energy
  for (const sp of retainedSemiRigidSprings) {
    let mActual = getSemiRigidMoment(primary0, sp);
    for (let i = 0; i < r; i++) {
      mActual += solvedX[i] * getSemiRigidMoment(unitResultsList[i], sp);
    }
    springEnergyEI += 0.5 * ((mActual * mActual) / sp.stiffness) * model.baseEI;
  }
  const strainEnergyEI = cleanZero(0.5 * energyRes.totalEI + springEnergyEI, 1e-6);
  const strainEnergyActual = cleanZero(strainEnergyEI / model.baseEI, 1e-9);

  // Step 8: Compute displacement query using Unit Load Method / Castigliano's 2nd Theorem (bending + axial bars + retained springs)
  const queryRes = buildIntegralDetails(
    dsmMembers,
    finalMPolys,
    mQueryPolys,
    model.baseEI,
    finalNPolys,
    nQueryPolys
  );
  let queryTotalEI = queryRes.totalEI;
  const queryDetails = [...queryRes.details];

  for (const sp of retainedSprings) {
    let rActual = getNodeReactionByDof(primary0, sp.nodeId, sp.dofIdx);
    for (let i = 0; i < r; i++) {
      rActual += solvedX[i] * getNodeReactionByDof(unitResultsList[i], sp.nodeId, sp.dofIdx);
    }
    const rQuery = getNodeReactionByDof(primaryQuery, sp.nodeId, sp.dofIdx);
    const spQueryEI = cleanZero(((rActual * rQuery) / sp.stiffness) * model.baseEI, 1e-7);
    if (Math.abs(spQueryEI) > 1e-9) {
      queryTotalEI += spQueryEI;
      queryDetails.push({
        memberId: sp.shortName,
        startNodeId: sp.nodeId,
        endNodeId: sp.nodeId,
        length: 0,
        iRel: 1,
        mAPolyLatex: `${sp.label} = ${fmtNum(rActual, 3)}`,
        mBPolyLatex: `r_Q / k = ${fmtNum(rQuery, 3)} / ${fmtNum(sp.stiffness, 1)}`,
        integralEI: spQueryEI,
        integralActual: cleanZero(spQueryEI / model.baseEI, 1e-10),
        segmentDetails: [],
      });
    }
  }
  for (const sp of retainedSemiRigidSprings) {
    let mActual = getSemiRigidMoment(primary0, sp);
    for (let i = 0; i < r; i++) {
      mActual += solvedX[i] * getSemiRigidMoment(unitResultsList[i], sp);
    }
    const mQuery = getSemiRigidMoment(primaryQuery, sp);
    const spQueryEI = cleanZero(((mActual * mQuery) / sp.stiffness) * model.baseEI, 1e-7);
    if (Math.abs(spQueryEI) > 1e-9) {
      queryTotalEI += spQueryEI;
      queryDetails.push({
        memberId: sp.shortName,
        startNodeId: sp.nodeId,
        endNodeId: sp.nodeId,
        length: 0,
        iRel: 1,
        mAPolyLatex: `${sp.label} = ${fmtNum(mActual, 3)}`,
        mBPolyLatex: `m_Q / k_\\theta = ${fmtNum(mQuery, 3)} / ${fmtNum(sp.stiffness, 1)}`,
        integralEI: spQueryEI,
        integralActual: cleanZero(spQueryEI / model.baseEI, 1e-10),
        segmentDetails: [],
      });
    }
  }
  queryTotalEI = cleanZero(queryTotalEI, 1e-7);

  const dsmDisp = dsmNodeDisplacements.get(queryNodeId) ?? { ux: 0, uy: 0, theta: 0 };
  const dsmCheckActual =
    queryDof === 'ux' ? dsmDisp.ux : queryDof === 'uy' ? dsmDisp.uy : -dsmDisp.theta;

  const memberFunctions: ForceEnergyMemberFunctions[] = dsmMembers.map((m, idx) => {
    if (m.isAxial) {
      const cutRedIdx = chosenReleases.findIndex(
        (rel) => rel.kind === 'member_axial' && rel.targetId === m.memberId
      );
      const miAxLatex = miPolysList.map((_, i) =>
        cutRedIdx === i ? '1' : formatPiecewiseLatex(niPolysList[i][idx], 3)
      );
      const n0Str = formatPiecewiseLatex(n0Polys[idx], 3);
      const finalNStr = formatPiecewiseLatex(m.axialPoly, 3);
      const symN =
        cutRedIdx >= 0
          ? `N = ${redundants[cutRedIdx].symbol}`
          : `N = ${buildSymbolicTotalMomentLatex(
              n0Polys[idx],
              niPolysList.map((list) => list[idx]),
              redundants
            )}`;
      return {
        memberId: m.memberId,
        startNodeId: m.startNodeId,
        endNodeId: m.endNodeId,
        length: m.length,
        iRel: m.iRel,
        aRel: m.aRel,
        isRigid: false,
        isAxial: true,
        m0Poly: n0Polys[idx],
        m0Latex: `N_0 = ${n0Str}`,
        miPolys: niPolysList.map((list) => list[idx]),
        miLatex: miAxLatex.map((s, i) => `n_{${i + 1}} = ${s}`),
        finalMPoly: m.axialPoly,
        finalMLatex: `N = ${finalNStr}`,
        symbolicTotalMLatex: symN,
        mQueryPoly: nQueryPolys[idx],
        mQueryLatex: `n_Q = ${formatPiecewiseLatex(nQueryPolys[idx], 3)}`,
      };
    }
    return {
      memberId: m.memberId,
      startNodeId: m.startNodeId,
      endNodeId: m.endNodeId,
      length: m.length,
      iRel: m.iRel,
      aRel: m.aRel,
      isRigid: m.isRigid,
      isAxial: false,
      m0Poly: m0Polys[idx],
      m0Latex: formatPiecewiseLatex(m0Polys[idx], 2),
      miPolys: miPolysList.map((list) => list[idx]),
      miLatex: miPolysList.map((list) => formatPiecewiseLatex(list[idx], 2)),
      finalMPoly: finalMPolys[idx],
      finalMLatex: formatPiecewiseLatex(finalMPolys[idx], 2),
      symbolicTotalMLatex: buildSymbolicTotalMomentLatex(
        m0Polys[idx],
        miPolysList.map((list) => list[idx]),
        redundants
      ),
      mQueryPoly: mQueryPolys[idx],
      mQueryLatex: formatPiecewiseLatex(mQueryPolys[idx], 2),
    };
  });

  const primaryStructureNote =
    r === 0
      ? axialRedundantNotes.length > 0
        ? `不計軸向變形（扣除 ${axialRedundantNotes.length} 個純軸向束制）後，本結構為彎曲靜定結構（r = 0），直接由靜力平衡即可求得全部彎矩函數 M(x)。`
        : '本結構本身即為靜定結構（靜不定度 r = 0），無須釋放任何贅力，直接由靜力平衡即可求得全部彎矩函數 M(x)。'
      : `${useCustom ? '依使用者自訂選取' : '自動選取'} ${r} 個彎曲贅力（${redundants
          .map((red) => `${red.symbol} = ${red.label}`)
          .join('、')}），釋放對應束制後形成穩定之靜定基本結構。`;

  const warnings: string[] = [];
  if (!model.ignoreAxialDeformation) {
    warnings.push('力法與能量法詳解依結構學考試標準僅計彎曲應變能（忽略軸向變形）；目前模型啟用了軸向變形，故與矩陣法數值可能略有微小差異。');
  }
  if (r > 4) {
    warnings.push(`目前彎曲靜不定度 r = ${r} 次較高，系統仍已完整求得解析柔度矩陣與贅力，實務或手算上建議搭配位移法檢核。`);
  }

  const primarySupportReactions: Record<string, { rx: number; ry: number; mz: number }> = {};
  for (const pn of primary0.nodes) {
    primarySupportReactions[pn.nodeId] = {
      rx: cleanZero(pn.rx, 1e-8),
      ry: cleanZero(pn.ry, 1e-8),
      mz: cleanZero(pn.mz, 1e-8),
    };
  }
  const unitSupportReactions: Array<Record<string, { rx: number; ry: number; mz: number }>> =
    unitResultsList.map((ur) => {
      const rec: Record<string, { rx: number; ry: number; mz: number }> = {};
      for (const un of ur.nodes) {
        rec[un.nodeId] = {
          rx: cleanZero(un.rx, 1e-8),
          ry: cleanZero(un.ry, 1e-8),
          mz: cleanZero(un.mz, 1e-8),
        };
      }
      return rec;
    });

  const primaryMemberEndMoments: Record<string, { mij: number; mji: number }> = {};
  const primaryAxialPolys: Record<string, PolySegment[]> = {};
  for (let mIdx = 0; mIdx < dsmMembers.length; mIdx++) {
    const m = dsmMembers[mIdx];
    primaryMemberEndMoments[m.memberId] = {
      mij: cleanZero(-primary0.members[mIdx].endForcesLocal[2], 1e-8),
      mji: cleanZero(-primary0.members[mIdx].endForcesLocal[5], 1e-8),
    };
    primaryAxialPolys[m.memberId] = n0Polys[mIdx];
  }

  const unitMemberEndMoments: Array<Record<string, { mij: number; mji: number }>> =
    chosenReleases.map((rel, i) => {
      const rec: Record<string, { mij: number; mji: number }> = {};
      for (let mIdx = 0; mIdx < dsmMembers.length; mIdx++) {
        const m = dsmMembers[mIdx];
        const mij =
          rel.kind === 'member_hinge_start' && rel.targetId === m.memberId
            ? -1
            : cleanZero(-unitMembersList[i][mIdx].endForcesLocal[2], 1e-8);
        const mji =
          rel.kind === 'member_hinge_end' && rel.targetId === m.memberId
            ? -1
            : cleanZero(-unitMembersList[i][mIdx].endForcesLocal[5], 1e-8);
        rec[m.memberId] = { mij, mji };
      }
      return rec;
    });

  const unitAxialPolys: Array<Record<string, PolySegment[]>> = chosenReleases.map((rel, i) => {
    const rec: Record<string, PolySegment[]> = {};
    for (let mIdx = 0; mIdx < dsmMembers.length; mIdx++) {
      const m = dsmMembers[mIdx];
      if (rel.kind === 'member_axial' && rel.targetId === m.memberId) {
        rec[m.memberId] = [{ x0: 0, x1: m.length, coeffs: [1] }];
      } else {
        rec[m.memberId] = niPolysList[i][mIdx];
      }
    }
    return rec;
  });

  return {
    applicable: true,
    warning: warnings.length > 0 ? warnings.join(' ') : undefined,
    isStaticallyDeterminate: r === 0,
    indeterminacy: r,
    axialRedundantNotes,
    redundants,
    availableRedundants,
    isCustomRedundants: useCustom,
    primaryStructureNote,
    memberFunctions,
    deltaMatrixEI,
    delta0VectorEI,
    delta0Details,
    deltaIJDetails,
    solvedX,
    strainEnergyEI,
    strainEnergyActual,
    query: {
      nodeId: queryNodeId,
      dof: queryDof,
      ...queryMeta,
      valueEI: queryTotalEI,
      valueActual: cleanZero(queryTotalEI / model.baseEI, 1e-10),
      dsmCheckActual: cleanZero(dsmCheckActual, 1e-10),
      memberDetails: queryDetails,
    },
    endMoments,
    primarySupportReactions,
    unitSupportReactions,
    primaryMemberEndMoments,
    unitMemberEndMoments,
    primaryAxialPolys,
    unitAxialPolys,
  };
}
