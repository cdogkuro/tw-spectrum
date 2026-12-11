import type {
  FrameModel,
  MemberResult,
  SlopeDeflectionDerivation,
  SlopeDeflectionMemberEq,
  SwayModeInfo,
} from '../types/frame';
import {
  computeMemberFlexuralParams,
  getActiveNodeSprings,
  getSupportRestraints,
  getUdlInterval,
  releaseHasAxial,
  releaseHasShear,
  resolveMemberEndReleases,
  solveFrameDSM,
} from './femEngine';
import {
  cleanZero,
  computeNullspaceBasis,
  computeNullspaceWithFreeCols,
  fmtNum,
  fmtSigned,
  solveLinearSystem,
  zeros,
} from './matrixMath';
import { buildMemberFemDetail } from './femDetailBuilder';

/**
 * Extract exact independent inextensible sway modes of a 2D plane frame.
 * Normalizes each mode so the largest horizontal (or vertical) translation is +1.
 */
export function extractSwayModes(model: FrameModel, members: MemberResult[]): SwayModeInfo[] {
  const nodeIdx = new Map<string, number>();
  model.nodes.forEach((n, i) => nodeIdx.set(n.id, i));
  const numCols = model.nodes.length * 2;
  const rows: number[][] = [];

  // Support translational restraints
  model.nodes.forEach((node, idx) => {
    const [rx, ry] = getSupportRestraints(node.support);
    if (rx) {
      const r = new Array<number>(numCols).fill(0);
      r[idx * 2] = 1;
      rows.push(r);
    }
    if (ry) {
      const r = new Array<number>(numCols).fill(0);
      r[idx * 2 + 1] = 1;
      rows.push(r);
    }
  });

  // Axial inextensibility for each member (skip members with axial release OR axial-force members which deform axially!)
  for (const m of members) {
    if (m.isAxial || releaseHasAxial(m.releaseStart) || releaseHasAxial(m.releaseEnd)) continue;
    const ni = nodeIdx.get(m.startNodeId);
    const nj = nodeIdx.get(m.endNodeId);
    if (ni === undefined || nj === undefined) continue;
    const r = new Array<number>(numCols).fill(0);
    r[ni * 2] = -m.cos;
    r[ni * 2 + 1] = -m.sin;
    r[nj * 2] = m.cos;
    r[nj * 2 + 1] = m.sin;
    rows.push(r);
  }

  const rawBasis = computeNullspaceBasis(rows, numCols);
  if (rawBasis.length === 0) return [];

  // Normalize each basis vector cleanly (prefer positive +X roof/top displacement = 1)
  return rawBasis.map((vec, modeIdx) => {
    let bestAmp = 0;
    let bestSigned = 1;
    for (let i = 0; i < model.nodes.length; i++) {
      const ux = vec[i * 2];
      if (Math.abs(ux) > bestAmp + 1e-6) {
        bestAmp = Math.abs(ux);
        bestSigned = ux;
      }
    }
    if (bestAmp < 1e-6) {
      for (let i = 0; i < vec.length; i++) {
        if (Math.abs(vec[i]) > bestAmp + 1e-6) {
          bestAmp = Math.abs(vec[i]);
          bestSigned = vec[i];
        }
      }
    }
    const scale = Math.abs(bestSigned) > 1e-9 ? 1 / bestSigned : 1;
    const norm = vec.map((v) => cleanZero(v * scale, 1e-8));

    const nodalPattern: Record<string, { ux: number; uy: number }> = {};
    const movedNodes: string[] = [];
    model.nodes.forEach((n, i) => {
      const ux = norm[i * 2];
      const uy = norm[i * 2 + 1];
      nodalPattern[n.id] = { ux, uy };
      if (Math.abs(ux) > 1e-5 || Math.abs(uy) > 1e-5) {
        movedNodes.push(n.id);
      }
    });

    const memberChordRotations: Record<string, number> = {};
    for (const m of members) {
      const pi = nodalPattern[m.startNodeId] ?? { ux: 0, uy: 0 };
      const pj = nodalPattern[m.endNodeId] ?? { ux: 0, uy: 0 };
      const vi = -m.sin * pi.ux + m.cos * pi.uy;
      const vj = -m.sin * pj.ux + m.cos * pj.uy;
      // Clockwise (CW+) chord rotation convention: psi_CW = (v_i - v_j) / L
      memberChordRotations[m.memberId] = cleanZero((vi - vj) / m.length, 1e-9);
    }

    const symbol = rawBasis.length === 1 ? '\\Delta' : `\\Delta_${modeIdx + 1}`;
    const desc =
      movedNodes.length > 0
        ? `獨立側移模態 ${modeIdx + 1}（受影響節點：${movedNodes.join('、')}）`
        : `獨立側移模態 ${modeIdx + 1}`;

    return {
      index: modeIdx,
      symbol,
      description: desc,
      nodalPattern,
      memberChordRotations,
    };
  });
}

export interface RigidKinematicReductionResult {
  hasRigidConstraints: boolean;
  /** Basis vectors in unreduced space [rot_0..rot_{nRot-1}, sway_0..sway_{nSway-1}] */
  basis: number[][];
  /** Column index in unreduced space corresponding to each basis vector */
  freeCols: number[];
  /** Human-readable rigid constraint notes */
  constraintNotes: string[];
  /** Reduced generalized sway modes (for basis vectors with freeCols[k] >= nRot) */
  reducedSwayModes: Array<{
    basisColIndex: number;
    mode: SwayModeInfo;
    coupledRotations: Array<{ nodeId: string; coeff: number }>;
  }>;
}

/**
 * Reduce kinematic unknowns [theta_1..theta_{nRot}, Delta_1..Delta_{nSway}] by enforcing
 * zero-curvature rigid-body kinematic constraints on all EI = infinity members.
 */
export function buildRigidKinematicReduction(
  model: FrameModel,
  members: MemberResult[],
  freeRotNodes: string[],
  rotIndexMap: Map<string, number>,
  swayModes: SwayModeInfo[],
  effHingeMap?: Map<string, { start: boolean; end: boolean }>
): RigidKinematicReductionResult {
  const nRot = freeRotNodes.length;
  const nSway = swayModes.length;
  const nUnk = nRot + nSway;
  const cRows: number[][] = [];
  const constraintNotes: string[] = [];

  for (const m of members) {
    if (!m.isRigid) continue;
    const h = effHingeMap?.get(m.memberId) ?? { start: m.hingeStart, end: m.hingeEnd };
    const isShearRel = releaseHasShear(m.releaseStart) || releaseHasShear(m.releaseEnd);

    if (isShearRel) {
      if (!h.start && !h.end) {
        const row = new Array<number>(nUnk).fill(0);
        const rI = rotIndexMap.get(m.startNodeId);
        const rJ = rotIndexMap.get(m.endNodeId);
        if (rI !== undefined) row[rI] += 1;
        if (rJ !== undefined) row[rJ] -= 1;
        if (row.some((v) => Math.abs(v) > 1e-9)) cRows.push(row);
        constraintNotes.push(
          `剛性滑接桿 ${m.memberId} (EI=∞)：θ_${m.startNodeId} = θ_${m.endNodeId}`
        );
      }
    } else {
      if (!h.start) {
        const row = new Array<number>(nUnk).fill(0);
        const rI = rotIndexMap.get(m.startNodeId);
        if (rI !== undefined) row[rI] += 1;
        for (let s = 0; s < nSway; s++) {
          row[nRot + s] -= swayModes[s].memberChordRotations[m.memberId] ?? 0;
        }
        if (row.some((v) => Math.abs(v) > 1e-9)) cRows.push(row);
      }
      if (!h.end) {
        const row = new Array<number>(nUnk).fill(0);
        const rJ = rotIndexMap.get(m.endNodeId);
        if (rJ !== undefined) row[rJ] += 1;
        for (let s = 0; s < nSway; s++) {
          row[nRot + s] -= swayModes[s].memberChordRotations[m.memberId] ?? 0;
        }
        if (row.some((v) => Math.abs(v) > 1e-9)) cRows.push(row);
      }
      if (!h.start && !h.end) {
        constraintNotes.push(
          `剛性桿 ${m.memberId} (EI=∞)：θ_${m.startNodeId} = θ_${m.endNodeId} = ψ_${m.memberId}`
        );
      } else if (h.start && !h.end) {
        constraintNotes.push(
          `剛性桿 ${m.memberId} (EI=∞，${m.startNodeId}端M=0)：θ_${m.endNodeId} = ψ_${m.memberId}`
        );
      } else if (!h.start && h.end) {
        constraintNotes.push(
          `剛性桿 ${m.memberId} (EI=∞，${m.endNodeId}端M=0)：θ_${m.startNodeId} = ψ_${m.memberId}`
        );
      }
    }
  }

  if (cRows.length === 0) {
    const basis = Array.from({ length: nUnk }, (_, k) => {
      const v = new Array<number>(nUnk).fill(0);
      v[k] = 1;
      return v;
    });
    const freeCols = Array.from({ length: nUnk }, (_, k) => k);
    const reducedSwayModes = swayModes.map((sm, idx) => ({
      basisColIndex: nRot + idx,
      mode: sm,
      coupledRotations: [],
    }));
    return {
      hasRigidConstraints: false,
      basis,
      freeCols,
      constraintNotes,
      reducedSwayModes,
    };
  }

  const { basis, freeCols } = computeNullspaceWithFreeCols(cRows, nUnk, 1e-9);
  const swayBasisIndices = freeCols
    .map((fc, k) => ({ fc, k }))
    .filter((item) => item.fc >= nRot);
  const nSwayRed = swayBasisIndices.length;

  const reducedSwayModes = swayBasisIndices.map(({ k }, sRedIdx) => {
    const vec = basis[k];
    const nodalPattern: Record<string, { ux: number; uy: number }> = {};
    const movedNodes: string[] = [];

    for (const n of model.nodes) {
      let ux = 0;
      let uy = 0;
      for (let s = 0; s < nSway; s++) {
        const w = vec[nRot + s];
        if (Math.abs(w) < 1e-12) continue;
        const p = swayModes[s].nodalPattern[n.id];
        if (p) {
          ux += w * p.ux;
          uy += w * p.uy;
        }
      }
      ux = cleanZero(ux, 1e-8);
      uy = cleanZero(uy, 1e-8);
      nodalPattern[n.id] = { ux, uy };
      if (Math.abs(ux) > 1e-5 || Math.abs(uy) > 1e-5) {
        movedNodes.push(n.id);
      }
    }

    const memberChordRotations: Record<string, number> = {};
    for (const m of members) {
      let psi = 0;
      for (let s = 0; s < nSway; s++) {
        psi += vec[nRot + s] * (swayModes[s].memberChordRotations[m.memberId] ?? 0);
      }
      memberChordRotations[m.memberId] = cleanZero(psi, 1e-9);
    }

    const coupledRotations: Array<{ nodeId: string; coeff: number }> = [];
    for (let r = 0; r < nRot; r++) {
      if (Math.abs(vec[r]) > 1e-7) {
        coupledRotations.push({ nodeId: freeRotNodes[r], coeff: cleanZero(vec[r], 1e-7) });
      }
    }

    const symbol = nSwayRed === 1 ? '\\Delta' : `\\Delta_${sRedIdx + 1}`;
    const symbolPlain = nSwayRed === 1 ? 'Δ' : `Δ${sRedIdx + 1}`;
    const coupleTag =
      coupledRotations.length > 0
        ? `；剛性桿耦合 ${coupledRotations
            .map((cr) => `θ_${cr.nodeId}=${fmtNum(cr.coeff, 3)}${symbolPlain}`)
            .join('、')}`
        : '';
    const description =
      movedNodes.length > 0
        ? `獨立側移模態 ${sRedIdx + 1}（受影響節點：${movedNodes.join('、')}${coupleTag}）`
        : `獨立側移模態 ${sRedIdx + 1}${coupleTag ? `（${coupleTag.slice(1)}）` : ''}`;

    return {
      basisColIndex: k,
      mode: {
        index: sRedIdx,
        symbol,
        description,
        nodalPattern,
        memberChordRotations,
      },
      coupledRotations,
    };
  });

  return {
    hasRigidConstraints: true,
    basis,
    freeCols,
    constraintNotes,
    reducedSwayModes,
  };
}

/**
 * Compute symmetric sway-space stiffness matrix K_spring[r][c] contributed by active translational springs (kx, ky)
 * AND axial-force members (k_axial = EA/L along member axis, which always deform axially).
 */
export function computeSwaySpringMatrix(
  model: FrameModel,
  swayModes: SwayModeInfo[]
): number[][] {
  const ns = swayModes.length;
  const Ksp = zeros(ns, ns);
  if (ns === 0) return Ksp;

  for (const node of model.nodes) {
    const [kx, ky] = getActiveNodeSprings(node);
    if (kx <= 0 && ky <= 0) continue;
    for (let r = 0; r < ns; r++) {
      const pr = swayModes[r].nodalPattern[node.id] ?? { ux: 0, uy: 0 };
      for (let c = r; c < ns; c++) {
        const pc = swayModes[c].nodalPattern[node.id] ?? { ux: 0, uy: 0 };
        const val = kx * pr.ux * pc.ux + ky * pr.uy * pc.uy;
        Ksp[r][c] += val;
        if (c !== r) Ksp[c][r] += val;
      }
    }
  }

  // Axial-force members (two-force bars with finite EA = baseEA * aRel):
  // Virtual work: sum_m (EA_m / L_m) * dL_m^(r) * dL_m^(c)
  const relMap = resolveMemberEndReleases(model);
  const nodeById = new Map(model.nodes.map((n) => [n.id, n]));
  for (const m of model.members) {
    if (!m.isAxial) continue;
    const rel = relMap.get(m.id);
    if (rel && (releaseHasAxial(rel.start) || releaseHasAxial(rel.end))) continue;
    const ni = nodeById.get(m.startNodeId);
    const nj = nodeById.get(m.endNodeId);
    if (!ni || !nj) continue;
    const L = Math.hypot(nj.x - ni.x, nj.y - ni.y);
    if (L < 1e-9) continue;
    const cos = (nj.x - ni.x) / L;
    const sin = (nj.y - ni.y) / L;
    const EA = Math.max(1e-6, Math.max(model.baseEA, 1) * Math.max(1e-6, m.aRel || 1));
    const kAx = EA / L;

    const dL = swayModes.map((mode) => {
      const pi = mode.nodalPattern[m.startNodeId] ?? { ux: 0, uy: 0 };
      const pj = mode.nodalPattern[m.endNodeId] ?? { ux: 0, uy: 0 };
      return cos * (pj.ux - pi.ux) + sin * (pj.uy - pi.uy);
    });

    for (let r = 0; r < ns; r++) {
      if (Math.abs(dL[r]) < 1e-12) continue;
      for (let c = r; c < ns; c++) {
        if (Math.abs(dL[c]) < 1e-12) continue;
        const val = kAx * dL[r] * dL[c];
        Ksp[r][c] += val;
        if (c !== r) Ksp[c][r] += val;
      }
    }
  }

  return Ksp;
}

/**
 * Compute virtual-work contribution of member fixed-end forces and nodal loads for a sway mode.
 * Returns external virtual work minus FEM virtual work = RHS of: sum_m (M_ij + M_ji)*(-psi_m) = RHS
 */
export function computeSwayExternalRhs(
  model: FrameModel,
  members: MemberResult[],
  mode: SwayModeInfo
): {
  nodalWork: number;
  femWork: number;
  rhs: number;
} {
  let nodalWork = 0;
  for (const nl of model.nodalLoads) {
    const p = mode.nodalPattern[nl.nodeId];
    if (!p) continue;
    nodalWork += nl.fx * p.ux + nl.fy * p.uy;
  }

  let femWork = 0;
  for (const m of members) {
    const pi = mode.nodalPattern[m.startNodeId] ?? { ux: 0, uy: 0 };
    const pj = mode.nodalPattern[m.endNodeId] ?? { ux: 0, uy: 0 };
    const ui = m.cos * pi.ux + m.sin * pi.uy;
    const vi = -m.sin * pi.ux + m.cos * pi.uy;
    const uj = m.cos * pj.ux + m.sin * pj.uy;
    const vj = -m.sin * pj.ux + m.cos * pj.uy;
    const psi = mode.memberChordRotations[m.memberId] ?? 0; // CW+
    const [Ni, Vi, MiCCW, Nj, Vj, MjCCW] = m.femLocal;
    const MiCW = -MiCCW;
    const MjCW = -MjCCW;
    const isShearReleased = releaseHasShear(m.releaseStart) || releaseHasShear(m.releaseEnd);
    femWork +=
      (isShearReleased ? 0 : (MiCW + MjCW) * psi) + Ni * ui + Nj * uj + Vi * vi + Vj * vj;
  }

  return {
    nodalWork: cleanZero(nodalWork, 1e-8),
    femWork: cleanZero(femWork, 1e-8),
    rhs: cleanZero(nodalWork - femWork, 1e-8),
  };
}

function describeMemberFemFormula(model: FrameModel, memberId: string): string {
  const loads = model.memberLoads.filter((l) => l.memberId === memberId);
  if (loads.length === 0) return '無桿件載重（FEM = 0）';
  const mem = model.members.find((m) => m.id === memberId);
  const ni = mem ? model.nodes.find((n) => n.id === mem.startNodeId) : undefined;
  const nj = mem ? model.nodes.find((n) => n.id === mem.endNodeId) : undefined;
  const isInclined =
    Boolean(ni && nj) &&
    Math.abs((nj!.x - ni!.x)) > 1e-6 &&
    Math.abs((nj!.y - ni!.y)) > 1e-6;
  const memLen = ni && nj ? Math.hypot(nj.x - ni.x, nj.y - ni.y) : 0;
  return loads
    .map((l) => {
      if (l.type === 'udl') {
        const iv = memLen > 1e-6 ? getUdlInterval(l, memLen) : { a: 0, b: 0, isPartial: false };
        if (iv.isPartial) {
          const projTag =
            l.direction === 'global_y_proj'
              ? '（水平投影）'
              : l.direction === 'global_x_proj'
                ? '（垂直投影）'
                : '';
          return `部分均佈載重${projTag} w=${fmtNum(l.w, 2)} [${fmtNum(iv.a, 2)}~${fmtNum(iv.b, 2)} m]`;
        }
        if (l.direction === 'global_y_proj') {
          return `水平投影均佈載重 w=${fmtNum(l.w, 2)}（±wLₓ²/12）`;
        }
        if (l.direction === 'global_x_proj') {
          return `垂直投影均佈載重 w=${fmtNum(l.w, 2)}（±wLᵧ²/12）`;
        }
        if (isInclined && l.direction === 'global_y') {
          return `沿桿長垂直均佈 w=${fmtNum(l.w, 2)}（±w cosα·L²/12）`;
        }
        if (isInclined && l.direction === 'global_x') {
          return `沿桿長水平均佈 w=${fmtNum(l.w, 2)}（±w sinα·L²/12）`;
        }
        return `均佈載重 w=${fmtNum(l.w, 2)}（±wL²/12）`;
      }
      if (l.type === 'point') return `集中載重 P=${fmtNum(l.w, 2)} 於 a=${fmtNum(l.a ?? 0, 2)}m（±Pab²/L²）`;
      if (l.type === 'moment') return `集中彎矩 M=${fmtNum(l.w, 2)}（↻+）於 a=${fmtNum(l.a ?? 2, 2)}m`;
      if (l.type === 'uniform_moment') {
        const iv = memLen > 1e-6 ? getUdlInterval(l, memLen) : { a: 0, b: 0, isPartial: false };
        return iv.isPartial
          ? `局部均佈彎矩 m=${fmtNum(l.w, 2)}（↻+，區間 [${fmtNum(iv.a, 2)}~${fmtNum(iv.b, 2)}m]）`
          : `均佈彎矩 m=${fmtNum(l.w, 2)}（↻+，固端彎矩 FEM=0，固端剪力=∓m）`;
      }
      const projTag =
        l.direction === 'global_y_proj'
          ? '（水平投影）'
          : l.direction === 'global_x_proj'
            ? '（垂直投影）'
            : '';
      const iv = memLen > 1e-6 ? getUdlInterval(l, memLen) : { a: 0, b: 0, isPartial: false };
      const rangeTag = iv.isPartial ? `（區間 [${fmtNum(iv.a, 2)}~${fmtNum(iv.b, 2)}m]）` : '';
      return `${iv.isPartial ? '局部' : ''}線性載重${projTag} w₁=${fmtNum(l.w, 2)}→w₂=${fmtNum(l.w2 ?? 0, 2)}${rangeTag}`;
    })
    .join('；');
}

function formatLinearCombinationLatex(
  constant: number,
  coeffs: number[],
  symbols: string[]
): string {
  const parts: string[] = [];
  if (Math.abs(constant) > 1e-6) {
    parts.push(fmtNum(constant, 3));
  }
  for (let i = 0; i < coeffs.length; i++) {
    const c = cleanZero(coeffs[i], 1e-6);
    if (c === 0) continue;
    const absC = Math.abs(c);
    const term = `${fmtNum(absC, 3)}\\,EI\\,${symbols[i]}`;
    if (parts.length === 0) {
      parts.push(c < 0 ? `-${term}` : term);
    } else {
      parts.push(c < 0 ? `- ${term}` : `+ ${term}`);
    }
  }
  return parts.length === 0 ? '0' : parts.join(' ');
}

export function solveSlopeDeflection(
  model: FrameModel,
  members: MemberResult[]
): SlopeDeflectionDerivation {
  const rawSwayModes = extractSwayModes(model, members);
  const hasAnyRigidMember = members.some((m) => m.isRigid);
  const inextMembers =
    hasAnyRigidMember && !model.ignoreAxialDeformation
      ? solveFrameDSM({ ...model, ignoreAxialDeformation: true }).members
      : members;
  const inextMemberMap = new Map(inextMembers.map((m) => [m.memberId, m]));

  // Determine unreduced unknown joint rotations (nodes without rotational restraint that have >= 1 non-hinged incident member)
  const freeRotNodes: string[] = [];
  const rotIndexMap = new Map<string, number>();

  for (const node of model.nodes) {
    const [, , mRestrained] = getSupportRestraints(node.support);
    if (mRestrained) continue;
    const incident = members.filter(
      (m) =>
        (m.startNodeId === node.id && !m.hingeStart) ||
        (m.endNodeId === node.id && !m.hingeEnd)
    );
    if (incident.length > 0) {
      rotIndexMap.set(node.id, freeRotNodes.length);
      freeRotNodes.push(node.id);
    }
  }

  const nRot = freeRotNodes.length;
  const nRawSway = rawSwayModes.length;
  const nRawUnk = nRot + nRawSway;

  const red = buildRigidKinematicReduction(
    model,
    members,
    freeRotNodes,
    rotIndexMap,
    rawSwayModes
  );

  const nUnk = red.basis.length;
  const swayModes = red.reducedSwayModes.map((rs) => rs.mode);
  const swayModeByBasisCol = new Map(
    red.reducedSwayModes.map((rs) => [rs.basisColIndex, rs.mode])
  );

  const unknownSymbols: string[] = [];
  const unknownDescriptions: string[] = [];

  red.freeCols.forEach((fc, k) => {
    if (fc < nRot) {
      const nodeId = freeRotNodes[fc];
      const vec = red.basis[k];
      const coupled = freeRotNodes.filter((id, r) => r !== fc && Math.abs(vec[r]) > 1e-7 && Boolean(id));
      unknownSymbols.push(`\\theta_{${nodeId}}`);
      unknownDescriptions.push(
        coupled.length > 0
          ? `節點 ${nodeId} 轉角（剛性桿耦合 ${coupled.map((id) => `θ_${id}`).join('、')}）`
          : `節點 ${nodeId} 轉角`
      );
    } else {
      const sm = swayModeByBasisCol.get(k)!;
      unknownSymbols.push(sm.symbol);
      unknownDescriptions.push(sm.description);
    }
  });

  // Build linear expression for M_ij and M_ji in terms of reduced unknowns [EI*unknown_0 ...]
  interface MomentExpr {
    constTerm: number;
    rawCoeffs: number[];
    coeffs: number[]; // coefficient multiplying EI_0 * reduced_unknown_k
  }

  const memberExprs: Array<{
    member: MemberResult;
    hingeMode: 'both_fixed' | 'start_hinged' | 'end_hinged' | 'both_hinged' | 'shear_released';
    mij: MomentExpr;
    mji: MomentExpr;
  }> = [];

  for (const m of members) {
    const kBase = m.iRel / m.length; // EI / (EI_0 * L) = iRel / L
    const rI = rotIndexMap.get(m.startNodeId);
    const rJ = rotIndexMap.get(m.endNodeId);
    const rawMijC = new Array<number>(nRawUnk).fill(0);
    const rawMjiC = new Array<number>(nRawUnk).fill(0);
    const femIJ = cleanZero(-m.femLocal[2], 1e-8);
    const femJI = cleanZero(-m.femLocal[5], 1e-8);
    const isShearReleased = releaseHasShear(m.releaseStart) || releaseHasShear(m.releaseEnd);

    let hingeMode: 'both_fixed' | 'start_hinged' | 'end_hinged' | 'both_hinged' | 'shear_released' =
      'both_fixed';
    const fp = computeMemberFlexuralParams(m, m.hingeStart, m.hingeEnd);
    if (isShearReleased) {
      hingeMode = 'shear_released';
      if (!m.isRigid && !m.hingeStart && !m.hingeEnd) {
        if (rI !== undefined) {
          rawMijC[rI] += fp.sii * kBase;
          rawMjiC[rI] += fp.sij * kBase;
        }
        if (rJ !== undefined) {
          rawMijC[rJ] += fp.sij * kBase;
          rawMjiC[rJ] += fp.sjj * kBase;
        }
      }
    } else if (m.hingeStart && m.hingeEnd) {
      hingeMode = 'both_hinged';
    } else if (m.hingeStart) {
      hingeMode = 'start_hinged';
      if (!m.isRigid) {
        if (rJ !== undefined) rawMjiC[rJ] += fp.sjj * kBase;
        for (let s = 0; s < nRawSway; s++) {
          const psi = rawSwayModes[s].memberChordRotations[m.memberId] ?? 0;
          rawMjiC[nRot + s] += -fp.sjj * kBase * psi;
        }
      }
    } else if (m.hingeEnd) {
      hingeMode = 'end_hinged';
      if (!m.isRigid) {
        if (rI !== undefined) rawMijC[rI] += fp.sii * kBase;
        for (let s = 0; s < nRawSway; s++) {
          const psi = rawSwayModes[s].memberChordRotations[m.memberId] ?? 0;
          rawMijC[nRot + s] += -fp.sii * kBase * psi;
        }
      }
    } else if (!m.isRigid) {
      // Generalized slope-deflection (covers both rigid p=1 [4,2,4] and semi-rigid p∈(0,1) [s_ii, s_ij, s_jj]):
      if (rI !== undefined) {
        rawMijC[rI] += fp.sii * kBase;
        rawMjiC[rI] += fp.sij * kBase;
      }
      if (rJ !== undefined) {
        rawMijC[rJ] += fp.sij * kBase;
        rawMjiC[rJ] += fp.sjj * kBase;
      }
      for (let s = 0; s < nRawSway; s++) {
        const psi = rawSwayModes[s].memberChordRotations[m.memberId] ?? 0;
        rawMijC[nRot + s] += -(fp.sii + fp.sij) * kBase * psi;
        rawMjiC[nRot + s] += -(fp.sij + fp.sjj) * kBase * psi;
      }
    }

    const mijC = red.basis.map((vec) =>
      cleanZero(
        rawMijC.reduce((acc, c, u) => acc + c * vec[u], 0),
        1e-9
      )
    );
    const mjiC = red.basis.map((vec) =>
      cleanZero(
        rawMjiC.reduce((acc, c, u) => acc + c * vec[u], 0),
        1e-9
      )
    );

    memberExprs.push({
      member: m,
      hingeMode,
      mij: { constTerm: femIJ, rawCoeffs: rawMijC, coeffs: mijC },
      mji: { constTerm: femJI, rawCoeffs: rawMjiC, coeffs: mjiC },
    });
  }

  // First assemble unreduced A_raw (from flexible members & springs) and b_raw (from all external & FEM loads)
  const Araw = zeros(nRawUnk, nRawUnk);
  const braw = new Array<number>(nRawUnk).fill(0);

  freeRotNodes.forEach((nodeId, rIdx) => {
    const nodeObj = model.nodes.find((n) => n.id === nodeId);
    const [, , kTheta] = nodeObj ? getActiveNodeSprings(nodeObj) : [0, 0, 0];
    const extMzCW = cleanZero(
      model.nodalLoads
        .filter((nl) => nl.nodeId === nodeId)
        .reduce((acc, nl) => acc + nl.mz, 0),
      1e-8
    );

    let constSum = 0;
    for (const me of memberExprs) {
      if (me.member.startNodeId === nodeId && !me.member.hingeStart) {
        constSum += me.mij.constTerm;
        for (let u = 0; u < nRawUnk; u++) Araw[rIdx][u] += me.mij.rawCoeffs[u];
      }
      if (me.member.endNodeId === nodeId && !me.member.hingeEnd) {
        constSum += me.mji.constTerm;
        for (let u = 0; u < nRawUnk; u++) Araw[rIdx][u] += me.mji.rawCoeffs[u];
      }
    }
    if (kTheta > 0) {
      Araw[rIdx][rIdx] += kTheta / model.baseEI;
    }
    braw[rIdx] = extMzCW - constSum;
  });

  const KspringRaw = computeSwaySpringMatrix(model, rawSwayModes);
  rawSwayModes.forEach((mode, sIdx) => {
    const row = nRot + sIdx;
    const { rhs } = computeSwayExternalRhs(model, members, mode);
    let constSum = 0;
    for (const me of memberExprs) {
      if (me.hingeMode === 'shear_released') continue;
      const psi = mode.memberChordRotations[me.member.memberId] ?? 0;
      if (Math.abs(psi) < 1e-9) continue;
      const w = -psi;
      constSum += w * (me.mij.constTerm + me.mji.constTerm);
      for (let u = 0; u < nRawUnk; u++) {
        Araw[row][u] += w * (me.mij.rawCoeffs[u] + me.mji.rawCoeffs[u]);
      }
    }
    for (let c = 0; c < nRawSway; c++) {
      const ksc = cleanZero(KspringRaw[sIdx][c], 1e-9);
      if (Math.abs(ksc) > 1e-9) {
        Araw[row][nRot + c] += ksc / model.baseEI;
      }
    }
    braw[row] = rhs - constSum;
  });

  // Project equilibrium equations onto reduced rigid-compatible basis: A = T_red^T * Araw * T_red, b = T_red^T * braw
  const A = zeros(nUnk, nUnk);
  const b = new Array<number>(nUnk).fill(0);
  for (let i = 0; i < nUnk; i++) {
    const vi = red.basis[i];
    let bSum = 0;
    for (let u = 0; u < nRawUnk; u++) {
      bSum += vi[u] * braw[u];
    }
    b[i] = cleanZero(bSum, 1e-8);
    for (let j = 0; j < nUnk; j++) {
      const vj = red.basis[j];
      let aSum = 0;
      for (let p = 0; p < nRawUnk; p++) {
        if (Math.abs(vi[p]) < 1e-12) continue;
        for (let q = 0; q < nRawUnk; q++) {
          if (Math.abs(vj[q]) < 1e-12) continue;
          aSum += vi[p] * Araw[p][q] * vj[q];
        }
      }
      A[i][j] = cleanZero(aSum, 1e-8);
    }
  }

  // Build readable equilibrium equations for each reduced DOF
  const equilibriumEquations: Array<{ title: string; latex: string; expandedLatex: string }> = [];

  if (red.constraintNotes.length > 0 && nUnk === 0) {
    equilibriumEquations.push({
      title: '剛性桿幾何運動束制條件（EI = \\infty）',
      latex: red.constraintNotes.map((s) => `\\text{${s}}`).join(',\\quad '),
      expandedLatex: '\\text{所有節點轉角與側移均受剛性桿鎖定為 } 0\\text{，直接由靜力平衡求得桿端彎矩}',
    });
  }

  const KspringRed = computeSwaySpringMatrix(model, swayModes);

  for (let k = 0; k < nUnk; k++) {
    const fc = red.freeCols[k];
    const vec = red.basis[k];
    const nonZeroRotIndices = freeRotNodes
      .map((_, r) => r)
      .filter((r) => Math.abs(vec[r]) > 1e-7);

    if (fc < nRot && nonZeroRotIndices.length === 1) {
      // Standard single-joint moment equilibrium
      const nodeId = freeRotNodes[fc];
      const nodeObj = model.nodes.find((n) => n.id === nodeId);
      const [, , kTheta] = nodeObj ? getActiveNodeSprings(nodeObj) : [0, 0, 0];
      const extMzCW = cleanZero(
        model.nodalLoads
          .filter((nl) => nl.nodeId === nodeId)
          .reduce((acc, nl) => acc + nl.mz, 0),
        1e-8
      );
      const symTerms: string[] = [];
      let constSum = 0;
      for (const me of memberExprs) {
        if (me.member.startNodeId === nodeId && !me.member.hingeStart) {
          symTerms.push(`M_{${me.member.startNodeId}${me.member.endNodeId}}`);
          constSum += me.mij.constTerm;
        }
        if (me.member.endNodeId === nodeId && !me.member.hingeEnd) {
          symTerms.push(`M_{${me.member.endNodeId}${me.member.startNodeId}}`);
          constSum += me.mji.constTerm;
        }
      }
      if (kTheta > 0) {
        symTerms.push(`k_{\\theta,${nodeId}}\\,\\theta_{${nodeId}}`);
      }
      const expandedLhs = formatLinearCombinationLatex(constSum - extMzCW, A[k], unknownSymbols);
      equilibriumEquations.push({
        title:
          kTheta > 0
            ? `節點 ${nodeId} 彎矩平衡（含抗彎彈簧 k_θ = ${fmtNum(kTheta, 1)}）`
            : `節點 ${nodeId} 彎矩平衡（\\Sigma M_${nodeId} = 0）`,
        latex: `${symTerms.join(' + ')} = ${fmtNum(extMzCW, 2)}`,
        expandedLatex: `${expandedLhs} = 0`,
      });
    } else if (fc >= nRot && nonZeroRotIndices.length === 0) {
      // Pure sway virtual-work equation (including rigid girder where psi_rigid = 0!)
      const sm = swayModeByBasisCol.get(k)!;
      const sRedIdx = sm.index;
      const { rhs } = computeSwayExternalRhs(model, members, sm);
      const momentTerms: string[] = [];
      for (const me of memberExprs) {
        if (me.hingeMode === 'shear_released') continue;
        const psi = sm.memberChordRotations[me.member.memberId] ?? 0;
        if (Math.abs(psi) < 1e-9) continue;
        const w = -psi;
        const prefix =
          momentTerms.length === 0 ? (w < 0 ? '-' : '') : w < 0 ? ' - ' : ' + ';
        momentTerms.push(
          `${prefix}${fmtNum(Math.abs(w), 4)}(M_{${me.member.startNodeId}${me.member.endNodeId}} + M_{${me.member.endNodeId}${me.member.startNodeId}})`
        );
      }
      let hasSpringTerm = false;
      for (let c = 0; c < swayModes.length; c++) {
        const ksc = cleanZero(KspringRed[sRedIdx][c], 1e-9);
        if (Math.abs(ksc) < 1e-9) continue;
        hasSpringTerm = true;
        const prefix =
          momentTerms.length === 0 ? (ksc < 0 ? '-' : '') : ksc < 0 ? ' - ' : ' + ';
        momentTerms.push(`${prefix}${fmtNum(Math.abs(ksc), 2)}\\,${swayModes[c].symbol}`);
      }
      const expandedLhs = formatLinearCombinationLatex(-b[k], A[k], unknownSymbols);
      equilibriumEquations.push({
        title: hasSpringTerm
          ? `側移剪力平衡（虛功方程式 ${sm.symbol}，含軸力彈簧反力）`
          : `側移剪力平衡（虛功方程式 ${sm.symbol}）`,
        latex: `${momentTerms.length > 0 ? momentTerms.join('') : '0'} = ${fmtNum(rhs, 3)}`,
        expandedLatex: `${expandedLhs} = 0`,
      });
    } else {
      // Generalized virtual-work equation coupling rigid-member rotations and sway (rigid member internal work = 0!)
      const symParts: string[] = [];
      for (const me of memberExprs) {
        if (me.member.isRigid) continue;
        const m = me.member;
        const rI = rotIndexMap.get(m.startNodeId);
        const rJ = rotIndexMap.get(m.endNodeId);
        const thI = rI !== undefined && !m.hingeStart ? vec[rI] : 0;
        const thJ = rJ !== undefined && !m.hingeEnd ? vec[rJ] : 0;
        let psi = 0;
        if (me.hingeMode !== 'shear_released') {
          for (let s = 0; s < nRawSway; s++) {
            psi += vec[nRot + s] * (rawSwayModes[s].memberChordRotations[m.memberId] ?? 0);
          }
        }
        const wI = cleanZero(thI - psi, 1e-7);
        const wJ = cleanZero(thJ - psi, 1e-7);
        if (Math.abs(wI) > 1e-7) {
          const p = symParts.length === 0 ? (wI < 0 ? '-' : '') : wI < 0 ? ' - ' : ' + ';
          const cStr = Math.abs(Math.abs(wI) - 1) < 1e-5 ? '' : `${fmtNum(Math.abs(wI), 3)}`;
          symParts.push(`${p}${cStr}M_{${m.startNodeId}${m.endNodeId}}`);
        }
        if (Math.abs(wJ) > 1e-7) {
          const p = symParts.length === 0 ? (wJ < 0 ? '-' : '') : wJ < 0 ? ' - ' : ' + ';
          const cStr = Math.abs(Math.abs(wJ) - 1) < 1e-5 ? '' : `${fmtNum(Math.abs(wJ), 3)}`;
          symParts.push(`${p}${cStr}M_{${m.endNodeId}${m.startNodeId}}`);
        }
      }
      const expandedLhs = formatLinearCombinationLatex(-b[k], A[k], unknownSymbols);
      equilibriumEquations.push({
        title: `廣義虛功平衡方程式（對應自由度 ${unknownSymbols[k]}，消去剛性桿內力虛功）`,
        latex: `${symParts.length > 0 ? symParts.join('') : '0'} = \\delta W_{\\text{ext}}`,
        expandedLatex: `${expandedLhs} = 0`,
      });
    }
  }

  const femDetails = members.map((m) => buildMemberFemDetail(model, m));

  const solEI = nUnk === 0 ? [] : solveLinearSystem(A, b);
  if (!solEI) {
    return {
      applicable: false,
      warning: '無法以忽略軸向變形之傾角變位法建立滿秩聯立方程式（可能含純軸力機構或內鉸接數過多），請參考結構矩陣法結果。',
      unknownSymbols,
      unknownDescriptions,
      unknownValuesEI: [],
      unknownValuesActual: [],
      swayModes,
      femDetails,
      memberEquations: [],
      equilibriumEquations,
      matrixA: A,
      vectorB: b,
      endMoments: {},
      nodalDisplacements: {},
    };
  }

  // Reconstruct unreduced EI_0 * q = T_red * solEI
  const rawSolEI = new Array<number>(nRawUnk).fill(0);
  for (let k = 0; k < nUnk; k++) {
    for (let u = 0; u < nRawUnk; u++) {
      rawSolEI[u] += red.basis[k][u] * solEI[k];
    }
  }

  const endMoments: Record<string, { mij: number; mji: number }> = {};
  const memberEquations: SlopeDeflectionMemberEq[] = memberExprs.map((me) => {
    let valIJ = 0;
    let valJI = 0;

    if (me.member.isRigid) {
      const refM = inextMemberMap.get(me.member.memberId) ?? me.member;
      valIJ = cleanZero(-refM.endForcesLocal[2], 1e-6);
      valJI = cleanZero(-refM.endForcesLocal[5], 1e-6);
    } else {
      valIJ = me.mij.constTerm;
      valJI = me.mji.constTerm;
      for (let u = 0; u < nUnk; u++) {
        valIJ += me.mij.coeffs[u] * solEI[u];
        valJI += me.mji.coeffs[u] * solEI[u];
      }
      valIJ = cleanZero(valIJ, 1e-6);
      valJI = cleanZero(valJI, 1e-6);
    }
    endMoments[me.member.memberId] = { mij: valIJ, mji: valJI };

    const eqIJLatex = me.member.isAxial
      ? `M_{${me.member.startNodeId}${me.member.endNodeId}} = 0\\;(\\text{軸力桿，計軸向變形 } EA = ${fmtNum(me.member.EA, 0)})`
      : me.member.isRigid
        ? me.hingeMode === 'start_hinged' || me.hingeMode === 'both_hinged'
          ? `M_{${me.member.startNodeId}${me.member.endNodeId}} = 0\\;(\\text{剛性桿鉸端})`
          : `M_{${me.member.startNodeId}${me.member.endNodeId}}\\;(\\text{剛性桿 } EI=\\infty\\text{，無彎曲變形，由節點／靜力平衡得 } ${fmtNum(valIJ, 3)})`
        : me.hingeMode === 'start_hinged' || me.hingeMode === 'both_hinged'
          ? `M_{${me.member.startNodeId}${me.member.endNodeId}} = 0\\;(\\text{鉸端})`
          : `M_{${me.member.startNodeId}${me.member.endNodeId}} = ${formatLinearCombinationLatex(
              me.mij.constTerm,
              me.mij.coeffs,
              unknownSymbols
            )}`;

    const eqJILatex = me.member.isAxial
      ? `M_{${me.member.endNodeId}${me.member.startNodeId}} = 0\\;(\\text{軸力桿，僅傳遞軸力 } N = ${fmtNum(me.member.maxAbsN.value, 3)})`
      : me.member.isRigid
        ? me.hingeMode === 'end_hinged' || me.hingeMode === 'both_hinged'
          ? `M_{${me.member.endNodeId}${me.member.startNodeId}} = 0\\;(\\text{剛性桿鉸端})`
          : `M_{${me.member.endNodeId}${me.member.startNodeId}}\\;(\\text{剛性桿 } EI=\\infty\\text{，無彎曲變形，由節點／靜力平衡得 } ${fmtNum(valJI, 3)})`
        : me.hingeMode === 'end_hinged' || me.hingeMode === 'both_hinged'
          ? `M_{${me.member.endNodeId}${me.member.startNodeId}} = 0\\;(\\text{鉸端})`
          : `M_{${me.member.endNodeId}${me.member.startNodeId}} = ${formatLinearCombinationLatex(
              me.mji.constTerm,
              me.mji.coeffs,
              unknownSymbols
            )}`;

    const fpNote = computeMemberFlexuralParams(me.member, me.member.hingeStart, me.member.hingeEnd);
    const baseFemNote = describeMemberFemFormula(model, me.member.memberId);
    const semiNote = fpNote.hasSemiRigid
      ? `（半剛接固接率 p_${me.member.startNodeId}=${fmtNum(fpNote.pStart, 3)}, p_${me.member.endNodeId}=${fmtNum(fpNote.pEnd, 3)}；修正勁度 sᵢᵢ=${fmtNum(fpNote.sii, 3)}, sᵢⱼ=${fmtNum(fpNote.sij, 3)}, sⱼⱼ=${fmtNum(fpNote.sjj, 3)}）`
      : '';

    return {
      memberId: me.member.memberId,
      startNodeId: me.member.startNodeId,
      endNodeId: me.member.endNodeId,
      length: me.member.length,
      iRel: me.member.iRel,
      aRel: me.member.aRel,
      isRigid: me.member.isRigid,
      isAxial: me.member.isAxial,
      hingeMode: me.hingeMode,
      femIJ: cleanZero(me.mij.constTerm, 1e-6),
      femJI: cleanZero(me.mji.constTerm, 1e-6),
      femFormulaNote: `${baseFemNote}${semiNote}`,
      eqIJLatex,
      eqJILatex,
      finalMIJ: valIJ,
      finalMJI: valJI,
    };
  });

  const warning = !model.ignoreAxialDeformation
    ? '傾角變位法依結構學手算慣例忽略軸向變形（EA→∞）；目前模型已勾選「考慮軸向變形」，故與矩陣法數值可能略有微小差異。'
    : undefined;

  // Format signed note helper check (suppress unused warning if needed)
  void fmtSigned;

  const nodalDisplacements: Record<string, { ux: number; uy: number; theta: number }> = {};
  for (const node of model.nodes) {
    let ux = 0;
    let uy = 0;
    for (let s = 0; s < nRawSway; s++) {
      const deltaActual = rawSolEI[nRot + s] / model.baseEI;
      const pat = rawSwayModes[s].nodalPattern[node.id];
      if (pat) {
        ux += pat.ux * deltaActual;
        uy += pat.uy * deltaActual;
      }
    }
    const rIdx = rotIndexMap.get(node.id);
    // Slope-deflection solves CW+ rotation; convert to global CCW+ convention for consistency with DSM
    const thetaCCW = rIdx !== undefined ? -rawSolEI[rIdx] / model.baseEI : 0;
    nodalDisplacements[node.id] = {
      ux: cleanZero(ux, 1e-10),
      uy: cleanZero(uy, 1e-10),
      theta: cleanZero(thetaCCW, 1e-10),
    };
  }

  return {
    applicable: true,
    warning,
    unknownSymbols,
    unknownDescriptions,
    unknownValuesEI: solEI.map((v) => cleanZero(v, 1e-6)),
    unknownValuesActual: solEI.map((v) => cleanZero(v / model.baseEI, 1e-9)),
    swayModes,
    femDetails,
    memberEquations,
    equilibriumEquations,
    matrixA: A,
    vectorB: b,
    endMoments,
    nodalDisplacements,
  };
}
