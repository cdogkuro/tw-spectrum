import type {
  FrameAnalysisResult,
  FrameMember,
  FrameModel,
  FrameNode,
  FrameSymmetryAnalysis,
  MemberLoad,
  MemberResult,
  NodalLoad,
  SupportType,
  SymmetryHalfSolution,
  SymmetryLoadKind,
  SymmetrySuperpositionRow,
} from '../types/frame';
import { solveDirectStiffness } from './directStiffnessSolver';
import {
  getEffectiveInternalJoint,
  getEffectiveSemiRigidKtheta,
  getExplicitMemberRelease,
  getSupportRestraints,
  getUdlInterval,
  releaseHasAxial,
  solveFrameDSM,
} from './femEngine';
import { solveForceAndEnergy } from './forceAndEnergySolver';
import { cleanZero, fmtNum } from './matrixMath';
import { solveMomentDistribution } from './momentDistributionSolver';
import { solveSlopeDeflection } from './slopeDeflectionSolver';
import { solveTrussMethods } from './trussSolver';

const TOL = 1e-4;
const LOAD_TOL = 1e-7;

interface SymmetryTopology {
  axisX: number;
  nodeMap: Map<string, FrameNode>;
  mirrorNodeId: Map<string, string>;
  onAxisNodeIds: Set<string>;
  leftNodeIds: Set<string>;
  /** Off-axis left members paired with their right mirror twin */
  leftMemberPairs: Array<{
    left: FrameMember;
    right: FrameMember;
    sameTopologicalDir: boolean;
  }>;
  /** Horizontal crossing beams straddling axisX */
  crossingMembers: Array<{
    member: FrameMember;
    leftNodeId: string;
    rightNodeId: string;
    /** true if member.startNodeId is the left node */
    storedLeftToRight: boolean;
    cutNodeId: string;
    halfMemberId: string;
    length: number;
  }>;
  /** Vertical members lying directly on axisX */
  centerColumns: FrameMember[];
  /** On-axis nodes anchored vertically by inextensible center columns down to a ry-restrained support */
  verticallyAnchoredOnAxisNodes: Set<string>;
}

function sameSupportRestraints(a: SupportType, b: SupportType): boolean {
  const ra = getSupportRestraints(a);
  const rb = getSupportRestraints(b);
  return ra[0] === rb[0] && ra[1] === rb[1] && ra[2] === rb[2];
}

function sameSprings(a: FrameNode, b: FrameNode): boolean {
  return (
    Math.abs((a.springKx ?? 0) - (b.springKx ?? 0)) < 1e-5 &&
    Math.abs((a.springKy ?? 0) - (b.springKy ?? 0)) < 1e-5 &&
    Math.abs((a.springKtheta ?? 0) - (b.springKtheta ?? 0)) < 1e-5
  );
}

function allocateUniqueId(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let idx = 1;
  while (used.has(`${base}${idx}`)) idx++;
  const chosen = `${base}${idx}`;
  used.add(chosen);
  return chosen;
}

/**
 * Detect whether a plane frame has exact vertical-axis symmetry (geometry, supports,
 * springs, member stiffnesses, and releases).
 */
function detectVerticalSymmetry(model: FrameModel): SymmetryTopology | null {
  if (model.nodes.length < 2 || model.members.length < 1) return null;

  const xs = model.nodes.map((n) => n.x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  if (maxX - minX < 1e-3) return null; // Pure vertical column — no left/right mirror

  const axisX = (minX + maxX) / 2;
  const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));
  const mirrorNodeId = new Map<string, string>();
  const onAxisNodeIds = new Set<string>();
  const leftNodeIds = new Set<string>();

  for (const n of model.nodes) {
    if (Math.abs(n.x - axisX) < TOL) {
      const joint = getEffectiveInternalJoint(n);
      if (joint !== 'rigid' && joint !== 'hinge') return null;
      mirrorNodeId.set(n.id, n.id);
      onAxisNodeIds.add(n.id);
      continue;
    }

    const targetX = 2 * axisX - n.x;
    const twin = model.nodes.find(
      (cand) => Math.abs(cand.x - targetX) < TOL && Math.abs(cand.y - n.y) < TOL
    );
    if (!twin) return null;
    if (!sameSupportRestraints(n.support, twin.support)) return null;
    if (!sameSprings(n, twin)) return null;
    const jointN = getEffectiveInternalJoint(n);
    const jointTwin = getEffectiveInternalJoint(twin);
    if (jointN !== jointTwin) return null;
    if (
      jointN === 'semi_rigid' &&
      Math.abs(
        getEffectiveSemiRigidKtheta(n.internalJointKtheta) -
          getEffectiveSemiRigidKtheta(twin.internalJointKtheta)
      ) > 1e-4
    ) {
      return null;
    }

    mirrorNodeId.set(n.id, twin.id);
    if (n.x < axisX - TOL) {
      leftNodeIds.add(n.id);
    }
  }

  if (leftNodeIds.size === 0) return null;

  const leftMemberPairs: SymmetryTopology['leftMemberPairs'] = [];
  const crossingMembers: SymmetryTopology['crossingMembers'] = [];
  const centerColumns: FrameMember[] = [];
  const pairedMemberIds = new Set<string>();

  const usedNodeIds = new Set(model.nodes.map((n) => n.id));
  const usedMemberIds = new Set(model.members.map((m) => m.id));

  for (const m of model.members) {
    if (pairedMemberIds.has(m.id)) continue;
    const ns = nodeMap.get(m.startNodeId);
    const ne = nodeMap.get(m.endNodeId);
    if (!ns || !ne) return null;

    const sOnAxis = onAxisNodeIds.has(ns.id);
    const eOnAxis = onAxisNodeIds.has(ne.id);

    // 1. Center column lying directly on axisX
    if (sOnAxis && eOnAxis) {
      centerColumns.push(m);
      pairedMemberIds.add(m.id);
      continue;
    }

    const sLeft = ns.x < axisX - TOL;
    const eLeft = ne.x < axisX - TOL;
    const sRight = ns.x > axisX + TOL;
    const eRight = ne.x > axisX + TOL;

    // 2. Crossing horizontal beam straddling axisX
    if ((sLeft && eRight) || (sRight && eLeft)) {
      if (mirrorNodeId.get(ns.id) !== ne.id) return null;
      if (Math.abs(ns.y - ne.y) > TOL) return null;
      const relS = getExplicitMemberRelease(m, 'start');
      const relE = getExplicitMemberRelease(m, 'end');
      if (relS !== relE) return null;
      if (
        relS === 'semi_rigid' &&
        Math.abs(
          getEffectiveSemiRigidKtheta(m.semiRigidKthetaStart) -
            getEffectiveSemiRigidKtheta(m.semiRigidKthetaEnd)
        ) > 1e-4
      ) {
        return null;
      }

      const storedLeftToRight = sLeft;
      const leftNodeId = storedLeftToRight ? ns.id : ne.id;
      const rightNodeId = storedLeftToRight ? ne.id : ns.id;
      const length = Math.hypot(ne.x - ns.x, ne.y - ns.y);
      crossingMembers.push({
        member: m,
        leftNodeId,
        rightNodeId,
        storedLeftToRight,
        cutNodeId: '', // assigned cleanly below
        halfMemberId: '',
        length,
      });
      pairedMemberIds.add(m.id);
      continue;
    }

    // 3. Off-axis member: must pair with an exact mirror member
    const mStart = mirrorNodeId.get(ns.id)!;
    const mEnd = mirrorNodeId.get(ne.id)!;
    const relS = getExplicitMemberRelease(m, 'start');
    const relE = getExplicitMemberRelease(m, 'end');

    const twin = model.members.find((cand) => {
      if (cand.id === m.id || pairedMemberIds.has(cand.id)) return false;
      if (Boolean(cand.isRigid) !== Boolean(m.isRigid)) return false;
      if (Boolean(cand.isAxial) !== Boolean(m.isAxial)) return false;
      if (
        (!m.isRigid && !m.isAxial && Math.abs(cand.iRel - m.iRel) > 1e-5) ||
        Math.abs(cand.aRel - m.aRel) > 1e-5
      ) {
        return false;
      }
      const cRelS = getExplicitMemberRelease(cand, 'start');
      const cRelE = getExplicitMemberRelease(cand, 'end');
      const sameEndK = (relA: string, kA: number | undefined, relB: string, kB: number | undefined) =>
        relA === relB &&
        (relA !== 'semi_rigid' ||
          Math.abs(getEffectiveSemiRigidKtheta(kA) - getEffectiveSemiRigidKtheta(kB)) <= 1e-4);
      if (cand.startNodeId === mStart && cand.endNodeId === mEnd) {
        return (
          sameEndK(cRelS, cand.semiRigidKthetaStart, relS, m.semiRigidKthetaStart) &&
          sameEndK(cRelE, cand.semiRigidKthetaEnd, relE, m.semiRigidKthetaEnd)
        );
      }
      if (cand.startNodeId === mEnd && cand.endNodeId === mStart) {
        return (
          sameEndK(cRelS, cand.semiRigidKthetaStart, relE, m.semiRigidKthetaEnd) &&
          sameEndK(cRelE, cand.semiRigidKthetaEnd, relS, m.semiRigidKthetaStart)
        );
      }
      return false;
    });

    if (!twin) return null;

    const isLeftMember = sLeft || eLeft;
    const leftM = isLeftMember ? m : twin;
    const rightM = isLeftMember ? twin : m;
    const sameTopologicalDir =
      rightM.startNodeId === mirrorNodeId.get(leftM.startNodeId) &&
      rightM.endNodeId === mirrorNodeId.get(leftM.endNodeId);

    leftMemberPairs.push({ left: leftM, right: rightM, sameTopologicalDir });
    pairedMemberIds.add(leftM.id);
    pairedMemberIds.add(rightM.id);
  }

  // Sort crossing beams top-to-bottom or bottom-to-top and assign clean cut node IDs (M, M1, M2...)
  crossingMembers.sort((a, b) => {
    const ya = nodeMap.get(a.leftNodeId)!.y;
    const yb = nodeMap.get(b.leftNodeId)!.y;
    return ya - yb;
  });

  crossingMembers.forEach((cm, idx) => {
    const baseNode = crossingMembers.length === 1 ? 'M' : `M${idx + 1}`;
    cm.cutNodeId = allocateUniqueId(baseNode, usedNodeIds);
    cm.halfMemberId = allocateUniqueId(`${cm.leftNodeId}${cm.cutNodeId}`, usedMemberIds);
  });

  // Identify on-axis nodes vertically anchored via inextensible center columns
  const verticallyAnchoredOnAxisNodes = new Set<string>();
  if (model.ignoreAxialDeformation) {
    for (const id of onAxisNodeIds) {
      const n = nodeMap.get(id)!;
      const [, ry] = getSupportRestraints(n.support);
      if (ry) verticallyAnchoredOnAxisNodes.add(id);
    }
    let changed = true;
    while (changed) {
      changed = false;
      for (const col of centerColumns) {
        if (col.isAxial) continue;
        const relS = getExplicitMemberRelease(col, 'start');
        const relE = getExplicitMemberRelease(col, 'end');
        if (releaseHasAxial(relS) || releaseHasAxial(relE)) continue;
        const aAnch = verticallyAnchoredOnAxisNodes.has(col.startNodeId);
        const bAnch = verticallyAnchoredOnAxisNodes.has(col.endNodeId);
        if (aAnch && !bAnch) {
          verticallyAnchoredOnAxisNodes.add(col.endNodeId);
          changed = true;
        } else if (bAnch && !aAnch) {
          verticallyAnchoredOnAxisNodes.add(col.startNodeId);
          changed = true;
        }
      }
    }
  }

  return {
    axisX,
    nodeMap,
    mirrorNodeId,
    onAxisNodeIds,
    leftNodeIds,
    leftMemberPairs,
    crossingMembers,
    centerColumns,
    verticallyAnchoredOnAxisNodes,
  };
}

/**
 * Compute reflection sign (+1 or -1) of a member load direction when mirrored across vertical axisX.
 */
function memberLoadReflectionSign(
  load: MemberLoad,
  leftMember: FrameMember,
  rightMember: FrameMember,
  nodeMap: Map<string, FrameNode>
): number {
  if (load.type === 'moment' || load.type === 'uniform_moment') return -1;
  if (load.direction === 'global_y' || load.direction === 'global_y_proj') return 1;
  if (load.direction === 'global_x' || load.direction === 'global_x_proj') return -1;
  // local_perp: unit vector along local -y is (sin(alpha), -cos(alpha))
  const ls = nodeMap.get(leftMember.startNodeId)!;
  const le = nodeMap.get(leftMember.endNodeId)!;
  const ll = Math.hypot(le.x - ls.x, le.y - ls.y) || 1;
  const cL = (le.x - ls.x) / ll;
  const sL = (le.y - ls.y) / ll;
  // Mirror of (sL, -cL) across vertical line is (-sL, -cL)
  const nLMirX = -sL;
  const nLMirY = -cL;

  const rs = nodeMap.get(rightMember.startNodeId)!;
  const re = nodeMap.get(rightMember.endNodeId)!;
  const rl = Math.hypot(re.x - rs.x, re.y - rs.y) || 1;
  const cR = (re.x - rs.x) / rl;
  const sR = (re.y - rs.y) / rl;
  const nRX = sR;
  const nRY = -cR;

  const dot = nLMirX * nRX + nLMirY * nRY;
  return dot >= 0 ? 1 : -1;
}

function hasAnyNonZeroLoad(nodalLoads: NodalLoad[], memberLoads: MemberLoad[]): boolean {
  for (const nl of nodalLoads) {
    if (
      Math.abs(nl.fx) > LOAD_TOL ||
      Math.abs(nl.fy) > LOAD_TOL ||
      Math.abs(nl.mz) > LOAD_TOL
    ) {
      return true;
    }
  }
  for (const ml of memberLoads) {
    if (Math.abs(ml.w) > LOAD_TOL || Math.abs(ml.w2 ?? 0) > LOAD_TOL) {
      return true;
    }
  }
  return false;
}

function supportForSymmetricOnAxis(
  orig: SupportType,
  verticallyAnchored: boolean
): SupportType {
  const [, ry] = getSupportRestraints(orig);
  if (ry || verticallyAnchored) return 'fixed';
  return 'guided_y';
}

function supportForAntisymmetricOnAxis(
  orig: SupportType,
  verticallyAnchoredByColumn: boolean
): SupportType {
  const [rx, ry, rz] = getSupportRestraints(orig);
  if (rx && rz) return 'fixed';
  if (rx && !rz) return 'pin';
  if (!rx && rz) return 'guided_x';
  // Neither rx nor rz restrained:
  if (ry) return 'roller_x';
  // Originally free: if anchored vertically by an inextensible center column, keep free so we don't add a redundant axial reaction
  return verticallyAnchoredByColumn ? 'free' : 'roller_x';
}

function buildHalfModelsAndLoads(
  model: FrameModel,
  topo: SymmetryTopology
): {
  symDispModel: FrameModel;
  symForceModel: FrameModel;
  antiModel: FrameModel;
  hasSymLoad: boolean;
  hasAntiLoad: boolean;
  omittedCenterColumnIds: string[];
  halfStiffnessMemberIds: string[];
  decompositionNotes: string[];
} {
  const fUnit = model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const decompositionNotes: string[] = [];

  // Determine which center columns can be omitted in the symmetric half-structure
  // (vertical, inextensible, anchored to ry support, and carrying no transverse load)
  const omittedCenterColumnIds: string[] = [];
  const omittedColSet = new Set<string>();
  const halfStiffnessMemberIds: string[] = [];

  for (const col of topo.centerColumns) {
    halfStiffnessMemberIds.push(col.id);
    const bothAnchored =
      topo.verticallyAnchoredOnAxisNodes.has(col.startNodeId) &&
      topo.verticallyAnchoredOnAxisNodes.has(col.endNodeId);
    const hasAxialMemberLoad = model.memberLoads.some(
      (ml) => ml.memberId === col.id && ml.direction === 'global_y' && Math.abs(ml.w) > LOAD_TOL
    );
    if (bothAnchored && !hasAxialMemberLoad) {
      omittedCenterColumnIds.push(col.id);
      omittedColSet.add(col.id);
    }
  }

  // On-axis nodes referenced by left-side members or non-omitted center columns
  const symReferencedNodeIds = new Set<string>(topo.leftNodeIds);
  for (const p of topo.leftMemberPairs) {
    symReferencedNodeIds.add(p.left.startNodeId);
    symReferencedNodeIds.add(p.left.endNodeId);
  }
  for (const col of topo.centerColumns) {
    if (!omittedColSet.has(col.id)) {
      symReferencedNodeIds.add(col.startNodeId);
      symReferencedNodeIds.add(col.endNodeId);
    }
  }

  const antiReferencedNodeIds = new Set<string>(topo.leftNodeIds);
  for (const p of topo.leftMemberPairs) {
    antiReferencedNodeIds.add(p.left.startNodeId);
    antiReferencedNodeIds.add(p.left.endNodeId);
  }
  for (const col of topo.centerColumns) {
    antiReferencedNodeIds.add(col.startNodeId);
    antiReferencedNodeIds.add(col.endNodeId);
  }

  // Nodes connected to a vertically-anchored center column (excluding base nodes that already have ry)
  const nodesAnchoredByCenterCol = new Set<string>();
  for (const col of topo.centerColumns) {
    for (const nid of [col.startNodeId, col.endNodeId]) {
      const node = topo.nodeMap.get(nid)!;
      const [, ry] = getSupportRestraints(node.support);
      if (!ry && topo.verticallyAnchoredOnAxisNodes.has(nid)) {
        nodesAnchoredByCenterCol.add(nid);
      }
    }
  }

  // Build nodes for symDisp, symForce, and anti
  const symDispNodes: FrameNode[] = [];
  const symForceNodes: FrameNode[] = [];
  const antiNodes: FrameNode[] = [];

  for (const n of model.nodes) {
    if (topo.leftNodeIds.has(n.id)) {
      symDispNodes.push({ ...n });
      symForceNodes.push({ ...n });
      antiNodes.push({ ...n });
    } else if (topo.onAxisNodeIds.has(n.id)) {
      if (symReferencedNodeIds.has(n.id)) {
        const anchored = topo.verticallyAnchoredOnAxisNodes.has(n.id);
        const symSup = supportForSymmetricOnAxis(n.support, anchored);
        const symNode: FrameNode = {
          ...n,
          support: symSup,
          springKx: undefined,
          springKtheta: undefined,
          springKy: symSup === 'guided_y' && n.springKy ? n.springKy / 2 : undefined,
        };
        symDispNodes.push({ ...symNode });
        symForceNodes.push({ ...symNode });
      }
      if (antiReferencedNodeIds.has(n.id)) {
        const antiSup = supportForAntisymmetricOnAxis(
          n.support,
          nodesAnchoredByCenterCol.has(n.id)
        );
        antiNodes.push({
          ...n,
          support: antiSup,
          springKx: n.springKx ? n.springKx / 2 : undefined,
          springKy: undefined,
          springKtheta: n.springKtheta ? n.springKtheta / 2 : undefined,
        });
      }
    }
  }

  // Add cut midpoint nodes for crossing horizontal beams
  for (const cm of topo.crossingMembers) {
    const nl = topo.nodeMap.get(cm.leftNodeId)!;
    symDispNodes.push({
      id: cm.cutNodeId,
      x: topo.axisX,
      y: nl.y,
      support: 'fixed',
    });
    symForceNodes.push({
      id: cm.cutNodeId,
      x: topo.axisX,
      y: nl.y,
      support: 'guided_y',
    });
    antiNodes.push({
      id: cm.cutNodeId,
      x: topo.axisX,
      y: nl.y,
      support: 'roller_x',
    });
  }

  // Build members for symDisp, symForce, and anti
  const symDispMembers: FrameMember[] = [];
  const symForceMembers: FrameMember[] = [];
  const antiMembers: FrameMember[] = [];

  for (const pair of topo.leftMemberPairs) {
    symDispMembers.push({ ...pair.left });
    symForceMembers.push({ ...pair.left });
    antiMembers.push({ ...pair.left });
  }

  for (const cm of topo.crossingMembers) {
    const leftRel = cm.storedLeftToRight
      ? getExplicitMemberRelease(cm.member, 'start')
      : getExplicitMemberRelease(cm.member, 'end');
    const leftSemiK =
      leftRel === 'semi_rigid'
        ? getEffectiveSemiRigidKtheta(
            cm.storedLeftToRight ? cm.member.semiRigidKthetaStart : cm.member.semiRigidKthetaEnd
          )
        : undefined;
    symDispMembers.push({
      id: cm.halfMemberId,
      startNodeId: cm.leftNodeId,
      endNodeId: cm.cutNodeId,
      iRel: cm.member.iRel,
      aRel: cm.member.aRel,
      isRigid: cm.member.isRigid,
      isAxial: cm.member.isAxial,
      releaseStart: leftRel,
      semiRigidKthetaStart: leftSemiK,
      releaseEnd: cm.member.isAxial ? 'hinge' : 'slide_shear',
    });
    symForceMembers.push({
      id: cm.halfMemberId,
      startNodeId: cm.leftNodeId,
      endNodeId: cm.cutNodeId,
      iRel: cm.member.iRel,
      aRel: cm.member.aRel,
      isRigid: cm.member.isRigid,
      isAxial: cm.member.isAxial,
      releaseStart: leftRel,
      semiRigidKthetaStart: leftSemiK,
      releaseEnd: 'rigid',
    });
    antiMembers.push({
      id: cm.halfMemberId,
      startNodeId: cm.leftNodeId,
      endNodeId: cm.cutNodeId,
      iRel: cm.member.iRel,
      aRel: cm.member.aRel,
      isRigid: cm.member.isRigid,
      isAxial: cm.member.isAxial,
      releaseStart: leftRel,
      semiRigidKthetaStart: leftSemiK,
      releaseEnd: 'rigid',
    });
  }

  for (const col of topo.centerColumns) {
    const colRelS = getExplicitMemberRelease(col, 'start');
    const colRelE = getExplicitMemberRelease(col, 'end');
    const halfCol: FrameMember = {
      ...col,
      iRel: col.iRel / 2,
      aRel: col.aRel / 2,
      semiRigidKthetaStart:
        colRelS === 'semi_rigid' ? getEffectiveSemiRigidKtheta(col.semiRigidKthetaStart) / 2 : col.semiRigidKthetaStart,
      semiRigidKthetaEnd:
        colRelE === 'semi_rigid' ? getEffectiveSemiRigidKtheta(col.semiRigidKthetaEnd) / 2 : col.semiRigidKthetaEnd,
    };
    antiMembers.push({ ...halfCol });
    if (!omittedColSet.has(col.id)) {
      symDispMembers.push({ ...halfCol });
      symForceMembers.push({ ...halfCol });
    }
  }

  // Decompose Nodal Loads into Symmetric + Anti-Symmetric
  const symNodalLoads: NodalLoad[] = [];
  const antiNodalLoads: NodalLoad[] = [];
  let nlSeq = 1;

  const sumNodalAt = (nodeId: string) => {
    let fx = 0;
    let fy = 0;
    let mz = 0;
    for (const nl of model.nodalLoads) {
      if (nl.nodeId === nodeId) {
        fx += nl.fx;
        fy += nl.fy;
        mz += nl.mz;
      }
    }
    return { fx, fy, mz };
  };

  for (const leftId of topo.leftNodeIds) {
    const rightId = topo.mirrorNodeId.get(leftId)!;
    const L = sumNodalAt(leftId);
    const R = sumNodalAt(rightId);

    const fxS = cleanZero(0.5 * (L.fx - R.fx), LOAD_TOL);
    const fyS = cleanZero(0.5 * (L.fy + R.fy), LOAD_TOL);
    const mzS = cleanZero(0.5 * (L.mz - R.mz), LOAD_TOL);

    const fxA = cleanZero(0.5 * (L.fx + R.fx), LOAD_TOL);
    const fyA = cleanZero(0.5 * (L.fy - R.fy), LOAD_TOL);
    const mzA = cleanZero(0.5 * (L.mz + R.mz), LOAD_TOL);

    if (Math.abs(fxS) > LOAD_TOL || Math.abs(fyS) > LOAD_TOL || Math.abs(mzS) > LOAD_TOL) {
      symNodalLoads.push({ id: `sym-nl-${nlSeq++}`, nodeId: leftId, fx: fxS, fy: fyS, mz: mzS });
    }
    if (Math.abs(fxA) > LOAD_TOL || Math.abs(fyA) > LOAD_TOL || Math.abs(mzA) > LOAD_TOL) {
      antiNodalLoads.push({ id: `anti-nl-${nlSeq++}`, nodeId: leftId, fx: fxA, fy: fyA, mz: mzA });
    }

    if (
      Math.abs(L.fx) + Math.abs(L.fy) + Math.abs(L.mz) + Math.abs(R.fx) + Math.abs(R.fy) + Math.abs(R.mz) >
      LOAD_TOL
    ) {
      const parts: string[] = [];
      if (Math.abs(fxS) > LOAD_TOL || Math.abs(fxA) > LOAD_TOL) {
        parts.push(`Fₓ：對稱 ${fmtNum(fxS, 2)} ${fUnit}、反對稱 ${fmtNum(fxA, 2)} ${fUnit}`);
      }
      if (Math.abs(fyS) > LOAD_TOL || Math.abs(fyA) > LOAD_TOL) {
        parts.push(`Fᵧ：對稱 ${fmtNum(fyS, 2)} ${fUnit}、反對稱 ${fmtNum(fyA, 2)} ${fUnit}`);
      }
      if (Math.abs(mzS) > LOAD_TOL || Math.abs(mzA) > LOAD_TOL) {
        parts.push(`M：對稱 ${fmtNum(mzS, 2)} ${mUnit}、反對稱 ${fmtNum(mzA, 2)} ${mUnit}`);
      }
      if (parts.length > 0) {
        decompositionNotes.push(`節點 ${leftId}/${rightId} 載重分解 → ${parts.join('；')}`);
      }
    }
  }

  for (const axId of topo.onAxisNodeIds) {
    const A = sumNodalAt(axId);
    if (Math.abs(A.fy) > LOAD_TOL && symReferencedNodeIds.has(axId)) {
      symNodalLoads.push({
        id: `sym-nl-${nlSeq++}`,
        nodeId: axId,
        fx: 0,
        fy: cleanZero(0.5 * A.fy, LOAD_TOL),
        mz: 0,
      });
      decompositionNotes.push(
        `對稱軸節點 ${axId} 垂直力 ${fmtNum(A.fy, 2)} ${fUnit} 為純對稱，半結構承受 ½ = ${fmtNum(0.5 * A.fy, 2)} ${fUnit}`
      );
    }
    if ((Math.abs(A.fx) > LOAD_TOL || Math.abs(A.mz) > LOAD_TOL) && antiReferencedNodeIds.has(axId)) {
      antiNodalLoads.push({
        id: `anti-nl-${nlSeq++}`,
        nodeId: axId,
        fx: cleanZero(0.5 * A.fx, LOAD_TOL),
        fy: 0,
        mz: cleanZero(0.5 * A.mz, LOAD_TOL),
      });
      decompositionNotes.push(
        `對稱軸節點 ${axId} 水平力／力偶為純反對稱，半結構承受 ½（Fₓ=${fmtNum(0.5 * A.fx, 2)} ${fUnit}，M=${fmtNum(0.5 * A.mz, 2)} ${mUnit}）`
      );
    }
  }

  // Decompose Member Loads into Symmetric + Anti-Symmetric
  const symMemberLoads: MemberLoad[] = [];
  const antiMemberLoads: MemberLoad[] = [];
  let mlSeq = 1;

  const pushIfNonZero = (arr: MemberLoad[], load: MemberLoad) => {
    const w = cleanZero(load.w, LOAD_TOL);
    const w2 = load.w2 !== undefined ? cleanZero(load.w2, LOAD_TOL) : undefined;
    if (Math.abs(w) > LOAD_TOL || Math.abs(w2 ?? 0) > LOAD_TOL) {
      arr.push({ ...load, w, w2 });
    }
  };

  // 1. Off-axis left/right member pairs
  for (const pair of topo.leftMemberPairs) {
    const leftId = pair.left.id;
    const rightId = pair.right.id;
    const ls = topo.nodeMap.get(pair.left.startNodeId)!;
    const le = topo.nodeMap.get(pair.left.endNodeId)!;
    const len = Math.hypot(le.x - ls.x, le.y - ls.y);

    const leftLoads = model.memberLoads.filter((ml) => ml.memberId === leftId);
    const rightLoads = model.memberLoads.filter((ml) => ml.memberId === rightId);

    // Quick consolidation for same-type UDL and uniform_moment on left & right (gives crisp textbook values)
    const leftUdls = new Map<string, number>();
    const rightUdls = new Map<string, number>();
    let leftUm = 0;
    let rightUm = 0;
    const otherLeft: MemberLoad[] = [];
    const otherRight: MemberLoad[] = [];

    for (const ml of leftLoads) {
      if (ml.type === 'udl' && !getUdlInterval(ml, len).isPartial) {
        leftUdls.set(ml.direction, (leftUdls.get(ml.direction) ?? 0) + ml.w);
      } else if (ml.type === 'uniform_moment') {
        leftUm += ml.w;
      } else {
        otherLeft.push(ml);
      }
    }
    for (const ml of rightLoads) {
      if (ml.type === 'udl' && !getUdlInterval(ml, len).isPartial) {
        rightUdls.set(ml.direction, (rightUdls.get(ml.direction) ?? 0) + ml.w);
      } else if (ml.type === 'uniform_moment') {
        rightUm += ml.w;
      } else {
        otherRight.push(ml);
      }
    }

    const udlDirs = new Set([...leftUdls.keys(), ...rightUdls.keys()]);
    for (const dir of udlDirs) {
      const wL = leftUdls.get(dir) ?? 0;
      const wR = rightUdls.get(dir) ?? 0;
      const sample: MemberLoad = {
        id: 'tmp',
        memberId: leftId,
        type: 'udl',
        direction: dir as MemberLoad['direction'],
        w: 1,
      };
      const s = memberLoadReflectionSign(sample, pair.left, pair.right, topo.nodeMap);
      const wS = cleanZero(0.5 * (wL + s * wR), LOAD_TOL);
      const wA = cleanZero(0.5 * (wL - s * wR), LOAD_TOL);
      pushIfNonZero(symMemberLoads, {
        id: `sym-ml-${mlSeq++}`,
        memberId: leftId,
        type: 'udl',
        direction: dir as MemberLoad['direction'],
        w: wS,
      });
      pushIfNonZero(antiMemberLoads, {
        id: `anti-ml-${mlSeq++}`,
        memberId: leftId,
        type: 'udl',
        direction: dir as MemberLoad['direction'],
        w: wA,
      });
      if (Math.abs(wL) > LOAD_TOL || Math.abs(wR) > LOAD_TOL) {
        decompositionNotes.push(
          `桿 ${leftId}/${rightId} 均佈載重（${fmtNum(wL, 2)} / ${fmtNum(wR, 2)} ${fUnit}/m）→ 對稱 ${fmtNum(wS, 2)}、反對稱 ${fmtNum(wA, 2)} ${fUnit}/m`
        );
      }
    }

    if (Math.abs(leftUm) > LOAD_TOL || Math.abs(rightUm) > LOAD_TOL) {
      // Uniform moment reflects with sign s = -1 (CW mirrors to CCW)
      const wS = cleanZero(0.5 * (leftUm - rightUm), LOAD_TOL);
      const wA = cleanZero(0.5 * (leftUm + rightUm), LOAD_TOL);
      pushIfNonZero(symMemberLoads, {
        id: `sym-ml-${mlSeq++}`,
        memberId: leftId,
        type: 'uniform_moment',
        direction: 'local_perp',
        w: wS,
      });
      pushIfNonZero(antiMemberLoads, {
        id: `anti-ml-${mlSeq++}`,
        memberId: leftId,
        type: 'uniform_moment',
        direction: 'local_perp',
        w: wA,
      });
      decompositionNotes.push(
        `桿 ${leftId}/${rightId} 均佈彎矩（${fmtNum(leftUm, 2)} / ${fmtNum(rightUm, 2)} ${fUnit}·m/m）→ 對稱 ${fmtNum(wS, 2)}、反對稱 ${fmtNum(wA, 2)} ${fUnit}·m/m`
      );
    }

    // Other member loads (point, linear, moment) on left member
    for (const ml of otherLeft) {
      pushIfNonZero(symMemberLoads, {
        ...ml,
        id: `sym-ml-${mlSeq++}`,
        memberId: leftId,
        w: 0.5 * ml.w,
        w2: ml.w2 !== undefined ? 0.5 * ml.w2 : undefined,
      });
      pushIfNonZero(antiMemberLoads, {
        ...ml,
        id: `anti-ml-${mlSeq++}`,
        memberId: leftId,
        w: 0.5 * ml.w,
        w2: ml.w2 !== undefined ? 0.5 * ml.w2 : undefined,
      });
    }

    // Other member loads on right member -> mirror onto left member
    for (const ml of otherRight) {
      const s = memberLoadReflectionSign(ml, pair.left, pair.right, topo.nodeMap);
      let mappedA: number | undefined;
      let mappedB: number | undefined;
      if (ml.type === 'udl') {
        const iv = getUdlInterval(ml, len);
        if (pair.sameTopologicalDir) {
          mappedA = iv.a;
          mappedB = iv.b;
        } else {
          mappedA = Math.max(0, Math.min(len, len - iv.b));
          mappedB = Math.max(0, Math.min(len, len - iv.a));
        }
      } else {
        mappedA =
          ml.a !== undefined
            ? pair.sameTopologicalDir
              ? ml.a
              : Math.max(0, Math.min(len, len - ml.a))
            : undefined;
      }
      const wStart = ml.type === 'linear' && !pair.sameTopologicalDir ? (ml.w2 ?? 0) : ml.w;
      const wEnd =
        ml.type === 'linear'
          ? !pair.sameTopologicalDir
            ? ml.w
            : (ml.w2 ?? 0)
          : undefined;

      pushIfNonZero(symMemberLoads, {
        ...ml,
        id: `sym-ml-${mlSeq++}`,
        memberId: leftId,
        a: mappedA,
        b: mappedB,
        w: 0.5 * s * wStart,
        w2: wEnd !== undefined ? 0.5 * s * wEnd : undefined,
      });
      pushIfNonZero(antiMemberLoads, {
        ...ml,
        id: `anti-ml-${mlSeq++}`,
        memberId: leftId,
        a: mappedA,
        b: mappedB,
        w: -0.5 * s * wStart,
        w2: wEnd !== undefined ? -0.5 * s * wEnd : undefined,
      });
    }
  }

  // 2. Crossing horizontal beams (cut at midpoint M with half-length L/2)
  for (const cm of topo.crossingMembers) {
    const L = cm.length;
    const Lh = L / 2;
    const loads = model.memberLoads.filter((ml) => ml.memberId === cm.member.id);

    for (const ml of loads) {
      // Normalize to left-to-right horizontal beam orientation
      let dir = ml.direction;
      let w = ml.w;
      let w2 = ml.w2;
      let a = ml.a;
      let b = ml.b;
      if (!cm.storedLeftToRight) {
        if (dir === 'local_perp') {
          w = -w;
          if (w2 !== undefined) w2 = -w2;
        }
        if (ml.type === 'udl') {
          const iv = getUdlInterval(ml, L);
          a = L - iv.b;
          b = L - iv.a;
        } else if (a !== undefined) {
          a = L - a;
        }
        if (ml.type === 'linear') {
          const tmp = w;
          w = w2 ?? 0;
          w2 = tmp;
        }
      }
      if (dir === 'local_perp') dir = 'global_y';

      const s =
        ml.type === 'moment' ||
        ml.type === 'uniform_moment' ||
        dir === 'global_x' ||
        dir === 'global_x_proj'
          ? -1
          : 1;

      if (ml.type === 'udl') {
        const iv = getUdlInterval({ a, b }, L);
        if (!iv.isPartial) {
          if (s === 1) {
            pushIfNonZero(symMemberLoads, {
              id: `sym-ml-${mlSeq++}`,
              memberId: cm.halfMemberId,
              type: 'udl',
              direction: dir,
              w,
            });
            decompositionNotes.push(
              `跨中橫梁 ${cm.member.id} 均佈載重 ${fmtNum(w, 2)} ${fUnit}/m 為純對稱，半梁 ${cm.halfMemberId}（長 ${fmtNum(Lh, 2)} m）承受全值`
            );
          } else {
            pushIfNonZero(antiMemberLoads, {
              id: `anti-ml-${mlSeq++}`,
              memberId: cm.halfMemberId,
              type: 'udl',
              direction: dir,
              w,
            });
          }
        } else {
          // Partial UDL [iv.a, iv.b] split at midpoint Lh into left piece & mirrored right piece
          const leftA = iv.a;
          const leftB = Math.min(iv.b, Lh);
          if (leftB - leftA > 1e-6) {
            pushIfNonZero(symMemberLoads, {
              id: `sym-ml-${mlSeq++}`,
              memberId: cm.halfMemberId,
              type: 'udl',
              direction: dir,
              w: 0.5 * w,
              a: leftA,
              b: leftB,
            });
            pushIfNonZero(antiMemberLoads, {
              id: `anti-ml-${mlSeq++}`,
              memberId: cm.halfMemberId,
              type: 'udl',
              direction: dir,
              w: 0.5 * w,
              a: leftA,
              b: leftB,
            });
          }
          const rightA = Math.max(iv.a, Lh);
          const rightB = iv.b;
          if (rightB - rightA > 1e-6) {
            const mirA = Math.max(0, L - rightB);
            const mirB = Math.min(Lh, L - rightA);
            pushIfNonZero(symMemberLoads, {
              id: `sym-ml-${mlSeq++}`,
              memberId: cm.halfMemberId,
              type: 'udl',
              direction: dir,
              w: 0.5 * s * w,
              a: mirA,
              b: mirB,
            });
            pushIfNonZero(antiMemberLoads, {
              id: `anti-ml-${mlSeq++}`,
              memberId: cm.halfMemberId,
              type: 'udl',
              direction: dir,
              w: -0.5 * s * w,
              a: mirA,
              b: mirB,
            });
          }
          decompositionNotes.push(
            `跨中橫梁 ${cm.member.id} 部分均佈載重 ${fmtNum(w, 2)} ${fUnit}/m [${fmtNum(iv.a, 2)}~${fmtNum(iv.b, 2)} m] 依對稱軸折半分解為對稱＋反對稱工況`
          );
        }
      } else if (ml.type === 'uniform_moment') {
        // Uniform distributed moment across the full span is purely antisymmetric (s = -1)
        pushIfNonZero(antiMemberLoads, {
          id: `anti-ml-${mlSeq++}`,
          memberId: cm.halfMemberId,
          type: 'uniform_moment',
          direction: 'local_perp',
          w,
        });
        decompositionNotes.push(
          `跨中橫梁 ${cm.member.id} 均佈彎矩 ${fmtNum(w, 2)} ${fUnit}·m/m 為純反對稱，半梁 ${cm.halfMemberId}（長 ${fmtNum(Lh, 2)} m）承受全值`
        );
      } else if (ml.type === 'linear') {
        const w1Val = w;
        const w2Val = w2 ?? 0;
        const wm = 0.5 * (w1Val + w2Val);
        pushIfNonZero(symMemberLoads, {
          id: `sym-ml-${mlSeq++}`,
          memberId: cm.halfMemberId,
          type: 'linear',
          direction: dir,
          w: 0.5 * (w1Val + s * w2Val),
          w2: 0.5 * (wm + s * wm),
        });
        pushIfNonZero(antiMemberLoads, {
          id: `anti-ml-${mlSeq++}`,
          memberId: cm.halfMemberId,
          type: 'linear',
          direction: dir,
          w: 0.5 * (w1Val - s * w2Val),
          w2: 0.5 * (wm - s * wm),
        });
      } else if (ml.type === 'point' || ml.type === 'moment') {
        const pos = a ?? Lh;
        if (Math.abs(pos - Lh) < 1e-5) {
          // Exactly at midpoint M
          if (s === 1) {
            pushIfNonZero(symMemberLoads, {
              id: `sym-ml-${mlSeq++}`,
              memberId: cm.halfMemberId,
              type: 'point',
              direction: dir,
              w: 0.5 * w,
              a: Lh,
            });
            decompositionNotes.push(
              `跨中橫梁 ${cm.member.id} 中點集中力 ${fmtNum(w, 2)} ${fUnit} 為純對稱，半梁於截斷端 ${cm.cutNodeId} 承受 ½ = ${fmtNum(0.5 * w, 2)} ${fUnit}`
            );
          } else {
            antiNodalLoads.push({
              id: `anti-nl-${nlSeq++}`,
              nodeId: cm.cutNodeId,
              fx:
                ml.type === 'point' && (dir === 'global_x' || dir === 'global_x_proj')
                  ? cleanZero(0.5 * w, LOAD_TOL)
                  : 0,
              fy: 0,
              mz: ml.type === 'moment' ? cleanZero(0.5 * w, LOAD_TOL) : 0,
            });
            decompositionNotes.push(
              `跨中橫梁 ${cm.member.id} 中點外力偶／水平力為純反對稱，半梁截斷端 ${cm.cutNodeId} 承受 ½`
            );
          }
        } else if (pos < Lh) {
          pushIfNonZero(symMemberLoads, {
            id: `sym-ml-${mlSeq++}`,
            memberId: cm.halfMemberId,
            type: ml.type,
            direction: dir,
            w: 0.5 * w,
            a: pos,
          });
          pushIfNonZero(antiMemberLoads, {
            id: `anti-ml-${mlSeq++}`,
            memberId: cm.halfMemberId,
            type: ml.type,
            direction: dir,
            w: 0.5 * w,
            a: pos,
          });
          decompositionNotes.push(
            `跨中橫梁 ${cm.member.id} 偏心載重（距左端 ${fmtNum(pos, 2)} m）→ 分解為對稱 ½ 與反對稱 ½`
          );
        } else {
          const mirrorPos = Math.max(0, L - pos);
          pushIfNonZero(symMemberLoads, {
            id: `sym-ml-${mlSeq++}`,
            memberId: cm.halfMemberId,
            type: ml.type,
            direction: dir,
            w: 0.5 * s * w,
            a: mirrorPos,
          });
          pushIfNonZero(antiMemberLoads, {
            id: `anti-ml-${mlSeq++}`,
            memberId: cm.halfMemberId,
            type: ml.type,
            direction: dir,
            w: -0.5 * s * w,
            a: mirrorPos,
          });
          decompositionNotes.push(
            `跨中橫梁 ${cm.member.id} 偏心載重（距左端 ${fmtNum(pos, 2)} m）→ 鏡射至半梁 ${fmtNum(mirrorPos, 2)} m，分解為對稱與反對稱`
          );
        }
      }
    }
  }

  // 3. On-axis center column loads
  for (const col of topo.centerColumns) {
    const loads = model.memberLoads.filter((ml) => ml.memberId === col.id);
    for (const ml of loads) {
      if (
        (ml.direction === 'global_y' || ml.direction === 'global_y_proj') &&
        ml.type !== 'moment' &&
        ml.type !== 'uniform_moment'
      ) {
        if (!omittedColSet.has(col.id)) {
          pushIfNonZero(symMemberLoads, {
            ...ml,
            id: `sym-ml-${mlSeq++}`,
            w: 0.5 * ml.w,
            w2: ml.w2 !== undefined ? 0.5 * ml.w2 : undefined,
          });
        }
      } else {
        pushIfNonZero(antiMemberLoads, {
          ...ml,
          id: `anti-ml-${mlSeq++}`,
          w: 0.5 * ml.w,
          w2: ml.w2 !== undefined ? 0.5 * ml.w2 : undefined,
        });
      }
    }
  }

  // Pick a valid displacementQuery node in the left half-structure
  const pickQuery = (nodes: FrameNode[]) => {
    const origId = model.displacementQuery.nodeId;
    if (nodes.some((n) => n.id === origId)) return model.displacementQuery;
    const mirId = topo.mirrorNodeId.get(origId);
    if (mirId && nodes.some((n) => n.id === mirId)) {
      return { nodeId: mirId, dof: model.displacementQuery.dof };
    }
    const freeNode = nodes.find((n) => n.support === 'free') ?? nodes[0];
    return { nodeId: freeNode.id, dof: model.displacementQuery.dof };
  };

  const symDispModel: FrameModel = {
    ...model,
    title: `${model.title}（對稱半結構）`,
    nodes: symDispNodes,
    members: symDispMembers,
    nodalLoads: symNodalLoads,
    memberLoads: symMemberLoads,
    displacementQuery: pickQuery(symDispNodes),
  };

  const symForceModel: FrameModel = {
    ...model,
    title: `${model.title}（對稱半結構）`,
    nodes: symForceNodes,
    members: symForceMembers,
    nodalLoads: symNodalLoads,
    memberLoads: symMemberLoads,
    displacementQuery: pickQuery(symForceNodes),
  };

  const antiModel: FrameModel = {
    ...model,
    title: `${model.title}（反對稱半結構）`,
    nodes: antiNodes,
    members: antiMembers,
    nodalLoads: antiNodalLoads,
    memberLoads: antiMemberLoads,
    displacementQuery: pickQuery(antiNodes),
  };

  return {
    symDispModel,
    symForceModel,
    antiModel,
    hasSymLoad: hasAnyNonZeroLoad(symNodalLoads, symMemberLoads),
    hasAntiLoad: hasAnyNonZeroLoad(antiNodalLoads, antiMemberLoads),
    omittedCenterColumnIds,
    halfStiffnessMemberIds,
    decompositionNotes,
  };
}

function solveHalfStructure(
  kind: 'symmetric' | 'antisymmetric',
  dispModel: FrameModel,
  forceModel: FrameModel,
  cutNodeIds: string[],
  halfStiffnessMemberIds: string[],
  omittedCenterColumnIds: string[]
): SymmetryHalfSolution {
  const femDisp = solveFrameDSM(dispModel);
  const directStiffness = solveDirectStiffness(dispModel, femDisp.members);
  const slopeDeflection = solveSlopeDeflection(dispModel, femDisp.members);
  const momentDistribution = solveMomentDistribution(dispModel, femDisp.members);

  const femForce = kind === 'symmetric' ? solveFrameDSM(forceModel) : femDisp;
  const dispMapForce = new Map<string, { ux: number; uy: number; theta: number }>();
  for (const n of femForce.nodes) {
    dispMapForce.set(n.nodeId, { ux: n.ux, uy: n.uy, theta: n.theta });
  }
  const forceEnergy = solveForceAndEnergy(
    forceModel,
    femForce.members,
    dispMapForce,
    femForce.staticCheck.flexuralIndeterminacy,
    femForce.staticCheck.axialIndeterminacy
  );

  const truss = solveTrussMethods(
    dispModel,
    femDisp.nodes,
    femDisp.members,
    femDisp.staticCheck
  );

  const analysis: FrameAnalysisResult = {
    model: dispModel,
    nodes: femDisp.nodes,
    members: femDisp.members,
    staticCheck: {
      ...femDisp.staticCheck,
      reactionCount: femForce.staticCheck.reactionCount,
      internalHingeEquations: femForce.staticCheck.internalHingeEquations,
      totalStaticIndeterminacy: femForce.staticCheck.totalStaticIndeterminacy,
      staticIndeterminacy: femForce.staticCheck.staticIndeterminacy,
      flexuralIndeterminacy: femForce.staticCheck.flexuralIndeterminacy,
      axialIndeterminacy: femForce.staticCheck.axialIndeterminacy,
    },
    matrixDerivation: femDisp.matrixDerivation,
    directStiffness,
    slopeDeflection,
    momentDistribution,
    forceEnergy,
    truss,
  };

  const dispDofCount = directStiffness.applicable
    ? directStiffness.dofs.length
    : femDisp.staticCheck.kinematicIndeterminacyInext;
  const forceIndeterminacy = forceEnergy.applicable
    ? forceEnergy.indeterminacy
    : femForce.staticCheck.staticIndeterminacy;

  const boundaryParts: string[] = [];
  if (kind === 'symmetric') {
    if (cutNodeIds.length > 0) {
      boundaryParts.push(
        `跨中截斷點 ${cutNodeIds.join('、')}：力法設垂直導向滑動支承（uₓ=0, θ=0, V=0）；位法採修正對稱半梁（K=2EI/L，不增額外位移自由度）`
      );
    }
    if (omittedCenterColumnIds.length > 0) {
      boundaryParts.push(
        `中柱 ${omittedCenterColumnIds.join('、')} 受純軸力無彎矩（M=V=0），頂端改設固定端支承`
      );
    } else if (halfStiffnessMemberIds.length > 0) {
      boundaryParts.push(`對稱軸桿件 ${halfStiffnessMemberIds.join('、')} 取半勁度 ½I 並束制水平位移與轉角`);
    }
    if (boundaryParts.length === 0) {
      boundaryParts.push('對稱軸節點滿足 uₓ = 0、θ = 0');
    }
  } else {
    if (cutNodeIds.length > 0) {
      boundaryParts.push(
        `跨中截斷點 ${cutNodeIds.join('、')} 設水平滾支承（uᵧ=0, M=0），位法自動修正為 K=3EI/(L/2)=6EI/L`
      );
    }
    if (halfStiffnessMemberIds.length > 0) {
      boundaryParts.push(
        `對稱軸中柱 ${halfStiffnessMemberIds.join('、')} 採半勁度 ½I（回算全結構中柱彎矩須乘以 2）`
      );
    }
    if (boundaryParts.length === 0) {
      boundaryParts.push('對稱軸節點滿足 uᵧ = 0（可水平側移與轉動）');
    }
  }

  return {
    kind,
    title: kind === 'symmetric' ? '對稱半結構' : '反對稱半結構',
    axisBoundaryNote: boundaryParts.join('；'),
    dispModel,
    forceModel,
    analysis,
    dispDofCount,
    forceIndeterminacy,
    dispExamFeasible: dispDofCount <= 3,
    forceExamFeasible: forceIndeterminacy <= 3,
    cutNodeIds,
    halfStiffnessMemberIds: kind === 'antisymmetric' ? halfStiffnessMemberIds : [],
    omittedCenterColumnIds: kind === 'symmetric' ? omittedCenterColumnIds : [],
  };
}

/**
 * Analyze structural symmetry, build reduced symmetric/anti-symmetric half-structures,
 * solve them with all methods, verify exact superposition against the full FEM solution,
 * and generate exam feasibility guidance (Force <= 3 redundants, Displacement <= 3 DOFs).
 */
export function analyzeSymmetryReduction(
  model: FrameModel,
  fullMembers: MemberResult[],
  fullDispDofCount: number,
  fullForceIndeterminacy: number
): FrameSymmetryAnalysis {
  const topo = detectVerticalSymmetry(model);

  if (!topo) {
    const dispOk = fullDispDofCount <= 3;
    const forceOk = fullForceIndeterminacy <= 3;
    let rec = '';
    if (dispOk && forceOk) {
      rec = `原結構非對稱，但力法（${fullForceIndeterminacy} 度）與位法（${fullDispDofCount} 次）皆在考場 3 次以內，均可手算求解（未知數較少者優先）。`;
    } else if (dispOk) {
      rec = `原結構非對稱，力法達 ${fullForceIndeterminacy} 度（超出考場 3 度上限），建議考場採位移法（僅 ${fullDispDofCount} 次動不定度）。`;
    } else if (forceOk) {
      rec = `原結構非對稱，位法達 ${fullDispDofCount} 次（超出考場 3 次上限），建議考場採力法（僅 ${fullForceIndeterminacy} 度靜不定度）。`;
    } else {
      rec = `原結構非對稱，且力法（${fullForceIndeterminacy} 度）與位法（${fullDispDofCount} 次）皆超過 3 次考場手算上限。`;
    }
    return {
      isSymmetric: false,
      loadKind: 'asymmetric_structure',
      summaryText: '結構幾何、支承或桿件勁度不具左右對稱性，須以完整原結構分析。',
      fullDispDofCount,
      fullForceIndeterminacy,
      reducedMaxDispDof: fullDispDofCount,
      reducedMaxForceIndeterminacy: fullForceIndeterminacy,
      examRecommendation: rec,
      decompositionNotes: [],
      superpositionRows: [],
      maxSuperpositionError: 0,
    };
  }

  const {
    symDispModel,
    symForceModel,
    antiModel,
    hasSymLoad,
    hasAntiLoad,
    omittedCenterColumnIds,
    halfStiffnessMemberIds,
    decompositionNotes,
  } = buildHalfModelsAndLoads(model, topo);

  const cutNodeIds = topo.crossingMembers.map((c) => c.cutNodeId);
  let loadKind: SymmetryLoadKind = 'general_decomposed';
  if (hasSymLoad && !hasAntiLoad) loadKind = 'pure_symmetric';
  else if (!hasSymLoad && hasAntiLoad) loadKind = 'pure_antisymmetric';
  else if (!hasSymLoad && !hasAntiLoad) loadKind = 'pure_symmetric';

  let symmetricHalf: SymmetryHalfSolution | undefined;
  let antisymmetricHalf: SymmetryHalfSolution | undefined;

  try {
    if (loadKind === 'pure_symmetric' || loadKind === 'general_decomposed') {
      symmetricHalf = solveHalfStructure(
        'symmetric',
        symDispModel,
        symForceModel,
        cutNodeIds,
        halfStiffnessMemberIds,
        omittedCenterColumnIds
      );
    }
    if (loadKind === 'pure_antisymmetric' || loadKind === 'general_decomposed') {
      antisymmetricHalf = solveHalfStructure(
        'antisymmetric',
        antiModel,
        antiModel,
        cutNodeIds,
        halfStiffnessMemberIds,
        []
      );
    }
  } catch {
    // Graceful fallback if half-structure encounters degenerate singular mechanism
    return {
      isSymmetric: false,
      loadKind: 'asymmetric_structure',
      summaryText: '此模型對稱軸邊界條件存在機構奇異，已自動改採完整結構分析。',
      fullDispDofCount,
      fullForceIndeterminacy,
      reducedMaxDispDof: fullDispDofCount,
      reducedMaxForceIndeterminacy: fullForceIndeterminacy,
      examRecommendation: `請參考完整結構分析（力法 ${fullForceIndeterminacy} 度、位法 ${fullDispDofCount} 次）。`,
      decompositionNotes: [],
      superpositionRows: [],
      maxSuperpositionError: 0,
    };
  }

  // Reconstruct full member end moments (CW+) via superposition & verify against full FEM
  const getHalfEndMoment = (
    half: SymmetryHalfSolution | undefined,
    memberId: string
  ): { mij: number; mji: number } => {
    if (!half) return { mij: 0, mji: 0 };
    const mem = half.analysis.members.find((m) => m.memberId === memberId);
    if (!mem) return { mij: 0, mji: 0 };
    return {
      mij: cleanZero(-mem.endForcesLocal[2], 1e-6),
      mji: cleanZero(-mem.endForcesLocal[5], 1e-6),
    };
  };

  const fullMap = new Map(fullMembers.map((m) => [m.memberId, m]));
  const superpositionRows: SymmetrySuperpositionRow[] = [];
  let maxSuperpositionError = 0;

  const checkErr = (memberId: string, fullIJ: number, fullJI: number) => {
    const fm = fullMap.get(memberId);
    if (!fm) return;
    const refIJ = cleanZero(-fm.endForcesLocal[2], 1e-6);
    const refJI = cleanZero(-fm.endForcesLocal[5], 1e-6);
    maxSuperpositionError = Math.max(
      maxSuperpositionError,
      Math.abs(refIJ - fullIJ),
      Math.abs(refJI - fullJI)
    );
  };

  // Left & Right mirror pairs
  for (const pair of topo.leftMemberPairs) {
    const sL = getHalfEndMoment(symmetricHalf, pair.left.id);
    const aL = getHalfEndMoment(antisymmetricHalf, pair.left.id);

    const fullLeftIJ = cleanZero(sL.mij + aL.mij, 1e-6);
    const fullLeftJI = cleanZero(sL.mji + aL.mji, 1e-6);
    checkErr(pair.left.id, fullLeftIJ, fullLeftJI);
    superpositionRows.push({
      memberId: pair.left.id,
      startNodeId: pair.left.startNodeId,
      endNodeId: pair.left.endNodeId,
      category: 'left',
      ruleNote: '左半桿件：M = M_對稱 + M_反對稱',
      symIJ: sL.mij,
      antiIJ: aL.mij,
      fullIJ: fullLeftIJ,
      symJI: sL.mji,
      antiJI: aL.mji,
      fullJI: fullLeftJI,
    });

    const symRIJ = pair.sameTopologicalDir ? -sL.mij : -sL.mji;
    const antiRIJ = pair.sameTopologicalDir ? aL.mij : aL.mji;
    const symRJI = pair.sameTopologicalDir ? -sL.mji : -sL.mij;
    const antiRJI = pair.sameTopologicalDir ? aL.mji : aL.mij;

    const fullRightIJ = cleanZero(symRIJ + antiRIJ, 1e-6);
    const fullRightJI = cleanZero(symRJI + antiRJI, 1e-6);
    checkErr(pair.right.id, fullRightIJ, fullRightJI);
    superpositionRows.push({
      memberId: pair.right.id,
      startNodeId: pair.right.startNodeId,
      endNodeId: pair.right.endNodeId,
      category: 'right_mirror',
      ruleNote: `右半鏡射桿（對應桿 ${pair.left.id}）：M = −M_對稱 + M_反對稱`,
      symIJ: cleanZero(symRIJ, 1e-6),
      antiIJ: cleanZero(antiRIJ, 1e-6),
      fullIJ: fullRightIJ,
      symJI: cleanZero(symRJI, 1e-6),
      antiJI: cleanZero(antiRJI, 1e-6),
      fullJI: fullRightJI,
    });
  }

  // Crossing beams
  for (const cm of topo.crossingMembers) {
    const sH = getHalfEndMoment(symmetricHalf, cm.halfMemberId);
    const aH = getHalfEndMoment(antisymmetricHalf, cm.halfMemberId);

    const symLeft = sH.mij;
    const antiLeft = aH.mij;
    const symRight = -sH.mij;
    const antiRight = aH.mij;

    const symIJ = cm.storedLeftToRight ? symLeft : symRight;
    const antiIJ = cm.storedLeftToRight ? antiLeft : antiRight;
    const symJI = cm.storedLeftToRight ? symRight : symLeft;
    const antiJI = cm.storedLeftToRight ? antiRight : antiLeft;

    const fullIJ = cleanZero(symIJ + antiIJ, 1e-6);
    const fullJI = cleanZero(symJI + antiJI, 1e-6);
    checkErr(cm.member.id, fullIJ, fullJI);
    superpositionRows.push({
      memberId: cm.member.id,
      startNodeId: cm.member.startNodeId,
      endNodeId: cm.member.endNodeId,
      category: 'crossing',
      ruleNote: `跨中橫梁（由半梁 ${cm.halfMemberId} 還原）：左端 M_S+M_A，右端 −M_S+M_A`,
      symIJ: cleanZero(symIJ, 1e-6),
      antiIJ: cleanZero(antiIJ, 1e-6),
      fullIJ,
      symJI: cleanZero(symJI, 1e-6),
      antiJI: cleanZero(antiJI, 1e-6),
      fullJI,
    });
  }

  // Center columns
  for (const col of topo.centerColumns) {
    const aC = getHalfEndMoment(antisymmetricHalf, col.id);
    const fullIJ = cleanZero(2 * aC.mij, 1e-6);
    const fullJI = cleanZero(2 * aC.mji, 1e-6);
    checkErr(col.id, fullIJ, fullJI);
    superpositionRows.push({
      memberId: col.id,
      startNodeId: col.startNodeId,
      endNodeId: col.endNodeId,
      category: 'center_column',
      ruleNote: '對稱軸中柱（半結構採 ½I）：M_對稱 = 0，全柱彎矩 M = 2 × M_反對稱',
      symIJ: 0,
      antiIJ: fullIJ,
      fullIJ,
      symJI: 0,
      antiJI: fullJI,
      fullJI,
    });
  }

  // Reorder superpositionRows to match model.members order
  const rowByMember = new Map(superpositionRows.map((r) => [r.memberId, r]));
  const orderedRows = model.members
    .map((m) => rowByMember.get(m.id))
    .filter((r): r is SymmetrySuperpositionRow => Boolean(r));

  const activeHalves = [symmetricHalf, antisymmetricHalf].filter(
    (h): h is SymmetryHalfSolution => Boolean(h)
  );
  const reducedMaxDispDof = Math.max(...activeHalves.map((h) => h.dispDofCount), 0);
  const reducedMaxForceIndeterminacy = Math.max(
    ...activeHalves.map((h) => h.forceIndeterminacy),
    0
  );

  const loadLabel =
    loadKind === 'pure_symmetric'
      ? '純對稱載重（僅須解對稱半結構）'
      : loadKind === 'pure_antisymmetric'
        ? '純反對稱載重（僅須解反對稱半結構）'
        : '非對稱載重（分解為「對稱半結構 ＋ 反對稱半結構」疊加）';

  const summaryText = `結構對稱軸位於 x = ${fmtNum(topo.axisX, 2)} m，屬${loadLabel}。位法自由度由 ${fullDispDofCount} 降至最多 ${reducedMaxDispDof}，力法靜不定度由 ${fullForceIndeterminacy} 降至最多 ${reducedMaxForceIndeterminacy}。`;

  const recParts: string[] = [];
  if (symmetricHalf) {
    const sPick =
      symmetricHalf.dispDofCount <= symmetricHalf.forceIndeterminacy &&
      symmetricHalf.dispExamFeasible
        ? `位法（${symmetricHalf.dispDofCount} 次）`
        : symmetricHalf.forceExamFeasible
          ? `力法（${symmetricHalf.forceIndeterminacy} 度）`
          : symmetricHalf.dispExamFeasible
            ? `位法（${symmetricHalf.dispDofCount} 次）`
            : `位法 ${symmetricHalf.dispDofCount} 次／力法 ${symmetricHalf.forceIndeterminacy} 度（皆逾 3 次上限）`;
    recParts.push(`對稱半結構建議：${sPick}`);
  }
  if (antisymmetricHalf) {
    const aPick =
      antisymmetricHalf.dispDofCount <= antisymmetricHalf.forceIndeterminacy &&
      antisymmetricHalf.dispExamFeasible
        ? `位法（${antisymmetricHalf.dispDofCount} 次）`
        : antisymmetricHalf.forceExamFeasible
          ? `力法（${antisymmetricHalf.forceIndeterminacy} 度）`
          : antisymmetricHalf.dispExamFeasible
            ? `位法（${antisymmetricHalf.dispDofCount} 次）`
            : `位法 ${antisymmetricHalf.dispDofCount} 次／力法 ${antisymmetricHalf.forceIndeterminacy} 度（皆逾 3 次上限）`;
    recParts.push(`反對稱半結構建議：${aPick}`);
  }

  return {
    isSymmetric: true,
    axisX: topo.axisX,
    loadKind,
    summaryText,
    fullDispDofCount,
    fullForceIndeterminacy,
    reducedMaxDispDof,
    reducedMaxForceIndeterminacy,
    examRecommendation: recParts.join('；'),
    decompositionNotes,
    symmetricHalf,
    antisymmetricHalf,
    superpositionRows: orderedRows,
    maxSuperpositionError: cleanZero(maxSuperpositionError, 1e-8),
  };
}
