import type { FrameAnalysisResult, FrameModel } from '../types/frame';
import { solveDirectStiffness } from './directStiffnessSolver';
import { solveFrameDSM } from './femEngine';
import { solveForceAndEnergy } from './forceAndEnergySolver';
import { solveMomentDistribution } from './momentDistributionSolver';
import { solveSlopeDeflection } from './slopeDeflectionSolver';
import { extractSymbolicContext, solveSymbolicAnalysis } from './symbolicLoad';
import { analyzeSymmetryReduction } from './symmetryEngine';
import { solveTrussMethods } from './trussSolver';

export interface FrameSolveResponse {
  result: FrameAnalysisResult | null;
  error: string | null;
}

export function runFrameAnalysis(model: FrameModel): FrameSolveResponse {
  try {
    // 0. Resolve any symbolic load expressions (e.g. P, 2P, w) to preview numeric values
    const symCtx = extractSymbolicContext(model);
    const resolvedModel = symCtx.resolvedModel;

    // 1. Reference Traditional Matrix Stiffness Method (Full-DOF FEM)
    const fem = solveFrameDSM(resolvedModel);

    // 2. Hand-Calculation Direct Stiffness Method (直接勁度法 / 單位變位法)
    const directStiffness = solveDirectStiffness(resolvedModel, fem.members);

    // 3. Slope-Deflection Method (傾角變位法)
    const slopeDeflection = solveSlopeDeflection(resolvedModel, fem.members);

    // 4. Moment Distribution Method (綜合彎矩分配法)
    const momentDistribution = solveMomentDistribution(resolvedModel, fem.members);

    // 5. Force & Energy Methods (諧合變位法、最小功法、單位力法、卡氏第二定理)
    const dispMap = new Map<string, { ux: number; uy: number; theta: number }>();
    for (const n of fem.nodes) {
      dispMap.set(n.nodeId, { ux: n.ux, uy: n.uy, theta: n.theta });
    }
    const forceEnergy = solveForceAndEnergy(
      resolvedModel,
      fem.members,
      dispMap,
      fem.staticCheck.flexuralIndeterminacy,
      fem.staticCheck.axialIndeterminacy
    );

    // 5b. Truss-Specific Methods (節點法、剖面法、迴路法)
    const truss = solveTrussMethods(resolvedModel, fem.nodes, fem.members, fem.staticCheck);

    // 6. Symmetry & Anti-Symmetry Half-Structure Exam Reduction (對稱／反對稱半結構濃縮)
    const fullDispDofCount = directStiffness.applicable
      ? directStiffness.dofs.length
      : fem.staticCheck.kinematicIndeterminacyInext;
    const fullForceIndeterminacy = forceEnergy.applicable
      ? forceEnergy.indeterminacy
      : fem.staticCheck.staticIndeterminacy;
    const symmetry = analyzeSymmetryReduction(
      resolvedModel,
      fem.members,
      fullDispDofCount,
      fullForceIndeterminacy
    );

    // 7. Exact Symbolic Load Superposition (代數載重 P, w 線性疊加解析解)
    const symbolic = solveSymbolicAnalysis(symCtx, fem.nodes, fem.members);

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
