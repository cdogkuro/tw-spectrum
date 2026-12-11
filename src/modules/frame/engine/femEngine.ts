import type {
  FrameMember,
  FrameModel,
  FrameNode,
  MatrixStiffnessDerivation,
  MemberEndRelease,
  MemberLoad,
  MemberResult,
  MemberSamplePoint,
  NodeInternalJoint,
  NodeResult,
  PolySegment,
  StaticCheckSummary,
  SupportType,
} from '../types/frame';
import {
  cleanZero,
  computeNullspaceBasis,
  computeNullspaceWithFreeCols,
  evalPiecewise,
  evalPoly,
  matMul,
  matTranspose,
  matVecMul,
  solveLinearSystem,
  solveLinearSystemEquilibrated,
  trimPoly,
  zeros,
} from './matrixMath';
import { buildMemberFemDetail } from './femDetailBuilder';

export interface FemCoreOutput {
  nodes: NodeResult[];
  members: MemberResult[];
  staticCheck: StaticCheckSummary;
  matrixDerivation: MatrixStiffnessDerivation;
  globalDisplacements: number[];
}

export function getSupportRestraints(support: SupportType): [boolean, boolean, boolean] {
  switch (support) {
    case 'fixed':
    case 'fixed_y':
      return [true, true, true];
    case 'pin':
      return [true, true, false];
    case 'roller_x':
      return [false, true, false];
    case 'roller_y':
      return [true, false, false];
    case 'guided_x':
      return [false, true, true];
    case 'guided_y':
      return [true, false, true];
    case 'free':
    default:
      return [false, false, false];
  }
}

export function getActiveNodeSprings(
  node: FrameNode,
  restraints?: [boolean, boolean, boolean]
): [number, number, number] {
  const r = restraints ?? getSupportRestraints(node.support);
  const kx = !r[0] && (node.springKx ?? 0) > 0 ? Number(node.springKx) : 0;
  const ky = !r[1] && (node.springKy ?? 0) > 0 ? Number(node.springKy) : 0;
  const kt = !r[2] && (node.springKtheta ?? 0) > 0 ? Number(node.springKtheta) : 0;
  return [kx, ky, kt];
}

export function countSupportReactions(support: SupportType): number {
  const [rx, ry, mz] = getSupportRestraints(support);
  return (rx ? 1 : 0) + (ry ? 1 : 0) + (mz ? 1 : 0);
}

export function releaseHasMoment(rel: MemberEndRelease): boolean {
  return rel === 'hinge' || rel === 'roller';
}

export function releaseHasAxial(rel: MemberEndRelease): boolean {
  return rel === 'roller' || rel === 'slide_axial';
}

export function releaseHasShear(rel: MemberEndRelease): boolean {
  return rel === 'slide_shear';
}

export function releaseIsSemiRigid(rel: MemberEndRelease): boolean {
  return rel === 'semi_rigid';
}

export const DEFAULT_SEMI_RIGID_KTHETA = 10000;

export function getEffectiveSemiRigidKtheta(raw?: number): number {
  return raw !== undefined && Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_SEMI_RIGID_KTHETA;
}

export interface MemberFlexuralStiffnessParams {
  /** Fixity factor at start end i: 1 (rigid), 0 (hinged/roller), or 1 / (1 + 3EI/(kθi·L)) */
  pStart: number;
  /** Fixity factor at end j: 1 (rigid), 0 (hinged/roller), or 1 / (1 + 3EI/(kθj·L)) */
  pEnd: number;
  /** Dimensionless stiffness coefficients in M_ij = (EI/L)[sii*θi + sij*θj - (sii+sij)*ψ] + FEM* */
  sii: number;
  sij: number;
  sjj: number;
  /** Carry-over factor from start i to far end j (= sij / sii = pEnd / 2) */
  cofIJ: number;
  /** Carry-over factor from end j to far end i (= sij / sjj = pStart / 2) */
  cofJI: number;
  /** Whether either non-hinged end is semi-rigid */
  hasSemiRigid: boolean;
  /** Effective rotational spring stiffness at start (Infinity if rigid) */
  kStart: number;
  /** Effective rotational spring stiffness at end (Infinity if rigid) */
  kEnd: number;
}

/**
 * Exact semi-rigid beam-column flexural stiffness parameters (Monforton & Wu / Chen & Lui):
 *   p_i = 1 / (1 + 3EI / (k_{θ,i} L)),  p_j = 1 / (1 + 3EI / (k_{θ,j} L))
 *   D = 4 - p_i p_j
 *   s_ii = 12 p_i / D,  s_jj = 12 p_j / D,  s_ij = 6 p_i p_j / D
 *   COF_{ij} = p_j / 2, COF_{ji} = p_i / 2
 * Reduces identically to rigid (4, 2, 4; COF=1/2) when p=1 and hinged (3, 0, 0; COF=0) when p=0.
 */
export function computeMemberFlexuralParams(
  m: Pick<
    MemberResult,
    | 'EI'
    | 'length'
    | 'hingeStart'
    | 'hingeEnd'
    | 'releaseStart'
    | 'releaseEnd'
    | 'semiRigidKthetaStart'
    | 'semiRigidKthetaEnd'
    | 'isRigid'
    | 'isAxial'
  >,
  effHingeStart = m.hingeStart,
  effHingeEnd = m.hingeEnd
): MemberFlexuralStiffnessParams {
  const isShearRel = releaseHasShear(m.releaseStart) || releaseHasShear(m.releaseEnd);
  if (m.isAxial || (effHingeStart && effHingeEnd)) {
    return {
      pStart: 0,
      pEnd: 0,
      sii: 0,
      sij: 0,
      sjj: 0,
      cofIJ: 0,
      cofJI: 0,
      hasSemiRigid: false,
      kStart: 0,
      kEnd: 0,
    };
  }

  const semiStart = !effHingeStart && m.releaseStart === 'semi_rigid' && !m.isRigid;
  const semiEnd = !effHingeEnd && m.releaseEnd === 'semi_rigid' && !m.isRigid;
  const hasSemiRigid = semiStart || semiEnd;

  const kStart = effHingeStart
    ? 0
    : semiStart
      ? getEffectiveSemiRigidKtheta(m.semiRigidKthetaStart)
      : Infinity;
  const kEnd = effHingeEnd
    ? 0
    : semiEnd
      ? getEffectiveSemiRigidKtheta(m.semiRigidKthetaEnd)
      : Infinity;

  const pStart = effHingeStart
    ? 0
    : semiStart && m.length > 1e-9
      ? 1 / (1 + (3 * m.EI) / (kStart * m.length))
      : 1;
  const pEnd = effHingeEnd
    ? 0
    : semiEnd && m.length > 1e-9
      ? 1 / (1 + (3 * m.EI) / (kEnd * m.length))
      : 1;

  if (isShearRel) {
    if (effHingeStart || effHingeEnd) {
      return {
        pStart,
        pEnd,
        sii: 0,
        sij: 0,
        sjj: 0,
        cofIJ: 0,
        cofJI: 0,
        hasSemiRigid,
        kStart,
        kEnd,
      };
    }
    const flexFactor =
      1 +
      (semiStart && m.length > 1e-9 ? m.EI / (kStart * m.length) : 0) +
      (semiEnd && m.length > 1e-9 ? m.EI / (kEnd * m.length) : 0);
    const sEq = 1 / flexFactor;
    return {
      pStart,
      pEnd,
      sii: sEq,
      sij: -sEq,
      sjj: sEq,
      cofIJ: -1,
      cofJI: -1,
      hasSemiRigid,
      kStart,
      kEnd,
    };
  }

  const denom = 4 - pStart * pEnd;
  const sii = (12 * pStart) / denom;
  const sjj = (12 * pEnd) / denom;
  const sij = (6 * pStart * pEnd) / denom;
  const cofIJ = sii > 1e-12 ? sij / sii : 0;
  const cofJI = sjj > 1e-12 ? sij / sjj : 0;
  return { pStart, pEnd, sii, sij, sjj, cofIJ, cofJI, hasSemiRigid, kStart, kEnd };
}

export function getExplicitMemberRelease(
  m: FrameMember,
  end: 'start' | 'end'
): MemberEndRelease {
  if (end === 'start') {
    if (m.releaseStart) return m.releaseStart;
    return m.hingeStart ? 'hinge' : 'rigid';
  }
  if (m.releaseEnd) return m.releaseEnd;
  return m.hingeEnd ? 'hinge' : 'rigid';
}

export function getEffectiveInternalJoint(node: FrameNode): NodeInternalJoint {
  const [kx, ky, kt] = getActiveNodeSprings(node);
  if (node.support !== 'free' || kx > 0 || ky > 0 || kt > 0) {
    return 'rigid';
  }
  return node.internalJoint ?? 'rigid';
}

function upgradeReleaseWithHinge(rel: MemberEndRelease): MemberEndRelease {
  if (rel === 'rigid' || rel === 'semi_rigid') return 'hinge';
  if (rel === 'slide_axial') return 'roller';
  return rel;
}

/**
 * Resolve effective start/end internal releases for every member by combining
 * explicit member-end releases with node-level internalJoint settings.
 * For node-level roller/slide joints on multi-member nodes, keeps the first incident
 * member anchored translationally to the node so the nodal DOF stays well-conditioned
 * while releasing the remaining (k - 1) incident member ends.
 */
export function resolveMemberEndReleases(
  model: FrameModel,
  customHinges?: Map<string, { start: boolean; end: boolean }>,
  customReleases?: Map<string, { start: MemberEndRelease; end: MemberEndRelease }>
): Map<string, { start: MemberEndRelease; end: MemberEndRelease }> {
  const result = new Map<string, { start: MemberEndRelease; end: MemberEndRelease }>();

  for (const m of model.members) {
    const customRel = customReleases?.get(m.id);
    if (customRel) {
      result.set(m.id, { start: customRel.start, end: customRel.end });
      continue;
    }
    let start = getExplicitMemberRelease(m, 'start');
    let end = getExplicitMemberRelease(m, 'end');
    if (m.isAxial || m.tensionOnly) {
      start = upgradeReleaseWithHinge(start);
      end = upgradeReleaseWithHinge(end);
    }
    const customH = customHinges?.get(m.id);
    if (customH) {
      if (customH.start) start = upgradeReleaseWithHinge(start);
      if (customH.end) end = upgradeReleaseWithHinge(end);
    }
    result.set(m.id, { start, end });
  }

  // Apply node-level internalJoint settings (only free nodes without springs allow non-rigid internal joints)
  for (const node of model.nodes) {
    const joint: NodeInternalJoint = getEffectiveInternalJoint(node);
    if (joint === 'rigid') continue;

    const incident: Array<{ memberId: string; isStart: boolean }> = [];
    for (const m of model.members) {
      if (m.startNodeId === node.id) incident.push({ memberId: m.id, isStart: true });
      if (m.endNodeId === node.id) incident.push({ memberId: m.id, isStart: false });
    }
    if (incident.length === 0) continue;

    const setEnd = (item: { memberId: string; isStart: boolean }, rel: MemberEndRelease) => {
      const cur = result.get(item.memberId)!;
      if (item.isStart) cur.start = rel;
      else cur.end = rel;
    };
    const getEnd = (item: { memberId: string; isStart: boolean }): MemberEndRelease => {
      const cur = result.get(item.memberId)!;
      return item.isStart ? cur.start : cur.end;
    };

    if (joint === 'hinge') {
      for (const item of incident) {
        setEnd(item, upgradeReleaseWithHinge(getEnd(item)));
      }
    } else if (joint === 'roller') {
      if (incident.length === 1) {
        setEnd(incident[0], node.support === 'free' ? 'hinge' : 'roller');
      } else {
        // Anchor first member translationally (only hinge M=0), release N=0 & M=0 on remaining k-1 members
        setEnd(incident[0], upgradeReleaseWithHinge(getEnd(incident[0])));
        for (let i = 1; i < incident.length; i++) {
          setEnd(incident[i], 'roller');
        }
      }
    } else if (joint === 'slide_shear') {
      if (incident.length === 1) {
        if (node.support !== 'free') setEnd(incident[0], 'slide_shear');
      } else {
        for (let i = 1; i < incident.length; i++) {
          setEnd(incident[i], 'slide_shear');
        }
      }
    } else if (joint === 'slide_axial') {
      if (incident.length === 1) {
        if (node.support !== 'free') setEnd(incident[0], 'slide_axial');
      } else {
        for (let i = 1; i < incident.length; i++) {
          setEnd(incident[i], 'slide_axial');
        }
      }
    } else if (joint === 'semi_rigid') {
      // Anchor the first flexural (non-hinged) incident member to the nodal rotation DOF,
      // and attach remaining flexural incident member(s) via rotational spring k_theta.
      const flexIncident = incident.filter((item) => !releaseHasMoment(getEnd(item)));
      if (flexIncident.length >= 2) {
        for (let i = 1; i < flexIncident.length; i++) {
          if (getEnd(flexIncident[i]) === 'rigid') {
            setEnd(flexIncident[i], 'semi_rigid');
          }
        }
      }
    }
  }

  return result;
}

/**
 * Resolve effective rotational spring stiffnesses (k_theta > 0) for semi-rigid member ends,
 * combining explicit member-end semi-rigid releases with node-level semi-rigid internal joints.
 */
export function resolveMemberSemiRigidStiffnesses(
  model: FrameModel,
  resolvedReleases: Map<string, { start: MemberEndRelease; end: MemberEndRelease }>
): Map<string, { startK: number; endK: number }> {
  const kMap = new Map<string, { startK: number; endK: number }>();
  const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));

  for (const m of model.members) {
    const rel = resolvedReleases.get(m.id) ?? { start: 'rigid', end: 'rigid' };
    const startNode = nodeMap.get(m.startNodeId);
    const endNode = nodeMap.get(m.endNodeId);

    let startK = 0;
    if (rel.start === 'semi_rigid') {
      if (m.releaseStart === 'semi_rigid' && m.semiRigidKthetaStart && m.semiRigidKthetaStart > 0) {
        startK = m.semiRigidKthetaStart;
      } else if (startNode && getEffectiveInternalJoint(startNode) === 'semi_rigid') {
        startK = getEffectiveSemiRigidKtheta(startNode.internalJointKtheta);
      } else {
        startK = getEffectiveSemiRigidKtheta(m.semiRigidKthetaStart);
      }
    }

    let endK = 0;
    if (rel.end === 'semi_rigid') {
      if (m.releaseEnd === 'semi_rigid' && m.semiRigidKthetaEnd && m.semiRigidKthetaEnd > 0) {
        endK = m.semiRigidKthetaEnd;
      } else if (endNode && getEffectiveInternalJoint(endNode) === 'semi_rigid') {
        endK = getEffectiveSemiRigidKtheta(endNode.internalJointKtheta);
      } else {
        endK = getEffectiveSemiRigidKtheta(m.semiRigidKthetaEnd);
      }
    }

    kMap.set(m.id, { startK, endK });
  }

  return kMap;
}

/** Convert a member load to local axial (q_x) and local transverse (q_y) components */
export function projectMemberLoadToLocal(
  load: MemberLoad,
  cos: number,
  sin: number
): { qx1: number; qy1: number; qx2: number; qy2: number; m0: number } {
  if (load.type === 'moment' || load.type === 'uniform_moment') {
    // Model moment loads are CW positive; convert to internal FEM CCW positive
    return { qx1: 0, qy1: 0, qx2: 0, qy2: 0, m0: -load.w };
  }

  const isDist = load.type === 'udl' || load.type === 'linear';
  const projectScalar = (mag: number): { qx: number; qy: number } => {
    if (load.direction === 'global_y') {
      // Positive input = downward (-Y), per unit inclined member length L
      return { qx: -mag * sin, qy: -mag * cos };
    }
    if (load.direction === 'global_y_proj') {
      // Positive input = downward (-Y), per unit horizontal projection L_x = L * |cos|
      const scale = isDist ? Math.abs(cos) : 1;
      return { qx: -mag * scale * sin, qy: -mag * scale * cos };
    }
    if (load.direction === 'global_x') {
      // Positive input = rightward (+X), per unit inclined member length L
      return { qx: mag * cos, qy: -mag * sin };
    }
    if (load.direction === 'global_x_proj') {
      // Positive input = rightward (+X), per unit vertical projection L_y = L * |sin|
      const scale = isDist ? Math.abs(sin) : 1;
      return { qx: mag * scale * cos, qy: -mag * scale * sin };
    }
    // local_perp: positive = along local -y
    return { qx: 0, qy: -mag };
  };

  const p1 = projectScalar(load.w);
  const p2 = load.type === 'linear' ? projectScalar(load.w2 ?? 0) : p1;
  return { qx1: p1.qx, qy1: p1.qy, qx2: p2.qx, qy2: p2.qy, m0: 0 };
}

/** Resolve clamped start/end interval [a, b] along a member of length L for a UDL */
export function getUdlInterval(
  load: Pick<MemberLoad, 'a' | 'b'>,
  L: number
): { a: number; b: number; isPartial: boolean } {
  const safeL = Math.max(L, 0);
  const rawA = load.a !== undefined && Number.isFinite(load.a) ? load.a : 0;
  const rawB = load.b !== undefined && Number.isFinite(load.b) ? load.b : safeL;
  const a = Math.max(0, Math.min(safeL, rawA));
  const b = Math.max(a, Math.min(safeL, rawB));
  const isPartial = a > 1e-6 || b < safeL - 1e-6;
  return { a, b, isPartial };
}

/** Compute uncondensed fixed-end forces [Ni, Vi, Mi, Nj, Vj, Mj] in local coordinates (CCW+ moments) */
export function computeRawFixedEndForces(
  loads: MemberLoad[],
  L: number,
  cos: number,
  sin: number
): [number, number, number, number, number, number] {
  const fem: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];

  for (const load of loads) {
    const { qx1, qy1, qx2, qy2, m0 } = projectMemberLoadToLocal(load, cos, sin);

    if (load.type === 'udl') {
      const { a, b } = getUdlInterval(load, L);
      if (b - a <= 1e-9 || L <= 1e-9) continue;
      // Exact analytical integration of point-load FEM over x in [a, b], with u = x/L
      const ua = a / L;
      const ub = b / L;
      const I0 = ub - ua;
      const I1 = (ub * ub - ua * ua) / 2;
      const I2 = (ub * ub * ub - ua * ua * ua) / 3;
      const I3 = (ub * ub * ub * ub - ua * ua * ua * ua) / 4;
      const L2 = L * L;
      fem[0] += -qx1 * L * (I0 - I1);
      fem[3] += -qx1 * L * I1;
      fem[1] += -qy1 * L * (I0 - 3 * I2 + 2 * I3);
      fem[4] += -qy1 * L * (3 * I2 - 2 * I3);
      fem[2] += -qy1 * L2 * (I1 - 2 * I2 + I3);
      fem[5] += qy1 * L2 * (I2 - I3);
    } else if (load.type === 'linear') {
      const { a, b } = getUdlInterval(load, L);
      if (b - a <= 1e-9 || L <= 1e-9) continue;
      // Exact analytical integration of linear load q(u) = alpha + beta*u over u in [a/L, b/L]
      const ua = a / L;
      const ub = b / L;
      const du = ub - ua;
      const I0 = ub - ua;
      const I1 = (ub * ub - ua * ua) / 2;
      const I2 = (ub * ub * ub - ua * ua * ua) / 3;
      const I3 = (ub * ub * ub * ub - ua * ua * ua * ua) / 4;
      const I4 = (ub * ub * ub * ub * ub - ua * ua * ua * ua * ua) / 5;

      const bx = (qx2 - qx1) / du;
      const ax = qx1 - bx * ua;
      const Jx0 = ax * I0 + bx * I1;
      const Jx1 = ax * I1 + bx * I2;

      const by = (qy2 - qy1) / du;
      const ay = qy1 - by * ua;
      const Jy0 = ay * I0 + by * I1;
      const Jy1 = ay * I1 + by * I2;
      const Jy2 = ay * I2 + by * I3;
      const Jy3 = ay * I3 + by * I4;

      const L2 = L * L;
      fem[0] += -L * (Jx0 - Jx1);
      fem[3] += -L * Jx1;
      fem[1] += -L * (Jy0 - 3 * Jy2 + 2 * Jy3);
      fem[4] += -L * (3 * Jy2 - 2 * Jy3);
      fem[2] += -L2 * (Jy1 - 2 * Jy2 + Jy3);
      fem[5] += L2 * (Jy2 - Jy3);
    } else if (load.type === 'point') {
      const a = Math.max(0, Math.min(L, load.a ?? L / 2));
      const b = L - a;
      const L2 = L * L;
      const L3 = L2 * L;
      fem[0] += (-qx1 * b) / L;
      fem[3] += (-qx1 * a) / L;
      fem[1] += (-qy1 * b * b * (3 * a + b)) / L3;
      fem[4] += (-qy1 * a * a * (a + 3 * b)) / L3;
      fem[2] += (-qy1 * a * b * b) / L2;
      fem[5] += (qy1 * a * a * b) / L2;
    } else if (load.type === 'moment') {
      const a = Math.max(0, Math.min(L, load.a ?? L / 2));
      const b = L - a;
      const L2 = L * L;
      const L3 = L2 * L;
      fem[1] += (6 * m0 * a * b) / L3;
      fem[4] += (-6 * m0 * a * b) / L3;
      fem[2] += (m0 * b * (2 * a - b)) / L2;
      fem[5] += (m0 * a * (2 * b - a)) / L2;
    } else if (load.type === 'uniform_moment') {
      // Uniform distributed moment m0 (CCW+/m) along [a, b] in [0, L]:
      // Exact analytical integration of concentrated-moment FEM over x in [a, b]
      const { a, b } = getUdlInterval(load, L);
      if (b - a > 1e-8) {
        const L2 = L * L;
        const L3 = L2 * L;
        const I1 = b - a;
        const I2 = 0.5 * (b * b - a * a);
        const I3 = (b * b * b - a * a * a) / 3;
        const dV = (6 * m0 * (L * I2 - I3)) / L3;
        fem[1] += dV;
        fem[4] -= dV;
        fem[2] += (m0 * (4 * L * I2 - 3 * I3 - L2 * I1)) / L2;
        fem[5] += (m0 * (2 * L * I2 - 3 * I3)) / L2;
      }
    }
  }
  return fem;
}

export interface CondenseStep {
  dof: number;
  pivot: number;
  rowK: number[];
  fVal: number;
  /** Non-zero when this step condenses a semi-rigid rotational spring k_s in series with internal beam-end DOF */
  springK?: number;
}

/** Build local 6x6 beam-column stiffness matrix and apply static condensation for end releases & semi-rigid springs */
export function buildLocalStiffnessAndFem(
  EA: number,
  EI: number,
  L: number,
  rawFem: [number, number, number, number, number, number],
  releaseStart: MemberEndRelease,
  releaseEnd: MemberEndRelease,
  semiRigidStartK = 0,
  semiRigidEndK = 0
): {
  kLocal: number[][];
  femLocal: [number, number, number, number, number, number];
  condenseSteps: CondenseStep[];
} {
  const L2 = L * L;
  const L3 = L2 * L;
  const eaL = EA / L;
  const k12 = (12 * EI) / L3;
  const k6 = (6 * EI) / L2;
  const k4 = (4 * EI) / L;
  const k2 = (2 * EI) / L;

  let K: number[][] = [
    [eaL, 0, 0, -eaL, 0, 0],
    [0, k12, k6, 0, -k12, k6],
    [0, k6, k4, 0, -k6, k2],
    [-eaL, 0, 0, eaL, 0, 0],
    [0, -k12, -k6, 0, k12, -k6],
    [0, k6, k2, 0, -k6, k4],
  ];
  let f: number[] = [...rawFem];
  const condenseSteps: CondenseStep[] = [];

  const condenseDof = (r: number) => {
    const krr = K[r][r];
    if (Math.abs(krr) < 1e-12) return;
    condenseSteps.push({
      dof: r,
      pivot: krr,
      rowK: [...K[r]],
      fVal: f[r],
    });
    const nextK = zeros(6, 6);
    const nextF = new Array<number>(6).fill(0);
    for (let i = 0; i < 6; i++) {
      nextF[i] = i === r ? 0 : f[i] - (K[i][r] / krr) * f[r];
      for (let j = 0; j < 6; j++) {
        nextK[i][j] = i === r || j === r ? 0 : K[i][j] - (K[i][r] * K[r][j]) / krr;
      }
    }
    K = nextK;
    f = nextF;
  };

  /**
   * Exact static condensation of an end rotational spring k_s in series with internal beam-end DOF r:
   * K_rr * d_beam + sum_{j!=r} K_rj * d_j + f_r + k_s * (d_beam - d_node) = 0
   */
  const condenseSpringDof = (r: number, ks: number) => {
    const krr = K[r][r];
    if (Math.abs(krr) < 1e-12 || ks <= 0) return;
    const denom = krr + ks;
    condenseSteps.push({
      dof: r,
      pivot: denom,
      rowK: [...K[r]],
      fVal: f[r],
      springK: ks,
    });
    const nextK = zeros(6, 6);
    const nextF = new Array<number>(6).fill(0);
    for (let i = 0; i < 6; i++) {
      nextF[i] = i === r ? (ks / denom) * f[r] : f[i] - (K[i][r] / denom) * f[r];
      for (let j = 0; j < 6; j++) {
        if (i === r && j === r) {
          nextK[r][r] = (ks * krr) / denom;
        } else if (i === r) {
          nextK[r][j] = (ks * K[r][j]) / denom;
        } else if (j === r) {
          nextK[i][r] = (K[i][r] * ks) / denom;
        } else {
          nextK[i][j] = K[i][j] - (K[i][r] * K[r][j]) / denom;
        }
      }
    }
    K = nextK;
    f = nextF;
  };

  if (releaseHasAxial(releaseStart)) condenseDof(0);
  if (releaseHasShear(releaseStart)) condenseDof(1);
  if (releaseHasMoment(releaseStart)) condenseDof(2);
  else if (releaseIsSemiRigid(releaseStart) && semiRigidStartK > 0) {
    condenseSpringDof(2, semiRigidStartK);
  }
  if (releaseHasAxial(releaseEnd)) condenseDof(3);
  if (releaseHasShear(releaseEnd)) condenseDof(4);
  if (releaseHasMoment(releaseEnd)) condenseDof(5);
  else if (releaseIsSemiRigid(releaseEnd) && semiRigidEndK > 0) {
    condenseSpringDof(5, semiRigidEndK);
  }

  return {
    kLocal: K,
    femLocal: [f[0], f[1], f[2], f[3], f[4], f[5]],
    condenseSteps,
  };
}

export function buildTransformationMatrix(cos: number, sin: number): number[][] {
  return [
    [cos, sin, 0, 0, 0, 0],
    [-sin, cos, 0, 0, 0, 0],
    [0, 0, 1, 0, 0, 0],
    [0, 0, 0, cos, sin, 0],
    [0, 0, 0, -sin, cos, 0],
    [0, 0, 0, 0, 0, 1],
  ];
}

/**
 * Construct exact piecewise polynomials N(x), V(x), M(x) along member x in [0, L]
 * given local start end forces [Ni, Vi, Mi] and member loads.
 * Sign conventions:
 * - Axial N(x): tension positive -> N(0) = -Ni
 * - Shear V(x): beam standard -> V(0) = +Vi
 * - Moment M(x): sagging positive (tension on local -y fiber) -> M(0) = -Mi, dM/dx = V(x)
 */
export function buildMemberInternalPolys(
  endForcesLocal: [number, number, number, number, number, number],
  loads: MemberLoad[],
  L: number,
  cos: number,
  sin: number
): {
  axialPoly: PolySegment[];
  shearPoly: PolySegment[];
  momentPoly: PolySegment[];
} {
  const [Ni, Vi, Mi] = endForcesLocal;
  const breakSet = new Set<number>([0, Number(L.toFixed(8))]);
  for (const ld of loads) {
    if (ld.type === 'point' || ld.type === 'moment') {
      const a = Math.max(0, Math.min(L, ld.a ?? L / 2));
      breakSet.add(Number(a.toFixed(8)));
    } else if (ld.type === 'udl' || ld.type === 'linear' || ld.type === 'uniform_moment') {
      const { a, b } = getUdlInterval(ld, L);
      breakSet.add(Number(a.toFixed(8)));
      breakSet.add(Number(b.toFixed(8)));
    }
  }
  const breaks = Array.from(breakSet).sort((a, b) => a - b);

  const axialPoly: PolySegment[] = [];
  const shearPoly: PolySegment[] = [];
  const momentPoly: PolySegment[] = [];

  for (let i = 0; i < breaks.length - 1; i++) {
    const x0 = breaks[i];
    const x1 = breaks[i + 1];
    if (x1 - x0 <= 1e-8) continue;

    // Base polynomials from start end-forces
    const nC = [-Ni, 0, 0];
    const vC = [Vi, 0, 0];
    const mC = [-Mi, Vi, 0, 0];

    // Add contributions from UDL ([a, b]), linear ([a, b]), uniform_moment ([a, b]), point loads, and concentrated moments
    for (const ld of loads) {
      if (ld.type === 'udl') {
        const { a, b } = getUdlInterval(ld, L);
        if (b - a <= 1e-8) continue;
        const { qx1, qy1 } = projectMemberLoadToLocal(ld, cos, sin);
        if (x0 >= a - 1e-8 && x1 <= b + 1e-8) {
          // Inside loaded interval [a, b]:
          // dN = -qx1*(x - a), dV = +qy1*(x - a), dM = +0.5*qy1*(x - a)^2
          nC[0] += qx1 * a;
          nC[1] -= qx1;
          vC[0] -= qy1 * a;
          vC[1] += qy1;
          mC[0] += 0.5 * qy1 * a * a;
          mC[1] -= qy1 * a;
          mC[2] += 0.5 * qy1;
        } else if (x0 >= b - 1e-8) {
          // Past end of loaded interval (x >= b): resultant acts at (a + b)/2
          const len = b - a;
          nC[0] -= qx1 * len;
          vC[0] += qy1 * len;
          mC[0] -= 0.5 * qy1 * (b * b - a * a);
          mC[1] += qy1 * len;
        }
      } else if (ld.type === 'linear') {
        const { a, b } = getUdlInterval(ld, L);
        const d = b - a;
        if (d <= 1e-8) continue;
        const { qx1, qy1, qx2, qy2 } = projectMemberLoadToLocal(ld, cos, sin);
        const sx = (qx2 - qx1) / d;
        const sy = (qy2 - qy1) / d;
        if (x0 >= a - 1e-8 && x1 <= b + 1e-8) {
          // Inside [a, b], xi = x - a:
          // dN = -qx1*xi - 0.5*sx*xi^2
          // dV = +qy1*xi + 0.5*sy*xi^2
          // dM = +0.5*qy1*xi^2 + (1/6)*sy*xi^3
          nC[0] += qx1 * a - 0.5 * sx * a * a;
          nC[1] += -qx1 + sx * a;
          nC[2] += -0.5 * sx;
          vC[0] += -qy1 * a + 0.5 * sy * a * a;
          vC[1] += qy1 - sy * a;
          vC[2] += 0.5 * sy;
          mC[0] += 0.5 * qy1 * a * a - (sy / 6) * a * a * a;
          mC[1] += -qy1 * a + 0.5 * sy * a * a;
          mC[2] += 0.5 * qy1 - 0.5 * sy * a;
          mC[3] += sy / 6;
        } else if (x0 >= b - 1e-8) {
          // Past b: uniform q1*d at (a+b)/2 + triangular 0.5*(q2-q1)*d at (a+2b)/3
          const rx = 0.5 * (qx1 + qx2) * d;
          const ry = 0.5 * (qy1 + qy2) * d;
          const ryXbar =
            qy1 * d * 0.5 * (a + b) + 0.5 * (qy2 - qy1) * d * ((a + 2 * b) / 3);
          nC[0] -= rx;
          vC[0] += ry;
          mC[0] -= ryXbar;
          mC[1] += ry;
        }
      } else if (ld.type === 'uniform_moment') {
        const { a, b } = getUdlInterval(ld, L);
        if (b - a <= 1e-8) continue;
        const { m0 } = projectMemberLoadToLocal(ld, cos, sin);
        if (x0 >= a - 1e-8 && x1 <= b + 1e-8) {
          // Inside [a, b]: dM/dx += -m0 => dM = -m0*(x - a)
          mC[0] += m0 * a;
          mC[1] -= m0;
        } else if (x0 >= b - 1e-8) {
          // Past b: cumulative moment jump -m0*(b - a)
          mC[0] -= m0 * (b - a);
        }
      } else if (ld.type === 'point') {
        const a = Math.max(0, Math.min(L, ld.a ?? L / 2));
        if (a <= x0 + 1e-8) {
          const { qx1: Px, qy1: Py } = projectMemberLoadToLocal(ld, cos, sin);
          // For x > a: N jumps by -Px, V jumps by +Py, M adds Py * (x - a)
          nC[0] -= Px;
          vC[0] += Py;
          mC[0] -= Py * a;
          mC[1] += Py;
        }
      } else if (ld.type === 'moment') {
        const a = Math.max(0, Math.min(L, ld.a ?? L / 2));
        if (a <= x0 + 1e-8) {
          // Model moment ld.w is CW+ (internal CCW m0 = -ld.w), so M(a+) - M(a-) = -m0 = +ld.w
          mC[0] += ld.w;
        }
      }
    }

    axialPoly.push({ x0, x1, coeffs: trimPoly(nC) });
    shearPoly.push({ x0, x1, coeffs: trimPoly(vC) });
    momentPoly.push({ x0, x1, coeffs: trimPoly(mC) });
  }

  return { axialPoly, shearPoly, momentPoly };
}

/**
 * Analytically integrate a piecewise polynomial f(x) divided by a constant stiffness
 * (e.g., EI or EA) over consecutive segments [x0, x1], enforcing continuity starting
 * from F(0) = y0. Preserves double precision for high-stiffness members.
 */
function integratePiecewiseContinuous(
  segs: PolySegment[],
  divisor: number,
  y0: number
): PolySegment[] {
  const out: PolySegment[] = [];
  let runningY = y0;
  for (const seg of segs) {
    const anti: number[] = [0];
    for (let k = 0; k < seg.coeffs.length; k++) {
      anti.push(seg.coeffs[k] / (divisor * (k + 1)));
    }
    const valAtX0 = evalPoly(anti, seg.x0);
    anti[0] = runningY - valAtX0;
    while (anti.length > 1 && Math.abs(anti[anti.length - 1]) < 1e-18) {
      anti.pop();
    }
    out.push({ x0: seg.x0, x1: seg.x1, coeffs: anti });
    runningY = evalPoly(anti, seg.x1);
  }
  return out;
}

/**
 * Analyze axial inextensibility constraints C_axial * u = 0 for a 2D plane frame.
 * By Rank-Nullity:
 * - swayModeCount = 2*j - rank(C_axial)
 * - axialIndeterminacy = (m + R_trans) - rank(C_axial) (purely axial over-restraints that do zero bending work when EA -> infinity)
 */
export function analyzeAxialKinematics(
  model: FrameModel,
  resolvedReleases?: Map<string, { start: MemberEndRelease; end: MemberEndRelease }>,
  inactiveMemberIds?: Set<string>
): {
  swayModeCount: number;
  axialIndeterminacy: number;
  rank: number;
} {
  const relMap = resolvedReleases ?? resolveMemberEndReleases(model);
  const nodeIdx = new Map<string, number>();
  model.nodes.forEach((n, idx) => nodeIdx.set(n.id, idx));
  const numCols = model.nodes.length * 2;
  const rigidRows: number[][] = [];
  const springRows: number[][] = [];

  // Support translational restraints (rigid vs elastic springs)
  model.nodes.forEach((node, idx) => {
    const rSupport = getSupportRestraints(node.support);
    const [rx, ry] = rSupport;
    const [kx, ky] = getActiveNodeSprings(node, rSupport);
    if (rx) {
      const r = new Array<number>(numCols).fill(0);
      r[idx * 2] = 1;
      rigidRows.push(r);
    } else if (kx > 0) {
      const r = new Array<number>(numCols).fill(0);
      r[idx * 2] = 1;
      springRows.push(r);
    }
    if (ry) {
      const r = new Array<number>(numCols).fill(0);
      r[idx * 2 + 1] = 1;
      rigidRows.push(r);
    } else if (ky > 0) {
      const r = new Array<number>(numCols).fill(0);
      r[idx * 2 + 1] = 1;
      springRows.push(r);
    }
  });

  // Member axial inextensibility: (uxj - uxi)*cos + (uyj - uyi)*sin = 0
  // Skip members with axial release, axial-force/tension-only members, or inactive slack members!
  for (const m of model.members) {
    if (m.isAxial || m.tensionOnly || inactiveMemberIds?.has(m.id)) continue;
    const rel = relMap.get(m.id);
    if (rel && (releaseHasAxial(rel.start) || releaseHasAxial(rel.end))) {
      continue;
    }
    const ni = nodeIdx.get(m.startNodeId);
    const nj = nodeIdx.get(m.endNodeId);
    if (ni === undefined || nj === undefined) continue;
    const dx = model.nodes[nj].x - model.nodes[ni].x;
    const dy = model.nodes[nj].y - model.nodes[ni].y;
    const L = Math.hypot(dx, dy);
    if (L < 1e-9) continue;
    const c = dx / L;
    const s = dy / L;
    const r = new Array<number>(numCols).fill(0);
    r[ni * 2] = -c;
    r[ni * 2 + 1] = -s;
    r[nj * 2] = c;
    r[nj * 2 + 1] = s;
    rigidRows.push(r);
  }

  // Sway modes depend ONLY on rigid restraints (elastic springs permit sway!)
  const swayModeCount = computeNullspaceBasis(rigidRows, numCols).length;
  const allRows = springRows.length > 0 ? [...rigidRows, ...springRows] : rigidRows;
  const allNullCount =
    springRows.length > 0 ? computeNullspaceBasis(allRows, numCols).length : swayModeCount;
  const rank = numCols - allNullCount;
  const axialIndeterminacy = Math.max(0, allRows.length - rank);
  return { swayModeCount, axialIndeterminacy, rank };
}

export function countInextensibleSwayModes(model: FrameModel): number {
  return analyzeAxialKinematics(model).swayModeCount;
}

/**
 * Solve 2D plane frame using Direct Stiffness Method.
 * Can optionally override support restraints or member releases (used by Force Method primary structures).
 */
export function solveFrameDSM(
  model: FrameModel,
  overrides?: {
    customRestraints?: Map<string, [boolean, boolean, boolean]>;
    customHinges?: Map<string, { start: boolean; end: boolean }>;
    customReleases?: Map<string, { start: MemberEndRelease; end: MemberEndRelease }>;
    overrideNodalLoads?: Array<{ nodeId: string; fx: number; fy: number; mz: number }>;
    overrideMemberLoads?: MemberLoad[];
    ignoreSprings?: boolean;
    inactiveMemberIds?: Set<string>;
  }
): FemCoreOutput {
  if (model.nodes.length < 2) {
    throw new Error('結構至少需要 2 個節點。');
  }
  if (model.members.length < 1) {
    throw new Error('結構至少需要 1 根桿件。');
  }

  const nodeMap = new Map<string, { node: FrameNode; idx: number }>();
  model.nodes.forEach((n, idx) => nodeMap.set(n.id, { node: n, idx }));

  const nNodes = model.nodes.length;
  const nDof = nNodes * 3;
  const Kglobal = zeros(nDof, nDof);
  const memberEquivGlobal = new Array<number>(nDof).fill(0);
  const directNodalGlobal = new Array<number>(nDof).fill(0);

  const activeNodalLoads = overrides?.overrideNodalLoads ?? model.nodalLoads;
  const activeMemberLoads = overrides?.overrideMemberLoads ?? model.memberLoads;

  for (const nl of activeNodalLoads) {
    const entry = nodeMap.get(nl.nodeId);
    if (!entry) continue;
    const base = entry.idx * 3;
    directNodalGlobal[base] += nl.fx;
    directNodalGlobal[base + 1] += nl.fy;
    // Model nodal moment nl.mz is CW positive; internal global theta DOF is CCW positive
    directNodalGlobal[base + 2] += -nl.mz;
  }

  const inactiveSet = overrides?.inactiveMemberIds;
  const modelHasRigidMember = model.members.some(
    (m) => m.isRigid && !m.isAxial && !m.tensionOnly && !inactiveSet?.has(m.id)
  );
  // When ignoring axial deformation, use large EA (~1e8*baseEI with equilibrated KKT) so axial strain is <1e-10
  // while keeping float64 roundoff in K*D well below 1e-6.
  const effectiveBaseEA = model.ignoreAxialDeformation
    ? modelHasRigidMember
      ? overrides
        ? Math.max(model.baseEI * 1e8, 1e12)
        : Math.max(model.baseEI * 2e9, 2e13)
      : Math.max(model.baseEI * 1e6, 1e10)
    : Math.max(model.baseEA, 1);

  interface MemberAssemblyInfo {
    member: FrameMember;
    iIdx: number;
    jIdx: number;
    L: number;
    angleRad: number;
    cos: number;
    sin: number;
    isRigid: boolean;
    isAxial: boolean;
    isTensionOnly: boolean;
    isSlack: boolean;
    EI: number;
    EA: number;
    hingeStart: boolean;
    hingeEnd: boolean;
    releaseStart: MemberEndRelease;
    releaseEnd: MemberEndRelease;
    semiRigidKthetaStart: number;
    semiRigidKthetaEnd: number;
    condenseSteps: CondenseStep[];
    T: number[][];
    kLocal: number[][];
    kGlobal: number[][];
    femLocal: [number, number, number, number, number, number];
    loads: MemberLoad[];
    dofs: number[];
    rigidConstraintStartIdx: number;
    rigidConstraintRowsLocal: number[][];
    rigidComplianceLocal: number[][];
  }

  const resolvedReleases = resolveMemberEndReleases(
    model,
    overrides?.customHinges,
    overrides?.customReleases
  );
  const resolvedSemiRigidK = resolveMemberSemiRigidStiffnesses(model, resolvedReleases);
  const assembledMembers: MemberAssemblyInfo[] = [];
  let totalRigidConstraints = 0;

  for (const m of model.members) {
    const startEntry = nodeMap.get(m.startNodeId);
    const endEntry = nodeMap.get(m.endNodeId);
    if (!startEntry || !endEntry) {
      throw new Error(`桿件 ${m.id} 參照了不存在的節點（${m.startNodeId} 或 ${m.endNodeId}）。`);
    }
    const dx = endEntry.node.x - startEntry.node.x;
    const dy = endEntry.node.y - startEntry.node.y;
    const L = Math.hypot(dx, dy);
    if (L < 1e-6) {
      throw new Error(`桿件 ${m.id} 長度為 0，請檢查節點座標。`);
    }
    const cos = dx / L;
    const sin = dy / L;
    const angleRad = Math.atan2(dy, dx);
    const isTensionOnly = Boolean(m.tensionOnly);
    const isAxial = Boolean(m.isAxial) || isTensionOnly;
    const isRigid = !isAxial && Boolean(m.isRigid);
    const isSlack = Boolean(inactiveSet?.has(m.id));
    const iRelSafe = Math.max(1e-6, m.iRel || 1);
    const aRelSafe = Math.max(1e-6, m.aRel || 1);
    const EI = Math.max(1e-6, model.baseEI * iRelSafe);
    // Axial-force / tension-only members ALWAYS consider finite axial deformation EA = baseEA * aRel even if model.ignoreAxialDeformation is true!
    const EA = isAxial
      ? Math.max(1e-6, Math.max(model.baseEA, 1) * aRelSafe)
      : Math.max(1e-6, effectiveBaseEA * (model.ignoreAxialDeformation ? 1 : aRelSafe));

    const rel = resolvedReleases.get(m.id) ?? { start: 'rigid' as MemberEndRelease, end: 'rigid' as MemberEndRelease };
    const srK = resolvedSemiRigidK.get(m.id) ?? { startK: 0, endK: 0 };
    const releaseStart = rel.start;
    const releaseEnd = rel.end;
    const semiRigidKthetaStart = isAxial ? 0 : srK.startK;
    const semiRigidKthetaEnd = isAxial ? 0 : srK.endK;
    const hingeStart = releaseHasMoment(releaseStart);
    const hingeEnd = releaseHasMoment(releaseEnd);
    const isShearReleased = releaseHasShear(releaseStart) || releaseHasShear(releaseEnd);

    const rawLoads = activeMemberLoads.filter((ld) => ld.memberId === m.id);
    if (isAxial && rawLoads.length > 0) {
      throw new Error(
        `桿件 ${m.id} 為${isTensionOnly ? '只受拉桿件' : '軸力桿'}（二力桿），無法施加桿件載重，請移除該桿件的桿件載重或改施加於節點外力。`
      );
    }
    const loads = isSlack ? [] : rawLoads;
    const rawFem = computeRawFixedEndForces(loads, L, cos, sin);

    // Build exact local stiffness & fixed-end forces with end releases and semi-rigid rotational springs
    const fullCond = buildLocalStiffnessAndFem(
      EA,
      EI,
      L,
      rawFem,
      releaseStart,
      releaseEnd,
      semiRigidKthetaStart,
      semiRigidKthetaEnd
    );
    let femLocal: [number, number, number, number, number, number] = isSlack
      ? [0, 0, 0, 0, 0, 0]
      : fullCond.femLocal;

    let kLocal = isSlack ? zeros(6, 6) : fullCond.kLocal;
    let condenseSteps = isSlack ? [] : fullCond.condenseSteps;
    let rigidConstraintRowsLocal: number[][] = [];
    let rigidComplianceLocal: number[][] = [];
    const rigidConstraintStartIdx = totalRigidConstraints;

    if (isSlack) {
      // Inactive slack tension-only member: contributes zero stiffness and zero force
      femLocal = [0, 0, 0, 0, 0, 0];
      kLocal = zeros(6, 6);
      condenseSteps = [];
    } else if (isAxial) {
      // Pure two-force axial bar: only axial stiffness EA/L (zero flexural stiffness)
      const axialOnly = buildLocalStiffnessAndFem(
        EA,
        0,
        L,
        [0, 0, 0, 0, 0, 0],
        releaseStart,
        releaseEnd
      );
      kLocal = axialOnly.kLocal;
      condenseSteps = axialOnly.condenseSteps;
    } else if (isRigid) {
      // Assemble only axial stiffness into Kglobal; enforce EI = infinity via exact Lagrange multipliers
      const axialOnly = buildLocalStiffnessAndFem(
        EA,
        0,
        L,
        [0, 0, 0, 0, 0, 0],
        releaseStart,
        releaseEnd
      );
      kLocal = axialOnly.kLocal;
      condenseSteps = axialOnly.condenseSteps;

      if (!isShearReleased && !hingeStart && !hingeEnd) {
        rigidConstraintRowsLocal = [
          [0, 1 / L, 1, 0, -1 / L, 0],
          [0, 1 / L, 0, 0, -1 / L, 1],
        ];
        const fScale = L / (6 * EI);
        rigidComplianceLocal = [
          [2 * fScale, -fScale],
          [-fScale, 2 * fScale],
        ];
      } else if (!isShearReleased && hingeStart && !hingeEnd) {
        rigidConstraintRowsLocal = [[0, 1 / L, 0, 0, -1 / L, 1]];
        rigidComplianceLocal = [[L / (3 * EI)]];
      } else if (!isShearReleased && !hingeStart && hingeEnd) {
        rigidConstraintRowsLocal = [[0, 1 / L, 1, 0, -1 / L, 0]];
        rigidComplianceLocal = [[L / (3 * EI)]];
      } else if (isShearReleased && !hingeStart && !hingeEnd) {
        rigidConstraintRowsLocal = [[0, 0, 1, 0, 0, -1]];
        rigidComplianceLocal = [[L / EI]];
      }
      totalRigidConstraints += rigidConstraintRowsLocal.length;
    }

    const T = buildTransformationMatrix(cos, sin);
    const Tt = matTranspose(T);
    const kGlobal = isSlack ? zeros(6, 6) : matMul(matMul(Tt, kLocal), T);
    const femGlobal = isSlack ? [0, 0, 0, 0, 0, 0] : matVecMul(Tt, femLocal);

    const dofs = [
      startEntry.idx * 3,
      startEntry.idx * 3 + 1,
      startEntry.idx * 3 + 2,
      endEntry.idx * 3,
      endEntry.idx * 3 + 1,
      endEntry.idx * 3 + 2,
    ];

    if (!isSlack) {
      for (let a = 0; a < 6; a++) {
        // Equivalent nodal load = -FEM_global
        memberEquivGlobal[dofs[a]] -= femGlobal[a];
        for (let b = 0; b < 6; b++) {
          Kglobal[dofs[a]][dofs[b]] += kGlobal[a][b];
        }
      }
    }

    assembledMembers.push({
      member: m,
      iIdx: startEntry.idx,
      jIdx: endEntry.idx,
      L,
      angleRad,
      cos,
      sin,
      isRigid,
      isAxial,
      isTensionOnly,
      isSlack,
      EI,
      EA,
      hingeStart,
      hingeEnd,
      releaseStart,
      releaseEnd,
      semiRigidKthetaStart,
      semiRigidKthetaEnd,
      condenseSteps,
      T,
      kLocal,
      kGlobal,
      femLocal,
      loads,
      dofs,
      rigidConstraintStartIdx,
      rigidConstraintRowsLocal,
      rigidComplianceLocal,
    });
  }

  // Assemble global rigid-member flexural constraint matrix Cfull (totalRigidConstraints x nDof)
  // and reference asymptotic flexibility block Ffull (used only when rigid members form an over-constrained loop)
  const Cfull = zeros(totalRigidConstraints, nDof);
  const Ffull = zeros(totalRigidConstraints, totalRigidConstraints);
  const dofHasRigidConstraint = new Array<boolean>(nDof).fill(false);

  if (totalRigidConstraints > 0) {
    for (const am of assembledMembers) {
      const mCount = am.rigidConstraintRowsLocal.length;
      if (mCount === 0) continue;
      const Tt = matTranspose(am.T);
      for (let r = 0; r < mCount; r++) {
        const pRow = am.rigidConstraintStartIdx + r;
        const cGlob6 = matVecMul(Tt, am.rigidConstraintRowsLocal[r]);
        for (let a = 0; a < 6; a++) {
          if (Math.abs(cGlob6[a]) > 1e-12) {
            Cfull[pRow][am.dofs[a]] += cGlob6[a];
            dofHasRigidConstraint[am.dofs[a]] = true;
          }
        }
        for (let c = 0; c < mCount; c++) {
          Ffull[pRow][am.rigidConstraintStartIdx + c] = am.rigidComplianceLocal[r][c];
        }
      }
    }
  }

  // Assemble nodal elastic springs onto Kglobal diagonal (unless ignored for determinate primary structures)
  const nodeSpringsMap = new Map<string, [number, number, number]>();
  model.nodes.forEach((node, idx) => {
    const restraints = overrides?.customRestraints?.get(node.id) ?? getSupportRestraints(node.support);
    const springs: [number, number, number] = overrides?.ignoreSprings
      ? [0, 0, 0]
      : getActiveNodeSprings(node, restraints);
    nodeSpringsMap.set(node.id, springs);
    if (springs[0] > 0) Kglobal[idx * 3][idx * 3] += springs[0];
    if (springs[1] > 0) Kglobal[idx * 3 + 1][idx * 3 + 1] += springs[1];
    if (springs[2] > 0) Kglobal[idx * 3 + 2][idx * 3 + 2] += springs[2];
  });

  // Partition free vs restrained DOFs
  const dofLabels: string[] = [];
  const freeDofIndices: number[] = [];
  const restrainedDofIndices: number[] = [];

  model.nodes.forEach((node, idx) => {
    const restraints = overrides?.customRestraints?.get(node.id) ?? getSupportRestraints(node.support);
    const labels = [`u_{${node.id}}`, `v_{${node.id}}`, `\\theta_{${node.id}}`];
    for (let k = 0; k < 3; k++) {
      const globalIdx = idx * 3 + k;
      dofLabels.push(labels[k]);
      // Restrain completely disconnected zero-stiffness dummy DOFs (excluding DOFs coupled via rigid constraints!)
      const isZeroStiffnessDummy =
        !restraints[k] &&
        !dofHasRigidConstraint[globalIdx] &&
        Math.abs(Kglobal[globalIdx][globalIdx]) < 1e-12 &&
        Math.abs(directNodalGlobal[globalIdx] + memberEquivGlobal[globalIdx]) < 1e-9;

      if (restraints[k] || isZeroStiffnessDummy) {
        restrainedDofIndices.push(globalIdx);
      } else {
        freeDofIndices.push(globalIdx);
      }
    }
  });

  const nFree = freeDofIndices.length;
  const Kff = zeros(nFree, nFree);
  const Pf = new Array<number>(nFree).fill(0);

  for (let i = 0; i < nFree; i++) {
    const gi = freeDofIndices[i];
    Pf[i] = directNodalGlobal[gi] + memberEquivGlobal[gi];
    for (let j = 0; j < nFree; j++) {
      Kff[i][j] = Kglobal[gi][freeDofIndices[j]];
    }
  }

  let Df: number[] | null = null;
  const tildeLambda = new Array<number>(totalRigidConstraints).fill(0);

  if (totalRigidConstraints === 0) {
    Df = solveLinearSystem(Kff, Pf);
  } else {
    const sLambda = Math.max(model.baseEI, 1);
    const nKkt = nFree + totalRigidConstraints;
    const solveKkt = (eps: number): number[] | null => {
      const M = zeros(nKkt, nKkt);
      const rhs = new Array<number>(nKkt).fill(0);
      for (let i = 0; i < nFree; i++) {
        rhs[i] = Pf[i];
        for (let j = 0; j < nFree; j++) {
          M[i][j] = Kff[i][j];
        }
      }
      for (let p = 0; p < totalRigidConstraints; p++) {
        for (let i = 0; i < nFree; i++) {
          const val = sLambda * Cfull[p][freeDofIndices[i]];
          M[i][nFree + p] = val;
          M[nFree + p][i] = val;
        }
        if (eps > 0) {
          for (let q = 0; q < totalRigidConstraints; q++) {
            M[nFree + p][nFree + q] = -eps * sLambda * sLambda * Ffull[p][q];
          }
        }
      }
      return solveLinearSystemEquilibrated(M, rhs);
    };

    // Check whether rigid flexural constraints are redundant modulo axial inextensibility when EA = infinity
    let useInextensibleAsymptotic = false;
    if (model.ignoreAxialDeformation) {
      const freePosMap = new Map<number, number>();
      freeDofIndices.forEach((gi, pos) => freePosMap.set(gi, pos));
      const CaxFree: number[][] = [];
      for (const am of assembledMembers) {
        if (am.isSlack || am.isAxial || releaseHasAxial(am.releaseStart) || releaseHasAxial(am.releaseEnd)) continue;
        const axGlob6 = matVecMul(matTranspose(am.T), [-1 / am.L, 0, 0, 1 / am.L, 0, 0]);
        const row = new Array<number>(nFree).fill(0);
        let nonZero = false;
        for (let a = 0; a < 6; a++) {
          const fPos = freePosMap.get(am.dofs[a]);
          if (fPos !== undefined && Math.abs(axGlob6[a]) > 1e-12) {
            row[fPos] += axGlob6[a];
            nonZero = true;
          }
        }
        if (nonZero) CaxFree.push(row);
      }
      const CflexFree = Cfull.map((r) => freeDofIndices.map((gi) => r[gi]));
      const rankAx = computeNullspaceWithFreeCols(CaxFree, nFree, 1e-8).pivotCols.length;
      const rankBoth = computeNullspaceWithFreeCols(
        [...CaxFree, ...CflexFree],
        nFree,
        1e-8
      ).pivotCols.length;
      if (rankBoth < rankAx + totalRigidConstraints) {
        useInextensibleAsymptotic = true;
      }
    }

    let z: number[] | null = null;
    if (useInextensibleAsymptotic) {
      // 3-point quadratic Richardson extrapolation keeping EI_col << EI_rigid (~1e3*EI_0) << EA (~1e10*EI_0)
      const z0 = solveKkt(4e-3);
      const z1 = solveKkt(2e-3);
      const z2 = solveKkt(1e-3);
      if (z0 && z1 && z2) {
        z = z2.map((v2, idx) => (8 * v2 - 6 * z1[idx] + z0[idx]) / 3);
      }
    } else {
      // 1) Exact saddle-point KKT (eps = 0) when rigid constraints are linearly independent
      z = solveKkt(0);
      // 2) Asymptotic EI -> infinity limit via Richardson extrapolation when rigid members form an over-constrained loop
      if (!z) {
        const z1 = solveKkt(1e-6);
        const z2 = solveKkt(1e-8);
        if (z1 && z2) {
          z = z2.map((v2, idx) => (100 * v2 - z1[idx]) / 99);
        }
      }
    }
    if (z) {
      Df = z.slice(0, nFree);
      for (let p = 0; p < totalRigidConstraints; p++) {
        tildeLambda[p] = sLambda * z[nFree + p];
      }
    }
  }

  if (!Df) {
    throw new Error('結構勁度矩陣奇異（不穩定或為機構），請檢查支承條件、內鉸接或節點連接。');
  }

  const Dfull = new Array<number>(nDof).fill(0);
  for (let i = 0; i < nFree; i++) {
    Dfull[freeDofIndices[i]] = Df[i];
  }

  // Compute global reaction vector R = K * D + C^T * tildeLambda - P_direct - P_equiv_member
  const KD = matVecMul(Kglobal, Dfull);
  const CTlambda = new Array<number>(nDof).fill(0);
  for (let p = 0; p < totalRigidConstraints; p++) {
    const lam = tildeLambda[p];
    if (lam === 0) continue;
    for (let i = 0; i < nDof; i++) {
      CTlambda[i] += Cfull[p][i] * lam;
    }
  }
  const Rfull = new Array<number>(nDof).fill(0);
  for (let i = 0; i < nDof; i++) {
    Rfull[i] = cleanZero(
      KD[i] + CTlambda[i] - directNodalGlobal[i] - memberEquivGlobal[i],
      1e-7
    );
  }

  // Compute reactions for rigid supports AND restoring reactions (-k * d) for active elastic springs
  const nodeResults: NodeResult[] = model.nodes.map((node, idx) => {
    const restraints = overrides?.customRestraints?.get(node.id) ?? getSupportRestraints(node.support);
    const springs = nodeSpringsMap.get(node.id) ?? [0, 0, 0];
    const b = idx * 3;
    const ux = cleanZero(Dfull[b], 1e-11);
    const uy = cleanZero(Dfull[b + 1], 1e-11);
    const theta = cleanZero(Dfull[b + 2], 1e-11);
    return {
      nodeId: node.id,
      x: node.x,
      y: node.y,
      support: node.support,
      internalJoint: getEffectiveInternalJoint(node),
      internalJointKtheta:
        getEffectiveInternalJoint(node) === 'semi_rigid'
          ? getEffectiveSemiRigidKtheta(node.internalJointKtheta)
          : 0,
      springKx: springs[0],
      springKy: springs[1],
      springKtheta: springs[2],
      ux,
      uy,
      theta,
      rx: restraints[0]
        ? cleanZero(Rfull[b], 1e-6)
        : springs[0] > 0
          ? cleanZero(-springs[0] * ux, 1e-6)
          : 0,
      ry: restraints[1]
        ? cleanZero(Rfull[b + 1], 1e-6)
        : springs[1] > 0
          ? cleanZero(-springs[1] * uy, 1e-6)
          : 0,
      mz: restraints[2]
        ? cleanZero(Rfull[b + 2], 1e-6)
        : springs[2] > 0
          ? cleanZero(-springs[2] * theta, 1e-6)
          : 0,
    };
  });

  // Compute member end forces and internal force diagrams
  const memberResults: MemberResult[] = assembledMembers.map((am) => {
    const dGlobal = am.dofs.map((idx) => Dfull[idx]);
    const dLocal = matVecMul(am.T, dGlobal);
    const kTimesD = matVecMul(am.kLocal, dLocal);
    const cTlambdaLocal = [0, 0, 0, 0, 0, 0];
    for (let r = 0; r < am.rigidConstraintRowsLocal.length; r++) {
      const lam = tildeLambda[am.rigidConstraintStartIdx + r] ?? 0;
      for (let q = 0; q < 6; q++) {
        cTlambdaLocal[q] += am.rigidConstraintRowsLocal[r][q] * lam;
      }
    }
    const fLocalArr = kTimesD.map((v, i) =>
      cleanZero(v + am.femLocal[i] + cTlambdaLocal[i], 1e-6)
    );
    const endForcesLocal: [number, number, number, number, number, number] = [
      fLocalArr[0],
      fLocalArr[1],
      fLocalArr[2],
      fLocalArr[3],
      fLocalArr[4],
      fLocalArr[5],
    ];
    const fGlobalArr = matVecMul(matTranspose(am.T), endForcesLocal).map((v) => cleanZero(v, 1e-6));
    const endForcesGlobal: [number, number, number, number, number, number] = [
      fGlobalArr[0],
      fGlobalArr[1],
      fGlobalArr[2],
      fGlobalArr[3],
      fGlobalArr[4],
      fGlobalArr[5],
    ];

    const { axialPoly, shearPoly, momentPoly } = buildMemberInternalPolys(
      endForcesLocal,
      am.loads,
      am.L,
      am.cos,
      am.sin
    );

    // Recover actual local end displacements for any condensed/released/semi-rigid DOFs via reverse back-substitution
    const dRec = [...dLocal];
    for (let sIdx = am.condenseSteps.length - 1; sIdx >= 0; sIdx--) {
      const step = am.condenseSteps[sIdx];
      let sum = step.fVal;
      for (let q = 0; q < 6; q++) {
        if (q === step.dof) continue;
        sum += step.rowK[q] * dRec[q];
      }
      if (step.springK && step.springK > 0) {
        dRec[step.dof] = (step.springK * dRec[step.dof] - sum) / step.pivot;
      } else {
        dRec[step.dof] = -sum / step.pivot;
      }
    }

    let u1 = dRec[0];
    let v1 = dRec[1];
    let th1 = dRec[2];
    let u2 = dRec[3];
    let v2 = dRec[4];
    let th2 = dRec[5];

    let slopePoly: PolySegment[];
    let deflectionPoly: PolySegment[];
    const axialDispPoly = am.isSlack
      ? [{ x0: 0, x1: am.L, coeffs: trimPoly([dLocal[0], (dLocal[3] - dLocal[0]) / am.L], 1e-15) }]
      : integratePiecewiseContinuous(axialPoly, am.EA, u1);

    if (am.isSlack) {
      // Inactive slack tension-only member: straight-line chord connecting displaced endpoints, zero internal force
      u1 = dLocal[0];
      u2 = dLocal[3];
      v1 = dLocal[1];
      v2 = dLocal[4];
      const thBar = (v2 - v1) / am.L;
      th1 = thBar;
      th2 = thBar;
      slopePoly = [{ x0: 0, x1: am.L, coeffs: trimPoly([th1], 1e-15) }];
      deflectionPoly = [{ x0: 0, x1: am.L, coeffs: trimPoly([v1, th1], 1e-15) }];
    } else if (am.isAxial) {
      // Two-force axial member: straight-line transverse chord displacement, exact axial elongation u(x)
      v1 = dLocal[1];
      v2 = dLocal[4];
      const thBar = (v2 - v1) / am.L;
      th1 = thBar;
      th2 = thBar;
      slopePoly = [{ x0: 0, x1: am.L, coeffs: trimPoly([th1], 1e-15) }];
      deflectionPoly = [{ x0: 0, x1: am.L, coeffs: trimPoly([v1, th1], 1e-15) }];
    } else if (am.isRigid) {
      // Rigid member (EI = infinity): zero flexural curvature v''(x) = M(x)/EI = 0 -> straight-line elastic curve!
      const isShearRel = releaseHasShear(am.releaseStart) || releaseHasShear(am.releaseEnd);
      if (!isShearRel) {
        v1 = dLocal[1];
        v2 = dLocal[4];
        const thBar = (v2 - v1) / am.L;
        th1 = thBar;
        th2 = thBar;
      } else {
        const thBar = !am.hingeStart ? dLocal[2] : !am.hingeEnd ? dLocal[5] : 0;
        th1 = thBar;
        th2 = thBar;
        if (!releaseHasShear(am.releaseStart)) {
          v1 = dLocal[1];
          v2 = v1 + thBar * am.L;
        } else if (!releaseHasShear(am.releaseEnd)) {
          v2 = dLocal[4];
          v1 = v2 - thBar * am.L;
        } else {
          v1 = 0;
          v2 = 0;
        }
      }
      slopePoly = [{ x0: 0, x1: am.L, coeffs: trimPoly([th1], 1e-15) }];
      deflectionPoly = [{ x0: 0, x1: am.L, coeffs: trimPoly([v1, th1], 1e-15) }];
    } else {
      // Exact analytical Euler-Bernoulli elastic curve integration:
      // EI * v''(x) = M(x)  =>  theta(x) = v'(x) = th1 + int_0^x M(s)/EI ds
      // v(x) = v1 + int_0^x theta(s) ds
      slopePoly = integratePiecewiseContinuous(momentPoly, am.EI, th1);
      deflectionPoly = integratePiecewiseContinuous(slopePoly, 1, v1);
    }

    const endDisplacementsLocal: [number, number, number, number, number, number] = [
      cleanZero(u1, 1e-12),
      cleanZero(v1, 1e-12),
      cleanZero(th1, 1e-12),
      cleanZero(u2, 1e-12),
      cleanZero(v2, 1e-12),
      cleanZero(th2, 1e-12),
    ];

    // Build dense sampling points (including exact load breakpoints, zero-shear extrema, and zero-slope deflection extrema)
    const sampleXs = new Set<number>();
    const steps = 40;
    for (let s = 0; s <= steps; s++) {
      sampleXs.add((am.L * s) / steps);
    }
    for (const seg of shearPoly) {
      sampleXs.add(seg.x0);
      sampleXs.add(seg.x1);
      // Add root of linear shear V(x) = c0 + c1*x = 0 if inside segment
      if (seg.coeffs.length === 2 && Math.abs(seg.coeffs[1]) > 1e-9) {
        const root = -seg.coeffs[0] / seg.coeffs[1];
        if (root > seg.x0 + 1e-6 && root < seg.x1 - 1e-6) {
          sampleXs.add(root);
        }
      }
    }
    // Also add exact roots of dM/dx = 0 directly from momentPoly (handles UDL/linear + uniform_moment)
    for (const seg of momentPoly) {
      const c1 = seg.coeffs[1] ?? 0;
      const c2 = seg.coeffs[2] ?? 0;
      const c3 = seg.coeffs[3] ?? 0;
      if (Math.abs(c3) > 1e-9) {
        const A = 3 * c3;
        const B = 2 * c2;
        const C = c1;
        const disc = B * B - 4 * A * C;
        if (disc >= 0) {
          const sqrtD = Math.sqrt(disc);
          for (const root of [(-B - sqrtD) / (2 * A), (-B + sqrtD) / (2 * A)]) {
            if (root > seg.x0 + 1e-6 && root < seg.x1 - 1e-6) {
              sampleXs.add(root);
            }
          }
        }
      } else if (Math.abs(c2) > 1e-9) {
        const root = -c1 / (2 * c2);
        if (root > seg.x0 + 1e-6 && root < seg.x1 - 1e-6) {
          sampleXs.add(root);
        }
      }
    }
    // Locate exact roots of theta(x) = 0 inside each segment via bisection for exact max transverse deflection
    for (const seg of slopePoly) {
      const nSub = 12;
      let prevX = seg.x0;
      let prevT = evalPoly(seg.coeffs, prevX);
      for (let k = 1; k <= nSub; k++) {
        const curX = seg.x0 + ((seg.x1 - seg.x0) * k) / nSub;
        const curT = evalPoly(seg.coeffs, curX);
        if (prevT * curT < 0) {
          let lo = prevX;
          let hi = curX;
          let fLo = prevT;
          for (let it = 0; it < 20; it++) {
            const mid = 0.5 * (lo + hi);
            const fMid = evalPoly(seg.coeffs, mid);
            if (Math.abs(fMid) < 1e-13) {
              lo = mid;
              hi = mid;
              break;
            }
            if (fLo * fMid <= 0) {
              hi = mid;
            } else {
              lo = mid;
              fLo = fMid;
            }
          }
          sampleXs.add(0.5 * (lo + hi));
        }
        prevX = curX;
        prevT = curT;
      }
    }
    const rawSortedXs = Array.from(sampleXs).sort((a, b) => a - b);
    const sortedXs: number[] = [];
    for (const x of rawSortedXs) {
      if (sortedXs.length === 0 || x - sortedXs[sortedXs.length - 1] > 1e-7) {
        sortedXs.push(x);
      }
    }

    // Map interior segment breakpoints (where N, V, or M may jump at point loads / concentrated moments)
    // to their adjacent polynomial segment indices [leftSegIdx, rightSegIdx]
    const interiorBreakpoints: Array<{ x: number; leftIdx: number; rightIdx: number }> = [];
    for (let segIdx = 0; segIdx < shearPoly.length - 1; segIdx++) {
      const bp = shearPoly[segIdx].x1;
      if (bp > 1e-7 && bp < am.L - 1e-7) {
        interiorBreakpoints.push({ x: bp, leftIdx: segIdx, rightIdx: segIdx + 1 });
      }
    }

    const startNode = model.nodes[am.iIdx];
    const samples: MemberSamplePoint[] = [];
    const emittedBreakpoints = new Set<number>();
    for (const x of sortedXs) {
      const u = cleanZero(evalPiecewise(axialDispPoly, x), 1e-12);
      const v = cleanZero(evalPiecewise(deflectionPoly, x), 1e-12);
      const theta = cleanZero(evalPiecewise(slopePoly, x), 1e-12);
      const ux = cleanZero(u * am.cos - v * am.sin, 1e-12);
      const uy = cleanZero(u * am.sin + v * am.cos, 1e-12);
      const gx = startNode.x + x * am.cos;
      const gy = startNode.y + x * am.sin;

      const bpMatch = interiorBreakpoints.find((bp) => Math.abs(bp.x - x) <= 1e-6);
      if (bpMatch) {
        if (emittedBreakpoints.has(bpMatch.leftIdx)) {
          continue;
        }
        const nL = cleanZero(evalPoly(axialPoly[bpMatch.leftIdx].coeffs, bpMatch.x), 1e-6);
        const vL = cleanZero(evalPoly(shearPoly[bpMatch.leftIdx].coeffs, bpMatch.x), 1e-6);
        const mL = cleanZero(evalPoly(momentPoly[bpMatch.leftIdx].coeffs, bpMatch.x), 1e-6);
        const nR = cleanZero(evalPoly(axialPoly[bpMatch.rightIdx].coeffs, bpMatch.x), 1e-6);
        const vR = cleanZero(evalPoly(shearPoly[bpMatch.rightIdx].coeffs, bpMatch.x), 1e-6);
        const mR = cleanZero(evalPoly(momentPoly[bpMatch.rightIdx].coeffs, bpMatch.x), 1e-6);

        const hasJump =
          Math.abs(vR - vL) > 1e-6 ||
          Math.abs(mR - mL) > 1e-6 ||
          Math.abs(nR - nL) > 1e-6;

        if (hasJump) {
          emittedBreakpoints.add(bpMatch.leftIdx);
          // Emit left-limit then right-limit at identical (gx, gy) so SFD/BMD/AFD jumps are strictly perpendicular to the member
          samples.push({ x: bpMatch.x, N: nL, V: vL, M: mL, v, u, theta, ux, uy, gx, gy });
          samples.push({ x: bpMatch.x, N: nR, V: vR, M: mR, v, u, theta, ux, uy, gx, gy });
          continue;
        }
      }

      samples.push({
        x,
        N: cleanZero(evalPiecewise(axialPoly, x), 1e-6),
        V: cleanZero(evalPiecewise(shearPoly, x), 1e-6),
        M: cleanZero(evalPiecewise(momentPoly, x), 1e-6),
        v,
        u,
        theta,
        ux,
        uy,
        gx,
        gy,
      });
    }

    let maxPosM = { x: 0, value: samples[0]?.M ?? 0 };
    let maxNegM = { x: 0, value: samples[0]?.M ?? 0 };
    let maxAbsV = { x: 0, value: samples[0]?.V ?? 0 };
    let maxAbsN = { x: 0, value: samples[0]?.N ?? 0 };
    let maxAbsDeflection = {
      x: 0,
      v: samples[0]?.v ?? 0,
      ux: samples[0]?.ux ?? 0,
      uy: samples[0]?.uy ?? 0,
      total: Math.hypot(samples[0]?.ux ?? 0, samples[0]?.uy ?? 0),
    };
    let maxGlobalDisp = {
      x: 0,
      ux: samples[0]?.ux ?? 0,
      uy: samples[0]?.uy ?? 0,
      total: Math.hypot(samples[0]?.ux ?? 0, samples[0]?.uy ?? 0),
    };
    let maxAbsTheta = { x: 0, value: samples[0]?.theta ?? 0 };

    for (const sp of samples) {
      if (sp.M > maxPosM.value) maxPosM = { x: sp.x, value: sp.M };
      if (sp.M < maxNegM.value) maxNegM = { x: sp.x, value: sp.M };
      if (Math.abs(sp.V) > Math.abs(maxAbsV.value)) maxAbsV = { x: sp.x, value: sp.V };
      if (Math.abs(sp.N) > Math.abs(maxAbsN.value)) maxAbsN = { x: sp.x, value: sp.N };
      const tot = Math.hypot(sp.ux, sp.uy);
      if (Math.abs(sp.v) > Math.abs(maxAbsDeflection.v)) {
        maxAbsDeflection = { x: sp.x, v: sp.v, ux: sp.ux, uy: sp.uy, total: tot };
      }
      if (tot > maxGlobalDisp.total) {
        maxGlobalDisp = { x: sp.x, ux: sp.ux, uy: sp.uy, total: tot };
      }
      if (Math.abs(sp.theta) > Math.abs(maxAbsTheta.value)) {
        maxAbsTheta = { x: sp.x, value: sp.theta };
      }
    }

    return {
      memberId: am.member.id,
      startNodeId: am.member.startNodeId,
      endNodeId: am.member.endNodeId,
      length: am.L,
      angleRad: am.angleRad,
      cos: am.cos,
      sin: am.sin,
      iRel: am.member.iRel,
      aRel: am.member.aRel,
      isRigid: am.isRigid,
      isAxial: am.isAxial,
      tensionOnly: am.isTensionOnly,
      isSlack: am.isSlack,
      EI: am.EI,
      EA: am.EA,
      hingeStart: am.hingeStart,
      hingeEnd: am.hingeEnd,
      releaseStart: am.releaseStart,
      releaseEnd: am.releaseEnd,
      semiRigidKthetaStart: am.semiRigidKthetaStart,
      semiRigidKthetaEnd: am.semiRigidKthetaEnd,
      femLocal: am.femLocal,
      endForcesLocal,
      endForcesGlobal,
      endDisplacementsLocal,
      thetaStart: cleanZero(th1, 1e-11),
      thetaEnd: cleanZero(th2, 1e-11),
      kLocal: am.kLocal,
      kGlobal: am.kGlobal,
      T: am.T,
      momentPoly,
      shearPoly,
      axialPoly,
      slopePoly,
      deflectionPoly,
      axialDispPoly,
      samples,
      maxPosM,
      maxNegM,
      maxAbsV,
      maxAbsN,
      maxAbsDeflection,
      maxGlobalDisp,
      maxAbsTheta,
    };
  });

  // Global static equilibrium check
  let sumFx = 0;
  let sumFy = 0;
  let sumMz = 0;
  for (const nr of nodeResults) {
    sumFx += nr.rx;
    sumFy += nr.ry;
    sumMz += nr.mz + nr.x * nr.ry - nr.y * nr.rx;
  }
  for (const nl of activeNodalLoads) {
    const entry = nodeMap.get(nl.nodeId);
    if (!entry) continue;
    sumFx += nl.fx;
    sumFy += nl.fy;
    // nl.mz is CW+, sumMz is CCW+
    sumMz += -nl.mz + entry.node.x * nl.fy - entry.node.y * nl.fx;
  }
  for (const am of assembledMembers) {
    const startNode = model.nodes[am.iIdx];
    for (const ld of am.loads) {
      const p = projectMemberLoadToLocal(ld, am.cos, am.sin);
      if (ld.type === 'udl') {
        const { a, b } = getUdlInterval(ld, am.L);
        const d = b - a;
        const fx = (p.qx1 * am.cos - p.qy1 * am.sin) * d;
        const fy = (p.qx1 * am.sin + p.qy1 * am.cos) * d;
        const xMid = 0.5 * (a + b);
        const cx = startNode.x + xMid * am.cos;
        const cy = startNode.y + xMid * am.sin;
        sumFx += fx;
        sumFy += fy;
        sumMz += cx * fy - cy * fx;
      } else if (ld.type === 'linear') {
        const { a, b } = getUdlInterval(ld, am.L);
        const d = b - a;
        const fx1 = (p.qx1 * am.cos - p.qy1 * am.sin) * d;
        const fy1 = (p.qx1 * am.sin + p.qy1 * am.cos) * d;
        const fx2 = ((p.qx2 - p.qx1) * am.cos - (p.qy2 - p.qy1) * am.sin) * 0.5 * d;
        const fy2 = ((p.qx2 - p.qx1) * am.sin + (p.qy2 - p.qy1) * am.cos) * 0.5 * d;
        const x1c = 0.5 * (a + b);
        const x2c = (a + 2 * b) / 3;
        const cx1 = startNode.x + x1c * am.cos;
        const cy1 = startNode.y + x1c * am.sin;
        const cx2 = startNode.x + x2c * am.cos;
        const cy2 = startNode.y + x2c * am.sin;
        sumFx += fx1 + fx2;
        sumFy += fy1 + fy2;
        sumMz += cx1 * fy1 - cy1 * fx1 + (cx2 * fy2 - cy2 * fx2);
      } else if (ld.type === 'point') {
        const a = Math.max(0, Math.min(am.L, ld.a ?? am.L / 2));
        const fx = p.qx1 * am.cos - p.qy1 * am.sin;
        const fy = p.qx1 * am.sin + p.qy1 * am.cos;
        const px = startNode.x + a * am.cos;
        const py = startNode.y + a * am.sin;
        sumFx += fx;
        sumFy += fy;
        sumMz += px * fy - py * fx;
      } else if (ld.type === 'moment') {
        sumMz += -ld.w;
      } else if (ld.type === 'uniform_moment') {
        const { a, b } = getUdlInterval(ld, am.L);
        sumMz += -ld.w * (b - a);
      }
    }
  }

  // Indeterminacy calculation (each active rigid restraint OR elastic spring provides 1 reaction component)
  const reactionCount = model.nodes.reduce((acc, n) => {
    const r = overrides?.customRestraints?.get(n.id) ?? getSupportRestraints(n.support);
    const s = nodeSpringsMap.get(n.id) ?? [0, 0, 0];
    return (
      acc +
      (r[0] || s[0] > 0 ? 1 : 0) +
      (r[1] || s[1] > 0 ? 1 : 0) +
      (r[2] || s[2] > 0 ? 1 : 0)
    );
  }, 0);

  // Count internal release condition equations (moment, axial, and shear releases):
  // If k members meet at a node and h of them have a release of a given component:
  // if h == k and that DOF is not externally restrained at the node, it yields (k - 1) condition equations;
  // otherwise it yields h condition equations.
  const activeAssembledMembers = assembledMembers.filter((am) => !am.isSlack);

  let internalHingeEquations = 0;
  model.nodes.forEach((node, idx) => {
    const incident = activeAssembledMembers.filter((am) => am.iIdx === idx || am.jIdx === idx);
    if (incident.length === 0) return;
    const nodeRestraints = overrides?.customRestraints?.get(node.id) ?? getSupportRestraints(node.support);
    const nodeSprings = nodeSpringsMap.get(node.id) ?? [0, 0, 0];
    const hasTransSupport =
      nodeRestraints[0] || nodeRestraints[1] || nodeSprings[0] > 0 || nodeSprings[1] > 0;
    const hasMomentSupport = nodeRestraints[2] || nodeSprings[2] > 0;

    const momentReleased = incident.filter(
      (am) =>
        (am.iIdx === idx && releaseHasMoment(am.releaseStart)) ||
        (am.jIdx === idx && releaseHasMoment(am.releaseEnd))
    ).length;
    if (momentReleased > 0) {
      internalHingeEquations +=
        momentReleased === incident.length && !hasMomentSupport
          ? Math.max(0, incident.length - 1)
          : momentReleased;
    }

    const axialReleased = incident.filter(
      (am) =>
        (am.iIdx === idx && releaseHasAxial(am.releaseStart)) ||
        (am.jIdx === idx && releaseHasAxial(am.releaseEnd))
    ).length;
    if (axialReleased > 0) {
      internalHingeEquations +=
        axialReleased === incident.length && !hasTransSupport
          ? Math.max(0, incident.length - 1)
          : axialReleased;
    }

    const shearReleased = incident.filter(
      (am) =>
        (am.iIdx === idx && releaseHasShear(am.releaseStart)) ||
        (am.jIdx === idx && releaseHasShear(am.releaseEnd))
    ).length;
    if (shearReleased > 0) {
      internalHingeEquations +=
        shearReleased === incident.length && !hasTransSupport
          ? Math.max(0, incident.length - 1)
          : shearReleased;
    }
  });

  const totalStaticIndeterminacy =
    reactionCount + 3 * activeAssembledMembers.length - 3 * model.nodes.length - internalHingeEquations;

  const axialKin = analyzeAxialKinematics(model, resolvedReleases, inactiveSet);
  const axialIndeterminacy = axialKin.axialIndeterminacy;
  const flexuralIndeterminacy = Math.max(0, totalStaticIndeterminacy - axialIndeterminacy);
  const staticIndeterminacy = model.ignoreAxialDeformation
    ? flexuralIndeterminacy
    : totalStaticIndeterminacy;

  // Count free rotational DOFs and inextensible sway modes (accounting for EI = infinity rigid member constraints!)
  const rawFreeRotIndices: number[] = [];
  const rotNodeToOrder = new Map<number, number>();
  model.nodes.forEach((node, idx) => {
    const restraints = overrides?.customRestraints?.get(node.id) ?? getSupportRestraints(node.support);
    if (restraints[2]) return;
    const hasRigidIncident = activeAssembledMembers.some(
      (am) => (am.iIdx === idx && !am.hingeStart) || (am.jIdx === idx && !am.hingeEnd)
    );
    if (hasRigidIncident) {
      rotNodeToOrder.set(idx, rawFreeRotIndices.length);
      rawFreeRotIndices.push(idx);
    }
  });

  let freeRotationCount = rawFreeRotIndices.length;
  let effectiveSwayModeCount = axialKin.swayModeCount;

  if (totalRigidConstraints > 0) {
    // Build inextensible sway basis vectors to evaluate chord rotations on rigid members
    const transCols = model.nodes.length * 2;
    const transRows: number[][] = [];
    model.nodes.forEach((node, idx) => {
      const r = overrides?.customRestraints?.get(node.id) ?? getSupportRestraints(node.support);
      if (r[0]) {
        const row = new Array<number>(transCols).fill(0);
        row[idx * 2] = 1;
        transRows.push(row);
      }
      if (r[1]) {
        const row = new Array<number>(transCols).fill(0);
        row[idx * 2 + 1] = 1;
        transRows.push(row);
      }
    });
    for (const am of activeAssembledMembers) {
      if (am.isAxial || releaseHasAxial(am.releaseStart) || releaseHasAxial(am.releaseEnd)) continue;
      const row = new Array<number>(transCols).fill(0);
      row[am.iIdx * 2] = -am.cos;
      row[am.iIdx * 2 + 1] = -am.sin;
      row[am.jIdx * 2] = am.cos;
      row[am.jIdx * 2 + 1] = am.sin;
      transRows.push(row);
    }
    const swayBasis = computeNullspaceBasis(transRows, transCols);
    const nR = rawFreeRotIndices.length;
    const nS = swayBasis.length;
    const nKin = nR + nS;
    const rigRows: number[][] = [];

    for (const am of assembledMembers) {
      if (!am.isRigid) continue;
      const isShearRel = releaseHasShear(am.releaseStart) || releaseHasShear(am.releaseEnd);
      if (isShearRel) {
        if (!am.hingeStart && !am.hingeEnd) {
          const row = new Array<number>(nKin).fill(0);
          const rI = rotNodeToOrder.get(am.iIdx);
          const rJ = rotNodeToOrder.get(am.jIdx);
          if (rI !== undefined) row[rI] += 1;
          if (rJ !== undefined) row[rJ] -= 1;
          if (row.some((v) => Math.abs(v) > 1e-9)) rigRows.push(row);
        }
      } else {
        const psiList = swayBasis.map((vec) => {
          const vi = -am.sin * vec[am.iIdx * 2] + am.cos * vec[am.iIdx * 2 + 1];
          const vj = -am.sin * vec[am.jIdx * 2] + am.cos * vec[am.jIdx * 2 + 1];
          return (vi - vj) / am.L;
        });
        if (!am.hingeStart) {
          const row = new Array<number>(nKin).fill(0);
          const rI = rotNodeToOrder.get(am.iIdx);
          if (rI !== undefined) row[rI] += 1;
          for (let s = 0; s < nS; s++) row[nR + s] -= psiList[s];
          if (row.some((v) => Math.abs(v) > 1e-9)) rigRows.push(row);
        }
        if (!am.hingeEnd) {
          const row = new Array<number>(nKin).fill(0);
          const rJ = rotNodeToOrder.get(am.jIdx);
          if (rJ !== undefined) row[rJ] += 1;
          for (let s = 0; s < nS; s++) row[nR + s] -= psiList[s];
          if (row.some((v) => Math.abs(v) > 1e-9)) rigRows.push(row);
        }
      }
    }

    if (rigRows.length > 0) {
      const { freeCols } = computeNullspaceWithFreeCols(rigRows, nKin);
      freeRotationCount = freeCols.filter((c) => c < nR).length;
      effectiveSwayModeCount = freeCols.filter((c) => c >= nR).length;
    }
  }

  const staticCheck: StaticCheckSummary = {
    sumFx: cleanZero(sumFx, 1e-5),
    sumFy: cleanZero(sumFy, 1e-5),
    sumMz: cleanZero(sumMz, 1e-5),
    reactionCount,
    memberCount: activeAssembledMembers.length,
    nodeCount: model.nodes.length,
    internalHingeEquations,
    totalStaticIndeterminacy,
    axialIndeterminacy,
    flexuralIndeterminacy,
    staticIndeterminacy,
    freeRotationCount,
    kinematicIndeterminacyInext: freeRotationCount + effectiveSwayModeCount,
    freeDofCount: nFree,
    swayModeCount: effectiveSwayModeCount,
  };

  const effectiveModelForFem =
    activeMemberLoads === model.memberLoads
      ? model
      : { ...model, memberLoads: activeMemberLoads };
  const femDetails = memberResults.map((mr) => buildMemberFemDetail(effectiveModelForFem, mr));

  const matrixDerivation: MatrixStiffnessDerivation = {
    dofLabels,
    freeDofIndices,
    restrainedDofIndices,
    freeDofLabels: freeDofIndices.map((i) => dofLabels[i]),
    restrainedDofLabels: restrainedDofIndices.map((i) => dofLabels[i]),
    Kff,
    Pf,
    Df,
    memberEquivGlobal,
    directNodalGlobal,
    KfullSize: nDof,
    femDetails,
    memberSummaries: assembledMembers.map((am, idx) => ({
      memberId: am.member.id,
      startNodeId: am.member.startNodeId,
      endNodeId: am.member.endNodeId,
      length: am.L,
      angleDeg: (am.angleRad * 180) / Math.PI,
      cos: am.cos,
      sin: am.sin,
      isRigid: am.isRigid,
      isAxial: am.isAxial,
      tensionOnly: am.isTensionOnly,
      isSlack: am.isSlack,
      aRel: am.member.aRel,
      dofMap: am.dofs.map((d) => dofLabels[d]),
      kLocal: am.kLocal,
      kGlobal: am.kGlobal,
      femLocal: [...am.femLocal],
      endForcesLocal: [...memberResults[idx].endForcesLocal],
    })),
  };

  return {
    nodes: nodeResults,
    members: memberResults,
    staticCheck,
    matrixDerivation,
    globalDisplacements: Dfull,
  };
}

export interface DiagramAnnotationPick {
  index: number;
  side: 'left' | 'center' | 'right';
  isExtremum: boolean;
}

/**
 * Selects all meaningful annotation sample indices along a member's BMD (M), SFD (V), or AFD (N):
 * - Start and end values (when non-zero)
 * - Every interior local maximum and local minimum (including sharp point-load peaks,
 *   quadratic/cubic zero-shear vertices, and midpoints of constant-value plateaus)
 * - Both sides of genuine jump discontinuities (e.g., concentrated moment jumps in BMD,
 *   or sloped-shear jumps in SFD) while collapsing consecutive duplicate-x continuous samples
 *   so point-load kinks in BMD are never missed.
 */
export function pickDiagramAnnotationIndices(
  samples: MemberSamplePoint[],
  length: number,
  kind: 'M' | 'V' | 'N'
): DiagramAnnotationPick[] {
  const n = samples.length;
  if (n === 0) return [];

  const getVal = (sp: MemberSamplePoint) =>
    kind === 'M' ? sp.M : kind === 'V' ? sp.V : sp.N;

  let maxAbs = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(getVal(samples[i]));
    if (a > maxAbs) maxAbs = a;
  }
  if (maxAbs < 1e-4) return [];

  const xTol = Math.max(1e-7, length * 1e-6);
  const flatTol = Math.max(1e-5, maxAbs * 1e-5);
  const noiseTol = Math.max(1e-5, maxAbs * 1e-6);
  const tieTol = Math.max(1e-9, maxAbs * 1e-9);
  const endXMargin = Math.max(1e-4, length * 0.015);

  // 1. Split samples into continuous pieces across genuine jumps and collapse duplicate-x continuous points
  interface LogicalPt {
    index: number;
    x: number;
    val: number;
  }
  const pieces: LogicalPt[][] = [];
  let curPiece: LogicalPt[] = [];

  for (let i = 0; i < n; i++) {
    const pt: LogicalPt = { index: i, x: samples[i].x, val: getVal(samples[i]) };
    if (curPiece.length === 0) {
      curPiece.push(pt);
      continue;
    }
    const prev = curPiece[curPiece.length - 1];
    if (Math.abs(pt.x - prev.x) <= xTol) {
      if (Math.abs(pt.val - prev.val) > flatTol) {
        // Genuine jump discontinuity (e.g., concentrated moment on BMD or point load on SFD)
        pieces.push(curPiece);
        curPiece = [pt];
      } else {
        // Continuous duplicate-x point (e.g., BMD at a concentrated point load where V jumps)
        if (Math.abs(pt.val) > Math.abs(prev.val)) {
          curPiece[curPiece.length - 1] = pt;
        }
      }
    } else {
      curPiece.push(pt);
    }
  }
  if (curPiece.length > 0) pieces.push(curPiece);

  const pickMap = new Map<number, DiagramAnnotationPick>();
  const addPick = (index: number, side: 'left' | 'center' | 'right', isExtremum: boolean) => {
    if (Math.abs(getVal(samples[index])) < 1e-4) return;
    const existing = pickMap.get(index);
    if (!existing) {
      pickMap.set(index, { index, side, isExtremum });
    } else {
      pickMap.set(index, {
        index,
        side: existing.side !== 'center' ? existing.side : side,
        isExtremum: existing.isExtremum || isExtremum,
      });
    }
  };

  // 2. Endpoints
  const startVal = getVal(samples[0]);
  const endVal = getVal(samples[n - 1]);
  addPick(0, 'center', false);
  if (n > 1) addPick(n - 1, 'center', false);

  const isPieceConstant = (piece: LogicalPt[]): boolean => {
    if (piece.length <= 1) return true;
    let pMin = piece[0].val;
    let pMax = piece[0].val;
    for (let k = 1; k < piece.length; k++) {
      if (piece[k].val < pMin) pMin = piece[k].val;
      if (piece[k].val > pMax) pMax = piece[k].val;
    }
    return pMax - pMin <= flatTol;
  };

  // 3. Jump discontinuities between adjacent continuous pieces
  for (let p = 0; p < pieces.length - 1; p++) {
    const leftPiece = pieces[p];
    const rightPiece = pieces[p + 1];
    const leftEnd = leftPiece[leftPiece.length - 1];
    const rightStart = rightPiece[0];

    if (kind === 'M') {
      // Concentrated moment creates distinct left/right moment extrema at the jump
      addPick(leftEnd.index, 'left', true);
      addPick(rightStart.index, 'right', true);
    } else {
      // For SFD/AFD: label sloped jump boundaries; constant interior plateaus get one centered label below
      if (!isPieceConstant(leftPiece)) {
        addPick(leftEnd.index, 'left', true);
      }
      if (!isPieceConstant(rightPiece)) {
        addPick(rightStart.index, 'right', true);
      }
    }
  }

  // For SFD/AFD: label midpoint of any completely constant interior piece (e.g. shear step between two point loads)
  if (kind !== 'M' && pieces.length > 2) {
    for (let p = 1; p < pieces.length - 1; p++) {
      const piece = pieces[p];
      if (isPieceConstant(piece)) {
        const midPt = piece[Math.floor(piece.length / 2)];
        addPick(midPt.index, 'center', false);
      }
    }
  }

  // 4. Local maxima, local minima, sharp kinks, and flat plateaus inside each continuous piece
  for (const piece of pieces) {
    const m = piece.length;
    if (m < 3) continue;

    let i = 0;
    while (i < m) {
      let j = i;
      while (j + 1 < m && Math.abs(piece[j + 1].val - piece[i].val) <= flatTol) {
        j++;
      }

      if (i > 0 && j < m - 1) {
        const vPrev = piece[i - 1].val;
        const vNext = piece[j + 1].val;

        let vMax = -Infinity;
        let vMin = Infinity;
        for (let k = i; k <= j; k++) {
          if (piece[k].val > vMax) vMax = piece[k].val;
          if (piece[k].val < vMin) vMin = piece[k].val;
        }

        const isLocalMax = vMax - vPrev > noiseTol && vMax - vNext > noiseTol;
        const isLocalMin = vPrev - vMin > noiseTol && vNext - vMin > noiseTol;

        if (isLocalMax || isLocalMin) {
          const targetVal = isLocalMax ? vMax : vMin;
          const tied: LogicalPt[] = [];
          for (let k = i; k <= j; k++) {
            if (Math.abs(piece[k].val - targetVal) <= tieTol) {
              tied.push(piece[k]);
            }
          }
          const chosen = tied[Math.floor(tied.length / 2)] ?? piece[Math.floor((i + j) / 2)];

          const nearStartSameVal =
            chosen.x < endXMargin && Math.abs(chosen.val - startVal) <= flatTol;
          const nearEndSameVal =
            length - chosen.x < endXMargin && Math.abs(chosen.val - endVal) <= flatTol;

          if (!nearStartSameVal && !nearEndSameVal) {
            addPick(chosen.index, 'center', true);
          }
        }
      }

      i = j + 1;
    }
  }

  return Array.from(pickMap.values()).sort((a, b) => a.index - b.index);
}

