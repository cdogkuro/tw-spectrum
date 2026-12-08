import type {
  FrameModel,
  MemberResult,
  NodeResult,
  StaticCheckSummary,
  SupportType,
  TrussDerivation,
  TrussFundamentalLoop,
  TrussJointBarEntry,
  TrussJointStep,
  TrussLoopRedundantInfo,
  TrussSectionCut,
  TrussSectionEquation,
  TrussZeroForceInfo,
} from '../types/frame';
import { getSupportRestraints, solveFrameDSM } from './femEngine';
import { cleanZero, fmtNum, solveLinearSystem } from './matrixMath';

const TOL = 1e-4;

function forceState(val: number): 'T' | 'C' | '0' {
  if (Math.abs(val) < 1e-3) return '0';
  return val > 0 ? 'T' : 'C';
}

function formatCoeffTerm(coeff: number, symbol: string, isFirst: boolean): string {
  const c = cleanZero(coeff, 1e-5);
  if (c === 0) return '';
  const sign = c < 0 ? (isFirst ? '-' : ' - ') : isFirst ? '' : ' + ';
  const absC = Math.abs(c);
  const coeffStr = Math.abs(absC - 1) < 1e-4 ? '' : `${fmtNum(absC, 3)}\\,`;
  return `${sign}${coeffStr}${symbol}`;
}

function formatConstTerm(val: number, isFirst: boolean): string {
  const v = cleanZero(val, 1e-4);
  if (v === 0) return '';
  const sign = v < 0 ? (isFirst ? '-' : ' - ') : isFirst ? '' : ' + ';
  return `${sign}${fmtNum(Math.abs(v), 2)}`;
}

function buildLinearEqLatex(
  unknownTerms: Array<{ coeff: number; symbol: string }>,
  constantSum: number
): string {
  let expr = '';
  let first = true;
  for (const t of unknownTerms) {
    const piece = formatCoeffTerm(t.coeff, t.symbol, first);
    if (piece) {
      expr += piece;
      first = false;
    }
  }
  const constPiece = formatConstTerm(constantSum, first);
  if (constPiece) {
    expr += constPiece;
    first = false;
  }
  if (!expr) expr = '0';
  return `${expr} = 0`;
}

/**
 * Iterative zero-force member detection using the two classical rules:
 * Rule 1: Unloaded, unsupported joint with 2 non-collinear active bars -> both are zero-force.
 * Rule 2: Unloaded, unsupported joint with 3 active bars where 2 are collinear -> the 3rd is zero-force.
 */
function detectZeroForceMembers(
  model: FrameModel,
  nodes: NodeResult[],
  members: MemberResult[]
): TrussZeroForceInfo[] {
  const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
  const loadMap = new Map<string, { fx: number; fy: number }>();
  for (const nl of model.nodalLoads) {
    const cur = loadMap.get(nl.nodeId) ?? { fx: 0, fy: 0 };
    loadMap.set(nl.nodeId, { fx: cur.fx + nl.fx, fy: cur.fy + nl.fy });
  }

  const activeBars = new Set(members.map((m) => m.memberId));
  const barById = new Map(members.map((m) => [m.memberId, m]));
  const detected: TrussZeroForceInfo[] = [];

  let changed = true;
  while (changed) {
    changed = false;
    for (const n of nodes) {
      // Must have zero external load and zero support reactions
      const ext = loadMap.get(n.nodeId) ?? { fx: 0, fy: 0 };
      const hasLoad = Math.abs(ext.fx) > 1e-5 || Math.abs(ext.fy) > 1e-5;
      const hasSupport = n.support !== 'free';
      if (hasLoad || hasSupport) continue;

      const inc = [...activeBars]
        .map((id) => barById.get(id)!)
        .filter((m) => m.startNodeId === n.nodeId || m.endNodeId === n.nodeId);

      const unitVec = (m: MemberResult) => {
        const otherId = m.startNodeId === n.nodeId ? m.endNodeId : m.startNodeId;
        const other = nodeMap.get(otherId)!;
        const dx = other.x - n.x;
        const dy = other.y - n.y;
        const L = Math.hypot(dx, dy) || 1;
        return { ux: dx / L, uy: dy / L };
      };

      if (inc.length === 2) {
        const v0 = unitVec(inc[0]);
        const v1 = unitVec(inc[1]);
        const cross = Math.abs(v0.ux * v1.uy - v0.uy * v1.ux);
        if (cross > 1e-3) {
          for (const m of inc) {
            if (Math.abs(m.samples[0]?.N ?? 0) < 1e-2) {
              activeBars.delete(m.memberId);
              detected.push({
                memberId: m.memberId,
                jointId: n.nodeId,
                rule: 'two_bar_unloaded',
                reason: `節點 ${n.nodeId} 無外力且無支承，僅連 2 支不共線桿件（${inc[0].memberId}、${inc[1].memberId}），故兩桿皆為零力桿。`,
              });
              changed = true;
            }
          }
        }
      } else if (inc.length === 3) {
        const vecs = inc.map(unitVec);
        // Check each pair for collinearity
        const pairs: Array<[number, number, number]> = [
          [0, 1, 2],
          [0, 2, 1],
          [1, 2, 0],
        ];
        for (const [i, j, k] of pairs) {
          const crossIJ = Math.abs(vecs[i].ux * vecs[j].uy - vecs[i].uy * vecs[j].ux);
          const crossIK = Math.abs(vecs[i].ux * vecs[k].uy - vecs[i].uy * vecs[k].ux);
          if (crossIJ < 1e-3 && crossIK > 1e-3) {
            const third = inc[k];
            if (Math.abs(third.samples[0]?.N ?? 0) < 1e-2) {
              activeBars.delete(third.memberId);
              detected.push({
                memberId: third.memberId,
                jointId: n.nodeId,
                rule: 'three_bar_collinear',
                reason: `節點 ${n.nodeId} 無外力且無支承，${inc[i].memberId} 與 ${inc[j].memberId} 共線，故第 3 支桿件 ${third.memberId} 為零力桿。`,
              });
              changed = true;
              break;
            }
          }
        }
      }
    }
  }

  return detected;
}

/**
 * Method of Joints (節點法):
 * Greedily eliminates joints with 1 or 2 unknown bars by solving actual 1x1 / 2x2
 * equilibrium equations (sum Fx = 0, sum Fy = 0).
 */
function solveMethodOfJoints(
  model: FrameModel,
  nodes: NodeResult[],
  members: MemberResult[],
  indeterminacy: number
): TrussDerivation['joints'] {
  if (indeterminacy > 0) {
    return {
      applicable: false,
      reason: `此桁架為 ${indeterminacy} 次靜不定（m + r - 2j = ${indeterminacy}），僅靠靜力平衡方程無法以節點法獨立解出所有桿件內力；請改用「迴路法」或「傳統結構矩陣法」。`,
      steps: [],
      unsolvedMemberIds: members.map((m) => m.memberId),
      maxErrorVsFem: 0,
    };
  }

  const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
  const loadMap = new Map<string, { fx: number; fy: number }>();
  for (const nl of model.nodalLoads) {
    const cur = loadMap.get(nl.nodeId) ?? { fx: 0, fy: 0 };
    loadMap.set(nl.nodeId, { fx: cur.fx + nl.fx, fy: cur.fy + nl.fy });
  }

  const solvedForces = new Map<string, number>();
  const steps: TrussJointStep[] = [];
  const visitedNodes = new Set<string>();

  // Sort nodes left-to-right, bottom-to-top for natural textbook solving order
  const orderedNodes = [...nodes].sort((a, b) => a.x - b.x || a.y - b.y);

  while (solvedForces.size < members.length) {
    let bestCandidate: {
      node: NodeResult;
      bars: TrussJointBarEntry[];
      unknowns: TrussJointBarEntry[];
      det: number;
    } | null = null;

    for (const n of orderedNodes) {
      if (visitedNodes.has(n.nodeId)) continue;
      const inc = members.filter((m) => m.startNodeId === n.nodeId || m.endNodeId === n.nodeId);
      const bars: TrussJointBarEntry[] = inc.map((m) => {
        const otherId = m.startNodeId === n.nodeId ? m.endNodeId : m.startNodeId;
        const other = nodeMap.get(otherId)!;
        const dx = other.x - n.x;
        const dy = other.y - n.y;
        const L = Math.hypot(dx, dy) || 1;
        const known = solvedForces.has(m.memberId);
        return {
          memberId: m.memberId,
          otherNodeId: otherId,
          ux: dx / L,
          uy: dy / L,
          known,
          force: known ? solvedForces.get(m.memberId)! : 0,
        };
      });

      const unknowns = bars.filter((b) => !b.known);
      if (unknowns.length === 0) {
        visitedNodes.add(n.nodeId);
        continue;
      }
      if (unknowns.length > 2) continue;

      let det = 1;
      if (unknowns.length === 2) {
        det = unknowns[0].ux * unknowns[1].uy - unknowns[0].uy * unknowns[1].ux;
        if (Math.abs(det) < 1e-4) continue; // Collinear unknowns cannot be uniquely separated
      }

      if (
        !bestCandidate ||
        unknowns.length < bestCandidate.unknowns.length
      ) {
        bestCandidate = { node: n, bars, unknowns, det };
        if (unknowns.length === 1) break;
      }
    }

    if (!bestCandidate) break;

    const { node, bars, unknowns, det } = bestCandidate;
    visitedNodes.add(node.nodeId);

    const ext = loadMap.get(node.nodeId) ?? { fx: 0, fy: 0 };
    const rx = cleanZero(node.rx, 1e-5);
    const ry = cleanZero(node.ry, 1e-5);

    let knownSumX = ext.fx + rx;
    let knownSumY = ext.fy + ry;
    for (const b of bars) {
      if (b.known) {
        knownSumX += b.ux * b.force;
        knownSumY += b.uy * b.force;
      }
    }

    const newlySolved: Array<{ memberId: string; force: number; state: 'T' | 'C' | '0' }> = [];
    const solveStepsLatex: string[] = [];

    // Build uncollapsed term-by-term substitution strings for sum Fx = 0 and sum Fy = 0
    const buildExpandedJointEq = (axis: 'x' | 'y'): string => {
      const terms: string[] = [];
      for (const b of bars) {
        const u = cleanZero(axis === 'x' ? b.ux : b.uy, 1e-5);
        if (u === 0) continue;
        if (!b.known) {
          terms.push(formatCoeffTerm(u, `N_{${b.memberId}}`, terms.length === 0));
        } else {
          const fVal = cleanZero(b.force, 1e-4);
          const sign = terms.length === 0 ? '' : ' + ';
          terms.push(`${sign}(${fmtNum(u, 3)})(${fmtNum(fVal, 2)})`);
        }
      }
      const extVal = cleanZero(axis === 'x' ? ext.fx : ext.fy, 1e-5);
      if (extVal !== 0) {
        terms.push(formatConstTerm(extVal, terms.length === 0));
      }
      const rVal = cleanZero(axis === 'x' ? rx : ry, 1e-5);
      if (rVal !== 0) {
        terms.push(formatConstTerm(rVal, terms.length === 0));
      }
      const lhs = terms.length > 0 ? terms.join('') : '0';
      return `\\sum F_${axis} = 0:\\quad ${lhs} = 0`;
    };

    const expandedFxLatex = buildExpandedJointEq('x');
    const expandedFyLatex = buildExpandedJointEq('y');

    if (unknowns.length === 1) {
      const u = unknowns[0];
      const useX = Math.abs(u.ux) >= Math.abs(u.uy);
      const coeff = useX ? u.ux : u.uy;
      const rhs = useX ? knownSumX : knownSumY;
      const val = -rhs / coeff;
      const cleaned = cleanZero(val, 1e-4);
      solvedForces.set(u.memberId, cleaned);
      u.force = cleaned;
      newlySolved.push({ memberId: u.memberId, force: cleaned, state: forceState(cleaned) });
      solveStepsLatex.push(
        `N_{${u.memberId}} = \\frac{-(${fmtNum(rhs, 2)})}{${fmtNum(coeff, 3)}} = ${fmtNum(cleaned, 2)}`
      );
    } else {
      const [u1, u2] = unknowns;
      // u1.ux * N1 + u2.ux * N2 = -knownSumX
      // u1.uy * N1 + u2.uy * N2 = -knownSumY
      const n1 = cleanZero((-knownSumX * u2.uy - -knownSumY * u2.ux) / det, 1e-4);
      const n2 = cleanZero((u1.ux * -knownSumY - u1.uy * -knownSumX) / det, 1e-4);
      solvedForces.set(u1.memberId, n1);
      solvedForces.set(u2.memberId, n2);
      u1.force = n1;
      u2.force = n2;
      newlySolved.push({ memberId: u1.memberId, force: n1, state: forceState(n1) });
      newlySolved.push({ memberId: u2.memberId, force: n2, state: forceState(n2) });

      // Prefer natural hand-calculation substitution if one unknown is purely horizontal or vertical
      if (Math.abs(u1.uy) < 1e-4 && Math.abs(u2.uy) > 1e-4) {
        solveStepsLatex.push(
          `\\text{由 }\\sum F_y=0:\\quad N_{${u2.memberId}} = \\frac{-(${fmtNum(knownSumY, 2)})}{${fmtNum(u2.uy, 3)}} = ${fmtNum(n2, 2)}`
        );
        solveStepsLatex.push(
          `\\text{代入 }\\sum F_x=0:\\quad N_{${u1.memberId}} = \\frac{-(${fmtNum(knownSumX, 2)}) - (${fmtNum(u2.ux, 3)})(${fmtNum(n2, 2)})}{${fmtNum(u1.ux, 3)}} = ${fmtNum(n1, 2)}`
        );
      } else if (Math.abs(u2.uy) < 1e-4 && Math.abs(u1.uy) > 1e-4) {
        solveStepsLatex.push(
          `\\text{由 }\\sum F_y=0:\\quad N_{${u1.memberId}} = \\frac{-(${fmtNum(knownSumY, 2)})}{${fmtNum(u1.uy, 3)}} = ${fmtNum(n1, 2)}`
        );
        solveStepsLatex.push(
          `\\text{代入 }\\sum F_x=0:\\quad N_{${u2.memberId}} = \\frac{-(${fmtNum(knownSumX, 2)}) - (${fmtNum(u1.ux, 3)})(${fmtNum(n1, 2)})}{${fmtNum(u2.ux, 3)}} = ${fmtNum(n2, 2)}`
        );
      } else if (Math.abs(u1.ux) < 1e-4 && Math.abs(u2.ux) > 1e-4) {
        solveStepsLatex.push(
          `\\text{由 }\\sum F_x=0:\\quad N_{${u2.memberId}} = \\frac{-(${fmtNum(knownSumX, 2)})}{${fmtNum(u2.ux, 3)}} = ${fmtNum(n2, 2)}`
        );
        solveStepsLatex.push(
          `\\text{代入 }\\sum F_y=0:\\quad N_{${u1.memberId}} = \\frac{-(${fmtNum(knownSumY, 2)}) - (${fmtNum(u2.uy, 3)})(${fmtNum(n2, 2)})}{${fmtNum(u1.uy, 3)}} = ${fmtNum(n1, 2)}`
        );
      } else if (Math.abs(u2.ux) < 1e-4 && Math.abs(u1.ux) > 1e-4) {
        solveStepsLatex.push(
          `\\text{由 }\\sum F_x=0:\\quad N_{${u1.memberId}} = \\frac{-(${fmtNum(knownSumX, 2)})}{${fmtNum(u1.ux, 3)}} = ${fmtNum(n1, 2)}`
        );
        solveStepsLatex.push(
          `\\text{代入 }\\sum F_y=0:\\quad N_{${u2.memberId}} = \\frac{-(${fmtNum(knownSumY, 2)}) - (${fmtNum(u1.uy, 3)})(${fmtNum(n1, 2)})}{${fmtNum(u2.uy, 3)}} = ${fmtNum(n2, 2)}`
        );
      } else {
        solveStepsLatex.push(
          `D = (${fmtNum(u1.ux, 3)})(${fmtNum(u2.uy, 3)}) - (${fmtNum(u1.uy, 3)})(${fmtNum(u2.ux, 3)}) = ${fmtNum(det, 4)}`
        );
        solveStepsLatex.push(
          `N_{${u1.memberId}} = \\frac{(${fmtNum(-knownSumX, 2)})(${fmtNum(u2.uy, 3)}) - (${fmtNum(-knownSumY, 2)})(${fmtNum(u2.ux, 3)})}{${fmtNum(det, 4)}} = ${fmtNum(n1, 2)}`
        );
        solveStepsLatex.push(
          `N_{${u2.memberId}} = \\frac{(${fmtNum(u1.ux, 3)})(${fmtNum(-knownSumY, 2)}) - (${fmtNum(u1.uy, 3)})(${fmtNum(-knownSumX, 2)})}{${fmtNum(det, 4)}} = ${fmtNum(n2, 2)}`
        );
      }
    }

    const eqFxLatex = `\\sum F_x = 0:\\quad ${buildLinearEqLatex(
      unknowns.map((u) => ({ coeff: u.ux, symbol: `N_{${u.memberId}}` })),
      knownSumX
    )}`;
    const eqFyLatex = `\\sum F_y = 0:\\quad ${buildLinearEqLatex(
      unknowns.map((u) => ({ coeff: u.uy, symbol: `N_{${u.memberId}}` })),
      knownSumY
    )}`;

    steps.push({
      step: steps.length + 1,
      nodeId: node.nodeId,
      externalFx: cleanZero(ext.fx, 1e-5),
      externalFy: cleanZero(ext.fy, 1e-5),
      reactionFx: rx,
      reactionFy: ry,
      bars,
      eqFxLatex,
      eqFyLatex,
      expandedFxLatex,
      expandedFyLatex,
      solveStepsLatex,
      solved: newlySolved,
    });
  }

  const unsolvedMemberIds = members
    .filter((m) => !solvedForces.has(m.memberId))
    .map((m) => m.memberId);

  let maxErrorVsFem = 0;
  for (const m of members) {
    const f = solvedForces.get(m.memberId);
    if (f !== undefined) {
      const femN = m.samples[0]?.N ?? 0;
      maxErrorVsFem = Math.max(maxErrorVsFem, Math.abs(f - femN));
    }
  }

  return {
    applicable: steps.length > 0,
    reason:
      unsolvedMemberIds.length > 0
        ? `複合桁架有 ${unsolvedMemberIds.length} 支桿件無法僅靠單點兩未知數消去（${unsolvedMemberIds.join('、')}），建議搭配剖面法或結構矩陣法。`
        : undefined,
    steps,
    unsolvedMemberIds,
    maxErrorVsFem,
  };
}

/**
 * Method of Sections (剖面法):
 * Automatically discovers valid vertical cuts intersecting 2 or 3 bars, picks the
 * cleanest FBD side, finds moment centers (intersection of the other 2 cut bars)
 * or transverse force equilibrium (when the other 2 bars are parallel), and solves
 * each cut bar directly from static equilibrium.
 */
function solveMethodOfSections(
  model: FrameModel,
  nodes: NodeResult[],
  members: MemberResult[],
  indeterminacy: number
): TrussDerivation['sections'] {
  if (indeterminacy > 0) {
    return {
      applicable: false,
      reason: `此桁架為 ${indeterminacy} 次靜不定，單一剖面通常切過超過 3 支未知桿件（或具多餘外部反力），無法僅由三條靜力平衡方程求解；請改用「迴路法」或「傳統結構矩陣法」。`,
      cuts: [],
      maxErrorVsFem: 0,
    };
  }

  const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
  const loadMap = new Map<string, { fx: number; fy: number }>();
  for (const nl of model.nodalLoads) {
    const cur = loadMap.get(nl.nodeId) ?? { fx: 0, fy: 0 };
    loadMap.set(nl.nodeId, { fx: cur.fx + nl.fx, fy: cur.fy + nl.fy });
  }

  // Unique sorted x levels
  const uniqueXs: number[] = [];
  for (const x of [...nodes.map((n) => n.x)].sort((a, b) => a - b)) {
    if (uniqueXs.length === 0 || x - uniqueXs[uniqueXs.length - 1] > 1e-3) {
      uniqueXs.push(x);
    }
  }

  const cuts: TrussSectionCut[] = [];
  const seenCutKeys = new Set<string>();
  let maxErrorVsFem = 0;

  const minY = Math.min(...nodes.map((n) => n.y));
  const maxY = Math.max(...nodes.map((n) => n.y));
  const trussHeight = maxY - minY;

  // Record solved diagonal forces & panel shears for vertical web member formulas (2.3) & (2.4)
  interface SolvedDiagMeta {
    force: number;
    panelShear: number;
    trussHeight: number;
    isKDiag: boolean;
    kHalfHeight?: number;
    cutX: number;
  }
  const solvedDiagInfo = new Map<string, SolvedDiagMeta>();

  const buildPanelShearLatex = (forces: Array<{ fy: number }>, totalFy: number): string => {
    const terms: string[] = [];
    for (const f of forces) {
      const fy = cleanZero(f.fy, 1e-4);
      if (fy === 0) continue;
      if (terms.length === 0) {
        terms.push(fmtNum(fy, 2));
      } else {
        terms.push(fy > 0 ? ` + ${fmtNum(fy, 2)}` : ` - ${fmtNum(Math.abs(fy), 2)}`);
      }
    }
    const vClean = cleanZero(totalFy, 1e-4);
    if (terms.length === 0) return 'V = 0';
    if (terms.length === 1) return `V = ${fmtNum(vClean, 2)}`;
    return `V = ${terms.join('')} = ${fmtNum(vClean, 2)}`;
  };

  const buildShearFormulaLatex = (
    memberId: string,
    forces: Array<{ fy: number }>,
    totalFy: number,
    barLen: number,
    height: number,
    nVal: number
  ): string => {
    const shearStep = buildPanelShearLatex(forces, totalFy);
    const absV = Math.abs(cleanZero(totalFy, 1e-4));
    if (Math.abs(nVal) < 1e-4) {
      return `${shearStep};\\quad N_{${memberId}} = 0\\times\\frac{${fmtNum(barLen, 3)}}{${fmtNum(height, 2)}} = 0`;
    }
    const signStr = nVal > 0 ? '+' : '-';
    return `${shearStep};\\quad N_{${memberId}} = ${signStr}|V|\\cdot\\frac{L}{H} = ${signStr}${fmtNum(absV, 2)}\\times\\frac{${fmtNum(barLen, 3)}}{${fmtNum(height, 2)}} = ${fmtNum(nVal, 2)}`;
  };

  for (let i = 0; i < uniqueXs.length - 1; i++) {
    const xCut = 0.5 * (uniqueXs[i] + uniqueXs[i + 1]);
    const leftNodes = nodes.filter((n) => n.x < xCut);
    const rightNodes = nodes.filter((n) => n.x > xCut);
    if (leftNodes.length === 0 || rightNodes.length === 0) continue;

    const leftSet = new Set(leftNodes.map((n) => n.nodeId));
    const cutBars = members.filter((m) => {
      const sL = leftSet.has(m.startNodeId);
      const eL = leftSet.has(m.endNodeId);
      return sL !== eL;
    });

    if (cutBars.length < 2 || cutBars.length > 4) continue;

    const cutKey = cutBars
      .map((m) => m.memberId)
      .sort()
      .join('|');
    if (seenCutKeys.has(cutKey)) continue;
    seenCutKeys.add(cutKey);

    // Choose FBD side: prefer side with fewer supports, then fewer nodes
    const leftSupports = leftNodes.filter((n) => n.support !== 'free').length;
    const rightSupports = rightNodes.filter((n) => n.support !== 'free').length;
    const fbdSide: 'left' | 'right' =
      rightSupports < leftSupports
        ? 'right'
        : leftSupports < rightSupports
          ? 'left'
          : rightNodes.length < leftNodes.length
            ? 'right'
            : 'left';

    const fbdNodes = fbdSide === 'left' ? leftNodes : rightNodes;
    const fbdSet = new Set(fbdNodes.map((n) => n.nodeId));

    // Outward geometry for each cut bar from the FBD side
    interface CutBarGeom {
      member: MemberResult;
      px: number;
      py: number;
      ux: number;
      uy: number;
    }
    const barGeoms: CutBarGeom[] = cutBars.map((m) => {
      const fbdNodeId = fbdSet.has(m.startNodeId) ? m.startNodeId : m.endNodeId;
      const otherNodeId = fbdNodeId === m.startNodeId ? m.endNodeId : m.startNodeId;
      const p = nodeMap.get(fbdNodeId)!;
      const q = nodeMap.get(otherNodeId)!;
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const L = Math.hypot(dx, dy) || 1;
      return { member: m, px: p.x, py: p.y, ux: dx / L, uy: dy / L };
    });

    // External + reaction force & moment helpers on the chosen FBD
    const fbdExtForces = fbdNodes.map((n) => {
      const ext = loadMap.get(n.nodeId) ?? { fx: 0, fy: 0 };
      return {
        nodeId: n.nodeId,
        x: n.x,
        y: n.y,
        fx: ext.fx + cleanZero(n.rx, 1e-5),
        fy: ext.fy + cleanZero(n.ry, 1e-5),
      };
    });

    const sumExtFx = fbdExtForces.reduce((acc, f) => acc + f.fx, 0);
    const sumExtFy = fbdExtForces.reduce((acc, f) => acc + f.fy, 0);
    const sumExtMomentAbout = (ox: number, oy: number) =>
      fbdExtForces.reduce((acc, f) => acc + (f.x - ox) * f.fy - (f.y - oy) * f.fx, 0);

    const equations: TrussSectionEquation[] = [];
    const solvedInCut = new Map<string, number>();
    let isFourBarKCut = false;

    if (barGeoms.length === 4) {
      // K-Truss 4-bar section cut:
      // 2 inclined web diagonals meeting at mid-height node M (where all other bars at M are purely vertical
      // and M has no horizontal support restraint) + 2 horizontal parallel chords.
      // Step 1: Joint M horizontal equilibrium (ΣFx = 0) links the two diagonals.
      // Step 2: Section vertical equilibrium (ΣFy = 0) isolates both diagonals (Formula 2.2: V * L / H).
      // Step 3: Section moment equilibrium about top/bottom chord joints isolates chords (Formula 2.1: M / H).
      let kMatch: {
        kNode: NodeResult;
        d1: CutBarGeom;
        d2: CutBarGeom;
        c1: CutBarGeom;
        c2: CutBarGeom;
        v1x: number;
        v2x: number;
        fxM: number;
      } | null = null;

      outerK: for (let a = 0; a < 4; a++) {
        for (let b = a + 1; b < 4; b++) {
          const gA = barGeoms[a];
          const gB = barGeoms[b];
          if (
            Math.abs(gA.ux) < 1e-4 ||
            Math.abs(gA.uy) < 1e-4 ||
            Math.abs(gB.ux) < 1e-4 ||
            Math.abs(gB.uy) < 1e-4 ||
            gA.uy * gB.uy >= -1e-6
          ) {
            continue;
          }
          const mA = gA.member;
          const mB = gB.member;
          let sharedId: string | null = null;
          if (mA.startNodeId === mB.startNodeId || mA.startNodeId === mB.endNodeId) {
            sharedId = mA.startNodeId;
          } else if (mA.endNodeId === mB.startNodeId || mA.endNodeId === mB.endNodeId) {
            sharedId = mA.endNodeId;
          }
          if (!sharedId) continue;
          const kNode = nodeMap.get(sharedId);
          if (!kNode) continue;
          if (getSupportRestraints(kNode.support)[0]) continue;
          const otherAtM = members.filter(
            (mb) =>
              mb.memberId !== mA.memberId &&
              mb.memberId !== mB.memberId &&
              (mb.startNodeId === sharedId || mb.endNodeId === sharedId)
          );
          const allOtherVertical = otherAtM.every((mb) => {
            const n1 = nodeMap.get(mb.startNodeId);
            const n2 = nodeMap.get(mb.endNodeId);
            return n1 && n2 && Math.abs(n1.x - n2.x) < 1e-3;
          });
          if (!allOtherVertical) continue;

          const chords = barGeoms.filter((_, idx) => idx !== a && idx !== b);
          if (
            chords.length !== 2 ||
            Math.abs(chords[0].uy) > 1e-4 ||
            Math.abs(chords[1].uy) > 1e-4 ||
            Math.abs(chords[0].py - chords[1].py) < 1e-3
          ) {
            continue;
          }
          const otherAY =
            nodeMap.get(mA.startNodeId === sharedId ? mA.endNodeId : mA.startNodeId)!.y;
          const otherBY =
            nodeMap.get(mB.startNodeId === sharedId ? mB.endNodeId : mB.startNodeId)!.y;
          const [d1, d2] = otherAY >= otherBY ? [gA, gB] : [gB, gA];
          const [c1, c2] = chords[0].py >= chords[1].py ? [chords[0], chords[1]] : [chords[1], chords[0]];

          const mInFbd = fbdSet.has(sharedId);
          const v1x = mInFbd ? d1.ux : -d1.ux;
          const v2x = mInFbd ? d2.ux : -d2.ux;
          if (Math.abs(v2x) < 1e-4) continue;
          const fxM = loadMap.get(sharedId)?.fx ?? 0;

          kMatch = { kNode, d1, d2, c1, c2, v1x, v2x, fxM };
          break outerK;
        }
      }

      if (kMatch) {
        const { kNode, d1, d2, c1, c2, v1x, v2x, fxM } = kMatch;
        const ratio = v1x / v2x;
        const denom = d1.uy - d2.uy * ratio;
        if (Math.abs(denom) > 1e-4) {
          isFourBarKCut = true;
          const H = Math.abs(c1.py - c2.py);
          const isSymUnloadedM = Math.abs(ratio - 1) < 1e-4 && Math.abs(fxM) < 1e-4;
          const effFy = sumExtFy - (d2.uy * fxM) / v2x;
          const nD1 = cleanZero(-effFy / denom, 1e-4);
          const nD2 = cleanZero(-ratio * nD1 - fxM / v2x, 1e-4);
          solvedInCut.set(d1.member.memberId, nD1);
          solvedInCut.set(d2.member.memberId, nD2);

          const hTop = Math.abs(c1.py - kNode.y);
          const hBot = Math.abs(kNode.y - c2.py);
          solvedDiagInfo.set(d1.member.memberId, {
            force: nD1,
            panelShear: Math.abs(sumExtFy),
            trussHeight: H,
            isKDiag: isSymUnloadedM,
            kHalfHeight: hTop,
            cutX: xCut,
          });
          solvedDiagInfo.set(d2.member.memberId, {
            force: nD2,
            panelShear: Math.abs(sumExtFy),
            trussHeight: H,
            isKDiag: isSymUnloadedM,
            kHalfHeight: hBot,
            cutX: xCut,
          });

          const fyTerms: string[] = [];
          for (const f of fbdExtForces) {
            const fy = cleanZero(f.fy, 1e-4);
            if (fy !== 0) fyTerms.push(formatConstTerm(fy, false));
          }
          if (Math.abs(fxM) > 1e-4) {
            const subTerm = cleanZero(-(d2.uy * fxM) / v2x, 1e-4);
            if (subTerm !== 0) fyTerms.push(formatConstTerm(subTerm, false));
          }

          const matchesDiagRule22 =
            isSymUnloadedM &&
            H > 1e-3 &&
            Math.abs(Math.abs(nD1) - (Math.abs(sumExtFy) * d1.member.length) / H) < 1e-3;

          // 1. Upper diagonal d1 via panel shear V + joint M ΣFx = 0 (Formula 2.2)
          const relTex = isSymUnloadedM
            ? `N_{${d2.member.memberId}} = -N_{${d1.member.memberId}}`
            : `N_{${d2.member.memberId}} = -(${fmtNum(ratio, 3)})\\,N_{${d1.member.memberId}}${Math.abs(fxM) > 1e-4 ? ` - (${fmtNum(fxM / v2x, 2)})` : ''}`;
          equations.push({
            targetMemberId: d1.member.memberId,
            equationType: 'fy',
            description: matchesDiagRule22
              ? `先求格間剪力 V = ${fmtNum(cleanZero(sumExtFy, 1e-4), 2)}，再由節點 ${kNode.nodeId} 水平平衡（ΣFx = 0）得 N_${d2.member.memberId} = −N_${d1.member.memberId}（兩支斜腹桿共同承擔剪力），依斜桿公式（斜桿內力 = 格間剪力 × 斜桿長 / 桁高，L = ${fmtNum(d1.member.length, 3)} m、H = ${fmtNum(H, 2)} m）求得上斜腹桿 N_${d1.member.memberId}。`
              : isSymUnloadedM
                ? `先由節點 ${kNode.nodeId} 水平平衡（ΣFx = 0，豎桿無水平分力）得 N_${d2.member.memberId} = −N_${d1.member.memberId}，代入剖面 ΣFy = 0 直接求得上斜腹桿 N_${d1.member.memberId}。`
                : `由節點 ${kNode.nodeId} 之 ΣFx = 0 建立兩支斜腹桿關係，代入剖面 ΣFy = 0 直接求得 N_${d1.member.memberId}。`,
            eqLatex: matchesDiagRule22
              ? buildShearFormulaLatex(
                  d1.member.memberId,
                  fbdExtForces,
                  sumExtFy,
                  d1.member.length,
                  H,
                  nD1
                )
              : `\\text{節點 }${kNode.nodeId}\\;(\\sum F_x=0):\\; ${relTex};\\quad \\sum F_y = 0:\\; ${buildLinearEqLatex(
                  [{ coeff: denom, symbol: `N_{${d1.member.memberId}}` }],
                  effFy
                )} \\implies N_{${d1.member.memberId}} = ${fmtNum(nD1, 2)}`,
            expandedEqLatex: matchesDiagRule22
              ? buildShearFormulaLatex(
                  d1.member.memberId,
                  fbdExtForces,
                  sumExtFy,
                  d1.member.length,
                  H,
                  nD1
                )
              : `\\sum F_y = 0:\\quad (${fmtNum(d1.uy, 3)} - (${fmtNum(d2.uy, 3)})\\cdot ${fmtNum(ratio, 3)})\\,N_{${d1.member.memberId}}${fyTerms.join('')} = 0 \\implies N_{${d1.member.memberId}} = \\frac{-(${fmtNum(effFy, 2)})}{${fmtNum(denom, 3)}} = ${fmtNum(nD1, 2)}`,
            solvedForce: nD1,
            state: forceState(nD1),
          });

          // 2. Lower diagonal d2 from joint M ΣFx = 0
          equations.push({
            targetMemberId: d2.member.memberId,
            equationType: 'fx',
            description: isSymUnloadedM
              ? `由節點 ${kNode.nodeId} 之水平力平衡 ΣFx = 0（兩支斜腹桿等值反向、一拉一壓，同由 |V| × L / H 決定）求得下斜腹桿 N_${d2.member.memberId}。`
              : `將 N_${d1.member.memberId} 代入節點 ${kNode.nodeId} 之 ΣFx = 0 求得下斜腹桿 N_${d2.member.memberId}。`,
            eqLatex: `\\text{節點 }${kNode.nodeId}\\;(\\sum F_x=0):\\quad ${relTex} \\implies N_{${d2.member.memberId}} = ${fmtNum(nD2, 2)}`,
            expandedEqLatex: isSymUnloadedM
              ? `N_{${d2.member.memberId}} = -N_{${d1.member.memberId}} = -(${fmtNum(nD1, 2)}) = ${fmtNum(nD2, 2)}`
              : `N_{${d2.member.memberId}} = -(${fmtNum(ratio, 3)})(${fmtNum(nD1, 2)}) - (${fmtNum(fxM / v2x, 2)}) = ${fmtNum(nD2, 2)}`,
            solvedForce: nD2,
            state: forceState(nD2),
          });

          // 3 & 4. Top chord c1 & bottom chord c2 via moment equilibrium (Formula 2.1: M / H)
          const chordPairs: Array<{ target: CutBarGeom; elim: CutBarGeom; roleLabel: string }> = [
            { target: c1, elim: c2, roleLabel: '上弦桿' },
            { target: c2, elim: c1, roleLabel: '下弦桿' },
          ];
          for (const { target, elim, roleLabel } of chordPairs) {
            const ox = kNode.x;
            const oy = elim.py;
            const arm = (target.px - ox) * target.uy - (target.py - oy) * target.ux;
            if (Math.abs(arm) > 1e-3) {
              const mExt = sumExtMomentAbout(ox, oy);
              const armD1 = (d1.px - ox) * d1.uy - (d1.py - oy) * d1.ux;
              const armD2 = (d2.px - ox) * d2.uy - (d2.py - oy) * d2.ux;
              const mDiag = cleanZero(armD1 * nD1 + armD2 * nD2, 1e-4);
              const totalRhs = mExt + mDiag;
              const nVal = cleanZero(-totalRhs / arm, 1e-4);
              solvedInCut.set(target.member.memberId, nVal);

              const matchedNode = nodes.find((nd) => Math.hypot(nd.x - ox, nd.y - oy) < 1e-2);
              const centerLabel = matchedNode
                ? `節點 ${matchedNode.nodeId}`
                : `交點 (${fmtNum(ox, 2)}, ${fmtNum(oy, 2)})`;
              const mSym = matchedNode ? `M_{${matchedNode.nodeId}}` : 'M_O';
              const extTerms: string[] = [];
              for (const f of fbdExtForces) {
                const dx = cleanZero(f.x - ox, 1e-4);
                const dy = cleanZero(f.y - oy, 1e-4);
                const fy = cleanZero(f.fy, 1e-4);
                const fx = cleanZero(f.fx, 1e-4);
                if (Math.abs(dx * fy) > 1e-4) {
                  extTerms.push(` + (${fmtNum(dx, 2)})(${fmtNum(fy, 2)})`);
                }
                if (Math.abs(dy * fx) > 1e-4) {
                  extTerms.push(` - (${fmtNum(dy, 2)})(${fmtNum(fx, 2)})`);
                }
              }
              if (Math.abs(mDiag) > 1e-4) {
                extTerms.push(formatConstTerm(mDiag, false));
              }
              const expandedEqLatex = `\\sum ${mSym} = 0:\\quad (${fmtNum(arm, 3)})\\,N_{${target.member.memberId}}${extTerms.join('')} = 0 \\implies N_{${target.member.memberId}} = \\frac{-(${fmtNum(totalRhs, 2)})}{${fmtNum(arm, 3)}} = ${fmtNum(nVal, 2)}`;

              equations.push({
                targetMemberId: target.member.memberId,
                equationType: 'moment',
                momentCenterLabel: centerLabel,
                momentCenterX: ox,
                momentCenterY: oy,
                description:
                  Math.abs(mDiag) < 1e-4
                    ? `對${centerLabel} 取力矩平衡（${roleLabel}公式：內力 = 彎矩 / 桁高，H = ${fmtNum(Math.abs(arm), 2)} m）：${elim.member.memberId} 通過該點且兩支斜腹桿 ${d1.member.memberId}、${d2.member.memberId} 交於節點 ${kNode.nodeId} 水平分力互消、合力矩為零，直接求得 N_${target.member.memberId}。`
                    : `對${centerLabel} 取力矩平衡並代入已解斜腹桿力，消去 ${elim.member.memberId} 直接求得 N_${target.member.memberId}。`,
                eqLatex: `\\sum ${mSym} = 0:\\quad ${buildLinearEqLatex(
                  [{ coeff: arm, symbol: `N_{${target.member.memberId}}` }],
                  totalRhs
                )} \\implies N_{${target.member.memberId}} = ${fmtNum(nVal, 2)}`,
                expandedEqLatex,
                solvedForce: nVal,
                state: forceState(nVal),
              });
            }
          }
        }
      }
    } else if (barGeoms.length === 3) {
      // Try single-unknown isolation for each of the 3 bars
      for (let t = 0; t < 3; t++) {
        const target = barGeoms[t];
        const others = barGeoms.filter((_, idx) => idx !== t);
        const [b1, b2] = others;

        // Check if b1 and b2 intersect at a finite point O
        const det = b1.ux * b2.uy - b1.uy * b2.ux;
        if (Math.abs(det) > 1e-4) {
          const rhsX = b2.px - b1.px;
          const rhsY = b2.py - b1.py;
          const sParam = (rhsX * b2.uy - rhsY * b2.ux) / det;
          const ox = b1.px + sParam * b1.ux;
          const oy = b1.py + sParam * b1.uy;
          const arm = (target.px - ox) * target.uy - (target.py - oy) * target.ux;
          if (Math.abs(arm) > 1e-3) {
            const mExt = sumExtMomentAbout(ox, oy);
            const nVal = cleanZero(-mExt / arm, 1e-4);
            solvedInCut.set(target.member.memberId, nVal);

            const matchedNode = nodes.find(
              (nd) => Math.hypot(nd.x - ox, nd.y - oy) < 1e-2
            );
            const centerLabel = matchedNode
              ? `節點 ${matchedNode.nodeId}`
              : `交點 (${fmtNum(ox, 2)}, ${fmtNum(oy, 2)})`;
            const mSym = matchedNode ? `M_{${matchedNode.nodeId}}` : 'M_O';
            const extTerms: string[] = [];
            for (const f of fbdExtForces) {
              const dx = cleanZero(f.x - ox, 1e-4);
              const dy = cleanZero(f.y - oy, 1e-4);
              const fy = cleanZero(f.fy, 1e-4);
              const fx = cleanZero(f.fx, 1e-4);
              if (Math.abs(dx * fy) > 1e-4) {
                extTerms.push(` + (${fmtNum(dx, 2)})(${fmtNum(fy, 2)})`);
              }
              if (Math.abs(dy * fx) > 1e-4) {
                extTerms.push(` - (${fmtNum(dy, 2)})(${fmtNum(fx, 2)})`);
              }
            }
            const extStr = extTerms.join('');
            const isParallelHorizChord =
              Math.abs(target.uy) < 1e-4 &&
              (Math.abs(b1.uy) < 1e-4 || Math.abs(b2.uy) < 1e-4) &&
              trussHeight > 1e-3 &&
              Math.abs(Math.abs(arm) - trussHeight) < 1e-2;
            const expandedEqLatex = `\\sum ${mSym} = 0:\\quad (${fmtNum(arm, 3)})\\,N_{${target.member.memberId}}${extStr} = 0 \\implies N_{${target.member.memberId}} = \\frac{-(${fmtNum(mExt, 2)})}{${fmtNum(arm, 3)}} = ${fmtNum(nVal, 2)}`;

            equations.push({
              targetMemberId: target.member.memberId,
              equationType: 'moment',
              momentCenterLabel: centerLabel,
              momentCenterX: ox,
              momentCenterY: oy,
              description: isParallelHorizChord
                ? `對 ${b1.member.memberId} 與 ${b2.member.memberId} 交點（${centerLabel}）取力矩平衡（弦桿公式：內力 = 彎矩 / 桁高，H = ${fmtNum(Math.abs(arm), 2)} m），直接消去另兩桿求 N_${target.member.memberId}。`
                : `對 ${b1.member.memberId} 與 ${b2.member.memberId} 延長線交點（${centerLabel}）取力矩平衡，直接消去另兩桿求 N_${target.member.memberId}。`,
              eqLatex: `\\sum ${mSym} = 0:\\quad ${buildLinearEqLatex(
                [{ coeff: arm, symbol: `N_{${target.member.memberId}}` }],
                mExt
              )} \\implies N_{${target.member.memberId}} = ${fmtNum(nVal, 2)}`,
              expandedEqLatex,
              solvedForce: nVal,
              state: forceState(nVal),
            });
            continue;
          }
        } else {
          // b1 and b2 are parallel -> project perpendicular to their direction!
          const nx = Math.abs(b1.uy) < 1e-4 ? 0 : Math.abs(b1.ux) < 1e-4 ? 1 : -b1.uy;
          const ny = Math.abs(b1.uy) < 1e-4 ? 1 : Math.abs(b1.ux) < 1e-4 ? 0 : b1.ux;
          const proj = target.ux * nx + target.uy * ny;
          if (Math.abs(proj) > 1e-4) {
            const fExt = nx * sumExtFx + ny * sumExtFy;
            const nVal = cleanZero(-fExt / proj, 1e-4);
            solvedInCut.set(target.member.memberId, nVal);
            const isVerticalEq = Math.abs(nx) < 1e-4;
            const eqHead = isVerticalEq ? '\\sum F_y = 0' : '\\sum F_x = 0';
            const fTerms: string[] = [];
            for (const f of fbdExtForces) {
              const comp = cleanZero(nx * f.fx + ny * f.fy, 1e-4);
              if (comp !== 0) {
                fTerms.push(formatConstTerm(comp, false));
              }
            }
            const panelH = Math.abs(b1.py - b2.py);
            const matchesDiagRule22 =
              isVerticalEq &&
              panelH > 1e-3 &&
              Math.abs(Math.abs(nVal) - (Math.abs(fExt) * target.member.length) / panelH) < 1e-3;
            if (isVerticalEq && Math.abs(target.ux) > 1e-4 && Math.abs(target.uy) > 1e-4) {
              solvedDiagInfo.set(target.member.memberId, {
                force: nVal,
                panelShear: Math.abs(fExt),
                trussHeight: panelH > 1e-3 ? panelH : trussHeight,
                isKDiag: false,
                cutX: xCut,
              });
            }
            const expandedEqLatex = matchesDiagRule22
              ? buildShearFormulaLatex(
                  target.member.memberId,
                  fbdExtForces,
                  fExt,
                  target.member.length,
                  panelH,
                  nVal
                )
              : `${eqHead}:\\quad (${fmtNum(proj, 3)})\\,N_{${target.member.memberId}}${fTerms.join('')} = 0 \\implies N_{${target.member.memberId}} = \\frac{-(${fmtNum(fExt, 2)})}{${fmtNum(proj, 3)}} = ${fmtNum(nVal, 2)}`;
            equations.push({
              targetMemberId: target.member.memberId,
              equationType: isVerticalEq ? 'fy' : 'fx',
              description: matchesDiagRule22
                ? `${b1.member.memberId} 與 ${b2.member.memberId} 為平行水平弦桿，先求格間剪力 V = ${fmtNum(cleanZero(fExt, 1e-4), 2)}，再依斜桿公式（斜桿內力 = 格間剪力 × 斜桿長 / 桁高，L = ${fmtNum(target.member.length, 3)} m、H = ${fmtNum(panelH, 2)} m）求得 N_${target.member.memberId}。`
                : `${b1.member.memberId} 與 ${b2.member.memberId} 互相平行，取垂直該方向之力平衡（${isVerticalEq ? 'ΣFy = 0' : 'ΣFx = 0'}）直接求 N_${target.member.memberId}。`,
              eqLatex: matchesDiagRule22
                ? expandedEqLatex
                : `${eqHead}:\\quad ${buildLinearEqLatex(
                    [{ coeff: proj, symbol: `N_{${target.member.memberId}}` }],
                    fExt
                  )} \\implies N_{${target.member.memberId}} = ${fmtNum(nVal, 2)}`,
              expandedEqLatex,
              solvedForce: nVal,
              state: forceState(nVal),
            });
            continue;
          }
        }
      }
    } else if (barGeoms.length === 2) {
      // 2-bar end-panel cut with 1 horizontal chord + 1 inclined diagonal spanning height H:
      // Compute panel shear V first, then N_diag = ±|V| * L / H, leaving horizontal chord for ΣFx = 0.
      const [gA, gB] = barGeoms;
      const gHoriz = Math.abs(gA.uy) < 1e-4 ? gA : Math.abs(gB.uy) < 1e-4 ? gB : null;
      const gDiag = gHoriz === gA ? gB : gHoriz === gB ? gA : null;
      if (gHoriz && gDiag && Math.abs(gDiag.ux) > 1e-4 && Math.abs(gDiag.uy) > 1e-4) {
        const nS = nodeMap.get(gDiag.member.startNodeId)!;
        const nE = nodeMap.get(gDiag.member.endNodeId)!;
        const diagH = Math.abs(nS.y - nE.y);
        const nDiag = cleanZero(-sumExtFy / gDiag.uy, 1e-4);
        if (
          diagH > 1e-3 &&
          Math.abs(Math.abs(nDiag) - (Math.abs(sumExtFy) * gDiag.member.length) / diagH) < 1e-3
        ) {
          solvedInCut.set(gDiag.member.memberId, nDiag);
          solvedDiagInfo.set(gDiag.member.memberId, {
            force: nDiag,
            panelShear: Math.abs(sumExtFy),
            trussHeight: diagH,
            isKDiag: false,
            cutX: xCut,
          });
          const formulaTex = buildShearFormulaLatex(
            gDiag.member.memberId,
            fbdExtForces,
            sumExtFy,
            gDiag.member.length,
            diagH,
            nDiag
          );
          equations.push({
            targetMemberId: gDiag.member.memberId,
            equationType: 'fy',
            description: `${gHoriz.member.memberId} 為水平弦桿（無豎向分力），先求格間剪力 V = ${fmtNum(cleanZero(sumExtFy, 1e-4), 2)}，再依斜桿公式（斜桿內力 = 格間剪力 × 斜桿長 / 桁高，L = ${fmtNum(gDiag.member.length, 3)} m、H = ${fmtNum(diagH, 2)} m）求得斜桿 N_${gDiag.member.memberId}。`,
            eqLatex: formulaTex,
            expandedEqLatex: formulaTex,
            solvedForce: nDiag,
            state: forceState(nDiag),
          });
        }
      }
    }

    // Fallback for 2-bar cuts or any remaining unsolved bar in a 3-bar cut
    if (barGeoms.length <= 3) {
      for (const bg of barGeoms) {
        if (solvedInCut.has(bg.member.memberId)) continue;
        const remaining = barGeoms.filter((g) => !solvedInCut.has(g.member.memberId));
        if (remaining.length === 1) {
          let kFx = sumExtFx;
          let kFy = sumExtFy;
          for (const g of barGeoms) {
            const v = solvedInCut.get(g.member.memberId);
            if (v !== undefined) {
              kFx += g.ux * v;
              kFy += g.uy * v;
            }
          }
          const useX = Math.abs(bg.ux) >= Math.abs(bg.uy);
          const coeff = useX ? bg.ux : bg.uy;
          if (Math.abs(coeff) > 1e-4) {
            const rhs = useX ? kFx : kFy;
            const nVal = cleanZero(-rhs / coeff, 1e-4);
            solvedInCut.set(bg.member.memberId, nVal);
            if (Math.abs(bg.ux) > 1e-4 && Math.abs(bg.uy) > 1e-4) {
              solvedDiagInfo.set(bg.member.memberId, {
                force: nVal,
                panelShear: Math.abs(sumExtFy),
                trussHeight,
                isKDiag: false,
                cutX: xCut,
              });
            }
            equations.push({
              targetMemberId: bg.member.memberId,
              equationType: useX ? 'fx' : 'fy',
              description: `代入已解得桿力，由 ${useX ? 'ΣFx = 0' : 'ΣFy = 0'} 求得 N_${bg.member.memberId}。`,
              eqLatex: `\\sum ${useX ? 'F_x' : 'F_y'} = 0:\\quad ${buildLinearEqLatex(
                [{ coeff, symbol: `N_{${bg.member.memberId}}` }],
                rhs
              )} \\implies N_{${bg.member.memberId}} = ${fmtNum(nVal, 2)}`,
              solvedForce: nVal,
              state: forceState(nVal),
            });
          }
        } else if (remaining.length === 2) {
          const [g1, g2] = remaining;
          const det2 = g1.ux * g2.uy - g1.uy * g2.ux;
          if (Math.abs(det2) > 1e-4) {
            let kFx = sumExtFx;
            let kFy = sumExtFy;
            for (const g of barGeoms) {
              const v = solvedInCut.get(g.member.memberId);
              if (v !== undefined) {
                kFx += g.ux * v;
                kFy += g.uy * v;
              }
            }
            const n1 = cleanZero((-kFx * g2.uy - -kFy * g2.ux) / det2, 1e-4);
            const n2 = cleanZero((g1.ux * -kFy - g1.uy * -kFx) / det2, 1e-4);
            solvedInCut.set(g1.member.memberId, n1);
            solvedInCut.set(g2.member.memberId, n2);
            for (const [g, val] of [
              [g1, n1],
              [g2, n2],
            ] as Array<[CutBarGeom, number]>) {
              if (Math.abs(g.ux) > 1e-4 && Math.abs(g.uy) > 1e-4) {
                solvedDiagInfo.set(g.member.memberId, {
                  force: val,
                  panelShear: Math.abs(sumExtFy),
                  trussHeight,
                  isKDiag: false,
                  cutX: xCut,
                });
              }
            }
            equations.push({
              targetMemberId: g1.member.memberId,
              equationType: 'fx',
              description: `由剖面自由體之 ΣFx = 0 與 ΣFy = 0 聯立求解 N_${g1.member.memberId}。`,
              eqLatex: `\\sum F_x = 0:\\quad ${buildLinearEqLatex(
                [
                  { coeff: g1.ux, symbol: `N_{${g1.member.memberId}}` },
                  { coeff: g2.ux, symbol: `N_{${g2.member.memberId}}` },
                ],
                kFx
              )} \\implies N_{${g1.member.memberId}} = ${fmtNum(n1, 2)}`,
              solvedForce: n1,
              state: forceState(n1),
            });
            equations.push({
              targetMemberId: g2.member.memberId,
              equationType: 'fy',
              description: `由剖面自由體之 ΣFy = 0 聯立求解 N_${g2.member.memberId}。`,
              eqLatex: `\\sum F_y = 0:\\quad ${buildLinearEqLatex(
                [
                  { coeff: g1.uy, symbol: `N_{${g1.member.memberId}}` },
                  { coeff: g2.uy, symbol: `N_{${g2.member.memberId}}` },
                ],
                kFy
              )} \\implies N_{${g2.member.memberId}} = ${fmtNum(n2, 2)}`,
              solvedForce: n2,
              state: forceState(n2),
            });
          }
          break;
        }
      }
    }

    if (equations.length === cutBars.length) {
      for (const eq of equations) {
        const m = members.find((mb) => mb.memberId === eq.targetMemberId);
        if (m) {
          maxErrorVsFem = Math.max(maxErrorVsFem, Math.abs(eq.solvedForce - (m.samples[0]?.N ?? 0)));
        }
      }
      cuts.push({
        cutIndex: cuts.length + 1,
        label: isFourBarKCut
          ? `剖面 ${cuts.length + 1}-${cuts.length + 1}（4 桿剖面，x = ${fmtNum(xCut, 2)} m）`
          : `剖面 ${cuts.length + 1}-${cuts.length + 1}（x = ${fmtNum(xCut, 2)} m）`,
        xCut,
        fbdSide,
        fbdNodeIds: fbdNodes.map((n) => n.nodeId),
        cutMemberIds: cutBars.map((m) => m.memberId),
        equations,
      });
    }
  }

  // ==================== Vertical Web Members (Formulas 2.3 & 2.4a/2.4b/2.4c) ====================
  // 1) N-truss interior verticals: slanted 3-bar cut (top chord + vertical + bottom chord)
  // 2) K-truss half-verticals & center vertical: local curved cut around chord node using already-solved diagonals
  if (uniqueXs.length >= 3 && trussHeight > 1e-3) {
    const minX = uniqueXs[0];
    const maxX = uniqueXs[uniqueXs.length - 1];
    const interiorVerticals = members
      .filter((m) => {
        const n1 = nodeMap.get(m.startNodeId);
        const n2 = nodeMap.get(m.endNodeId);
        return (
          n1 &&
          n2 &&
          Math.abs(n1.x - n2.x) < 1e-3 &&
          n1.x > minX + 1e-3 &&
          n1.x < maxX - 1e-3
        );
      })
      .sort((a, b) => {
        const na = nodeMap.get(a.startNodeId)!;
        const nb = nodeMap.get(b.startNodeId)!;
        if (Math.abs(na.x - nb.x) > 1e-3) return na.x - nb.x;
        const ya = Math.min(na.y, nodeMap.get(a.endNodeId)!.y);
        const yb = Math.min(nb.y, nodeMap.get(b.endNodeId)!.y);
        return ya - yb;
      });

    for (const vBar of interiorVerticals) {
      const sNode = nodeMap.get(vBar.startNodeId)!;
      const eNode = nodeMap.get(vBar.endNodeId)!;
      const [nBot, nTop] = sNode.y <= eNode.y ? [sNode, eNode] : [eNode, sNode];
      const xv = nBot.x;
      const Lv = nTop.y - nBot.y;
      if (Lv < 1e-3) continue;

      const xIdx = uniqueXs.findIndex((ux) => Math.abs(ux - xv) < 1e-2);
      const leftSpan = xIdx > 0 ? xv - uniqueXs[xIdx - 1] : trussHeight;
      const rightSpan = xIdx >= 0 && xIdx < uniqueXs.length - 1 ? uniqueXs[xIdx + 1] - xv : trussHeight;
      const delta = 0.34 * Math.min(leftSpan, rightSpan);

      // Strategy 1: Slanted 3-bar cut for full-height N-truss verticals (Formula 2.3)
      if (Math.abs(Lv - trussHeight) < 1e-3) {
        const colNodes = nodes.filter((n) => Math.abs(n.x - xv) < 1e-3);
        if (colNodes.length === 2) {
          let slantMatched = false;
          for (const botOnLeft of [true, false]) {
            const leftNodeList = nodes.filter(
              (n) => n.x < xv - 1e-3 || (botOnLeft ? n.nodeId === nBot.nodeId : n.nodeId === nTop.nodeId)
            );
            const rightNodeList = nodes.filter(
              (n) => n.x > xv + 1e-3 || (botOnLeft ? n.nodeId === nTop.nodeId : n.nodeId === nBot.nodeId)
            );
            const lSet = new Set(leftNodeList.map((n) => n.nodeId));
            const sCutBars = members.filter(
              (m) => lSet.has(m.startNodeId) !== lSet.has(m.endNodeId)
            );
            if (sCutBars.length !== 3 || !sCutBars.some((m) => m.memberId === vBar.memberId)) {
              continue;
            }
            const otherTwo = sCutBars.filter((m) => m.memberId !== vBar.memberId);
            const bothHoriz = otherTwo.every((m) => {
              const p1 = nodeMap.get(m.startNodeId)!;
              const p2 = nodeMap.get(m.endNodeId)!;
              return Math.abs(p1.y - p2.y) < 1e-3;
            });
            if (!bothHoriz) continue;

            const lSup = leftNodeList.filter((n) => n.support !== 'free').length;
            const rSup = rightNodeList.filter((n) => n.support !== 'free').length;
            const fSide: 'left' | 'right' =
              rSup < lSup
                ? 'right'
                : lSup < rSup
                  ? 'left'
                  : rightNodeList.length < leftNodeList.length
                    ? 'right'
                    : 'left';
            const fNodes = fSide === 'left' ? leftNodeList : rightNodeList;
            const fSet = new Set(fNodes.map((n) => n.nodeId));
            const vInFbd = fSet.has(nBot.nodeId) ? nBot : nTop;
            const vUy = vInFbd.nodeId === nBot.nodeId ? 1 : -1;

            const extF = fNodes.map((n) => {
              const ext = loadMap.get(n.nodeId) ?? { fx: 0, fy: 0 };
              return { fy: ext.fy + cleanZero(n.ry, 1e-5) };
            });
            const sFy = extF.reduce((acc, f) => acc + f.fy, 0);
            const nVal = cleanZero(-sFy / vUy, 1e-4);
            maxErrorVsFem = Math.max(maxErrorVsFem, Math.abs(nVal - (vBar.samples[0]?.N ?? 0)));

            const cutPath = botOnLeft
              ? [
                  { x: xv - delta, y: maxY + 0.14 * trussHeight },
                  { x: xv + delta, y: minY - 0.14 * trussHeight },
                ]
              : [
                  { x: xv + delta, y: maxY + 0.14 * trussHeight },
                  { x: xv - delta, y: minY - 0.14 * trussHeight },
                ];

            const shearFormulaTex = buildShearFormulaLatex(
              vBar.memberId,
              extF,
              sFy,
              Lv,
              trussHeight,
              nVal
            );
            const eq: TrussSectionEquation = {
              targetMemberId: vBar.memberId,
              equationType: 'fy',
              description: `採斜剖面切過 ${otherTwo[0].memberId}、${otherTwo[1].memberId}（兩水平弦桿無豎向分力）與垂直腹桿 ${vBar.memberId}，先求格間剪力 V = ${fmtNum(cleanZero(sFy, 1e-4), 2)}，再依垂直腹桿公式（內力 = 格間剪力 × 桿件長 / 桁高，L = H = ${fmtNum(Lv, 2)} m）求得 N_${vBar.memberId}。`,
              eqLatex: shearFormulaTex,
              expandedEqLatex: shearFormulaTex,
              solvedForce: nVal,
              state: forceState(nVal),
            };
            cuts.push({
              cutIndex: cuts.length + 1,
              label: `剖面 ${cuts.length + 1}-${cuts.length + 1}（斜剖面，豎桿 ${vBar.memberId}）`,
              xCut: xv,
              cutPath,
              fbdSide: fSide,
              fbdNodeIds: fNodes.map((n) => n.nodeId),
              cutMemberIds: sCutBars.map((m) => m.memberId),
              equations: [eq],
            });
            slantMatched = true;
            break;
          }
          if (slantMatched) continue;
        }
      }

      // Strategy 2: Local curved cut at chord end for K-truss half-verticals (Formula 2.3)
      // and center verticals (Formulas 2.4a, 2.4b, 2.4c)
      const isTopChordEnd = Math.abs(nTop.y - maxY) < 1e-3;
      const isBotChordEnd = Math.abs(nBot.y - minY) < 1e-3;
      const isEligibleEnd = (nd: NodeResult) => {
        if (nd.support !== 'free') return false;
        const inc = members.filter(
          (m) => m.memberId !== vBar.memberId && (m.startNodeId === nd.nodeId || m.endNodeId === nd.nodeId)
        );
        return inc.every((m) => {
          const o = nodeMap.get(m.startNodeId === nd.nodeId ? m.endNodeId : m.startNodeId)!;
          if (Math.abs(o.y - nd.y) < 1e-3) return true; // horizontal chord
          return solvedDiagInfo.has(m.memberId); // already solved inclined diagonal
        });
      };

      const topElig = isTopChordEnd && isEligibleEnd(nTop);
      const botElig = isBotChordEnd && isEligibleEnd(nBot);
      if (!topElig && !botElig) continue;

      const fyTop = loadMap.get(nTop.nodeId)?.fy ?? 0;
      const fyBot = loadMap.get(nBot.nodeId)?.fy ?? 0;
      const topLoaded = Math.abs(fyTop) > 1e-4;
      const botLoaded = Math.abs(fyBot) > 1e-4;

      let chosenEnd: NodeResult;
      if (topElig && botElig) {
        if (!topLoaded && botLoaded) chosenEnd = nTop;
        else if (topLoaded && !botLoaded) chosenEnd = nBot;
        else {
          const topDiags = members.filter(
            (m) =>
              m.memberId !== vBar.memberId &&
              (m.startNodeId === nTop.nodeId || m.endNodeId === nTop.nodeId) &&
              solvedDiagInfo.has(m.memberId)
          ).length;
          const botDiags = members.filter(
            (m) =>
              m.memberId !== vBar.memberId &&
              (m.startNodeId === nBot.nodeId || m.endNodeId === nBot.nodeId) &&
              solvedDiagInfo.has(m.memberId)
          ).length;
          chosenEnd = topDiags <= botDiags ? nTop : nBot;
        }
      } else {
        chosenEnd = topElig ? nTop : nBot;
      }

      const incBars = members.filter(
        (m) => m.startNodeId === chosenEnd.nodeId || m.endNodeId === chosenEnd.nodeId
      );
      const diagBars = incBars.filter(
        (m) => m.memberId !== vBar.memberId && solvedDiagInfo.has(m.memberId)
      );
      const vUy = chosenEnd.nodeId === nTop.nodeId ? -1 : 1;
      const fyChosen = loadMap.get(chosenEnd.nodeId)?.fy ?? 0;

      let knownFy = fyChosen;
      const termParts: string[] = [];
      for (const db of diagBars) {
        const other = nodeMap.get(db.startNodeId === chosenEnd.nodeId ? db.endNodeId : db.startNodeId)!;
        const L = Math.hypot(other.x - chosenEnd.x, other.y - chosenEnd.y) || 1;
        const uyD = (other.y - chosenEnd.y) / L;
        const fD = solvedDiagInfo.get(db.memberId)!.force;
        knownFy += fD * uyD;
        termParts.push(` + (${fmtNum(uyD, 3)})(${fmtNum(fD, 2)})`);
      }
      if (Math.abs(fyChosen) > 1e-4) {
        termParts.push(formatConstTerm(fyChosen, false));
      }

      const nVal = cleanZero(-knownFy / vUy, 1e-4);
      maxErrorVsFem = Math.max(maxErrorVsFem, Math.abs(nVal - (vBar.samples[0]?.N ?? 0)));

      const isCenterFullVertical = isTopChordEnd && isBotChordEnd && Math.abs(Lv - trussHeight) < 1e-3;
      let description = '';
      let expandedEqLatex = `\\sum F_y = 0:\\quad (${fmtNum(vUy, 0)})\\,N_{${vBar.memberId}}${termParts.join('')} = 0 \\implies N_{${vBar.memberId}} = ${fmtNum(nVal, 2)}`;

      if (isCenterFullVertical) {
        if (!topLoaded && !botLoaded && Math.abs(nVal) < 1e-4) {
          // Formula (2.4a)
          description = `中央垂直腹桿公式 (2.4a)：節點 ${nTop.nodeId} 與節點 ${nBot.nodeId} 上下均不受力，對節點 ${chosenEnd.nodeId} 取局部剖面由 ΣFy = 0 得其內力恆為零。`;
          expandedEqLatex = `\\sum F_y = 0\\;(\\text{節點 }${chosenEnd.nodeId}):\\quad N_{${vBar.memberId}} = 0`;
        } else if (
          diagBars.length === 2 &&
          diagBars.every((d) => solvedDiagInfo.get(d.memberId)?.isKDiag)
        ) {
          const m0 = solvedDiagInfo.get(diagBars[0].memberId)!;
          const m1 = solvedDiagInfo.get(diagBars[1].memberId)!;
          const subH = m0.kHalfHeight ?? trussHeight / 2;
          const shearSum = m0.panelShear + m1.panelShear;
          const formulaMag = (shearSum * subH) / trussHeight;
          const matches24 = Math.abs(Math.abs(nVal) - formulaMag) < 1e-3;

          if (matches24 && !topLoaded && botLoaded && chosenEnd.nodeId === nTop.nodeId) {
            // Formula (2.4c): only bottom node loaded -> use upper height
            description = `中央垂直腹桿公式 (2.4c)：僅下結點（節點 ${nBot.nodeId}）受力，對節點 ${nTop.nodeId} 取局部剖面，|內力| = (左、右格間剪力和) × (上桁高 / 桁高) = (${fmtNum(m0.panelShear, 2)} + ${fmtNum(m1.panelShear, 2)}) × (${fmtNum(subH, 2)} / ${fmtNum(trussHeight, 2)})，求得 N_${vBar.memberId}。`;
            expandedEqLatex = `\\sum F_y = 0\\;(\\text{節點 }${nTop.nodeId}):\\quad |N_{${vBar.memberId}}| = (${fmtNum(m0.panelShear, 2)} + ${fmtNum(m1.panelShear, 2)})\\times\\frac{${fmtNum(subH, 2)}}{${fmtNum(trussHeight, 2)}} = ${fmtNum(Math.abs(nVal), 2)} \\implies N_{${vBar.memberId}} = ${fmtNum(nVal, 2)}`;
          } else if (matches24 && topLoaded && !botLoaded && chosenEnd.nodeId === nBot.nodeId) {
            // Formula (2.4b): only top node loaded -> use lower height
            description = `中央垂直腹桿公式 (2.4b)：僅上結點（節點 ${nTop.nodeId}）受力，對節點 ${nBot.nodeId} 取局部剖面，|內力| = (左、右格間剪力和) × (下桁高 / 桁高) = (${fmtNum(m0.panelShear, 2)} + ${fmtNum(m1.panelShear, 2)}) × (${fmtNum(subH, 2)} / ${fmtNum(trussHeight, 2)})，求得 N_${vBar.memberId}。`;
            expandedEqLatex = `\\sum F_y = 0\\;(\\text{節點 }${nBot.nodeId}):\\quad |N_{${vBar.memberId}}| = (${fmtNum(m0.panelShear, 2)} + ${fmtNum(m1.panelShear, 2)})\\times\\frac{${fmtNum(subH, 2)}}{${fmtNum(trussHeight, 2)}} = ${fmtNum(Math.abs(nVal), 2)} \\implies N_{${vBar.memberId}} = ${fmtNum(nVal, 2)}`;
          } else {
            description = `對中央垂直腹桿端點（節點 ${chosenEnd.nodeId}）取局部剖面，代入相鄰斜腹桿 ${diagBars.map((d) => d.memberId).join('、')} 軸力由 ΣFy = 0 求得 N_${vBar.memberId}。`;
          }
        } else {
          description = `對中央垂直腹桿端點（節點 ${chosenEnd.nodeId}）取局部剖面，由 ΣFy = 0 求得 N_${vBar.memberId}。`;
        }
      } else {
        // Half-vertical web bar in K-truss
        const singleKDiag =
          Math.abs(fyChosen) < 1e-4 &&
          diagBars.length === 1 &&
          solvedDiagInfo.get(diagBars[0].memberId)?.isKDiag
            ? solvedDiagInfo.get(diagBars[0].memberId)!
            : null;
        if (
          singleKDiag &&
          Math.abs(Math.abs(nVal) - (singleKDiag.panelShear * Lv) / singleKDiag.trussHeight) < 1e-3
        ) {
          // Formula (2.3)
          description = `垂直腹桿公式 (2.3)：節點 ${chosenEnd.nodeId} 不受力，與相鄰格間斜腹桿 ${diagBars[0].memberId} 平衡，|內力| = |格間剪力| × (桿件長 / 桁高) = ${fmtNum(singleKDiag.panelShear, 2)} × (${fmtNum(Lv, 2)} / ${fmtNum(singleKDiag.trussHeight, 2)})，求得 N_${vBar.memberId}。`;
          expandedEqLatex = `\\sum F_y = 0\\;(\\text{節點 }${chosenEnd.nodeId}):\\quad |N_{${vBar.memberId}}| = |V|\\cdot\\frac{L}{H} = ${fmtNum(singleKDiag.panelShear, 2)}\\times\\frac{${fmtNum(Lv, 2)}}{${fmtNum(singleKDiag.trussHeight, 2)}} = ${fmtNum(Math.abs(nVal), 2)} \\implies N_{${vBar.memberId}} = ${fmtNum(nVal, 2)}`;
        } else if (diagBars.length === 0) {
          description = `對節點 ${chosenEnd.nodeId} 取局部剖面（兩水平弦桿無豎向分力），由 ΣFy = 0 直接求得垂直腹桿 N_${vBar.memberId}。`;
        } else {
          description = `對節點 ${chosenEnd.nodeId} 取局部剖面，代入已解斜腹桿 ${diagBars.map((d) => d.memberId).join('、')} 之豎向分力由 ΣFy = 0 求得垂直腹桿 N_${vBar.memberId}。`;
        }
      }

      const isTopCut = chosenEnd.nodeId === nTop.nodeId;
      const yEdge = isTopCut ? maxY + 0.12 * trussHeight : minY - 0.12 * trussHeight;
      const yInner = isTopCut ? nTop.y - 0.34 * Lv : nBot.y + 0.34 * Lv;
      const cutPath = [
        { x: xv - delta, y: yEdge },
        { x: xv - delta, y: yInner },
        { x: xv + delta, y: yInner },
        { x: xv + delta, y: yEdge },
      ];

      const eq: TrussSectionEquation = {
        targetMemberId: vBar.memberId,
        equationType: 'fy',
        description,
        eqLatex: `\\sum F_y = 0\\;(\\text{節點 }${chosenEnd.nodeId}):\\quad ${buildLinearEqLatex(
          [{ coeff: vUy, symbol: `N_{${vBar.memberId}}` }],
          knownFy
        )} \\implies N_{${vBar.memberId}} = ${fmtNum(nVal, 2)}`,
        expandedEqLatex,
        solvedForce: nVal,
        state: forceState(nVal),
      };
      cuts.push({
        cutIndex: cuts.length + 1,
        label: isCenterFullVertical
          ? `剖面 ${cuts.length + 1}-${cuts.length + 1}（中央豎桿 ${vBar.memberId}）`
          : `剖面 ${cuts.length + 1}-${cuts.length + 1}（垂直腹桿 ${vBar.memberId}）`,
        xCut: xv,
        cutPath,
        fbdSide: xv <= 0.5 * (minX + maxX) ? 'left' : 'right',
        fbdNodeIds: [chosenEnd.nodeId],
        cutMemberIds: incBars.map((m) => m.memberId),
        equations: [eq],
      });
    }
  }

  return {
    applicable: cuts.length > 0,
    reason:
      cuts.length === 0
        ? '此桁架未找到可直接求解之 2～3 桿垂直剖面（或 4 桿 K 型剖面），請使用節點法或傳統結構矩陣法。'
        : undefined,
    cuts,
    maxErrorVsFem,
  };
}

/**
 * Find minimal fundamental closed loops (cycles) of the truss graph: c = m - j + 1.
 * For each non-tree edge (u, v), BFS over previously added edges finds the shortest
 * cycle closed by that edge (giving clean individual triangular/quadrilateral loops).
 */
function findFundamentalLoops(
  nodes: NodeResult[],
  members: MemberResult[]
): TrussFundamentalLoop[] {
  const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
  const adj = new Map<string, Array<{ to: string; member: MemberResult }>>();
  for (const n of nodes) adj.set(n.nodeId, []);

  // Sort members by length ascending so short bars form the tree and minimal triangles emerge
  const sortedMembers = [...members].sort((a, b) => a.length - b.length);
  const loops: TrussFundamentalLoop[] = [];

  for (const m of sortedMembers) {
    // BFS in current graph to check if startNodeId and endNodeId are already connected
    const parent = new Map<string, { prev: string; member: MemberResult } | null>();
    const queue: string[] = [m.startNodeId];
    parent.set(m.startNodeId, null);

    let found = false;
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur === m.endNodeId) {
        found = true;
        break;
      }
      for (const edge of adj.get(cur) ?? []) {
        if (!parent.has(edge.to)) {
          parent.set(edge.to, { prev: cur, member: edge.member });
          queue.push(edge.to);
        }
      }
    }

    if (found) {
      // Reconstruct closed loop from startNodeId -> ... -> endNodeId -> startNodeId
      const pathNodes: string[] = [];
      const pathMembers: MemberResult[] = [];
      let cur = m.endNodeId;
      while (cur !== m.startNodeId) {
        pathNodes.push(cur);
        const p = parent.get(cur)!;
        pathMembers.push(p.member);
        cur = p.prev;
      }
      pathNodes.push(m.startNodeId);
      pathNodes.reverse();
      pathMembers.reverse();
      // Close the loop with m (endNodeId -> startNodeId)
      pathNodes.push(m.startNodeId);
      pathMembers.push(m);

      // Compute loop displacement closure residual
      let resX = 0;
      let resY = 0;
      for (let i = 0; i < pathNodes.length - 1; i++) {
        const na = nodeMap.get(pathNodes[i])!;
        const nb = nodeMap.get(pathNodes[i + 1])!;
        resX += nb.ux - na.ux;
        resY += nb.uy - na.uy;
      }

      loops.push({
        loopIndex: loops.length + 1,
        label: `迴路 C${loops.length + 1}（${pathNodes.slice(0, -1).join('-')}）`,
        nodeIds: pathNodes,
        memberIds: pathMembers.map((pm) => pm.memberId),
        closingMemberId: m.memberId,
        closureResidualX: cleanZero(resX, 1e-12),
        closureResidualY: cleanZero(resY, 1e-12),
        bars: pathMembers.map((pm) => {
          const force = cleanZero(pm.samples[0]?.N ?? 0, 1e-4);
          return {
            memberId: pm.memberId,
            startNodeId: pm.startNodeId,
            endNodeId: pm.endNodeId,
            length: pm.length,
            EA: pm.EA,
            force,
            elongation: (force * pm.length) / pm.EA,
          };
        }),
      });
    }

    // Add edge to adjacency graph
    adj.get(m.startNodeId)!.push({ to: m.endNodeId, member: m });
    adj.get(m.endNodeId)!.push({ to: m.startNodeId, member: m });
  }

  return loops;
}

/**
 * Loop / Circuit Method (迴路法):
 * 1. Decomposes the truss into c = m - j + 1 independent fundamental closed loops
 *    and verifies geometric displacement closure around every loop.
 * 2. For statically indeterminate trusses (s > 0), selects s independent loop redundants
 *    (internal loop-closing bars first, then external redundant supports), computes
 *    self-equilibrating unit loop forces n_{e,k}, builds the exact loop flexibility
 *    matrix F and gap vector delta_0, solves F * X = -delta_0, and verifies against FEM.
 */
function solveTrussLoopMethod(
  model: FrameModel,
  nodes: NodeResult[],
  members: MemberResult[],
  indeterminacy: number
): TrussDerivation['loop'] {
  const fundamentalLoops = findFundamentalLoops(nodes, members);
  const cycleCount = fundamentalLoops.length;

  if (indeterminacy <= 0) {
    return {
      applicable: true,
      cycleCount,
      fundamentalLoops,
    };
  }

  // Cap indeterminate loop solver at s <= 10 for crisp hand-calculation display
  if (indeterminacy > 10) {
    return {
      applicable: true,
      reason: `靜不定度 s = ${indeterminacy} 較高，僅顯示基本封閉迴路幾何閉合檢核；完整求解請參考傳統結構矩陣法。`,
      cycleCount,
      fundamentalLoops,
    };
  }

  // Greedily choose s independent redundants:
  // Prefer internal diagonal bars (especially those closing loops) first, then other bars,
  // then redundant support restraints (rx/ry).
  const memberById = new Map(members.map((m) => [m.memberId, m]));
  const nodeById = new Map(nodes.map((n) => [n.nodeId, n]));

  const isDiagonal = (m: MemberResult) => Math.abs(m.cos) > 0.1 && Math.abs(m.sin) > 0.1;
  const barCandidates = [...members]
    .sort((a, b) => {
      const da = isDiagonal(a) ? 0 : 1;
      const db = isDiagonal(b) ? 0 : 1;
      if (da !== db) return da - db;
      // Prefer longer diagonals (X-braces) / interior bars
      return b.length - a.length;
    })
    .map((m) => ({ kind: 'internal_bar' as const, targetId: m.memberId }));

  // External redundant support candidates (rightmost pin's Rx -> roller_x, or Ry -> roller_y)
  const supportCandidates: Array<{ kind: 'support_rx' | 'support_ry'; targetId: string }> = [];
  const sortedSupportNodes = [...model.nodes]
    .filter((n) => n.support !== 'free')
    .sort((a, b) => b.x - a.x || b.y - a.y);
  for (const sn of sortedSupportNodes) {
    const [rx, ry] = getSupportRestraints(sn.support);
    if (rx && ry) {
      supportCandidates.push({ kind: 'support_rx', targetId: sn.id });
      supportCandidates.push({ kind: 'support_ry', targetId: sn.id });
    } else if (rx) {
      supportCandidates.push({ kind: 'support_rx', targetId: sn.id });
    } else if (ry) {
      supportCandidates.push({ kind: 'support_ry', targetId: sn.id });
    }
  }

  const removedBars = new Set<string>();
  const releasedSupports = new Map<string, Set<'rx' | 'ry'>>();
  const chosenRedundants: Array<{ kind: 'internal_bar' | 'support_rx' | 'support_ry'; targetId: string }> = [];

  const buildPrimaryModel = (
    extraBar?: string,
    extraSup?: { nodeId: string; dof: 'rx' | 'ry' },
    customNodalLoads?: FrameModel['nodalLoads']
  ): FrameModel => {
    const nextNodes = model.nodes.map((n) => {
      const relSet = new Set(releasedSupports.get(n.id) ?? []);
      if (extraSup && extraSup.nodeId === n.id) relSet.add(extraSup.dof);
      if (relSet.size === 0) return n;
      const [rx, ry] = getSupportRestraints(n.support);
      const keepRx = rx && !relSet.has('rx');
      const keepRy = ry && !relSet.has('ry');
      const nextSupport: SupportType =
        keepRx && keepRy ? 'pin' : keepRx ? 'roller_y' : keepRy ? 'roller_x' : 'free';
      return { ...n, support: nextSupport };
    });
    const nextMembers = model.members.filter(
      (m) => !removedBars.has(m.id) && m.id !== extraBar
    );
    return {
      ...model,
      ignoreAxialDeformation: false,
      nodes: nextNodes,
      members: nextMembers,
      nodalLoads: customNodalLoads ?? model.nodalLoads,
      memberLoads: [],
    };
  };

  for (const cand of [...barCandidates, ...supportCandidates]) {
    if (chosenRedundants.length >= indeterminacy) break;
    if (cand.kind === 'internal_bar') {
      const bar = memberById.get(cand.targetId);
      if (!bar) continue;
      // Removing a bar must not leave any free node with < 2 incident bars (mechanism)
      const degOk = [bar.startNodeId, bar.endNodeId].every((nid) => {
        const nd = nodeById.get(nid);
        if (!nd || nd.support !== 'free') return true;
        const remainingDeg = model.members.filter(
          (mb) =>
            !removedBars.has(mb.id) &&
            mb.id !== cand.targetId &&
            (mb.startNodeId === nid || mb.endNodeId === nid)
        ).length;
        return remainingDeg >= 2;
      });
      if (!degOk) continue;
    }
    try {
      const testModel =
        cand.kind === 'internal_bar'
          ? buildPrimaryModel(cand.targetId, undefined, [])
          : buildPrimaryModel(
              undefined,
              { nodeId: cand.targetId, dof: cand.kind === 'support_rx' ? 'rx' : 'ry' },
              []
            );
      solveFrameDSM(testModel);
      // Still stable -> valid independent redundant!
      chosenRedundants.push(cand);
      if (cand.kind === 'internal_bar') {
        removedBars.add(cand.targetId);
      } else {
        const set = releasedSupports.get(cand.targetId) ?? new Set<'rx' | 'ry'>();
        set.add(cand.kind === 'support_rx' ? 'rx' : 'ry');
        releasedSupports.set(cand.targetId, set);
      }
    } catch {
      // Removing this bar/support makes the truss unstable -> skip
    }
  }

  if (chosenRedundants.length !== indeterminacy) {
    return {
      applicable: true,
      reason: '無法自動選定完整獨立迴路冗力組合，僅顯示基本封閉迴路幾何閉合檢核。',
      cycleCount,
      fundamentalLoops,
    };
  }

  try {
    // Solve primary determinate truss under actual external loads -> N_0
    const primaryModel0 = buildPrimaryModel();
    const res0 = solveFrameDSM(primaryModel0);
    const primaryForces: Record<string, number> = {};
    for (const m of members) {
      const found = res0.members.find((rm) => rm.memberId === m.memberId);
      primaryForces[m.memberId] = found ? cleanZero(found.samples[0]?.N ?? 0, 1e-6) : 0;
    }

    // Solve unit self-equilibrating load case for each redundant X_k = 1
    const redundants: TrussLoopRedundantInfo[] = [];
    for (let k = 0; k < chosenRedundants.length; k++) {
      const red = chosenRedundants[k];
      const symbol = `X_${k + 1}`;
      const unitForces: Record<string, number> = {};
      for (const m of members) unitForces[m.memberId] = 0;

      if (red.kind === 'internal_bar') {
        const bar = memberById.get(red.targetId)!;
        const ni = nodeById.get(bar.startNodeId)!;
        const nj = nodeById.get(bar.endNodeId)!;
        const dx = nj.x - ni.x;
        const dy = nj.y - ni.y;
        const L = Math.hypot(dx, dy) || 1;
        const ux = dx / L;
        const uy = dy / L;
        // Unit tension in cut bar pulls ni toward nj (+ux, +uy) and nj toward ni (-ux, -uy)
        const unitLoads: FrameModel['nodalLoads'] = [
          { id: `u-${k}-i`, nodeId: bar.startNodeId, fx: ux, fy: uy, mz: 0 },
          { id: `u-${k}-j`, nodeId: bar.endNodeId, fx: -ux, fy: -uy, mz: 0 },
        ];
        const unitRes = solveFrameDSM(buildPrimaryModel(undefined, undefined, unitLoads));
        for (const rm of unitRes.members) {
          unitForces[rm.memberId] = cleanZero(rm.samples[0]?.N ?? 0, 1e-6);
        }
        unitForces[bar.memberId] = 1;
        const loopMemberIds = members
          .filter((m) => Math.abs(unitForces[m.memberId]) > 1e-5)
          .map((m) => m.memberId);
        redundants.push({
          index: k + 1,
          symbol,
          kind: red.kind,
          targetId: red.targetId,
          description: `切開內部多餘桿件 ${red.targetId}（封閉自平衡迴路含 ${loopMemberIds.join('、')}）`,
          loopMemberIds,
          unitForces,
          solvedValue: 0,
        });
      } else {
        const isRx = red.kind === 'support_rx';
        const unitLoads: FrameModel['nodalLoads'] = [
          {
            id: `u-${k}-s`,
            nodeId: red.targetId,
            fx: isRx ? 1 : 0,
            fy: isRx ? 0 : 1,
            mz: 0,
          },
        ];
        const unitRes = solveFrameDSM(buildPrimaryModel(undefined, undefined, unitLoads));
        for (const rm of unitRes.members) {
          unitForces[rm.memberId] = cleanZero(rm.samples[0]?.N ?? 0, 1e-6);
        }
        const loopMemberIds = members
          .filter((m) => Math.abs(unitForces[m.memberId]) > 1e-5)
          .map((m) => m.memberId);
        redundants.push({
          index: k + 1,
          symbol,
          kind: red.kind,
          targetId: red.targetId,
          description: `解除節點 ${red.targetId} 之${isRx ? '水平反力 R_x' : '垂直反力 R_y'} 作為外部冗力`,
          loopMemberIds,
          unitForces,
          solvedValue: 0,
        });
      }
    }

    // Build loop flexibility matrix F (s x s) and gap vector delta_0 (s)
    const s = redundants.length;
    const flexMatrix: number[][] = Array.from({ length: s }, () => Array(s).fill(0));
    const delta0: number[] = Array(s).fill(0);

    for (let i = 0; i < s; i++) {
      let d0 = 0;
      for (const m of members) {
        const coeff = m.length / m.EA;
        const ni = redundants[i].unitForces[m.memberId] ?? 0;
        d0 += (primaryForces[m.memberId] ?? 0) * ni * coeff;
        for (let j = 0; j < s; j++) {
          const nj = redundants[j].unitForces[m.memberId] ?? 0;
          flexMatrix[i][j] += ni * nj * coeff;
        }
      }
      delta0[i] = d0;
    }

    const negDelta0 = delta0.map((v) => -v);
    const solvedX = solveLinearSystem(flexMatrix, negDelta0);
    if (!solvedX) {
      return {
        applicable: true,
        reason: '迴路柔度矩陣求解失敗，僅顯示基本封閉迴路幾何閉合檢核。',
        cycleCount,
        fundamentalLoops,
      };
    }

    for (let k = 0; k < s; k++) {
      redundants[k].solvedValue = cleanZero(solvedX[k], 1e-4);
    }

    const finalForces: Record<string, number> = {};
    let maxErrorVsFem = 0;
    for (const m of members) {
      let total = primaryForces[m.memberId] ?? 0;
      for (let k = 0; k < s; k++) {
        total += (redundants[k].unitForces[m.memberId] ?? 0) * solvedX[k];
      }
      const cleaned = cleanZero(total, 1e-4);
      finalForces[m.memberId] = cleaned;
      maxErrorVsFem = Math.max(maxErrorVsFem, Math.abs(cleaned - (m.samples[0]?.N ?? 0)));
    }

    return {
      applicable: true,
      cycleCount,
      fundamentalLoops,
      indeterminate: {
        redundants,
        primaryForces,
        flexMatrix,
        delta0,
        solvedX: solvedX.map((v) => cleanZero(v, 1e-4)),
        finalForces,
        maxErrorVsFem,
      },
    };
  } catch {
    return {
      applicable: true,
      reason: '靜不定迴路柔度求解過程發生異常，僅顯示基本封閉迴路幾何閉合檢核。',
      cycleCount,
      fundamentalLoops,
    };
  }
}

export function solveTrussMethods(
  model: FrameModel,
  nodes: NodeResult[],
  members: MemberResult[],
  staticCheck: StaticCheckSummary
): TrussDerivation {
  const memberCount = members.length;
  const nodeCount = nodes.length;
  const reactionCount = nodes.reduce((acc, n) => {
    const [rx, ry] = getSupportRestraints(n.support);
    return acc + (rx ? 1 : 0) + (ry ? 1 : 0);
  }, 0);
  const indeterminacy = memberCount + reactionCount - 2 * nodeCount;

  const isPureTruss =
    memberCount >= 2 &&
    model.memberLoads.length === 0 &&
    members.every((m) => m.isAxial || (m.hingeStart && m.hingeEnd));

  const reactions = nodes
    .filter((n) => n.support !== 'free')
    .map((n) => ({
      nodeId: n.nodeId,
      support: n.support,
      rx: cleanZero(n.rx, 1e-4),
      ry: cleanZero(n.ry, 1e-4),
    }));

  const memberSummary = members.map((m) => {
    const force = cleanZero(m.samples[0]?.N ?? 0, 1e-4);
    return {
      memberId: m.memberId,
      startNodeId: m.startNodeId,
      endNodeId: m.endNodeId,
      length: m.length,
      EA: m.EA,
      force,
      state: forceState(force),
      elongation: (force * m.length) / m.EA,
    };
  });

  if (!isPureTruss) {
    const reason =
      model.memberLoads.length > 0
        ? '本模型含桿件內載重，桿件將承受彎矩與剪力，非純軸力平面桁架；請改用位移法／力法／能量法。'
        : '本模型含受彎剛架桿件，非純平面桁架；請改用位移法／力法／能量法，或以左側「快速建立器 → 桁架」建立純桁架模型。';
    return {
      applicable: false,
      reason,
      indeterminacy: staticCheck.staticIndeterminacy,
      memberCount,
      nodeCount,
      reactionCount,
      reactions,
      zeroForceMembers: [],
      joints: {
        applicable: false,
        reason,
        steps: [],
        unsolvedMemberIds: [],
        maxErrorVsFem: 0,
      },
      sections: {
        applicable: false,
        reason,
        cuts: [],
        maxErrorVsFem: 0,
      },
      loop: {
        applicable: false,
        reason,
        cycleCount: 0,
        fundamentalLoops: [],
      },
      memberSummary,
    };
  }

  const reactionEqsLatex: string[] = [];
  if (reactionCount <= 3) {
    const supportNodes = nodes.filter((n) => n.support !== 'free');
    const nodeMapAll = new Map(nodes.map((n) => [n.nodeId, n]));
    const extLoadsList = model.nodalLoads
      .map((nl) => ({ ...nl, nd: nodeMapAll.get(nl.nodeId) }))
      .filter((x) => x.nd && (Math.abs(x.fx) > 1e-6 || Math.abs(x.fy) > 1e-6));

    // 1. sum Fx = 0
    const rxTerms: string[] = [];
    for (const sn of supportNodes) {
      const [hasRx] = getSupportRestraints(sn.support);
      if (hasRx) rxTerms.push(rxTerms.length === 0 ? `R_{${sn.nodeId}x}` : ` + R_{${sn.nodeId}x}`);
    }
    for (const el of extLoadsList) {
      if (Math.abs(el.fx) > 1e-6) rxTerms.push(formatConstTerm(el.fx, rxTerms.length === 0));
    }
    if (rxTerms.length > 0) {
      const rxSolved = supportNodes
        .filter((sn) => getSupportRestraints(sn.support)[0])
        .map((sn) => `R_{${sn.nodeId}x} = ${fmtNum(cleanZero(sn.rx, 1e-4), 2)}`)
        .join(',\\; ');
      reactionEqsLatex.push(`\\sum F_x = 0:\\quad ${rxTerms.join('')} = 0 \\implies ${rxSolved}`);
    }

    // 2. sum M about first pin/support node = 0
    const pivot = supportNodes.find((sn) => sn.support === 'pin') ?? supportNodes[0];
    if (pivot) {
      const mTerms: string[] = [];
      for (const sn of supportNodes) {
        if (sn.nodeId === pivot.nodeId) continue;
        const [hasRx, hasRy] = getSupportRestraints(sn.support);
        const dx = cleanZero(sn.x - pivot.x, 1e-4);
        const dy = cleanZero(sn.y - pivot.y, 1e-4);
        if (hasRy && Math.abs(dx) > 1e-4) {
          mTerms.push(formatCoeffTerm(dx, `R_{${sn.nodeId}y}`, mTerms.length === 0));
        }
        if (hasRx && Math.abs(dy) > 1e-4) {
          mTerms.push(formatCoeffTerm(-dy, `R_{${sn.nodeId}x}`, mTerms.length === 0));
        }
      }
      for (const el of extLoadsList) {
        const dx = cleanZero(el.nd!.x - pivot.x, 1e-4);
        const dy = cleanZero(el.nd!.y - pivot.y, 1e-4);
        if (Math.abs(dx * el.fy) > 1e-4) {
          const sgn = mTerms.length === 0 ? '' : ' + ';
          mTerms.push(`${sgn}(${fmtNum(dx, 2)})(${fmtNum(el.fy, 2)})`);
        }
        if (Math.abs(dy * el.fx) > 1e-4) {
          const sgn = mTerms.length === 0 ? '-' : ' - ';
          mTerms.push(`${sgn}(${fmtNum(dy, 2)})(${fmtNum(el.fx, 2)})`);
        }
      }
      if (mTerms.length > 0) {
        const otherSolved = supportNodes
          .filter((sn) => sn.nodeId !== pivot.nodeId)
          .flatMap((sn) => {
            const [hasRx, hasRy] = getSupportRestraints(sn.support);
            const out: string[] = [];
            if (hasRy && Math.abs(sn.x - pivot.x) > 1e-4) {
              out.push(`R_{${sn.nodeId}y} = ${fmtNum(cleanZero(sn.ry, 1e-4), 2)}`);
            }
            if (hasRx && Math.abs(sn.y - pivot.y) > 1e-4) {
              out.push(`R_{${sn.nodeId}x} = ${fmtNum(cleanZero(sn.rx, 1e-4), 2)}`);
            }
            return out;
          })
          .join(',\\; ');
        reactionEqsLatex.push(
          `\\sum M_{${pivot.nodeId}} = 0:\\quad ${mTerms.join('')} = 0${otherSolved ? ` \\implies ${otherSolved}` : ''}`
        );
      }
    }

    // 3. sum Fy = 0
    const ryTerms: string[] = [];
    for (const sn of supportNodes) {
      const [, hasRy] = getSupportRestraints(sn.support);
      if (hasRy) ryTerms.push(ryTerms.length === 0 ? `R_{${sn.nodeId}y}` : ` + R_{${sn.nodeId}y}`);
    }
    for (const el of extLoadsList) {
      if (Math.abs(el.fy) > 1e-6) ryTerms.push(formatConstTerm(el.fy, ryTerms.length === 0));
    }
    if (ryTerms.length > 0) {
      const rySolved = supportNodes
        .filter((sn) => getSupportRestraints(sn.support)[1])
        .map((sn) => `R_{${sn.nodeId}y} = ${fmtNum(cleanZero(sn.ry, 1e-4), 2)}`)
        .join(',\\; ');
      reactionEqsLatex.push(`\\sum F_y = 0:\\quad ${ryTerms.join('')} = 0 \\implies ${rySolved}`);
    }
  }

  const zeroForceMembers = detectZeroForceMembers(model, nodes, members);
  const joints = solveMethodOfJoints(model, nodes, members, indeterminacy);
  const sections = solveMethodOfSections(model, nodes, members, indeterminacy);
  const loop = solveTrussLoopMethod(model, nodes, members, indeterminacy);

  return {
    applicable: true,
    indeterminacy,
    memberCount,
    nodeCount,
    reactionCount,
    reactions,
    reactionEqsLatex,
    zeroForceMembers,
    joints,
    sections,
    loop,
    memberSummary,
  };
}
