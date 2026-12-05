import type {
  FrameModel,
  MemberResult,
  SlopeDeflectionDerivation,
  SlopeDeflectionMemberEq,
  SwayModeInfo,
} from '../types/frame';
import {
  getActiveNodeSprings,
  getSupportRestraints,
  releaseHasAxial,
  releaseHasShear,
} from './femEngine';
import {
  cleanZero,
  computeNullspaceBasis,
  fmtNum,
  fmtSigned,
  solveLinearSystem,
  zeros,
} from './matrixMath';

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

  // Axial inextensibility for each member (skip members with axial release such as internal roller or axial slide)
  for (const m of members) {
    if (releaseHasAxial(m.releaseStart) || releaseHasAxial(m.releaseEnd)) continue;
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

/**
 * Compute symmetric sway-space stiffness matrix K_spring[r][c] contributed by active translational springs (kx, ky).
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
  return loads
    .map((l) => {
      if (l.type === 'udl') {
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
      if (l.type === 'moment') return `集中彎矩 M=${fmtNum(l.w, 2)}（↻+）於 a=${fmtNum(l.a ?? 0, 2)}m`;
      if (l.type === 'uniform_moment') return `均佈彎矩 m=${fmtNum(l.w, 2)}（↻+，固端彎矩 FEM=0，固端剪力=∓m）`;
      const projTag =
        l.direction === 'global_y_proj'
          ? '（水平投影）'
          : l.direction === 'global_x_proj'
            ? '（垂直投影）'
            : '';
      return `線性載重${projTag} w₁=${fmtNum(l.w, 2)}→w₂=${fmtNum(l.w2 ?? 0, 2)}`;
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
  const swayModes = extractSwayModes(model, members);

  // Determine unknown joint rotations (nodes without rotational restraint that have at least one non-hinged incident member)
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
  const nSway = swayModes.length;
  const nUnk = nRot + nSway;

  const unknownSymbols: string[] = [
    ...freeRotNodes.map((id) => `\\theta_{${id}}`),
    ...swayModes.map((s) => s.symbol),
  ];
  const unknownDescriptions: string[] = [
    ...freeRotNodes.map((id) => `節點 ${id} 轉角`),
    ...swayModes.map((s) => s.description),
  ];

  // Build linear expression for M_ij and M_ji in terms of unknowns [EI*theta_..., EI*Delta_...]
  interface MomentExpr {
    constTerm: number;
    coeffs: number[]; // coefficient multiplying EI_0 * unknown_u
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
    const mijC = new Array<number>(nUnk).fill(0);
    const mjiC = new Array<number>(nUnk).fill(0);
    const femIJ = cleanZero(-m.femLocal[2], 1e-8);
    const femJI = cleanZero(-m.femLocal[5], 1e-8);
    const isShearReleased = releaseHasShear(m.releaseStart) || releaseHasShear(m.releaseEnd);

    let hingeMode: 'both_fixed' | 'start_hinged' | 'end_hinged' | 'both_hinged' | 'shear_released' =
      'both_fixed';
    if (isShearReleased) {
      hingeMode = 'shear_released';
      // Shear-released (guided) member: M_ij = FEM_ij + (EI/L)*(theta_i - theta_j), M_ji = FEM_ji + (EI/L)*(theta_j - theta_i)
      // (unless either end also releases moment, in which case bending stiffness is 0)
      if (!m.hingeStart && !m.hingeEnd) {
        if (rI !== undefined) {
          mijC[rI] += kBase;
          mjiC[rI] += -kBase;
        }
        if (rJ !== undefined) {
          mijC[rJ] += -kBase;
          mjiC[rJ] += kBase;
        }
      }
    } else if (m.hingeStart && m.hingeEnd) {
      hingeMode = 'both_hinged';
    } else if (m.hingeStart) {
      hingeMode = 'start_hinged';
      // M_ij = 0; M_ji = femJI_condensed + 3 * (EI/L) * (theta_j - psi)
      if (rJ !== undefined) mjiC[rJ] += 3 * kBase;
      for (let s = 0; s < nSway; s++) {
        const psi = swayModes[s].memberChordRotations[m.memberId] ?? 0;
        mjiC[nRot + s] += -3 * kBase * psi;
      }
    } else if (m.hingeEnd) {
      hingeMode = 'end_hinged';
      // M_ji = 0; M_ij = femIJ_condensed + 3 * (EI/L) * (theta_i - psi)
      if (rI !== undefined) mijC[rI] += 3 * kBase;
      for (let s = 0; s < nSway; s++) {
        const psi = swayModes[s].memberChordRotations[m.memberId] ?? 0;
        mijC[nRot + s] += -3 * kBase * psi;
      }
    } else {
      // Standard slope-deflection:
      // M_ij = FEM_ij + (2EI/L)*(2*th_i + th_j - 3*psi)
      // M_ji = FEM_ji + (2EI/L)*(th_i + 2*th_j - 3*psi)
      if (rI !== undefined) {
        mijC[rI] += 4 * kBase;
        mjiC[rI] += 2 * kBase;
      }
      if (rJ !== undefined) {
        mijC[rJ] += 2 * kBase;
        mjiC[rJ] += 4 * kBase;
      }
      for (let s = 0; s < nSway; s++) {
        const psi = swayModes[s].memberChordRotations[m.memberId] ?? 0;
        mijC[nRot + s] += -6 * kBase * psi;
        mjiC[nRot + s] += -6 * kBase * psi;
      }
    }

    memberExprs.push({
      member: m,
      hingeMode,
      mij: { constTerm: femIJ, coeffs: mijC },
      mji: { constTerm: femJI, coeffs: mjiC },
    });
  }

  // Assemble equilibrium equations A * x = b
  const A = zeros(nUnk, nUnk);
  const b = new Array<number>(nUnk).fill(0);
  const equilibriumEquations: Array<{ title: string; latex: string; expandedLatex: string }> = [];

  // 1) Joint moment equilibrium equations (CW+): sum M_{node, far}^CW + k_theta * theta_node = M_ext_node^CW
  freeRotNodes.forEach((nodeId, rIdx) => {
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
        for (let u = 0; u < nUnk; u++) A[rIdx][u] += me.mij.coeffs[u];
      }
      if (me.member.endNodeId === nodeId && !me.member.hingeEnd) {
        symTerms.push(`M_{${me.member.endNodeId}${me.member.startNodeId}}`);
        constSum += me.mji.constTerm;
        for (let u = 0; u < nUnk; u++) A[rIdx][u] += me.mji.coeffs[u];
      }
    }

    if (kTheta > 0) {
      A[rIdx][rIdx] += kTheta / model.baseEI;
      symTerms.push(`k_{\\theta,${nodeId}}\\,\\theta_{${nodeId}}`);
    }

    b[rIdx] = extMzCW - constSum;

    const lhsSym = symTerms.join(' + ');
    const rhsSym = fmtNum(extMzCW, 2);
    const expandedLhs = formatLinearCombinationLatex(constSum - extMzCW, A[rIdx], unknownSymbols);

    equilibriumEquations.push({
      title:
        kTheta > 0
          ? `節點 ${nodeId} 彎矩平衡（含抗彎彈簧 k_θ = ${fmtNum(kTheta, 1)}）`
          : `節點 ${nodeId} 彎矩平衡（\\Sigma M_${nodeId} = 0）`,
      latex: `${lhsSym} = ${rhsSym}`,
      expandedLatex: `${expandedLhs} = 0`,
    });
  });

  // 2) Sway equilibrium equations (Virtual work / Story shear equilibrium, including translational springs)
  const Kspring = computeSwaySpringMatrix(model, swayModes);
  swayModes.forEach((mode, sIdx) => {
    const row = nRot + sIdx;
    const { rhs } = computeSwayExternalRhs(model, members, mode);
    let constSum = 0;
    const momentTerms: string[] = [];

    for (const me of memberExprs) {
      if (me.hingeMode === 'shear_released') continue;
      const psi = mode.memberChordRotations[me.member.memberId] ?? 0;
      if (Math.abs(psi) < 1e-9) continue;
      const w = -psi; // coefficient of (M_ij + M_ji)
      constSum += w * (me.mij.constTerm + me.mji.constTerm);
      for (let u = 0; u < nUnk; u++) {
        A[row][u] += w * (me.mij.coeffs[u] + me.mji.coeffs[u]);
      }
      const absW = Math.abs(w);
      const prefix =
        momentTerms.length === 0
          ? w < 0
            ? '-'
            : ''
          : w < 0
            ? ' - '
            : ' + ';
      momentTerms.push(
        `${prefix}${fmtNum(absW, 4)}(M_{${me.member.startNodeId}${me.member.endNodeId}} + M_{${me.member.endNodeId}${me.member.startNodeId}})`
      );
    }

    // Add translational spring restoring force virtual work: + sum_c (K_spring[sIdx][c] / EI_0) * (EI_0 * Delta_c)
    let hasSpringTerm = false;
    for (let c = 0; c < nSway; c++) {
      const ksc = cleanZero(Kspring[sIdx][c], 1e-9);
      if (Math.abs(ksc) < 1e-9) continue;
      hasSpringTerm = true;
      A[row][nRot + c] += ksc / model.baseEI;
      const prefix =
        momentTerms.length === 0
          ? ksc < 0
            ? '-'
            : ''
          : ksc < 0
            ? ' - '
            : ' + ';
      momentTerms.push(`${prefix}${fmtNum(Math.abs(ksc), 2)}\\,${swayModes[c].symbol}`);
    }

    b[row] = rhs - constSum;
    const expandedLhs = formatLinearCombinationLatex(constSum - rhs, A[row], unknownSymbols);

    equilibriumEquations.push({
      title: hasSpringTerm
        ? `側移剪力平衡（虛功方程式 ${mode.symbol}，含軸力彈簧反力）`
        : `側移剪力平衡（虛功方程式 ${mode.symbol}）`,
      latex: `${momentTerms.length > 0 ? momentTerms.join('') : '0'} = ${fmtNum(rhs, 3)}`,
      expandedLatex: `${expandedLhs} = 0`,
    });
  });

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
      memberEquations: [],
      equilibriumEquations,
      matrixA: A,
      vectorB: b,
      endMoments: {},
      nodalDisplacements: {},
    };
  }

  const endMoments: Record<string, { mij: number; mji: number }> = {};
  const memberEquations: SlopeDeflectionMemberEq[] = memberExprs.map((me) => {
    let valIJ = me.mij.constTerm;
    let valJI = me.mji.constTerm;
    for (let u = 0; u < nUnk; u++) {
      valIJ += me.mij.coeffs[u] * solEI[u];
      valJI += me.mji.coeffs[u] * solEI[u];
    }
    valIJ = cleanZero(valIJ, 1e-6);
    valJI = cleanZero(valJI, 1e-6);
    endMoments[me.member.memberId] = { mij: valIJ, mji: valJI };

    const eqIJLatex =
      me.hingeMode === 'start_hinged' || me.hingeMode === 'both_hinged'
        ? `M_{${me.member.startNodeId}${me.member.endNodeId}} = 0\\;(\\text{鉸端})`
        : `M_{${me.member.startNodeId}${me.member.endNodeId}} = ${formatLinearCombinationLatex(
            me.mij.constTerm,
            me.mij.coeffs,
            unknownSymbols
          )}`;

    const eqJILatex =
      me.hingeMode === 'end_hinged' || me.hingeMode === 'both_hinged'
        ? `M_{${me.member.endNodeId}${me.member.startNodeId}} = 0\\;(\\text{鉸端})`
        : `M_{${me.member.endNodeId}${me.member.startNodeId}} = ${formatLinearCombinationLatex(
            me.mji.constTerm,
            me.mji.coeffs,
            unknownSymbols
          )}`;

    return {
      memberId: me.member.memberId,
      startNodeId: me.member.startNodeId,
      endNodeId: me.member.endNodeId,
      length: me.member.length,
      iRel: me.member.iRel,
      hingeMode: me.hingeMode,
      femIJ: cleanZero(me.mij.constTerm, 1e-6),
      femJI: cleanZero(me.mji.constTerm, 1e-6),
      femFormulaNote: describeMemberFemFormula(model, me.member.memberId),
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
    for (let s = 0; s < nSway; s++) {
      const deltaActual = solEI[nRot + s] / model.baseEI;
      const pat = swayModes[s].nodalPattern[node.id];
      if (pat) {
        ux += pat.ux * deltaActual;
        uy += pat.uy * deltaActual;
      }
    }
    const rIdx = rotIndexMap.get(node.id);
    // Slope-deflection solves CW+ rotation; convert to global CCW+ convention for consistency with DSM
    const thetaCCW = rIdx !== undefined ? -solEI[rIdx] / model.baseEI : 0;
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
    memberEquations,
    equilibriumEquations,
    matrixA: A,
    vectorB: b,
    endMoments,
    nodalDisplacements,
  };
}
