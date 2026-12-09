import type {
  FrameModel,
  MemberResult,
  NodeResult,
  SupportType,
} from '../types/frame';
import { getSupportRestraints, solveFrameDSM } from './femEngine';
import { cleanZero, solveLinearSystem } from './matrixMath';

export type RedundantPreference = 'external_first' | 'internal_first' | 'custom';

export interface RedundantCandidate {
  id: string; // e.g. "bar:AC" or "sup:E:rx" or "sup:E:ry"
  kind: 'internal_bar' | 'support_rx' | 'support_ry';
  targetId: string; // memberId or nodeId
  label: string;
}

export interface TrussCastiglianoEffects {
  /** Thermal expansion coefficient alpha (1/°C), default 1.2e-5 (steel) */
  alpha: number;
  /** Prescribed support displacements per nodeId: dx/dy in mm (right+/up+), thetaMrad in mrad (CCW+, beams/frames) */
  supportDisplacementsMm: Record<string, { dx: number; dy: number; thetaMrad?: number }>;
  /** Fabrication length error per memberId in mm (too long +, too short -) */
  memberErrorsMm: Record<string, number>;
  /** Uniform average temperature change per memberId in °C (heating +, cooling -) */
  memberTempC: Record<string, number>;
  /** Section temperature gradient ΔT_g = T_bottom - T_top in °C (positive = bottom hotter -> positive curvature) */
  memberTempGradC?: Record<string, number>;
  /** Section depth h per memberId in m (default 0.5 m when ΔT_g is non-zero) */
  memberDepthM?: Record<string, number>;
}

export interface TrussCastiglianoConfig {
  preference: RedundantPreference;
  customIds: string[];
  effects: TrussCastiglianoEffects;
}

export const DEFAULT_TRUSS_CASTIGLIANO_CONFIG: TrussCastiglianoConfig = {
  preference: 'external_first',
  customIds: [],
  effects: {
    alpha: 1.2e-5,
    supportDisplacementsMm: {},
    memberErrorsMm: {},
    memberTempC: {},
    memberTempGradC: {},
    memberDepthM: {},
  },
};

export interface TrussCastiglianoRedundantResult {
  index: number;
  symbol: string;
  candidate: RedundantCandidate;
  /** Unit axial force n_{e,k} in every member (keyed by memberId) */
  unitForces: Record<string, number>;
  /** Unit support reactions r_{p,k} at every support node (keyed by nodeId) */
  unitReactions: Record<string, { rx: number; ry: number }>;
  /** Solved redundant force X_k (kN or tf) */
  solvedValue: number;
}

export interface TrussCastiglianoMemberRow {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  length: number;
  EA: number;
  n0: number;
  unitForces: number[]; // n_{e,1}, ..., n_{e,s}
  tempStrainLen: number; // alpha * dT * L (m)
  errorLen: number; // e0 (m)
  finalForce: number;
  state: 'T' | 'C' | '0';
  totalElongation: number; // NL/EA + alpha*dT*L + e0 (m)
}

export interface TrussCastiglianoResult {
  applicable: boolean;
  reason?: string;
  indeterminacy: number;
  /** All possible redundant candidates for custom selection */
  allCandidates: RedundantCandidate[];
  /** Chosen s independent redundants */
  redundants: TrussCastiglianoRedundantResult[];
  /** Primary determinate truss forces N_0 */
  primaryForces: Record<string, number>;
  /** Primary determinate truss reactions */
  primaryReactions: Record<string, { rx: number; ry: number }>;
  /** Flexibility matrix F (s x s) in m / forceUnit */
  flexMatrix: number[][];
  /** Component vectors (length s, in m) */
  deltaLoad: number[];
  deltaTemp: number[];
  deltaError: number[];
  deltaSupport: number[];
  /** Right-hand side of F * X = rhs (in m) */
  rhs: number[];
  /** Solved redundant vector X (length s) */
  solvedX: number[];
  /** Final member summary rows */
  memberRows: TrussCastiglianoMemberRow[];
  /** Final support reactions including all effects */
  finalReactions: Array<{
    nodeId: string;
    support: SupportType;
    rx: number;
    ry: number;
  }>;
  /** Equilibrium check residuals of final reactions + external loads */
  equilibriumResidual: { sumFx: number; sumFy: number; sumMz: number };
}

function forceState(val: number): 'T' | 'C' | '0' {
  if (Math.abs(val) < 1e-3) return '0';
  return val > 0 ? 'T' : 'C';
}

export function listTrussRedundantCandidates(
  model: FrameModel,
  members: MemberResult[]
): RedundantCandidate[] {
  const candidates: RedundantCandidate[] = [];

  // 1. External geometric redundants (support Rx / Ry), ordered rightmost first
  const sortedSupports = [...model.nodes]
    .filter((n) => n.support !== 'free')
    .sort((a, b) => b.x - a.x || b.y - a.y);

  for (const sn of sortedSupports) {
    const [rx, ry] = getSupportRestraints(sn.support);
    if (rx) {
      candidates.push({
        id: `sup:${sn.id}:rx`,
        kind: 'support_rx',
        targetId: sn.id,
        label: `外幾何贅力：節點 ${sn.id} 水平反力 R_${sn.id}x`,
      });
    }
    if (ry) {
      candidates.push({
        id: `sup:${sn.id}:ry`,
        kind: 'support_ry',
        targetId: sn.id,
        label: `外幾何贅力：節點 ${sn.id} 垂直反力 R_${sn.id}y`,
      });
    }
  }

  // 2. Internal geometric redundants (axial bars), diagonals first
  const isDiag = (m: MemberResult) => Math.abs(m.cos) > 0.1 && Math.abs(m.sin) > 0.1;
  const sortedBars = [...members].sort((a, b) => {
    const da = isDiag(a) ? 0 : 1;
    const db = isDiag(b) ? 0 : 1;
    if (da !== db) return da - db;
    return b.length - a.length;
  });

  for (const m of sortedBars) {
    candidates.push({
      id: `bar:${m.memberId}`,
      kind: 'internal_bar',
      targetId: m.memberId,
      label: `內幾何贅力：桿件 ${m.memberId} 軸力 N_${m.memberId}`,
    });
  }

  return candidates;
}

export function solveTrussGeneralizedCastigliano(
  model: FrameModel,
  nodes: NodeResult[],
  members: MemberResult[],
  preference: RedundantPreference,
  customCandidateIds: string[],
  effects: TrussCastiglianoEffects
): TrussCastiglianoResult {
  const nodeCount = nodes.length;
  const memberCount = members.length;
  const reactionCount = nodes.reduce((acc, n) => {
    const [rx, ry] = getSupportRestraints(n.support);
    return acc + (rx ? 1 : 0) + (ry ? 1 : 0);
  }, 0);
  const indeterminacy = memberCount + reactionCount - 2 * nodeCount;

  const isPureTruss =
    memberCount >= 2 &&
    model.memberLoads.length === 0 &&
    members.every((m) => m.isAxial || (m.hingeStart && m.hingeEnd));

  const allCandidates = isPureTruss ? listTrussRedundantCandidates(model, members) : [];

  const emptyResult = (reason: string): TrussCastiglianoResult => ({
    applicable: false,
    reason,
    indeterminacy,
    allCandidates,
    redundants: [],
    primaryForces: {},
    primaryReactions: {},
    flexMatrix: [],
    deltaLoad: [],
    deltaTemp: [],
    deltaError: [],
    deltaSupport: [],
    rhs: [],
    solvedX: [],
    memberRows: [],
    finalReactions: [],
    equilibriumResidual: { sumFx: 0, sumFy: 0, sumMz: 0 },
  });

  if (!isPureTruss) {
    return emptyResult('廣義卡二定理桁架求解器僅適用於純平面桁架結構（全桿件為軸力桿且無桿件內載重）。');
  }
  if (indeterminacy <= 0) {
    return emptyResult(
      '此桁架為靜定桁架（s = 0），無多餘贅力；溫差、製作誤差與支承變位僅引起剛體／自由變形，不產生額外自應力。若要練習靜不定桁架，請在「快速建立器 → 桁架」選擇「交叉斜桿 (X-Braced)」或「雙鉸支承」。'
    );
  }
  if (indeterminacy > 8) {
    return emptyResult(`此桁架靜不定度 s = ${indeterminacy} 超過手算推導上限（8 次），請使用傳統結構矩陣法。`);
  }

  const memberById = new Map(members.map((m) => [m.memberId, m]));
  const nodeById = new Map(nodes.map((n) => [n.nodeId, n]));

  const buildPrimaryModel = (
    removedBars: Set<string>,
    releasedSupports: Map<string, Set<'rx' | 'ry'>>,
    customNodalLoads?: FrameModel['nodalLoads']
  ): FrameModel => {
    const nextNodes = model.nodes.map((n) => {
      const relSet = releasedSupports.get(n.id);
      if (!relSet || relSet.size === 0) return n;
      const [rx, ry] = getSupportRestraints(n.support);
      const keepRx = rx && !relSet.has('rx');
      const keepRy = ry && !relSet.has('ry');
      const nextSupport: SupportType =
        keepRx && keepRy ? 'pin' : keepRx ? 'roller_y' : keepRy ? 'roller_x' : 'free';
      return { ...n, support: nextSupport };
    });
    const nextMembers = model.members.filter((m) => !removedBars.has(m.id));
    return {
      ...model,
      ignoreAxialDeformation: false,
      nodes: nextNodes,
      members: nextMembers,
      nodalLoads: customNodalLoads ?? model.nodalLoads,
      memberLoads: [],
    };
  };

  const checkCandidateValid = (
    cand: RedundantCandidate,
    removedBars: Set<string>,
    releasedSupports: Map<string, Set<'rx' | 'ry'>>
  ): boolean => {
    const nextBars = new Set(removedBars);
    const nextSup = new Map<string, Set<'rx' | 'ry'>>();
    for (const [k, v] of releasedSupports.entries()) nextSup.set(k, new Set(v));

    if (cand.kind === 'internal_bar') {
      const bar = memberById.get(cand.targetId);
      if (!bar) return false;
      // Ensure removing this bar does not leave a free node with degree < 2
      const degOk = [bar.startNodeId, bar.endNodeId].every((nid) => {
        const nd = nodeById.get(nid);
        if (!nd || nd.support !== 'free') return true;
        const remainingDeg = model.members.filter(
          (mb) =>
            !nextBars.has(mb.id) &&
            mb.id !== cand.targetId &&
            (mb.startNodeId === nid || mb.endNodeId === nid)
        ).length;
        return remainingDeg >= 2;
      });
      if (!degOk) return false;
      nextBars.add(cand.targetId);
    } else {
      const set = nextSup.get(cand.targetId) ?? new Set<'rx' | 'ry'>();
      set.add(cand.kind === 'support_rx' ? 'rx' : 'ry');
      nextSup.set(cand.targetId, set);
    }

    try {
      solveFrameDSM(buildPrimaryModel(nextBars, nextSup, []));
      return true;
    } catch {
      return false;
    }
  };

  const removedBars = new Set<string>();
  const releasedSupports = new Map<string, Set<'rx' | 'ry'>>();
  const chosen: RedundantCandidate[] = [];

  if (preference === 'custom') {
    if (customCandidateIds.length !== indeterminacy) {
      return emptyResult(
        `此桁架為 ${indeterminacy} 次靜不定，請剛好勾選 ${indeterminacy} 個外／內幾何贅力（目前已選 ${customCandidateIds.length} 個）。`
      );
    }
    const candMap = new Map(allCandidates.map((c) => [c.id, c]));
    for (const cid of customCandidateIds) {
      const cand = candMap.get(cid);
      if (!cand) return emptyResult(`找不到指定的贅力項目：${cid}`);
      if (!checkCandidateValid(cand, removedBars, releasedSupports)) {
        return emptyResult(
          `所選贅力組合（含「${cand.label}」）會使基本靜定結構形成幾何不穩定機構，請改選其他獨立贅力。`
        );
      }
      chosen.push(cand);
      if (cand.kind === 'internal_bar') {
        removedBars.add(cand.targetId);
      } else {
        const set = releasedSupports.get(cand.targetId) ?? new Set<'rx' | 'ry'>();
        set.add(cand.kind === 'support_rx' ? 'rx' : 'ry');
        releasedSupports.set(cand.targetId, set);
      }
    }
  } else {
    const extCands = allCandidates.filter((c) => c.kind !== 'internal_bar');
    const intCands = allCandidates.filter((c) => c.kind === 'internal_bar');
    const ordered =
      preference === 'external_first' ? [...extCands, ...intCands] : [...intCands, ...extCands];

    for (const cand of ordered) {
      if (chosen.length >= indeterminacy) break;
      if (checkCandidateValid(cand, removedBars, releasedSupports)) {
        chosen.push(cand);
        if (cand.kind === 'internal_bar') {
          removedBars.add(cand.targetId);
        } else {
          const set = releasedSupports.get(cand.targetId) ?? new Set<'rx' | 'ry'>();
          set.add(cand.kind === 'support_rx' ? 'rx' : 'ry');
          releasedSupports.set(cand.targetId, set);
        }
      }
    }
  }

  if (chosen.length !== indeterminacy) {
    return emptyResult('無法自動選出足夠的獨立幾何贅力，請嘗試手動指定贅力組合。');
  }

  // 1. Solve primary determinate truss under actual external nodal loads -> N_0 and primary reactions
  const res0 = solveFrameDSM(buildPrimaryModel(removedBars, releasedSupports));
  const primaryForces: Record<string, number> = {};
  for (const m of members) {
    const rm = res0.members.find((x) => x.memberId === m.memberId);
    primaryForces[m.memberId] = rm ? cleanZero(rm.samples[0]?.N ?? 0, 1e-6) : 0;
  }
  const primaryReactions: Record<string, { rx: number; ry: number }> = {};
  for (const nr of res0.nodes) {
    primaryReactions[nr.nodeId] = {
      rx: cleanZero(nr.rx, 1e-6),
      ry: cleanZero(nr.ry, 1e-6),
    };
  }

  // 2. Solve unit load case X_k = 1 for each redundant k
  const redundants: TrussCastiglianoRedundantResult[] = [];
  for (let k = 0; k < chosen.length; k++) {
    const cand = chosen[k];
    const unitForces: Record<string, number> = {};
    for (const m of members) unitForces[m.memberId] = 0;
    const unitReactions: Record<string, { rx: number; ry: number }> = {};
    for (const n of nodes) unitReactions[n.nodeId] = { rx: 0, ry: 0 };

    if (cand.kind === 'internal_bar') {
      const bar = memberById.get(cand.targetId)!;
      const ni = nodeById.get(bar.startNodeId)!;
      const nj = nodeById.get(bar.endNodeId)!;
      const dx = nj.x - ni.x;
      const dy = nj.y - ni.y;
      const L = Math.hypot(dx, dy) || 1;
      const ux = dx / L;
      const uy = dy / L;
      const unitLoads: FrameModel['nodalLoads'] = [
        { id: `gc-${k}-i`, nodeId: bar.startNodeId, fx: ux, fy: uy, mz: 0 },
        { id: `gc-${k}-j`, nodeId: bar.endNodeId, fx: -ux, fy: -uy, mz: 0 },
      ];
      const uRes = solveFrameDSM(buildPrimaryModel(removedBars, releasedSupports, unitLoads));
      for (const rm of uRes.members) {
        unitForces[rm.memberId] = cleanZero(rm.samples[0]?.N ?? 0, 1e-6);
      }
      unitForces[bar.memberId] = 1;
      for (const nr of uRes.nodes) {
        unitReactions[nr.nodeId] = {
          rx: cleanZero(nr.rx, 1e-6),
          ry: cleanZero(nr.ry, 1e-6),
        };
      }
    } else {
      const isRx = cand.kind === 'support_rx';
      const unitLoads: FrameModel['nodalLoads'] = [
        {
          id: `gc-${k}-s`,
          nodeId: cand.targetId,
          fx: isRx ? 1 : 0,
          fy: isRx ? 0 : 1,
          mz: 0,
        },
      ];
      const uRes = solveFrameDSM(buildPrimaryModel(removedBars, releasedSupports, unitLoads));
      for (const rm of uRes.members) {
        unitForces[rm.memberId] = cleanZero(rm.samples[0]?.N ?? 0, 1e-6);
      }
      for (const nr of uRes.nodes) {
        unitReactions[nr.nodeId] = {
          rx: cleanZero(nr.rx, 1e-6),
          ry: cleanZero(nr.ry, 1e-6),
        };
      }
      // The released support itself carries the unit redundant reaction +1
      if (isRx) {
        unitReactions[cand.targetId].rx += 1;
      } else {
        unitReactions[cand.targetId].ry += 1;
      }
    }

    redundants.push({
      index: k + 1,
      symbol: `X_${k + 1}`,
      candidate: cand,
      unitForces,
      unitReactions,
      solvedValue: 0,
    });
  }

  // 3. Assemble Generalized Castigliano's 2nd Theorem linear system:
  //    sum_j f_{ij} X_j + deltaLoad_i + deltaTemp_i + deltaError_i = deltaSupport_i
  const s = redundants.length;
  const flexMatrix: number[][] = Array.from({ length: s }, () => Array(s).fill(0));
  const deltaLoad: number[] = Array(s).fill(0);
  const deltaTemp: number[] = Array(s).fill(0);
  const deltaError: number[] = Array(s).fill(0);
  const deltaSupport: number[] = Array(s).fill(0);
  const alpha = effects.alpha;

  for (let i = 0; i < s; i++) {
    let dL = 0;
    let dT = 0;
    let dE = 0;
    for (const m of members) {
      const ni = redundants[i].unitForces[m.memberId] ?? 0;
      const flexCoeff = m.length / m.EA;
      dL += (primaryForces[m.memberId] ?? 0) * ni * flexCoeff;

      const dTempC = effects.memberTempC[m.memberId] ?? 0;
      const errM = (effects.memberErrorsMm[m.memberId] ?? 0) / 1000;
      dT += alpha * dTempC * m.length * ni;
      dE += errM * ni;

      for (let j = 0; j < s; j++) {
        const nj = redundants[j].unitForces[m.memberId] ?? 0;
        flexMatrix[i][j] += ni * nj * flexCoeff;
      }
    }

    let dSup = 0;
    for (const n of nodes) {
      if (n.support === 'free') continue;
      const disp = effects.supportDisplacementsMm[n.nodeId];
      if (!disp) continue;
      const dxM = (disp.dx ?? 0) / 1000;
      const dyM = (disp.dy ?? 0) / 1000;
      const ur = redundants[i].unitReactions[n.nodeId] ?? { rx: 0, ry: 0 };
      dSup += ur.rx * dxM + ur.ry * dyM;
    }

    deltaLoad[i] = dL;
    deltaTemp[i] = dT;
    deltaError[i] = dE;
    deltaSupport[i] = dSup;
  }

  const rhs = Array.from(
    { length: s },
    (_, i) => deltaSupport[i] - deltaLoad[i] - deltaTemp[i] - deltaError[i]
  );

  const solvedXRaw = solveLinearSystem(flexMatrix, rhs);
  if (!solvedXRaw) {
    return emptyResult('廣義卡二柔度矩陣奇異，無法求解，請確認贅力組合是否線性獨立。');
  }

  const solvedX = solvedXRaw.map((v) => cleanZero(v, 1e-4));
  for (let k = 0; k < s; k++) {
    redundants[k].solvedValue = solvedX[k];
  }

  // 4. Superpose final member axial forces & total elongations
  const memberRows: TrussCastiglianoMemberRow[] = members.map((m) => {
    const n0 = primaryForces[m.memberId] ?? 0;
    const uList = redundants.map((r) => r.unitForces[m.memberId] ?? 0);
    let totalN = n0;
    for (let k = 0; k < s; k++) {
      totalN += uList[k] * solvedXRaw[k];
    }
    const finalForce = cleanZero(totalN, 1e-4);
    const dTempC = effects.memberTempC[m.memberId] ?? 0;
    const tempStrainLen = alpha * dTempC * m.length;
    const errorLen = (effects.memberErrorsMm[m.memberId] ?? 0) / 1000;
    const totalElongation = (finalForce * m.length) / m.EA + tempStrainLen + errorLen;

    return {
      memberId: m.memberId,
      startNodeId: m.startNodeId,
      endNodeId: m.endNodeId,
      length: m.length,
      EA: m.EA,
      n0: cleanZero(n0, 1e-4),
      unitForces: uList.map((u) => cleanZero(u, 1e-5)),
      tempStrainLen,
      errorLen,
      finalForce,
      state: forceState(finalForce),
      totalElongation,
    };
  });

  // 5. Superpose final support reactions & check global static equilibrium
  const finalReactions = nodes
    .filter((n) => n.support !== 'free')
    .map((n) => {
      const p0 = primaryReactions[n.nodeId] ?? { rx: 0, ry: 0 };
      let rx = p0.rx;
      let ry = p0.ry;
      for (let k = 0; k < s; k++) {
        const ur = redundants[k].unitReactions[n.nodeId] ?? { rx: 0, ry: 0 };
        rx += ur.rx * solvedXRaw[k];
        ry += ur.ry * solvedXRaw[k];
      }
      return {
        nodeId: n.nodeId,
        support: n.support,
        rx: cleanZero(rx, 1e-4),
        ry: cleanZero(ry, 1e-4),
      };
    });

  let sumFx = 0;
  let sumFy = 0;
  let sumMz = 0;
  for (const nl of model.nodalLoads) {
    const nd = nodeById.get(nl.nodeId);
    if (!nd) continue;
    sumFx += nl.fx;
    sumFy += nl.fy;
    sumMz += nd.x * nl.fy - nd.y * nl.fx;
  }
  for (const r of finalReactions) {
    const nd = nodeById.get(r.nodeId);
    if (!nd) continue;
    sumFx += r.rx;
    sumFy += r.ry;
    sumMz += nd.x * r.ry - nd.y * r.rx;
  }

  return {
    applicable: true,
    indeterminacy,
    allCandidates,
    redundants,
    primaryForces,
    primaryReactions,
    flexMatrix,
    deltaLoad,
    deltaTemp,
    deltaError,
    deltaSupport,
    rhs,
    solvedX,
    memberRows,
    finalReactions,
    equilibriumResidual: {
      sumFx: cleanZero(sumFx, 1e-6),
      sumFy: cleanZero(sumFy, 1e-6),
      sumMz: cleanZero(sumMz, 1e-6),
    },
  };
}
