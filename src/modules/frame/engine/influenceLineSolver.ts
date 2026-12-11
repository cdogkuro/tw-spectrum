import { solveFrameDSM, getEffectiveInternalJoint, getSupportRestraints } from './femEngine';
import { cleanZero, evalPoly, fmtNum } from './matrixMath';
import type {
  FrameAnalysisResult,
  FrameModel,
  MemberLoad,
  PolySegment,
} from '../types/frame';

export type InfluenceTargetKind =
  | 'reaction_ry'
  | 'reaction_rx'
  | 'reaction_mz'
  | 'member_shear'
  | 'member_moment'
  | 'member_axial'
  | 'node_uy';

export interface InfluenceTarget {
  kind: InfluenceTargetKind;
  /** Target nodeId (for reactions / node_uy) or memberId (for shear / moment / axial) */
  targetId: string;
  /** Section position ratio 0..1 along member (only used for member_shear / member_moment) */
  sectionRatio?: number;
}

export interface InfluencePathSpan {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  xLeft: number;
  xRight: number;
  length: number;
  /** True if startNode.x > endNode.x */
  reversed: boolean;
}

export interface InfluencePathNode {
  nodeId: string;
  x: number;
  y: number;
  label: string;
}

export interface InfluenceLoadPath {
  id: string;
  label: string;
  mode: 'continuous_beam' | 'truss_nodes';
  elevationY: number;
  xMin: number;
  xMax: number;
  totalLength: number;
  spans: InfluencePathSpan[];
  nodes: InfluencePathNode[];
}

export interface InfluencePoint {
  /** Global coordinate along moving load path (m) */
  x: number;
  /** Influence line ordinate η(x) */
  eta: number;
  /** Positive part max(eta, 0) for Recharts positive area fill */
  etaPos: number;
  /** Negative part min(eta, 0) for Recharts negative area fill */
  etaNeg: number;
  /** Optional tag (e.g. '節點 A', '斷面 x₀⁻', '斷面 x₀⁺') */
  tag?: string;
  /** Discontinuity side indicator at section x0 */
  side?: 'left' | 'right';
}

export interface InfluenceControlPoint {
  x: number;
  eta: number;
  label: string;
  note: string;
}

export interface InfluenceLineResult {
  path: InfluenceLoadPath;
  target: InfluenceTarget;
  targetTitle: string;
  targetSymbolLatex: string;
  ordinateUnit: string;
  areaUnit: string;
  responseUnit: string;
  isStaticallyDeterminate: boolean;
  points: InfluencePoint[];
  controlPoints: InfluenceControlPoint[];
  zeroCrossings: number[];
  maxPositive: { x: number; eta: number };
  maxNegative: { x: number; eta: number };
  positiveArea: number;
  negativeArea: number;
  netArea: number;
  /** Exact global x of target section (for member_shear / member_moment on this path) */
  sectionGlobalX?: number;
  mullerBreslauTitle: string;
  mullerBreslauSteps: string[];
  mullerBreslauLatex: string;
}

export interface TruckAxleInput {
  id: string;
  /** Axle load magnitude (> 0, kN or tf) */
  load: number;
  /** Distance from the previous axle (m); 0 for the lead axle */
  spacingFromPrev: number;
}

export interface TruckPreset {
  id: string;
  name: string;
  subtitle: string;
  axles: Array<{ load: number; spacingFromPrev: number }>;
}

export const TRUCK_PRESETS: TruckPreset[] = [
  {
    id: 'hs20-44',
    name: 'HS20-44 標準三軸卡車',
    subtitle: '35.6 / 142.4 / 142.4 kN，軸距 4.27 m / 4.27 m',
    axles: [
      { load: 35.6, spacingFromPrev: 0 },
      { load: 142.4, spacingFromPrev: 4.27 },
      { load: 142.4, spacingFromPrev: 4.27 },
    ],
  },
  {
    id: 'h20-2axle',
    name: 'H20 標準雙軸貨車',
    subtitle: '35.6 / 142.4 kN，軸距 4.27 m',
    axles: [
      { load: 35.6, spacingFromPrev: 0 },
      { load: 142.4, spacingFromPrev: 4.27 },
    ],
  },
  {
    id: 'exam-3axle',
    name: '結構學考試三軸輪載重',
    subtitle: '40 / 80 / 60 kN，軸距 3.0 m / 4.0 m',
    axles: [
      { load: 40, spacingFromPrev: 0 },
      { load: 80, spacingFromPrev: 3 },
      { load: 60, spacingFromPrev: 4 },
    ],
  },
  {
    id: 'single-point',
    name: '單一移動集中力',
    subtitle: '100 kN 單軸集中載重',
    axles: [{ load: 100, spacingFromPrev: 0 }],
  },
];

export interface TruckWheelEval {
  axleIndex: number;
  label: string;
  load: number;
  x: number;
  onSpan: boolean;
  eta: number;
  contribution: number;
}

export interface TruckPositionEval {
  /** Position of lead (rightmost when forward, leftmost when reversed) axle */
  leadX: number;
  reversed: boolean;
  totalResponse: number;
  wheels: TruckWheelEval[];
}

export interface MovingLoadEnvelopeResult {
  udlLoad: number;
  udlMaxPos: number;
  udlMaxNeg: number;
  udlFullSpan: number;
  truckMaxPos: TruckPositionEval;
  truckMaxNeg: TruckPositionEval;
  /** Combined UDL + Truck worst positive & negative */
  combinedMaxPos: number;
  combinedMaxNeg: number;
  /** Total wheelbase length of the truck */
  wheelbase: number;
}

function evalPiecewisePoly(segments: PolySegment[], x: number): number {
  if (segments.length === 0) return 0;
  for (const seg of segments) {
    if (x >= seg.x0 && x <= seg.x1) {
      return evalPoly(seg.coeffs, x);
    }
  }
  for (const seg of segments) {
    if (x >= seg.x0 - 1e-9 && x <= seg.x1 + 1e-9) {
      return evalPoly(seg.coeffs, x);
    }
  }
  if (x < segments[0].x0) return evalPoly(segments[0].coeffs, segments[0].x0);
  const last = segments[segments.length - 1];
  return evalPoly(last.coeffs, last.x1);
}

/**
 * Automatically detect valid moving-load paths (bridge decks, horizontal beams, or truss chords)
 * from the solved structural model.
 */
export function detectInfluencePaths(result: FrameAnalysisResult): InfluenceLoadPath[] {
  const paths: InfluenceLoadPath[] = [];
  const nodeMap = new Map(result.nodes.map((n) => [n.nodeId, n]));
  const modelNodeMap = new Map(result.model.nodes.map((n) => [n.id, n]));
  const activeMembers = result.members.filter((m) => !m.isSlack);

  const describeNode = (nodeId: string): string => {
    const mn = modelNodeMap.get(nodeId);
    if (!mn) return `節點 ${nodeId}`;
    const joint = getEffectiveInternalJoint(mn);
    if (joint === 'hinge' && mn.support === 'free') return `內鉸 ${nodeId}`;
    if (mn.support === 'pin') return `鉸支 ${nodeId}`;
    if (mn.support === 'roller_x' || mn.support === 'roller_y') return `滾支 ${nodeId}`;
    if (mn.support === 'fixed' || mn.support === 'fixed_y') return `固端 ${nodeId}`;
    return `節點 ${nodeId}`;
  };

  if (result.truss.applicable) {
    // Group truss nodes by elevation y to detect lower / upper bridge deck chords
    const byY = new Map<string, Array<{ nodeId: string; x: number; y: number }>>();
    for (const n of result.nodes) {
      const key = n.y.toFixed(3);
      const arr = byY.get(key) ?? [];
      arr.push({ nodeId: n.nodeId, x: n.x, y: n.y });
      byY.set(key, arr);
    }
    const levels = Array.from(byY.entries())
      .filter(([, arr]) => arr.length >= 2)
      .sort((a, b) => Number(a[0]) - Number(b[0]));

    levels.forEach(([yStr, arr], idx) => {
      const sorted = [...arr].sort((a, b) => a.x - b.x);
      const xMin = sorted[0].x;
      const xMax = sorted[sorted.length - 1].x;
      if (xMax - xMin <= 1e-6) return;

      const labelPrefix =
        levels.length === 2
          ? idx === 0
            ? '下弦橋面節點路徑'
            : '上弦橋面節點路徑'
          : `桁架節點路徑`;

      paths.push({
        id: `truss-y-${yStr}`,
        label: `${labelPrefix}（y = ${fmtNum(Number(yStr), 2)} m，${sorted.length} 節點）`,
        mode: 'truss_nodes',
        elevationY: Number(yStr),
        xMin,
        xMax,
        totalLength: xMax - xMin,
        spans: [],
        nodes: sorted.map((n) => ({
          nodeId: n.nodeId,
          x: n.x,
          y: n.y,
          label: describeNode(n.nodeId),
        })),
      });
    });
  } else {
    // Group horizontal flexural members by elevation y
    const horizByY = new Map<string, InfluencePathSpan[]>();
    for (const m of activeMembers) {
      if (m.isAxial) continue;
      const ni = nodeMap.get(m.startNodeId);
      const nj = nodeMap.get(m.endNodeId);
      if (!ni || !nj) continue;
      if (Math.abs(nj.y - ni.y) > 1e-3 * Math.max(1, m.length)) continue;
      const yKey = ((ni.y + nj.y) / 2).toFixed(3);
      const reversed = ni.x > nj.x;
      const span: InfluencePathSpan = {
        memberId: m.memberId,
        startNodeId: m.startNodeId,
        endNodeId: m.endNodeId,
        xLeft: Math.min(ni.x, nj.x),
        xRight: Math.max(ni.x, nj.x),
        length: m.length,
        reversed,
      };
      const arr = horizByY.get(yKey) ?? [];
      arr.push(span);
      horizByY.set(yKey, arr);
    }

    // Sort highest elevation first for portal frames (roof beam first!), or ascending for single-level beams
    const levels = Array.from(horizByY.entries()).sort((a, b) => Number(b[0]) - Number(a[0]));
    for (const [yStr, spansRaw] of levels) {
      const spans = [...spansRaw].sort((a, b) => a.xLeft - b.xLeft);
      const xMin = Math.min(...spans.map((s) => s.xLeft));
      const xMax = Math.max(...spans.map((s) => s.xRight));
      if (xMax - xMin <= 1e-6) continue;

      const nodeIds = new Set<string>();
      for (const s of spans) {
        nodeIds.add(s.startNodeId);
        nodeIds.add(s.endNodeId);
      }
      const nodes: InfluencePathNode[] = Array.from(nodeIds)
        .map((id) => {
          const n = nodeMap.get(id)!;
          return { nodeId: id, x: n.x, y: n.y, label: describeNode(id) };
        })
        .sort((a, b) => a.x - b.x);

      paths.push({
        id: `beam-y-${yStr}`,
        label:
          levels.length === 1
            ? `水平主梁路徑（${spans.map((s) => s.memberId).join(' → ')}，總長 ${fmtNum(xMax - xMin, 2)} m）`
            : `高程 y = ${fmtNum(Number(yStr), 2)} m 梁道（${spans.map((s) => s.memberId).join(' → ')}）`,
        mode: 'continuous_beam',
        elevationY: Number(yStr),
        xMin,
        xMax,
        totalLength: xMax - xMin,
        spans,
        nodes,
      });
    }
  }

  // Fallback for sloped single beams / arches without horizontal decks
  if (paths.length === 0) {
    const nonVert = activeMembers.filter((m) => {
      const ni = nodeMap.get(m.startNodeId);
      const nj = nodeMap.get(m.endNodeId);
      return ni && nj && Math.abs(nj.x - ni.x) > 1e-3;
    });
    if (nonVert.length > 0) {
      const spans: InfluencePathSpan[] = nonVert
        .map((m) => {
          const ni = nodeMap.get(m.startNodeId)!;
          const nj = nodeMap.get(m.endNodeId)!;
          return {
            memberId: m.memberId,
            startNodeId: m.startNodeId,
            endNodeId: m.endNodeId,
            xLeft: Math.min(ni.x, nj.x),
            xRight: Math.max(ni.x, nj.x),
            length: m.length,
            reversed: ni.x > nj.x,
          };
        })
        .sort((a, b) => a.xLeft - b.xLeft);
      const xMin = Math.min(...spans.map((s) => s.xLeft));
      const xMax = Math.max(...spans.map((s) => s.xRight));
      const nodeIds = new Set<string>();
      for (const s of spans) {
        nodeIds.add(s.startNodeId);
        nodeIds.add(s.endNodeId);
      }
      paths.push({
        id: 'fallback-path',
        label: `結構水平投影路徑（x = ${fmtNum(xMin, 2)} ~ ${fmtNum(xMax, 2)} m）`,
        mode: 'continuous_beam',
        elevationY: 0,
        xMin,
        xMax,
        totalLength: xMax - xMin,
        spans,
        nodes: Array.from(nodeIds)
          .map((id) => {
            const n = nodeMap.get(id)!;
            return { nodeId: id, x: n.x, y: n.y, label: describeNode(id) };
          })
          .sort((a, b) => a.x - b.x),
      });
    }
  }

  return paths;
}

export interface InfluenceTargetOption {
  kind: InfluenceTargetKind;
  targetId: string;
  label: string;
  group: '支承反力' | '斷面內力（剪力／彎矩）' | '桿件軸力' | '節點撓度';
}

export function getAvailableInfluenceTargets(
  result: FrameAnalysisResult
): InfluenceTargetOption[] {
  const options: InfluenceTargetOption[] = [];

  // 1. Support reactions
  for (const mn of result.model.nodes) {
    const [rX, rY, rM] = getSupportRestraints(mn.support);
    if (rY || (mn.springKy ?? 0) > 0) {
      options.push({
        kind: 'reaction_ry',
        targetId: mn.id,
        label: `支承 ${mn.id} 垂直反力 Ry`,
        group: '支承反力',
      });
    }
    if (rX || (mn.springKx ?? 0) > 0) {
      options.push({
        kind: 'reaction_rx',
        targetId: mn.id,
        label: `支承 ${mn.id} 水平反力 Rx`,
        group: '支承反力',
      });
    }
    if (rM || (mn.springKtheta ?? 0) > 0) {
      options.push({
        kind: 'reaction_mz',
        targetId: mn.id,
        label: `支承 ${mn.id} 反力彎矩 Mz`,
        group: '支承反力',
      });
    }
  }

  const activeMembers = result.members.filter((m) => !m.isSlack);

  // 2. Flexural member shear & moment (non-truss)
  if (!result.truss.applicable) {
    for (const m of activeMembers) {
      if (m.isAxial) continue;
      options.push({
        kind: 'member_shear',
        targetId: m.memberId,
        label: `桿件 ${m.memberId} 斷面剪力 V`,
        group: '斷面內力（剪力／彎矩）',
      });
      options.push({
        kind: 'member_moment',
        targetId: m.memberId,
        label: `桿件 ${m.memberId} 斷面彎矩 M`,
        group: '斷面內力（剪力／彎矩）',
      });
    }
  }

  // 3. Axial force (truss members, columns, or tension-only bars)
  for (const m of activeMembers) {
    if (result.truss.applicable || m.isAxial || Math.abs(m.sin) > 0.25) {
      options.push({
        kind: 'member_axial',
        targetId: m.memberId,
        label: `桿件 ${m.memberId} 軸力 N (${m.startNodeId}→${m.endNodeId})`,
        group: '桿件軸力',
      });
    }
  }

  // 4. Vertical deflection at unrestrained nodes
  for (const mn of result.model.nodes) {
    const [, rY] = getSupportRestraints(mn.support);
    if (!rY) {
      options.push({
        kind: 'node_uy',
        targetId: mn.id,
        label: `節點 ${mn.id} 豎向撓度 uy`,
        group: '節點撓度',
      });
    }
  }

  return options;
}

export function getDefaultInfluenceTarget(result: FrameAnalysisResult): InfluenceTarget {
  const opts = getAvailableInfluenceTargets(result);
  if (result.truss.applicable) {
    // Prefer an interior truss chord or diagonal axial force, or first vertical support reaction
    const chordOrDiag = opts.find((o) => o.kind === 'member_axial');
    if (chordOrDiag) return { kind: chordOrDiag.kind, targetId: chordOrDiag.targetId };
  }
  const firstRy = opts.find((o) => o.kind === 'reaction_ry');
  if (firstRy) return { kind: firstRy.kind, targetId: firstRy.targetId };
  const firstMom = opts.find((o) => o.kind === 'member_moment');
  if (firstMom) return { kind: firstMom.kind, targetId: firstMom.targetId, sectionRatio: 0.5 };
  if (opts.length > 0) return { kind: opts[0].kind, targetId: opts[0].targetId, sectionRatio: 0.5 };
  return { kind: 'reaction_ry', targetId: result.nodes[0]?.nodeId ?? 'A' };
}

function extractTargetResponse(
  fem: ReturnType<typeof solveFrameDSM>,
  target: InfluenceTarget
): number {
  if (target.kind === 'reaction_ry') {
    return cleanZero(fem.nodes.find((n) => n.nodeId === target.targetId)?.ry ?? 0, 1e-8);
  }
  if (target.kind === 'reaction_rx') {
    return cleanZero(fem.nodes.find((n) => n.nodeId === target.targetId)?.rx ?? 0, 1e-8);
  }
  if (target.kind === 'reaction_mz') {
    // Convert internal CCW+ reaction moment to CW+ display convention matching Module 03
    return cleanZero(-(fem.nodes.find((n) => n.nodeId === target.targetId)?.mz ?? 0), 1e-8);
  }
  if (target.kind === 'node_uy') {
    // Return mm per unit force (downward deflection negative in global uy)
    const uyM = fem.nodes.find((n) => n.nodeId === target.targetId)?.uy ?? 0;
    return cleanZero(uyM * 1000, 1e-9);
  }
  const mr = fem.members.find((m) => m.memberId === target.targetId);
  if (!mr) return 0;
  if (target.kind === 'member_axial') {
    return cleanZero(-mr.endForcesLocal[0], 1e-8);
  }
  const ratio = Math.max(0, Math.min(1, target.sectionRatio ?? 0.5));
  const xLocal = ratio * mr.length;
  if (target.kind === 'member_shear') {
    return cleanZero(evalPiecewisePoly(mr.shearPoly, xLocal), 1e-8);
  }
  if (target.kind === 'member_moment') {
    return cleanZero(evalPiecewisePoly(mr.momentPoly, xLocal), 1e-8);
  }
  return 0;
}

function buildMullerBreslauExplanation(
  result: FrameAnalysisResult,
  target: InfluenceTarget,
  sectionXLocal: number | undefined,
  fUnit: string,
  mUnit: string
): { title: string; steps: string[]; latex: string } {
  const isDet = result.staticCheck.staticIndeterminacy <= 0;
  const shapeWord = isDet
    ? '剛體分段直線（靜定結構解除 1 束制後形成單自由度機構）'
    : '連續彈性彎曲曲線（靜不定結構解除 1 束制後仍維持彈性抵抗）';

  switch (target.kind) {
    case 'reaction_ry':
      return {
        title: `Müller-Breslau 原理：支承 ${target.targetId} 垂直反力影響線`,
        steps: [
          `移除支承 ${target.targetId} 之垂直位移束制，令節點 ${target.targetId} 沿反力正方向（向上 ↑）產生單位虛位移 δ = +1。`,
          `其餘支承束制維持不變，結構整體產生之豎向變形輪廓即為 R_{y,${target.targetId}} 的影響線形狀（本題為${shapeWord}）。`,
          `檢核性質：當單位載重 P = 1 直接作用於支承 ${target.targetId} 上方時，縱距必為 +1.000；作用於其他垂直支承正上方時，縱距必為 0。`,
        ],
        latex: `\\eta_{R_{y,${target.targetId}}}(x) = \\frac{\\delta_y(x)}{\\delta_{${target.targetId}} = 1}, \\qquad R_{y,${target.targetId}} = \\sum P_i\\,\\eta(x_i) + \\int w(x)\\,\\eta(x)\\,dx\\;(${fUnit})`,
      };
    case 'reaction_rx':
      return {
        title: `Müller-Breslau 原理：支承 ${target.targetId} 水平反力影響線`,
        steps: [
          `移除支承 ${target.targetId} 之水平位移束制，令節點 ${target.targetId} 沿水平反力正方向（向右 →）產生單位虛位移 δ_x = +1。`,
          `承載路徑上各點隨之產生的豎向位移曲線（向上為正）即代表單位豎向載重 P = 1 移動時引起之水平反力影響線。`,
        ],
        latex: `\\eta_{R_{x,${target.targetId}}}(x) = \\frac{\\delta_y(x)}{\\delta_{x,${target.targetId}} = 1}`,
      };
    case 'reaction_mz':
      return {
        title: `Müller-Breslau 原理：支承 ${target.targetId} 反力彎矩影響線`,
        steps: [
          `將固定支承 ${target.targetId} 改為鉸支承（解除轉動束制），並施加使反力彎矩正方向（順時針 ↻）作正功之單位虛轉角 θ = +1 rad。`,
          `由此引起的梁道豎向撓度曲線即為 M_{z,${target.targetId}} 的影響線（本題為${shapeWord}，單位為 m，代表 ${mUnit}/${fUnit}）。`,
        ],
        latex: `\\eta_{M_{z,${target.targetId}}}(x) = \\frac{\\delta_y(x)}{\\theta_{${target.targetId}} = 1}\\;(\\text{m})`,
      };
    case 'member_shear':
      return {
        title: `Müller-Breslau 原理：桿件 ${target.targetId}（x₀ = ${fmtNum(sectionXLocal ?? 0, 2)} m）斷面剪力影響線`,
        steps: [
          `於斷面 x₀ 處切開並置入「滑動剪力機構」（僅容許垂直相對錯動，兩側切線保持平行不可相對轉動）。`,
          `依正剪力方向對斷面兩側施加單位相對錯動 Δ_V = 1（左側向下、右側向上），即得剪力影響線（本題為${shapeWord}）。`,
          `關鍵特徵：單位載重由 x₀⁻ 跨越至 x₀⁺ 時，影響線於斷面 x₀ 處必出現精確大小為 1.000 的垂直跳躍（η(x₀⁺) − η(x₀⁻) = +1.000），且兩側斜率相等。`,
        ],
        latex: `\\eta_V(x_0^+) - \\eta_V(x_0^-) = +1.000, \\qquad V(x_0) = \\sum P_i\\,\\eta_V(x_i) + \\int w(x)\\,\\eta_V(x)\\,dx`,
      };
    case 'member_moment':
      return {
        title: `Müller-Breslau 原理：桿件 ${target.targetId}（x₀ = ${fmtNum(sectionXLocal ?? 0, 2)} m）斷面彎矩影響線`,
        steps: [
          `於斷面 x₀ 處插入一內部鉸接（解除抗彎能力，但保留剪力與軸力傳遞）。`,
          `對內鉸兩側施加對應正彎矩（下緣受拉）之單位相對轉角 θ_L + θ_R = 1 rad，使斷面 x₀ 向上頂起形成尖點。`,
          `所得豎向變形曲線即為 M(x₀) 之影響線（本題為${shapeWord}）；簡支跨距 L 中斷面距左端 a、右端 b 時，尖點縱距必為 ab/L。`,
        ],
        latex: `\\theta_L + \\theta_R = 1\\;\\text{rad}, \\qquad M(x_0) = \\sum P_i\\,\\eta_M(x_i) + \\int w(x)\\,\\eta_M(x)\\,dx\\;(${mUnit})`,
      };
    case 'member_axial':
      return {
        title: `Müller-Breslau 原理：桿件 ${target.targetId} 軸力影響線（拉+ / 壓−）`,
        steps: [
          `切斷桿件 ${target.targetId} 並於切口處施加使桿件受拉縮短（將兩端互相拉近）之單位相對軸向位移 Δ_N = 1。`,
          result.truss.applicable
            ? `橋梁桁架載重經縱梁與橫梁傳遞至橋面節點，故各節點間之影響線必呈嚴格直線變化；弦桿常用「截面法取力矩中心」求尖點，斜腹桿於所在節間跨越零點。`
            : `承載路徑上各點之豎向位移曲線即為桿件 ${target.targetId} 軸力影響線，正值代表受拉、負值代表受壓。`,
        ],
        latex: `N_{${target.targetId}} = \\sum P_i\\,\\eta_N(x_i) + \\int w(x)\\,\\eta_N(x)\\,dx\\;(${fUnit})`,
      };
    case 'node_uy':
      return {
        title: `Maxwell-Betti 互等定理：節點 ${target.targetId} 豎向撓度影響線`,
        steps: [
          `依 Maxwell-Betti 變位互等定理，單位載重 P = 1 在 x 處引起節點 ${target.targetId} 之豎向撓度 δ(${target.targetId}, x)，恆等於將 P = 1 固定於節點 ${target.targetId} 時在 x 處之彈性撓度 δ(x, ${target.targetId})。`,
          `因此本影響線即為「在節點 ${target.targetId} 施加單位向下力」之整梁彈性撓度曲線（向下位移以負值 mm/${fUnit} 表示）。`,
        ],
        latex: `\\eta_{u_{y,${target.targetId}}}(x) = \\delta_{${target.targetId}}(x) = \\delta_x(${target.targetId})\\;\\left(\\frac{\\text{mm}}{\\text{${fUnit}}}\\right)`,
      };
  }
}

/**
 * Compute exact Influence Line along the chosen moving load path for the specified response target.
 */
export function computeInfluenceLine(
  result: FrameAnalysisResult,
  path: InfluenceLoadPath,
  target: InfluenceTarget
): InfluenceLineResult {
  const model: FrameModel = result.model;
  const fUnit = model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const isDet = result.staticCheck.staticIndeterminacy <= 0;
  const slackSet = new Set(result.tensionOnlySummary?.slackMemberIds ?? []);
  const inactiveMemberIds = slackSet.size > 0 ? slackSet : undefined;

  const targetMember = result.members.find((m) => m.memberId === target.targetId);
  const sectionRatio = Math.max(0, Math.min(1, target.sectionRatio ?? 0.5));
  const sectionXLocal = targetMember ? sectionRatio * targetMember.length : undefined;

  // Determine exact global x of target section if target member lies on the active path
  let sectionGlobalX: number | undefined;
  const targetSpanOnPath = path.spans.find((s) => s.memberId === target.targetId);
  if (
    targetSpanOnPath &&
    (target.kind === 'member_shear' || target.kind === 'member_moment') &&
    sectionXLocal !== undefined
  ) {
    sectionGlobalX = targetSpanOnPath.reversed
      ? targetSpanOnPath.xRight - sectionXLocal
      : targetSpanOnPath.xLeft + sectionXLocal;
  }

  const rawPoints: InfluencePoint[] = [];
  const controlPoints: InfluenceControlPoint[] = [];

  if (path.mode === 'truss_nodes') {
    // Bridge truss panel-point loading: solve at each deck node, then linearly interpolate panel-to-panel
    const nodeEtas: Array<{ node: InfluencePathNode; eta: number }> = [];
    for (const pn of path.nodes) {
      const fem = solveFrameDSM(model, {
        overrideNodalLoads: [{ nodeId: pn.nodeId, fx: 0, fy: -1, mz: 0 }],
        overrideMemberLoads: [],
        inactiveMemberIds,
      });
      const eta = extractTargetResponse(fem, target);
      nodeEtas.push({ node: pn, eta });
      controlPoints.push({
        x: pn.x,
        eta,
        label: pn.label,
        note: `單位力作用於橋面節點 ${pn.nodeId}`,
      });
    }

    for (let i = 0; i < nodeEtas.length; i++) {
      const cur = nodeEtas[i];
      rawPoints.push({
        x: cur.node.x,
        eta: cur.eta,
        etaPos: Math.max(0, cur.eta),
        etaNeg: Math.min(0, cur.eta),
        tag: cur.node.label,
      });
      if (i < nodeEtas.length - 1) {
        const next = nodeEtas[i + 1];
        const subSteps = 8;
        for (let k = 1; k < subSteps; k++) {
          const t = k / subSteps;
          const x = cur.node.x + t * (next.node.x - cur.node.x);
          const eta = cleanZero(cur.eta + t * (next.eta - cur.eta), 1e-8);
          rawPoints.push({
            x,
            eta,
            etaPos: Math.max(0, eta),
            etaNeg: Math.min(0, eta),
          });
        }
      }
    }
  } else {
    // Continuous beam / frame deck path
    const samplesPerSpan = isDet ? 14 : 36;
    const nodeSampled = new Set<string>();

    const solveAtSpanPoint = (span: InfluencePathSpan, xGlobal: number): number => {
      const aLocal = span.reversed ? span.xRight - xGlobal : xGlobal - span.xLeft;
      const aClamped = Math.max(0, Math.min(span.length, aLocal));
      const unitLoad: MemberLoad = {
        id: 'il-unit',
        memberId: span.memberId,
        type: 'point',
        direction: 'global_y',
        w: 1,
        a: aClamped,
      };
      const fem = solveFrameDSM(model, {
        overrideNodalLoads: [],
        overrideMemberLoads: [unitLoad],
        inactiveMemberIds,
      });
      return extractTargetResponse(fem, target);
    };

    for (const span of path.spans) {
      const eps = Math.max(1e-7, span.length * 1e-6);
      const isSectionSpan =
        targetSpanOnPath?.memberId === span.memberId && sectionGlobalX !== undefined;

      // Build ordered sample coordinates within this span
      const sampleSpecs: Array<{
        plotX: number;
        evalX: number;
        tag?: string;
        side?: 'left' | 'right';
      }> = [];

      const leftNode = path.nodes.find((n) => Math.abs(n.x - span.xLeft) < 1e-5);
      const rightNode = path.nodes.find((n) => Math.abs(n.x - span.xRight) < 1e-5);
      const needsSideOffset = target.kind === 'member_shear';

      // Left boundary of span (keep tiny inset for shear so unit load lies unambiguously inside this span)
      sampleSpecs.push({
        plotX: span.xLeft,
        evalX: needsSideOffset ? span.xLeft + eps : span.xLeft,
        tag: leftNode?.label,
        side: 'right',
      });

      for (let k = 1; k < samplesPerSpan; k++) {
        const x = span.xLeft + (k / samplesPerSpan) * span.length;
        if (isSectionSpan && Math.abs(x - sectionGlobalX!) < span.length * 0.015) continue;
        sampleSpecs.push({ plotX: x, evalX: x });
      }

      if (isSectionSpan && sectionGlobalX !== undefined) {
        if (target.kind === 'member_shear') {
          if (sectionGlobalX > span.xLeft + eps * 2) {
            sampleSpecs.push({
              plotX: sectionGlobalX,
              evalX: Math.max(span.xLeft + eps, sectionGlobalX - eps),
              tag: '斷面 x₀⁻',
              side: 'left',
            });
          }
          if (sectionGlobalX < span.xRight - eps * 2) {
            sampleSpecs.push({
              plotX: sectionGlobalX,
              evalX: Math.min(span.xRight - eps, sectionGlobalX + eps),
              tag: '斷面 x₀⁺',
              side: 'right',
            });
          }
        } else if (target.kind === 'member_moment') {
          sampleSpecs.push({
            plotX: sectionGlobalX,
            evalX: Math.max(span.xLeft, Math.min(span.xRight, sectionGlobalX)),
            tag: '斷面 x₀',
          });
        }
      }

      sampleSpecs.push({
        plotX: span.xRight,
        evalX: needsSideOffset ? span.xRight - eps : span.xRight,
        tag: rightNode?.label,
        side: 'left',
      });

      sampleSpecs.sort((a, b) => {
        if (Math.abs(a.plotX - b.plotX) > 1e-9) return a.plotX - b.plotX;
        return a.evalX - b.evalX;
      });

      const spanPoints: InfluencePoint[] = [];
      for (const spec of sampleSpecs) {
        const eta = solveAtSpanPoint(span, spec.evalX);
        spanPoints.push({
          x: Number(spec.plotX.toFixed(6)),
          eta,
          etaPos: Math.max(0, eta),
          etaNeg: Math.min(0, eta),
          tag: spec.tag,
          side: spec.side,
        });

        // Capture control points at section & nodes
        if (spec.tag === '斷面 x₀⁻' || spec.tag === '斷面 x₀⁺' || spec.tag === '斷面 x₀') {
          controlPoints.push({
            x: spec.plotX,
            eta,
            label: spec.tag,
            note:
              spec.tag === '斷面 x₀⁻'
                ? '單位力位於斷面極左側'
                : spec.tag === '斷面 x₀⁺'
                  ? '單位力位於斷面極右側（跳躍 +1.000）'
                  : '單位力正位於斷面處（彎矩尖點）',
          });
        }
      }

      // For curved (indeterminate) influence lines, refine any smooth interior local extremum
      // via golden-section search so analytical peaks (e.g. L/√3) are exact to < 1e-6 m.
      if (!isDet && spanPoints.length >= 3) {
        const PHI = (Math.sqrt(5) - 1) / 2;
        const refineExtremum = (xLo: number, xHi: number, findMax: boolean) => {
          let a = xLo;
          let b = xHi;
          let c = b - PHI * (b - a);
          let d = a + PHI * (b - a);
          let fc = solveAtSpanPoint(span, c);
          let fd = solveAtSpanPoint(span, d);
          const tol = Math.max(1e-8, span.length * 1e-7);
          for (let iter = 0; iter < 32 && b - a > tol; iter++) {
            const pickLeft = findMax ? fc > fd : fc < fd;
            if (pickLeft) {
              b = d;
              d = c;
              fd = fc;
              c = b - PHI * (b - a);
              fc = solveAtSpanPoint(span, c);
            } else {
              a = c;
              c = d;
              fc = fd;
              d = a + PHI * (b - a);
              fd = solveAtSpanPoint(span, d);
            }
          }
          const xStar = 0.5 * (a + b);
          const etaStar = solveAtSpanPoint(span, xStar);
          return { x: xStar, eta: etaStar };
        };

        const refinedPts: InfluencePoint[] = [];
        for (let idx = 1; idx < spanPoints.length - 1; idx++) {
          const prev = spanPoints[idx - 1];
          const cur = spanPoints[idx];
          const next = spanPoints[idx + 1];
          if (cur.x - prev.x <= 1e-6 || next.x - cur.x <= 1e-6) continue;
          // Do not search across a section discontinuity / cusp
          if (
            isSectionSpan &&
            sectionGlobalX !== undefined &&
            prev.x < sectionGlobalX + 1e-6 &&
            next.x > sectionGlobalX - 1e-6 &&
            Math.abs(cur.x - sectionGlobalX) < 1e-5
          ) {
            continue;
          }
          const isLocalMax =
            cur.eta >= prev.eta &&
            cur.eta >= next.eta &&
            (cur.eta - prev.eta > 1e-9 || cur.eta - next.eta > 1e-9);
          const isLocalMin =
            cur.eta <= prev.eta &&
            cur.eta <= next.eta &&
            (prev.eta - cur.eta > 1e-9 || next.eta - cur.eta > 1e-9);
          if (!isLocalMax && !isLocalMin) continue;

          let lo = prev.x;
          let hi = next.x;
          if (isSectionSpan && sectionGlobalX !== undefined) {
            if (cur.x < sectionGlobalX && hi > sectionGlobalX - eps) hi = sectionGlobalX - eps;
            if (cur.x > sectionGlobalX && lo < sectionGlobalX + eps) lo = sectionGlobalX + eps;
          }
          if (needsSideOffset) {
            lo = Math.max(lo, span.xLeft + eps);
            hi = Math.min(hi, span.xRight - eps);
          }
          if (hi - lo <= 1e-6) continue;

          const star = refineExtremum(lo, hi, isLocalMax);
          refinedPts.push({
            x: Number(star.x.toFixed(6)),
            eta: star.eta,
            etaPos: Math.max(0, star.eta),
            etaNeg: Math.min(0, star.eta),
            tag: isLocalMax ? '跨內正極值' : '跨內負極值',
          });
        }

        if (refinedPts.length > 0) {
          spanPoints.push(...refinedPts);
          spanPoints.sort((a, b) => {
            if (Math.abs(a.x - b.x) > 1e-7) return a.x - b.x;
            if (a.side === 'left' && b.side === 'right') return -1;
            if (a.side === 'right' && b.side === 'left') return 1;
            return 0;
          });
        }
      }

      rawPoints.push(...spanPoints);

      if (leftNode && !nodeSampled.has(leftNode.nodeId)) {
        nodeSampled.add(leftNode.nodeId);
        const pt = rawPoints.find((p) => Math.abs(p.x - leftNode.x) < 1e-5);
        if (pt) {
          controlPoints.push({
            x: leftNode.x,
            eta: pt.eta,
            label: leftNode.label,
            note: `x = ${fmtNum(leftNode.x, 2)} m`,
          });
        }
      }
      if (rightNode && !nodeSampled.has(rightNode.nodeId)) {
        nodeSampled.add(rightNode.nodeId);
        const matching = rawPoints.filter((p) => Math.abs(p.x - rightNode.x) < 1e-5);
        const pt = matching[matching.length - 1];
        if (pt) {
          controlPoints.push({
            x: rightNode.x,
            eta: pt.eta,
            label: rightNode.label,
            note: `x = ${fmtNum(rightNode.x, 2)} m`,
          });
        }
      }
    }
  }

  // Deduplicate identical adjacent points (preserving genuine vertical discontinuities!)
  const points: InfluencePoint[] = [];
  for (const pt of rawPoints) {
    const prev = points[points.length - 1];
    if (prev && Math.abs(prev.x - pt.x) < 1e-6 && Math.abs(prev.eta - pt.eta) < 1e-5) {
      if (!prev.tag && pt.tag) prev.tag = pt.tag;
      continue;
    }
    points.push(pt);
  }

  // Exact positive / negative areas, peaks, and zero crossings
  let positiveArea = 0;
  let negativeArea = 0;
  const zeroCrossings: number[] = [];
  let maxPositive = { x: points[0]?.x ?? 0, eta: 0 };
  let maxNegative = { x: points[0]?.x ?? 0, eta: 0 };

  for (const pt of points) {
    if (pt.eta > maxPositive.eta) {
      maxPositive = { x: pt.x, eta: pt.eta };
    }
    if (pt.eta < maxNegative.eta) {
      maxNegative = { x: pt.x, eta: pt.eta };
    }
  }

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    if (dx <= 1e-7) continue;

    if (a.eta >= 0 && b.eta >= 0) {
      positiveArea += 0.5 * (a.eta + b.eta) * dx;
    } else if (a.eta <= 0 && b.eta <= 0) {
      negativeArea += 0.5 * (a.eta + b.eta) * dx;
    } else {
      // Exact linear zero crossing inside segment
      const tZero = Math.abs(a.eta) / (Math.abs(a.eta) + Math.abs(b.eta));
      const xZero = a.x + tZero * dx;
      if (
        zeroCrossings.length === 0 ||
        Math.abs(zeroCrossings[zeroCrossings.length - 1] - xZero) > 1e-3
      ) {
        zeroCrossings.push(Number(xZero.toFixed(4)));
      }
      const dx1 = xZero - a.x;
      const dx2 = b.x - xZero;
      if (a.eta > 0) {
        positiveArea += 0.5 * a.eta * dx1;
        negativeArea += 0.5 * b.eta * dx2;
      } else {
        negativeArea += 0.5 * a.eta * dx1;
        positiveArea += 0.5 * b.eta * dx2;
      }
    }
  }

  // Sort and deduplicate identical (x, eta) control points (while preserving genuine shear jumps!)
  controlPoints.sort((a, b) => a.x - b.x);
  const dedupedControlPoints: InfluenceControlPoint[] = [];
  for (const cp of controlPoints) {
    const existing = dedupedControlPoints.find(
      (prev) => Math.abs(prev.x - cp.x) < 1e-5 && Math.abs(prev.eta - cp.eta) < 1e-5
    );
    if (existing) {
      if (existing.label.startsWith('斷面') && !cp.label.startsWith('斷面')) {
        existing.label = `${cp.label}（${existing.label}）`;
      } else if (!existing.label.startsWith('斷面') && cp.label.startsWith('斷面')) {
        existing.label = `${existing.label}（${cp.label}）`;
      }
      continue;
    }
    dedupedControlPoints.push({ ...cp });
  }
  controlPoints.length = 0;
  controlPoints.push(...dedupedControlPoints);

  // Target titles & units
  let targetTitle = '';
  let targetSymbolLatex = '';
  let ordinateUnit = `${fUnit}/${fUnit}`;
  let areaUnit = 'm';
  let responseUnit = fUnit;

  switch (target.kind) {
    case 'reaction_ry':
      targetTitle = `支承 ${target.targetId} 垂直反力 Ry 影響線`;
      targetSymbolLatex = `R_{y,${target.targetId}}`;
      ordinateUnit = '無因次';
      areaUnit = 'm';
      responseUnit = fUnit;
      break;
    case 'reaction_rx':
      targetTitle = `支承 ${target.targetId} 水平反力 Rx 影響線`;
      targetSymbolLatex = `R_{x,${target.targetId}}`;
      ordinateUnit = '無因次';
      areaUnit = 'm';
      responseUnit = fUnit;
      break;
    case 'reaction_mz':
      targetTitle = `支承 ${target.targetId} 反力彎矩 Mz 影響線`;
      targetSymbolLatex = `M_{z,${target.targetId}}`;
      ordinateUnit = 'm';
      areaUnit = 'm²';
      responseUnit = mUnit;
      break;
    case 'member_shear':
      targetTitle = `桿件 ${target.targetId} 斷面剪力 V(x₀ = ${fmtNum(sectionXLocal ?? 0, 2)} m) 影響線`;
      targetSymbolLatex = `V_{${target.targetId}}(x_0)`;
      ordinateUnit = '無因次';
      areaUnit = 'm';
      responseUnit = fUnit;
      break;
    case 'member_moment':
      targetTitle = `桿件 ${target.targetId} 斷面彎矩 M(x₀ = ${fmtNum(sectionXLocal ?? 0, 2)} m) 影響線`;
      targetSymbolLatex = `M_{${target.targetId}}(x_0)`;
      ordinateUnit = 'm';
      areaUnit = 'm²';
      responseUnit = mUnit;
      break;
    case 'member_axial':
      targetTitle = `桿件 ${target.targetId} 軸力 N 影響線（拉+ / 壓−）`;
      targetSymbolLatex = `N_{${target.targetId}}`;
      ordinateUnit = '無因次';
      areaUnit = 'm';
      responseUnit = fUnit;
      break;
    case 'node_uy':
      targetTitle = `節點 ${target.targetId} 豎向撓度 uy 影響線`;
      targetSymbolLatex = `u_{y,${target.targetId}}`;
      ordinateUnit = `mm/${fUnit}`;
      areaUnit = `mm·m/${fUnit}`;
      responseUnit = 'mm';
      break;
  }

  const mb = buildMullerBreslauExplanation(result, target, sectionXLocal, fUnit, mUnit);

  return {
    path,
    target,
    targetTitle,
    targetSymbolLatex,
    ordinateUnit,
    areaUnit,
    responseUnit,
    isStaticallyDeterminate: isDet,
    points,
    controlPoints,
    zeroCrossings,
    maxPositive: { x: maxPositive.x, eta: cleanZero(maxPositive.eta, 1e-8) },
    maxNegative: { x: maxNegative.x, eta: cleanZero(maxNegative.eta, 1e-8) },
    positiveArea: cleanZero(positiveArea, 1e-8),
    negativeArea: cleanZero(negativeArea, 1e-8),
    netArea: cleanZero(positiveArea + negativeArea, 1e-8),
    sectionGlobalX,
    mullerBreslauTitle: mb.title,
    mullerBreslauSteps: mb.steps,
    mullerBreslauLatex: mb.latex,
  };
}

/**
 * Evaluate the influence line ordinate η(x) at any position x along the path.
 * When x falls directly on a vertical discontinuity (e.g. shear jump at x0),
 * `prefer` chooses 'max' (for positive envelope), 'min' (for negative envelope),
 * or 'right' (default travel continuity).
 */
export function evaluateInfluenceAt(
  il: InfluenceLineResult,
  x: number,
  prefer: 'right' | 'left' | 'max' | 'min' = 'right'
): { onSpan: boolean; eta: number } {
  const { points, path } = il;
  if (points.length === 0 || x < path.xMin - 1e-6 || x > path.xMax + 1e-6) {
    return { onSpan: false, eta: 0 };
  }
  const xc = Math.max(path.xMin, Math.min(path.xMax, x));

  // Check if xc hits a discontinuity pair directly
  const exactMatches = points.filter((p) => Math.abs(p.x - xc) < 1e-5);
  if (exactMatches.length >= 2) {
    if (prefer === 'max') {
      return { onSpan: true, eta: Math.max(...exactMatches.map((p) => p.eta)) };
    }
    if (prefer === 'min') {
      return { onSpan: true, eta: Math.min(...exactMatches.map((p) => p.eta)) };
    }
    if (prefer === 'left') {
      return { onSpan: true, eta: exactMatches[0].eta };
    }
    return { onSpan: true, eta: exactMatches[exactMatches.length - 1].eta };
  }
  if (exactMatches.length === 1) {
    return { onSpan: true, eta: exactMatches[0].eta };
  }

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (b.x - a.x <= 1e-7) continue;
    if (xc >= a.x - 1e-7 && xc <= b.x + 1e-7) {
      const t = (xc - a.x) / (b.x - a.x);
      return { onSpan: true, eta: cleanZero(a.eta + t * (b.eta - a.eta), 1e-8) };
    }
  }
  return { onSpan: false, eta: 0 };
}

/**
 * Evaluate a specific truck axle train position on the influence line.
 * When reversed = false (driving right →): lead axle is at leadX, trailing axles at leadX - offset_i.
 * When reversed = true (driving left ←): lead axle is at leadX, trailing axles at leadX + offset_i.
 */
export function evaluateTruckAtPosition(
  il: InfluenceLineResult,
  axles: TruckAxleInput[],
  leadX: number,
  reversed: boolean,
  prefer: 'right' | 'left' | 'max' | 'min' = 'right'
): TruckPositionEval {
  let cumulativeOffset = 0;
  let totalResponse = 0;
  const wheels: TruckWheelEval[] = [];

  axles.forEach((ax, idx) => {
    if (idx > 0) cumulativeOffset += Math.max(0, ax.spacingFromPrev);
    const x = reversed ? leadX + cumulativeOffset : leadX - cumulativeOffset;
    const { onSpan, eta } = evaluateInfluenceAt(il, x, prefer);
    const contribution = onSpan ? cleanZero(ax.load * eta, 1e-8) : 0;
    totalResponse += contribution;
    wheels.push({
      axleIndex: idx,
      label: `P${idx + 1}`,
      load: ax.load,
      x: Number(x.toFixed(4)),
      onSpan,
      eta,
      contribution,
    });
  });

  return {
    leadX: Number(leadX.toFixed(4)),
    reversed,
    totalResponse: cleanZero(totalResponse, 1e-8),
    wheels,
  };
}

/**
 * Scan the entire moving load path with both moving UDL and moving truck axle train
 * (including exact critical alignments at peaks, supports, and shear discontinuities)
 * to determine exact worst-case positive & negative envelopes.
 */
export function evaluateMovingLoads(
  il: InfluenceLineResult,
  udlLoad: number,
  axles: TruckAxleInput[],
  allowReverse: boolean
): MovingLoadEnvelopeResult {
  const safeUdl = Math.max(0, udlLoad);
  const udlMaxPos = cleanZero(safeUdl * il.positiveArea, 1e-8);
  const udlMaxNeg = cleanZero(safeUdl * il.negativeArea, 1e-8);
  const udlFullSpan = cleanZero(safeUdl * il.netArea, 1e-8);

  const validAxles = axles.filter((a) => a.load > 0);
  if (validAxles.length === 0) {
    const emptyEval: TruckPositionEval = {
      leadX: il.path.xMin,
      reversed: false,
      totalResponse: 0,
      wheels: [],
    };
    return {
      udlLoad: safeUdl,
      udlMaxPos,
      udlMaxNeg,
      udlFullSpan,
      truckMaxPos: emptyEval,
      truckMaxNeg: emptyEval,
      combinedMaxPos: udlMaxPos,
      combinedMaxNeg: udlMaxNeg,
      wheelbase: 0,
    };
  }

  const offsets: number[] = [];
  let acc = 0;
  validAxles.forEach((ax, i) => {
    if (i > 0) acc += Math.max(0, ax.spacingFromPrev);
    offsets.push(acc);
  });
  const wheelbase = offsets[offsets.length - 1] ?? 0;

  // Critical coordinates where placing any axle can produce an exact extremum
  const critXs = new Set<number>([
    il.path.xMin,
    il.path.xMax,
    il.maxPositive.x,
    il.maxNegative.x,
    ...il.controlPoints.map((c) => c.x),
  ]);
  if (il.sectionGlobalX !== undefined) {
    critXs.add(il.sectionGlobalX);
  }

  const scanDirection = (
    reversed: boolean,
    prefer: 'max' | 'min'
  ): { bestPos: TruckPositionEval; bestNeg: TruckPositionEval } => {
    const minLead = reversed ? il.path.xMin - wheelbase : il.path.xMin;
    const maxLead = reversed ? il.path.xMax : il.path.xMax + wheelbase;
    const candidates = new Set<number>();

    const gridSteps = 220;
    for (let i = 0; i <= gridSteps; i++) {
      candidates.add(minLead + (i / gridSteps) * (maxLead - minLead));
    }
    // Exact critical alignments: land each axle k on each critical x
    for (const cx of critXs) {
      for (const off of offsets) {
        const lx = reversed ? cx - off : cx + off;
        if (lx >= minLead - 1e-5 && lx <= maxLead + 1e-5) {
          candidates.add(lx);
        }
      }
    }

    let bestPos: TruckPositionEval | null = null;
    let bestNeg: TruckPositionEval | null = null;

    for (const lx of candidates) {
      const ev = evaluateTruckAtPosition(il, validAxles, lx, reversed, prefer);
      if (!bestPos || ev.totalResponse > bestPos.totalResponse) {
        bestPos = ev;
      }
      if (!bestNeg || ev.totalResponse < bestNeg.totalResponse) {
        bestNeg = ev;
      }
    }

    const fallback = evaluateTruckAtPosition(il, validAxles, il.path.xMin, reversed, prefer);
    return {
      bestPos: bestPos ?? fallback,
      bestNeg: bestNeg ?? fallback,
    };
  };

  const fwdPos = scanDirection(false, 'max').bestPos;
  const fwdNeg = scanDirection(false, 'min').bestNeg;
  let truckMaxPos = fwdPos;
  let truckMaxNeg = fwdNeg;

  if (allowReverse && validAxles.length > 1) {
    const revPos = scanDirection(true, 'max').bestPos;
    const revNeg = scanDirection(true, 'min').bestNeg;
    if (revPos.totalResponse > truckMaxPos.totalResponse) truckMaxPos = revPos;
    if (revNeg.totalResponse < truckMaxNeg.totalResponse) truckMaxNeg = revNeg;
  }

  return {
    udlLoad: safeUdl,
    udlMaxPos,
    udlMaxNeg,
    udlFullSpan,
    truckMaxPos,
    truckMaxNeg,
    combinedMaxPos: cleanZero(udlMaxPos + Math.max(0, truckMaxPos.totalResponse), 1e-8),
    combinedMaxNeg: cleanZero(udlMaxNeg + Math.min(0, truckMaxNeg.totalResponse), 1e-8),
    wheelbase,
  };
}
