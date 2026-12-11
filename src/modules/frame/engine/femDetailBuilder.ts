import type {
  FrameModel,
  LoadDirection,
  MemberFemLoadStep,
  MemberFemStepDetail,
  MemberResult,
} from '../types/frame';
import {
  computeMemberFlexuralParams,
  computeRawFixedEndForces,
  getUdlInterval,
  projectMemberLoadToLocal,
  releaseHasShear,
} from './femEngine';
import { cleanZero, fmtNum } from './matrixMath';

export interface FemDetailOptions {
  /** Extra zero-moment condensation at start node (e.g., external pin/roller leaf in MD or DS) */
  condStart?: boolean;
  /** Extra zero-moment condensation at end node (e.g., external pin/roller leaf in MD or DS) */
  condEnd?: boolean;
  /** External nodal moment M_0 (CW+) applied directly at condensed start node (DS) */
  extMomentStartCW?: number;
  /** External nodal moment M_0 (CW+) applied directly at condensed end node (DS) */
  extMomentEndCW?: number;
  /** In Synthetic MD, an external pin-leaf on an EI=infinity rigid member sets pin end to 0 without -0.5 carry-over */
  skipRigidPinCarryOver?: boolean;
}

const DIRECTION_DESC: Record<LoadDirection, string> = {
  local_perp: '垂直桿軸',
  global_y: '垂直向下（沿桿長）',
  global_y_proj: '垂直向下（水平投影）',
  global_x: '水平向右（沿桿長）',
  global_x_proj: '水平向右（垂直投影）',
};

function fmtRes(v: number, digits = 3): string {
  const c = cleanZero(v, 1e-7);
  if (c === 0) return '0';
  return c > 0 ? `+${fmtNum(c, digits)}` : fmtNum(c, digits);
}

function fmtParen(v: number, digits = 3): string {
  const c = cleanZero(v, 1e-7);
  if (c === 0) return '0';
  return `(${fmtRes(c, digits)})`;
}

function fmtValParen(v: number, digits = 3): string {
  const c = cleanZero(v, 1e-7);
  if (c < 0) return `(${fmtNum(c, digits)})`;
  return fmtNum(c, digits);
}

/**
 * Build complete step-by-step Fixed-End Moment (FEM) & Fixed-End Shear derivation
 * for a single member under CW+ end-moment convention (local +y upward shear).
 */
export function buildMemberFemDetail(
  model: FrameModel,
  m: MemberResult,
  opts?: FemDetailOptions
): MemberFemStepDetail {
  const fUnit = model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const distUnit = `${fUnit}/m`;
  const distMomUnit = `${mUnit}/m`;

  const L = m.length;
  const cos = m.cos;
  const sin = m.sin;
  const isInclined = Math.abs(cos) > 1e-6 && Math.abs(sin) > 1e-6;
  const ij = `${m.startNodeId}${m.endNodeId}`;
  const ji = `${m.endNodeId}${m.startNodeId}`;

  const isStartShearRel = releaseHasShear(m.releaseStart);
  const isEndShearRel = releaseHasShear(m.releaseEnd);
  const isShearReleased = isStartShearRel || isEndShearRel;

  const condStart = Boolean(opts?.condStart);
  const condEnd = Boolean(opts?.condEnd);
  const effHingeStart = m.hingeStart || condStart;
  const effHingeEnd = m.hingeEnd || condEnd;
  const m0Start = cleanZero(opts?.extMomentStartCW ?? 0, 1e-8);
  const m0End = cleanZero(opts?.extMomentEndCW ?? 0, 1e-8);
  const flexParams = computeMemberFlexuralParams(m, effHingeStart, effHingeEnd);
  const baseFlexParams = computeMemberFlexuralParams(m, m.hingeStart, m.hingeEnd);

  let boundaryLabel = '雙端固接基準（θᵢ = θⱼ = 0）';
  if (m.isAxial) {
    boundaryLabel = '軸力桿（二力桿，FEM = 0）';
  } else if (isShearReleased) {
    if (effHingeStart) {
      boundaryLabel = `剪力滑接 + ${m.startNodeId} 端鉸接釋放`;
    } else if (effHingeEnd) {
      boundaryLabel = `剪力滑接 + ${m.endNodeId} 端鉸接釋放`;
    } else {
      boundaryLabel = `${isStartShearRel ? m.startNodeId : m.endNodeId} 端剪力滑接釋放（V = 0）`;
    }
  } else if (effHingeStart && effHingeEnd) {
    boundaryLabel = `兩端（${m.startNodeId}、${m.endNodeId}）鉸接釋放（M = 0）`;
  } else if (effHingeStart) {
    boundaryLabel =
      flexParams.hasSemiRigid
        ? `${m.startNodeId} 端${condStart && !m.hingeStart ? '支承鉸' : '內鉸'}釋放＋${m.endNodeId} 端半剛接（p_${m.endNodeId} = ${fmtNum(flexParams.pEnd, 3)}）`
        : `${m.startNodeId} 端${condStart && !m.hingeStart ? '支承鉸' : '內鉸'}釋放修正（${m.endNodeId} 端固接）`;
  } else if (effHingeEnd) {
    boundaryLabel =
      flexParams.hasSemiRigid
        ? `${m.endNodeId} 端${condEnd && !m.hingeEnd ? '支承鉸' : '內鉸'}釋放＋${m.startNodeId} 端半剛接（p_${m.startNodeId} = ${fmtNum(flexParams.pStart, 3)}）`
        : `${m.endNodeId} 端${condEnd && !m.hingeEnd ? '支承鉸' : '內鉸'}釋放修正（${m.startNodeId} 端固接）`;
  } else if (flexParams.hasSemiRigid) {
    boundaryLabel = `半剛接旋轉彈簧修正（p_${m.startNodeId} = ${fmtNum(flexParams.pStart, 3)}，p_${m.endNodeId} = ${fmtNum(flexParams.pEnd, 3)}）`;
  }

  const loads = model.memberLoads.filter((ld) => ld.memberId === m.memberId);
  const multi = loads.length > 1;
  const loadSteps: MemberFemLoadStep[] = [];

  loads.forEach((load, idx) => {
    const sup0 = multi ? `^{0,(${idx + 1})}` : '^0';
    const rawSingle = computeRawFixedEndForces([load], L, cos, sin);
    const rawNi = cleanZero(rawSingle[0], 1e-8);
    const rawVi = cleanZero(rawSingle[1], 1e-8);
    const rawIJ = cleanZero(-rawSingle[2], 1e-8);
    const rawNj = cleanZero(rawSingle[3], 1e-8);
    const rawVj = cleanZero(rawSingle[4], 1e-8);
    const rawJI = cleanZero(-rawSingle[5], 1e-8);

    const proj = projectMemberLoadToLocal(load, cos, sin);
    // Transverse load intensity toward local -y (downward for horizontal left-to-right beam)
    const qPerp1 = cleanZero(-proj.qy1, 1e-8);
    const qPerp2 = cleanZero(-proj.qy2, 1e-8);

    const isDirectStdAxis =
      load.direction === 'local_perp' ||
      ((load.direction === 'global_y' || load.direction === 'global_y_proj') &&
        Math.abs(cos - 1) < 1e-6) ||
      ((load.direction === 'global_x' || load.direction === 'global_x_proj') &&
        Math.abs(sin - 1) < 1e-6);

    let label = '';
    let projectionLatex: string | undefined;
    let rawIJLatex = '';
    let rawJILatex = '';
    let rawShearLatex: string | undefined;

    const lStr = fmtNum(L, 3);

    if (load.type === 'udl') {
      const { a, b, isPartial } = getUdlInterval(load, L);
      const rangeText = isPartial
        ? `局部區間 [${fmtNum(a, 2)}, ${fmtNum(b, 2)}] m`
        : `全跨 L = ${lStr} m`;
      label = `均佈載重 w = ${fmtNum(load.w, 3)} ${distUnit}（${DIRECTION_DESC[load.direction]}，${rangeText}）`;

      if (!isDirectStdAxis) {
        if (load.direction === 'global_y') {
          projectionLatex = `q_{\\perp} = w \\cos\\alpha = (${fmtNum(load.w, 3)})(${fmtNum(cos, 4)}) = ${fmtNum(qPerp1, 4)}\\;\\text{${distUnit}}`;
        } else if (load.direction === 'global_y_proj') {
          const Lx = L * Math.abs(cos);
          projectionLatex = `L_x = L|\\cos\\alpha| = (${lStr})(${fmtNum(Math.abs(cos), 4)}) = ${fmtNum(Lx, 3)}\\;\\text{m},\\quad q_{\\perp} = w|\\cos\\alpha|\\cos\\alpha = (${fmtNum(load.w, 3)})(${fmtNum(Math.abs(cos), 4)})(${fmtNum(cos, 4)}) = ${fmtNum(qPerp1, 4)}\\;\\text{${distUnit}}`;
        } else if (load.direction === 'global_x') {
          projectionLatex = `q_{\\perp} = w \\sin\\alpha = (${fmtNum(load.w, 3)})(${fmtNum(sin, 4)}) = ${fmtNum(qPerp1, 4)}\\;\\text{${distUnit}}`;
        } else if (load.direction === 'global_x_proj') {
          const Ly = L * Math.abs(sin);
          projectionLatex = `L_y = L|\\sin\\alpha| = (${lStr})(${fmtNum(Math.abs(sin), 4)}) = ${fmtNum(Ly, 3)}\\;\\text{m},\\quad q_{\\perp} = w|\\sin\\alpha|\\sin\\alpha = (${fmtNum(load.w, 3)})(${fmtNum(Math.abs(sin), 4)})(${fmtNum(sin, 4)}) = ${fmtNum(qPerp1, 4)}\\;\\text{${distUnit}}`;
        }
      }

      const wSym = isDirectStdAxis ? 'w' : 'q_{\\perp}';
      const wValStr = fmtValParen(isDirectStdAxis ? load.w : qPerp1, 4);

      if (Math.abs(qPerp1) < 1e-9) {
        rawIJLatex = `FEM_{${ij}}${sup0} = 0\\;(\\text{橫向分量 } q_{\\perp} = 0)`;
        rawJILatex = `FEM_{${ji}}${sup0} = 0\\;(\\text{橫向分量 } q_{\\perp} = 0)`;
        rawShearLatex = `V_{${m.startNodeId}}${sup0} = 0,\\quad V_{${m.endNodeId}}${sup0} = 0`;
      } else if (!isPartial) {
        if (load.direction === 'global_y_proj' && !isDirectStdAxis && cos > 1e-6) {
          const lxStr = fmtNum(L * cos, 3);
          rawIJLatex = `FEM_{${ij}}${sup0} = -\\frac{q_{\\perp} L^2}{12} = -\\frac{w L_x^2}{12} = -\\frac{(${fmtNum(load.w, 3)})(${lxStr})^2}{12} = ${fmtRes(rawIJ)}\\;\\text{${mUnit}}`;
          rawJILatex = `FEM_{${ji}}${sup0} = +\\frac{q_{\\perp} L^2}{12} = +\\frac{w L_x^2}{12} = +\\frac{(${fmtNum(load.w, 3)})(${lxStr})^2}{12} = ${fmtRes(rawJI)}\\;\\text{${mUnit}}`;
        } else if (load.direction === 'global_x_proj' && !isDirectStdAxis && sin > 1e-6) {
          const lyStr = fmtNum(L * sin, 3);
          rawIJLatex = `FEM_{${ij}}${sup0} = -\\frac{q_{\\perp} L^2}{12} = -\\frac{w L_y^2}{12} = -\\frac{(${fmtNum(load.w, 3)})(${lyStr})^2}{12} = ${fmtRes(rawIJ)}\\;\\text{${mUnit}}`;
          rawJILatex = `FEM_{${ji}}${sup0} = +\\frac{q_{\\perp} L^2}{12} = +\\frac{w L_y^2}{12} = +\\frac{(${fmtNum(load.w, 3)})(${lyStr})^2}{12} = ${fmtRes(rawJI)}\\;\\text{${mUnit}}`;
        } else {
          rawIJLatex = `FEM_{${ij}}${sup0} = -\\frac{${wSym} L^2}{12} = -\\frac{(${wValStr})(${lStr})^2}{12} = ${fmtRes(rawIJ)}\\;\\text{${mUnit}}`;
          rawJILatex = `FEM_{${ji}}${sup0} = +\\frac{${wSym} L^2}{12} = +\\frac{(${wValStr})(${lStr})^2}{12} = ${fmtRes(rawJI)}\\;\\text{${mUnit}}`;
        }
        rawShearLatex = `V_{${m.startNodeId}}${sup0} = V_{${m.endNodeId}}${sup0} = \\frac{${wSym} L}{2} = \\frac{(${wValStr})(${lStr})}{2} = ${fmtRes(rawVi)}\\;\\text{${fUnit}}`;
      } else {
        const ua = a / L;
        const ub = b / L;
        const I0 = ub - ua;
        const I1 = (ub * ub - ua * ua) / 2;
        const I2 = (ub * ub * ub - ua * ua * ua) / 3;
        const I3 = (ub * ub * ub * ub - ua * ua * ua * ua) / 4;
        const cIJ = I1 - 2 * I2 + I3;
        const cJI = I2 - I3;
        const aStr = fmtNum(a, 3);
        const bStr = fmtNum(b, 3);
        const uaStr = fmtNum(ua, 4);
        const ubStr = fmtNum(ub, 4);

        rawIJLatex = `FEM_{${ij}}${sup0} = -\\int_{${aStr}}^{${bStr}} \\frac{${wSym}\\,x(L-x)^2}{L^2}\\,dx = -${wSym} L^2 \\left[\\frac{u^2}{2} - \\frac{2u^3}{3} + \\frac{u^4}{4}\\right]_{${uaStr}}^{${ubStr}} = -(${wValStr})(${lStr})^2(${fmtNum(cIJ, 5)}) = ${fmtRes(rawIJ)}\\;\\text{${mUnit}}`;
        rawJILatex = `FEM_{${ji}}${sup0} = +\\int_{${aStr}}^{${bStr}} \\frac{${wSym}\\,x^2(L-x)}{L^2}\\,dx = +${wSym} L^2 \\left[\\frac{u^3}{3} - \\frac{u^4}{4}\\right]_{${uaStr}}^{${ubStr}} = +(${wValStr})(${lStr})^2(${fmtNum(cJI, 5)}) = ${fmtRes(rawJI)}\\;\\text{${mUnit}}`;
        rawShearLatex = `V_{${m.startNodeId}}${sup0} = ${wSym} L(${fmtNum(I0 - 3 * I2 + 2 * I3, 5)}) = ${fmtRes(rawVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}${sup0} = ${wSym} L(${fmtNum(3 * I2 - 2 * I3, 5)}) = ${fmtRes(rawVj)}\\;\\text{${fUnit}}`;
      }
    } else if (load.type === 'point') {
      const a = Math.max(0, Math.min(L, load.a ?? L / 2));
      const b = L - a;
      const aStr = fmtNum(a, 3);
      const bStr = fmtNum(b, 3);
      const isMidspan = Math.abs(a - L / 2) < 1e-6;
      label = `集中載重 P = ${fmtNum(load.w, 3)} ${fUnit}（${DIRECTION_DESC[load.direction]}，a = ${aStr} m, b = ${bStr} m${isMidspan ? '，跨中' : ''}）`;

      if (!isDirectStdAxis) {
        if (load.direction === 'global_y' || load.direction === 'global_y_proj') {
          projectionLatex = `P_{\\perp} = P \\cos\\alpha = (${fmtNum(load.w, 3)})(${fmtNum(cos, 4)}) = ${fmtNum(qPerp1, 4)}\\;\\text{${fUnit}}`;
        } else if (load.direction === 'global_x' || load.direction === 'global_x_proj') {
          projectionLatex = `P_{\\perp} = P \\sin\\alpha = (${fmtNum(load.w, 3)})(${fmtNum(sin, 4)}) = ${fmtNum(qPerp1, 4)}\\;\\text{${fUnit}}`;
        }
      }

      const pSym = isDirectStdAxis ? 'P' : 'P_{\\perp}';
      const pValStr = fmtValParen(isDirectStdAxis ? load.w : qPerp1, 4);

      if (Math.abs(qPerp1) < 1e-9) {
        rawIJLatex = `FEM_{${ij}}${sup0} = 0\\;(\\text{橫向分量 } P_{\\perp} = 0)`;
        rawJILatex = `FEM_{${ji}}${sup0} = 0\\;(\\text{橫向分量 } P_{\\perp} = 0)`;
        rawShearLatex = `V_{${m.startNodeId}}${sup0} = 0,\\quad V_{${m.endNodeId}}${sup0} = 0`;
      } else if (isMidspan) {
        rawIJLatex = `FEM_{${ij}}${sup0} = -\\frac{${pSym} a b^2}{L^2} = -\\frac{${pSym} L}{8} = -\\frac{(${pValStr})(${lStr})}{8} = ${fmtRes(rawIJ)}\\;\\text{${mUnit}}`;
        rawJILatex = `FEM_{${ji}}${sup0} = +\\frac{${pSym} a^2 b}{L^2} = +\\frac{${pSym} L}{8} = +\\frac{(${pValStr})(${lStr})}{8} = ${fmtRes(rawJI)}\\;\\text{${mUnit}}`;
        rawShearLatex = `V_{${m.startNodeId}}${sup0} = V_{${m.endNodeId}}${sup0} = \\frac{${pSym}}{2} = \\frac{${pValStr}}{2} = ${fmtRes(rawVi)}\\;\\text{${fUnit}}`;
      } else {
        rawIJLatex = `FEM_{${ij}}${sup0} = -\\frac{${pSym} a b^2}{L^2} = -\\frac{(${pValStr})(${aStr})(${bStr})^2}{(${lStr})^2} = ${fmtRes(rawIJ)}\\;\\text{${mUnit}}`;
        rawJILatex = `FEM_{${ji}}${sup0} = +\\frac{${pSym} a^2 b}{L^2} = +\\frac{(${pValStr})(${aStr})^2(${bStr})}{(${lStr})^2} = ${fmtRes(rawJI)}\\;\\text{${mUnit}}`;
        rawShearLatex = `V_{${m.startNodeId}}${sup0} = \\frac{${pSym} b^2(3a+b)}{L^3} = \\frac{(${pValStr})(${bStr})^2[3(${aStr})+${bStr}]}{(${lStr})^3} = ${fmtRes(rawVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}${sup0} = \\frac{${pSym} a^2(a+3b)}{L^3} = ${fmtRes(rawVj)}\\;\\text{${fUnit}}`;
      }
    } else if (load.type === 'linear') {
      const w1 = load.w;
      const w2 = load.w2 ?? 0;
      const { a, b, isPartial } = getUdlInterval(load, L);
      const rangeText = isPartial
        ? `局部區間 [${fmtNum(a, 2)}, ${fmtNum(b, 2)}] m`
        : `全跨 L = ${lStr} m`;
      label = `線性分佈載重 w₁ = ${fmtNum(w1, 3)} → w₂ = ${fmtNum(w2, 3)} ${distUnit}（${DIRECTION_DESC[load.direction]}，${rangeText}）`;

      if (!isDirectStdAxis) {
        if (load.direction === 'global_y') {
          projectionLatex = `q_{\\perp,1} = w_1 \\cos\\alpha = (${fmtNum(w1, 3)})(${fmtNum(cos, 4)}) = ${fmtNum(qPerp1, 4)},\\quad q_{\\perp,2} = w_2 \\cos\\alpha = (${fmtNum(w2, 3)})(${fmtNum(cos, 4)}) = ${fmtNum(qPerp2, 4)}\\;\\text{${distUnit}}`;
        } else if (load.direction === 'global_y_proj') {
          const Lx = L * Math.abs(cos);
          projectionLatex = `L_x = L|\\cos\\alpha| = ${fmtNum(Lx, 3)}\\;\\text{m},\\quad q_{\\perp,1} = w_1|\\cos\\alpha|\\cos\\alpha = ${fmtNum(qPerp1, 4)},\\quad q_{\\perp,2} = w_2|\\cos\\alpha|\\cos\\alpha = ${fmtNum(qPerp2, 4)}\\;\\text{${distUnit}}`;
        } else if (load.direction === 'global_x') {
          projectionLatex = `q_{\\perp,1} = w_1 \\sin\\alpha = (${fmtNum(w1, 3)})(${fmtNum(sin, 4)}) = ${fmtNum(qPerp1, 4)},\\quad q_{\\perp,2} = w_2 \\sin\\alpha = (${fmtNum(w2, 3)})(${fmtNum(sin, 4)}) = ${fmtNum(qPerp2, 4)}\\;\\text{${distUnit}}`;
        } else if (load.direction === 'global_x_proj') {
          const Ly = L * Math.abs(sin);
          projectionLatex = `L_y = L|\\sin\\alpha| = ${fmtNum(Ly, 3)}\\;\\text{m},\\quad q_{\\perp,1} = w_1|\\sin\\alpha|\\sin\\alpha = ${fmtNum(qPerp1, 4)},\\quad q_{\\perp,2} = w_2|\\sin\\alpha|\\sin\\alpha = ${fmtNum(qPerp2, 4)}\\;\\text{${distUnit}}`;
        }
      }

      const q1Sym = isDirectStdAxis ? 'w_1' : 'q_{\\perp,1}';
      const q2Sym = isDirectStdAxis ? 'w_2' : 'q_{\\perp,2}';
      const q1Val = isDirectStdAxis ? w1 : qPerp1;
      const q2Val = isDirectStdAxis ? w2 : qPerp2;
      const q1Str = fmtValParen(q1Val, 4);
      const q2Str = fmtValParen(q2Val, 4);

      if (Math.abs(qPerp1) < 1e-9 && Math.abs(qPerp2) < 1e-9) {
        rawIJLatex = `FEM_{${ij}}${sup0} = 0\\;(\\text{橫向分量 } q_{\\perp} = 0)`;
        rawJILatex = `FEM_{${ji}}${sup0} = 0\\;(\\text{橫向分量 } q_{\\perp} = 0)`;
        rawShearLatex = `V_{${m.startNodeId}}${sup0} = 0,\\quad V_{${m.endNodeId}}${sup0} = 0`;
      } else if (!isPartial) {
        if (Math.abs(q1Val) < 1e-9) {
          // Triangle 0 -> q2
          rawIJLatex = `FEM_{${ij}}${sup0} = -\\frac{${q2Sym} L^2}{30} = -\\frac{(${q2Str})(${lStr})^2}{30} = ${fmtRes(rawIJ)}\\;\\text{${mUnit}}`;
          rawJILatex = `FEM_{${ji}}${sup0} = +\\frac{${q2Sym} L^2}{20} = +\\frac{(${q2Str})(${lStr})^2}{20} = ${fmtRes(rawJI)}\\;\\text{${mUnit}}`;
          rawShearLatex = `V_{${m.startNodeId}}${sup0} = \\frac{3\\,${q2Sym} L}{20} = \\frac{3(${q2Str})(${lStr})}{20} = ${fmtRes(rawVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}${sup0} = \\frac{7\\,${q2Sym} L}{20} = \\frac{7(${q2Str})(${lStr})}{20} = ${fmtRes(rawVj)}\\;\\text{${fUnit}}`;
        } else if (Math.abs(q2Val) < 1e-9) {
          // Triangle q1 -> 0
          rawIJLatex = `FEM_{${ij}}${sup0} = -\\frac{${q1Sym} L^2}{20} = -\\frac{(${q1Str})(${lStr})^2}{20} = ${fmtRes(rawIJ)}\\;\\text{${mUnit}}`;
          rawJILatex = `FEM_{${ji}}${sup0} = +\\frac{${q1Sym} L^2}{30} = +\\frac{(${q1Str})(${lStr})^2}{30} = ${fmtRes(rawJI)}\\;\\text{${mUnit}}`;
          rawShearLatex = `V_{${m.startNodeId}}${sup0} = \\frac{7\\,${q1Sym} L}{20} = \\frac{7(${q1Str})(${lStr})}{20} = ${fmtRes(rawVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}${sup0} = \\frac{3\\,${q1Sym} L}{20} = \\frac{3(${q1Str})(${lStr})}{20} = ${fmtRes(rawVj)}\\;\\text{${fUnit}}`;
        } else {
          // General trapezoid q1 -> q2
          rawIJLatex = `FEM_{${ij}}${sup0} = -\\frac{(3\\,${q1Sym} + 2\\,${q2Sym}) L^2}{60} = -\\frac{[3(${q1Str}) + 2(${q2Str})](${lStr})^2}{60} = ${fmtRes(rawIJ)}\\;\\text{${mUnit}}`;
          rawJILatex = `FEM_{${ji}}${sup0} = +\\frac{(2\\,${q1Sym} + 3\\,${q2Sym}) L^2}{60} = +\\frac{[2(${q1Str}) + 3(${q2Str})](${lStr})^2}{60} = ${fmtRes(rawJI)}\\;\\text{${mUnit}}`;
          rawShearLatex = `V_{${m.startNodeId}}${sup0} = \\frac{(7\\,${q1Sym} + 3\\,${q2Sym}) L}{20} = ${fmtRes(rawVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}${sup0} = \\frac{(3\\,${q1Sym} + 7\\,${q2Sym}) L}{20} = ${fmtRes(rawVj)}\\;\\text{${fUnit}}`;
        }
      } else {
        const aStr = fmtNum(a, 3);
        const bStr = fmtNum(b, 3);
        const qSym = isDirectStdAxis ? 'w(x)' : 'q_{\\perp}(x)';
        rawIJLatex = `FEM_{${ij}}${sup0} = -\\int_{${aStr}}^{${bStr}} \\frac{${qSym}\\,x(L-x)^2}{L^2}\\,dx = ${fmtRes(rawIJ)}\\;\\text{${mUnit}}\\quad (${q1Sym}=${q1Str}\\to ${q2Sym}=${q2Str})`;
        rawJILatex = `FEM_{${ji}}${sup0} = +\\int_{${aStr}}^{${bStr}} \\frac{${qSym}\\,x^2(L-x)}{L^2}\\,dx = ${fmtRes(rawJI)}\\;\\text{${mUnit}}`;
        rawShearLatex = `V_{${m.startNodeId}}${sup0} = \\int_{${aStr}}^{${bStr}} \\frac{${qSym}(L-x)^2(L+2x)}{L^3}\\,dx = ${fmtRes(rawVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}${sup0} = \\int_{${aStr}}^{${bStr}} \\frac{${qSym}\\,x^2(3L-2x)}{L^3}\\,dx = ${fmtRes(rawVj)}\\;\\text{${fUnit}}`;
      }
    } else if (load.type === 'moment') {
      const a = Math.max(0, Math.min(L, load.a ?? L / 2));
      const b = L - a;
      const aStr = fmtNum(a, 3);
      const bStr = fmtNum(b, 3);
      const mValStr = fmtValParen(load.w, 4);
      const isMidspan = Math.abs(a - L / 2) < 1e-6;
      label = `集中力偶 M = ${fmtNum(load.w, 3)} ${mUnit}（順時針 CW+，a = ${aStr} m, b = ${bStr} m${isMidspan ? '，跨中' : ''}）`;

      if (isMidspan) {
        rawIJLatex = `FEM_{${ij}}${sup0} = \\frac{M\\,b(2a - b)}{L^2} = +\\frac{M}{4} = \\frac{${mValStr}}{4} = ${fmtRes(rawIJ)}\\;\\text{${mUnit}}`;
        rawJILatex = `FEM_{${ji}}${sup0} = \\frac{M\\,a(2b - a)}{L^2} = +\\frac{M}{4} = \\frac{${mValStr}}{4} = ${fmtRes(rawJI)}\\;\\text{${mUnit}}`;
        rawShearLatex = `V_{${m.startNodeId}}${sup0} = -\\frac{6 M a b}{L^3} = -\\frac{3 M}{2 L} = -\\frac{3(${mValStr})}{2(${lStr})} = ${fmtRes(rawVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}${sup0} = +\\frac{3 M}{2 L} = ${fmtRes(rawVj)}\\;\\text{${fUnit}}`;
      } else {
        rawIJLatex = `FEM_{${ij}}${sup0} = \\frac{M\\,b(2a - b)}{L^2} = \\frac{(${mValStr})(${bStr})[2(${aStr}) - ${bStr}]}{(${lStr})^2} = ${fmtRes(rawIJ)}\\;\\text{${mUnit}}`;
        rawJILatex = `FEM_{${ji}}${sup0} = \\frac{M\\,a(2b - a)}{L^2} = \\frac{(${mValStr})(${aStr})[2(${bStr}) - ${aStr}]}{(${lStr})^2} = ${fmtRes(rawJI)}\\;\\text{${mUnit}}`;
        rawShearLatex = `V_{${m.startNodeId}}${sup0} = -\\frac{6 M a b}{L^3} = -\\frac{6(${mValStr})(${aStr})(${bStr})}{(${lStr})^3} = ${fmtRes(rawVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}${sup0} = +\\frac{6 M a b}{L^3} = ${fmtRes(rawVj)}\\;\\text{${fUnit}}`;
      }
    } else if (load.type === 'uniform_moment') {
      const { a, b, isPartial } = getUdlInterval(load, L);
      const aStr = fmtNum(a, 3);
      const bStr = fmtNum(b, 3);
      const mValStr = fmtValParen(load.w, 4);
      const rangeText = isPartial ? `局部區間 [${aStr}, ${bStr}] m` : `全跨 L = ${lStr} m`;
      label = `均佈力偶 m = ${fmtNum(load.w, 3)} ${distMomUnit}（順時針 CW+，${rangeText}）`;

      if (!isPartial) {
        rawIJLatex = `FEM_{${ij}}${sup0} = \\int_{0}^{${lStr}} \\frac{m(L-x)(3x-L)}{L^2}\\,dx = 0`;
        rawJILatex = `FEM_{${ji}}${sup0} = \\int_{0}^{${lStr}} \\frac{m\\,x(2L-3x)}{L^2}\\,dx = 0`;
        rawShearLatex = `V_{${m.startNodeId}}${sup0} = -m = ${fmtRes(rawVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}${sup0} = +m = ${fmtRes(rawVj)}\\;\\text{${fUnit}}`;
      } else {
        rawIJLatex = `FEM_{${ij}}${sup0} = \\int_{${aStr}}^{${bStr}} \\frac{m(L-x)(3x-L)}{L^2}\\,dx = \\frac{(${mValStr})[4L(x^2/2) - x^3 - L^2 x]_{${aStr}}^{${bStr}}}{(${lStr})^2} = ${fmtRes(rawIJ)}\\;\\text{${mUnit}}`;
        rawJILatex = `FEM_{${ji}}${sup0} = \\int_{${aStr}}^{${bStr}} \\frac{m\\,x(2L-3x)}{L^2}\\,dx = \\frac{(${mValStr})[L x^2 - x^3]_{${aStr}}^{${bStr}}}{(${lStr})^2} = ${fmtRes(rawJI)}\\;\\text{${mUnit}}`;
        rawShearLatex = `V_{${m.startNodeId}}${sup0} = -\\int_{${aStr}}^{${bStr}} \\frac{6 m x(L-x)}{L^3}\\,dx = ${fmtRes(rawVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}${sup0} = +\\int_{${aStr}}^{${bStr}} \\frac{6 m x(L-x)}{L^3}\\,dx = ${fmtRes(rawVj)}\\;\\text{${fUnit}}`;
      }
    }

    loadSteps.push({
      loadId: load.id,
      label,
      projectionLatex,
      rawIJLatex,
      rawJILatex,
      rawShearLatex,
      rawIJ,
      rawJI,
      rawVi,
      rawVj,
      rawNi,
      rawNj,
    });
  });

  const rawAll = computeRawFixedEndForces(loads, L, cos, sin);
  const rawSumNi = cleanZero(rawAll[0], 1e-8);
  const rawSumVi = cleanZero(rawAll[1], 1e-8);
  const rawSumIJ = cleanZero(-rawAll[2], 1e-8);
  const rawSumNj = cleanZero(rawAll[3], 1e-8);
  const rawSumVj = cleanZero(rawAll[4], 1e-8);
  const rawSumJI = cleanZero(-rawAll[5], 1e-8);

  let rawSumIJLatex: string | undefined;
  let rawSumJILatex: string | undefined;
  let rawSumShearLatex: string | undefined;

  if (loadSteps.length > 1) {
    const symIJ = loadSteps.map((_, idx) => `FEM_{${ij}}^{0,(${idx + 1})}`).join(' + ');
    const numIJ = loadSteps.map((s) => fmtParen(s.rawIJ)).join(' + ');
    rawSumIJLatex = `FEM_{${ij}}^0 = ${symIJ} = ${numIJ} = ${fmtRes(rawSumIJ)}\\;\\text{${mUnit}}`;

    const symJI = loadSteps.map((_, idx) => `FEM_{${ji}}^{0,(${idx + 1})}`).join(' + ');
    const numJI = loadSteps.map((s) => fmtParen(s.rawJI)).join(' + ');
    rawSumJILatex = `FEM_{${ji}}^0 = ${symJI} = ${numJI} = ${fmtRes(rawSumJI)}\\;\\text{${mUnit}}`;

    const numVi = loadSteps.map((s) => fmtParen(s.rawVi)).join(' + ');
    const numVj = loadSteps.map((s) => fmtParen(s.rawVj)).join(' + ');
    rawSumShearLatex = `V_{${m.startNodeId}}^0 = ${numVi} = ${fmtRes(rawSumVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}^0 = ${numVj} = ${fmtRes(rawSumVj)}\\;\\text{${fUnit}}`;
  }

  // Compute exact final post-release FEM & shears
  // Note: m.femLocal already reflects m.releaseStart & m.releaseEnd (hingeStart, hingeEnd, slide_shear, slide_axial).
  // Any additional solver-level pin-node condensation (condStart, condEnd) is layered on top.
  let finalNi = cleanZero(m.femLocal[0], 1e-8);
  let finalVi = cleanZero(m.femLocal[1], 1e-8);
  let finalFemIJ = cleanZero(-m.femLocal[2], 1e-8);
  let finalNj = cleanZero(m.femLocal[3], 1e-8);
  let finalVj = cleanZero(m.femLocal[4], 1e-8);
  let finalFemJI = cleanZero(-m.femLocal[5], 1e-8);

  if (condStart && condEnd) {
    const dMij = m0Start - finalFemIJ;
    const dMji = m0End - finalFemJI;
    finalFemIJ = m0Start;
    finalFemJI = m0End;
    const dVj = (dMij + dMji) / L;
    finalVj += dVj;
    finalVi -= dVj;
  } else if (condStart) {
    const skipCarry = Boolean(opts?.skipRigidPinCarryOver && m.isRigid);
    const dMij = m0Start - finalFemIJ;
    const cof = m.hingeEnd || skipCarry ? 0 : baseFlexParams.cofIJ;
    const dMji = cof * dMij;
    finalFemIJ = m0Start;
    finalFemJI = m.hingeEnd ? 0 : finalFemJI + dMji;
    const dVj = (dMij + dMji) / L;
    finalVj += dVj;
    finalVi -= dVj;
  } else if (condEnd) {
    const skipCarry = Boolean(opts?.skipRigidPinCarryOver && m.isRigid);
    const dMji = m0End - finalFemJI;
    const cof = m.hingeStart || skipCarry ? 0 : baseFlexParams.cofJI;
    const dMij = cof * dMji;
    finalFemIJ = m.hingeStart ? 0 : finalFemIJ + dMij;
    finalFemJI = m0End;
    const dVj = (dMij + dMji) / L;
    finalVj += dVj;
    finalVi -= dVj;
  }

  finalFemIJ = cleanZero(finalFemIJ, 1e-8);
  finalFemJI = cleanZero(finalFemJI, 1e-8);
  finalVi = cleanZero(finalVi, 1e-8);
  finalVj = cleanZero(finalVj, 1e-8);
  finalNi = cleanZero(finalNi, 1e-8);
  finalNj = cleanZero(finalNj, 1e-8);

  const hasBoundaryRelease =
    isShearReleased || effHingeStart || effHingeEnd || flexParams.hasSemiRigid;
  const hasNonTrivialEffect =
    loads.length > 0 || Math.abs(m0Start) > 1e-8 || Math.abs(m0End) > 1e-8;
  const releaseModified = !m.isAxial && hasBoundaryRelease && hasNonTrivialEffect;

  let releaseReason: string | undefined;
  let modIJLatex: string | undefined;
  let modJILatex: string | undefined;
  let modShearLatex: string | undefined;

  if (releaseModified) {
    const lStr = fmtNum(L, 3);
    if (isShearReleased) {
      if (!effHingeStart && !effHingeEnd) {
        if (isStartShearRel && !isEndShearRel) {
          releaseReason = `${m.startNodeId} 端剪力滑接釋放（令 V*_${m.startNodeId} = 0，釋放剪力 V⁰_${m.startNodeId} 產生兩端彎矩修正）`;
          modIJLatex = `FEM_{${ij}}^* = FEM_{${ij}}^0 + \\frac{L}{2}\\,V_{${m.startNodeId}}^0 = ${fmtParen(rawSumIJ)} + \\frac{${lStr}}{2}${fmtParen(rawSumVi)} = ${fmtRes(finalFemIJ)}\\;\\text{${mUnit}}`;
          modJILatex = `FEM_{${ji}}^* = FEM_{${ji}}^0 + \\frac{L}{2}\\,V_{${m.startNodeId}}^0 = ${fmtParen(rawSumJI)} + \\frac{${lStr}}{2}${fmtParen(rawSumVi)} = ${fmtRes(finalFemJI)}\\;\\text{${mUnit}}`;
          modShearLatex = `V_{${m.startNodeId}}^* = 0,\\quad V_{${m.endNodeId}}^* = V_{${m.startNodeId}}^0 + V_{${m.endNodeId}}^0 = ${fmtParen(rawSumVi)} + ${fmtParen(rawSumVj)} = ${fmtRes(finalVj)}\\;\\text{${fUnit}}`;
        } else if (!isStartShearRel && isEndShearRel) {
          releaseReason = `${m.endNodeId} 端剪力滑接釋放（令 V*_${m.endNodeId} = 0，釋放剪力 V⁰_${m.endNodeId} 產生兩端彎矩修正）`;
          modIJLatex = `FEM_{${ij}}^* = FEM_{${ij}}^0 - \\frac{L}{2}\\,V_{${m.endNodeId}}^0 = ${fmtParen(rawSumIJ)} - \\frac{${lStr}}{2}${fmtParen(rawSumVj)} = ${fmtRes(finalFemIJ)}\\;\\text{${mUnit}}`;
          modJILatex = `FEM_{${ji}}^* = FEM_{${ji}}^0 - \\frac{L}{2}\\,V_{${m.endNodeId}}^0 = ${fmtParen(rawSumJI)} - \\frac{${lStr}}{2}${fmtParen(rawSumVj)} = ${fmtRes(finalFemJI)}\\;\\text{${mUnit}}`;
          modShearLatex = `V_{${m.startNodeId}}^* = V_{${m.startNodeId}}^0 + V_{${m.endNodeId}}^0 = ${fmtParen(rawSumVi)} + ${fmtParen(rawSumVj)} = ${fmtRes(finalVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}^* = 0`;
        } else {
          releaseReason = `兩端剪力滑接釋放`;
          modIJLatex = `FEM_{${ij}}^* = ${fmtRes(finalFemIJ)}\\;\\text{${mUnit}}`;
          modJILatex = `FEM_{${ji}}^* = ${fmtRes(finalFemJI)}\\;\\text{${mUnit}}`;
        }
      } else {
        releaseReason = `剪力滑接合併鉸端靜力凝縮修正`;
        modIJLatex = `FEM_{${ij}}^* = ${fmtRes(finalFemIJ)}\\;\\text{${mUnit}}`;
        modJILatex = `FEM_{${ji}}^* = ${fmtRes(finalFemJI)}\\;\\text{${mUnit}}`;
        modShearLatex = `V_{${m.startNodeId}}^* = ${fmtRes(finalVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}^* = ${fmtRes(finalVj)}\\;\\text{${fUnit}}`;
      }
    } else if (effHingeStart && effHingeEnd) {
      releaseReason = `兩端（${m.startNodeId}、${m.endNodeId}）皆為零彎矩鉸端，同時釋放兩端固端彎矩`;
      modIJLatex =
        Math.abs(m0Start) > 1e-8
          ? `FEM_{${ij}}^* = M_{${m.startNodeId},\\text{外}} = ${fmtRes(finalFemIJ)}\\;\\text{${mUnit}}`
          : `FEM_{${ij}}^* = 0\\;(\\text{${m.startNodeId} 端鉸接})`;
      modJILatex =
        Math.abs(m0End) > 1e-8
          ? `FEM_{${ji}}^* = M_{${m.endNodeId},\\text{外}} = ${fmtRes(finalFemJI)}\\;\\text{${mUnit}}`
          : `FEM_{${ji}}^* = 0\\;(\\text{${m.endNodeId} 端鉸接})`;
      const dMsum = cleanZero((finalFemIJ - rawSumIJ) + (finalFemJI - rawSumJI), 1e-8);
      modShearLatex = `V_{${m.startNodeId}}^* = V_{${m.startNodeId}}^0 - \\frac{\\Delta M_{${ij}} + \\Delta M_{${ji}}}{L} = ${fmtParen(rawSumVi)} - \\frac{${fmtParen(dMsum)}}{${lStr}} = ${fmtRes(finalVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}^* = V_{${m.endNodeId}}^0 + \\frac{\\Delta M_{${ij}} + \\Delta M_{${ji}}}{L} = ${fmtRes(finalVj)}\\;\\text{${fUnit}}`;
    } else if (effHingeEnd) {
      const kindStr = condEnd && !m.hingeEnd ? '支承鉸端凝縮' : '桿端內鉸接';
      if (opts?.skipRigidPinCarryOver && m.isRigid && condEnd && !m.hingeEnd) {
        releaseReason = `${m.endNodeId} 端為剛性桿（EI = ∞）外端鉸支承（FEM*_${ji} = 0，由 ${m.startNodeId} 節點總分配直接平衡）`;
        modIJLatex = `FEM_{${ij}}^* = FEM_{${ij}}^0 = ${fmtRes(finalFemIJ)}\\;\\text{${mUnit}}`;
        modJILatex = `FEM_{${ji}}^* = 0\\;(\\text{${m.endNodeId} 端鉸支})`;
      } else if (Math.abs(m0End) > 1e-8) {
        releaseReason = `${m.endNodeId} 端${kindStr}（含外加節點力偶 M_${m.endNodeId} = ${fmtRes(m0End)} ${mUnit}，以 COF = +1/2 傳遞至 ${m.startNodeId} 端）`;
        modIJLatex = `FEM_{${ij}}^* = FEM_{${ij}}^0 + \\frac{1}{2}\\left(M_{${m.endNodeId},\\text{外}} - FEM_{${ji}}^0\\right) = ${fmtParen(rawSumIJ)} + \\frac{1}{2}\\left[${fmtParen(m0End)} - ${fmtParen(rawSumJI)}\\right] = ${fmtRes(finalFemIJ)}\\;\\text{${mUnit}}`;
        modJILatex = `FEM_{${ji}}^* = M_{${m.endNodeId},\\text{外}} = ${fmtRes(finalFemJI)}\\;\\text{${mUnit}}`;
      } else {
        releaseReason = `${m.endNodeId} 端${kindStr}（釋放 -FEM⁰_${ji}，並以傳遞係數 COF = +1/2 傳遞至固接端 ${m.startNodeId}）`;
        modIJLatex = `FEM_{${ij}}^* = FEM_{${ij}}^0 - \\frac{1}{2}\\,FEM_{${ji}}^0 = ${fmtParen(rawSumIJ)} - \\frac{1}{2}${fmtParen(rawSumJI)} = ${fmtRes(finalFemIJ)}\\;\\text{${mUnit}}`;
        modJILatex = `FEM_{${ji}}^* = 0\\;(\\text{${m.endNodeId} 端鉸接 } M_{${ji}} = 0)`;
      }
      const dMsum = cleanZero((finalFemIJ - rawSumIJ) + (finalFemJI - rawSumJI), 1e-8);
      modShearLatex = `V_{${m.startNodeId}}^* = V_{${m.startNodeId}}^0 - \\frac{\\Delta M_{${ij}} + \\Delta M_{${ji}}}{L} = ${fmtParen(rawSumVi)} - \\frac{${fmtParen(dMsum)}}{${lStr}} = ${fmtRes(finalVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}^* = V_{${m.endNodeId}}^0 + \\frac{\\Delta M_{${ij}} + \\Delta M_{${ji}}}{L} = ${fmtRes(finalVj)}\\;\\text{${fUnit}}`;
    } else if (effHingeStart) {
      const kindStr = condStart && !m.hingeStart ? '支承鉸端凝縮' : '桿端內鉸接';
      if (opts?.skipRigidPinCarryOver && m.isRigid && condStart && !m.hingeStart) {
        releaseReason = `${m.startNodeId} 端為剛性桿（EI = ∞）外端鉸支承（FEM*_${ij} = 0，由 ${m.endNodeId} 節點總分配直接平衡）`;
        modIJLatex = `FEM_{${ij}}^* = 0\\;(\\text{${m.startNodeId} 端鉸支})`;
        modJILatex = `FEM_{${ji}}^* = FEM_{${ji}}^0 = ${fmtRes(finalFemJI)}\\;\\text{${mUnit}}`;
      } else if (Math.abs(m0Start) > 1e-8) {
        releaseReason = `${m.startNodeId} 端${kindStr}（含外加節點力偶 M_${m.startNodeId} = ${fmtRes(m0Start)} ${mUnit}，以 COF = +1/2 傳遞至 ${m.endNodeId} 端）`;
        modIJLatex = `FEM_{${ij}}^* = M_{${m.startNodeId},\\text{外}} = ${fmtRes(finalFemIJ)}\\;\\text{${mUnit}}`;
        modJILatex = `FEM_{${ji}}^* = FEM_{${ji}}^0 + \\frac{1}{2}\\left(M_{${m.startNodeId},\\text{外}} - FEM_{${ij}}^0\\right) = ${fmtParen(rawSumJI)} + \\frac{1}{2}\\left[${fmtParen(m0Start)} - ${fmtParen(rawSumIJ)}\\right] = ${fmtRes(finalFemJI)}\\;\\text{${mUnit}}`;
      } else {
        releaseReason = `${m.startNodeId} 端${kindStr}（釋放 -FEM⁰_${ij}，並以傳遞係數 COF = +1/2 傳遞至固接端 ${m.endNodeId}）`;
        modIJLatex = `FEM_{${ij}}^* = 0\\;(\\text{${m.startNodeId} 端鉸接 } M_{${ij}} = 0)`;
        modJILatex = `FEM_{${ji}}^* = FEM_{${ji}}^0 - \\frac{1}{2}\\,FEM_{${ij}}^0 = ${fmtParen(rawSumJI)} - \\frac{1}{2}${fmtParen(rawSumIJ)} = ${fmtRes(finalFemJI)}\\;\\text{${mUnit}}`;
      }
      const dMsum = cleanZero((finalFemIJ - rawSumIJ) + (finalFemJI - rawSumJI), 1e-8);
      modShearLatex = `V_{${m.startNodeId}}^* = V_{${m.startNodeId}}^0 - \\frac{\\Delta M_{${ij}} + \\Delta M_{${ji}}}{L} = ${fmtParen(rawSumVi)} - \\frac{${fmtParen(dMsum)}}{${lStr}} = ${fmtRes(finalVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}^* = V_{${m.endNodeId}}^0 + \\frac{\\Delta M_{${ij}} + \\Delta M_{${ji}}}{L} = ${fmtRes(finalVj)}\\;\\text{${fUnit}}`;
    } else if (flexParams.hasSemiRigid) {
      const pi = flexParams.pStart;
      const pj = flexParams.pEnd;
      const piStr = fmtNum(pi, 4);
      const pjStr = fmtNum(pj, 4);
      const denomStr = fmtNum(4 - pi * pj, 4);
      releaseReason = `半剛接旋轉彈簧修正（固接率 p_${m.startNodeId} = ${fmtNum(pi, 3)}，p_${m.endNodeId} = ${fmtNum(pj, 3)}，係數分母 D = 4 - pᵢpⱼ = ${denomStr}）`;
      modIJLatex = `FEM_{${ij}}^* = \\frac{p_i}{4 - p_i p_j}\\Big[(4 - p_j)FEM_{${ij}}^0 - 2(1 - p_j)FEM_{${ji}}^0\\Big] = \\frac{${piStr}}{${denomStr}}\\Big[(${fmtNum(4 - pj, 4)})${fmtParen(rawSumIJ)} - 2(${fmtNum(1 - pj, 4)})${fmtParen(rawSumJI)}\\Big] = ${fmtRes(finalFemIJ)}\\;\\text{${mUnit}}`;
      modJILatex = `FEM_{${ji}}^* = \\frac{p_j}{4 - p_i p_j}\\Big[-2(1 - p_i)FEM_{${ij}}^0 + (4 - p_i)FEM_{${ji}}^0\\Big] = \\frac{${pjStr}}{${denomStr}}\\Big[-2(${fmtNum(1 - pi, 4)})${fmtParen(rawSumIJ)} + (${fmtNum(4 - pi, 4)})${fmtParen(rawSumJI)}\\Big] = ${fmtRes(finalFemJI)}\\;\\text{${mUnit}}`;
      const dMsum = cleanZero((finalFemIJ - rawSumIJ) + (finalFemJI - rawSumJI), 1e-8);
      modShearLatex = `V_{${m.startNodeId}}^* = V_{${m.startNodeId}}^0 - \\frac{\\Delta M_{${ij}} + \\Delta M_{${ji}}}{L} = ${fmtParen(rawSumVi)} - \\frac{${fmtParen(dMsum)}}{${lStr}} = ${fmtRes(finalVi)}\\;\\text{${fUnit}},\\quad V_{${m.endNodeId}}^* = V_{${m.endNodeId}}^0 + \\frac{\\Delta M_{${ij}} + \\Delta M_{${ji}}}{L} = ${fmtRes(finalVj)}\\;\\text{${fUnit}}`;
    }
  }

  return {
    memberId: m.memberId,
    startNodeId: m.startNodeId,
    endNodeId: m.endNodeId,
    length: L,
    cos,
    sin,
    isInclined,
    isAxial: m.isAxial,
    isRigid: m.isRigid,
    hasLoads: loads.length > 0,
    boundaryLabel,
    loadSteps,
    rawSumIJ,
    rawSumJI,
    rawSumVi,
    rawSumVj,
    rawSumNi,
    rawSumNj,
    rawSumIJLatex,
    rawSumJILatex,
    rawSumShearLatex,
    releaseModified,
    releaseReason,
    modIJLatex,
    modJILatex,
    modShearLatex,
    finalFemIJ,
    finalFemJI,
    finalVi,
    finalVj,
    finalNi,
    finalNj,
  };
}
