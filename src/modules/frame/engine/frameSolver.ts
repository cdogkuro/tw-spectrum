import type {
  FrameAnalysisResult,
  FrameModel,
  QueryDof,
  TensionOnlyAnalysisSummary,
  TensionOnlyBarePrecheck,
  TensionOnlyBarePrecheckMember,
  TensionOnlyIterationStep,
  TensionOnlyMemberIterSnapshot,
  TensionOnlyNodeDispSnapshot,
} from '../types/frame';
import { solveDirectStiffness } from './directStiffnessSolver';
import { type FemCoreOutput, solveFrameDSM } from './femEngine';
import { solveForceAndEnergy } from './forceAndEnergySolver';
import { cleanZero } from './matrixMath';
import { solveMomentDistribution } from './momentDistributionSolver';
import { solveSlopeDeflection } from './slopeDeflectionSolver';
import { extractSymbolicContext, solveSymbolicAnalysis } from './symbolicLoad';
import { analyzeSymmetryReduction } from './symmetryEngine';
import { solveTrussMethods } from './trussSolver';

export interface FrameSolveResponse {
  result: FrameAnalysisResult | null;
  error: string | null;
}

function getQueryDispFromNodes(
  model: FrameModel,
  nodes: FemCoreOutput['nodes']
): { nodeId: string; dof: QueryDof; value: number } {
  const target =
    nodes.find((n) => n.nodeId === model.displacementQuery.nodeId) ??
    nodes.find((n) => n.support === 'free') ??
    nodes[nodes.length - 1];
  const dof: QueryDof = model.displacementQuery.dof;
  if (!target) {
    return { nodeId: model.displacementQuery.nodeId, dof, value: 0 };
  }
  const value = dof === 'ux' ? target.ux : dof === 'uy' ? target.uy : target.theta;
  return { nodeId: target.nodeId, dof, value };
}

function computeExternalWork(fem: FemCoreOutput): number {
  const { Pf, Df } = fem.matrixDerivation;
  let w = 0;
  const n = Math.min(Pf.length, Df.length);
  for (let i = 0; i < n; i++) {
    w += Pf[i] * Df[i];
  }
  return Math.max(0, 0.5 * w);
}

function solveWithTensionOnly(model: FrameModel): {
  fem: FemCoreOutput;
  tensionOnlySummary?: TensionOnlyAnalysisSummary;
} {
  const tensionOnlyMembers = model.members.filter((m) => m.tensionOnly);
  if (tensionOnlyMembers.length === 0) {
    return { fem: solveFrameDSM(model) };
  }

  const tensionIds = tensionOnlyMembers.map((m) => m.id);
  const forceTol = 1e-6;
  const dispTol = 1e-9;
  const maxIter = Math.max(24, tensionOnlyMembers.length * 4 + 8);

  let inactiveSet = new Set<string>();
  const visitedStates = new Set<string>();
  const steps: TensionOnlyIterationStep[] = [];
  let fem: FemCoreOutput | null = null;
  let converged = false;
  let warning: string | undefined;
  let initialTensionStiffnessSum = 0;
  let initialExternalWork = 0;

  const stateKeyOf = (set: Set<string>) => Array.from(set).sort().join(',');

  for (let iter = 1; iter <= maxIter; iter++) {
    visitedStates.add(stateKeyOf(inactiveSet));
    fem = solveFrameDSM(model, { inactiveMemberIds: inactiveSet });

    const nodeMap = new Map(fem.nodes.map((n) => [n.nodeId, n]));
    const memberMap = new Map(fem.members.map((m) => [m.memberId, m]));

    const memberAxials: Record<string, number> = {};
    const memberStates: TensionOnlyMemberIterSnapshot[] = [];
    const compressed: Array<{ id: string; axial: number }> = [];
    const stretched: Array<{ id: string; deltaL: number }> = [];
    let activeTensionAxialStiffnessSum = 0;

    for (const id of tensionIds) {
      const mr = memberMap.get(id);
      if (!mr) continue;
      const ni = nodeMap.get(mr.startNodeId);
      const nj = nodeMap.get(mr.endNodeId);
      const deltaL =
        ni && nj ? (nj.ux - ni.ux) * mr.cos + (nj.uy - ni.uy) * mr.sin : 0;
      const eaOverL = mr.length > 1e-9 ? mr.EA / mr.length : 0;

      if (inactiveSet.has(id)) {
        memberAxials[id] = 0;
        const isReactivated = deltaL > dispTol;
        if (isReactivated) {
          stretched.push({ id, deltaL });
        }
        memberStates.push({
          memberId: id,
          startNodeId: mr.startNodeId,
          endNodeId: mr.endNodeId,
          length: mr.length,
          eaOverL,
          axialForce: 0,
          elongationM: cleanZero(deltaL, 1e-12),
          status: isReactivated ? 'reactivated_triggered' : 'slack_inactive',
        });
      } else {
        activeTensionAxialStiffnessSum += eaOverL;
        // Tension-positive axial force N = -N_i
        const axial = cleanZero(-mr.endForcesLocal[0], 1e-6);
        memberAxials[id] = axial;
        const isCompressed = axial < -forceTol;
        if (isCompressed) {
          compressed.push({ id, axial });
        }
        memberStates.push({
          memberId: id,
          startNodeId: mr.startNodeId,
          endNodeId: mr.endNodeId,
          length: mr.length,
          eaOverL,
          axialForce: axial,
          elongationM: cleanZero(deltaL, 1e-12),
          status: isCompressed ? 'compression_triggered' : 'tension_active',
        });
      }
    }

    const externalWork = computeExternalWork(fem);
    if (iter === 1) {
      initialTensionStiffnessSum = activeTensionAxialStiffnessSum;
      initialExternalWork = externalWork;
    }

    const tensionStiffnessRetentionRatio =
      initialTensionStiffnessSum > 1e-12
        ? activeTensionAxialStiffnessSum / initialTensionStiffnessSum
        : 1;
    const globalStiffnessRetentionRatio =
      initialExternalWork > 1e-12 && externalWork > 1e-12
        ? Math.min(1, initialExternalWork / externalWork)
        : 1;

    const queryDisp = getQueryDispFromNodes(model, fem.nodes);
    const nodeDisplacements: TensionOnlyNodeDispSnapshot[] = fem.nodes.map((n) => ({
      nodeId: n.nodeId,
      ux: n.ux,
      uy: n.uy,
      theta: n.theta,
    }));
    const activeIds = tensionIds.filter((id) => !inactiveSet.has(id));
    const inactiveIds = tensionIds.filter((id) => inactiveSet.has(id));

    compressed.sort((a, b) => a.axial - b.axial);
    stretched.sort((a, b) => b.deltaL - a.deltaL);

    if (compressed.length === 0 && stretched.length === 0) {
      steps.push({
        iteration: iter,
        activeIds,
        inactiveIds,
        deactivatedIds: [],
        reactivatedIds: [],
        memberAxials,
        memberStates,
        staticIndeterminacy: fem.staticCheck.staticIndeterminacy,
        totalStaticIndeterminacy: fem.staticCheck.totalStaticIndeterminacy,
        activeMemberCount: fem.staticCheck.memberCount,
        activeTensionAxialStiffnessSum,
        externalWork,
        tensionStiffnessRetentionRatio,
        globalStiffnessRetentionRatio,
        queryDisp,
        nodeDisplacements,
        actionNote:
          inactiveIds.length === 0
            ? '全部僅受拉桿件均滿足拉力條件（N ≥ 0），無須剛度退化，一次收斂。'
            : `啟用桿（${activeIds.join('、') || '無'}）均滿足 N ≥ 0，且退化鬆弛桿（${inactiveIds.join('、')}）皆滿足縮短條件 ΔL ≤ 0，結構剛度矩陣 [K_ff] 收斂。`,
      });
      converged = true;
      break;
    }

    const tryCandidate = (cand: Set<string>): boolean => {
      try {
        solveFrameDSM(model, { inactiveMemberIds: cand });
        return true;
      } catch {
        return false;
      }
    };

    // 1. Try batch active-set update first
    const batchCand = new Set(inactiveSet);
    const batchDeact = compressed.map((c) => c.id);
    const batchReact = stretched.map((s) => s.id);
    for (const id of batchDeact) batchCand.add(id);
    for (const id of batchReact) batchCand.delete(id);

    let chosenCand: Set<string> | null = null;
    let chosenDeact: string[] = [];
    let chosenReact: string[] = [];

    if (!visitedStates.has(stateKeyOf(batchCand)) && tryCandidate(batchCand)) {
      chosenCand = batchCand;
      chosenDeact = batchDeact;
      chosenReact = batchReact;
    } else {
      // 2. Fallback to single-member transition (most compressed deactivation first, then most stretched reactivation)
      for (const c of compressed) {
        const singleCand = new Set(inactiveSet);
        singleCand.add(c.id);
        if (!visitedStates.has(stateKeyOf(singleCand)) && tryCandidate(singleCand)) {
          chosenCand = singleCand;
          chosenDeact = [c.id];
          chosenReact = [];
          break;
        }
      }
      if (!chosenCand) {
        for (const s of stretched) {
          const singleCand = new Set(inactiveSet);
          singleCand.delete(s.id);
          if (!visitedStates.has(stateKeyOf(singleCand)) && tryCandidate(singleCand)) {
            chosenCand = singleCand;
            chosenDeact = [];
            chosenReact = [s.id];
            break;
          }
        }
      }
    }

    if (!chosenCand) {
      // Distinguish mechanism collapse vs. oscillation cycle
      const anySingleUnstable =
        compressed.length > 0 &&
        compressed.every((c) => {
          const singleCand = new Set(inactiveSet);
          singleCand.add(c.id);
          return !tryCandidate(singleCand);
        });
      if (anySingleUnstable) {
        throw new Error(
          `只受拉桿件（${compressed.map((c) => c.id).join('、')}）於目前載重下承受壓力而鬆弛退出工作，但退出後剩餘結構將形成機構或不穩定。請增設反向拉桿斜撐、加強構架支承，或檢核外力方向。`
        );
      }
      steps.push({
        iteration: iter,
        activeIds,
        inactiveIds,
        deactivatedIds: [],
        reactivatedIds: [],
        memberAxials,
        memberStates,
        staticIndeterminacy: fem.staticCheck.staticIndeterminacy,
        totalStaticIndeterminacy: fem.staticCheck.totalStaticIndeterminacy,
        activeMemberCount: fem.staticCheck.memberCount,
        activeTensionAxialStiffnessSum,
        externalWork,
        tensionStiffnessRetentionRatio,
        globalStiffnessRetentionRatio,
        queryDisp,
        nodeDisplacements,
        actionNote: '偵測到有效桿組狀態震盪循環，停止迭代。',
      });
      warning =
        '只受拉桿件非線性迭代發生狀態循環，無法在單一有效桿組收斂，請檢核結構幾何或載重設定。';
      break;
    }

    const actionParts: string[] = [];
    if (chosenDeact.length > 0) {
      const fUnit = model.unitSystem === 'tf-m' ? 'tf' : 'kN';
      const detail = chosenDeact
        .map((id) => `${id}（N=${(memberAxials[id] ?? 0).toFixed(2)} ${fUnit}）`)
        .join('、');
      actionParts.push(`檢出受壓桿件 ${detail}，將其單元勁度矩陣 [k_e] 歸零退化並退出結構`);
    }
    if (chosenReact.length > 0) {
      actionParts.push(`鬆弛桿件 ${chosenReact.join('、')} 端點拉長（ΔL > 0），重新組裝剛度 [k_e] 啟用`);
    }

    steps.push({
      iteration: iter,
      activeIds,
      inactiveIds,
      deactivatedIds: chosenDeact,
      reactivatedIds: chosenReact,
      memberAxials,
      memberStates,
      staticIndeterminacy: fem.staticCheck.staticIndeterminacy,
      totalStaticIndeterminacy: fem.staticCheck.totalStaticIndeterminacy,
      activeMemberCount: fem.staticCheck.memberCount,
      activeTensionAxialStiffnessSum,
      externalWork,
      tensionStiffnessRetentionRatio,
      globalStiffnessRetentionRatio,
      queryDisp,
      nodeDisplacements,
      actionNote: `${actionParts.join('；')}，進入第 ${iter + 1} 次重組 [K_ff] 求解。`,
    });
    inactiveSet = chosenCand;
  }

  if (!fem) {
    fem = solveFrameDSM(model, { inactiveMemberIds: inactiveSet });
  }
  if (!converged && !warning) {
    warning = `只受拉桿件非線性迭代達上限（${maxIter} 次）仍未完全收斂，請檢核結構配置。`;
  }

  const slackMemberIds = tensionIds.filter((id) => inactiveSet.has(id));
  const activeMemberIds = tensionIds.filter((id) => !inactiveSet.has(id));
  const firstStep = steps[0];
  const lastStep = steps[steps.length - 1];
  const initialStaticIndeterminacy =
    firstStep?.staticIndeterminacy ?? fem.staticCheck.staticIndeterminacy;
  const effectiveStaticIndeterminacy = fem.staticCheck.staticIndeterminacy;

  const q0 = firstStep?.queryDisp.value ?? 0;
  const qFinal = lastStep?.queryDisp.value ?? 0;
  const queryDispAmplificationRatio =
    Math.abs(q0) > 1e-12 ? Math.abs(qFinal / q0) : null;
  const querySecantStiffnessRetention =
    Math.abs(q0) > 1e-12 && Math.abs(qFinal) > 1e-12
      ? Math.min(1, Math.abs(q0 / qFinal))
      : null;

  // Compute bare-structure (all tension-only rods removed) ΔL_0 precheck for intuitive first-time judgment
  let bareFramePrecheck: TensionOnlyBarePrecheck;
  try {
    const bareFem = solveFrameDSM(model, { inactiveMemberIds: new Set(tensionIds) });
    const bareNodeMap = new Map(bareFem.nodes.map((n) => [n.nodeId, n]));
    const bareMemberMap = new Map(bareFem.members.map((m) => [m.memberId, m]));
    const preMembers: TensionOnlyBarePrecheckMember[] = [];
    for (const id of tensionIds) {
      const mr = bareMemberMap.get(id);
      if (!mr) continue;
      const ni = bareNodeMap.get(mr.startNodeId);
      const nj = bareNodeMap.get(mr.endNodeId);
      const bareDeltaL =
        ni && nj ? (nj.ux - ni.ux) * mr.cos + (nj.uy - ni.uy) * mr.sin : 0;
      const predictedStatus: 'tension' | 'slack' = bareDeltaL > dispTol ? 'tension' : 'slack';
      const finalIsTension = !inactiveSet.has(id);
      preMembers.push({
        memberId: id,
        startNodeId: mr.startNodeId,
        endNodeId: mr.endNodeId,
        bareDeltaLM: cleanZero(bareDeltaL, 1e-12),
        predictedStatus,
        matchesFinal: (predictedStatus === 'tension') === finalIsTension,
      });
    }
    bareFramePrecheck = {
      bareStructureStable: true,
      members: preMembers,
      allMatchedFirstTry: preMembers.every((m) => m.matchesFinal),
    };
  } catch {
    bareFramePrecheck = {
      bareStructureStable: false,
      fallbackNote:
        '移除全部僅受拉桿件後，剩餘主結構將成為不穩定機構（如無剛接之純桁架或全靠拉索穩定系統），故第一時間改用「第 1 步雙向線性試算 N⁽¹⁾」快速篩選：負值者優先判定受壓拔除。',
      members: [],
      allMatchedFirstTry: false,
    };
  }

  return {
    fem,
    tensionOnlySummary: {
      hasTensionOnlyMembers: true,
      converged,
      iterations: steps.length,
      activeMemberIds,
      slackMemberIds,
      initialStaticIndeterminacy,
      effectiveStaticIndeterminacy,
      queryDispAmplificationRatio,
      querySecantStiffnessRetention,
      bareFramePrecheck,
      steps,
      warning,
    },
  };
}

export function runFrameAnalysis(model: FrameModel): FrameSolveResponse {
  try {
    // 0. Resolve any symbolic load expressions (e.g. P, 2P, w) to preview numeric values
    const symCtx = extractSymbolicContext(model);
    const resolvedModel = symCtx.resolvedModel;

    // 1. Reference Traditional Matrix Stiffness Method (with nonlinear tension-only active-set iteration when applicable)
    const { fem, tensionOnlySummary } = solveWithTensionOnly(resolvedModel);

    // Build effective active model & active member list for classical downstream hand-calculation solvers
    const slackSet = new Set(tensionOnlySummary?.slackMemberIds ?? []);
    const hasSlack = slackSet.size > 0;
    const activeModel: FrameModel = hasSlack
      ? {
          ...resolvedModel,
          members: resolvedModel.members.filter((m) => !slackSet.has(m.id)),
          memberLoads: resolvedModel.memberLoads.filter((ml) => !slackSet.has(ml.memberId)),
        }
      : resolvedModel;
    const activeMembers = hasSlack ? fem.members.filter((m) => !m.isSlack) : fem.members;

    // 2. Hand-Calculation Direct Stiffness Method (直接勁度法 / 單位變位法)
    const directStiffness = solveDirectStiffness(activeModel, activeMembers);

    // 3. Slope-Deflection Method (傾角變位法)
    const slopeDeflection = solveSlopeDeflection(activeModel, activeMembers);

    // 4. Moment Distribution Method (綜合彎矩分配法)
    const momentDistribution = solveMomentDistribution(activeModel, activeMembers);

    // 5. Force & Energy Methods (諧合變位法、最小功法、單位力法、卡氏第二定理)
    const dispMap = new Map<string, { ux: number; uy: number; theta: number }>();
    for (const n of fem.nodes) {
      dispMap.set(n.nodeId, { ux: n.ux, uy: n.uy, theta: n.theta });
    }
    const forceEnergy = solveForceAndEnergy(
      activeModel,
      activeMembers,
      dispMap,
      fem.staticCheck.flexuralIndeterminacy,
      fem.staticCheck.axialIndeterminacy
    );

    // 5b. Truss-Specific Methods (節點法、剖面法、迴路法)
    const truss = solveTrussMethods(activeModel, fem.nodes, activeMembers, fem.staticCheck);

    // 6. Symmetry & Anti-Symmetry Half-Structure Exam Reduction (disabled for nonlinear tension-only models)
    const fullDispDofCount = directStiffness.applicable
      ? directStiffness.dofs.length
      : fem.staticCheck.kinematicIndeterminacyInext;
    const fullForceIndeterminacy = forceEnergy.applicable
      ? forceEnergy.indeterminacy
      : fem.staticCheck.staticIndeterminacy;
    const symmetry = tensionOnlySummary?.hasTensionOnlyMembers
      ? undefined
      : analyzeSymmetryReduction(
          resolvedModel,
          fem.members,
          fullDispDofCount,
          fullForceIndeterminacy
        );

    // 7. Exact Symbolic Load Superposition (disabled when nonlinear tension-only members exist)
    const symbolic = tensionOnlySummary?.hasTensionOnlyMembers
      ? undefined
      : solveSymbolicAnalysis(symCtx, fem.nodes, fem.members);

    return {
      result: {
        model: resolvedModel,
        nodes: fem.nodes,
        members: fem.members,
        staticCheck: fem.staticCheck,
        matrixDerivation: fem.matrixDerivation,
        directStiffness,
        slopeDeflection,
        momentDistribution,
        forceEnergy,
        truss,
        symmetry,
        symbolic,
        tensionOnlySummary,
      },
      error: null,
    };
  } catch (err) {
    return {
      result: null,
      error: err instanceof Error ? err.message : '平面剛架分析計算失敗，請檢查輸入資料。',
    };
  }
}

