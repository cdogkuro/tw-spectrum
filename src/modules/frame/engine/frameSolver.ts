import type { FrameAnalysisResult, FrameModel } from '../types/frame';
import { solveFrameDSM } from './femEngine';
import { solveForceAndEnergy } from './forceAndEnergySolver';
import { solveMomentDistribution } from './momentDistributionSolver';
import { solveSlopeDeflection } from './slopeDeflectionSolver';

export interface FrameSolveResponse {
  result: FrameAnalysisResult | null;
  error: string | null;
}

export function runFrameAnalysis(model: FrameModel): FrameSolveResponse {
  try {
    // 1. Reference Direct Stiffness Method (Matrix Stiffness Method)
    const fem = solveFrameDSM(model);

    // 2. Slope-Deflection Method (傾角變位法)
    const slopeDeflection = solveSlopeDeflection(model, fem.members);

    // 3. Moment Distribution Method (綜合彎矩分配法)
    const momentDistribution = solveMomentDistribution(model, fem.members);

    // 4. Force & Energy Methods (諧合變位法、最小功法、單位力法、卡氏第二定理)
    const dispMap = new Map<string, { ux: number; uy: number; theta: number }>();
    for (const n of fem.nodes) {
      dispMap.set(n.nodeId, { ux: n.ux, uy: n.uy, theta: n.theta });
    }
    const forceEnergy = solveForceAndEnergy(
      model,
      fem.members,
      dispMap,
      fem.staticCheck.flexuralIndeterminacy,
      fem.staticCheck.axialIndeterminacy
    );

    return {
      result: {
        model,
        nodes: fem.nodes,
        members: fem.members,
        staticCheck: fem.staticCheck,
        matrixDerivation: fem.matrixDerivation,
        slopeDeflection,
        momentDistribution,
        forceEnergy,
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
