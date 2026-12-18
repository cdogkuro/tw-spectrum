import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  Check,
  GitCommitHorizontal,
  Hand,
  MousePointer2,
  Pencil,
  PlusCircle,
  RotateCcw,
  Weight,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  FrameAnalysisResult,
  FrameModel,
  MemberEndRelease,
  MemberLoad,
  MemberLoadType,
  MemberResult,
  NodeResult,
} from '../types/frame';
import {
  getActiveNodeSprings,
  getEffectiveInternalJoint,
  getUdlInterval,
  pickDiagramAnnotationIndices,
  resolveMemberEndReleases,
} from '../engine/femEngine';
import { cleanZero, fmtNum } from '../engine/matrixMath';
import { extractSymbolicContext, getLoadDisplayLabel } from '../engine/symbolicLoad';
import {
  type CanvasEditTool,
  type CanvasSelection,
  FrameCanvasInspector,
  nextCanvasMemberId,
  nextCanvasNodeId,
} from './FrameCanvasInspector';

export type DiagramMode = 'geometry' | 'bmd' | 'sfd' | 'afd' | 'deformed' | 'overview';

interface FrameDiagramCanvasProps {
  result: FrameAnalysisResult | null;
  model?: FrameModel;
  error?: string | null;
  isDark: boolean;
  onChangeModel?: (updater: (prev: FrameModel) => FrameModel) => void;
}

interface ViewportTransform {
  width: number;
  height: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  toSvg: (x: number, y: number) => { x: number; y: number };
  toWorld: (svgX: number, svgY: number) => { x: number; y: number };
}

function computeViewport(
  nodes: NodeResult[],
  width: number,
  height: number,
  padding = 88,
  panOffset: { dx: number; dy: number } = { dx: 0, dy: 0 },
  zoom = 1
): ViewportTransform {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.y > maxY) maxY = n.y;
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 6;
    minY = 0;
    maxY = 4;
  }
  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, spanX * 0.25);
  const availW = Math.max(width - padding * 2, 100);
  const availH = Math.max(height - padding * 2, 80);
  const scale = Math.min(availW / spanX, availH / spanY) * Math.max(0.25, zoom);

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const offsetX = width / 2 - cx * scale + panOffset.dx;
  const offsetY = height / 2 + cy * scale + panOffset.dy;

  return {
    width,
    height,
    scale,
    offsetX,
    offsetY,
    toSvg: (x: number, y: number) => ({
      x: offsetX + x * scale,
      y: offsetY - y * scale,
    }),
    toWorld: (svgX: number, svgY: number) => ({
      x: (svgX - offsetX) / scale,
      y: (offsetY - svgY) / scale,
    }),
  };
}

/**
 * Build a minimal geometry-only FrameAnalysisResult directly from FrameModel
 * when the solver cannot solve the current intermediate edit state (e.g. a newly
 * added unconnected node or temporary mechanism), keeping the canvas editable.
 */
function buildFallbackGeometryResult(rawModel: FrameModel): FrameAnalysisResult {
  const model = extractSymbolicContext(rawModel).resolvedModel;
  const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));
  const releases = resolveMemberEndReleases(model);

  const nodes: NodeResult[] = model.nodes.map((n) => {
    const [kx, ky, kt] = getActiveNodeSprings(n);
    return {
      nodeId: n.id,
      x: n.x,
      y: n.y,
      support: n.support,
      internalJoint: getEffectiveInternalJoint(n),
      springKx: kx,
      springKy: ky,
      springKtheta: kt,
      ux: 0,
      uy: 0,
      theta: 0,
      rx: 0,
      ry: 0,
      mz: 0,
    };
  });

  const members: MemberResult[] = model.members
    .filter((m) => nodeMap.has(m.startNodeId) && nodeMap.has(m.endNodeId))
    .map((m) => {
      const ni = nodeMap.get(m.startNodeId)!;
      const nj = nodeMap.get(m.endNodeId)!;
      const dx = nj.x - ni.x;
      const dy = nj.y - ni.y;
      const length = Math.max(Math.hypot(dx, dy), 1e-6);
      const cos = dx / length;
      const sin = dy / length;
      const rel = releases.get(m.id) ?? { start: 'rigid' as const, end: 'rigid' as const };
      return {
        memberId: m.id,
        startNodeId: m.startNodeId,
        endNodeId: m.endNodeId,
        length,
        angleRad: Math.atan2(dy, dx),
        cos,
        sin,
        iRel: m.iRel,
        aRel: m.aRel,
        isRigid: Boolean(m.isRigid),
        isAxial: Boolean(m.isAxial) || Boolean(m.tensionOnly),
        tensionOnly: Boolean(m.tensionOnly),
        isSlack: false,
        EI: m.isRigid ? 1e12 : m.iRel * model.baseEI,
        EA: m.aRel * model.baseEA,
        hingeStart: rel.start === 'hinge' || rel.start === 'roller',
        hingeEnd: rel.end === 'hinge' || rel.end === 'roller',
        releaseStart: rel.start,
        releaseEnd: rel.end,
        femLocal: [0, 0, 0, 0, 0, 0],
        endForcesLocal: [0, 0, 0, 0, 0, 0],
        endForcesGlobal: [0, 0, 0, 0, 0, 0],
        endDisplacementsLocal: [0, 0, 0, 0, 0, 0],
        thetaStart: 0,
        thetaEnd: 0,
        kLocal: [],
        kGlobal: [],
        T: [],
        momentPoly: [],
        shearPoly: [],
        axialPoly: [],
        slopePoly: [],
        deflectionPoly: [],
        axialDispPoly: [],
        samples: [
          { x: 0, M: 0, V: 0, N: 0, v: 0, u: 0, theta: 0, ux: 0, uy: 0, gx: ni.x, gy: ni.y },
          { x: length, M: 0, V: 0, N: 0, v: 0, u: 0, theta: 0, ux: 0, uy: 0, gx: nj.x, gy: nj.y },
        ],
        maxPosM: { x: 0, value: 0 },
        maxNegM: { x: 0, value: 0 },
        maxAbsV: { x: 0, value: 0 },
        maxAbsN: { x: 0, value: 0 },
        maxAbsDeflection: { x: 0, v: 0, ux: 0, uy: 0, total: 0 },
        maxGlobalDisp: { x: 0, ux: 0, uy: 0, total: 0 },
        maxAbsTheta: { x: 0, value: 0 },
      };
    });

  return {
    model,
    nodes,
    members,
    staticCheck: {
      nodeCount: nodes.length,
      memberCount: members.length,
      reactionCount: 0,
      internalHingeCount: 0,
      internalReleaseCount: 0,
      totalStaticIndeterminacy: 0,
      flexuralIndeterminacy: 0,
      axialIndeterminacy: 0,
      staticIndeterminacy: 0,
      totalDofCount: nodes.length * 3,
      freeDofCount: 0,
      freeRotationCount: 0,
      swayModeCount: 0,
      kinematicIndeterminacyInext: 0,
    },
  } as unknown as FrameAnalysisResult;
}

/**
 * Compute a curved moment arc strictly placed in the largest open angular sector
 * away from all incident members (in SVG coordinates: +X right, +Y down).
 * Guarantees zero overlap with connected members while preserving exact CCW/CW direction.
 */
function computeAwayMomentArc(
  memberRayAnglesSvg: number[],
  radius: number,
  ccw: boolean,
  preferBottomOnTie: boolean
): {
  d: string;
  midAngle: number;
  labelX: number;
  labelY: number;
  textAnchor: 'start' | 'middle' | 'end';
} {
  let midAngle = preferBottomOnTie ? Math.PI / 2 : -Math.PI / 2;
  let gapRad = Math.PI * 2;

  if (memberRayAnglesSvg.length === 1) {
    midAngle = memberRayAnglesSvg[0] + Math.PI;
    gapRad = Math.PI * 2;
  } else if (memberRayAnglesSvg.length >= 2) {
    const sorted = memberRayAnglesSvg
      .map((a) => {
        let ang = a % (Math.PI * 2);
        if (ang < -Math.PI) ang += Math.PI * 2;
        if (ang > Math.PI) ang -= Math.PI * 2;
        return ang;
      })
      .sort((a, b) => a - b);

    let bestGap = -1;
    let bestMid = midAngle;
    for (let i = 0; i < sorted.length; i++) {
      const a1 = sorted[i];
      const a2 = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + Math.PI * 2;
      const g = a2 - a1;
      const m = a1 + g / 2;
      const isTie = Math.abs(g - bestGap) < 1e-3;
      const tieBetter =
        isTie &&
        (preferBottomOnTie ? Math.sin(m) > Math.sin(bestMid) : Math.sin(m) < Math.sin(bestMid));
      if (g > bestGap + 1e-3 || tieBetter) {
        bestGap = g;
        bestMid = m;
      }
    }
    gapRad = bestGap;
    midAngle = bestMid;
  }

  // Clamp arc span inside the open gap so endpoints never touch any member
  const maxAllowedRad = Math.max((72 * Math.PI) / 180, gapRad - (32 * Math.PI) / 180);
  const spanRad = Math.min((132 * Math.PI) / 180, maxAllowedRad);
  const half = spanRad / 2;

  const aLow = midAngle - half;
  const aHigh = midAngle + half;
  // In SVG (+X right, +Y down): sweep=0 is CCW (decreasing angle), sweep=1 is CW (increasing angle)
  const startA = ccw ? aHigh : aLow;
  const endA = ccw ? aLow : aHigh;
  const sweepFlag = ccw ? 0 : 1;

  const x1 = radius * Math.cos(startA);
  const y1 = radius * Math.sin(startA);
  const x2 = radius * Math.cos(endA);
  const y2 = radius * Math.sin(endA);

  const labelR = radius + 11;
  const cosM = Math.cos(midAngle);
  const sinM = Math.sin(midAngle);
  const labelX = labelR * cosM;
  const labelY = labelR * sinM + (sinM > 0.35 ? 6 : sinM < -0.35 ? -2 : 3);
  const textAnchor: 'start' | 'middle' | 'end' =
    cosM > 0.4 ? 'start' : cosM < -0.4 ? 'end' : 'middle';

  return {
    d: `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 0 ${sweepFlag} ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    midAngle,
    labelX,
    labelY,
    textAnchor,
  };
}

function getSupportGroundDirY(support: NodeResult['support'], memberDirY: number): 1 | -1 {
  if (support === 'fixed' && memberDirY < -0.15) return -1;
  return 1;
}

function getSupportGroundDirX(support: NodeResult['support'], memberDirX: number): -1 | 0 | 1 {
  if (support === 'fixed_y' || support === 'guided_y' || support === 'roller_y') {
    return memberDirX < -0.15 ? 1 : -1;
  }
  return 0;
}

const SupportSymbol: React.FC<{
  node: NodeResult;
  sx: number;
  sy: number;
  stroke: string;
  fill: string;
  /** Average unit direction of incident members in world coordinates (+X right, +Y up) */
  memberDirX?: number;
  memberDirY?: number;
}> = ({ node, sx, sy, stroke, fill, memberDirX = 1, memberDirY = 1 }) => {
  if (node.support === 'free') return null;

  if (node.support === 'fixed') {
    // Horizontal wall: hatch downward by default; if members extend strictly downward, hatch upward (ceiling)
    const dir = getSupportGroundDirY(node.support, memberDirY);
    return (
      <g transform={`translate(${sx}, ${sy})`}>
        <line x1={-16} y1={0} x2={16} y2={0} stroke={stroke} strokeWidth={2.5} />
        <rect x={-16} y={dir > 0 ? 0 : -8} width={32} height={8} fill={fill} opacity={0.35} />
        {[-14, -8, -2, 4, 10].map((hx) => (
          <line
            key={hx}
            x1={hx}
            y1={0}
            x2={hx - 4 * dir}
            y2={8 * dir}
            stroke={stroke}
            strokeWidth={1.3}
          />
        ))}
      </g>
    );
  }

  if (node.support === 'fixed_y') {
    // Vertical wall: hatch to the left when members extend rightward (memberDirX >= 0), else hatch to the right
    const wallSide = memberDirX < -0.15 ? 1 : -1;
    return (
      <g transform={`translate(${sx}, ${sy})`}>
        <line x1={0} y1={-16} x2={0} y2={16} stroke={stroke} strokeWidth={2.5} />
        <rect x={wallSide < 0 ? -8 : 0} y={-16} width={8} height={32} fill={fill} opacity={0.35} />
        {[-14, -8, -2, 4, 10].map((hy) => (
          <line
            key={hy}
            x1={0}
            y1={hy}
            x2={8 * wallSide}
            y2={hy + 4}
            stroke={stroke}
            strokeWidth={1.3}
          />
        ))}
      </g>
    );
  }

  if (node.support === 'guided_x') {
    // Horizontal sliding fixed (restrains Ry, Mz; allows horizontal translation ux)
    return (
      <g transform={`translate(${sx}, ${sy})`}>
        <rect
          x={-11}
          y={-5}
          width={22}
          height={10}
          rx={1.5}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.8}
        />
        <circle cx={-5.5} cy={9.5} r={3} fill="none" stroke={stroke} strokeWidth={1.5} />
        <circle cx={5.5} cy={9.5} r={3} fill="none" stroke={stroke} strokeWidth={1.5} />
        <line x1={-16} y1={13.5} x2={16} y2={13.5} stroke={stroke} strokeWidth={1.8} />
        {[-12, -6, 0, 6, 12].map((hx) => (
          <line key={hx} x1={hx} y1={13.5} x2={hx - 3.5} y2={19} stroke={stroke} strokeWidth={1.2} />
        ))}
      </g>
    );
  }

  if (node.support === 'guided_y') {
    // Vertical sliding fixed (restrains Rx, Mz; allows vertical translation uy)
    const side = memberDirX < -0.15 ? 1 : -1;
    return (
      <g transform={`translate(${sx}, ${sy})`}>
        <rect
          x={-5}
          y={-11}
          width={10}
          height={22}
          rx={1.5}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.8}
        />
        <circle cx={9.5 * side} cy={-5.5} r={3} fill="none" stroke={stroke} strokeWidth={1.5} />
        <circle cx={9.5 * side} cy={5.5} r={3} fill="none" stroke={stroke} strokeWidth={1.5} />
        <line
          x1={13.5 * side}
          y1={-16}
          x2={13.5 * side}
          y2={16}
          stroke={stroke}
          strokeWidth={1.8}
        />
        {[-12, -6, 0, 6, 12].map((hy) => (
          <line
            key={hy}
            x1={13.5 * side}
            y1={hy}
            x2={19 * side}
            y2={hy + 3.5}
            stroke={stroke}
            strokeWidth={1.2}
          />
        ))}
      </g>
    );
  }

  if (node.support === 'pin') {
    return (
      <g transform={`translate(${sx}, ${sy})`}>
        <polygon
          points="0,0 -11,16 11,16"
          fill={fill}
          stroke={stroke}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        <line x1={-15} y1={16} x2={15} y2={16} stroke={stroke} strokeWidth={1.8} />
        {[-12, -6, 0, 6, 12].map((hx) => (
          <line key={hx} x1={hx} y1={16} x2={hx - 3} y2={21} stroke={stroke} strokeWidth={1.2} />
        ))}
      </g>
    );
  }

  if (node.support === 'roller_x') {
    return (
      <g transform={`translate(${sx}, ${sy})`}>
        <polygon
          points="0,0 -10,13 10,13"
          fill={fill}
          stroke={stroke}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
        <circle cx={-5.5} cy={16.5} r={3} fill="none" stroke={stroke} strokeWidth={1.4} />
        <circle cx={5.5} cy={16.5} r={3} fill="none" stroke={stroke} strokeWidth={1.4} />
        <line x1={-15} y1={20} x2={15} y2={20} stroke={stroke} strokeWidth={1.6} />
      </g>
    );
  }

  // roller_y (horizontal restraint, free vertical)
  const side = memberDirX < -0.15 ? 1 : -1;
  return (
    <g transform={`translate(${sx}, ${sy})`}>
      <polygon
        points={`0,0 ${13 * side},-9 ${13 * side},9`}
        fill={fill}
        stroke={stroke}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
      <circle cx={16.5 * side} cy={-5} r={2.8} fill="none" stroke={stroke} strokeWidth={1.4} />
      <circle cx={16.5 * side} cy={5} r={2.8} fill="none" stroke={stroke} strokeWidth={1.4} />
      <line x1={20 * side} y1={-13} x2={20 * side} y2={13} stroke={stroke} strokeWidth={1.6} />
    </g>
  );
};

/**
 * Standard structural mechanics SVG symbols for elastic nodal springs:
 * - Horizontal & vertical axial (translational) coil springs (kx, ky)
 * - Rotational (flexural/bending) spiral spring (kθ)
 */
const SpringSymbols: React.FC<{
  node: NodeResult;
  sx: number;
  sy: number;
  memberDirX: number;
  memberRayAnglesSvg: number[];
  springColor: string;
  groundColor: string;
  groundFill: string;
  compact: boolean;
}> = ({
  node,
  sx,
  sy,
  memberDirX,
  memberRayAnglesSvg,
  springColor,
  groundColor,
  groundFill,
  compact,
}) => {
  if (node.springKx <= 0 && node.springKy <= 0 && node.springKtheta <= 0) return null;

  // Place horizontal spring away from incident members (left if members go right, right if members go left)
  const hxDir = memberDirX < -0.15 ? 1 : -1;

  // Build rotational spring k_theta geometry:
  // A nodal rotational spring ALWAYS acts between the frame node (0,0) and ground (大地固定端).
  const rotSpringGeom = (() => {
    if (node.springKtheta <= 0) return null;

    const twoPi = Math.PI * 2;
    const normAng = (a: number) => ((a % twoPi) + twoPi) % twoPi;
    const angDist = (a: number, b: number) => {
      const d = Math.abs(normAng(a) - normAng(b));
      return Math.min(d, twoPi - d);
    };
    const wrapPos = (a: number) => {
      const m = normAng(a);
      return m < 0.15 ? m + twoPi : m;
    };

    const rays = memberRayAnglesSvg.map(normAng);

    // Collect occupied ray directions (incident members, axial springs, rigid supports)
    const occupied: number[] = [...rays];
    if (
      node.springKy > 0 ||
      node.support === 'pin' ||
      node.support === 'roller_x' ||
      node.support === 'guided_x'
    ) {
      occupied.push(Math.PI / 2); // downward (+Y in SVG)
    }
    if (node.springKx > 0 || node.support === 'roller_y' || node.support === 'guided_y') {
      occupied.push(hxDir > 0 ? 0 : Math.PI);
    }

    // Prefer clean ground-side directions first (down, side, lower diagonals, then upper)
    const candidates = [
      Math.PI / 2, // straight down (horizontal ground)
      hxDir > 0 ? 0 : Math.PI, // outward horizontal side
      hxDir > 0 ? Math.PI : 0, // opposite horizontal side
      Math.PI / 4, // lower-right 45°
      (3 * Math.PI) / 4, // lower-left 45°
      (3 * Math.PI) / 2, // straight up
      (7 * Math.PI) / 4, // upper-right 45°
      (5 * Math.PI) / 4, // upper-left 45°
    ].map(normAng);

    let endAngle = Math.PI / 2;
    let bestMinClearance = -1;
    for (const cand of candidates) {
      const minClear =
        occupied.length > 0
          ? occupied.reduce((minD, o) => Math.min(minD, angDist(cand, o)), Math.PI)
          : Math.PI;
      if (minClear >= (70 * Math.PI) / 180) {
        endAngle = cand;
        bestMinClearance = minClear;
        break;
      }
      if (minClear > bestMinClearance + 1e-4) {
        bestMinClearance = minClear;
        endAngle = cand;
      }
    }

    const rInner = compact ? 3.5 : 4.5;
    const rOuter = compact ? 11.5 : 14.5;
    const extraStem = bestMinClearance < (60 * Math.PI) / 180 ? (compact ? 8 : 11) : compact ? 6.5 : 8.5;
    const rGround = rOuter + extraStem;

    // Inner end anchors directly into the node (0,0) along the first incident member direction (or opposite ground)
    const startAngle = rays.length > 0 ? rays[0] : normAng(endAngle + Math.PI);
    const baseGap = wrapPos(endAngle - startAngle);
    const extraTurns = baseGap < Math.PI * 0.75 ? 2 : 1;
    const totalSweep = baseGap + extraTurns * twoPi;
    const steps = 72;
    const pts: string[] = ['M 0 0'];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const ang = startAngle + t * totalSweep;
      const rad = rInner + (rOuter - rInner) * t;
      const px = rad * Math.cos(ang);
      const py = rad * Math.sin(ang);
      pts.push(`L ${px.toFixed(2)} ${py.toFixed(2)}`);
    }

    const p2 = { x: rOuter * Math.cos(endAngle), y: rOuter * Math.sin(endAngle) };

    // Ground fixed wall (大地固定端) perpendicular to endAngle
    const ux = Math.cos(endAngle);
    const uy = Math.sin(endAngle);
    const nx = -uy;
    const ny = ux;
    const pg = { x: rGround * ux, y: rGround * uy };
    const hw = compact ? 9 : 11.5;
    const depth = compact ? 5.5 : 7;
    const w1 = { x: pg.x - hw * nx, y: pg.y - hw * ny };
    const w2 = { x: pg.x + hw * nx, y: pg.y + hw * ny };
    const b1 = { x: w1.x + depth * ux, y: w1.y + depth * uy };
    const b2 = { x: w2.x + depth * ux, y: w2.y + depth * uy };
    const hatchOffsets = [-0.75, -0.25, 0.25, 0.75].map((f) => f * hw);
    const hatches = hatchOffsets.map((s) => ({
      x1: pg.x + s * nx,
      y1: pg.y + s * ny,
      x2: pg.x + (s - 3.4) * nx + depth * ux,
      y2: pg.y + (s - 3.4) * ny + depth * uy,
    }));

    // Choose an unobstructed label angle in the widest open sector
    const labelBlocked: number[] = [...occupied, endAngle];
    const sorted = [...labelBlocked].map(normAng).sort((a, b) => a - b);
    let labelAng = normAng(endAngle + 0.55);
    if (sorted.length > 0) {
      let bestGap = -1;
      for (let i = 0; i < sorted.length; i++) {
        const a = sorted[i];
        const b = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + twoPi;
        const gap = b - a;
        if (gap > bestGap) {
          bestGap = gap;
          labelAng = normAng(a + gap / 2);
        }
      }
    }
    // Slight nudge away from upper-left (-135deg) where node ID text lives
    if (angDist(labelAng, (5 * Math.PI) / 4) < 0.35) {
      labelAng = normAng(labelAng + 0.45);
    }
    const rLabel = rOuter + 12;
    const lx = rLabel * Math.cos(labelAng);
    const ly = rLabel * Math.sin(labelAng);
    const cosL = Math.cos(labelAng);
    const labelAnchor: 'start' | 'middle' | 'end' =
      cosL > 0.28 ? 'start' : cosL < -0.28 ? 'end' : 'middle';

    return {
      spiralPath: pts.join(' '),
      p2,
      pg,
      w1,
      w2,
      backingPoints: `${w1.x.toFixed(2)},${w1.y.toFixed(2)} ${w2.x.toFixed(2)},${w2.y.toFixed(2)} ${b2.x.toFixed(2)},${b2.y.toFixed(2)} ${b1.x.toFixed(2)},${b1.y.toFixed(2)}`,
      hatches,
      lx,
      ly,
      labelAnchor,
    };
  })();

  return (
    <g transform={`translate(${sx}, ${sy})`}>
      {/* Horizontal axial spring kx: connects frame node (0,0) <-> vertical fixed wall (x = 36*hxDir) */}
      {node.springKx > 0 && (
        <g>
          <path
            d={`M 0 0 L ${6 * hxDir} 0 L ${9.5 * hxDir} -5.5 L ${14 * hxDir} 5.5 L ${18.5 * hxDir} -5.5 L ${23 * hxDir} 5.5 L ${27.5 * hxDir} -5.5 L ${30.5 * hxDir} 0 L ${36 * hxDir} 0`}
            fill="none"
            stroke={springColor}
            strokeWidth={1.8}
            strokeLinejoin="round"
          />
          {/* Full vertical fixed end (垂直固定端) */}
          <line
            x1={36 * hxDir}
            y1={-16}
            x2={36 * hxDir}
            y2={16}
            stroke={groundColor}
            strokeWidth={2.5}
          />
          <rect
            x={hxDir > 0 ? 36 : -44}
            y={-16}
            width={8}
            height={32}
            fill={groundFill}
            opacity={0.35}
          />
          {[-14, -8, -2, 4, 10].map((hy) => (
            <line
              key={hy}
              x1={36 * hxDir}
              y1={hy}
              x2={44 * hxDir}
              y2={hy + 4}
              stroke={groundColor}
              strokeWidth={1.3}
            />
          ))}
          {!compact && (
            <text
              x={18 * hxDir}
              y={-11}
              textAnchor="middle"
              fill={springColor}
              fontSize={9.5}
              fontWeight={700}
              className="font-mono"
            >
              kx={fmtNum(node.springKx, 0)}
            </text>
          )}
        </g>
      )}

      {/* Vertical axial spring ky: connects frame node (0,0) <-> horizontal fixed base (y = 36) */}
      {node.springKy > 0 && (
        <g>
          <path
            d="M 0 0 L 0 6 L -5.5 9.5 L 5.5 14 L -5.5 18.5 L 5.5 23 L -5.5 27.5 L 0 30.5 L 0 36"
            fill="none"
            stroke={springColor}
            strokeWidth={1.8}
            strokeLinejoin="round"
          />
          {/* Full horizontal fixed end (水平固定端) */}
          <line x1={-16} y1={36} x2={16} y2={36} stroke={groundColor} strokeWidth={2.5} />
          <rect x={-16} y={36} width={32} height={8} fill={groundFill} opacity={0.35} />
          {[-14, -8, -2, 4, 10].map((hx) => (
            <line
              key={hx}
              x1={hx}
              y1={36}
              x2={hx - 4}
              y2={44}
              stroke={groundColor}
              strokeWidth={1.3}
            />
          ))}
          {!compact && (
            <text
              x={12}
              y={22}
              textAnchor="start"
              fill={springColor}
              fontSize={9.5}
              fontWeight={700}
              className="font-mono"
            >
              ky={fmtNum(node.springKy, 0)}
            </text>
          )}
        </g>
      )}

      {/* Rotational (flexural/bending) spiral spring kθ: always connects frame node (0,0) <-> ground fixed anchor */}
      {rotSpringGeom && (
        <g>
          <path
            d={rotSpringGeom.spiralPath}
            fill="none"
            stroke={springColor}
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Outer end extends directly into fixed ground anchor (大地) */}
          <line
            x1={rotSpringGeom.p2.x}
            y1={rotSpringGeom.p2.y}
            x2={rotSpringGeom.pg.x}
            y2={rotSpringGeom.pg.y}
            stroke={springColor}
            strokeWidth={1.8}
            strokeLinecap="round"
          />
          <polygon
            points={rotSpringGeom.backingPoints}
            fill={groundFill}
            opacity={0.35}
          />
          <line
            x1={rotSpringGeom.w1.x}
            y1={rotSpringGeom.w1.y}
            x2={rotSpringGeom.w2.x}
            y2={rotSpringGeom.w2.y}
            stroke={groundColor}
            strokeWidth={2.5}
          />
          {rotSpringGeom.hatches.map((h, i) => (
            <line
              key={i}
              x1={h.x1}
              y1={h.y1}
              x2={h.x2}
              y2={h.y2}
              stroke={groundColor}
              strokeWidth={1.3}
            />
          ))}
          {!compact && (
            <text
              x={rotSpringGeom.lx}
              y={rotSpringGeom.ly + 3}
              textAnchor={rotSpringGeom.labelAnchor}
              fill={springColor}
              fontSize={9.5}
              fontWeight={700}
              className="font-mono"
            >
              kθ={fmtNum(node.springKtheta, 0)}
            </text>
          )}
        </g>
      )}
    </g>
  );
};

/**
 * Standard structural mechanics symbols for internal joints / member-end releases.
 * Oriented along member axis (angleDeg in standard math CCW+ degrees; rotated by -angleDeg in SVG).
 */
const InternalJointSymbol: React.FC<{
  kind: MemberEndRelease;
  x: number;
  y: number;
  angleDeg: number;
  stroke: string;
  bg: string;
  compact?: boolean;
}> = ({ kind, x, y, angleDeg, stroke, bg, compact = false }) => {
  if (kind === 'rigid') return null;

  const s = compact ? 0.8 : 1;

  if (kind === 'hinge') {
    return (
      <circle
        cx={x}
        cy={y}
        r={4.6 * s}
        fill={bg}
        stroke={stroke}
        strokeWidth={1.9}
      />
    );
  }

  if (kind === 'semi_rigid') {
    // Semi-rigid rotational spring (M = kθ·Δθ): prominent 2-turn Archimedean spiral coil inside circular housing
    const spiralStroke = '#D97706';
    return (
      <g transform={`translate(${x}, ${y}) scale(${s})`}>
        <circle
          cx={0}
          cy={0}
          r={13.5}
          fill={bg}
          stroke={spiralStroke}
          strokeWidth={1.35}
          strokeDasharray="3.2 2.2"
        />
        <path
          d="M 1.8 0.0 L 1.9 1.1 L 1.3 2.3 L 0.0 3.1 L -1.7 3.0 L -3.4 1.9 L -4.3 0.0 L -4.1 -2.4 L -2.6 -4.4 L 0.0 -5.6 L 3.0 -5.2 L 5.5 -3.2 L 6.8 0.0 L 6.3 3.6 L 3.8 6.6 L 0.0 8.1 L -4.2 7.3 L -7.7 4.4 L -9.3 0.0 L -8.4 -4.9 L -5.1 -8.8 L 0.0 -10.6 L 5.5 -9.5 L 9.9 -5.7 L 11.8 0.0"
          fill="none"
          stroke={spiralStroke}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx={0} cy={0} r={2.0} fill={spiralStroke} />
      </g>
    );
  }

  // Rotate to local member axis (in SVG, +X is right, +Y is down => rotate(-angleDeg))
  const tf = `translate(${x}, ${y}) rotate(${-angleDeg}) scale(${s})`;

  if (kind === 'roller') {
    // Internal roller (releases N & M, transfers transverse shear V):
    // Rolling direction is parallel to the member axis — single roller circle between
    // two parallel tangent rails along the member axis (left enters bottom tangent, right exits top tangent).
    return (
      <g transform={tf}>
        <rect x={-10.2} y={-7.8} width={20.4} height={15.6} fill={bg} />
        <path
          d="M -10.5 0 L -10.5 5.8 L 4.2 5.8"
          fill="none"
          stroke={stroke}
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M 10.5 0 L 10.5 -5.8 L -4.2 -5.8"
          fill="none"
          stroke={stroke}
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx={0} cy={0} r={4.8} fill={bg} stroke={stroke} strokeWidth={1.8} />
      </g>
    );
  }

  if (kind === 'slide_shear') {
    // Internal shear slide / parallel-link guided joint (releases V=0, transfers N & M):
    // Two parallel vertical plates connected by two horizontal parallel links with end pins
    return (
      <g transform={tf}>
        <rect x={-7} y={-8} width={14} height={16} fill={bg} />
        <line x1={-6} y1={-8} x2={-6} y2={8} stroke={stroke} strokeWidth={1.8} />
        <line x1={6} y1={-8} x2={6} y2={8} stroke={stroke} strokeWidth={1.8} />
        <line x1={-6} y1={-4.2} x2={6} y2={-4.2} stroke={stroke} strokeWidth={1.6} />
        <line x1={-6} y1={4.2} x2={6} y2={4.2} stroke={stroke} strokeWidth={1.6} />
        <circle cx={-6} cy={-4.2} r={1.8} fill={bg} stroke={stroke} strokeWidth={1.2} />
        <circle cx={6} cy={-4.2} r={1.8} fill={bg} stroke={stroke} strokeWidth={1.2} />
        <circle cx={-6} cy={4.2} r={1.8} fill={bg} stroke={stroke} strokeWidth={1.2} />
        <circle cx={6} cy={4.2} r={1.8} fill={bg} stroke={stroke} strokeWidth={1.2} />
      </g>
    );
  }

  // slide_axial: releases N=0, transfers V & M (parallel rails along member axis with rollers)
  return (
    <g transform={tf}>
      <rect x={-7.5} y={-7} width={15} height={14} fill={bg} />
      <line x1={-7.5} y1={-5.5} x2={7.5} y2={-5.5} stroke={stroke} strokeWidth={1.8} />
      <line x1={-7.5} y1={5.5} x2={7.5} y2={5.5} stroke={stroke} strokeWidth={1.8} />
      <circle cx={-3.2} cy={0} r={2.5} fill={bg} stroke={stroke} strokeWidth={1.5} />
      <circle cx={3.2} cy={0} r={2.5} fill={bg} stroke={stroke} strokeWidth={1.5} />
    </g>
  );
};

interface SingleDiagramProps {
  result: FrameAnalysisResult;
  mode: Exclude<DiagramMode, 'overview'>;
  isDark: boolean;
  tensionSideBmd: boolean;
  showReactions: boolean;
  showDeformLabels: boolean;
  deformSymbolic: boolean;
  deformAmp: number;
  width: number;
  height: number;
  compact?: boolean;
  hoveredMemberId: string | null;
  onHoverMember?: (id: string | null) => void;
  interactive?: boolean;
  editTool?: CanvasEditTool;
  snapStep?: number;
  selection?: CanvasSelection;
  pendingStartNodeId?: string | null;
  onSelect?: (sel: CanvasSelection) => void;
  onMoveNode?: (nodeId: string, x: number, y: number) => void;
  onAddNodeAt?: (x: number, y: number) => void;
  onConnectNodes?: (startNodeId: string, endNodeId: string) => void;
  onSetPendingStartNode?: (nodeId: string | null) => void;
  onAddNodalLoadAt?: (nodeId: string) => void;
  onAddMemberLoadAt?: (memberId: string, distA: number) => void;
  onUpdateUdlRange?: (loadId: string, a: number | undefined, b: number | undefined) => void;
  panOffset?: { dx: number; dy: number };
  zoom?: number;
  panMode?: boolean;
  onPanChange?: (next: { dx: number; dy: number }) => void;
}

const SingleFrameSvg: React.FC<SingleDiagramProps> = ({
  result,
  mode,
  isDark,
  tensionSideBmd,
  showReactions,
  showDeformLabels,
  deformSymbolic,
  deformAmp,
  width,
  height,
  compact = false,
  hoveredMemberId,
  onHoverMember,
  interactive = false,
  editTool = 'select',
  snapStep = 0.5,
  selection = null,
  pendingStartNodeId = null,
  onSelect,
  onMoveNode,
  onAddNodeAt,
  onConnectNodes,
  onSetPendingStartNode,
  onAddNodalLoadAt,
  onAddMemberLoadAt,
  onUpdateUdlRange,
  panOffset = { dx: 0, dy: 0 },
  zoom = 1,
  panMode = false,
  onPanChange,
}) => {
  const isEditableGeometry = interactive && mode === 'geometry' && !compact && !panMode;
  const canPanCanvas = Boolean(onPanChange && !compact);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [cursorWorld, setCursorWorld] = useState<{ x: number; y: number } | null>(null);
  const [dragState, setDragState] = useState<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    moved: boolean;
    curX: number;
    curY: number;
  } | null>(null);
  const [udlDragState, setUdlDragState] = useState<{
    loadId: string;
    memberId: string;
    end: 'start' | 'end';
    curA: number;
    curB: number;
  } | null>(null);
  const [panDragState, setPanDragState] = useState<{
    startClientX: number;
    startClientY: number;
    startDx: number;
    startDy: number;
    moved: boolean;
  } | null>(null);
  const suppressNextBgClickRef = useRef(false);

  const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = result.model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const padding = compact ? 52 : 90;
  const vp = useMemo(
    () => computeViewport(result.nodes, width, height, padding, panOffset, zoom),
    [result.nodes, width, height, padding, panOffset, zoom]
  );

  const snapCoord = (v: number): number => {
    if (!snapStep || snapStep <= 0) return Number(v.toFixed(2));
    return Number((Math.round(v / snapStep) * snapStep).toFixed(4));
  };

  const clientToWorldRaw = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const svgPt = pt.matrixTransform(ctm.inverse());
    return vp.toWorld(svgPt.x, svgPt.y);
  };

  const clientToWorld = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const raw = clientToWorldRaw(clientX, clientY);
    if (!raw) return null;
    return { x: snapCoord(raw.x), y: snapCoord(raw.y) };
  };

  const startPanDrag = (clientX: number, clientY: number) => {
    if (!canPanCanvas) return;
    setPanDragState({
      startClientX: clientX,
      startClientY: clientY,
      startDx: panOffset.dx,
      startDy: panOffset.dy,
      moved: false,
    });
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!canPanCanvas) return;
    // Middle-click pans in any mode; panMode pans with left-click anywhere
    if (e.button === 1 || (panMode && e.button === 0)) {
      e.preventDefault();
      startPanDrag(e.clientX, e.clientY);
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (panDragState && onPanChange) {
      const distPx = Math.hypot(
        e.clientX - panDragState.startClientX,
        e.clientY - panDragState.startClientY
      );
      if (panDragState.moved || distPx >= 4) {
        const ctm = svgRef.current?.getScreenCTM();
        const scaleX = ctm?.a || 1;
        const scaleY = ctm?.d || 1;
        const dx = panDragState.startDx + (e.clientX - panDragState.startClientX) / scaleX;
        const dy = panDragState.startDy + (e.clientY - panDragState.startClientY) / scaleY;
        if (!panDragState.moved) {
          suppressNextBgClickRef.current = true;
          setPanDragState((prev) => (prev ? { ...prev, moved: true } : null));
        }
        onPanChange({ dx, dy });
      }
      return;
    }

    if (!isEditableGeometry) return;
    const raw = clientToWorldRaw(e.clientX, e.clientY);
    if (!raw) return;
    const w = { x: snapCoord(raw.x), y: snapCoord(raw.y) };
    setCursorWorld(w);

    if (udlDragState) {
      const m = result.members.find((mem) => mem.memberId === udlDragState.memberId);
      if (m && m.length > 1e-6) {
        const sGx = m.samples[0].gx;
        const sGy = m.samples[0].gy;
        const projRaw = (raw.x - sGx) * m.cos + (raw.y - sGy) * m.sin;
        const proj = snapCoord(projRaw);
        const minSpan = Math.min(0.1, m.length * 0.05);
        let nextA = udlDragState.curA;
        let nextB = udlDragState.curB;
        if (udlDragState.end === 'start') {
          nextA = Math.max(0, Math.min(udlDragState.curB - minSpan, proj));
        } else {
          nextB = Math.min(m.length, Math.max(udlDragState.curA + minSpan, proj));
        }
        nextA = Number(nextA.toFixed(4));
        nextB = Number(nextB.toFixed(4));
        if (
          Math.abs(nextA - udlDragState.curA) > 1e-5 ||
          Math.abs(nextB - udlDragState.curB) > 1e-5
        ) {
          setUdlDragState((prev) => (prev ? { ...prev, curA: nextA, curB: nextB } : null));
          const isFull = nextA <= 1e-4 && nextB >= m.length - 1e-4;
          onUpdateUdlRange?.(
            udlDragState.loadId,
            isFull ? undefined : nextA,
            isFull ? undefined : nextB
          );
        }
      }
      return;
    }

    if (dragState) {
      const distPx = Math.hypot(
        e.clientX - dragState.startClientX,
        e.clientY - dragState.startClientY
      );
      if (dragState.moved || distPx >= 4) {
        // Prevent overlapping another node
        const collides = result.nodes.some(
          (n) =>
            n.nodeId !== dragState.nodeId && Math.hypot(n.x - w.x, n.y - w.y) < 0.05
        );
        if (!collides && (w.x !== dragState.curX || w.y !== dragState.curY)) {
          setDragState((prev) =>
            prev ? { ...prev, moved: true, curX: w.x, curY: w.y } : null
          );
          onMoveNode?.(dragState.nodeId, w.x, w.y);
        } else if (!dragState.moved) {
          setDragState((prev) => (prev ? { ...prev, moved: true } : null));
        }
      }
    }
  };

  const handleSvgPointerUp = () => {
    if (dragState) {
      setDragState(null);
    }
    if (udlDragState) {
      setUdlDragState(null);
    }
    if (panDragState) {
      setPanDragState(null);
    }
  };

  const handleSvgBackgroundClick = (e: React.MouseEvent<SVGRectElement>) => {
    if (suppressNextBgClickRef.current) {
      suppressNextBgClickRef.current = false;
      return;
    }
    if (!isEditableGeometry) return;
    if (editTool === 'add_node') {
      const w = clientToWorld(e.clientX, e.clientY);
      if (w) onAddNodeAt?.(w.x, w.y);
    } else if (editTool === 'add_member') {
      onSetPendingStartNode?.(null);
    } else {
      onSelect?.(null);
    }
  };

  const colors = {
    bg: isDark ? '#0B111E' : '#FFFFFF',
    grid: isDark ? '#253449' : '#E8EEF5',
    member: isDark ? '#E2E8F0' : '#1E293B',
    memberDim: isDark ? '#7A90AD' : '#94A3B8',
    supportStroke: isDark ? '#CBD5E1' : '#334155',
    supportFill: isDark ? '#1E293B' : '#E2E8F0',
    nodeFill: isDark ? '#0F172A' : '#FFFFFF',
    nodeStroke: isDark ? '#38BDF8' : '#0284C7',
    text: isDark ? '#F1F5F9' : '#0F172A',
    mutedText: isDark ? '#CBD5E1' : '#475569',
    load: isDark ? '#FB7185' : '#DC2626',
    pointLoad: isDark ? '#FBBF24' : '#D97706',
    reaction: isDark ? '#34D399' : '#059669',
    bmdPos: isDark ? '#38BDF8' : '#0284C7',
    bmdNeg: isDark ? '#FBBF24' : '#D97706',
    sfd: isDark ? '#C4B5FD' : '#7C3AED',
    afdTension: isDark ? '#38BDF8' : '#0284C7',
    afdComp: isDark ? '#FB7185' : '#E11D48',
    deformed: isDark ? '#38BDF8' : '#2563EB',
  };

  // Compute global peak magnitudes for consistent diagram scaling
  const peaks = useMemo(() => {
    let maxM = 0;
    let maxV = 0;
    let maxN = 0;
    let maxDisp = 0;
    for (const m of result.members) {
      for (const sp of m.samples) {
        if (Math.abs(sp.M) > maxM) maxM = Math.abs(sp.M);
        if (Math.abs(sp.V) > maxV) maxV = Math.abs(sp.V);
        if (Math.abs(sp.N) > maxN) maxN = Math.abs(sp.N);
        const d = Math.hypot(sp.u, sp.v);
        if (d > maxDisp) maxDisp = d;
      }
    }
    return {
      maxM: maxM || 1,
      maxV: maxV || 1,
      maxN: maxN || 1,
      maxDisp: maxDisp || 1,
    };
  }, [result.members]);

  // Nodes where a non-rigid internal joint symbol should be drawn directly on the node point
  // (either explicitly set on the node, or any non-rigid release shared by collinear members on the same axis)
  const nodeCenteredJoint = useMemo(() => {
    const priority: Record<MemberEndRelease, number> = {
      rigid: 0,
      semi_rigid: 1,
      hinge: 2,
      slide_axial: 3,
      slide_shear: 4,
      roller: 5,
    };
    const map = new Map<string, { kind: MemberEndRelease; angleDeg: number }>();
    for (const n of result.nodes) {
      const incidents = result.members.filter(
        (m) => m.startNodeId === n.nodeId || m.endNodeId === n.nodeId
      );
      const angleDeg = incidents[0] ? (incidents[0].angleRad * 180) / Math.PI : 0;
      if (n.internalJoint !== 'rigid') {
        map.set(n.nodeId, { kind: n.internalJoint, angleDeg });
        continue;
      }
      // Truss joint (all incident members are axial bars) or multi-member all-hinged joint:
      // draw a single centered pin circle at the node instead of per-member offset circles.
      if (
        incidents.length >= 1 &&
        (incidents.every((m) => m.isAxial) ||
          (incidents.length >= 2 &&
            incidents.every((m) => {
              const rel = m.startNodeId === n.nodeId ? m.releaseStart : m.releaseEnd;
              return rel === 'hinge';
            })))
      ) {
        map.set(n.nodeId, { kind: 'hinge', angleDeg });
        continue;
      }
      if (incidents.length >= 2) {
        const ref = incidents[0];
        const allCollinear = incidents.every(
          (m) => Math.abs(m.cos * ref.sin - m.sin * ref.cos) < 1e-3
        );
        if (allCollinear) {
          let bestRel: MemberEndRelease = 'rigid';
          for (const m of incidents) {
            const rel = m.startNodeId === n.nodeId ? m.releaseStart : m.releaseEnd;
            if (priority[rel] > priority[bestRel]) {
              bestRel = rel;
            }
          }
          if (bestRel !== 'rigid') {
            map.set(n.nodeId, { kind: bestRel, angleDeg });
          }
        }
      }
    }
    return map;
  }, [result.nodes, result.members]);

  const globalMaxDistLoad = useMemo(() => {
    let peak = 0;
    for (const ld of result.model.memberLoads) {
      if (ld.type === 'udl') {
        peak = Math.max(peak, Math.abs(ld.w));
      } else if (ld.type === 'linear') {
        peak = Math.max(peak, Math.abs(ld.w), Math.abs(ld.w2 ?? 0));
      }
    }
    return peak > 1e-6 ? peak : 1;
  }, [result.model.memberLoads]);

  const diagMaxPx = compact ? 34 : 56;
  const uid = `arrow-${mode}-${compact ? 'c' : 'f'}`;

  const renderMemberLoads = (m: MemberResult, loads: MemberLoad[]) => {
    const startPt = vp.toSvg(m.samples[0].gx, m.samples[0].gy);
    const endPt = vp.toSvg(
      m.samples[m.samples.length - 1].gx,
      m.samples[m.samples.length - 1].gy
    );

    return loads.map((ld) => {
      if (ld.type === 'udl' || ld.type === 'linear') {
        const w1 = ld.w;
        const w2 = ld.type === 'linear' ? (ld.w2 ?? 0) : ld.w;
        const udlIv =
          m.length > 1e-6
            ? getUdlInterval(ld, m.length)
            : { a: 0, b: m.length, isPartial: false };
        if (udlIv.b - udlIv.a <= 1e-6) return null;

        const tStart = m.length > 1e-6 ? udlIv.a / m.length : 0;
        const tEnd = m.length > 1e-6 ? udlIv.b / m.length : 1;
        const baseArrows = compact ? 5 : 7;
        const nArrows = Math.max(2, Math.round(baseArrows * Math.max(0.28, tEnd - tStart)));
        const maxArrowLen = compact ? 26 : 38;
        const minUdlArrowLen = compact ? 7 : 8;

        // Determine arrow direction in SVG coordinates (tip touches member)
        let dirSvgX = 0;
        let dirSvgY = 1; // default downward
        if (ld.direction === 'global_y' || ld.direction === 'global_y_proj') {
          dirSvgX = 0;
          dirSvgY = 1;
        } else if (ld.direction === 'global_x' || ld.direction === 'global_x_proj') {
          dirSvgX = 1;
          dirSvgY = 0;
        } else {
          // local -y = (sin, -cos) in global => SVG (sin, cos)
          dirSvgX = m.sin;
          dirSvgY = m.cos;
        }

        const isInclined = Math.abs(m.cos) > 1e-4 && Math.abs(m.sin) > 1e-4;
        const isYProj = ld.direction === 'global_y_proj' && isInclined;
        const isXProj = ld.direction === 'global_x_proj' && isInclined;
        const tailPts: Array<{ x: number; y: number }> = [];
        const arrows: React.ReactNode[] = [];

        const segStartPt = {
          x: startPt.x + (endPt.x - startPt.x) * tStart,
          y: startPt.y + (endPt.y - startPt.y) * tStart,
        };
        const segEndPt = {
          x: startPt.x + (endPt.x - startPt.x) * tEnd,
          y: startPt.y + (endPt.y - startPt.y) * tEnd,
        };
        const topY = Math.min(segStartPt.y, segEndPt.y);
        const botY = Math.max(segStartPt.y, segEndPt.y);
        const leftX = Math.min(segStartPt.x, segEndPt.x);
        const rightX = Math.max(segStartPt.x, segEndPt.x);

        for (let i = 0; i <= nArrows; i++) {
          const frac = i / nArrows;
          const t = tStart + (tEnd - tStart) * frac;
          const wVal = w1 + (w2 - w1) * frac;
          const px = startPt.x + (endPt.x - startPt.x) * t;
          const py = startPt.y + (endPt.y - startPt.y) * t;
          const rawLen = (Math.abs(wVal) / globalMaxDistLoad) * maxArrowLen;
          const effLen =
            ld.type === 'udl'
              ? Math.max(rawLen, minUdlArrowLen)
              : Math.abs(wVal) > 1e-6
                ? rawLen
                : 0;
          const sign = wVal >= 0 ? 1 : -1;
          let tx = px - dirSvgX * sign * effLen;
          let ty = py - dirSvgY * sign * effLen;
          if (isYProj) {
            tx = px;
            ty = sign >= 0 ? topY - Math.max(effLen, 8) : botY + Math.max(effLen, 8);
          } else if (isXProj) {
            tx = sign >= 0 ? leftX - Math.max(effLen, 8) : rightX + Math.max(effLen, 8);
            ty = py;
          }
          tailPts.push({ x: tx, y: ty });
          if (Math.abs(wVal) > 1e-6 && (effLen >= 4.5 || isYProj || isXProj)) {
            arrows.push(
              <line
                key={i}
                x1={tx}
                y1={ty}
                x2={px - dirSvgX * sign * 3}
                y2={py - dirSvgY * sign * 3}
                stroke={colors.load}
                strokeWidth={1.4}
                markerEnd={`url(#${uid}-load)`}
              />
            );
          }
        }

        const midIdx = Math.floor(nArrows / 2);
        const labelPt = tailPts[midIdx];
        const midSign = w1 + w2 >= 0 ? 1 : -1;
        const projSuffix =
          ld.direction === 'global_y_proj' || ld.direction === 'global_x_proj' ? ' (投影)' : '';
        const rangeSuffix = udlIv.isPartial
          ? ` [${fmtNum(udlIv.a, 1)}~${fmtNum(udlIv.b, 1)}m]`
          : '';
        const labelTxt =
          ld.type === 'udl'
            ? `${getLoadDisplayLabel(w1, ld.wExpr, `${fUnit}/m`)}${projSuffix}${rangeSuffix}`
            : `${getLoadDisplayLabel(w1, ld.wExpr, `${fUnit}/m`)}→${getLoadDisplayLabel(w2, ld.w2Expr, `${fUnit}/m`)}${projSuffix}${rangeSuffix}`;

        const isLoadFocused = isEditableGeometry && selection?.focusLoadId === ld.id;
        const loadStroke = isLoadFocused ? (isDark ? '#A78BFA' : '#7C3AED') : colors.load;
        const canClickLoad =
          isEditableGeometry && (editTool === 'select' || editTool === 'add_member_load');

        return (
          <g
            key={ld.id}
            className={canClickLoad ? 'cursor-pointer' : undefined}
            onClick={(ev) => {
              if (!canClickLoad) return;
              ev.stopPropagation();
              onSelect?.({ kind: 'member', id: m.memberId, focusLoadId: ld.id });
            }}
          >
            {canClickLoad && (
              <polyline
                points={tailPts.map((p) => `${p.x},${p.y}`).join(' ')}
                fill="none"
                stroke="transparent"
                strokeWidth={16}
              />
            )}
            <polyline
              points={tailPts.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke={loadStroke}
              strokeWidth={isLoadFocused ? 2.4 : 1.4}
            />
            {arrows}
            {!compact && (
              <text
                x={labelPt.x - dirSvgX * midSign * 10}
                y={labelPt.y - dirSvgY * midSign * 8 + (dirSvgY * midSign < 0 ? 4 : 0)}
                textAnchor="middle"
                fill={loadStroke}
                fontSize={11}
                fontWeight={isLoadFocused ? 800 : 600}
                className="font-mono"
              >
                {labelTxt}
              </text>
            )}
            {/* Draggable start (a) & end (b) endpoint handles for UDL & linear loads in edit mode */}
            {canClickLoad && tailPts.length >= 2 && (
              <>
                {(
                  [
                    {
                      end: 'start' as const,
                      pt: tailPts[0],
                      val: udlIv.a,
                      label: `a=${fmtNum(udlIv.a, 2)}m`,
                    },
                    {
                      end: 'end' as const,
                      pt: tailPts[tailPts.length - 1],
                      val: udlIv.b,
                      label: `b=${fmtNum(udlIv.b, 2)}m`,
                    },
                  ] as const
                ).map((h) => {
                  const isDraggingThis =
                    udlDragState?.loadId === ld.id && udlDragState.end === h.end;
                  return (
                    <g
                      key={h.end}
                      className="cursor-ew-resize"
                      onPointerDown={(ev) => {
                        ev.stopPropagation();
                        onSelect?.({ kind: 'member', id: m.memberId, focusLoadId: ld.id });
                        setUdlDragState({
                          loadId: ld.id,
                          memberId: m.memberId,
                          end: h.end,
                          curA: udlIv.a,
                          curB: udlIv.b,
                        });
                      }}
                      onClick={(ev) => ev.stopPropagation()}
                    >
                      <circle cx={h.pt.x} cy={h.pt.y} r={13} fill="transparent" />
                      <rect
                        x={h.pt.x - (isDraggingThis ? 5 : 4)}
                        y={h.pt.y - (isDraggingThis ? 5 : 4)}
                        width={isDraggingThis ? 10 : 8}
                        height={isDraggingThis ? 10 : 8}
                        rx={2}
                        fill={isDraggingThis ? '#7C3AED' : loadStroke}
                        stroke={colors.bg}
                        strokeWidth={1.5}
                      />
                      {isDraggingThis && (
                        <text
                          x={h.pt.x}
                          y={h.pt.y - 12}
                          textAnchor="middle"
                          fill={isDark ? '#C4B5FD' : '#6D28D9'}
                          fontSize={10.5}
                          fontWeight={800}
                          className="font-mono"
                          pointerEvents="none"
                        >
                          {h.label}
                        </text>
                      )}
                    </g>
                  );
                })}
              </>
            )}
          </g>
        );
      }

      if (ld.type === 'point') {
        const a = Math.max(0, Math.min(m.length, ld.a ?? m.length / 2));
        const t = a / m.length;
        const px = startPt.x + (endPt.x - startPt.x) * t;
        const py = startPt.y + (endPt.y - startPt.y) * t;
        const sign = ld.w >= 0 ? 1 : -1;
        let dirSvgX = 0;
        let dirSvgY = 1;
        if (ld.direction === 'global_x' || ld.direction === 'global_x_proj') {
          dirSvgX = 1;
          dirSvgY = 0;
        } else if (ld.direction === 'local_perp') {
          dirSvgX = m.sin;
          dirSvgY = m.cos;
        }
        const len = compact ? 28 : 42;
        const tx = px - dirSvgX * sign * len;
        const ty = py - dirSvgY * sign * len;
        const isLoadFocused = isEditableGeometry && selection?.focusLoadId === ld.id;
        const loadStroke = isLoadFocused ? (isDark ? '#A78BFA' : '#7C3AED') : colors.pointLoad;
        const canClickLoad =
          isEditableGeometry && (editTool === 'select' || editTool === 'add_member_load');
        return (
          <g
            key={ld.id}
            className={canClickLoad ? 'cursor-pointer' : undefined}
            onClick={(ev) => {
              if (!canClickLoad) return;
              ev.stopPropagation();
              onSelect?.({ kind: 'member', id: m.memberId, focusLoadId: ld.id });
            }}
          >
            {canClickLoad && (
              <line
                x1={tx}
                y1={ty}
                x2={px - dirSvgX * sign * 3}
                y2={py - dirSvgY * sign * 3}
                stroke="transparent"
                strokeWidth={16}
              />
            )}
            <line
              x1={tx}
              y1={ty}
              x2={px - dirSvgX * sign * 3}
              y2={py - dirSvgY * sign * 3}
              stroke={loadStroke}
              strokeWidth={isLoadFocused ? 3.2 : 2.4}
              markerEnd={`url(#${uid}-${isLoadFocused ? 'load-focus' : 'point-load'})`}
            />
            {!compact && (
              <text
                x={tx - dirSvgX * sign * 8}
                y={ty - dirSvgY * sign * 8}
                textAnchor="middle"
                fill={loadStroke}
                fontSize={11}
                fontWeight={isLoadFocused ? 800 : 700}
                className="font-mono"
              >
                {getLoadDisplayLabel(ld.w, ld.wExpr, fUnit, true)}
              </text>
            )}
          </g>
        );
      }

      if (ld.type === 'uniform_moment') {
        if (Math.abs(ld.w) <= 1e-6) return null;
        // Model uniform_moment ld.w is CW+ -> ccw is false when ld.w > 0
        const ccw = ld.w < 0;
        const umIv = getUdlInterval(ld, m.length);
        if (umIv.b - umIv.a <= 1e-6) return null;
        const tStart = m.length > 1e-6 ? umIv.a / m.length : 0;
        const tEnd = m.length > 1e-6 ? umIv.b / m.length : 1;
        const umStartPt = {
          x: startPt.x + (endPt.x - startPt.x) * tStart,
          y: startPt.y + (endPt.y - startPt.y) * tStart,
        };
        const umEndPt = {
          x: startPt.x + (endPt.x - startPt.x) * tEnd,
          y: startPt.y + (endPt.y - startPt.y) * tEnd,
        };
        const segPx = Math.hypot(umEndPt.x - umStartPt.x, umEndPt.y - umStartPt.y);

        const memAngleSvg = Math.atan2(-m.sin, m.cos);
        const arcR = compact ? 7.5 : 9.5;
        const arc = computeAwayMomentArc([memAngleSvg, memAngleSvg + Math.PI], arcR, ccw, false);
        const spacingPx = compact ? 15 : 18;
        const nArcs = Math.max(2, Math.min(48, Math.round(segPx / spacingPx)));
        const midPtX = 0.5 * (umStartPt.x + umEndPt.x);
        const midPtY = 0.5 * (umStartPt.y + umEndPt.y);
        const labelDist = Math.hypot(arc.labelX, arc.labelY) || 1;
        const labelPad = compact ? 4 : 8;
        const lx = midPtX + arc.labelX * ((labelDist + labelPad) / labelDist);
        const ly = midPtY + arc.labelY * ((labelDist + labelPad) / labelDist);
        const handleOffX = (arc.labelX / labelDist) * (arcR + 3);
        const handleOffY = (arc.labelY / labelDist) * (arcR + 3);
        const isLoadFocused = isEditableGeometry && selection?.focusLoadId === ld.id;
        const loadStroke = isLoadFocused ? (isDark ? '#A78BFA' : '#7C3AED') : colors.load;
        const canClickLoad =
          isEditableGeometry && (editTool === 'select' || editTool === 'add_member_load');
        const rangeSuffix = umIv.isPartial
          ? ` [${fmtNum(umIv.a, 1)}~${fmtNum(umIv.b, 1)}m]`
          : '';

        return (
          <g
            key={ld.id}
            className={canClickLoad ? 'cursor-pointer' : undefined}
            onClick={(ev) => {
              if (!canClickLoad) return;
              ev.stopPropagation();
              onSelect?.({ kind: 'member', id: m.memberId, focusLoadId: ld.id });
            }}
          >
            {canClickLoad && (
              <line
                x1={umStartPt.x + handleOffX}
                y1={umStartPt.y + handleOffY}
                x2={umEndPt.x + handleOffX}
                y2={umEndPt.y + handleOffY}
                stroke="transparent"
                strokeWidth={18}
              />
            )}
            {/* Subtle connecting guide line along the active interval [a, b] */}
            <line
              x1={umStartPt.x + handleOffX}
              y1={umStartPt.y + handleOffY}
              x2={umEndPt.x + handleOffX}
              y2={umEndPt.y + handleOffY}
              stroke={loadStroke}
              strokeOpacity={0.35}
              strokeWidth={1}
              strokeDasharray="3 2"
            />
            {Array.from({ length: nArcs }, (_, i) => {
              const frac = (i + 0.5) / nArcs;
              const px = umStartPt.x + (umEndPt.x - umStartPt.x) * frac;
              const py = umStartPt.y + (umEndPt.y - umStartPt.y) * frac;
              return (
                <g key={i} transform={`translate(${px}, ${py})`}>
                  <path
                    d={arc.d}
                    fill="none"
                    stroke={loadStroke}
                    strokeWidth={isLoadFocused ? 2.2 : 1.5}
                    strokeLinecap="round"
                    markerEnd={`url(#${uid}-load)`}
                  />
                </g>
              );
            })}
            {!compact && (
              <text
                x={lx}
                y={ly}
                textAnchor={arc.textAnchor}
                fill={loadStroke}
                fontSize={11}
                fontWeight={isLoadFocused ? 800 : 700}
                className="font-mono"
              >
                {getLoadDisplayLabel(ld.w, ld.wExpr, `${mUnit}/m`, true)} {ld.w >= 0 ? '↻' : '↺'}
                {rangeSuffix}
              </text>
            )}
            {/* Draggable start (a) & end (b) endpoint handles for uniform_moment in edit mode */}
            {canClickLoad && (
              <>
                {(
                  [
                    {
                      end: 'start' as const,
                      pt: { x: umStartPt.x + handleOffX, y: umStartPt.y + handleOffY },
                      label: `a=${fmtNum(umIv.a, 2)}m`,
                    },
                    {
                      end: 'end' as const,
                      pt: { x: umEndPt.x + handleOffX, y: umEndPt.y + handleOffY },
                      label: `b=${fmtNum(umIv.b, 2)}m`,
                    },
                  ] as const
                ).map((h) => {
                  const isDraggingThis =
                    udlDragState?.loadId === ld.id && udlDragState.end === h.end;
                  return (
                    <g
                      key={h.end}
                      className="cursor-ew-resize"
                      onPointerDown={(ev) => {
                        ev.stopPropagation();
                        onSelect?.({ kind: 'member', id: m.memberId, focusLoadId: ld.id });
                        setUdlDragState({
                          loadId: ld.id,
                          memberId: m.memberId,
                          end: h.end,
                          curA: umIv.a,
                          curB: umIv.b,
                        });
                      }}
                      onClick={(ev) => ev.stopPropagation()}
                    >
                      <circle cx={h.pt.x} cy={h.pt.y} r={13} fill="transparent" />
                      <rect
                        x={h.pt.x - (isDraggingThis ? 5 : 4)}
                        y={h.pt.y - (isDraggingThis ? 5 : 4)}
                        width={isDraggingThis ? 10 : 8}
                        height={isDraggingThis ? 10 : 8}
                        rx={2}
                        fill={isDraggingThis ? '#7C3AED' : loadStroke}
                        stroke={colors.bg}
                        strokeWidth={1.5}
                      />
                      {isDraggingThis && (
                        <text
                          x={h.pt.x}
                          y={h.pt.y - 12}
                          textAnchor="middle"
                          fill={isDark ? '#C4B5FD' : '#6D28D9'}
                          fontSize={10.5}
                          fontWeight={800}
                          className="font-mono"
                          pointerEvents="none"
                        >
                          {h.label}
                        </text>
                      )}
                    </g>
                  );
                })}
              </>
            )}
          </g>
        );
      }

      // Concentrated moment (drawn cleanly on the open side away from the member axis; CW+ convention)
      const a = Math.max(0, Math.min(m.length, ld.a ?? m.length / 2));
      const t = a / m.length;
      const px = startPt.x + (endPt.x - startPt.x) * t;
      const py = startPt.y + (endPt.y - startPt.y) * t;
      const ccw = ld.w < 0;
      const memAngleSvg = Math.atan2(-m.sin, m.cos);
      const arc = computeAwayMomentArc([memAngleSvg, memAngleSvg + Math.PI], 15, ccw, false);
      const isLoadFocused = isEditableGeometry && selection?.focusLoadId === ld.id;
      const loadStroke = isLoadFocused ? (isDark ? '#A78BFA' : '#7C3AED') : colors.load;
      const canClickLoad =
        isEditableGeometry && (editTool === 'select' || editTool === 'add_member_load');
      return (
        <g
          key={ld.id}
          transform={`translate(${px}, ${py})`}
          className={canClickLoad ? 'cursor-pointer' : undefined}
          onClick={(ev) => {
            if (!canClickLoad) return;
            ev.stopPropagation();
            onSelect?.({ kind: 'member', id: m.memberId, focusLoadId: ld.id });
          }}
        >
          {canClickLoad && <circle cx={0} cy={0} r={18} fill="transparent" />}
          <path
            d={arc.d}
            fill="none"
            stroke={loadStroke}
            strokeWidth={isLoadFocused ? 2.8 : 2}
            strokeLinecap="round"
            markerEnd={`url(#${uid}-load)`}
          />
          {!compact && (
            <text
              x={arc.labelX}
              y={arc.labelY}
              textAnchor={arc.textAnchor}
              fill={loadStroke}
              fontSize={11}
              fontWeight={isLoadFocused ? 800 : 700}
              className="font-mono"
            >
              {getLoadDisplayLabel(ld.w, ld.wExpr, mUnit, true)} {ld.w >= 0 ? '↻' : '↺'}
            </text>
          )}
        </g>
      );
    });
  };

  const renderDiagramForMember = (m: MemberResult) => {
    // Local +y in global coords = (-sin, cos), so in SVG coords = (-sin, -cos)
    // Local -y in SVG coords = (sin, cos)
    const nySvgX = -m.sin;
    const nySvgY = -m.cos;

    if (mode === 'deformed') {
      const targetMaxPx = (compact ? 26 : 44) * deformAmp;
      const factor = targetMaxPx / peaks.maxDisp;
      const pts = m.samples.map((sp) => {
        const base = vp.toSvg(sp.gx, sp.gy);
        return `${base.x + sp.ux * factor},${base.y - sp.uy * factor}`;
      });

      // Annotate interior peak deflection when significant inside the span (e.g., midspan beam sag)
      const peakDef = m.maxAbsDeflection;
      const isInteriorPeak =
        peakDef.x > m.length * 0.08 &&
        peakDef.x < m.length * 0.92 &&
        Math.abs(peakDef.v) > 1e-9;
      let peakAnnot: React.ReactNode = null;
      if (!compact && showDeformLabels && isInteriorPeak) {
        const pkBase = vp.toSvg(
          m.samples[0].gx + peakDef.x * m.cos,
          m.samples[0].gy + peakDef.x * m.sin
        );
        const pkX = pkBase.x + peakDef.ux * factor;
        const pkY = pkBase.y - peakDef.uy * factor;
        const offSign = peakDef.v >= 0 ? 1 : -1;
        const lx = pkX + nySvgX * offSign * 14;
        const ly = pkY + nySvgY * offSign * 14;
        const vText = deformSymbolic
          ? `v=${fmtNum(peakDef.v * result.model.baseEI, 2)}/EI₀`
          : `v=${fmtNum(peakDef.v * 1000, 2)} mm`;
        peakAnnot = (
          <g>
            <circle cx={pkX} cy={pkY} r={3.4} fill={colors.deformed} stroke={colors.bg} strokeWidth={1.2} />
            <text
              x={lx}
              y={ly + 3}
              textAnchor="middle"
              fill={isDark ? '#7DD3FC' : colors.deformed}
              fontSize={10.5}
              fontWeight={700}
              stroke={colors.bg}
              strokeWidth={3}
              paintOrder="stroke"
              className="font-mono"
            >
              {vText}
            </text>
          </g>
        );
      }

      if (m.isSlack) {
        return (
          <g key={`def-${m.memberId}`}>
            <polyline
              points={pts.join(' ')}
              fill="none"
              stroke={isDark ? '#94A3B8' : '#94A3B8'}
              strokeWidth={compact ? 1.5 : 1.8}
              strokeDasharray="4 4"
              strokeLinecap="round"
              opacity={isDark ? 0.85 : 0.75}
            />
          </g>
        );
      }

      return (
        <g key={`def-${m.memberId}`}>
          <polyline
            points={pts.join(' ')}
            fill="none"
            stroke={colors.deformed}
            strokeWidth={compact ? 2.2 : 2.8}
            strokeLinecap="round"
          />
          {peakAnnot}
        </g>
      );
    }

    if (m.isSlack) {
      if (mode === 'afd' && !compact) {
        const s0 = vp.toSvg(m.samples[0].gx, m.samples[0].gy);
        const e0 = vp.toSvg(
          m.samples[m.samples.length - 1].gx,
          m.samples[m.samples.length - 1].gy
        );
        const mx0 = (s0.x + e0.x) / 2;
        const my0 = (s0.y + e0.y) / 2;
        return (
          <g key={`diag-slack-${m.memberId}`} pointerEvents="none">
            <text
              x={mx0 - m.sin * 12}
              y={my0 - m.cos * 12}
              textAnchor="middle"
              fill={isDark ? '#94A3B8' : '#64748B'}
              fontSize={10.5}
              fontWeight={700}
              stroke={colors.bg}
              strokeWidth={3}
              paintOrder="stroke"
              className="font-mono"
            >
              鬆弛 N=0
            </text>
          </g>
        );
      }
      return null;
    }

    const isBmd = mode === 'bmd';
    const isSfd = mode === 'sfd';
    const maxVal = isBmd ? peaks.maxM : isSfd ? peaks.maxV : peaks.maxN;
    const scalePx = diagMaxPx / maxVal;

    // For BMD:
    // Tension side: positive M (sagging, tension at local -y) -> offset along local -y = (-nySvgX, -nySvgY)
    // Compression side: positive M -> offset along local +y = (nySvgX, nySvgY)
    const dirMult = isBmd ? (tensionSideBmd ? -1 : 1) : 1;

    const getVal = (sp: (typeof m.samples)[number]) =>
      isBmd ? sp.M : isSfd ? sp.V : sp.N;

    const startBase = vp.toSvg(m.samples[0].gx, m.samples[0].gy);
    const endBase = vp.toSvg(
      m.samples[m.samples.length - 1].gx,
      m.samples[m.samples.length - 1].gy
    );

    const curvePts = m.samples.map((sp) => {
      const base = vp.toSvg(sp.gx, sp.gy);
      const val = getVal(sp);
      const off = val * scalePx * dirMult;
      return {
        x: base.x + nySvgX * off,
        y: base.y + nySvgY * off,
        val,
        sp,
      };
    });

    const polyStr = [
      `${startBase.x},${startBase.y}`,
      ...curvePts.map((p) => `${p.x},${p.y}`),
      `${endBase.x},${endBase.y}`,
    ].join(' ');

    const avgVal =
      m.samples.reduce((acc, sp) => acc + getVal(sp), 0) / Math.max(m.samples.length, 1);
    const strokeColor = isBmd
      ? avgVal >= 0
        ? colors.bmdPos
        : colors.bmdNeg
      : isSfd
        ? colors.sfd
        : avgVal >= 0
          ? colors.afdTension
          : colors.afdComp;

    // Key annotation points: endpoints, all interior local extrema/plateaus, and jump discontinuities
    const txSvgX = m.cos;
    const txSvgY = -m.sin;
    const diagramKind = isBmd ? 'M' : isSfd ? 'V' : 'N';
    const annotationPicks = pickDiagramAnnotationIndices(m.samples, m.length, diagramKind);

    return (
      <g key={`diag-${m.memberId}`}>
        <polygon
          points={polyStr}
          fill={strokeColor}
          fillOpacity={isDark ? 0.22 : 0.16}
          stroke={strokeColor}
          strokeWidth={1.7}
          strokeLinejoin="round"
        />
        {!compact &&
          annotationPicks.map(({ index: idx, side, isExtremum }) => {
            const pt = curvePts[idx];
            if (!pt || Math.abs(pt.val) < 1e-4) return null;
            const sign = pt.val * dirMult >= 0 ? 1 : -1;
            const tangentShift = side === 'left' ? -12 : side === 'right' ? 12 : 0;
            const normalDist = isExtremum ? 13 : 11;
            const lx = pt.x + nySvgX * sign * normalDist + txSvgX * tangentShift;
            const ly = pt.y + nySvgY * sign * normalDist + txSvgY * tangentShift;
            return (
              <g key={idx}>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isExtremum ? 3 : 2.5}
                  fill={strokeColor}
                />
                <text
                  x={lx}
                  y={ly + 3}
                  textAnchor="middle"
                  fill={colors.text}
                  stroke={colors.bg}
                  strokeWidth={3}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  fontSize={10.5}
                  fontWeight={isExtremum ? 700 : 600}
                  className="font-mono"
                >
                  {fmtNum(pt.val, 2)}
                </text>
              </g>
            );
          })}
      </g>
    );
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      onPointerDown={handleSvgPointerDown}
      onPointerMove={handleSvgPointerMove}
      onPointerUp={handleSvgPointerUp}
      onPointerCancel={handleSvgPointerUp}
      onPointerLeave={() => {
        setCursorWorld(null);
        if (dragState) setDragState(null);
        if (udlDragState) setUdlDragState(null);
        if (panDragState) setPanDragState(null);
      }}
      className={`h-auto w-full select-none rounded-lg ${
        panDragState?.moved
          ? 'cursor-grabbing'
          : panMode
            ? 'cursor-grab'
            : isEditableGeometry && editTool === 'add_node'
              ? 'cursor-crosshair'
              : canPanCanvas && !isEditableGeometry
                ? 'cursor-grab'
                : ''
      }`}
      style={{
        backgroundColor: colors.bg,
        touchAction: isEditableGeometry || canPanCanvas ? 'none' : undefined,
      }}
      role="img"
      aria-label={`平面剛架 ${mode} 圖`}
    >
      <defs>
        <marker
          id={`${uid}-load`}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill={colors.load} />
        </marker>
        <marker
          id={`${uid}-point-load`}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill={colors.pointLoad} />
        </marker>
        <marker
          id={`${uid}-load-focus`}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill={isDark ? '#A78BFA' : '#7C3AED'} />
        </marker>
        <marker
          id={`${uid}-react`}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill={colors.reaction} />
        </marker>
        <pattern
          id={`${uid}-grid`}
          width="28"
          height="28"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M 28 0 L 0 0 0 28"
            fill="none"
            stroke={colors.grid}
            strokeWidth="1"
          />
        </pattern>
      </defs>

      {/* Subtle blueprint grid (clickable & drag-to-pan background) */}
      <rect
        width={width}
        height={height}
        fill={`url(#${uid}-grid)`}
        onPointerDown={(e) => {
          if (!canPanCanvas || e.button !== 0) return;
          // Allow left-drag on empty background to pan when not placing nodes/members/loads
          if (!isEditableGeometry || editTool === 'select') {
            startPanDrag(e.clientX, e.clientY);
          }
        }}
        onClick={handleSvgBackgroundClick}
      />

      {/* World-coordinate snap grid in interactive geometry mode */}
      {isEditableGeometry &&
        (() => {
          const step = snapStep > 0 ? Math.max(snapStep, 0.5) : 1;
          const topLeft = vp.toWorld(0, 0);
          const botRight = vp.toWorld(width, height);
          const xStart = Math.floor(topLeft.x / step) * step;
          const xEnd = Math.ceil(botRight.x / step) * step;
          const yStart = Math.floor(botRight.y / step) * step;
          const yEnd = Math.ceil(topLeft.y / step) * step;
          const lines: React.ReactNode[] = [];
          const maxLines = 80;
          if ((xEnd - xStart) / step <= maxLines) {
            for (let x = xStart; x <= xEnd + 1e-6; x += step) {
              const sx = vp.toSvg(x, 0).x;
              const isMajor = Math.abs(x - Math.round(x)) < 1e-4;
              lines.push(
                <line
                  key={`gx-${x.toFixed(3)}`}
                  x1={sx}
                  y1={0}
                  x2={sx}
                  y2={height}
                  stroke={isDark ? '#4B6384' : '#CBD5E1'}
                  strokeOpacity={isMajor ? (isDark ? 0.62 : 0.55) : isDark ? 0.3 : 0.25}
                  strokeWidth={isMajor ? 1.0 : 0.65}
                  pointerEvents="none"
                />
              );
            }
          }
          if ((yEnd - yStart) / step <= maxLines) {
            for (let y = yStart; y <= yEnd + 1e-6; y += step) {
              const sy = vp.toSvg(0, y).y;
              const isMajor = Math.abs(y - Math.round(y)) < 1e-4;
              lines.push(
                <line
                  key={`gy-${y.toFixed(3)}`}
                  x1={0}
                  y1={sy}
                  x2={width}
                  y2={sy}
                  stroke={isDark ? '#4B6384' : '#CBD5E1'}
                  strokeOpacity={isMajor ? (isDark ? 0.62 : 0.55) : isDark ? 0.3 : 0.25}
                  strokeWidth={isMajor ? 1.0 : 0.65}
                  pointerEvents="none"
                />
              );
            }
          }
          return <g pointerEvents="none">{lines}</g>;
        })()}

      {/* Internal force / Deformed overlays */}
      {mode !== 'geometry' && result.members.map((m) => renderDiagramForMember(m))}

      {/* Base Frame Members */}
      {result.members.map((m) => {
        const s = vp.toSvg(m.samples[0].gx, m.samples[0].gy);
        const e = vp.toSvg(
          m.samples[m.samples.length - 1].gx,
          m.samples[m.samples.length - 1].gy
        );
        const isHover = hoveredMemberId === m.memberId;
        const isSelected =
          isEditableGeometry && selection?.kind === 'member' && selection.id === m.memberId;
        const mx = (s.x + e.x) / 2;
        const my = (s.y + e.y) / 2;
        // Offset member label slightly away from member
        const labelOffX = -m.sin * 14;
        const labelOffY = -m.cos * 14;

        return (
          <g
            key={m.memberId}
            onMouseEnter={() => onHoverMember?.(m.memberId)}
            onMouseLeave={() => onHoverMember?.(null)}
            onClick={(ev) => {
              if (!isEditableGeometry) return;
              if (editTool === 'add_member_load') {
                ev.stopPropagation();
                const w = clientToWorld(ev.clientX, ev.clientY);
                let distA = m.length / 2;
                if (w) {
                  const sGx = m.samples[0].gx;
                  const sGy = m.samples[0].gy;
                  const proj = (w.x - sGx) * m.cos + (w.y - sGy) * m.sin;
                  distA = Math.max(0, Math.min(m.length, snapCoord(proj)));
                }
                onAddMemberLoadAt?.(m.memberId, distA);
                return;
              }
              if (editTool !== 'select') return;
              ev.stopPropagation();
              onSelect?.({ kind: 'member', id: m.memberId });
            }}
            className="cursor-pointer"
          >
            {/* Selection halo in interactive geometry mode */}
            {isSelected && (
              <line
                x1={s.x}
                y1={s.y}
                x2={e.x}
                y2={e.y}
                stroke={isDark ? '#38BDF8' : '#2563EB'}
                strokeOpacity={0.32}
                strokeWidth={11}
                strokeLinecap="round"
              />
            )}
            {/* Invisible hit target */}
            <line
              x1={s.x}
              y1={s.y}
              x2={e.x}
              y2={e.y}
              stroke="transparent"
              strokeWidth={16}
            />
            <line
              x1={s.x}
              y1={s.y}
              x2={e.x}
              y2={e.y}
              stroke={
                isSelected
                  ? isDark
                    ? '#38BDF8'
                    : '#2563EB'
                  : isHover
                    ? colors.nodeStroke
                    : m.isSlack
                      ? isDark
                        ? '#64748B'
                        : '#94A3B8'
                      : m.tensionOnly && mode !== 'deformed'
                        ? isDark
                          ? '#22D3EE'
                          : '#0891B2'
                        : mode === 'deformed'
                          ? colors.memberDim
                          : colors.member
              }
              strokeWidth={
                isSelected || isHover
                  ? 4.6
                  : mode === 'deformed'
                    ? 1.8
                    : m.isSlack
                      ? compact
                        ? 1.7
                        : 2.1
                      : m.tensionOnly
                        ? compact
                          ? 2.2
                          : 2.8
                        : m.isRigid
                          ? compact
                            ? 3.8
                            : 5.0
                          : compact
                            ? 2.5
                            : 3.2
              }
              strokeDasharray={
                m.isSlack ? '6 4' : mode === 'deformed' ? '5 4' : undefined
              }
              strokeOpacity={m.isSlack && !isSelected && !isHover ? 0.72 : 1}
              strokeLinecap="round"
            />
            {/* Member-end internal releases (drawn flush against the joint when the node isn't already drawing a centered joint symbol) */}
            {(() => {
              const segLenPx = Math.hypot(e.x - s.x, e.y - s.y);
              const symScale = compact ? 0.8 : 1;
              const getFlushOffsetPx = (rel: MemberEndRelease): number => {
                if (rel === 'hinge') return 6.0 * symScale;
                if (rel === 'semi_rigid') return 17.5 * symScale;
                if (rel === 'slide_shear') return 7.5 * symScale;
                if (rel === 'slide_axial') return 8.2 * symScale;
                if (rel === 'roller') return 10.8 * symScale;
                return 0;
              };
              const getOffFrac = (rel: MemberEndRelease) =>
                segLenPx > 1e-3 ? Math.min(0.25, getFlushOffsetPx(rel) / segLenPx) : 0.05;
              const angleDeg = (m.angleRad * 180) / Math.PI;
              const showStartRel =
                m.releaseStart !== 'rigid' && !nodeCenteredJoint.has(m.startNodeId);
              const showEndRel =
                m.releaseEnd !== 'rigid' && !nodeCenteredJoint.has(m.endNodeId);
              const startFrac = getOffFrac(m.releaseStart);
              const endFrac = getOffFrac(m.releaseEnd);
              const sxRel = s.x + (e.x - s.x) * startFrac;
              const syRel = s.y + (e.y - s.y) * startFrac;
              const exRel = e.x - (e.x - s.x) * endFrac;
              const eyRel = e.y - (e.y - s.y) * endFrac;
              // Perpendicular offset for compact kθ label on semi-rigid member ends
              const nxRel = segLenPx > 1e-3 ? -(e.y - s.y) / segLenPx : 0;
              const nyRel = segLenPx > 1e-3 ? (e.x - s.x) / segLenPx : -1;
              const kLabelOff = 22;
              return (
                <>
                  {showStartRel && (
                    <>
                      <InternalJointSymbol
                        kind={m.releaseStart}
                        x={sxRel}
                        y={syRel}
                        angleDeg={angleDeg}
                        stroke={colors.member}
                        bg={colors.bg}
                        compact={compact}
                      />
                      {mode === 'geometry' &&
                        !compact &&
                        m.releaseStart === 'semi_rigid' &&
                        m.semiRigidKthetaStart && (
                          <text
                            x={sxRel + nxRel * kLabelOff}
                            y={syRel + nyRel * kLabelOff + 3}
                            textAnchor="middle"
                            fill={isDark ? '#FBBF24' : '#B45309'}
                            fontSize={9}
                            fontWeight={700}
                            className="font-mono"
                            pointerEvents="none"
                          >
                            kθ={fmtNum(m.semiRigidKthetaStart, 0)}
                          </text>
                        )}
                    </>
                  )}
                  {showEndRel && (
                    <>
                      <InternalJointSymbol
                        kind={m.releaseEnd}
                        x={exRel}
                        y={eyRel}
                        angleDeg={angleDeg}
                        stroke={colors.member}
                        bg={colors.bg}
                        compact={compact}
                      />
                      {mode === 'geometry' &&
                        !compact &&
                        m.releaseEnd === 'semi_rigid' &&
                        m.semiRigidKthetaEnd && (
                          <text
                            x={exRel + nxRel * kLabelOff}
                            y={eyRel + nyRel * kLabelOff + 3}
                            textAnchor="middle"
                            fill={isDark ? '#FBBF24' : '#B45309'}
                            fontSize={9}
                            fontWeight={700}
                            className="font-mono"
                            pointerEvents="none"
                          >
                            kθ={fmtNum(m.semiRigidKthetaEnd, 0)}
                          </text>
                        )}
                    </>
                  )}
                </>
              );
            })()}
            {mode === 'geometry' && !compact && (
              <text
                x={mx + labelOffX}
                y={my + labelOffY}
                textAnchor="middle"
                fill={
                  m.isSlack
                    ? isDark
                      ? '#94A3B8'
                      : '#64748B'
                    : m.tensionOnly
                      ? isDark
                        ? '#22D3EE'
                        : '#0E7490'
                      : colors.mutedText
                }
                fontSize={result.truss?.applicable ? 10.5 : 11}
                fontWeight={m.tensionOnly ? 700 : 600}
                className="font-mono"
              >
                {result.truss?.applicable
                  ? `${m.memberId}${
                      m.tensionOnly ? (m.isSlack ? ' [鬆弛]' : ' [只拉]') : ''
                    }${Math.abs(m.aRel - 1) > 1e-4 ? ` (${fmtNum(m.aRel, 2)}A)` : ''}`
                  : `${m.memberId} (${
                      m.tensionOnly
                        ? m.isSlack
                          ? '只受拉・鬆弛 N=0'
                          : `只受拉 ${fmtNum(m.aRel, 2)}A`
                        : m.isAxial
                          ? `軸力桿 ${fmtNum(m.aRel, 2)}A`
                          : m.isRigid
                            ? 'EI=∞ 剛性'
                            : `${fmtNum(m.iRel, 2)}I`
                    }, ${fmtNum(m.length, 2)}m)`}
              </text>
            )}
          </g>
        );
      })}

      {/* Truss engineering dimension lines: panel spans below supports & truss height on far left */}
      {mode === 'geometry' &&
        !compact &&
        result.truss?.applicable &&
        result.nodes.length >= 2 &&
        (() => {
          const ys = result.nodes.map((n) => n.y);
          const xs = result.nodes.map((n) => n.x);
          const minY = Math.min(...ys);
          const maxY = Math.max(...ys);
          const minX = Math.min(...xs);
          const maxX = Math.max(...xs);
          const H = maxY - minY;

          // Unique sorted x coordinates of bottom-chord nodes (fallback to all nodes if < 2)
          const bottomNodes = result.nodes.filter((n) => Math.abs(n.y - minY) < 1e-3);
          const rawXs = (bottomNodes.length >= 2 ? bottomNodes : result.nodes)
            .map((n) => n.x)
            .sort((a, b) => a - b);
          const spanXs: number[] = [];
          for (const xv of rawXs) {
            if (spanXs.length === 0 || xv - spanXs[spanXs.length - 1] > 1e-3) {
              spanXs.push(xv);
            }
          }

          const bottomSvgY = vp.toSvg(minX, minY).y;
          const topSvgY = vp.toSvg(minX, maxY).y;
          const leftSvgX = vp.toSvg(minX, minY).x;
          const rightSvgX = vp.toSvg(maxX, minY).x;
          const dimStroke = isDark ? '#64748B' : '#64748B';
          const dimText = isDark ? '#CBD5E1' : '#334155';
          const hasBottomVerticalLoad = result.model.nodalLoads.some((nl) => {
            if (Math.abs(nl.fy) <= 1e-6) return false;
            const nd = result.nodes.find((n) => n.nodeId === nl.nodeId);
            return Boolean(nd && Math.abs(nd.y - minY) < 1e-3);
          });
          const dimY = bottomSvgY + (hasBottomVerticalLoad ? 68 : 46);
          const dimX = leftSvgX - 42;

          return (
            <g pointerEvents="none">
              {/* Horizontal panel span dimensions below supports */}
              {spanXs.length >= 2 && (
                <>
                  <line
                    x1={vp.toSvg(spanXs[0], minY).x}
                    y1={dimY}
                    x2={vp.toSvg(spanXs[spanXs.length - 1], minY).x}
                    y2={dimY}
                    stroke={dimStroke}
                    strokeWidth={1.1}
                  />
                  {spanXs.map((xv, idx) => {
                    const sx = vp.toSvg(xv, minY).x;
                    return (
                      <g key={`span-ext-${idx}`}>
                        <line
                          x1={sx}
                          y1={bottomSvgY + 22}
                          x2={sx}
                          y2={dimY + 5}
                          stroke={dimStroke}
                          strokeWidth={0.9}
                          strokeDasharray="2 2"
                          opacity={0.75}
                        />
                        <line
                          x1={sx - 3.5}
                          y1={dimY + 3.5}
                          x2={sx + 3.5}
                          y2={dimY - 3.5}
                          stroke={dimStroke}
                          strokeWidth={1.4}
                        />
                      </g>
                    );
                  })}
                  {spanXs.slice(0, -1).map((xv, idx) => {
                    const nextX = spanXs[idx + 1];
                    const segLen = nextX - xv;
                    const sx1 = vp.toSvg(xv, minY).x;
                    const sx2 = vp.toSvg(nextX, minY).x;
                    return (
                      <text
                        key={`span-lbl-${idx}`}
                        x={(sx1 + sx2) / 2}
                        y={dimY + 14}
                        textAnchor="middle"
                        fill={dimText}
                        fontSize={10.5}
                        fontWeight={600}
                        className="font-mono"
                      >
                        {fmtNum(segLen, 2)} m
                      </text>
                    );
                  })}
                  {spanXs.length >= 3 && (
                    <text
                      x={(leftSvgX + rightSvgX) / 2}
                      y={dimY + 28}
                      textAnchor="middle"
                      fill={dimText}
                      fontSize={10}
                      fontWeight={700}
                      className="font-mono"
                      opacity={0.8}
                    >
                      總跨度 {fmtNum(maxX - minX, 2)} m
                    </text>
                  )}
                </>
              )}

              {/* Vertical truss height dimension on the far left */}
              {H > 1e-3 && (
                <>
                  <line
                    x1={dimX}
                    y1={topSvgY}
                    x2={dimX}
                    y2={bottomSvgY}
                    stroke={dimStroke}
                    strokeWidth={1.1}
                  />
                  {[topSvgY, bottomSvgY].map((sy, idx) => (
                    <g key={`h-ext-${idx}`}>
                      <line
                        x1={dimX - 5}
                        y1={sy}
                        x2={leftSvgX - 18}
                        y2={sy}
                        stroke={dimStroke}
                        strokeWidth={0.9}
                        strokeDasharray="2 2"
                        opacity={0.75}
                      />
                      <line
                        x1={dimX - 3.5}
                        y1={sy + 3.5}
                        x2={dimX + 3.5}
                        y2={sy - 3.5}
                        stroke={dimStroke}
                        strokeWidth={1.4}
                      />
                    </g>
                  ))}
                  <text
                    x={dimX - 8}
                    y={(topSvgY + bottomSvgY) / 2 + 4}
                    textAnchor="end"
                    fill={dimText}
                    fontSize={10.5}
                    fontWeight={700}
                    className="font-mono"
                  >
                    {fmtNum(H, 2)} m
                  </text>
                </>
              )}
            </g>
          );
        })()}

      {/* Member Loads (geometry mode — each individual load has its own click target) */}
      {mode === 'geometry' &&
        result.members.map((m) =>
          renderMemberLoads(
            m,
            result.model.memberLoads.filter((ld) => ld.memberId === m.memberId)
          )
        )}

      {/* Nodal Loads (geometry mode) */}
      {mode === 'geometry' &&
        result.model.nodalLoads.map((nl) => {
          const node = result.nodes.find((n) => n.nodeId === nl.nodeId);
          if (!node) return null;
          const pt = vp.toSvg(node.x, node.y);
          const len = compact ? 30 : 44;
          const isLoadFocused = isEditableGeometry && selection?.focusLoadId === nl.id;
          const loadStroke = isLoadFocused ? (isDark ? '#A78BFA' : '#7C3AED') : colors.load;
          const canClickNodalLoad =
            isEditableGeometry && (editTool === 'select' || editTool === 'add_nodal_load');

          // For pure trusses, compute average incident-member direction so nodal loads
          // are drawn on the open/opposite side of the members without overlapping bars.
          let trussSumDx = 0;
          let trussSumDy = 0;
          const isTruss = Boolean(result.truss?.applicable);
          if (isTruss) {
            for (const m of result.members) {
              if (m.startNodeId !== node.nodeId && m.endNodeId !== node.nodeId) continue;
              const otherId = m.startNodeId === node.nodeId ? m.endNodeId : m.startNodeId;
              const other = result.nodes.find((n) => n.nodeId === otherId);
              if (!other) continue;
              const dx = other.x - node.x;
              const dy = other.y - node.y;
              const dL = Math.hypot(dx, dy) || 1;
              trussSumDx += dx / dL;
              trussSumDy += dy / dL;
            }
          }

          // Compute Fx arrow endpoints (x1 -> x2, arrowhead at x2)
          let fx1 = pt.x - Math.sign(nl.fx) * len;
          let fx2 = pt.x - Math.sign(nl.fx) * 8;
          let fxLabelX = pt.x - Math.sign(nl.fx) * (len + 6);
          let fxAnchor: 'start' | 'end' = nl.fx > 0 ? 'end' : 'start';
          if (isTruss && Math.abs(nl.fx) > 1e-6) {
            // Place on left (-1) if members extend right, or right (+1) if members extend left
            const openSideX = trussSumDx > 0.1 ? -1 : trussSumDx < -0.1 ? 1 : -Math.sign(nl.fx);
            if (openSideX < 0) {
              // Arrow lives on the LEFT of the node
              fx1 = nl.fx > 0 ? pt.x - len : pt.x - 8;
              fx2 = nl.fx > 0 ? pt.x - 8 : pt.x - len;
              fxLabelX = pt.x - len - 6;
              fxAnchor = 'end';
            } else {
              // Arrow lives on the RIGHT of the node
              fx1 = nl.fx > 0 ? pt.x + 8 : pt.x + len;
              fx2 = nl.fx > 0 ? pt.x + len : pt.x + 8;
              fxLabelX = pt.x + len + 6;
              fxAnchor = 'start';
            }
          }

          // Compute Fy arrow endpoints (y1 -> y2, arrowhead at y2; note SVG +y is downward)
          let fy1 = pt.y + Math.sign(nl.fy) * len;
          let fy2 = pt.y + Math.sign(nl.fy) * 8;
          let fyLabelX = pt.x + 8;
          let fyLabelY = pt.y + Math.sign(nl.fy) * (len - 6);
          let fyAnchor: 'start' | 'middle' = 'start';
          if (isTruss && Math.abs(nl.fy) > 1e-6) {
            // If members are above (trussSumDy > 0.1, bottom chord) -> place BELOW (+1 in SVG)
            // If members are below (trussSumDy < -0.1, top chord) -> place ABOVE (-1 in SVG)
            const openSideSvgY =
              trussSumDy > 0.1 ? 1 : trussSumDy < -0.1 ? -1 : Math.sign(nl.fy);
            if (openSideSvgY > 0) {
              // Arrow lives BELOW the node
              fy1 = nl.fy < 0 ? pt.y + 8 : pt.y + len;
              fy2 = nl.fy < 0 ? pt.y + len : pt.y + 8;
              fyLabelX = pt.x;
              fyLabelY = pt.y + len + 13;
              fyAnchor = 'middle';
            } else {
              // Arrow lives ABOVE the node
              fy1 = nl.fy < 0 ? pt.y - len : pt.y - 8;
              fy2 = nl.fy < 0 ? pt.y - 8 : pt.y - len;
              fyLabelX = pt.x;
              fyLabelY = pt.y - len - 6;
              fyAnchor = 'middle';
            }
          }

          return (
            <g
              key={nl.id}
              className={canClickNodalLoad ? 'cursor-pointer' : undefined}
              onClick={(ev) => {
                if (!canClickNodalLoad) return;
                ev.stopPropagation();
                onSelect?.({ kind: 'node', id: nl.nodeId, focusLoadId: nl.id });
              }}
            >
              {Math.abs(nl.fx) > 1e-6 && (
                <>
                  {canClickNodalLoad && (
                    <line
                      x1={fx1}
                      y1={pt.y}
                      x2={fx2}
                      y2={pt.y}
                      stroke="transparent"
                      strokeWidth={16}
                    />
                  )}
                  <line
                    x1={fx1}
                    y1={pt.y}
                    x2={fx2}
                    y2={pt.y}
                    stroke={loadStroke}
                    strokeWidth={isLoadFocused ? 3.2 : 2.4}
                    markerEnd={`url(#${uid}-load)`}
                  />
                  {!compact && (
                    <text
                      x={fxLabelX}
                      y={pt.y - 6}
                      textAnchor={fxAnchor}
                      fill={loadStroke}
                      fontSize={11.5}
                      fontWeight={isLoadFocused ? 800 : 700}
                      className="font-mono"
                    >
                      {getLoadDisplayLabel(nl.fx, nl.fxExpr, fUnit, true)}
                    </text>
                  )}
                </>
              )}
              {Math.abs(nl.fy) > 1e-6 && (
                <>
                  {canClickNodalLoad && (
                    <line
                      x1={pt.x}
                      y1={fy1}
                      x2={pt.x}
                      y2={fy2}
                      stroke="transparent"
                      strokeWidth={16}
                    />
                  )}
                  <line
                    x1={pt.x}
                    y1={fy1}
                    x2={pt.x}
                    y2={fy2}
                    stroke={loadStroke}
                    strokeWidth={isLoadFocused ? 3.2 : 2.4}
                    markerEnd={`url(#${uid}-load)`}
                  />
                  {!compact && (
                    <text
                      x={fyLabelX}
                      y={fyLabelY}
                      textAnchor={fyAnchor}
                      fill={loadStroke}
                      fontSize={11.5}
                      fontWeight={isLoadFocused ? 800 : 700}
                      className="font-mono"
                    >
                      {getLoadDisplayLabel(nl.fy, nl.fyExpr, fUnit, true)}
                    </text>
                  )}
                </>
              )}
              {Math.abs(nl.mz) > 1e-6 &&
                (() => {
                  const rayAngles = result.members
                    .filter((m) => m.startNodeId === node.nodeId || m.endNodeId === node.nodeId)
                    .map((m) => {
                      const sign = m.startNodeId === node.nodeId ? 1 : -1;
                      return Math.atan2(-sign * m.sin, sign * m.cos);
                    });
                  // Model nodal external moment nl.mz is CW+ -> ccw is false when nl.mz > 0
                  const arc = computeAwayMomentArc(rayAngles, 18, nl.mz < 0, false);
                  return (
                    <g transform={`translate(${pt.x}, ${pt.y})`}>
                      {canClickNodalLoad && <circle cx={0} cy={0} r={20} fill="transparent" />}
                      <path
                        d={arc.d}
                        fill="none"
                        stroke={loadStroke}
                        strokeWidth={isLoadFocused ? 2.8 : 2}
                        strokeLinecap="round"
                        markerEnd={`url(#${uid}-load)`}
                      />
                      {!compact && (
                        <text
                          x={arc.labelX}
                          y={arc.labelY}
                          textAnchor={arc.textAnchor}
                          fill={loadStroke}
                          fontSize={11}
                          fontWeight={isLoadFocused ? 800 : 700}
                          className="font-mono"
                        >
                          {getLoadDisplayLabel(nl.mz, nl.mzExpr, mUnit, true)} {nl.mz >= 0 ? '↻' : '↺'}
                        </text>
                      )}
                    </g>
                  );
                })()}
            </g>
          );
        })}

      {/* Support & Elastic Spring Reactions Overlay */}
      {showReactions &&
        !compact &&
        result.nodes.map((n) => {
          const hasAnySupport =
            n.support !== 'free' || n.springKx > 0 || n.springKy > 0 || n.springKtheta > 0;
          if (!hasAnySupport) return null;
          const pt = vp.toSvg(n.x, n.y);
          const incidents = result.members.filter(
            (m) => m.startNodeId === n.nodeId || m.endNodeId === n.nodeId
          );
          let dirX = 0;
          let dirY = 0;
          for (const m of incidents) {
            const sign = m.startNodeId === n.nodeId ? 1 : -1;
            dirX += sign * m.cos;
            dirY += sign * m.sin;
          }
          const memberDirX = incidents.length > 0 ? dirX / incidents.length : 1;
          const memberDirY = incidents.length > 0 ? dirY / incidents.length : 1;
          const groundDirY = getSupportGroundDirY(n.support, memberDirY);
          const groundDirX = getSupportGroundDirX(n.support, memberDirX);

          const ryNear = n.springKy > 0 ? 48 : 22;
          const ryFar = n.springKy > 0 ? 74 : 48;
          const yNear = pt.y + groundDirY * ryNear;
          const yFar = pt.y + groundDirY * ryFar;
          const yUpper = Math.min(yNear, yFar);
          const yLower = Math.max(yNear, yFar);

          const rxNear = n.springKx > 0 ? 48 : 16;
          const rxFar = n.springKx > 0 ? 74 : 42;
          const rxSide = groundDirX !== 0 ? groundDirX : -Math.sign(n.rx || 1);
          const xNear = pt.x + rxSide * rxNear;
          const xFar = pt.x + rxSide * rxFar;
          const xLeft = Math.min(xNear, xFar);
          const xRight = Math.max(xNear, xFar);
          const rxY =
            pt.y +
            (n.springKx > 0 || groundDirX !== 0 ? 0 : groundDirY > 0 ? 8 : -12);

          const mzLabelOffset = n.springKy > 0 ? 86 : 58;
          const mzLabelY =
            groundDirY > 0 ? pt.y + mzLabelOffset : pt.y - (mzLabelOffset - 2);
          return (
            <g key={`react-${n.nodeId}`}>
              {Math.abs(n.ry) > 1e-3 && (
                <>
                  <line
                    x1={pt.x}
                    y1={n.ry > 0 ? yLower : yUpper}
                    x2={pt.x}
                    y2={n.ry > 0 ? yUpper : yLower}
                    stroke={colors.reaction}
                    strokeWidth={1.8}
                    markerEnd={`url(#${uid}-react)`}
                  />
                  <text
                    x={pt.x + 6}
                    y={groundDirY > 0 ? yFar - 4 : yFar + 10}
                    fill={colors.reaction}
                    fontSize={10.5}
                    fontWeight={600}
                    className="font-mono"
                  >
                    Ry={fmtNum(n.ry, 2)}
                  </text>
                </>
              )}
              {Math.abs(n.rx) > 1e-3 && (
                <>
                  <line
                    x1={n.rx > 0 ? xLeft : xRight}
                    y1={rxY}
                    x2={n.rx > 0 ? xRight : xLeft}
                    y2={rxY}
                    stroke={colors.reaction}
                    strokeWidth={1.8}
                    markerEnd={`url(#${uid}-react)`}
                  />
                  <text
                    x={pt.x + rxSide * (rxFar + 3)}
                    y={rxY + 3}
                    textAnchor={rxSide < 0 ? 'end' : 'start'}
                    fill={colors.reaction}
                    fontSize={10.5}
                    fontWeight={600}
                    className="font-mono"
                  >
                    Rx={fmtNum(n.rx, 2)}
                  </text>
                </>
              )}
              {Math.abs(n.mz) > 1e-3 &&
                (() => {
                  const rayAngles = incidents.map((m) => {
                    const sign = m.startNodeId === n.nodeId ? 1 : -1;
                    return Math.atan2(-sign * m.sin, sign * m.cos);
                  });
                  const arcRadius = n.springKtheta > 0 ? 27 : 21;
                  const arc = computeAwayMomentArc(rayAngles, arcRadius, n.mz > 0, groundDirY > 0);
                  return (
                    <g>
                      <g transform={`translate(${pt.x}, ${pt.y})`}>
                        <path
                          d={arc.d}
                          fill="none"
                          stroke={colors.reaction}
                          strokeWidth={1.9}
                          strokeLinecap="round"
                          markerEnd={`url(#${uid}-react)`}
                        />
                      </g>
                      <text
                        x={pt.x}
                        y={mzLabelY}
                        textAnchor="middle"
                        fill={colors.reaction}
                        fontSize={10.5}
                        fontWeight={600}
                        className="font-mono"
                      >
                        Mz={fmtNum(n.mz, 2)} {n.mz > 0 ? '↺' : '↻'}
                      </text>
                    </g>
                  );
                })()}
            </g>
          );
        })}

      {/* Supports, Elastic Springs, Internal Joint Symbols & Node Labels (Rigid free nodes have NO circle!) */}
      {result.nodes.map((n) => {
        const pt = vp.toSvg(n.x, n.y);
        // Compute average unit direction of incident members for orienting walls & springs away from members
        const incidents = result.members.filter(
          (m) => m.startNodeId === n.nodeId || m.endNodeId === n.nodeId
        );
        const primaryIncident = incidents[0];
        const angleDeg = primaryIncident ? (primaryIncident.angleRad * 180) / Math.PI : 0;
        let dirX = 0;
        let dirY = 0;
        for (const m of incidents) {
          const sign = m.startNodeId === n.nodeId ? 1 : -1;
          dirX += sign * m.cos;
          dirY += sign * m.sin;
        }
        const memberDirX = incidents.length > 0 ? dirX / incidents.length : 1;
        const memberDirY = incidents.length > 0 ? dirY / incidents.length : 1;

        const memberRayAnglesSvg = incidents.map((m) => {
          const sign = m.startNodeId === n.nodeId ? 1 : -1;
          return Math.atan2(-sign * m.sin, sign * m.cos);
        });

        const isNodeSelected =
          isEditableGeometry && selection?.kind === 'node' && selection.id === n.nodeId;
        const isPendingStart = isEditableGeometry && pendingStartNodeId === n.nodeId;

        return (
          <g
            key={`node-${n.nodeId}`}
            className={
              isEditableGeometry
                ? editTool === 'select'
                  ? 'cursor-grab active:cursor-grabbing'
                  : editTool === 'add_member' || editTool === 'add_nodal_load'
                    ? 'cursor-pointer'
                    : undefined
                : undefined
            }
            onPointerDown={(ev) => {
              if (!isEditableGeometry) return;
              ev.stopPropagation();
              if (editTool === 'add_nodal_load') {
                onAddNodalLoadAt?.(n.nodeId);
                return;
              }
              if (editTool === 'add_member') {
                if (!pendingStartNodeId) {
                  onSetPendingStartNode?.(n.nodeId);
                } else if (pendingStartNodeId === n.nodeId) {
                  onSetPendingStartNode?.(null);
                } else {
                  onConnectNodes?.(pendingStartNodeId, n.nodeId);
                  onSetPendingStartNode?.(null);
                }
                return;
              }
              if (editTool === 'select') {
                onSelect?.({ kind: 'node', id: n.nodeId });
                setDragState({
                  nodeId: n.nodeId,
                  startClientX: ev.clientX,
                  startClientY: ev.clientY,
                  moved: false,
                  curX: n.x,
                  curY: n.y,
                });
              }
            }}
          >
            <SupportSymbol
              node={n}
              sx={pt.x}
              sy={pt.y}
              stroke={colors.supportStroke}
              fill={colors.supportFill}
              memberDirX={memberDirX}
              memberDirY={memberDirY}
            />
            <SpringSymbols
              node={n}
              sx={pt.x}
              sy={pt.y}
              memberDirX={memberDirX}
              memberRayAnglesSvg={memberRayAnglesSvg}
              springColor={isDark ? '#2DD4BF' : '#0F766E'}
              groundColor={colors.supportStroke}
              groundFill={colors.supportFill}
              compact={compact}
            />
            {(() => {
              const centered = nodeCenteredJoint.get(n.nodeId);
              if (!centered) return null;
              return (
                <>
                  <InternalJointSymbol
                    kind={centered.kind}
                    x={pt.x}
                    y={pt.y}
                    angleDeg={centered.angleDeg}
                    stroke={colors.member}
                    bg={colors.bg}
                    compact={compact}
                  />
                  {mode === 'geometry' &&
                    !compact &&
                    centered.kind === 'semi_rigid' &&
                    n.internalJointKtheta && (
                      <text
                        x={pt.x}
                        y={pt.y + 25}
                        textAnchor="middle"
                        fill={isDark ? '#FBBF24' : '#B45309'}
                        fontSize={10}
                        fontWeight={700}
                        className="font-mono"
                        pointerEvents="none"
                      >
                        kθ={fmtNum(n.internalJointKtheta, 0)}
                      </text>
                    )}
                </>
              );
            })()}
            {/* Interactive square handle in geometry edit mode (square avoids confusion with hollow hinge circles) */}
            {isEditableGeometry && (
              <>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={16}
                  fill="transparent"
                />
                <rect
                  x={pt.x - (isNodeSelected || isPendingStart ? 4.5 : 3.5)}
                  y={pt.y - (isNodeSelected || isPendingStart ? 4.5 : 3.5)}
                  width={isNodeSelected || isPendingStart ? 9 : 7}
                  height={isNodeSelected || isPendingStart ? 9 : 7}
                  rx={1.5}
                  fill={
                    isPendingStart
                      ? '#10B981'
                      : isDark
                        ? '#38BDF8'
                        : '#2563EB'
                  }
                  stroke={colors.bg}
                  strokeWidth={1.5}
                />
                {(isNodeSelected || isPendingStart) && (
                  <rect
                    x={pt.x - 9}
                    y={pt.y - 9}
                    width={18}
                    height={18}
                    rx={3}
                    fill="none"
                    stroke={isPendingStart ? '#10B981' : isDark ? '#38BDF8' : '#2563EB'}
                    strokeWidth={1.6}
                    strokeDasharray="3 2"
                  />
                )}
              </>
            )}
            <text
              x={pt.x - 10}
              y={pt.y - 10}
              textAnchor="end"
              fill={
                isNodeSelected
                  ? isDark
                    ? '#38BDF8'
                    : '#2563EB'
                  : colors.text
              }
              fontSize={compact ? 11 : 13}
              fontWeight={700}
            >
              {n.nodeId}
            </text>
          </g>
        );
      })}
      {/* Deformed Nodal Displacement & Rotation Callouts */}
      {mode === 'deformed' &&
        !compact &&
        showDeformLabels &&
        (() => {
          const targetMaxPx = 44 * deformAmp;
          const factor = targetMaxPx / peaks.maxDisp;
          const baseEI = result.model.baseEI;
          return result.nodes.map((n) => {
            const hasDisp = Math.abs(n.ux) > 1e-8 || Math.abs(n.uy) > 1e-8;
            const hasTheta = Math.abs(n.theta) > 1e-8;
            if (!hasDisp && !hasTheta) return null;

            const basePt = vp.toSvg(n.x, n.y);
            const defX = basePt.x + n.ux * factor;
            const defY = basePt.y - n.uy * factor;

            const lines: string[] = [];
            if (Math.abs(n.ux) > 1e-8) {
              lines.push(
                deformSymbolic
                  ? `ux=${fmtNum(n.ux * baseEI, 2)}/EI₀`
                  : `ux=${fmtNum(n.ux * 1000, 2)} mm`
              );
            }
            if (Math.abs(n.uy) > 1e-8) {
              lines.push(
                deformSymbolic
                  ? `uy=${fmtNum(n.uy * baseEI, 2)}/EI₀`
                  : `uy=${fmtNum(n.uy * 1000, 2)} mm`
              );
            }
            if (hasTheta) {
              const thetaCW = cleanZero(-n.theta, 1e-12);
              const dir = thetaCW > 0 ? '↻' : '↺';
              lines.push(
                deformSymbolic
                  ? `θ=${fmtNum(thetaCW * baseEI, 2)}/EI₀ ${dir}`
                  : `θ=${fmtNum(thetaCW, 5)} rad ${dir}`
              );
            }

            // Place label slightly outward along displacement or upper-right away from node ID (upper-left)
            const dxDisp = defX - basePt.x;
            const dyDisp = defY - basePt.y;
            const labelX = defX + (dxDisp < -3 ? -10 : 10);
            const labelY = defY + (dyDisp > 3 ? 14 : -10 - (lines.length - 1) * 12);
            const anchor: 'start' | 'end' = dxDisp < -3 ? 'end' : 'start';

            return (
              <g key={`def-node-${n.nodeId}`}>
                {hasDisp && (
                  <line
                    x1={basePt.x}
                    y1={basePt.y}
                    x2={defX}
                    y2={defY}
                    stroke={colors.deformed}
                    strokeWidth={1.2}
                    strokeDasharray="2 2"
                    opacity={0.7}
                  />
                )}
                {(n.internalJoint === 'hinge' ||
                  nodeCenteredJoint.get(n.nodeId)?.kind === 'hinge') && (
                  <circle
                    cx={defX}
                    cy={defY}
                    r={4}
                    fill={colors.bg}
                    stroke={colors.deformed}
                    strokeWidth={1.9}
                  />
                )}
                {(n.internalJoint === 'semi_rigid' ||
                  nodeCenteredJoint.get(n.nodeId)?.kind === 'semi_rigid') && (
                  <InternalJointSymbol
                    kind="semi_rigid"
                    x={defX}
                    y={defY}
                    angleDeg={0}
                    stroke={colors.deformed}
                    bg={colors.bg}
                    compact={true}
                  />
                )}
                {lines.map((txt, idx) => (
                  <text
                    key={idx}
                    x={labelX}
                    y={labelY + idx * 12}
                    textAnchor={anchor}
                    fill={colors.deformed}
                    fontSize={9.8}
                    fontWeight={700}
                    className="font-mono"
                  >
                    {txt}
                  </text>
                ))}
              </g>
            );
          });
        })()}

      {/* Interactive Edit Overlays: Add-Member Rubber Band, Add-Node Ghost, Coordinate HUD */}
      {isEditableGeometry &&
        editTool === 'add_member' &&
        pendingStartNodeId &&
        cursorWorld &&
        (() => {
          const startNode = result.nodes.find((n) => n.nodeId === pendingStartNodeId);
          if (!startNode) return null;
          const p1 = vp.toSvg(startNode.x, startNode.y);
          const p2 = vp.toSvg(cursorWorld.x, cursorWorld.y);
          return (
            <line
              x1={p1.x}
              y1={p1.y}
              x2={p2.x}
              y2={p2.y}
              stroke="#10B981"
              strokeWidth={2.5}
              strokeDasharray="6 4"
              pointerEvents="none"
            />
          );
        })()}

      {isEditableGeometry &&
        editTool === 'add_node' &&
        cursorWorld &&
        (() => {
          const pt = vp.toSvg(cursorWorld.x, cursorWorld.y);
          return (
            <g pointerEvents="none">
              <circle
                cx={pt.x}
                cy={pt.y}
                r={6}
                fill={isDark ? '#0EA5E9' : '#2563EB'}
                fillOpacity={0.25}
                stroke={isDark ? '#38BDF8' : '#2563EB'}
                strokeWidth={2}
                strokeDasharray="3 2"
              />
              <text
                x={pt.x + 10}
                y={pt.y - 8}
                fill={isDark ? '#38BDF8' : '#2563EB'}
                fontSize={11}
                fontWeight={700}
                className="font-mono"
              >
                + ({fmtNum(cursorWorld.x, 2)}, {fmtNum(cursorWorld.y, 2)})
              </text>
            </g>
          );
        })()}

      {isEditableGeometry && cursorWorld && (
        <g pointerEvents="none">
          <rect
            x={10}
            y={10}
            width={150}
            height={22}
            rx={5}
            fill={isDark ? '#0F172A' : '#FFFFFF'}
            fillOpacity={0.88}
            stroke={isDark ? '#334155' : '#CBD5E1'}
            strokeWidth={1}
          />
          <text
            x={18}
            y={25}
            fill={colors.mutedText}
            fontSize={10.5}
            fontWeight={600}
            className="font-mono"
          >
            X: {fmtNum(cursorWorld.x, 2)} m · Y: {fmtNum(cursorWorld.y, 2)} m
          </text>
        </g>
      )}
    </svg>
  );
};

export const FrameDiagramCanvas: React.FC<FrameDiagramCanvasProps> = ({
  result,
  model,
  error,
  isDark,
  onChangeModel,
}) => {
  const [mode, setMode] = useState<DiagramMode>('geometry');
  const [tensionSideBmd, setTensionSideBmd] = useState(false);
  const [showReactions, setShowReactions] = useState(true);
  const [showDeformLabels, setShowDeformLabels] = useState(true);
  const [deformSymbolic, setDeformSymbolic] = useState(false);
  const [deformAmp, setDeformAmp] = useState(1.0);
  const [hoveredMemberId, setHoveredMemberId] = useState<string | null>(null);
  const [symbolicCase, setSymbolicCase] = useState<string>('all');

  // Interactive geometry canvas editing state (defaults to OFF so non-edit view keeps clean textbook symbols)
  const [isEditingCanvas, setIsEditingCanvas] = useState(false);
  const [editTool, setEditTool] = useState<CanvasEditTool>('select');
  const [newMemberLoadType, setNewMemberLoadType] = useState<MemberLoadType>('udl');
  const [snapStep, setSnapStep] = useState<number>(0.5);
  const [selection, setSelection] = useState<CanvasSelection>(null);
  const [pendingStartNodeId, setPendingStartNodeId] = useState<string | null>(null);
  const [panOffset, setPanOffset] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const [zoom, setZoom] = useState<number>(1);
  const [panMode, setPanMode] = useState<boolean>(false);

  const isViewTransformed =
    Math.abs(panOffset.dx) > 1 || Math.abs(panOffset.dy) > 1 || Math.abs(zoom - 1) > 1e-3;
  const resetView = () => {
    setPanOffset({ dx: 0, dy: 0 });
    setZoom(1);
  };

  const activeModel = model ?? result?.model;
  const effectiveMode: DiagramMode = result ? mode : 'geometry';
  const canEdit = Boolean(onChangeModel && activeModel);
  const isEditingActive = canEdit && (isEditingCanvas || !result);

  const toggleEditingCanvas = () => {
    setIsEditingCanvas((prev) => {
      const next = !prev;
      if (!next) {
        setEditTool('select');
        setSelection(null);
        setPendingStartNodeId(null);
      }
      return next;
    });
  };

  // Cancel pending member draw or clear selection on Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingStartNodeId) {
          setPendingStartNodeId(null);
        } else if (editTool !== 'select') {
          setEditTool('select');
        } else if (selection) {
          setSelection(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingStartNodeId, editTool, selection]);

  const fallbackResult = useMemo<FrameAnalysisResult | null>(() => {
    if (result || !activeModel) return null;
    return buildFallbackGeometryResult(activeModel);
  }, [result, activeModel]);

  const baseResult = result ?? fallbackResult;
  if (!baseResult) return null;

  const sym = result?.symbolic;
  const effectiveSymbolicCase =
    sym?.active && symbolicCase !== 'all' && sym.symbols.includes(symbolicCase)
      ? symbolicCase
      : 'all';

  const displayResult = useMemo<FrameAnalysisResult>(() => {
    if (!result) return baseResult;
    if (!sym?.active || effectiveSymbolicCase === 'all') return result;
    const basis = sym.basisCases.find((b) => b.symbol === effectiveSymbolicCase);
    if (!basis) return result;
    return {
      ...result,
      nodes: basis.nodes,
      members: basis.members,
    };
  }, [result, baseResult, sym, effectiveSymbolicCase]);

  const handleMoveNode = (nodeId: string, x: number, y: number) => {
    if (!onChangeModel) return;
    onChangeModel((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, x, y } : n)),
    }));
  };

  const handleAddNodeAt = (x: number, y: number) => {
    if (!onChangeModel || !activeModel) return;
    const newId = nextCanvasNodeId(activeModel.nodes);
    onChangeModel((prev) => ({
      ...prev,
      nodes: [...prev.nodes, { id: newId, x, y, support: 'free' }],
    }));
    setSelection({ kind: 'node', id: newId });
  };

  const handleConnectNodes = (startNodeId: string, endNodeId: string) => {
    if (!onChangeModel || !activeModel || startNodeId === endNodeId) return;
    const duplicate = activeModel.members.some(
      (m) =>
        (m.startNodeId === startNodeId && m.endNodeId === endNodeId) ||
        (m.startNodeId === endNodeId && m.endNodeId === startNodeId)
    );
    if (duplicate) return;
    const newId = nextCanvasMemberId(startNodeId, endNodeId, activeModel.members);
    onChangeModel((prev) => ({
      ...prev,
      members: [
        ...prev.members,
        { id: newId, startNodeId, endNodeId, iRel: 1, aRel: 1 },
      ],
    }));
    setSelection({ kind: 'member', id: newId });
  };

  const handleAddNodalLoadAt = (nodeId: string) => {
    if (!onChangeModel || !activeModel) return;
    const id = `nl-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    onChangeModel((prev) => ({
      ...prev,
      nodalLoads: [...prev.nodalLoads, { id, nodeId, fx: 0, fy: -20, mz: 0 }],
    }));
    setSelection({ kind: 'node', id: nodeId, focusLoadId: id });
  };

  const handleAddMemberLoadAt = (memberId: string, distA: number) => {
    if (!onChangeModel || !activeModel) return;
    const id = `ml-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const aVal = Number(distA.toFixed(2));
    const newLoad: MemberLoad =
      newMemberLoadType === 'point'
        ? { id, memberId, type: 'point', direction: 'global_y', w: 20, a: aVal }
        : newMemberLoadType === 'linear'
          ? { id, memberId, type: 'linear', direction: 'global_y', w: 0, w2: 20 }
          : newMemberLoadType === 'moment'
            ? { id, memberId, type: 'moment', direction: 'global_y', w: 15, a: aVal }
            : newMemberLoadType === 'uniform_moment'
              ? { id, memberId, type: 'uniform_moment', direction: 'global_y', w: 10 }
              : { id, memberId, type: 'udl', direction: 'global_y', w: 15 };
    onChangeModel((prev) => ({
      ...prev,
      memberLoads: [...prev.memberLoads, newLoad],
    }));
    setSelection({ kind: 'member', id: memberId, focusLoadId: id });
  };

  const handleUpdateUdlRange = (
    loadId: string,
    a: number | undefined,
    b: number | undefined
  ) => {
    if (!onChangeModel) return;
    onChangeModel((prev) => ({
      ...prev,
      memberLoads: prev.memberLoads.map((ml) =>
        ml.id === loadId ? { ...ml, a, b } : ml
      ),
    }));
  };

  const fUnit = displayResult.model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = displayResult.model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const hoveredMember = displayResult.members.find((m) => m.memberId === hoveredMemberId) ?? null;

  const tabs: Array<{ id: DiagramMode; label: string }> = [
    { id: 'geometry', label: '結構簡圖與載重' },
    { id: 'bmd', label: '彎矩圖 BMD' },
    { id: 'sfd', label: '剪力圖 SFD' },
    { id: 'afd', label: '軸力圖 AFD' },
    { id: 'deformed', label: '變形曲線圖' },
    { id: 'overview', label: '四圖總覽' },
  ];

  return (
    <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
          {tabs.map((tab) => {
            const disabled = !result && tab.id !== 'geometry';
            return (
              <button
                key={tab.id}
                type="button"
                disabled={disabled}
                onClick={() => setMode(tab.id)}
                className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:cursor-not-allowed disabled:opacity-40 ${
                  effectiveMode === tab.id
                    ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {effectiveMode !== 'overview' && (
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setPanMode((v) => !v)}
                title={panMode ? '關閉平移手型工具' : '開啟平移手型工具（或直接拖曳畫布空白處／中鍵平移）'}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                  panMode
                    ? 'bg-blue-600 text-white shadow-xs dark:bg-sky-600'
                    : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                <Hand className="h-3.5 w-3.5" />
                <span>平移</span>
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.2).toFixed(2))))}
                title="縮小畫布"
                aria-label="縮小畫布"
                className="flex h-6 w-6 items-center justify-center rounded text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[38px] text-center font-mono text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.2).toFixed(2))))}
                title="放大畫布"
                aria-label="放大畫布"
                className="flex h-6 w-6 items-center justify-center rounded text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              {isViewTransformed && (
                <button
                  type="button"
                  onClick={resetView}
                  title="重設畫布平移與縮放"
                  aria-label="重設視角"
                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-1 text-[10px] font-semibold text-blue-700 hover:bg-blue-100 dark:text-sky-300 dark:hover:bg-sky-900/50"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>重置</span>
                </button>
              )}
            </div>
          )}
          {effectiveMode === 'geometry' && canEdit && result && (
            <button
              type="button"
              onClick={() => {
                setPanMode(false);
                toggleEditingCanvas();
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                isEditingCanvas
                  ? 'bg-blue-600 text-white shadow-xs hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500'
                  : 'border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:bg-sky-900/60'
              }`}
            >
              {isEditingCanvas ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>結束編輯</span>
                </>
              ) : (
                <>
                  <Pencil className="h-3.5 w-3.5" />
                  <span>編輯模式</span>
                </>
              )}
            </button>
          )}
          {(effectiveMode === 'bmd' || effectiveMode === 'overview') && (
            <button
              type="button"
              onClick={() => setTensionSideBmd((v) => !v)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              彎矩繪側：{tensionSideBmd ? '受拉側' : '受壓側（預設）'}
            </button>
          )}
          {effectiveMode !== 'overview' && result && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={showReactions}
                onChange={(e) => setShowReactions(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>顯示支承反力</span>
            </label>
          )}
          {effectiveMode === 'deformed' && (
            <>
              <button
                type="button"
                onClick={() => setDeformSymbolic((v) => !v)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                變位單位：{deformSymbolic ? 'EI₀ 倍數（÷EI₀）' : '實數（mm / rad）'}
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={showDeformLabels}
                  onChange={(e) => setShowDeformLabels(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>顯示變位數值</span>
              </label>
              <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span>變形放大：{deformAmp.toFixed(1)}×</span>
                <input
                  type="range"
                  min={0.4}
                  max={2.2}
                  step={0.1}
                  value={deformAmp}
                  onChange={(e) => setDeformAmp(Number(e.target.value))}
                  className="w-24 accent-blue-600"
                />
              </label>
            </>
          )}
        </div>
      </div>

      {/* Transient Solver Error Banner while editing geometry */}
      {error && (
        <div className="flex items-start gap-2.5 border-b border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
          <div>
            <span className="font-bold">目前結構暫時無法求解：</span>
            <span>{error}（您可繼續在下方簡圖補齊桿件或支承）</span>
          </div>
        </div>
      )}

      {/* Direct Geometry Editing Toolbar (only shown when editing mode is active) */}
      {effectiveMode === 'geometry' && isEditingActive && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200/70 bg-blue-50/60 px-4 py-2 text-xs dark:border-sky-900/60 dark:bg-sky-950/30">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-blue-950 dark:text-sky-200">編輯工具：</span>
            <button
              type="button"
              onClick={() => {
                setEditTool('select');
                setPendingStartNodeId(null);
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                editTool === 'select'
                  ? 'bg-blue-600 text-white shadow-xs dark:bg-sky-600'
                  : 'border border-blue-200 bg-white text-slate-700 hover:bg-blue-100/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              <MousePointer2 className="h-3.5 w-3.5" />
              <span>選取／拖曳</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditTool('add_node');
                setPendingStartNodeId(null);
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                editTool === 'add_node'
                  ? 'bg-blue-600 text-white shadow-xs dark:bg-sky-600'
                  : 'border border-blue-200 bg-white text-slate-700 hover:bg-blue-100/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              <PlusCircle className="h-3.5 w-3.5" />
              <span>新增節點</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditTool('add_member');
                setPendingStartNodeId(null);
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                editTool === 'add_member'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'border border-blue-200 bg-white text-slate-700 hover:bg-blue-100/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              <GitCommitHorizontal className="h-3.5 w-3.5" />
              <span>連線桿件</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditTool('add_nodal_load');
                setPendingStartNodeId(null);
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                editTool === 'add_nodal_load'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'border border-blue-200 bg-white text-slate-700 hover:bg-amber-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              <span>節點載重</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditTool('add_member_load');
                setPendingStartNodeId(null);
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                editTool === 'add_member_load'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'border border-blue-200 bg-white text-slate-700 hover:bg-amber-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              <Weight className="h-3.5 w-3.5" />
              <span>桿件載重</span>
            </button>
            {editTool === 'add_member_load' && (
              <select
                value={newMemberLoadType}
                onChange={(e) => setNewMemberLoadType(e.target.value as MemberLoadType)}
                aria-label="新增桿件載重類型"
                className="rounded border border-amber-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-amber-900 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
              >
                <option value="udl">均佈載重</option>
                <option value="point">集中載重 (點選位置 a)</option>
                <option value="linear">線性／三角</option>
                <option value="moment">集中彎矩 (點選位置 a)</option>
                <option value="uniform_moment">均佈彎矩</option>
              </select>
            )}
            <label className="ml-1 inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
              <span>吸附</span>
              <select
                value={snapStep}
                onChange={(e) => setSnapStep(Number(e.target.value))}
                className="rounded border border-blue-200 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
              >
                <option value={0.25}>0.25m</option>
                <option value={0.5}>0.5m</option>
                <option value={1}>1.0m</option>
                <option value={0}>關閉</option>
              </select>
            </label>
          </div>
          <span className="text-[11px] text-blue-800/90 dark:text-sky-300/90">
            {editTool === 'select'
              ? '點擊節點、桿件或載重箭頭立即編輯；按住藍色方點可拖曳節點'
              : editTool === 'add_node'
                ? '點擊畫布任意格線處即可新增節點（按 Esc 返回）'
                : editTool === 'add_nodal_load'
                  ? '點擊任一節點新增外力，或點既有節點外力箭頭直接編輯'
                  : editTool === 'add_member_load'
                    ? '點擊任一桿件於該位置新增載重，或點既有載重直接編輯'
                    : pendingStartNodeId
                      ? `已選起點 ${pendingStartNodeId}，請點擊另一節點建立桿件（按 Esc 取消）`
                      : '請依序點擊起點與終點節點以連線新增桿件'}
          </span>
        </div>
      )}

      {/* Symbolic Load Case Switcher Strip */}
      {sym?.active && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-violet-200/80 bg-violet-50/60 px-4 py-2 text-xs dark:border-violet-800/60 dark:bg-violet-950/30">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-violet-900 dark:text-violet-200">
              代數工況預覽：
            </span>
            <button
              type="button"
              onClick={() => setSymbolicCase('all')}
              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                effectiveSymbolicCase === 'all'
                  ? 'bg-violet-600 text-white'
                  : 'border border-violet-200 bg-white text-violet-800 hover:bg-violet-100 dark:border-violet-700 dark:bg-slate-900 dark:text-violet-300'
              }`}
            >
              全部疊加（
              {sym.symbols
                .map((s) => `${s}=${fmtNum(sym.previewValues[s] ?? 1, 2)}`)
                .join(', ')}
              ）
            </button>
            {sym.symbols.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSymbolicCase(s)}
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                  effectiveSymbolicCase === s
                    ? 'bg-violet-600 text-white'
                    : 'border border-violet-200 bg-white text-violet-800 hover:bg-violet-100 dark:border-violet-700 dark:bg-slate-900 dark:text-violet-300'
                }`}
              >
                單位工況 {s} = 1
              </button>
            ))}
          </div>
          <span className="text-[10px] text-violet-700 dark:text-violet-300">
            {effectiveSymbolicCase === 'all'
              ? '內力圖依預覽值繪製；完整精確分數解見下方「代數解析解」總表'
              : `目前僅顯示 ${effectiveSymbolicCase} = 1（其餘載重為 0）之單位基底內力與變形`}
          </span>
        </div>
      )}

      {/* Tension-Only Active-Set Status Banner */}
      {result?.tensionOnlySummary?.hasTensionOnlyMembers && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs ${
            result.tensionOnlySummary.converged
              ? 'border-cyan-200 bg-cyan-50/75 text-cyan-950 dark:border-cyan-800/60 dark:bg-cyan-950/30 dark:text-cyan-100'
              : 'border-amber-200 bg-amber-50/80 text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-100'
          }`}
        >
          <span className="font-semibold">
            只受拉非線性迭代：
            {result.tensionOnlySummary.converged
              ? `已收斂（${result.tensionOnlySummary.iterations} 次）`
              : `未完全收斂（${result.tensionOnlySummary.iterations} 次）`}
          </span>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-4 rounded bg-cyan-600 dark:bg-cyan-400" />
              受拉有效：{result.tensionOnlySummary.activeMemberIds.join('、') || '無'}
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="inline-block h-0 w-4 border-t-2 border-dashed border-slate-400" />
              受壓鬆弛 (N=0)：{result.tensionOnlySummary.slackMemberIds.join('、') || '無'}
            </span>
          </div>
        </div>
      )}

      {/* Canvas Body */}
      <div className="p-4">
        {effectiveMode === 'overview' && result ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {(result.truss?.applicable
              ? ([
                  { id: 'geometry', title: '桁架簡圖與外載重' },
                  { id: 'afd', title: `軸力圖 AFD（${fUnit}）` },
                  { id: 'deformed', title: '彈性變形曲線圖（節點位移）' },
                ] as const)
              : ([
                  { id: 'geometry', title: '結構簡圖與外載重' },
                  { id: 'bmd', title: `彎矩圖 BMD（${mUnit}）` },
                  { id: 'sfd', title: `剪力圖 SFD（${fUnit}）` },
                  { id: 'deformed', title: '彈性變形曲線圖（位移與轉角）' },
                ] as const)
            ).map((pane) => (
              <div
                key={pane.id}
                className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800"
              >
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                  <span>{pane.title}</span>
                  <button
                    type="button"
                    onClick={() => setMode(pane.id)}
                    className="text-[11px] font-medium text-blue-600 hover:underline dark:text-sky-400"
                  >
                    放大檢視
                  </button>
                </div>
                <SingleFrameSvg
                  result={displayResult}
                  mode={pane.id}
                  isDark={isDark}
                  tensionSideBmd={tensionSideBmd}
                  showReactions={false}
                  showDeformLabels={false}
                  deformSymbolic={deformSymbolic}
                  deformAmp={deformAmp}
                  width={520}
                  height={300}
                  compact
                  hoveredMemberId={hoveredMemberId}
                  onHoverMember={setHoveredMemberId}
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
            <SingleFrameSvg
              result={displayResult}
              mode={effectiveMode === 'overview' ? 'geometry' : effectiveMode}
              isDark={isDark}
              tensionSideBmd={tensionSideBmd}
              showReactions={Boolean(result) && showReactions}
              showDeformLabels={showDeformLabels}
              deformSymbolic={deformSymbolic}
              deformAmp={deformAmp}
              width={900}
              height={440}
              hoveredMemberId={hoveredMemberId}
              onHoverMember={setHoveredMemberId}
              interactive={isEditingActive}
              editTool={editTool}
              snapStep={snapStep}
              selection={selection}
              pendingStartNodeId={pendingStartNodeId}
              onSelect={setSelection}
              onMoveNode={handleMoveNode}
              onAddNodeAt={handleAddNodeAt}
              onConnectNodes={handleConnectNodes}
              onSetPendingStartNode={setPendingStartNodeId}
              onAddNodalLoadAt={handleAddNodalLoadAt}
              onAddMemberLoadAt={handleAddMemberLoadAt}
              onUpdateUdlRange={handleUpdateUdlRange}
              panOffset={panOffset}
              zoom={zoom}
              panMode={panMode}
              onPanChange={setPanOffset}
            />
          </div>
        )}

        {/* Inline Direct Inspector Panel (when node/member/load selected in geometry edit mode) */}
        {effectiveMode === 'geometry' &&
          isEditingActive &&
          activeModel &&
          onChangeModel &&
          selection && (
            <FrameCanvasInspector
              model={activeModel}
              selection={selection}
              onChangeModel={onChangeModel}
              onSelect={setSelection}
            />
          )}

        {/* Member Hover Readout Bar */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          {hoveredMember ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums text-slate-800 dark:text-slate-200">
              <span className="font-sans font-semibold text-blue-700 dark:text-sky-400">
                桿件 {hoveredMember.memberId}（L = {fmtNum(hoveredMember.length, 2)} m，
                {hoveredMember.tensionOnly
                  ? hoveredMember.isSlack
                    ? `只受拉桿・受壓鬆弛退出 N = 0`
                    : `只受拉桿（受拉有效）${fmtNum(hoveredMember.aRel, 2)}A · EA=${fmtNum(hoveredMember.EA, 0)}`
                  : hoveredMember.isAxial
                    ? `軸力桿 ${fmtNum(hoveredMember.aRel, 2)}A · EA=${fmtNum(hoveredMember.EA, 0)}`
                    : hoveredMember.isRigid
                      ? 'EI = ∞ 剛性桿'
                      : `${fmtNum(hoveredMember.iRel, 2)}I`}
                ）
              </span>
              {result && (
                <>
                  {hoveredMember.tensionOnly || hoveredMember.isAxial ? (
                    <span>
                      軸力 N ={' '}
                      {hoveredMember.isSlack
                        ? `0 ${fUnit}（鬆弛）`
                        : `${fmtNum(cleanZero(-hoveredMember.endForcesLocal[0], 1e-6), 2)} ${fUnit}`}
                    </span>
                  ) : (
                    <>
                      <span>
                        M_{hoveredMember.startNodeId}
                        {hoveredMember.endNodeId} = {fmtNum(cleanZero(-hoveredMember.endForcesLocal[2], 1e-6), 2)} {mUnit}
                      </span>
                      <span>
                        M_{hoveredMember.endNodeId}
                        {hoveredMember.startNodeId} = {fmtNum(cleanZero(-hoveredMember.endForcesLocal[5], 1e-6), 2)} {mUnit}
                      </span>
                    </>
                  )}
                  <span>
                    θ_{hoveredMember.startNodeId} = {fmtNum(cleanZero(-hoveredMember.thetaStart, 1e-12), 5)} rad
                  </span>
                  <span>
                    θ_{hoveredMember.endNodeId} = {fmtNum(cleanZero(-hoveredMember.thetaEnd, 1e-12), 5)} rad
                  </span>
                  <span>
                    最大撓度 v = {fmtNum(hoveredMember.maxAbsDeflection.v * 1000, 3)} mm（x={fmtNum(hoveredMember.maxAbsDeflection.x, 2)}m）
                  </span>
                </>
              )}
            </div>
          ) : result ? (
            <span>
              將游標移至任一桿件上可即時檢視內力、桿端轉角與最大撓度；靜力平衡檢核：ΣFx ={' '}
              <span className="font-mono">{fmtNum(result.staticCheck.sumFx, 4)}</span> · ΣFy ={' '}
              <span className="font-mono">{fmtNum(result.staticCheck.sumFy, 4)}</span> · ΣMz ={' '}
              <span className="font-mono">{fmtNum(result.staticCheck.sumMz, 4)}</span>
            </span>
          ) : (
            <span>請於上方結構簡圖補齊桿件或支承以恢復求解。</span>
          )}
          <span className="font-mono text-[11px]">
            軸力：拉力(+) · 桿端彎矩：CW+ · 節點轉角：CW(↻)+
          </span>
        </div>
      </div>
    </div>
  );
};
