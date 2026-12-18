import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronRight, Scale } from 'lucide-react';
import type {
  DirectStiffnessUnitCase,
  DisplacementQuery,
  FrameAnalysisResult,
  FrameModel,
  FrameSolutionMethod,
  MemberFemStepDetail,
  PolySegment,
  QueryDof,
  RedundantSpec,
  SupportType,
  SymmetryHalfSolution,
  SyntheticMdColumn,
  SyntheticMdTableRow,
} from '../types/frame';
import { getEffectiveInternalJoint, getSupportRestraints, getUdlInterval } from '../engine/femEngine';
import { cleanZero, fmtNum, fmtSigned, formatMatrixLatex, formatVectorLatex } from '../engine/matrixMath';
import { getLoadDisplayLabel } from '../engine/symbolicLoad';
import { MathBlock, MathInline } from './MathFormula';
import { FrameCastiglianoSection } from './FrameCastiglianoSection';
import { TrussCastiglianoSection } from './TrussCastiglianoSection';
import { TrussSolutionsSection } from './TrussSolutionsSection';
import { FrameTensionOnlyDerivationSection } from './FrameTensionOnlyDerivationSection';
import type { TrussCastiglianoConfig } from '../engine/trussCastiglianoSolver';

interface FrameSolutionsViewProps {
  result: FrameAnalysisResult;
  onChangeDisplacementQuery: (query: DisplacementQuery) => void;
  onChangeCustomRedundants?: (ids: string[] | undefined) => void;
  activeMethod?: FrameSolutionMethod;
  onChangeActiveMethod?: (method: FrameSolutionMethod) => void;
  castiglianoConfig?: TrussCastiglianoConfig;
  onChangeCastiglianoConfig?: (config: TrussCastiglianoConfig) => void;
  configLoadToken?: number;
}

const METHOD_TABS: Array<{
  id: FrameSolutionMethod;
  label: string;
  group: '位移法' | '力法／能量法' | '桁架專法';
}> = [
  { id: 'slope_deflection', label: '傾角變位法', group: '位移法' },
  { id: 'moment_distribution', label: '綜合彎矩分配法', group: '位移法' },
  { id: 'direct_stiffness', label: '直接勁度法', group: '位移法' },
  { id: 'matrix_stiffness', label: '傳統結構矩陣法', group: '位移法' },
  { id: 'consistent_deformation', label: '諧合變位法', group: '力法／能量法' },
  { id: 'least_work', label: '最小功法', group: '力法／能量法' },
  { id: 'unit_load', label: '單位力法', group: '力法／能量法' },
  { id: 'castigliano', label: '卡氏第二定理', group: '力法／能量法' },
  { id: 'truss_castigliano', label: '廣義卡二定理', group: '力法／能量法' },
  { id: 'truss_joints', label: '節點法', group: '桁架專法' },
  { id: 'truss_sections', label: '剖面法', group: '桁架專法' },
  { id: 'truss_loop', label: '迴路法', group: '桁架專法' },
];

type StructureCategory = 'beam_frame' | 'composite' | 'truss';

const STRUCTURE_CATEGORY_META: Array<{
  id: StructureCategory;
  label: string;
  desc: string;
}> = [
  {
    id: 'beam_frame',
    label: '樑、剛架結構',
    desc: '一般梁與平面剛架（承受彎矩與剪力），啟用位移法、力法與能量法（含廣義卡二定理），停用純桁架專法',
  },
  {
    id: 'composite',
    label: '複合結構',
    desc: '梁／剛架與桁架軸力桿混接，啟用傾角變位法、直接勁度法、矩陣法與力法／能量法（含廣義卡二定理），停用彎矩分配法與純桁架專法',
  },
  {
    id: 'truss',
    label: '桁架結構',
    desc: '純平面桁架，啟用節點法／剖面法／迴路法、直接勁度法、結構矩陣法與能量法（含廣義卡二定理），停用傾角變位法與彎矩分配法',
  },
];

const CATEGORY_ALLOWED_METHODS: Record<StructureCategory, Set<FrameSolutionMethod>> = {
  beam_frame: new Set<FrameSolutionMethod>([
    'slope_deflection',
    'moment_distribution',
    'direct_stiffness',
    'matrix_stiffness',
    'consistent_deformation',
    'least_work',
    'unit_load',
    'castigliano',
    'truss_castigliano',
  ]),
  composite: new Set<FrameSolutionMethod>([
    'slope_deflection',
    'direct_stiffness',
    'matrix_stiffness',
    'consistent_deformation',
    'least_work',
    'unit_load',
    'castigliano',
    'truss_castigliano',
  ]),
  truss: new Set<FrameSolutionMethod>([
    'truss_joints',
    'truss_sections',
    'truss_loop',
    'truss_castigliano',
    'direct_stiffness',
    'matrix_stiffness',
    'consistent_deformation',
    'least_work',
    'unit_load',
    'castigliano',
  ]),
};

function detectStructureCategory(res: FrameAnalysisResult): StructureCategory {
  if (res.truss?.applicable) return 'truss';
  if (res.members.some((m) => m.isAxial)) return 'composite';
  return 'beam_frame';
}

const StepCard: React.FC<{
  stepNum: number;
  title: string;
  children: React.ReactNode;
}> = ({ stepNum, title, children }) => (
  <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
    <div className="flex items-baseline gap-2.5 border-b border-slate-100 pb-3 dark:border-slate-800">
      <span className="font-mono text-xs font-bold text-blue-700 dark:text-sky-400">
        步驟 {String(stepNum).padStart(2, '0')}
      </span>
      <h3 className="text-sm font-bold text-slate-950 dark:text-white">{title}</h3>
    </div>
    <div className="mt-3.5 space-y-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
      {children}
    </div>
  </section>
);

function resolveFramePrimarySupport(
  origSupport: SupportType,
  nodeId: string,
  redundants?: RedundantSpec[]
): { support: SupportType; transformed: boolean } {
  if (!redundants || redundants.length === 0) {
    return { support: origSupport, transformed: false };
  }
  const [origRx, origRy, origMz] = getSupportRestraints(origSupport);
  let rx = origRx;
  let ry = origRy;
  let mz = origMz;
  for (const r of redundants) {
    if (r.targetId !== nodeId) continue;
    if (r.kind === 'support_rx') rx = false;
    else if (r.kind === 'support_ry') ry = false;
    else if (r.kind === 'support_mz') mz = false;
  }
  let next: SupportType = 'free';
  if (rx && ry && mz) next = origSupport === 'fixed_y' ? 'fixed_y' : 'fixed';
  else if (rx && ry && !mz) next = 'pin';
  else if (!rx && ry && !mz) next = 'roller_x';
  else if (rx && !ry && !mz) next = 'roller_y';
  else if (!rx && ry && mz) next = 'guided_x';
  else if (rx && !ry && mz) next = 'guided_y';
  else next = 'free';
  return { support: next, transformed: next !== origSupport };
}

/** Unified engineering support glyph supporting all 7 support types for frame & truss step diagrams */
const FrameSupportGlyph: React.FC<{
  support: SupportType;
  cx: number;
  cy: number;
  cxAvg: number;
  transformed?: boolean;
  highlight?: boolean;
}> = ({ support, cx, cy, cxAvg, transformed, highlight }) => {
  if (support === 'free') return null;
  const stroke = transformed ? '#0369A1' : highlight ? '#1D4ED8' : '#334155';
  const fill = transformed ? '#E0F2FE' : highlight ? '#DBEAFE' : '#E2E8F0';
  const side = cx >= cxAvg ? 1 : -1;

  if (support === 'fixed') {
    const gy = cy + 2;
    return (
      <g>
        <line x1={cx - 10} y1={gy} x2={cx + 10} y2={gy} stroke={stroke} strokeWidth={2.2} />
        {[-8, -3, 2, 7].map((dx) => (
          <line key={dx} x1={cx + dx} y1={gy} x2={cx + dx - 3} y2={gy + 4.5} stroke={stroke} strokeWidth={1.1} />
        ))}
      </g>
    );
  }

  if (support === 'fixed_y') {
    const gx = cx + side * 2;
    return (
      <g>
        <line x1={gx} y1={cy - 10} x2={gx} y2={cy + 10} stroke={stroke} strokeWidth={2.2} />
        {[-8, -3, 2, 7].map((dy) => (
          <line key={dy} x1={gx} y1={cy + dy} x2={gx + side * 4.5} y2={cy + dy + 3} stroke={stroke} strokeWidth={1.1} />
        ))}
      </g>
    );
  }

  if (support === 'pin') {
    const ty = cy + 1.5;
    const by = cy + 11.5;
    return (
      <g>
        <polygon points={`${cx},${ty} ${cx - 7},${by} ${cx + 7},${by}`} fill={fill} stroke={stroke} strokeWidth={1.25} />
        <line x1={cx - 9.5} y1={by} x2={cx + 9.5} y2={by} stroke={stroke} strokeWidth={1.4} />
        {[-7, -2.5, 2, 6.5].map((dx) => (
          <line key={dx} x1={cx + dx} y1={by} x2={cx + dx - 2.6} y2={by + 3.5} stroke={stroke} strokeWidth={1.0} />
        ))}
      </g>
    );
  }

  if (support === 'roller_x') {
    const ty = cy + 1.5;
    const by = cy + 10;
    const ry = by + 2.3;
    const gy = by + 4.8;
    return (
      <g>
        <polygon points={`${cx},${ty} ${cx - 6.5},${by} ${cx + 6.5},${by}`} fill={fill} stroke={stroke} strokeWidth={1.2} />
        <circle cx={cx - 3.6} cy={ry} r={2} fill="#FFFFFF" stroke={stroke} strokeWidth={1.1} />
        <circle cx={cx + 3.6} cy={ry} r={2} fill="#FFFFFF" stroke={stroke} strokeWidth={1.1} />
        <line x1={cx - 9.5} y1={gy} x2={cx + 9.5} y2={gy} stroke={stroke} strokeWidth={1.4} />
      </g>
    );
  }

  if (support === 'roller_y') {
    const tx = cx + side * 1.5;
    const bx = cx + side * 10;
    const rx = bx + side * 2.3;
    const gx = bx + side * 4.8;
    return (
      <g>
        <polygon points={`${tx},${cy} ${bx},${cy - 6.5} ${bx},${cy + 6.5}`} fill={fill} stroke={stroke} strokeWidth={1.2} />
        <circle cx={rx} cy={cy - 3.6} r={2} fill="#FFFFFF" stroke={stroke} strokeWidth={1.1} />
        <circle cx={rx} cy={cy + 3.6} r={2} fill="#FFFFFF" stroke={stroke} strokeWidth={1.1} />
        <line x1={gx} y1={cy - 9.5} x2={gx} y2={cy + 9.5} stroke={stroke} strokeWidth={1.4} />
      </g>
    );
  }

  if (support === 'guided_x') {
    const py = cy + 3;
    const ry = py + 4.5;
    const gy = py + 7.2;
    return (
      <g>
        <rect x={cx - 7} y={py} width={14} height={3.5} fill={fill} stroke={stroke} strokeWidth={1.2} />
        <circle cx={cx - 3.8} cy={ry + 1.2} r={1.8} fill="#FFFFFF" stroke={stroke} strokeWidth={1.1} />
        <circle cx={cx + 3.8} cy={ry + 1.2} r={1.8} fill="#FFFFFF" stroke={stroke} strokeWidth={1.1} />
        <line x1={cx - 9.5} y1={gy + 1.2} x2={cx + 9.5} y2={gy + 1.2} stroke={stroke} strokeWidth={1.4} />
      </g>
    );
  }

  // guided_y
  const px = cx + side * 3;
  const rx = px + side * 4.5;
  const gx = px + side * 7.2;
  return (
    <g>
      <rect
        x={side > 0 ? px : px - 3.5}
        y={cy - 7}
        width={3.5}
        height={14}
        fill={fill}
        stroke={stroke}
        strokeWidth={1.2}
      />
      <circle cx={rx + side * 1.2} cy={cy - 3.8} r={1.8} fill="#FFFFFF" stroke={stroke} strokeWidth={1.1} />
      <circle cx={rx + side * 1.2} cy={cy + 3.8} r={1.8} fill="#FFFFFF" stroke={stroke} strokeWidth={1.1} />
      <line x1={gx + side * 1.2} y1={cy - 9.5} x2={gx + side * 1.2} y2={cy + 9.5} stroke={stroke} strokeWidth={1.4} />
    </g>
  );
};

const UnitDisplacementDiagramSvg: React.FC<{
  result: FrameAnalysisResult;
  unitCase: DirectStiffnessUnitCase;
}> = ({ result, unitCase }) => {
  const nodes = result.model.nodes;
  const members = result.members;
  if (nodes.length === 0) return null;

  const xs = nodes.map((n) => n.x);
  const ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);
  const maxSpan = Math.max(spanX, spanY, 1);

  const W = 240;
  const H = 148;
  const padX = 32;
  const padY = 26;
  const scale = Math.min((W - 2 * padX) / spanX, (H - 2 * padY) / spanY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const toX = (x: number) => W / 2 + (x - cx) * scale;
  const toY = (y: number) => H / 2 - (y - cy) * scale;

  let maxDisp = 0;
  for (const n of nodes) {
    const p = unitCase.nodalPattern[n.id];
    if (p) {
      const mag = Math.hypot(p.ux, p.uy);
      if (mag > maxDisp) maxDisp = mag;
    }
  }
  const dispVisScale = maxDisp > 1e-9 ? (0.16 * maxSpan) / maxDisp : 0;
  const rotVisRad = 0.42;

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  const modMemberMap = new Map(
    result.directStiffness.modifiedMembers.map((mm) => [mm.memberId, mm])
  );

  const buildDeformedPath = (m: FrameAnalysisResult['members'][number]) => {
    const ni = nodeMap.get(m.startNodeId);
    const nj = nodeMap.get(m.endNodeId);
    if (!ni || !nj) return '';
    const pi = unitCase.nodalPattern[ni.id] ?? { ux: 0, uy: 0, thetaCW: 0 };
    const pj = unitCase.nodalPattern[nj.id] ?? { ux: 0, uy: 0, thetaCW: 0 };

    const uix = pi.ux * dispVisScale;
    const uiy = pi.uy * dispVisScale;
    const ujx = pj.ux * dispVisScale;
    const ujy = pj.uy * dispVisScale;

    const c = m.cos;
    const s = m.sin;
    const L = m.length;

    const u1 = c * uix + s * uiy;
    const v1 = -s * uix + c * uiy;
    const u2 = c * ujx + s * ujy;
    const v2 = -s * ujx + c * ujy;

    let th1 = -pi.thetaCW * rotVisRad;
    let th2 = -pj.thetaCW * rotVisRad;

    const modInfo = modMemberMap.get(m.memberId);
    const startPin =
      Boolean(modInfo?.effHingeStart) || m.hingeStart || ni.internalJoint === 'hinge';
    const endPin =
      Boolean(modInfo?.effHingeEnd) || m.hingeEnd || nj.internalJoint === 'hinge';

    if (m.isRigid || (startPin && endPin)) {
      th1 = (v2 - v1) / L;
      th2 = (v2 - v1) / L;
    } else if (startPin) {
      th1 = (1.5 * (v2 - v1)) / L - 0.5 * th2;
    } else if (endPin) {
      th2 = (1.5 * (v2 - v1)) / L - 0.5 * th1;
    }

    const steps = 20;
    const pts: string[] = [];
    for (let k = 0; k <= steps; k++) {
      const xi = k / steps;
      const xi2 = xi * xi;
      const xi3 = xi2 * xi;
      const h1 = 1 - 3 * xi2 + 2 * xi3;
      const h2 = xi - 2 * xi2 + xi3;
      const h3 = 3 * xi2 - 2 * xi3;
      const h4 = -xi2 + xi3;
      const u = (1 - xi) * u1 + xi * u2;
      const v = h1 * v1 + h2 * L * th1 + h3 * v2 + h4 * L * th2;
      const gx = ni.x + xi * (nj.x - ni.x) + u * c - v * s;
      const gy = ni.y + xi * (nj.y - ni.y) + u * s + v * c;
      pts.push(`${k === 0 ? 'M' : 'L'} ${toX(gx).toFixed(1)} ${toY(gy).toFixed(1)}`);
    }
    return pts.join(' ');
  };

  // Find active node for indicator arrow
  const activeRotNode =
    unitCase.kind === 'rotation'
      ? nodes.find((n) => Math.abs(unitCase.nodalPattern[n.id]?.thetaCW ?? 0) > 1e-6)
      : undefined;

  const isHorizSway =
    unitCase.kind === 'sway' &&
    (unitCase.primaryDir === 'ux' ||
      (unitCase.primaryDir !== 'uy' &&
        nodes.some((n) => Math.abs(unitCase.nodalPattern[n.id]?.ux ?? 0) > 1e-5)));

  const activeSwayNode =
    unitCase.kind === 'sway'
      ? (() => {
          if (isHorizSway) {
            // Prefer a node with pure horizontal unit displacement (ux = 1, uy = 0), then primaryNodeId, then max |ux|
            const pureUnitX = nodes
              .filter((n) => {
                const p = unitCase.nodalPattern[n.id];
                return p && Math.abs(p.ux - 1) < 1e-4 && Math.abs(p.uy) < 1e-4;
              })
              .sort((a, b) => (Math.abs(b.y - a.y) > 1e-6 ? b.y - a.y : a.x - b.x));
            if (pureUnitX.length > 0) return pureUnitX[0];

            if (unitCase.primaryNodeId) {
              const pn = nodes.find((n) => n.id === unitCase.primaryNodeId);
              if (pn && Math.abs(unitCase.nodalPattern[pn.id]?.ux ?? 0) > 1e-5) return pn;
            }

            return nodes.reduce<typeof nodes[number] | undefined>((best, n) => {
              const p = unitCase.nodalPattern[n.id];
              if (!p || Math.abs(p.ux) < 1e-6) return best;
              if (!best) return n;
              const bp = unitCase.nodalPattern[best.id];
              const bUx = bp ? Math.abs(bp.ux) : 0;
              if (Math.abs(p.ux) > bUx + 1e-6) return n;
              if (Math.abs(Math.abs(p.ux) - bUx) < 1e-6 && n.y >= best.y && n.x <= best.x) return n;
              return best;
            }, undefined);
          }

          if (unitCase.primaryNodeId) {
            const pn = nodes.find((n) => n.id === unitCase.primaryNodeId);
            if (pn) return pn;
          }

          return nodes.reduce<typeof nodes[number] | undefined>((best, n) => {
            const p = unitCase.nodalPattern[n.id];
            if (!p) return best;
            const mag = Math.hypot(p.ux, p.uy);
            if (mag < 1e-6) return best;
            if (!best) return n;
            const bp = unitCase.nodalPattern[best.id];
            const bMag = bp ? Math.hypot(bp.ux, bp.uy) : 0;
            if (mag > bMag + 1e-6) return n;
            if (Math.abs(mag - bMag) < 1e-6 && n.y >= best.y && n.x <= best.x) return n;
            return best;
          }, undefined);
        })()
      : undefined;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-36 w-full max-w-[260px] shrink-0 rounded-lg border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60"
      role="img"
      aria-label={`單位變位圖 ${unitCase.description}`}
    >
      {/* Undeformed dashed geometry */}
      {members.map((m) => {
        const ni = nodeMap.get(m.startNodeId);
        const nj = nodeMap.get(m.endNodeId);
        if (!ni || !nj) return null;
        return (
          <line
            key={`u-${m.memberId}`}
            x1={toX(ni.x)}
            y1={toY(ni.y)}
            x2={toX(nj.x)}
            y2={toY(nj.y)}
            className="stroke-slate-400/75 dark:stroke-slate-400/70"
            strokeWidth={1.25}
            strokeDasharray="4 3"
          />
        );
      })}

      {/* Deformed Hermite cubic elastic curves + flush member-end hinge circles */}
      {(() => {
        const isPureTruss = Boolean(result.truss?.applicable);
        return members.map((m) => {
          const ni = nodeMap.get(m.startNodeId);
          const nj = nodeMap.get(m.endNodeId);
          if (!ni || !nj) return null;
          const pi = unitCase.nodalPattern[ni.id] ?? { ux: 0, uy: 0, thetaCW: 0 };
          const pj = unitCase.nodalPattern[nj.id] ?? { ux: 0, uy: 0, thetaCW: 0 };
          const dx1 = toX(ni.x + pi.ux * dispVisScale);
          const dy1 = toY(ni.y + pi.uy * dispVisScale);
          const dx2 = toX(nj.x + pj.ux * dispVisScale);
          const dy2 = toY(nj.y + pj.uy * dispVisScale);
          const segLen = Math.hypot(dx2 - dx1, dy2 - dy1) || 1;
          const ux = (dx2 - dx1) / segLen;
          const uy = (dy2 - dy1) / segLen;
          const startNodeHinge = getEffectiveInternalJoint(ni) === 'hinge';
          const endNodeHinge = getEffectiveInternalJoint(nj) === 'hinge';
          return (
            <g key={`d-${m.memberId}`}>
              <path
                d={buildDeformedPath(m)}
                fill="none"
                className="stroke-blue-600 dark:stroke-sky-400"
                strokeWidth={m.isRigid ? 3.2 : 2.2}
                strokeLinecap="round"
              />
              {!isPureTruss && m.hingeStart && !startNodeHinge && (
                <circle
                  cx={dx1 + ux * 5.5}
                  cy={dy1 + uy * 5.5}
                  r={2.8}
                  className="fill-white stroke-blue-600 dark:fill-slate-950 dark:stroke-sky-400"
                  strokeWidth={1.4}
                />
              )}
              {!isPureTruss && m.hingeEnd && !endNodeHinge && (
                <circle
                  cx={dx2 - ux * 5.5}
                  cy={dy2 - uy * 5.5}
                  r={2.8}
                  className="fill-white stroke-blue-600 dark:fill-slate-950 dark:stroke-sky-400"
                  strokeWidth={1.4}
                />
              )}
            </g>
          );
        });
      })()}

      {/* Support marks + node labels (no hollow circles on rigid joints) */}
      {nodes.map((n) => {
        const sx = toX(n.x);
        const sy = toY(n.y);
        const p = unitCase.nodalPattern[n.id] ?? { ux: 0, uy: 0, thetaCW: 0 };
        const dx = toX(n.x + p.ux * dispVisScale);
        const dy = toY(n.y + p.uy * dispVisScale);
        const isHingeNode =
          Boolean(result.truss?.applicable) || getEffectiveInternalJoint(n) === 'hinge';

        return (
          <g key={n.id}>
            <FrameSupportGlyph support={n.support} cx={sx} cy={sy} cxAvg={toX(cx)} />
            {isHingeNode && (
              <circle
                cx={dx}
                cy={dy}
                r={3.2}
                className="fill-white stroke-blue-600 dark:fill-slate-950 dark:stroke-sky-400"
                strokeWidth={1.5}
              />
            )}
            <text
              x={sx + (n.x >= cx ? 7 : -12)}
              y={sy + (n.y >= cy ? -7 : 15)}
              className="fill-slate-600 font-mono text-[10px] font-bold dark:fill-slate-300"
            >
              {n.id}
            </text>
          </g>
        );
      })}

      {/* Active CW rotation indicator */}
      {activeRotNode && (() => {
        const cxN = toX(activeRotNode.x);
        const cyN = toY(activeRotNode.y);
        return (
          <g>
            <path
              d={`M ${cxN - 9} ${cyN - 7} A 11 11 0 0 1 ${cxN + 9} ${cyN - 5}`}
              fill="none"
              className="stroke-rose-600 dark:stroke-rose-400"
              strokeWidth={1.6}
            />
            <polygon
              points={`${cxN + 11},${cyN - 3} ${cxN + 5.5},${cyN - 4} ${cxN + 9},${cyN - 9}`}
              className="fill-rose-600 dark:fill-rose-400"
            />
            <text
              x={cxN}
              y={Math.max(12, cyN - 15)}
              textAnchor="middle"
              className="fill-rose-600 font-mono text-[9.5px] font-bold dark:fill-rose-400"
            >
              θ=1 (CW)
            </text>
          </g>
        );
      })()}

      {/* Active sway displacement indicator (strictly horizontal arrow for horizontal sway DOFs) */}
      {activeSwayNode && (() => {
        const p = unitCase.nodalPattern[activeSwayNode.id];
        if (!p) return null;
        const x0 = toX(activeSwayNode.x);
        const y0 = toY(activeSwayNode.y);
        const x1 = toX(activeSwayNode.x + p.ux * dispVisScale);
        const y1 = toY(activeSwayNode.y + p.uy * dispVisScale);
        const swayLabel = `${unitCase.symbol.replace('\\Delta', 'Δ').replace('_', '')}=1`;

        if (isHorizSway) {
          const hLen = Math.abs(x1 - x0);
          if (hLen < 2) return null;
          const dirX = x1 >= x0 ? 1 : -1;
          const yArrow = Math.max(18, y0 - 9);
          const ax = x1 - dirX * 5;
          const hasVertCoupling = Math.abs(y1 - y0) > 1.5;
          return (
            <g>
              {hasVertCoupling && (
                <line
                  x1={x1}
                  y1={y0}
                  x2={x1}
                  y2={y1}
                  className="stroke-rose-500/60 dark:stroke-rose-400/60"
                  strokeWidth={1}
                  strokeDasharray="2.5 2"
                />
              )}
              <line
                x1={x0}
                y1={yArrow}
                x2={x1}
                y2={yArrow}
                className="stroke-rose-600 dark:stroke-rose-400"
                strokeWidth={1.6}
              />
              <polygon
                points={`${x1},${yArrow} ${ax},${yArrow - 3} ${ax},${yArrow + 3}`}
                className="fill-rose-600 dark:fill-rose-400"
              />
              <text
                x={(x0 + x1) / 2}
                y={Math.max(11, yArrow - 5)}
                textAnchor="middle"
                className="fill-rose-600 font-mono text-[9.5px] font-bold dark:fill-rose-400"
              >
                {swayLabel}
              </text>
            </g>
          );
        }

        const len = Math.hypot(x1 - x0, y1 - y0);
        if (len < 2) return null;
        const ux = (x1 - x0) / len;
        const uy = (y1 - y0) / len;
        const ax = x1 - ux * 5;
        const ay = y1 - uy * 5;
        return (
          <g>
            <line
              x1={x0}
              y1={y0 - 9}
              x2={x1}
              y2={y1 - 9}
              className="stroke-rose-600 dark:stroke-rose-400"
              strokeWidth={1.6}
            />
            <polygon
              points={`${x1},${y1 - 9} ${ax - uy * 3},${ay - 9 + ux * 3} ${ax + uy * 3},${ay - 9 - ux * 3}`}
              className="fill-rose-600 dark:fill-rose-400"
            />
            <text
              x={(x0 + x1) / 2}
              y={Math.max(12, Math.min(y0, y1) - 14)}
              textAnchor="middle"
              className="fill-rose-600 font-mono text-[9.5px] font-bold dark:fill-rose-400"
            >
              {swayLabel}
            </text>
          </g>
        );
      })()}
    </svg>
  );
};

const NodalDisplacementSummaryTable: React.FC<{
  nodeIds: string[];
  displacements: Record<string, { ux: number; uy: number; theta: number }>;
  baseEI: number;
  onInspectDof?: (nodeId: string, dof: QueryDof) => void;
  inspectLabel?: string;
}> = ({ nodeIds, displacements, baseEI, onInspectDof, inspectLabel = '詳解' }) => (
  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
    <table className="w-full border-collapse text-left text-xs">
      <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
        <tr>
          <th className="px-3 py-2 font-medium">節點</th>
          <th className="px-3 py-2 text-right font-medium">uₓ (mm)</th>
          <th className="px-3 py-2 text-right font-medium">EI₀·uₓ</th>
          <th className="px-3 py-2 text-right font-medium">uᵧ (mm)</th>
          <th className="px-3 py-2 text-right font-medium">EI₀·uᵧ</th>
          <th className="px-3 py-2 text-right font-medium">θ (rad, ↻+)</th>
          <th className="px-3 py-2 text-right font-medium">EI₀·θ</th>
          {onInspectDof && <th className="px-3 py-2 text-center font-medium">積分推導</th>}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
        {nodeIds.map((nodeId) => {
          const d = displacements[nodeId] ?? { ux: 0, uy: 0, theta: 0 };
          const thetaCW = cleanZero(-d.theta, 1e-12);
          return (
            <tr key={nodeId}>
              <td className="px-3 py-1.5 font-mono font-bold text-slate-900 dark:text-white">
                {nodeId}
              </td>
              <td className="px-3 py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                {fmtNum(d.ux * 1000, 3)}
                {Math.abs(d.ux) > 1e-9 && (
                  <span className="ml-0.5 text-[10px] text-slate-400">{d.ux > 0 ? '→' : '←'}</span>
                )}
              </td>
              <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {fmtNum(d.ux * baseEI, 3)}
              </td>
              <td className="px-3 py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                {fmtNum(d.uy * 1000, 3)}
                {Math.abs(d.uy) > 1e-9 && (
                  <span className="ml-0.5 text-[10px] text-slate-400">{d.uy > 0 ? '↑' : '↓'}</span>
                )}
              </td>
              <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {fmtNum(d.uy * baseEI, 3)}
              </td>
              <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400 whitespace-nowrap">
                {fmtNum(thetaCW, 6)}
                {Math.abs(thetaCW) > 1e-9 && (
                  <span className="ml-0.5 text-[10px] text-slate-400">
                    {thetaCW > 0 ? '↻' : '↺'}
                  </span>
                )}
              </td>
              <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {fmtNum(thetaCW * baseEI, 3)}
              </td>
              {onInspectDof && (
                <td className="px-2 py-1.5 text-center whitespace-nowrap">
                  <div className="inline-flex items-center gap-1">
                    {(['ux', 'uy', 'theta'] as QueryDof[]).map((dof) => (
                      <button
                        key={dof}
                        type="button"
                        onClick={() => onInspectDof(nodeId, dof)}
                        title={`以${inspectLabel}推導節點 ${nodeId} 之 ${dof}`}
                        className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-sky-700 dark:hover:text-sky-300"
                      >
                        {dof === 'ux' ? 'uₓ' : dof === 'uy' ? 'uᵧ' : 'θ'}
                      </button>
                    ))}
                  </div>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);

const SyntheticMdTable: React.FC<{
  columns: SyntheticMdColumn[];
  rows: SyntheticMdTableRow[];
  mUnit: string;
  title?: string;
  originJointIds?: string[];
  arrivalJointIds?: string[];
}> = ({ columns, rows, mUnit, title, originJointIds, arrivalJointIds }) => {
  const nodeGroups: Array<{ nodeId: string; count: number }> = [];
  for (const col of columns) {
    const last = nodeGroups[nodeGroups.length - 1];
    if (last && last.nodeId === col.nodeId) {
      last.count += 1;
    } else {
      nodeGroups.push({ nodeId: col.nodeId, count: 1 });
    }
  }
  const originSet = new Set(originJointIds ?? []);
  const arrivalSet = new Set(arrivalJointIds ?? []);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="font-semibold text-slate-900 dark:text-white">
          {title ?? '綜合彎矩分配表'}
        </div>
        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
          順時針（CW）為正 · 單位：{mUnit}
        </span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full border-collapse text-right font-mono text-xs tabular-nums">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-100/80 text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              <th className="px-3 py-2 text-left font-sans font-semibold">節點</th>
              {nodeGroups.map((g, i) => {
                const isOrigin = originSet.has(g.nodeId);
                const isArrival = arrivalSet.has(g.nodeId);
                return (
                  <th
                    key={`${g.nodeId}-${i}`}
                    colSpan={g.count}
                    className="border-l border-slate-200 px-2 py-2 text-center font-bold dark:border-slate-800"
                  >
                    <span>節點 {g.nodeId}</span>
                    {isOrigin && (
                      <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                        出發點
                      </span>
                    )}
                    {isArrival && !isOrigin && (
                      <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-blue-800 dark:bg-sky-950/70 dark:text-sky-300">
                        到達點
                      </span>
                    )}
                  </th>
                );
              })}
            </tr>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              <th className="px-3 py-1.5 text-left font-sans font-medium">桿端</th>
              {columns.map((c) => (
                <th
                  key={c.key}
                  className="border-l border-slate-200/80 px-2.5 py-1.5 text-center font-semibold dark:border-slate-800"
                >
                  {c.isSpring ? `${c.nodeId}(kθ)` : `${c.key}${c.isPinModified ? '*' : ''}`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {rows.map((row, idx) => {
              const isSymbolic =
                row.type === 'sway_expr' ||
                row.type === 'sym_dist' ||
                row.type === 'sym_co' ||
                row.type === 'sym_total';
              return (
                <tr
                  key={`${row.label}-${idx}`}
                  className={
                    row.type === 'total' || row.type === 'sym_total'
                      ? 'bg-blue-50/80 font-bold text-blue-950 dark:bg-sky-950/40 dark:text-sky-100'
                      : row.type === 'df' || row.type === 'cof'
                        ? 'bg-slate-50/70 text-slate-600 dark:bg-slate-950/30 dark:text-slate-400'
                        : row.type === 'sway_expr'
                          ? 'bg-amber-50/40 text-amber-900 dark:bg-amber-950/20 dark:text-amber-200'
                          : row.type === 'sym_dist'
                            ? 'bg-emerald-50/35 text-emerald-950 dark:bg-emerald-950/20 dark:text-emerald-200'
                            : row.type === 'sym_co'
                              ? 'bg-violet-50/35 text-violet-950 dark:bg-violet-950/20 dark:text-violet-200'
                              : ''
                  }
                >
                  <td className="px-3 py-1.5 text-left font-sans font-medium whitespace-nowrap">
                    {row.label}
                  </td>
                  {columns.map((c) => {
                    const badge = row.cellBadges?.[c.key];
                    if (isSymbolic) {
                      const txt = row.textValues?.[c.key] ?? '0';
                      const isZero = txt === '0';
                      return (
                        <td
                          key={c.key}
                          className={`border-l border-slate-200/60 px-2.5 py-1.5 whitespace-nowrap dark:border-slate-800/80 ${
                            isZero && !badge ? 'text-slate-400 dark:text-slate-600' : ''
                          }`}
                        >
                          <div className="inline-flex items-center justify-end gap-1">
                            {badge && (
                              <span className="font-sans text-[11px] font-bold text-blue-600 dark:text-sky-400">
                                {badge}
                              </span>
                            )}
                            <span>{txt}</span>
                          </div>
                        </td>
                      );
                    }
                    const val = row.values?.[c.key] ?? 0;
                    const isZero = Math.abs(val) < 1e-6;
                    return (
                      <td
                        key={c.key}
                        className={`border-l border-slate-200/60 px-2.5 py-1.5 dark:border-slate-800/80 ${
                          isZero && row.type !== 'total' && row.type !== 'df'
                            ? 'text-slate-400 dark:text-slate-600'
                            : ''
                        }`}
                      >
                        {fmtNum(
                          val,
                          row.type === 'df' ? 4 : row.type === 'cof' ? 2 : 3
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/** Reusable SVG overlay rendering all nodal & member external loads (UDL, linear, point, moment, uniform_moment) */
const ModelExternalLoadsSvg: React.FC<{
  model: FrameModel;
  toX: (x: number) => number;
  toY: (y: number) => number;
  viewW: number;
  viewH: number;
  uid: string;
  compact?: boolean;
  isPureTruss?: boolean;
}> = ({ model, toX, toY, viewW, viewH, uid, compact = false, isPureTruss = false }) => {
  if (model.nodalLoads.length === 0 && model.memberLoads.length === 0) return null;

  const fUnit = model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));
  const memberMap = new Map(model.members.map((m) => [m.id, m]));
  const loadColor = '#D97706';
  const pointColor = '#EA580C';
  const fontSize = compact ? 8.2 : 8.8;
  const clampX = (x: number) => Math.max(20, Math.min(viewW - 20, x));
  const clampY = (y: number) => Math.max(11, Math.min(viewH - 5, y));

  let maxDistW = 0;
  for (const ld of model.memberLoads) {
    if (ld.type === 'udl') maxDistW = Math.max(maxDistW, Math.abs(ld.w));
    else if (ld.type === 'linear') maxDistW = Math.max(maxDistW, Math.abs(ld.w), Math.abs(ld.w2 ?? 0));
  }
  if (maxDistW < 1e-6) maxDistW = 1;

  const maxDistLen = compact ? 18 : 22;
  const minUdlLen = compact ? 7 : 8;
  const pointLen = compact ? 22 : 28;
  const nodalLen = compact ? 22 : 28;

  return (
    <g>
      <defs>
        <marker
          id={`${uid}-ld`}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="5.5"
          markerHeight="5.5"
          orient="auto"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill={loadColor} />
        </marker>
        <marker
          id={`${uid}-pt`}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="5.8"
          markerHeight="5.8"
          orient="auto"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill={pointColor} />
        </marker>
      </defs>

      {/* Member loads */}
      {model.memberLoads.map((ld) => {
        const mem = memberMap.get(ld.memberId);
        if (!mem) return null;
        const ni = nodeMap.get(mem.startNodeId);
        const nj = nodeMap.get(mem.endNodeId);
        if (!ni || !nj) return null;
        const L = Math.hypot(nj.x - ni.x, nj.y - ni.y);
        if (L < 1e-6) return null;
        const cos = (nj.x - ni.x) / L;
        const sin = (nj.y - ni.y) / L;
        const x1 = toX(ni.x);
        const y1 = toY(ni.y);
        const x2 = toX(nj.x);
        const y2 = toY(nj.y);

        if (ld.type === 'udl' || ld.type === 'linear') {
          const w1 = ld.w;
          const w2 = ld.type === 'linear' ? (ld.w2 ?? 0) : ld.w;
          if (Math.abs(w1) < 1e-6 && Math.abs(w2) < 1e-6) return null;
          const iv = getUdlInterval(ld, L);
          if (iv.b - iv.a <= 1e-6) return null;
          const tStart = iv.a / L;
          const tEnd = iv.b / L;
          const nArrows = Math.max(2, Math.round((compact ? 4 : 5) * Math.max(0.3, tEnd - tStart)));

          let dirSvgX = 0;
          let dirSvgY = 1;
          if (ld.direction === 'global_x' || ld.direction === 'global_x_proj') {
            dirSvgX = 1;
            dirSvgY = 0;
          } else if (ld.direction === 'local_perp') {
            dirSvgX = sin;
            dirSvgY = cos;
          }

          const isInclined = Math.abs(cos) > 1e-4 && Math.abs(sin) > 1e-4;
          const isYProj = ld.direction === 'global_y_proj' && isInclined;
          const isXProj = ld.direction === 'global_x_proj' && isInclined;
          const sxA = x1 + (x2 - x1) * tStart;
          const syA = y1 + (y2 - y1) * tStart;
          const sxB = x1 + (x2 - x1) * tEnd;
          const syB = y1 + (y2 - y1) * tEnd;
          const topY = Math.min(syA, syB);
          const botY = Math.max(syA, syB);
          const leftX = Math.min(sxA, sxB);
          const rightX = Math.max(sxA, sxB);

          const tailPts: Array<{ x: number; y: number }> = [];
          const arrowEls: React.ReactNode[] = [];
          for (let i = 0; i <= nArrows; i++) {
            const frac = i / nArrows;
            const t = tStart + (tEnd - tStart) * frac;
            const wVal = w1 + (w2 - w1) * frac;
            const px = x1 + (x2 - x1) * t;
            const py = y1 + (y2 - y1) * t;
            const rawLen = (Math.abs(wVal) / maxDistW) * maxDistLen;
            const effLen =
              ld.type === 'udl'
                ? Math.max(rawLen, minUdlLen)
                : Math.abs(wVal) > 1e-6
                  ? rawLen
                  : 0;
            const sign = wVal >= 0 ? 1 : -1;
            let tx = px - dirSvgX * sign * effLen;
            let ty = py - dirSvgY * sign * effLen;
            if (isYProj) {
              tx = px;
              ty = sign >= 0 ? topY - Math.max(effLen, 7) : botY + Math.max(effLen, 7);
            } else if (isXProj) {
              tx = sign >= 0 ? leftX - Math.max(effLen, 7) : rightX + Math.max(effLen, 7);
              ty = py;
            }
            tailPts.push({ x: tx, y: ty });
            if (Math.abs(wVal) > 1e-6 && (effLen >= 4 || isYProj || isXProj)) {
              arrowEls.push(
                <line
                  key={i}
                  x1={tx}
                  y1={ty}
                  x2={px - dirSvgX * sign * 2.5}
                  y2={py - dirSvgY * sign * 2.5}
                  stroke={loadColor}
                  strokeWidth={1.25}
                  markerEnd={`url(#${uid}-ld)`}
                />
              );
            }
          }
          const midPt = tailPts[Math.floor(nArrows / 2)];
          const midSign = w1 + w2 >= 0 ? 1 : -1;
          const projSuffix =
            ld.direction === 'global_y_proj' || ld.direction === 'global_x_proj' ? '(投影)' : '';
          const rangeSuffix = iv.isPartial ? `[${fmtNum(iv.a, 1)}~${fmtNum(iv.b, 1)}m]` : '';
          const labelTxt =
            ld.type === 'udl'
              ? `${getLoadDisplayLabel(w1, ld.wExpr, `${fUnit}/m`)}${projSuffix}${rangeSuffix}`
              : `${getLoadDisplayLabel(w1, ld.wExpr, `${fUnit}/m`)}→${getLoadDisplayLabel(w2, ld.w2Expr, `${fUnit}/m`)}${projSuffix}${rangeSuffix}`;

          return (
            <g key={`ml-${ld.id}`}>
              <polyline
                points={tailPts.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ')}
                fill="none"
                stroke={loadColor}
                strokeWidth={1.3}
              />
              {arrowEls}
              <text
                x={clampX(midPt.x - dirSvgX * midSign * 7)}
                y={clampY(midPt.y - dirSvgY * midSign * 6 + (dirSvgY * midSign < 0 ? 5 : 0))}
                textAnchor="middle"
                fontSize={fontSize}
                fontWeight={700}
                fill={loadColor}
                strokeWidth={2.8}
                strokeLinejoin="round"
                className="font-mono [paint-order:stroke] stroke-white/90 dark:stroke-slate-950/90"
              >
                {labelTxt}
              </text>
            </g>
          );
        }

        if (ld.type === 'point') {
          if (Math.abs(ld.w) < 1e-6) return null;
          const a = Math.max(0, Math.min(L, ld.a ?? L / 2));
          const t = a / L;
          const px = x1 + (x2 - x1) * t;
          const py = y1 + (y2 - y1) * t;
          const sign = ld.w >= 0 ? 1 : -1;
          let dirSvgX = 0;
          let dirSvgY = 1;
          if (ld.direction === 'global_x' || ld.direction === 'global_x_proj') {
            dirSvgX = 1;
            dirSvgY = 0;
          } else if (ld.direction === 'local_perp') {
            dirSvgX = sin;
            dirSvgY = cos;
          }
          const tx = px - dirSvgX * sign * pointLen;
          const ty = py - dirSvgY * sign * pointLen;
          return (
            <g key={`ml-${ld.id}`}>
              <line
                x1={tx}
                y1={ty}
                x2={px - dirSvgX * sign * 2.5}
                y2={py - dirSvgY * sign * 2.5}
                stroke={pointColor}
                strokeWidth={2}
                markerEnd={`url(#${uid}-pt)`}
              />
              <text
                x={clampX(tx - dirSvgX * sign * 7)}
                y={clampY(ty - dirSvgY * sign * 6 + (dirSvgY * sign < 0 ? 5 : 0))}
                textAnchor="middle"
                fontSize={fontSize}
                fontWeight={800}
                fill={pointColor}
                strokeWidth={2.8}
                strokeLinejoin="round"
                className="font-mono [paint-order:stroke] stroke-white/90 dark:stroke-slate-950/90"
              >
                {getLoadDisplayLabel(ld.w, ld.wExpr, fUnit, true)}
              </text>
            </g>
          );
        }

        if (ld.type === 'uniform_moment') {
          if (Math.abs(ld.w) < 1e-6) return null;
          const iv = getUdlInterval(ld, L);
          if (iv.b - iv.a <= 1e-6) return null;
          const tStart = iv.a / L;
          const tEnd = iv.b / L;
          const sxA = x1 + (x2 - x1) * tStart;
          const syA = y1 + (y2 - y1) * tStart;
          const sxB = x1 + (x2 - x1) * tEnd;
          const syB = y1 + (y2 - y1) * tEnd;
          const segPx = Math.hypot(sxB - sxA, syB - syA);
          const nArcs = Math.max(2, Math.min(12, Math.round(segPx / 18)));
          const isCW = ld.w >= 0;
          const r = 6.5;
          const midX = 0.5 * (sxA + sxB);
          const midY = 0.5 * (syA + syB);
          return (
            <g key={`ml-${ld.id}`}>
              <line
                x1={sxA}
                y1={syA - 9}
                x2={sxB}
                y2={syB - 9}
                stroke={loadColor}
                strokeOpacity={0.45}
                strokeWidth={1}
                strokeDasharray="3 2"
              />
              {Array.from({ length: nArcs }, (_, i) => {
                const frac = (i + 0.5) / nArcs;
                const ax = sxA + (sxB - sxA) * frac;
                const ay = syA + (syB - syA) * frac;
                const d = isCW
                  ? `M ${(ax - r * 0.8).toFixed(1)} ${(ay - r * 0.55).toFixed(1)} A ${r} ${r} 0 1 1 ${(ax + r * 0.45).toFixed(1)} ${(ay + r * 0.85).toFixed(1)}`
                  : `M ${(ax + r * 0.8).toFixed(1)} ${(ay - r * 0.55).toFixed(1)} A ${r} ${r} 0 1 0 ${(ax - r * 0.45).toFixed(1)} ${(ay + r * 0.85).toFixed(1)}`;
                return (
                  <path
                    key={i}
                    d={d}
                    fill="none"
                    stroke={loadColor}
                    strokeWidth={1.35}
                    markerEnd={`url(#${uid}-ld)`}
                  />
                );
              })}
              <text
                x={clampX(midX)}
                y={clampY(midY - 12)}
                textAnchor="middle"
                fontSize={fontSize}
                fontWeight={700}
                fill={loadColor}
                strokeWidth={2.8}
                strokeLinejoin="round"
                className="font-mono [paint-order:stroke] stroke-white/90 dark:stroke-slate-950/90"
              >
                {getLoadDisplayLabel(ld.w, ld.wExpr, `${mUnit}/m`, true)} {isCW ? '↻' : '↺'}
              </text>
            </g>
          );
        }

        // Concentrated moment on member (ld.w is CW+)
        if (Math.abs(ld.w) < 1e-6) return null;
        const a = Math.max(0, Math.min(L, ld.a ?? L / 2));
        const t = a / L;
        const px = x1 + (x2 - x1) * t;
        const py = y1 + (y2 - y1) * t;
        const isCW = ld.w >= 0;
        const r = 10;
        const d = isCW
          ? `M ${(px - 8.2).toFixed(1)} ${(py - 5.6).toFixed(1)} A ${r} ${r} 0 1 1 ${(px + 4.2).toFixed(1)} ${(py + 9.1).toFixed(1)}`
          : `M ${(px + 8.2).toFixed(1)} ${(py - 5.6).toFixed(1)} A ${r} ${r} 0 1 0 ${(px - 4.2).toFixed(1)} ${(py + 9.1).toFixed(1)}`;
        return (
          <g key={`ml-${ld.id}`}>
            <path
              d={d}
              fill="none"
              stroke={loadColor}
              strokeWidth={1.8}
              markerEnd={`url(#${uid}-ld)`}
            />
            <text
              x={clampX(px)}
              y={clampY(py - 14)}
              textAnchor="middle"
              fontSize={fontSize}
              fontWeight={700}
              fill={loadColor}
              strokeWidth={2.8}
              strokeLinejoin="round"
              className="font-mono [paint-order:stroke] stroke-white/90 dark:stroke-slate-950/90"
            >
              {getLoadDisplayLabel(ld.w, ld.wExpr, mUnit, true)} {isCW ? '↻' : '↺'}
            </text>
          </g>
        );
      })}

      {/* Nodal loads */}
      {model.nodalLoads.map((nl) => {
        const nd = nodeMap.get(nl.nodeId);
        if (!nd) return null;
        const sx = toX(nd.x);
        const sy = toY(nd.y);

        let sumDx = 0;
        let sumDy = 0;
        if (isPureTruss) {
          for (const m of model.members) {
            if (m.startNodeId !== nd.id && m.endNodeId !== nd.id) continue;
            const other = nodeMap.get(m.startNodeId === nd.id ? m.endNodeId : m.startNodeId);
            if (!other) continue;
            const dL = Math.hypot(other.x - nd.x, other.y - nd.y) || 1;
            sumDx += (other.x - nd.x) / dL;
            sumDy += (other.y - nd.y) / dL;
          }
        }

        let fx1 = sx - Math.sign(nl.fx) * nodalLen;
        let fx2 = sx - Math.sign(nl.fx) * 5.5;
        let fxLabelX = sx - Math.sign(nl.fx) * (nodalLen + 4);
        let fxAnchor: 'start' | 'end' = nl.fx > 0 ? 'end' : 'start';
        if (isPureTruss && Math.abs(nl.fx) > 1e-6) {
          const openSideX = sumDx > 0.1 ? -1 : sumDx < -0.1 ? 1 : -Math.sign(nl.fx);
          if (openSideX < 0) {
            fx1 = nl.fx > 0 ? sx - nodalLen : sx - 5.5;
            fx2 = nl.fx > 0 ? sx - 5.5 : sx - nodalLen;
            fxLabelX = sx - nodalLen - 4;
            fxAnchor = 'end';
          } else {
            fx1 = nl.fx > 0 ? sx + 5.5 : sx + nodalLen;
            fx2 = nl.fx > 0 ? sx + nodalLen : sx + 5.5;
            fxLabelX = sx + nodalLen + 4;
            fxAnchor = 'start';
          }
        }

        let fy1 = sy + Math.sign(nl.fy) * nodalLen;
        let fy2 = sy + Math.sign(nl.fy) * 5.5;
        let fyLabelX = sx;
        let fyLabelY = sy + Math.sign(nl.fy) * (nodalLen + 8) + (nl.fy < 0 ? 0 : 4);
        if (isPureTruss && Math.abs(nl.fy) > 1e-6) {
          const openSideSvgY = sumDy > 0.1 ? 1 : sumDy < -0.1 ? -1 : Math.sign(nl.fy);
          if (openSideSvgY > 0) {
            fy1 = nl.fy < 0 ? sy + 5.5 : sy + nodalLen;
            fy2 = nl.fy < 0 ? sy + nodalLen : sy + 5.5;
            fyLabelY = sy + nodalLen + 10;
          } else {
            fy1 = nl.fy < 0 ? sy - nodalLen : sy - 5.5;
            fy2 = nl.fy < 0 ? sy - 5.5 : sy - nodalLen;
            fyLabelY = sy - nodalLen - 5;
          }
        }

        const mzCW = nl.mz >= 0;
        const rM = 11;
        const mzPath = mzCW
          ? `M ${(sx - 9).toFixed(1)} ${(sy - 6.2).toFixed(1)} A ${rM} ${rM} 0 1 1 ${(sx + 4.5).toFixed(1)} ${(sy + 10).toFixed(1)}`
          : `M ${(sx + 9).toFixed(1)} ${(sy - 6.2).toFixed(1)} A ${rM} ${rM} 0 1 0 ${(sx - 4.5).toFixed(1)} ${(sy + 10).toFixed(1)}`;

        return (
          <g key={`nl-${nl.id}`}>
            {Math.abs(nl.fx) > 1e-6 && (
              <>
                <line
                  x1={fx1}
                  y1={sy}
                  x2={fx2}
                  y2={sy}
                  stroke={loadColor}
                  strokeWidth={2}
                  markerEnd={`url(#${uid}-ld)`}
                />
                <text
                  x={clampX(fxLabelX)}
                  y={clampY(sy - 5)}
                  textAnchor={fxAnchor}
                  fontSize={fontSize}
                  fontWeight={800}
                  fill={loadColor}
                  strokeWidth={2.8}
                  strokeLinejoin="round"
                  className="font-mono [paint-order:stroke] stroke-white/90 dark:stroke-slate-950/90"
                >
                  {getLoadDisplayLabel(nl.fx, nl.fxExpr, fUnit, true)}
                </text>
              </>
            )}
            {Math.abs(nl.fy) > 1e-6 && (
              <>
                <line
                  x1={sx}
                  y1={fy1}
                  x2={sx}
                  y2={fy2}
                  stroke={loadColor}
                  strokeWidth={2}
                  markerEnd={`url(#${uid}-ld)`}
                />
                <text
                  x={clampX(fyLabelX)}
                  y={clampY(fyLabelY)}
                  textAnchor="middle"
                  fontSize={fontSize}
                  fontWeight={800}
                  fill={loadColor}
                  strokeWidth={2.8}
                  strokeLinejoin="round"
                  className="font-mono [paint-order:stroke] stroke-white/90 dark:stroke-slate-950/90"
                >
                  {getLoadDisplayLabel(nl.fy, nl.fyExpr, fUnit, true)}
                </text>
              </>
            )}
            {Math.abs(nl.mz) > 1e-6 && (
              <>
                <path
                  d={mzPath}
                  fill="none"
                  stroke={loadColor}
                  strokeWidth={1.9}
                  markerEnd={`url(#${uid}-ld)`}
                />
                <text
                  x={clampX(sx + 14)}
                  y={clampY(sy - 10)}
                  textAnchor="start"
                  fontSize={fontSize}
                  fontWeight={800}
                  fill={loadColor}
                  strokeWidth={2.8}
                  strokeLinejoin="round"
                  className="font-mono [paint-order:stroke] stroke-white/90 dark:stroke-slate-950/90"
                >
                  {getLoadDisplayLabel(nl.mz, nl.mzExpr, mUnit, true)} {mzCW ? '↻' : '↺'}
                </text>
              </>
            )}
          </g>
        );
      })}
    </g>
  );
};

const HalfStructureDiagramSvg: React.FC<{
  half: SymmetryHalfSolution;
  axisX: number;
  forForceMethod: boolean;
}> = ({ half, axisX, forForceMethod }) => {
  const model = forForceMethod ? half.forceModel : half.dispModel;
  const nodes = model.nodes;
  const members = model.members;
  if (nodes.length === 0) return null;

  const xs = [...nodes.map((n) => n.x), axisX];
  const ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);

  const W = 290;
  const H = 182;
  const padX = 50;
  const padTop = 44;
  const padBot = 34;
  const scale = Math.min((W - 2 * padX) / spanX, (H - padTop - padBot) / spanY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const toX = (x: number) => W / 2 + (x - cx) * scale;
  const toY = (y: number) => padTop + (H - padTop - padBot) / 2 - (y - cy) * scale;

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const halfStiffSet = new Set(half.halfStiffnessMemberIds);
  const cutSet = new Set(half.cutNodeIds);
  const axSvgX = toX(axisX);
  const isPureTruss = members.length > 0 && members.every((m) => m.isAxial);
  const uid = `half-${half.title.length}-${forForceMethod ? 'f' : 'd'}-${nodes.length}`;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-44 w-full max-w-[300px] shrink-0 rounded-lg border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60"
      role="img"
      aria-label={`${half.title}簡圖`}
    >
      {/* Symmetry axis dashed line */}
      <line
        x1={axSvgX}
        y1={10}
        x2={axSvgX}
        y2={H - 10}
        className="stroke-rose-500/70 dark:stroke-rose-400/70"
        strokeWidth={1.3}
        strokeDasharray="5 3"
      />
      <text
        x={Math.min(W - 28, axSvgX + 4)}
        y={16}
        className="fill-rose-600 font-mono text-[9px] font-bold dark:fill-rose-400"
      >
        對稱軸
      </text>

      {/* Members */}
      {members.map((m) => {
        const ni = nodeMap.get(m.startNodeId);
        const nj = nodeMap.get(m.endNodeId);
        if (!ni || !nj) return null;
        const x1 = toX(ni.x);
        const y1 = toY(ni.y);
        const x2 = toX(nj.x);
        const y2 = toY(nj.y);
        const lenPx = Math.hypot(x2 - x1, y2 - y1) || 1;
        const ux = (x2 - x1) / lenPx;
        const uy = (y2 - y1) / lenPx;
        const startNodeHinge = getEffectiveInternalJoint(ni) === 'hinge';
        const endNodeHinge = getEffectiveInternalJoint(nj) === 'hinge';
        const isHalfStiff = halfStiffSet.has(m.id);
        const isSlideBeam = m.releaseEnd === 'slide_shear';
        return (
          <g key={m.id}>
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              className="stroke-slate-800 dark:stroke-slate-200"
              strokeWidth={m.isRigid ? 3.8 : 2.4}
              strokeLinecap="round"
            />
            {!isPureTruss && m.releaseStart === 'hinge' && !startNodeHinge && (
              <circle
                cx={x1 + ux * 5.5}
                cy={y1 + uy * 5.5}
                r={2.8}
                className="fill-white stroke-blue-600 dark:fill-slate-950 dark:stroke-sky-400"
                strokeWidth={1.4}
              />
            )}
            {!isPureTruss && m.releaseEnd === 'hinge' && !endNodeHinge && (
              <circle
                cx={x2 - ux * 5.5}
                cy={y2 - uy * 5.5}
                r={2.8}
                className="fill-white stroke-blue-600 dark:fill-slate-950 dark:stroke-sky-400"
                strokeWidth={1.4}
              />
            )}
            {m.isRigid ? (
              <text
                x={(x1 + x2) / 2}
                y={(y1 + y2) / 2 + 12}
                textAnchor="middle"
                className="fill-amber-700 font-mono text-[8.5px] font-bold dark:fill-amber-400"
              >
                EI=∞
              </text>
            ) : (
              <>
                {isHalfStiff && (
                  <text
                    x={(x1 + x2) / 2 - 18}
                    y={(y1 + y2) / 2 + 3}
                    className="fill-amber-700 font-mono text-[9px] font-bold dark:fill-amber-400"
                  >
                    ½I
                  </text>
                )}
                {isSlideBeam && (
                  <text
                    x={(x1 + x2) / 2}
                    y={(y1 + y2) / 2 + 12}
                    textAnchor="middle"
                    className="fill-blue-700 font-mono text-[8.5px] font-bold dark:fill-sky-400"
                  >
                    K=2EI/L
                  </text>
                )}
              </>
            )}
          </g>
        );
      })}

      {/* External loads on half-structure */}
      <ModelExternalLoadsSvg
        model={model}
        toX={toX}
        toY={toY}
        viewW={W}
        viewH={H}
        uid={uid}
        compact
        isPureTruss={isPureTruss}
      />

      {/* Nodes & boundary supports */}
      {nodes.map((n) => {
        const sx = toX(n.x);
        const sy = toY(n.y);
        const isCut = cutSet.has(n.id);
        const isHingeNode = isPureTruss || getEffectiveInternalJoint(n) === 'hinge';

        return (
          <g key={n.id}>
            <FrameSupportGlyph
              support={n.support}
              cx={sx}
              cy={sy}
              cxAvg={toX(cx)}
              highlight={isCut}
            />
            {isHingeNode && (
              <circle
                cx={sx}
                cy={sy}
                r={3.2}
                className="fill-white stroke-blue-600 dark:fill-slate-950 dark:stroke-sky-400"
                strokeWidth={1.5}
              />
            )}
            <text
              x={sx + (isCut ? 10 : n.x >= cx ? 6 : -13)}
              y={sy + (n.y >= cy ? 13 : 15)}
              className={`font-mono text-[10px] font-bold ${
                isCut
                  ? 'fill-blue-700 dark:fill-sky-400'
                  : 'fill-slate-700 dark:fill-slate-300'
              }`}
            >
              {n.id}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

function evalPolyCoeffs(coeffs: number[], x: number): number {
  let val = 0;
  let xp = 1;
  for (let k = 0; k < coeffs.length; k++) {
    val += coeffs[k] * xp;
    xp *= x;
  }
  return val;
}

function samplePolySegments(
  segs: PolySegment[],
  length: number
): Array<{ x: number; val: number }> {
  if (!segs || segs.length === 0) {
    return [
      { x: 0, val: 0 },
      { x: length, val: 0 },
    ];
  }
  const majorSegs = segs.filter((s) => s.x1 - s.x0 > 1e-4);
  const activeSegs = majorSegs.length > 0 ? majorSegs : segs;
  const pts: Array<{ x: number; val: number }> = [];
  for (const seg of activeSegs) {
    const plotX0 = seg.x0 < 1e-4 ? 0 : seg.x0;
    const plotX1 = length - seg.x1 < 1e-4 ? length : seg.x1;
    const steps = Math.max(2, Math.ceil(((seg.x1 - seg.x0) / Math.max(length, 1e-6)) * 24));
    for (let k = 0; k <= steps; k++) {
      const ratio = k / steps;
      const xEval = seg.x0 + (seg.x1 - seg.x0) * ratio;
      const xPlot = plotX0 + (plotX1 - plotX0) * ratio;
      pts.push({ x: xPlot, val: evalPolyCoeffs(seg.coeffs, xEval) });
    }
  }
  return pts;
}

/** Analytical step diagram SVG for Force / Energy methods (M0, m_k with X_k=1, M, or m̄ with Q=1) */
const ForceEnergyStepDiagramSvg: React.FC<{
  result: FrameAnalysisResult;
  title: string;
  subtitle?: string;
  polysByMember: Record<string, PolySegment[]>;
  accentColor: string;
  redundants?: RedundantSpec[];
  activeRedundant?: RedundantSpec;
  queryTarget?: { nodeId: string; dof: QueryDof; label: string };
}> = ({
  result,
  title,
  subtitle,
  polysByMember,
  accentColor,
  redundants,
  activeRedundant,
  queryTarget,
}) => {
  const nodes = result.nodes;
  const members = result.members;
  if (nodes.length === 0) return null;

  const xs = nodes.map((n) => n.x);
  const ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(1e-3, maxX - minX);
  const spanY = Math.max(1e-3, maxY - minY);

  const showExternalLoads = !activeRedundant && !queryTarget;
  const W = 460;
  const H = showExternalLoads ? 222 : 208;
  const padX = showExternalLoads ? 68 : 62;
  const padTop = showExternalLoads ? 48 : 36;
  const padBot = 52;
  const scale = Math.min((W - 2 * padX) / spanX, (H - padTop - padBot) / spanY);
  const offX = (W - spanX * scale) / 2;
  const offY = padTop + (H - padTop - padBot - spanY * scale) / 2;
  const toX = (x: number) => offX + (x - minX) * scale;
  const toY = (y: number) => offY + (maxY - y) * scale;
  const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
  const modelNodeMap = new Map(result.model.nodes.map((mn) => [mn.id, mn]));
  const memberMap = new Map(members.map((m) => [m.memberId, m]));
  const cxAvg = toX(xs.reduce((a, b) => a + b, 0) / nodes.length);
  const isPureTruss = Boolean(result.truss?.applicable);

  // Sample polynomials segment-by-segment (preserving exact peaks at breakpoints & internal hinge releases)
  const memberSamples = members.map((m) => {
    const segs = polysByMember[m.memberId] ?? [];
    return { member: m, pts: samplePolySegments(segs, m.length) };
  });

  let maxAbsM = 0;
  for (const ms of memberSamples) {
    if (ms.member.isAxial) continue;
    for (const p of ms.pts) {
      if (Math.abs(p.val) > maxAbsM) maxAbsM = Math.abs(p.val);
    }
  }
  const mScale = maxAbsM > 1e-6 ? 26 / maxAbsM : 0;
  const uid = `fe-step-${title.length}-${accentColor.replace('#', '')}-${activeRedundant?.symbol ?? queryTarget?.nodeId ?? 'm0'}`.replace(/[^a-zA-Z0-9_-]/g, '');

  const renderForceArrowAtNode = (
    nodeId: string,
    kind: 'fx' | 'fy' | 'mz_ccw' | 'mz_cw',
    badge: string
  ) => {
    const nd = nodeMap.get(nodeId);
    if (!nd) return null;
    const cx = toX(nd.x);
    const cy = toY(nd.y);
    const onRight = cx >= cxAvg;
    if (kind === 'fx') {
      const x1 = onRight ? cx + 7 : cx - 34;
      const x2 = onRight ? cx + 34 : cx - 7;
      return (
        <g>
          <line x1={x1} y1={cy} x2={x2} y2={cy} stroke={accentColor} strokeWidth={2.4} markerEnd={`url(#${uid}-arr)`} />
          <text x={onRight ? cx + 38 : cx - 38} y={cy + 3} textAnchor={onRight ? 'start' : 'end'} fontSize={9.5} fontWeight={800} fill={accentColor} className="font-mono">
            {badge}
          </text>
        </g>
      );
    }
    if (kind === 'fy') {
      return (
        <g>
          <line x1={cx} y1={cy + 34} x2={cx} y2={cy + 7} stroke={accentColor} strokeWidth={2.4} markerEnd={`url(#${uid}-arr)`} />
          <text x={cx} y={cy + 45} textAnchor="middle" fontSize={9.5} fontWeight={800} fill={accentColor} className="font-mono">
            {badge}
          </text>
        </g>
      );
    }
    if (kind === 'mz_ccw') {
      // Counter-clockwise (CCW ↺) moment arc in SVG y-down coordinates (sweep-flag = 0), matching support_mz / spring_ktheta (NodeResult.mz CCW+)
      return (
        <g>
          <path
            d={`M ${cx + 11} ${cy - 7} A 13 13 0 1 0 ${cx - 5} ${cy + 12}`}
            fill="none"
            stroke={accentColor}
            strokeWidth={2.2}
            markerEnd={`url(#${uid}-arr)`}
          />
          <text
            x={onRight ? cx + 16 : cx - 16}
            y={cy - 10}
            textAnchor={onRight ? 'start' : 'end'}
            fontSize={9.5}
            fontWeight={800}
            fill={accentColor}
            className="font-mono"
          >
            {badge}
          </text>
        </g>
      );
    }
    // Clockwise (CW ↻) moment arc in SVG y-down coordinates (sweep-flag = 1), matching Q=1 unit CW rotation query
    return (
      <g>
        <path
          d={`M ${cx - 11} ${cy - 7} A 13 13 0 1 1 ${cx + 5} ${cy + 12}`}
          fill="none"
          stroke={accentColor}
          strokeWidth={2.2}
          markerEnd={`url(#${uid}-arr)`}
        />
        <text
          x={onRight ? cx + 16 : cx - 16}
          y={cy - 10}
          textAnchor={onRight ? 'start' : 'end'}
          fontSize={9.5}
          fontWeight={800}
          fill={accentColor}
          className="font-mono"
        >
          {badge}
        </text>
      </g>
    );
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-white/90 p-2 dark:border-slate-700 dark:bg-slate-950/70">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-[10.5px]">
        <span className="font-bold text-slate-800 dark:text-slate-100">{title}</span>
        {subtitle && (
          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
            {subtitle}
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[188px] w-full">
        <defs>
          <marker id={`${uid}-arr`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill={accentColor} />
          </marker>
        </defs>

        {/* Bending moment diagram polygons per member */}
        {memberSamples.map(({ member: m, pts }) => {
          const n1 = nodeMap.get(m.startNodeId);
          const n2 = nodeMap.get(m.endNodeId);
          if (!n1 || !n2) return null;
          const x1 = toX(n1.x);
          const y1 = toY(n1.y);
          const x2 = toX(n2.x);
          const y2 = toY(n2.y);

          if (m.isAxial) {
            const val = pts[0]?.val ?? 0;
            const mx = 0.5 * (x1 + x2);
            const my = 0.5 * (y1 + y2);
            return (
              <g key={`m-${m.memberId}`}>
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={Math.abs(val) > 1e-4 ? accentColor : '#94A3B8'} strokeWidth={2} strokeDasharray="4 3" />
                {Math.abs(val) > 1e-4 && (
                  <text x={mx} y={my - 5} textAnchor="middle" fontSize={8.5} fontWeight={700} fill={accentColor} className="font-mono">
                    N={fmtNum(val, 2)}
                  </text>
                )}
              </g>
            );
          }

          const dx = x2 - x1;
          const dy = y2 - y1;
          const lenPx = Math.hypot(dx, dy) || 1;
          // Local normal in SVG (y-down): positive M (bottom tension) offsets toward compression side (top/left = (dy, -dx)/lenPx)
          const nx = dy / lenPx;
          const ny = -dx / lenPx;

          const polyPts: string[] = [`${x1.toFixed(1)},${y1.toFixed(1)}`];
          let peak = pts[0];
          for (const p of pts) {
            const t = m.length > 1e-9 ? p.x / m.length : 0;
            const bx = x1 + dx * t;
            const by = y1 + dy * t;
            const ox = bx + nx * p.val * mScale;
            const oy = by + ny * p.val * mScale;
            polyPts.push(`${ox.toFixed(1)},${oy.toFixed(1)}`);
            if (Math.abs(p.val) > Math.abs(peak.val)) peak = p;
          }
          polyPts.push(`${x2.toFixed(1)},${y2.toFixed(1)}`);

          const peakT = m.length > 1e-9 ? peak.x / m.length : 0.5;
          const pbx = x1 + dx * peakT;
          const pby = y1 + dy * peakT;
          const plx = pbx + nx * (peak.val * mScale + (peak.val >= 0 ? 9 : -9));
          const ply = pby + ny * (peak.val * mScale + (peak.val >= 0 ? 9 : -9));

          // Flush member-end hinge circles (actual hinges or released redundant hinges)
          const hasRelStartHinge =
            !isPureTruss &&
            (m.releaseStart === 'hinge' ||
              Boolean(
                redundants?.some(
                  (r) => r.kind === 'member_hinge_start' && r.targetId === m.memberId
                )
              ));
          const hasRelEndHinge =
            !isPureTruss &&
            (m.releaseEnd === 'hinge' ||
              Boolean(
                redundants?.some(
                  (r) => r.kind === 'member_hinge_end' && r.targetId === m.memberId
                )
              ));
          const isRedStartHinge = Boolean(
            redundants?.some((r) => r.kind === 'member_hinge_start' && r.targetId === m.memberId)
          );
          const isRedEndHinge = Boolean(
            redundants?.some((r) => r.kind === 'member_hinge_end' && r.targetId === m.memberId)
          );
          const ux = dx / lenPx;
          const uy = dy / lenPx;
          const mnStart = modelNodeMap.get(m.startNodeId);
          const mnEnd = modelNodeMap.get(m.endNodeId);
          const nodeStartHinge = mnStart ? getEffectiveInternalJoint(mnStart) === 'hinge' : false;
          const nodeEndHinge = mnEnd ? getEffectiveInternalJoint(mnEnd) === 'hinge' : false;

          return (
            <g key={`m-${m.memberId}`}>
              {mScale > 0 && Math.abs(peak.val) > 1e-4 && (
                <polygon
                  points={polyPts.join(' ')}
                  fill={accentColor}
                  fillOpacity={0.14}
                  stroke={accentColor}
                  strokeWidth={1.6}
                />
              )}
              <line x1={x1} y1={y1} x2={x2} y2={y2} className="stroke-slate-700 dark:stroke-slate-300" strokeWidth={2} />
              {hasRelStartHinge && !nodeStartHinge && (
                <circle
                  cx={x1 + ux * 6.5}
                  cy={y1 + uy * 6.5}
                  r={3.4}
                  fill="#FFFFFF"
                  stroke={isRedStartHinge ? '#C026D3' : '#0F172A'}
                  strokeWidth={1.6}
                />
              )}
              {hasRelEndHinge && !nodeEndHinge && (
                <circle
                  cx={x2 - ux * 6.5}
                  cy={y2 - uy * 6.5}
                  r={3.4}
                  fill="#FFFFFF"
                  stroke={isRedEndHinge ? '#C026D3' : '#0F172A'}
                  strokeWidth={1.6}
                />
              )}
              {Math.abs(peak.val) > 1e-4 && (
                <text
                  x={Math.max(20, Math.min(W - 20, plx))}
                  y={Math.max(12, Math.min(H - 6, ply + 3))}
                  textAnchor="middle"
                  fontSize={8.5}
                  fontWeight={700}
                  fill={accentColor}
                  className="font-mono"
                >
                  {fmtNum(peak.val, 2)}
                </text>
              )}
            </g>
          );
        })}

        {/* Active redundant indicator (X_k = 1) */}
        {activeRedundant && (() => {
          const sym = `${activeRedundant.symbol}=1`;
          if (activeRedundant.kind === 'support_rx' || activeRedundant.kind === 'spring_kx') {
            return renderForceArrowAtNode(activeRedundant.targetId, 'fx', sym);
          }
          if (activeRedundant.kind === 'support_ry' || activeRedundant.kind === 'spring_ky') {
            return renderForceArrowAtNode(activeRedundant.targetId, 'fy', sym);
          }
          if (activeRedundant.kind === 'support_mz' || activeRedundant.kind === 'spring_ktheta') {
            return renderForceArrowAtNode(activeRedundant.targetId, 'mz_ccw', `${sym} (↺)`);
          }
          if (
            activeRedundant.kind === 'member_hinge_start' ||
            activeRedundant.kind === 'member_hinge_end'
          ) {
            const m = memberMap.get(activeRedundant.targetId);
            if (!m) return null;
            const nStart = nodeMap.get(m.startNodeId);
            const nEnd = nodeMap.get(m.endNodeId);
            if (!nStart || !nEnd) return null;
            const x1 = toX(nStart.x);
            const y1 = toY(nStart.y);
            const x2 = toX(nEnd.x);
            const y2 = toY(nEnd.y);
            const isStart = activeRedundant.kind === 'member_hinge_start';
            const hx = isStart ? x1 : x2;
            const hy = isStart ? y1 : y2;
            const dx = isStart ? x2 - x1 : x1 - x2;
            const dy = isStart ? y2 - y1 : y1 - y2;
            const len = Math.hypot(dx, dy) || 1;
            const dirX = dx / len;
            const dirY = dy / len;
            // Opposing unit couples across the internal hinge:
            // +1 CCW (↺) on released member side, +1 CW (↻) on joint side
            const mx = hx + dirX * 14;
            const my = hy + dirY * 14;
            const jx = hx - dirX * 12;
            const jy = hy - dirY * 12;
            const lx = Math.max(24, Math.min(W - 24, hx));
            const ly = Math.max(14, Math.min(H - 8, hy - 18));
            return (
              <g>
                <path
                  d={`M ${(mx + 6.5).toFixed(1)} ${(my - 4.7).toFixed(1)} A 8 8 0 1 0 ${(mx - 3.1).toFixed(1)} ${(my + 7.4).toFixed(1)}`}
                  fill="none"
                  stroke={accentColor}
                  strokeWidth={2}
                  markerEnd={`url(#${uid}-arr)`}
                />
                <path
                  d={`M ${(jx - 6.5).toFixed(1)} ${(jy - 4.7).toFixed(1)} A 8 8 0 1 1 ${(jx + 3.1).toFixed(1)} ${(jy + 7.4).toFixed(1)}`}
                  fill="none"
                  stroke={accentColor}
                  strokeWidth={2}
                  markerEnd={`url(#${uid}-arr)`}
                />
                <text
                  x={lx}
                  y={ly}
                  textAnchor="middle"
                  fontSize={9}
                  fontWeight={800}
                  fill={accentColor}
                  className="font-mono"
                >
                  {sym}
                </text>
              </g>
            );
          }
          if (activeRedundant.kind === 'member_axial') {
            const m = memberMap.get(activeRedundant.targetId);
            if (!m) return null;
            const nStart = nodeMap.get(m.startNodeId);
            const nEnd = nodeMap.get(m.endNodeId);
            if (!nStart || !nEnd) return null;
            const x1 = toX(nStart.x);
            const y1 = toY(nStart.y);
            const x2 = toX(nEnd.x);
            const y2 = toY(nEnd.y);
            const mx = 0.5 * (x1 + x2);
            const my = 0.5 * (y1 + y2);
            const len = Math.hypot(x2 - x1, y2 - y1) || 1;
            const ux = (x2 - x1) / len;
            const uy = (y2 - y1) / len;
            return (
              <g>
                <line
                  x1={mx - ux * 24}
                  y1={my - uy * 24}
                  x2={mx - ux * 5}
                  y2={my - uy * 5}
                  stroke={accentColor}
                  strokeWidth={2.2}
                  markerEnd={`url(#${uid}-arr)`}
                />
                <line
                  x1={mx + ux * 24}
                  y1={my + uy * 24}
                  x2={mx + ux * 5}
                  y2={my + uy * 5}
                  stroke={accentColor}
                  strokeWidth={2.2}
                  markerEnd={`url(#${uid}-arr)`}
                />
                <text
                  x={mx}
                  y={my - 12}
                  textAnchor="middle"
                  fontSize={9}
                  fontWeight={800}
                  fill={accentColor}
                  className="font-mono"
                >
                  {sym}
                </text>
              </g>
            );
          }
          return null;
        })()}

        {/* Actual external loads on primary / real-load structure (M0(x) and M(x) diagrams) */}
        {showExternalLoads && (
          <ModelExternalLoadsSvg
            model={result.model}
            toX={toX}
            toY={toY}
            viewW={W}
            viewH={H}
            uid={uid}
            isPureTruss={isPureTruss}
          />
        )}

        {/* Active unit virtual load Q = 1 for Unit Load / Castigliano */}
        {queryTarget &&
          renderForceArrowAtNode(
            queryTarget.nodeId,
            queryTarget.dof === 'ux' ? 'fx' : queryTarget.dof === 'uy' ? 'fy' : 'mz_cw',
            queryTarget.dof === 'theta' ? `${queryTarget.label} (↻)` : queryTarget.label
          )}

        {/* Supports & Nodes (NO circles on rigid frame joints; only hinges / truss pins!) */}
        {nodes.map((n) => {
          const cx = toX(n.x);
          const cy = toY(n.y);
          const mn = modelNodeMap.get(n.nodeId);
          const isHingeJoint = isPureTruss || (mn ? getEffectiveInternalJoint(mn) === 'hinge' : false);
          const primarySup = resolveFramePrimarySupport(n.support, n.nodeId, redundants);
          return (
            <g key={n.nodeId}>
              <FrameSupportGlyph
                support={primarySup.support}
                cx={cx}
                cy={cy}
                cxAvg={cxAvg}
                transformed={primarySup.transformed}
              />
              {isHingeJoint && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={3.2}
                  className="fill-white stroke-slate-800 dark:fill-slate-900 dark:stroke-slate-200"
                  strokeWidth={1.5}
                />
              )}
              <text
                x={cx - 6}
                y={cy - 6}
                textAnchor="end"
                fontSize={8.5}
                fontWeight={700}
                className="fill-slate-700 font-mono dark:fill-slate-300"
              >
                {n.nodeId}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

interface MemberFemDerivationBlockProps {
  femDetails: MemberFemStepDetail[];
  mUnit: string;
  fUnit?: string;
  showShear?: boolean;
  ccwLocalSign?: boolean;
}

const MemberFemDerivationBlock: React.FC<MemberFemDerivationBlockProps> = ({
  femDetails,
  mUnit,
  fUnit = 'kN',
  showShear = false,
  ccwLocalSign = false,
}) => {
  const activeDetails = femDetails.filter(
    (d) =>
      d.hasLoads ||
      d.releaseModified ||
      Math.abs(d.finalFemIJ) > 1e-6 ||
      Math.abs(d.finalFemJI) > 1e-6
  );
  const unloadedIds = femDetails
    .filter((d) => !activeDetails.some((a) => a.memberId === d.memberId))
    .map((d) => d.memberId);

  if (activeDetails.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300">
        各桿件均無跨內載重（僅受節點外力作用），所有桿端固端彎矩{' '}
        <MathInline tex="FEM_{ij} = FEM_{ji} = 0" />。
      </div>
    );
  }

  const fmtZeroSigned = (v: number): string => {
    const c = cleanZero(v, 1e-7);
    if (c === 0) return '0';
    return fmtSigned(c, 3);
  };

  return (
    <div className="space-y-3">
      {activeDetails.map((det) => {
        const ij = `${det.startNodeId}${det.endNodeId}`;
        const ji = `${det.endNodeId}${det.startNodeId}`;
        const supFinal = det.releaseModified ? '^*' : '^0';
        return (
          <div
            key={det.memberId}
            className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/40"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                <span className="font-mono font-bold text-blue-700 dark:text-sky-400">
                  桿件 {det.memberId}（{det.startNodeId} → {det.endNodeId}）
                </span>
                <span className="font-mono text-slate-600 dark:text-slate-300">
                  L = {fmtNum(det.length, 3)} m
                  {det.isInclined
                    ? ` · cos α = ${fmtNum(det.cos, 4)} · sin α = ${fmtNum(det.sin, 4)}`
                    : ''}
                </span>
              </div>
              <span
                className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                  det.releaseModified
                    ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200'
                    : 'bg-slate-200/70 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {det.boundaryLabel}
              </span>
            </div>

            {det.loadSteps.length > 0 ? (
              <div className="space-y-2">
                {det.loadSteps.map((ls, idx) => (
                  <div
                    key={ls.loadId || idx}
                    className="space-y-1 rounded-md bg-white/80 p-2.5 ring-1 ring-slate-200/70 dark:bg-slate-900/70 dark:ring-slate-800"
                  >
                    <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      {det.loadSteps.length > 1
                        ? `(${idx + 1}) 雙端固接基準載重項：`
                        : '雙端固接基準固端彎矩（順時針 CW+）：'}
                      <span className="ml-1 font-normal text-slate-600 dark:text-slate-300">
                        {ls.label}
                      </span>
                    </div>
                    {ls.projectionLatex && (
                      <div className="pt-0.5">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          局部橫向載重分量投影：
                        </div>
                        <MathBlock tex={ls.projectionLatex} />
                      </div>
                    )}
                    <MathBlock tex={ls.rawIJLatex} />
                    <MathBlock tex={ls.rawJILatex} />
                    {(showShear || det.releaseModified) && ls.rawShearLatex && (
                      <MathBlock tex={ls.rawShearLatex} />
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-slate-500 dark:text-slate-400">
                本桿跨內無分佈或集中載重（雙端固接基準 <MathInline tex={`FEM_{${ij}}^0 = FEM_{${ji}}^0 = 0`} />）。
              </div>
            )}

            {det.loadSteps.length > 1 && det.rawSumIJLatex && det.rawSumJILatex && (
              <div className="space-y-1 rounded-md border border-slate-200 bg-white/90 p-2.5 dark:border-slate-800 dark:bg-slate-900/80">
                <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  多載重線性疊加（雙端固接基準總和）：
                </div>
                <MathBlock tex={det.rawSumIJLatex} />
                <MathBlock tex={det.rawSumJILatex} />
                {(showShear || det.releaseModified) && det.rawSumShearLatex && (
                  <MathBlock tex={det.rawSumShearLatex} />
                )}
              </div>
            )}

            {det.releaseModified && (
              <div className="space-y-1 rounded-md border border-blue-200/80 bg-blue-50/50 p-2.5 dark:border-sky-800/60 dark:bg-sky-950/30">
                <div className="text-[11px] font-semibold text-blue-950 dark:text-sky-100">
                  桿端釋放／鉸支凝縮修正：{det.releaseReason}
                </div>
                {det.modIJLatex && <MathBlock tex={det.modIJLatex} />}
                {det.modJILatex && <MathBlock tex={det.modJILatex} />}
                {showShear && det.modShearLatex && <MathBlock tex={det.modShearLatex} />}
              </div>
            )}

            {ccwLocalSign && (
              <div className="space-y-1 rounded-md border border-indigo-200/70 bg-indigo-50/40 p-2.5 dark:border-indigo-800/50 dark:bg-indigo-950/25">
                <div className="text-[11px] font-semibold text-indigo-950 dark:text-indigo-200">
                  換算為局部元素座標固端力向量（矩陣法彎矩逆時針 CCW ↺ 為正，
                  <MathInline tex="M^F = -FEM^{\text{CW}}" />）：
                </div>
                <MathBlock
                  tex={`M_{${det.startNodeId}}^F = -FEM_{${ij}}${supFinal} = ${fmtZeroSigned(-det.finalFemIJ)}\\;\\text{${mUnit}},\\qquad M_{${det.endNodeId}}^F = -FEM_{${ji}}${supFinal} = ${fmtZeroSigned(-det.finalFemJI)}\\;\\text{${mUnit}}`}
                />
                <MathBlock
                  tex={`\\{f_{\\text{FEM}}\\}_{${det.memberId}} = \\begin{bmatrix} N_{${det.startNodeId}}^F & V_{${det.startNodeId}}^F & M_{${det.startNodeId}}^F & N_{${det.endNodeId}}^F & V_{${det.endNodeId}}^F & M_{${det.endNodeId}}^F \\end{bmatrix}^T = \\begin{bmatrix} ${fmtNum(det.finalNi, 3)} & ${fmtNum(det.finalVi, 3)} & ${fmtNum(-det.finalFemIJ, 3)} & ${fmtNum(det.finalNj, 3)} & ${fmtNum(det.finalVj, 3)} & ${fmtNum(-det.finalFemJI, 3)} \\end{bmatrix}^T\\;(\\text{${fUnit}, ${mUnit}})`}
                />
              </div>
            )}
          </div>
        );
      })}

      {unloadedIds.length > 0 && (
        <div className="text-[11px] text-slate-500 dark:text-slate-400">
          其餘無跨內載重桿件（桿 {unloadedIds.join('、')}）：固端彎矩{' '}
          <MathInline tex="FEM_{ij} = FEM_{ji} = 0" />。
        </div>
      )}
    </div>
  );
};

type SolutionScope = 'sym' | 'anti' | 'superpose' | 'full';

export const FrameSolutionsView: React.FC<FrameSolutionsViewProps> = ({
  result: fullResult,
  onChangeDisplacementQuery,
  onChangeCustomRedundants,
  activeMethod,
  onChangeActiveMethod,
  castiglianoConfig,
  onChangeCastiglianoConfig,
  configLoadToken = 0,
}) => {
  const [internalMethod, setInternalMethod] = useState<FrameSolutionMethod>('slope_deflection');
  const method = activeMethod ?? internalMethod;
  const setMethod = (next: FrameSolutionMethod) => {
    setInternalMethod(next);
    onChangeActiveMethod?.(next);
  };
  const [expandedMatrixMembers, setExpandedMatrixMembers] = useState<Record<string, boolean>>({});
  const [pendingCustomRedundants, setPendingCustomRedundants] = useState<string[] | null>(null);
  const symmetry = fullResult.symmetry;

  // Reset in-progress multi-redundant selection when structure topology or indeterminacy changes
  const redundantTopoKey = `${fullResult.nodes.map((n) => `${n.nodeId}:${n.support}`).join(',')}|${fullResult.members.map((m) => m.memberId).join(',')}|${fullResult.forceEnergy.indeterminacy}`;
  useEffect(() => {
    setPendingCustomRedundants(null);
  }, [redundantTopoKey]);

  const getDefaultScope = (): SolutionScope => {
    if (!symmetry?.isSymmetric) return 'full';
    if (symmetry.loadKind === 'pure_antisymmetric' && symmetry.antisymmetricHalf) return 'anti';
    if (symmetry.symmetricHalf) return 'sym';
    if (symmetry.antisymmetricHalf) return 'anti';
    return 'full';
  };

  const [scope, setScope] = useState<SolutionScope>(getDefaultScope);

  useEffect(() => {
    setScope(getDefaultScope());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullResult.model]);

  const effectiveScope: SolutionScope = (() => {
    if (!symmetry?.isSymmetric) return 'full';
    if (scope === 'sym' && !symmetry.symmetricHalf) return getDefaultScope();
    if (scope === 'anti' && !symmetry.antisymmetricHalf) return getDefaultScope();
    if (scope === 'superpose' && symmetry.superpositionRows.length === 0) return getDefaultScope();
    return scope;
  })();

  const activeHalf: SymmetryHalfSolution | undefined =
    effectiveScope === 'sym'
      ? symmetry?.symmetricHalf
      : effectiveScope === 'anti'
        ? symmetry?.antisymmetricHalf
        : undefined;

  const result = activeHalf ? activeHalf.analysis : fullResult;
  const isHalfView = Boolean(activeHalf);

  const detectedCategory = detectStructureCategory(fullResult);
  const [categoryOverride, setCategoryOverride] = useState<{
    model: FrameModel;
    cat: StructureCategory;
  } | null>(null);
  const structureCategory: StructureCategory =
    categoryOverride && categoryOverride.model === fullResult.model
      ? categoryOverride.cat
      : detectedCategory;
  const setStructureCategory = (cat: StructureCategory) => {
    setCategoryOverride({ model: fullResult.model, cat });
  };

  const getMethodDisabledReason = (id: FrameSolutionMethod): string | null => {
    if (!CATEGORY_ALLOWED_METHODS[structureCategory].has(id)) {
      const catLabel =
        STRUCTURE_CATEGORY_META.find((c) => c.id === structureCategory)?.label ?? '';
      return `此方法不適用於「${catLabel}」`;
    }
    if (
      structureCategory === 'truss' &&
      fullResult.truss?.applicable &&
      fullResult.truss.indeterminacy > 0 &&
      (id === 'truss_joints' || id === 'truss_sections')
    ) {
      return `目前為 ${fullResult.truss.indeterminacy} 次靜不定桁架，無法僅用此靜定法求解，請改用迴路法、廣義卡二定理或傳統結構矩陣法`;
    }
    if (
      structureCategory === 'truss' &&
      fullResult.truss?.applicable &&
      fullResult.truss.indeterminacy <= 0 &&
      id === 'truss_castigliano'
    ) {
      return '目前為靜定桁架（s=0），廣義卡二定理僅適用於靜不定桁架（如交叉斜桿或雙鉸支承）';
    }
    return null;
  };

  const getDefaultMethodForCategory = (cat: StructureCategory): FrameSolutionMethod => {
    if (cat === 'truss') {
      return result.truss?.applicable && result.truss.indeterminacy > 0
        ? 'truss_loop'
        : 'truss_joints';
    }
    if (cat === 'composite') {
      return result.directStiffness.applicable ? 'direct_stiffness' : 'matrix_stiffness';
    }
    return 'slope_deflection';
  };

  useEffect(() => {
    if (getMethodDisabledReason(method) !== null) {
      setMethod(getDefaultMethodForCategory(structureCategory));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structureCategory, result.truss?.applicable, result.truss?.indeterminacy]);

  const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = result.model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const sd = result.slopeDeflection;
  const md = result.momentDistribution;
  const ds = result.directStiffness;
  const dsm = result.matrixDerivation;
  const fe = result.forceEnergy;

  const isForceMethod = method === 'consistent_deformation' || method === 'least_work';
  const isEnergyDispMethod = method === 'unit_load' || method === 'castigliano';
  const isDispDofHandMethod =
    method === 'slope_deflection' || method === 'direct_stiffness';

  const activeDispCount = ds.applicable
    ? ds.dofs.length
    : result.staticCheck.kinematicIndeterminacyInext;
  const activeForceCount = fe.applicable ? fe.indeterminacy : result.staticCheck.staticIndeterminacy;
  const activeFullDofCount = result.staticCheck.freeDofCount;
  const mdUnknownCount = md.applicable
    ? md.seedVars.length + md.swayParams.length
    : activeDispCount;
  const fullMdUnknownCount = fullResult.momentDistribution.applicable
    ? fullResult.momentDistribution.seedVars.length + fullResult.momentDistribution.swayParams.length
    : fullResult.directStiffness.applicable
      ? fullResult.directStiffness.dofs.length
      : fullResult.staticCheck.kinematicIndeterminacyInext;

  const omitDetailedSteps =
    (isDispDofHandMethod && activeDispCount > 3) ||
    (method === 'moment_distribution' && mdUnknownCount > 3) ||
    (method === 'matrix_stiffness' && activeFullDofCount > 3) ||
    ((isForceMethod || isEnergyDispMethod) && activeForceCount > 3);

  const examOverLimitMessage = (() => {
    if ((isForceMethod || isEnergyDispMethod) && activeForceCount > 3) {
      const altHint =
        activeDispCount <= 3
          ? `建議考場改採位移法（僅 ${activeDispCount} 個自由度，≤ 3 可顯示詳細手算步驟）。`
          : !isHalfView && symmetry?.isSymmetric
            ? '建議切換上方「對稱／反對稱半結構」進行降階濃縮。'
            : '已省略詳細手算計算步驟，僅提供最終內力與反力結果。';
      return `考場上限（≤ 3 度靜不定）：目前靜不定度為 ${activeForceCount} 度，超出 3 度上限，故不展開詳細計算步驟。${altHint}`;
    }
    if (method === 'moment_distribution' && mdUnknownCount > 3) {
      const detailParts: string[] = [];
      if (md.applicable) {
        if (md.seedVars.length > 0) detailParts.push(`出發點未知數 ${md.seedVars.length} 個`);
        if (md.swayParams.length > 0) detailParts.push(`側移未知數 ${md.swayParams.length} 個`);
      }
      const breakdown = detailParts.length > 0 ? `（${detailParts.join('＋')}）` : '';
      const altHint =
        !isHalfView && symmetry?.isSymmetric
          ? '建議切換上方「對稱／反對稱半結構」降低未知數個數。'
          : '已省略詳細推導步驟，直接列出最終內力與支承反力結果。';
      return `綜合彎矩分配法未知數上限（≤ 3 個未知數）：目前需聯立求解 ${mdUnknownCount} 個未知數${breakdown}，超過 3 個上限，故不展開詳細計算步驟。${altHint}`;
    }
    if (isDispDofHandMethod && activeDispCount > 3) {
      const altHint =
        activeForceCount <= 3
          ? `建議考場改採力法（僅 ${activeForceCount} 度靜不定，≤ 3 可顯示詳細手算步驟）。`
          : !isHalfView && symmetry?.isSymmetric
            ? '建議切換上方「對稱／反對稱半結構」進行降階濃縮。'
            : '已省略詳細手算計算步驟，僅提供最終內力與反力結果。';
      return `考場上限（≤ 3 自由度）：目前動不定度為 ${activeDispCount} 個自由度，超出 3 自由度上限，故不展開詳細計算步驟。${altHint}`;
    }
    if (method === 'matrix_stiffness' && activeFullDofCount > 3) {
      return `考場上限（≤ 3 自由度）：目前全自由度數為 ${activeFullDofCount} 個自由度（超過 3 自由度），已省略逐桿 6×6 勁度矩陣展開與詳細計算步驟，直接呈現最終內力與變位結果。`;
    }
    return null;
  })();

  const toggleMatrixMember = (id: string) => {
    setExpandedMatrixMembers((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderQuerySelector = () => {
    const halfOriginalNodes = isHalfView
      ? result.nodes.filter((n) =>
          fullResult.nodes.some((fn) => fn.nodeId === n.nodeId)
        )
      : result.nodes;
    const queryNodes =
      halfOriginalNodes.length > 0 &&
      halfOriginalNodes.some((n) => n.nodeId === fe.query.nodeId)
        ? halfOriginalNodes
        : result.nodes;

    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/60 px-4 py-3 text-xs dark:border-sky-800/70 dark:bg-sky-950/30">
        <div className="font-semibold text-blue-950 dark:text-sky-100">
          指定欲求變位之節點與自由度（即時重新推導積分過程）：
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
            <span>節點</span>
            <select
              value={fe.query.nodeId}
              onChange={(e) =>
                onChangeDisplacementQuery({
                  nodeId: e.target.value,
                  dof: fe.query.dof,
                })
              }
              className="rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
            >
              {queryNodes.map((n) => (
                <option key={n.nodeId} value={n.nodeId}>
                  節點 {n.nodeId}
                </option>
              ))}
            </select>
          </label>
        <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
          <span>變位分量</span>
          <select
            value={fe.query.dof}
            onChange={(e) =>
              onChangeDisplacementQuery({
                nodeId: fe.query.nodeId,
                dof: e.target.value as QueryDof,
              })
            }
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="ux">水平位移 Δx（向右+）</option>
            <option value="uy">垂直位移 Δy（向上+）</option>
            <option value="theta">節點轉角 θ（逆時針+）</option>
          </select>
        </label>
      </div>
    </div>
    );
  };

  const renderRedundantSelector = () => {
    const r = fe.indeterminacy;
    if (r <= 0 || !onChangeCustomRedundants) return null;

    if (isHalfView) {
      return (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
          <span>
            目前為對稱／反對稱半結構檢視（自動選取贅力）；若需自行指定贅力，請切換至「完整結構」。
          </span>
          <button
            type="button"
            onClick={() => setScope('full')}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            切換至完整結構
          </button>
        </div>
      );
    }

    const avail = fe.availableRedundants ?? [];
    if (avail.length === 0) return null;

    const committedIds = fe.isCustomRedundants
      ? (fullResult.model.customRedundantIds ?? [])
      : fe.redundants.map((red) => red.id);
    const activeIds = pendingCustomRedundants ?? committedIds;
    const isPending = pendingCustomRedundants !== null;
    const isCustomOrPending = Boolean(fe.isCustomRedundants) || isPending;

    const supportCands = avail.filter((c) => c.category === 'support');
    const springCands = avail.filter((c) => c.category === 'spring');
    const internalCands = avail.filter((c) => c.category === 'internal');
    const candById = new Map(avail.map((c) => [c.id, c]));

    const handleClickCandidate = (id: string) => {
      if (r === 1) {
        setPendingCustomRedundants(null);
        onChangeCustomRedundants([id]);
        return;
      }

      const cur = pendingCustomRedundants ?? committedIds;
      if (cur.includes(id)) {
        // Deselect -> enter pending mode so user can pick replacement(s)
        const next = cur.filter((x) => x !== id);
        setPendingCustomRedundants(next);
        return;
      }

      // If not currently in pending mode (already had r items selected), start fresh with this click as X_1
      const base = pendingCustomRedundants !== null ? pendingCustomRedundants : [];
      const next = [...base, id];
      if (next.length >= r) {
        const finalIds = next.slice(0, r);
        setPendingCustomRedundants(null);
        onChangeCustomRedundants(finalIds);
      } else {
        setPendingCustomRedundants(next);
      }
    };

    const handleResetAuto = () => {
      setPendingCustomRedundants(null);
      onChangeCustomRedundants(undefined);
    };

    const handleClearSelection = () => {
      setPendingCustomRedundants([]);
    };

    const renderGroup = (
      title: string,
      items: typeof avail,
      titleColor: string,
      selectedBtnClass: string
    ) => {
      if (items.length === 0) return null;
      return (
        <div>
          <div className={`mb-1.5 text-[11px] font-bold ${titleColor}`}>{title}</div>
          <div className="flex flex-wrap gap-1.5">
            {items.map((c) => {
              const selIdx = activeIds.indexOf(c.id);
              const selected = selIdx >= 0;
              return (
                <button
                  key={c.id}
                  type="button"
                  title={c.description}
                  onClick={() => handleClickCandidate(c.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                    selected
                      ? selectedBtnClass
                      : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {selected && (
                    <span className="rounded bg-white/25 px-1 py-0.5 font-mono text-[10px] leading-none font-bold">
                      X{selIdx + 1}
                    </span>
                  )}
                  <MathInline tex={c.label} />
                  <span className="opacity-85">({c.shortLabel})</span>
                </button>
              );
            })}
          </div>
        </div>
      );
    };

    return (
      <div className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 px-4 py-3 text-xs dark:border-indigo-800/70 dark:bg-indigo-950/25">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-indigo-950 dark:text-indigo-100">
              贅力選取（需選 {r} 個獨立贅力，點選即重算）
            </span>
            {isPending ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-bold text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
                選取中：已選 {activeIds.length} / {r} 個（請再點選 {r - activeIds.length} 個）
              </span>
            ) : fe.isCustomRedundants ? (
              <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10.5px] font-bold text-white dark:bg-indigo-500">
                手動自訂
              </span>
            ) : (
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10.5px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                自動選取
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {r >= 2 && (
              <button
                type="button"
                onClick={handleClearSelection}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                清空重選
              </button>
            )}
            {isCustomOrPending && (
              <button
                type="button"
                onClick={handleResetAuto}
                className="rounded-md border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
              >
                恢復自動選取
              </button>
            )}
          </div>
        </div>

        {activeIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300">
            <span className="font-semibold text-slate-500 dark:text-slate-400">目前贅力：</span>
            {activeIds.map((id, idx) => {
              const info = candById.get(id);
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-white px-2 py-0.5 font-semibold text-indigo-900 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-200"
                >
                  <MathInline tex={`X_${idx + 1} = ${info?.label ?? id}`} />
                </span>
              );
            })}
          </div>
        )}

        <div className="space-y-2.5 rounded-lg border border-indigo-200/70 bg-white/80 p-3 dark:border-indigo-900/60 dark:bg-slate-950/40">
          {renderGroup(
            '外贅力（支承反力）',
            supportCands,
            'text-fuchsia-700 dark:text-fuchsia-400',
            'bg-fuchsia-600 text-white shadow-xs hover:bg-fuchsia-700'
          )}
          {renderGroup(
            '彈性支承（彈簧反力）',
            springCands,
            'text-emerald-700 dark:text-emerald-400',
            'bg-emerald-600 text-white shadow-xs hover:bg-emerald-700'
          )}
          {renderGroup(
            '內贅力（桿端內鉸接／軸力桿）',
            internalCands,
            'text-blue-700 dark:text-sky-400',
            'bg-blue-600 text-white shadow-xs hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500'
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {fullResult.tensionOnlySummary?.hasTensionOnlyMembers && (
        <FrameTensionOnlyDerivationSection
          result={fullResult}
          onChangeDisplacementQuery={onChangeDisplacementQuery}
          onChangeCustomRedundants={onChangeCustomRedundants}
          onSelectMethod={setMethod}
        />
      )}

      {/* Method Selector Bar with Structure Category Filter */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        {/* Structure Category Filter Strip */}
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
              結構類型篩選：
            </span>
            {STRUCTURE_CATEGORY_META.map((cat) => {
              const isSelected = structureCategory === cat.id;
              const isDetected = detectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  title={cat.desc}
                  onClick={() => setStructureCategory(cat.id)}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'bg-slate-900 text-white shadow-2xs dark:bg-sky-500 dark:text-slate-950'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  <span>{cat.label}</span>
                  {isDetected && (
                    <span
                      className={`rounded px-1 py-0.2 text-[9.5px] font-bold ${
                        isSelected
                          ? 'bg-white/20 text-white dark:bg-slate-950/20 dark:text-slate-950'
                          : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300'
                      }`}
                    >
                      目前
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            適用{' '}
            <strong className="text-slate-800 dark:text-slate-200">
              {METHOD_TABS.filter((t) => getMethodDisabledReason(t.id) === null).length}
            </strong>{' '}
            / {METHOD_TABS.length} 種方法
          </span>
        </div>

        {/* Grouped Method Tabs */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {(['位移法', '力法／能量法', '桁架專法'] as const).map((grp) => (
            <div key={grp} className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold tracking-wide text-slate-400 dark:text-slate-500">
                {grp}
              </span>
              {METHOD_TABS.filter((t) => t.group === grp).map((t) => {
                const disabledReason = getMethodDisabledReason(t.id);
                const isDisabled = disabledReason !== null;
                const active = !isDisabled && method === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    disabled={isDisabled}
                    title={disabledReason ?? `${t.label}（適用）`}
                    onClick={() => {
                      if (!isDisabled) setMethod(t.id);
                    }}
                    className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      isDisabled
                        ? 'cursor-not-allowed bg-slate-100/70 text-slate-400 line-through opacity-50 dark:bg-slate-800/50 dark:text-slate-600'
                        : active
                          ? 'bg-blue-600 text-white dark:bg-sky-600'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
          <span>目前檢視：{result.model.title}</span>
          <span aria-hidden="true">·</span>
          {method === 'moment_distribution' ? (
            <span>
              綜合分配未知數 = {mdUnknownCount}
              {mdUnknownCount <= 3 ? '（≤3 展開詳解）' : '（>3 省略詳解）'}
            </span>
          ) : (
            <>
              <span>
                力法靜不定度 r = {activeForceCount}
                {activeForceCount <= 3 ? '（≤3 可手算）' : '（>3 逾考場上限）'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                位法動不定度 = {activeDispCount}
                {activeDispCount <= 3 ? '（≤3 可手算）' : '（>3 逾考場上限）'}
              </span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>獨立側移數 s = {result.staticCheck.swayModeCount}</span>
          <span aria-hidden="true">·</span>
          <span>
            {structureCategory === 'truss'
              ? '符號約定：桿件軸力拉力（T）為正'
              : '符號約定：桿端彎矩順時針（CW）為正'}
          </span>
        </div>
      </div>

      {/* Symmetry / Anti-Symmetry Half-Structure Exam Reduction Panel */}
      {symmetry && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Scale className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-sky-400" />
              <div className="space-y-1 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-slate-950 dark:text-white">
                    {symmetry.isSymmetric
                      ? '對稱／反對稱半結構考試濃縮（力法 ≤ 3 度・位法 ≤ 3 次）'
                      : '考場手算複雜度檢核（力法 ≤ 3 度・位法 ≤ 3 次）'}
                  </h3>
                  {symmetry.isSymmetric && (
                    <span className="rounded bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-700 dark:bg-sky-950/60 dark:text-sky-300">
                      {symmetry.loadKind === 'pure_symmetric'
                        ? '純對稱載重'
                        : symmetry.loadKind === 'pure_antisymmetric'
                          ? '純反對稱載重'
                          : '對稱＋反對稱疊加'}
                    </span>
                  )}
                </div>
                <p className="text-slate-600 dark:text-slate-300">{symmetry.summaryText}</p>
                <p className="font-medium text-emerald-700 dark:text-emerald-400">
                  {symmetry.examRecommendation}
                </p>
              </div>
            </div>

            {symmetry.isSymmetric && (
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>疊加檢核誤差：{fmtNum(symmetry.maxSuperpositionError, 4)} {mUnit}</span>
              </div>
            )}
          </div>

          {symmetry.isSymmetric && (
            <>
              {/* Scope Switcher Tabs */}
              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                {symmetry.symmetricHalf && (
                  <button
                    type="button"
                    onClick={() => setScope('sym')}
                    className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      effectiveScope === 'sym'
                        ? 'bg-slate-900 text-white dark:bg-sky-600'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    對稱半結構（位 {symmetry.symmetricHalf.dispDofCount} / 力{' '}
                    {symmetry.symmetricHalf.forceIndeterminacy}）
                  </button>
                )}
                {symmetry.antisymmetricHalf && (
                  <button
                    type="button"
                    onClick={() => setScope('anti')}
                    className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      effectiveScope === 'anti'
                        ? 'bg-slate-900 text-white dark:bg-sky-600'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    反對稱半結構（位 {symmetry.antisymmetricHalf.dispDofCount} / 力{' '}
                    {symmetry.antisymmetricHalf.forceIndeterminacy}）
                  </button>
                )}
                {symmetry.superpositionRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setScope('superpose')}
                    className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      effectiveScope === 'superpose'
                        ? 'bg-slate-900 text-white dark:bg-sky-600'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    疊加還原總表（M = M_S + M_A）
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setScope('full')}
                  className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    effectiveScope === 'full'
                      ? 'bg-slate-900 text-white dark:bg-sky-600'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {method === 'moment_distribution'
                    ? `完整原結構（未知數 ${fullMdUnknownCount}）`
                    : `完整原結構（位 ${symmetry.fullDispDofCount} / 力 ${symmetry.fullForceIndeterminacy}）`}
                </button>
              </div>

              {/* Active Half-Structure Sketch & Boundary Note */}
              {activeHalf && symmetry.axisX !== undefined && (
                <div className="mt-3 flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50/50 p-3 md:flex-row md:items-center dark:border-slate-800 dark:bg-slate-950/40">
                  <HalfStructureDiagramSvg
                    half={activeHalf}
                    axisX={symmetry.axisX}
                    forForceMethod={
                      isForceMethod ||
                      isEnergyDispMethod ||
                      (method === 'truss_castigliano' && !result.truss?.applicable)
                    }
                  />
                  <div className="min-w-0 flex-1 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                    <div className="font-bold text-slate-950 dark:text-white">
                      {activeHalf.title}模型設定（下方詳解即以此濃縮模型逐步推導）
                    </div>
                    <p>{activeHalf.axisBoundaryNote}</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px]">
                      <span
                        className={
                          activeHalf.dispExamFeasible
                            ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                            : 'font-semibold text-rose-700 dark:text-rose-400'
                        }
                      >
                        位法動不定度：{activeHalf.dispDofCount} 次
                        {activeHalf.dispExamFeasible ? '（符合 ≤3）' : '（逾 3 次上限）'}
                      </span>
                      <span
                        className={
                          activeHalf.forceExamFeasible
                            ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                            : 'font-semibold text-rose-700 dark:text-rose-400'
                        }
                      >
                        力法靜不定度：{activeHalf.forceIndeterminacy} 度
                        {activeHalf.forceExamFeasible ? '（符合 ≤3）' : '（逾 3 度上限）'}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Exam >3 Complexity Warning Banner for Active Method */}
      {effectiveScope !== 'superpose' && examOverLimitMessage && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50/80 p-3.5 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>{examOverLimitMessage}</span>
        </div>
      )}

      {/* ================= 對稱＋反對稱疊加還原總表 ================= */}
      {effectiveScope === 'superpose' && symmetry?.isSymmetric && (
        <div className="space-y-4">
          {symmetry.decompositionNotes.length > 0 && (
            <StepCard stepNum={1} title="外載重對稱與反對稱分解（P = P_S + P_A）">
              <ul className="list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                {symmetry.decompositionNotes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            </StepCard>
          )}

          <StepCard stepNum={2} title="半結構邊界條件對照簡圖">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {symmetry.symmetricHalf && symmetry.axisX !== undefined && (
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <div className="mb-2 text-xs font-bold text-slate-900 dark:text-white">
                    對稱半結構（位法 {symmetry.symmetricHalf.dispDofCount} 次／力法{' '}
                    {symmetry.symmetricHalf.forceIndeterminacy} 度）
                  </div>
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                    <HalfStructureDiagramSvg
                      half={symmetry.symmetricHalf}
                      axisX={symmetry.axisX}
                      forForceMethod={false}
                    />
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      {symmetry.symmetricHalf.axisBoundaryNote}
                    </p>
                  </div>
                </div>
              )}
              {symmetry.antisymmetricHalf && symmetry.axisX !== undefined && (
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <div className="mb-2 text-xs font-bold text-slate-900 dark:text-white">
                    反對稱半結構（位法 {symmetry.antisymmetricHalf.dispDofCount} 次／力法{' '}
                    {symmetry.antisymmetricHalf.forceIndeterminacy} 度）
                  </div>
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                    <HalfStructureDiagramSvg
                      half={symmetry.antisymmetricHalf}
                      axisX={symmetry.axisX}
                      forForceMethod={false}
                    />
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      {symmetry.antisymmetricHalf.axisBoundaryNote}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </StepCard>

          <StepCard stepNum={3} title="全結構桿端彎矩疊加還原總表（順時針 CW 為正）">
            <p>
              左半結構直接疊加 <MathInline tex="M = M_S + M_A" />；右半鏡射桿件依對稱反號、反對稱同號規則還原{' '}
              <MathInline tex="M = -M_S + M_A" />；對稱軸中柱（半結構採 ½I）由反對稱結果乘以 2 得全柱彎矩：
            </p>
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">桿端</th>
                    <th className="px-3 py-2 text-right font-medium">對稱貢獻 M_S ({mUnit})</th>
                    <th className="px-3 py-2 text-right font-medium">反對稱貢獻 M_A ({mUnit})</th>
                    <th className="px-3 py-2 text-right font-medium">還原最終彎矩 ({mUnit})</th>
                    <th className="px-3 py-2 font-medium">疊加規則</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {symmetry.superpositionRows.flatMap((row) => [
                    <tr key={`${row.memberId}-ij`}>
                      <td className="px-3 py-1.5 font-mono font-bold text-slate-900 dark:text-white">
                        M_{row.startNodeId}
                        {row.endNodeId}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                        {fmtNum(row.symIJ, 3)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                        {fmtNum(row.antiIJ, 3)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono font-bold tabular-nums text-blue-700 dark:text-sky-400">
                        {fmtNum(row.fullIJ, 3)}
                      </td>
                      <td className="px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-400" rowSpan={2}>
                        {row.ruleNote}
                      </td>
                    </tr>,
                    <tr key={`${row.memberId}-ji`}>
                      <td className="px-3 py-1.5 font-mono font-bold text-slate-900 dark:text-white">
                        M_{row.endNodeId}
                        {row.startNodeId}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                        {fmtNum(row.symJI, 3)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                        {fmtNum(row.antiJI, 3)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono font-bold tabular-nums text-blue-700 dark:text-sky-400">
                        {fmtNum(row.fullJI, 3)}
                      </td>
                    </tr>,
                  ])}
                </tbody>
              </table>
            </div>
          </StepCard>
        </div>
      )}

      {/* ================= Compact Final Summary when > 3 DOFs or > 3 Static Indeterminacy ================= */}
      {effectiveScope !== 'superpose' && omitDetailedSteps ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white">
              {method === 'moment_distribution'
                ? `最終分析結果彙總（綜合彎矩分配法未知數達 ${mdUnknownCount} 個 > 3，已省略詳細計算步驟）`
                : '最終分析結果彙總（逾 3 度靜不定／3 自由度，已省略詳細手算步驟）'}
            </h3>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {method === 'moment_distribution'
                ? `出發點未知數 = ${md.seedVars.length} · 側移未知數 = ${md.swayParams.length} · 合計未知數 = ${mdUnknownCount}`
                : `r = ${activeForceCount} · 動不定度 = ${activeDispCount} · 全自由度 = ${activeFullDofCount}`}
            </span>
          </div>
          <div className="mt-3.5 space-y-4 text-xs">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left font-mono text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                    <th className="py-1.5 pr-3">桿件</th>
                    <th className="py-1.5 pr-3 text-right">軸力 N ({fUnit})</th>
                    {!result.truss?.applicable && (
                      <>
                        <th className="py-1.5 pr-3 text-right">剪力 Vi ({fUnit})</th>
                        <th className="py-1.5 pr-3 text-right">桿端彎矩 Mij ({mUnit}, CW+)</th>
                        <th className="py-1.5 text-right">桿端彎矩 Mji ({mUnit}, CW+)</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {result.members.map((m) => (
                    <tr
                      key={m.memberId}
                      className="border-b border-slate-100 dark:border-slate-800/80"
                    >
                      <td className="py-1.5 pr-3 font-bold text-slate-900 dark:text-white">
                        {m.memberId}
                      </td>
                      <td className="py-1.5 pr-3 text-right">
                        {fmtNum(cleanZero(m.samples[0]?.N ?? 0, 1e-4), 3)}
                      </td>
                      {!result.truss?.applicable && (
                        <>
                          <td className="py-1.5 pr-3 text-right">
                            {fmtNum(cleanZero(m.endForcesLocal[1], 1e-4), 3)}
                          </td>
                          <td className="py-1.5 pr-3 text-right">
                            {fmtNum(cleanZero(-m.endForcesLocal[2], 1e-4), 3)}
                          </td>
                          <td className="py-1.5 text-right">
                            {fmtNum(cleanZero(-m.endForcesLocal[5], 1e-4), 3)}
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left font-mono text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                    <th className="py-1.5 pr-3">支承節點</th>
                    <th className="py-1.5 pr-3 text-right">Rx ({fUnit})</th>
                    <th className="py-1.5 pr-3 text-right">Ry ({fUnit})</th>
                    <th className="py-1.5 text-right">Mz ({mUnit}, CCW+)</th>
                  </tr>
                </thead>
                <tbody>
                  {result.nodes
                    .filter((n) => n.support !== 'free')
                    .map((n) => (
                      <tr
                        key={n.nodeId}
                        className="border-b border-slate-100 dark:border-slate-800/80"
                      >
                        <td className="py-1.5 pr-3 font-bold text-slate-900 dark:text-white">
                          {n.nodeId} ({n.support})
                        </td>
                        <td className="py-1.5 pr-3 text-right">{fmtNum(cleanZero(n.rx, 1e-4), 3)}</td>
                        <td className="py-1.5 pr-3 text-right">{fmtNum(cleanZero(n.ry, 1e-4), 3)}</td>
                        <td className="py-1.5 text-right">{fmtNum(cleanZero(n.mz, 1e-4), 3)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : (
        <>
      {/* ================= 1. 傾角變位法 ================= */}
      {effectiveScope !== 'superpose' && method === 'slope_deflection' && (
        <div className="space-y-4">
          {sd.warning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{sd.warning}</span>
            </div>
          )}

          {sd.applicable && (
            <>
              <StepCard stepNum={1} title="運動自由度判別（節點轉角與獨立側移）">
                <p>
                  忽略桿件軸向變形並消去零彎矩鉸接端轉角自由度後，本結構共有{' '}
                  <strong className="font-mono">{sd.unknownSymbols.length}</strong> 個未知變位自由度（其中獨立側移模態{' '}
                  <strong className="font-mono">{sd.swayModes.length}</strong> 個）：
                </p>
                {sd.unknownSymbols.length > 0 ? (
                  <div className="flex flex-wrap gap-x-5 gap-y-1.5 rounded-lg bg-slate-50 p-3 dark:bg-slate-950/50">
                    {sd.unknownSymbols.map((sym, i) => (
                      <span key={sym} className="inline-flex items-center gap-1.5">
                        <MathInline tex={sym} />
                        <span className="text-slate-500 dark:text-slate-400">
                          （{sd.unknownDescriptions[i]}）
                        </span>
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-950/50 dark:text-slate-300">
                    所有鉸接端均已由傾角變位修正式消去，本結構無剩餘未知變位自由度，可直接由修正固端彎矩求得桿端彎矩。
                  </div>
                )}
                {sd.condensedNodes && sd.condensedNodes.length > 0 && (
                  <div className="space-y-1 rounded-lg border border-amber-200/80 bg-amber-50/50 p-3 text-xs text-amber-950 dark:border-amber-800/50 dark:bg-amber-950/20 dark:text-amber-200">
                    <div className="font-semibold">
                      鉸接／零彎矩端不取轉角自由度（對應桿件改採傾角變位修正式）：
                    </div>
                    <ul className="list-disc space-y-0.5 pl-4 text-[11px]">
                      {sd.condensedNodes.map((cn) => (
                        <li key={cn.nodeId}>{cn.reason}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {sd.swayModes.length === 0 ? (
                  <p className="text-slate-500 dark:text-slate-400">
                    幾何檢核結果：無獨立側移（所有桿件弦轉角 <MathInline tex="\psi_{ij} = 0" />）。
                  </p>
                ) : (
                  <div className="space-y-1">
                    {sd.swayModes.map((sm) => {
                      const activeMembers = Object.entries(sm.memberChordRotations)
                        .filter(([, v]) => Math.abs(v) > 1e-8)
                        .map(([id, v]) => `\\psi_{${id}} = ${fmtNum(v, 4)}\\,${sm.symbol}`);
                      return (
                        <div key={sm.symbol} className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/50">
                          <span className="font-semibold">{sm.description}：</span>
                          <MathInline tex={activeMembers.join(',\\quad ')} />
                        </div>
                      );
                    })}
                  </div>
                )}
              </StepCard>

              <StepCard stepNum={2} title="各桿件固端彎矩（FEM）計算（順時針 CW 為正）">
                <p>
                  先假設各節點轉角與側移均受鎖定（<MathInline tex="\theta_i = \theta_j = \psi_{ij} = 0" />
                  ），依各桿跨內載重列出雙端固接基準固端彎矩公式並代入數值（若桿端為外端鉸支／滾支、內鉸或剪力滑接，則併列靜力釋放修正過程{' '}
                  <MathInline tex="FEM_{ij}^* = FEM_{ij}^0 - \frac{1}{2}FEM_{ji}^0" />）：
                </p>
                <MemberFemDerivationBlock
                  femDetails={sd.femDetails}
                  mUnit={mUnit}
                  fUnit={fUnit}
                />
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件</th>
                        <th className="px-3 py-2 font-medium">載重與邊界說明</th>
                        <th className="px-3 py-2 text-right font-medium">FEMᵢⱼ ({mUnit})</th>
                        <th className="px-3 py-2 text-right font-medium">FEMⱼᵢ ({mUnit})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {sd.memberEquations.map((me) => (
                        <tr key={me.memberId}>
                          <td className="px-3 py-2 font-mono font-bold">{me.memberId}</td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                            {me.femFormulaNote}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {fmtNum(me.femIJ, 3)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {fmtNum(me.femJI, 3)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </StepCard>

              <StepCard stepNum={3} title="建立各桿件傾角變位方程式（M、θ、ψ 均以順時針為正）">
                <MathBlock tex="M_{ij} = FEM_{ij} + \frac{2EI}{L}\left(2\theta_i + \theta_j - 3\psi_{ij}\right),\qquad M_{ji} = FEM_{ji} + \frac{2EI}{L}\left(\theta_i + 2\theta_j - 3\psi_{ij}\right)" />
                {sd.memberEquations.some(
                  (me) =>
                    me.isModifiedPinEquation ||
                    me.hingeMode === 'start_hinged' ||
                    me.hingeMode === 'end_hinged'
                ) && (
                  <MathBlock tex="\text{鉸接端修正式（遠端 } M_{ji}=0\text{）：}\quad M_{ij} = FEM_{ij}^* + \frac{3EI}{L}\left(\theta_i - \psi_{ij}\right),\qquad M_{ji} = 0" />
                )}
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
                  {sd.memberEquations.map((me) => (
                    <div key={me.memberId} className="space-y-1 border-b border-slate-200/60 pb-2 last:border-b-0 last:pb-0 dark:border-slate-800">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        桿件 {me.memberId}（L = {fmtNum(me.length, 2)} m,{' '}
                        {me.isAxial
                          ? `軸力桿 ${fmtNum(me.aRel ?? 1, 2)}A · 計軸向變形 EA`
                          : me.isRigid
                            ? 'EI = ∞ 剛性桿'
                            : `${fmtNum(me.iRel, 2)}I`}
                        {me.isModifiedPinEquation &&
                        (me.hingeMode === 'start_hinged' || me.hingeMode === 'end_hinged')
                          ? ' · 採鉸接端修正式 3EI/L'
                          : ''}
                        ）
                      </div>
                      <MathBlock tex={me.eqIJLatex} />
                      <MathBlock tex={me.eqJILatex} />
                    </div>
                  ))}
                </div>
              </StepCard>

              <StepCard stepNum={4} title="平衡方程式與求解未知變位">
                <div className="space-y-2.5">
                  {sd.equilibriumEquations.map((eq, i) => (
                    <div
                      key={i}
                      className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/40"
                    >
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        ({i + 1}) <MathInline tex={eq.title} />
                      </div>
                      <MathBlock tex={eq.latex} />
                      <MathBlock tex={`\\Rightarrow\\; ${eq.expandedLatex}`} />
                    </div>
                  ))}
                </div>

                {sd.unknownSymbols.length > 0 && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 dark:border-sky-800/60 dark:bg-sky-950/30">
                    <div className="font-semibold text-blue-950 dark:text-sky-100">
                      解聯立方程式得各未知變位（轉角順時針 CW 為正）：
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {sd.unknownSymbols.map((sym, i) => (
                        <div key={sym} className="font-mono text-xs">
                          <MathInline
                            tex={`EI_0\\,${sym} = ${fmtNum(sd.unknownValuesEI[i], 3)} \\quad\\Rightarrow\\quad ${sym} = ${fmtNum(sd.unknownValuesActual[i], 6)}`}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    各節點完整位移與轉角彙總（已換算為全域座標：uₓ→、uᵧ↑、θ 逆時針 ↺ 為正）：
                  </div>
                  <NodalDisplacementSummaryTable
                    nodeIds={result.nodes.map((n) => n.nodeId)}
                    displacements={sd.nodalDisplacements}
                    baseEI={result.model.baseEI}
                  />
                </div>
              </StepCard>

              <StepCard stepNum={5} title="回代求得各桿端彎矩">
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件</th>
                        <th className="px-3 py-2 text-right font-medium">Mᵢⱼ ({mUnit})</th>
                        <th className="px-3 py-2 text-right font-medium">Mⱼᵢ ({mUnit})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {sd.memberEquations.map((me) => (
                        <tr key={me.memberId}>
                          <td className="px-3 py-2 font-mono font-bold">{me.memberId}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                            {fmtNum(me.finalMIJ, 3)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                            {fmtNum(me.finalMJI, 3)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </StepCard>
            </>
          )}
        </div>
      )}

      {/* ================= 2. 綜合彎矩分配法（出發點假設 ΣD.M、近端分配遠端傳遞倒推法） ================= */}
      {effectiveScope !== 'superpose' && method === 'moment_distribution' && (
        <div className="space-y-4">
          {md.warning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{md.warning}</span>
            </div>
          )}

          <StepCard stepNum={1} title="計算各桿勁度比 K、分配係數 μ（DF）與傳遞係數 COF">
            <p>
              綜合彎矩分配法以「近端依分配係數 <MathInline tex="\mu" /> 分配（<MathInline tex="\Sigma\text{D.M}" />）、遠端依傳遞係數 <MathInline tex="COF" /> 傳遞（<MathInline tex="\Sigma\text{C.O.M}" />）」之精神，先在分配表內由「出發點」假設未知數並逐步倒推至「到達點」，填完所有符號欄位後，再以到達點彎矩平衡求解。遠端剛接／固定端取{' '}
              <MathInline tex="K = \frac{4EI}{L}" />（<MathInline tex="COF = +\frac{1}{2}" />）；遠端真實鉸端或滾支端修正為{' '}
              <MathInline tex="K^* = \frac{3EI}{L}" />（<MathInline tex="COF = 0" />，以 * 標註）；桿內剪力滑接取{' '}
              <MathInline tex="K^* = \frac{EI}{L}" />（<MathInline tex="COF = -1" />）。
            </p>
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">節點</th>
                    <th className="px-3 py-2 font-medium">桿端</th>
                    <th className="px-3 py-2 font-medium">勁度公式</th>
                    <th className="px-3 py-2 text-right font-medium">相對 K / EI₀</th>
                    <th className="px-3 py-2 text-right font-medium">分配係數 μ (DF)</th>
                    <th className="px-3 py-2 text-right font-medium">傳遞係數 COF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {md.jointStiffnessTable.flatMap((jt) =>
                    jt.members.map((m, idx) => (
                      <tr key={`${jt.nodeId}-${m.memberId}-${idx}`}>
                        <td className="px-3 py-1.5 font-mono font-bold">
                          {idx === 0 ? jt.nodeId : ''}
                        </td>
                        <td className="px-3 py-1.5 font-mono">
                          {m.isSpring
                            ? `${jt.nodeId} 抗彎彈簧`
                            : `${jt.nodeId}${m.farNodeId}${m.isPinModified ? '*' : ''}`}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-slate-600 dark:text-slate-300">
                          {m.stiffnessFormula}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                          {m.isRigid ? '∞' : fmtNum(m.stiffnessFactor, 3)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                          {fmtNum(m.df, 4)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                          {fmtNum(m.cof, 2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </StepCard>

          <StepCard
            stepNum={2}
            title={
              md.hasSway
                ? '計算固端彎矩 FEM⁰ 與側移固端彎矩代數式 FEM^Δ'
                : '計算各桿件固端彎矩（Fixed-End Moment, FEM⁰）'
            }
          >
            <p>
              先鎖住各自由節點轉角與側移，計算外載重產生之固端彎矩{' '}
              <MathInline tex="FEM_{ij}^0" />（遠端真實鉸端先釋放修正{' '}
              <MathInline tex="FEM_{ij}^{0*} = FEM_{ij}^0 - \frac{1}{2}FEM_{ji}^0" />
              ）：
            </p>
            <MemberFemDerivationBlock femDetails={md.femDetails} mUnit={mUnit} fUnit={fUnit} />

            {md.hasSway && (
              <div className="space-y-3 rounded-lg border border-amber-200/80 bg-amber-50/50 p-3.5 dark:border-amber-800/50 dark:bg-amber-950/20">
                <div className="font-semibold text-amber-950 dark:text-amber-200">
                  側移固端彎矩計算過程（令側移基準彎矩為{' '}
                  <MathInline tex={md.swayParams.map((sp) => sp.symbol).join(',\\;')} />
                  ，一併列入綜合分配表進行分配傳遞）：
                </div>
                {md.swayParams.map((sp) => (
                  <div key={sp.modeIndex} className="space-y-2.5 text-xs">
                    <div className="font-semibold text-amber-900 dark:text-amber-200">
                      {sp.description}
                    </div>
                    {sp.memberSteps.length > 0 ? (
                      <>
                        <div className="space-y-2">
                          <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            (1) 各側移桿件弦轉角與固端彎矩公式代入（兩端剛接採{' '}
                            <MathInline tex="-\frac{6EI}{L}\psi" />，遠端凝縮鉸支採{' '}
                            <MathInline tex="-\frac{3EI}{L}\psi" />）：
                          </div>
                          {sp.memberSteps.map((ms) => (
                            <div
                              key={ms.memberId}
                              className="rounded-md border border-amber-200/70 bg-white/75 p-2.5 dark:border-amber-800/40 dark:bg-slate-950/40"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px]">
                                <span className="font-semibold text-slate-800 dark:text-slate-100">
                                  {ms.memberLabel}
                                  <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">
                                    — {ms.endConditionNote}
                                  </span>
                                </span>
                                <span className="text-amber-800 dark:text-amber-300">
                                  <MathInline tex={ms.chordRotationLatex} />
                                </span>
                              </div>
                              <div className="mt-1.5">
                                <MathBlock tex={ms.rawFemLatex} />
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="space-y-1.5 rounded-md border border-amber-200/70 bg-white/75 p-2.5 dark:border-amber-800/40 dark:bg-slate-950/40">
                          <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            (2) 設定側移基準未知數{' '}
                            <MathInline tex={sp.symbol} /> 並換算各桿端比例係數：
                          </div>
                          <MathBlock tex={sp.scaleReasonLatex ?? sp.relationLatex} />
                          <div className="space-y-1">
                            {sp.memberSteps.map((ms) => (
                              <MathBlock key={`ratio-${ms.memberId}`} tex={ms.ratioLatex} />
                            ))}
                          </div>
                        </div>

                        {sp.swayFemLatex.length > 0 && (
                          <div className="rounded-md bg-amber-100/60 px-2.5 py-1.5 text-[11px] text-amber-950 dark:bg-amber-900/25 dark:text-amber-100">
                            <span className="font-semibold">彙整填入綜合分配表：</span>
                            <MathInline
                              tex={sp.swayFemLatex
                                .map((item) => `FEM_{${item.key}}^{\\Delta} = ${item.expr}`)
                                .join(',\\quad ')}
                            />
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="pl-2 text-slate-500">
                        本模態僅涉及平移彈簧變位，桿端側移固端彎矩為 0。
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </StepCard>

          {md.applicable && (
            <StepCard
              stepNum={3}
              title="綜合彎矩分配表推導（出發點假設 ΣD.M → 近端分配、遠端傳遞 ΣC.O.M → 平衡倒推至到達點）"
            >
              {md.propagationSteps.length > 0 ? (
                <>
                  <p>
                    不先建立聯立矩陣，而是直接在綜合彎矩分配表中取節點{' '}
                    <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                      {md.originJointIds.join('、')}
                    </strong>{' '}
                    為「出發點」，依「近端分配（<MathInline tex="\Sigma\text{D.M}" />）、遠端傳遞（
                    <MathInline tex="\Sigma\text{C.O.M}" />）」及出發點彎矩平衡倒推至「到達點」節點{' '}
                    <strong className="font-mono text-blue-700 dark:text-sky-400">
                      {md.arrivalJointIds.join('、')}
                    </strong>
                    （表格內標記之 <span className="font-bold text-blue-600 dark:text-sky-400">①②③…</span> 對應下方逐箭頭推導步驟）：
                  </p>

                  <SyntheticMdTable
                    columns={md.columns}
                    rows={md.symbolicTableRows}
                    mUnit={mUnit}
                    title="符號綜合彎矩分配表（先填滿 ΣD.M、ΣC.O.M 與 ΣM 代數式，再求解未知數）"
                    originJointIds={md.originJointIds}
                    arrivalJointIds={md.arrivalJointIds}
                  />

                  <div className="space-y-2.5 pt-1">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      逐箭頭推導過程（對應上表 ① → {md.propagationSteps[md.propagationSteps.length - 1]?.arrowBadge ?? '①'}）：
                    </div>
                    {md.propagationSteps.map((step) => (
                      <div
                        key={step.arrowIndex}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40"
                      >
                        <div className="flex items-start gap-2">
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white dark:bg-sky-500 dark:text-slate-950">
                            {step.arrowBadge}
                          </span>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="text-xs font-semibold text-slate-900 dark:text-white">
                              {step.title}
                            </div>
                            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                              {step.description}
                            </p>
                            {step.formulasLatex.map((tex, fIdx) => (
                              <MathBlock key={fIdx} tex={tex} />
                            ))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-slate-500 dark:text-slate-400">
                  本結構無自由轉動節點（無須執行近端分配與遠端傳遞），各桿端彎矩直接由固端彎矩決定。
                </p>
              )}
            </StepCard>
          )}

          {md.applicable && (
            <StepCard
              stepNum={4}
              title={
                md.hasSway
                  ? `由「到達點」節點 ${md.arrivalJointIds.join('、') || '—'} 彎矩平衡與側移剪力平衡求解未知數`
                  : `由「到達點」節點 ${md.arrivalJointIds.join('、') || '—'} 彎矩平衡求解未知數`
              }
            >
              {md.equations.length > 0 ? (
                <>
                  <p>
                    完成步驟 3 之符號綜合分配表後，將「到達點」各桿端之總彎矩代數式{' '}
                    <MathInline tex="\Sigma M" /> 代入到達點彎矩平衡方程式
                    {md.hasSway ? '（並聯立側移剪力平衡條件）' : ''}，即可解出未知數{' '}
                    <MathInline
                      tex={[...md.seedVars.map((sv) => sv.symbol), ...md.swayParams.map((sp) => sp.symbol)].join(',\\;')}
                    />
                    ：
                  </p>
                  <div className="space-y-2.5">
                    {md.equations.map((eq, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/40"
                      >
                        <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          ({idx + 1}) <MathInline tex={eq.title} />
                        </div>
                        <MathBlock tex={eq.symbolicLatex} />
                        <MathBlock tex={`\\Rightarrow\\; ${eq.expandedLatex}`} />
                      </div>
                    ))}
                  </div>

                  {(md.seedVars.length > 0 || md.swayParams.length > 0) && (
                    <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 dark:border-sky-800/60 dark:bg-sky-950/30">
                      <div className="font-semibold text-blue-950 dark:text-sky-100">
                        解得未知數數值：
                      </div>
                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {md.seedVars.map((sv) => (
                          <div key={sv.index} className="font-mono text-xs text-blue-900 dark:text-sky-200">
                            <MathInline
                              tex={`${sv.symbol} = ${fmtNum(sv.solvedValue, 4)}\\;\\text{${mUnit}} \\quad (\\text{出發點 } ${sv.originJointId})`}
                            />
                          </div>
                        ))}
                        {md.swayParams.map((sp) => (
                          <div key={sp.modeIndex} className="font-mono text-xs text-blue-900 dark:text-sky-200">
                            <MathInline
                              tex={`${sp.symbol} = ${fmtNum(sp.solvedS, 3)}\\;\\text{${mUnit}} \\quad (${sp.swaySymbol} = ${fmtNum(sp.solvedDelta, 6)}\\;\\text{m})`}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-slate-500 dark:text-slate-400">
                  本結構無未知數需聯立求解，固端彎矩即為最終精確解。
                </p>
              )}
            </StepCard>
          )}

          {md.applicable && (
            <StepCard stepNum={5} title="代回綜合彎矩分配表求最終桿端彎矩與平衡檢核">
              <p>
                將步驟 4 求得之未知數數值代回步驟 3 符號表中之{' '}
                <MathInline tex="\Sigma\text{D.M}" />、<MathInline tex="\Sigma\text{C.O.M}" /> 與{' '}
                <MathInline tex="\Sigma M" /> 各欄，即得各桿端最終彎矩：
              </p>
              <SyntheticMdTable
                columns={md.columns}
                rows={md.tableRows}
                mUnit={mUnit}
                title="綜合彎矩分配最終數值總表"
              />
              {md.jointBalanceChecks.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-600 dark:bg-slate-950/50 dark:text-slate-300">
                  <span className="font-sans font-semibold text-slate-800 dark:text-slate-200">
                    節點彎矩平衡檢核：
                  </span>
                  {md.jointBalanceChecks.map((chk) => (
                    <span key={chk.nodeId}>
                      ΣM_{chk.nodeId} = {fmtNum(chk.sumMoment, 3)}
                      {Math.abs(chk.externalMomentCW) > 1e-6
                        ? `（外力偶 ${fmtNum(chk.externalMomentCW, 2)}，殘差 ${fmtNum(chk.residual, 4)}）`
                        : `（殘差 ${fmtNum(chk.residual, 4)}）`}
                    </span>
                  ))}
                </div>
              )}
            </StepCard>
          )}

          {md.applicable && (
            <StepCard stepNum={6} title="由各節點總分配彎矩 Dᵢ 與側移參數反求轉角與位移">
              <p>
                由各自由節點之總分配彎矩 <MathInline tex="D_i = \sum_j (\Sigma\text{D.M})_{ij}" />{' '}
                與勁度關係反求節點轉角與側移量（採修正勁度 <MathInline tex="K^* = 3EI/L" />{' '}
                凝縮之鉸端節點，則由桿端零彎矩條件 <MathInline tex="M_{pq}=0" /> 回代求轉角）：
              </p>
              <MathBlock
                tex={
                  md.hasSway
                    ? '\\theta_i^{\\text{CW}} = \\frac{D_i}{\\sum K_i}, \\qquad \\Delta_s = \\frac{S_s}{c_s\\,EI_0}, \\qquad \\theta_i^{\\text{CCW}} = -\\theta_i^{\\text{CW}}'
                    : '\\theta_i^{\\text{CW}} = \\frac{D_i}{\\sum K_i}, \\qquad \\theta_i^{\\text{CCW}} = -\\theta_i^{\\text{CW}}'
                }
              />
              {md.displacementSteps.length > 0 && (
                <div className="space-y-3">
                  {md.displacementSteps.map((step, sIdx) => (
                    <div
                      key={`${step.category}-${sIdx}`}
                      className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/40"
                    >
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {step.title}
                      </div>
                      {step.description && (
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                          {step.description}
                        </p>
                      )}
                      <div className="mt-2 space-y-1.5">
                        {step.formulasLatex.map((tex, fIdx) => (
                          <MathBlock key={fIdx} tex={tex} />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <NodalDisplacementSummaryTable
                nodeIds={result.nodes.map((n) => n.nodeId)}
                displacements={md.nodalDisplacements}
                baseEI={result.model.baseEI}
              />
            </StepCard>
          )}
        </div>
      )}

      {/* ================= 3. 直接勁度法（單位變位手算矩陣法） ================= */}
      {effectiveScope !== 'superpose' && method === 'direct_stiffness' && (
        <div className="space-y-4">
          {!ds.applicable && ds.warning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{ds.warning}</span>
            </div>
          )}

          {ds.applicable && (
            <>
              <StepCard stepNum={1} title="判別獨立自由度向量 {D} 與零彎矩桿件修正">
                <p>
                  手算直接勁度法忽略桿件軸向變形，並將彎矩為零之<strong>內鉸接、外端鉸支承及外端滾支承</strong>不計入動不定度（改以修正桿件處理），將傳統結構矩陣法之{' '}
                  <strong className="font-mono">{dsm.freeDofLabels.length}</strong> 個整體自由度精簡為{' '}
                  <strong className="font-mono text-blue-700 dark:text-sky-400">{ds.dofs.length}</strong>{' '}
                  個獨立運動自由度（{ds.dofs.filter((d) => d.kind === 'rotation').length} 個節點轉角 +{' '}
                  {ds.swayModes.length} 個獨立側移模態），轉角與桿端彎矩均採<strong>順時針（CW）為正</strong>：
                </p>

                {ds.condensedNodes.length > 0 && (
                  <div className="rounded-lg border border-blue-200/80 bg-blue-50/60 p-3 text-xs dark:border-sky-800/70 dark:bg-sky-950/30">
                    <div className="font-semibold text-blue-950 dark:text-sky-100">
                      零彎矩節點凝縮（不計轉角自由度，改行桿件修正）：
                    </div>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                      {ds.condensedNodes.map((cn) => (
                        <li key={cn.nodeId}>{cn.reason}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {ds.modifiedMembers.length > 0 && (
                  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                        <tr>
                          <th className="px-3 py-2 font-medium">修正桿件</th>
                          <th className="px-3 py-2 font-medium">修正條件</th>
                          <th className="px-3 py-2 font-medium">修正勁度係數</th>
                          <th className="px-3 py-2 font-medium">修正固端彎矩 FEM*</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {ds.modifiedMembers.map((mm) => (
                          <tr key={mm.memberId}>
                            <td className="px-3 py-1.5 font-mono font-bold text-blue-700 dark:text-sky-400">
                              桿 {mm.memberId}
                            </td>
                            <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">
                              {mm.reason}
                            </td>
                            <td className="px-3 py-1.5 font-mono text-[11px] text-slate-700 dark:text-slate-200">
                              {mm.stiffnessNote}
                            </td>
                            <td className="px-3 py-1.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                              {mm.femNote}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {ds.dofs.length > 0 ? (
                  <>
                    <MathBlock
                      tex={`\\{D\\} = \\begin{bmatrix} ${ds.dofs.map((d) => d.symbol).join(' & ')} \\end{bmatrix}^T`}
                    />
                    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                          <tr>
                            <th className="px-3 py-2 font-medium">編號</th>
                            <th className="px-3 py-2 font-medium">自由度符號</th>
                            <th className="px-3 py-2 font-medium">類別</th>
                            <th className="px-3 py-2 font-medium">物理意義</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {ds.dofs.map((d) => (
                            <tr key={d.index}>
                              <td className="px-3 py-1.5 font-mono font-bold text-slate-700 dark:text-slate-200">
                                D{d.index + 1}
                              </td>
                              <td className="px-3 py-1.5">
                                <MathInline tex={d.symbol} />
                              </td>
                              <td className="px-3 py-1.5">
                                <span
                                  className={`font-semibold ${
                                    d.kind === 'rotation'
                                      ? 'text-blue-700 dark:text-sky-400'
                                      : 'text-amber-700 dark:text-amber-400'
                                  }`}
                                >
                                  {d.kind === 'rotation' ? '節點轉角' : '獨立側移'}
                                </span>
                              </td>
                              <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">
                                {d.description}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <p className="text-slate-600 dark:text-slate-300">
                    經零彎矩節點凝縮後，本結構無未知獨立自由度（{ds.dofs.length} 個自由度），桿端力即等於修正後之束制結構固端力。
                  </p>
                )}
              </StepCard>

              <StepCard stepNum={2} title="束制結構修正固端彎矩 FEM*、固端束制力 {P_F} 與等值節點力 {P} = {P_0} − {P_F}">
                <p>
                  令獨立自由度 <MathInline tex="\{D\}=\{0\}" />（零彎矩鉸端保持自由轉動並採用修正固端彎矩{' '}
                  <MathInline tex="FEM^*" /> 與修正剪力 <MathInline tex="V^*" />），先逐桿計算固端彎矩與剪力：
                </p>
                <MemberFemDerivationBlock
                  femDetails={ds.femDetails}
                  mUnit={mUnit}
                  fUnit={fUnit}
                  showShear={ds.swayModes.length > 0}
                />
                {ds.dofs.length > 0 && (
                  <>
                    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        各獨立自由度固端束制力 <MathInline tex="P_{F,k}" /> 與等值節點力{' '}
                        <MathInline tex="P_k = P_{0,k} - P_{F,k}" /> 計算式：
                      </div>
                      {ds.dofs.map((d) => (
                        <div
                          key={d.index}
                          className="space-y-1 border-b border-slate-200/70 pb-2 last:border-b-0 last:pb-0 dark:border-slate-800"
                        >
                          <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            自由度 D{d.index + 1}（<MathInline tex={d.symbol} />：{d.description}）：
                          </div>
                          {d.pFLatex && <MathBlock tex={d.pFLatex} />}
                          {d.pEqLatex && <MathBlock tex={d.pEqLatex} />}
                        </div>
                      ))}
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                          <tr>
                            <th className="px-3 py-2 font-medium">自由度</th>
                            <th className="px-3 py-2 text-right font-medium">節點外力 P₀</th>
                            <th className="px-3 py-2 text-right font-medium">固端束制力 P_F</th>
                            <th className="px-3 py-2 text-right font-medium">等值節點力 P = P₀ − P_F</th>
                            <th className="px-3 py-2 font-medium">組裝說明</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {ds.dofs.map((d) => (
                            <tr key={d.index}>
                              <td className="px-3 py-1.5">
                                <MathInline tex={d.symbol} />
                              </td>
                              <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                {fmtNum(d.p0, 3)} {d.unitLabel}
                              </td>
                              <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                {fmtNum(d.pF, 3)} {d.unitLabel}
                              </td>
                              <td className="px-3 py-1.5 text-right font-mono font-bold tabular-nums text-blue-700 dark:text-sky-400">
                                {fmtNum(d.pEq, 3)} {d.unitLabel}
                              </td>
                              <td className="px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                {d.pFormulaNote}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <MathBlock
                      tex={`\\{P\\} = \\{P_0\\} - \\{P_F\\} = ${formatVectorLatex(ds.P0, 3)} - ${formatVectorLatex(ds.PF, 3)} = ${formatVectorLatex(ds.P, 3)}`}
                    />
                  </>
                )}
              </StepCard>

              <StepCard stepNum={3} title="單位變位法逐行建立對稱勁度矩陣 [K] = EI₀[K̄]">
                <p>
                  每次僅令單一自由度 <MathInline tex="D_j = 1" />（其餘自由度保持為 0），依桿端勁度係數（如{' '}
                  <MathInline tex="4EI/L,\; 2EI/L,\; 3EI/L,\; 6EI/L^2,\; 12EI/L^3" />）求各桿端力，再由節點彎矩平衡與側移虛功平衡直接組裝勁度矩陣第{' '}
                  <MathInline tex="j" /> 行元素 <MathInline tex="K_{ij}" />（必滿足對稱性{' '}
                  <MathInline tex="K_{ij} = K_{ji}" />）：
                </p>

                <div className="space-y-3">
                  {ds.unitCases.map((uc) => (
                    <div
                      key={uc.dofIndex}
                      className="rounded-lg border border-slate-200 bg-slate-50/40 p-3.5 dark:border-slate-800 dark:bg-slate-950/30"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2 dark:border-slate-800">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-blue-700 dark:text-sky-400">
                            第 {uc.dofIndex + 1} 行：
                          </span>
                          <MathInline tex={`${uc.symbol} = 1`} />
                          <span className="text-xs text-slate-600 dark:text-slate-300">
                            （{uc.description}，其餘自由度為 0）
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-col gap-3 md:flex-row md:items-start">
                        <UnitDisplacementDiagramSvg result={result} unitCase={uc} />

                        <div className="min-w-0 flex-1 space-y-2.5">
                          {uc.kind === 'sway' && (() => {
                            const movedEntries = result.model.nodes
                              .map((n) => ({ id: n.id, p: uc.nodalPattern[n.id] }))
                              .filter(
                                ({ p }) =>
                                  p && (Math.abs(p.ux) > 1e-5 || Math.abs(p.uy) > 1e-5)
                              );
                            const hasInclinedCoupling =
                              uc.primaryDir === 'ux' &&
                              movedEntries.some(
                                ({ p }) => p && (Math.abs(p.uy) > 1e-4 || Math.abs(p.ux - 1) > 1e-4)
                              );
                            if (!hasInclinedCoupling) return null;
                            const patLatex = movedEntries
                              .map(({ id, p }) => {
                                const parts: string[] = [];
                                if (Math.abs(p!.ux) > 1e-5) {
                                  parts.push(`u_{x,${id}}=${fmtNum(p!.ux, 3)}`);
                                }
                                if (Math.abs(p!.uy) > 1e-5) {
                                  parts.push(`u_{y,${id}}=${fmtNum(p!.uy, 3)}`);
                                }
                                return parts.join(',\\;');
                              })
                              .join(',\\quad ');
                            return (
                              <div className="rounded bg-blue-50/70 px-2.5 py-1.5 text-[11px] text-blue-950 ring-1 ring-blue-200/70 dark:bg-sky-950/30 dark:text-sky-200 dark:ring-sky-800/50">
                                <span className="mr-1.5 font-semibold">
                                  水平側移幾何連動（{uc.symbol.replace('\\Delta', 'Δ').replace('_', '')}=1）：
                                </span>
                                <MathInline tex={patLatex} />
                              </div>
                            );
                          })()}
                          {uc.memberEffects.length > 0 && (
                            <div>
                              <div className="mb-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                產生桿端彎矩（以 <MathInline tex="EI_0" /> 為公因數，CW+）：
                              </div>
                              <div className="space-y-1">
                                {uc.memberEffects.map((me) => (
                                  <div
                                    key={me.memberId}
                                    className="rounded bg-white px-2.5 py-1 text-[11px] text-slate-700 ring-1 ring-slate-200/80 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-800"
                                  >
                                    <span className="mr-2 font-mono font-bold text-slate-900 dark:text-white">
                                      桿 {me.memberId}
                                    </span>
                                    <MathInline tex={me.formulaNote} />
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {uc.springNotes.length > 0 && (
                            <div className="rounded bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                              <span className="font-semibold">彈性支承貢獻：</span>
                              {uc.springNotes.join('；')}
                            </div>
                          )}

                          <div>
                            <div className="mb-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                              由平衡條件組裝第 {uc.dofIndex + 1} 行勁度元素：
                            </div>
                            <div className="space-y-1">
                              {uc.columnExplanations.map((ce) => (
                                <div
                                  key={ce.rowIndex}
                                  className="overflow-x-auto rounded bg-white px-2.5 py-1 dark:bg-slate-900"
                                >
                                  <MathInline tex={ce.exprLatex} />
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {ds.dofs.length > 0 && (
                  <div className="pt-1">
                    <div className="mb-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
                      組裝完成之對稱直接勁度矩陣 <MathInline tex="[K] = EI_0[\bar{K}]" />（
                      {ds.dofs.length}×{ds.dofs.length}）：
                    </div>
                    <MathBlock tex={`[K] = EI_0\\,${formatMatrixLatex(ds.Sbar, 4)}`} />
                  </div>
                )}
              </StepCard>

              <StepCard stepNum={4} title="求解直接勁度方程式 [K]{D} = {P} 得節點變位與轉角">
                {ds.dofs.length > 0 ? (
                  <>
                    <MathBlock
                      tex={`EI_0\\,${formatMatrixLatex(ds.Sbar, 4)} \\begin{bmatrix} ${ds.dofs.map((d) => d.symbol).join(' \\\\ ')} \\end{bmatrix} = ${formatVectorLatex(ds.P, 3)}`}
                    />
                    <MathBlock
                      tex={`EI_0\\{D\\} = [\\bar{K}]^{-1}\\{P\\} = ${formatVectorLatex(ds.DEI, 4)}`}
                    />

                    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                          <tr>
                            <th className="px-3 py-2 font-medium">獨立自由度</th>
                            <th className="px-3 py-2 font-medium">物理意義</th>
                            <th className="px-3 py-2 text-right font-medium">EI₀ · Dᵢ</th>
                            <th className="px-3 py-2 text-right font-medium">
                              實際變位（EI₀ = {fmtNum(result.model.baseEI, 0)}）
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {ds.dofs.map((d, idx) => (
                            <tr key={d.index}>
                              <td className="px-3 py-1.5">
                                <MathInline tex={d.symbol} />
                              </td>
                              <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">
                                {d.description}
                              </td>
                              <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                {fmtNum(ds.DEI[idx], 4)}
                              </td>
                              <td className="px-3 py-1.5 text-right font-mono font-bold tabular-nums text-blue-700 dark:text-sky-400 whitespace-nowrap">
                                {d.kind === 'rotation'
                                  ? `${fmtNum(ds.DActual[idx], 6)} rad (CW+)`
                                  : `${fmtNum(ds.DActual[idx] * 1000, 3)} mm`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <p>無未知自由度，所有獨立變位均為 0。</p>
                )}

                <div className="pt-1">
                  <div className="mb-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    全結構各節點整體座標變位彙整（uₓ →+、uᵧ ↑+、θ ↺+
                    {ds.condensedNodes.some((c) => c.modifiedMemberId)
                      ? '；已凝縮之外端鉸／滾支承轉角由 M = 0 條件精確反求'
                      : ''}
                    ）：
                  </div>
                  <NodalDisplacementSummaryTable
                    nodeIds={result.nodes.map((n) => n.nodeId)}
                    displacements={ds.nodalDisplacements}
                    baseEI={result.model.baseEI}
                  />
                </div>
              </StepCard>

              <StepCard stepNum={5} title="疊加原理回算各桿端最終彎矩 M = FEM* + Σ m⁽ʲ⁾ Dⱼ">
                <p>
                  將求得之各自由度變位 <MathInline tex="EI_0 D_j" /> 乘以步驟 03 之單位變位桿端彎矩係數{' '}
                  <MathInline tex="\bar{m}^{(j)}" />，與束制結構修正固端彎矩 <MathInline tex="FEM^*" /> 疊加即得最終桿端彎矩（順時針 CW 為正）：
                </p>
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿端</th>
                        <th className="px-3 py-2 text-right font-medium">FEM* ({mUnit})</th>
                        {ds.dofs.map((d) => (
                          <th key={d.index} className="px-3 py-2 text-right font-medium whitespace-nowrap">
                            <MathInline tex={`${d.symbol}`} /> 貢獻
                          </th>
                        ))}
                        <th className="px-3 py-2 text-right font-medium">最終彎矩 ({mUnit})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {ds.memberSuperposition.flatMap((ms) => [
                        <tr key={`${ms.memberId}-ij`}>
                          <td className="px-3 py-1.5 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                            M_{ms.startNodeId}
                            {ms.endNodeId}
                            {ms.isRigid && (
                              <span className="ml-1 font-sans text-[10px] font-normal text-amber-700 dark:text-amber-400">
                                (剛性)
                              </span>
                            )}
                            {ms.isAxial && (
                              <span className="ml-1 font-sans text-[10px] font-normal text-teal-700 dark:text-teal-400">
                                (軸力)
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                            {fmtNum(ms.femIJ, 3)}
                          </td>
                          {ms.contribIJ.map((val, j) => (
                            <td
                              key={j}
                              className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300"
                            >
                              {ms.isRigid
                                ? '— (平衡)'
                                : Math.abs(val) > 1e-6
                                  ? fmtSigned(val, 3)
                                  : '0'}
                            </td>
                          ))}
                          <td className="px-3 py-1.5 text-right font-mono font-bold tabular-nums text-blue-700 dark:text-sky-400">
                            {fmtNum(ms.finalMIJ, 3)}
                          </td>
                        </tr>,
                        <tr key={`${ms.memberId}-ji`}>
                          <td className="px-3 py-1.5 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                            M_{ms.endNodeId}
                            {ms.startNodeId}
                            {ms.isRigid && (
                              <span className="ml-1 font-sans text-[10px] font-normal text-amber-700 dark:text-amber-400">
                                (剛性)
                              </span>
                            )}
                            {ms.isAxial && (
                              <span className="ml-1 font-sans text-[10px] font-normal text-teal-700 dark:text-teal-400">
                                (軸力)
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                            {fmtNum(ms.femJI, 3)}
                          </td>
                          {ms.contribJI.map((val, j) => (
                            <td
                              key={j}
                              className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300"
                            >
                              {ms.isRigid
                                ? '— (平衡)'
                                : Math.abs(val) > 1e-6
                                  ? fmtSigned(val, 3)
                                  : '0'}
                            </td>
                          ))}
                          <td className="px-3 py-1.5 text-right font-mono font-bold tabular-nums text-blue-700 dark:text-sky-400">
                            {fmtNum(ms.finalMJI, 3)}
                          </td>
                        </tr>,
                      ])}
                    </tbody>
                  </table>
                </div>
              </StepCard>
            </>
          )}
        </div>
      )}

      {/* ================= 4. 傳統結構矩陣法（座標轉換有限元素法） ================= */}
      {effectiveScope !== 'superpose' && method === 'matrix_stiffness' && (
        <div className="space-y-4">
          <StepCard stepNum={1} title="結構整體自由度編號與邊界劃分">
            <p>
              總自由度數 <strong className="font-mono">{dsm.KfullSize}</strong>（每節點 3 個自由度{' '}
              <MathInline tex="u, v, \theta" />），劃分為{' '}
              <strong className="font-mono">{dsm.freeDofLabels.length}</strong> 個未知自由自由度{' '}
              <MathInline tex="\{D_f\}" /> 與{' '}
              <strong className="font-mono">{dsm.restrainedDofLabels.length}</strong> 個支承束制自由度{' '}
              <MathInline tex="\{D_r\} = \{0\}" />：
            </p>
            <MathBlock
              tex={`\\{D_f\\} = \\begin{bmatrix} ${dsm.freeDofLabels.join(' & ')} \\end{bmatrix}^T`}
            />
          </StepCard>

          <StepCard stepNum={2} title="各桿件局部固端力推導與局部／整體勁度矩陣">
            <p>
              先依各桿件跨內載重計算固端彎矩與固端剪力，並換算為局部元素座標固端力向量{' '}
              <MathInline tex="\{f_{\text{FEM}}\}" />（傳統結構矩陣法採局部座標逆時針 CCW ↺ 為正，故{' '}
              <MathInline tex="M^F = -FEM^{\text{CW}}" />）：
            </p>
            <MemberFemDerivationBlock
              femDetails={dsm.femDetails}
              mUnit={mUnit}
              fUnit={fUnit}
              showShear
              ccwLocalSign
            />
            <p className="pt-1">
              每根桿件建立局部勁度矩陣 <MathInline tex="[k_{\text{loc}}]" /> 與座標轉換矩陣{' '}
              <MathInline tex="[T]" />，轉換至整體座標{' '}
              <MathInline tex="[k_{\text{glob}}] = [T]^T [k_{\text{loc}}] [T]" />（點擊可展開完整 6×6 矩陣）：
            </p>
            <div className="space-y-2">
              {dsm.memberSummaries.map((ms) => {
                const open = Boolean(expandedMatrixMembers[ms.memberId]);
                return (
                  <div
                    key={ms.memberId}
                    className="rounded-lg border border-slate-200 dark:border-slate-800"
                  >
                    <button
                      type="button"
                      onClick={() => toggleMatrixMember(ms.memberId)}
                      className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-mono font-bold text-blue-700 dark:text-sky-400">
                          桿件 {ms.memberId}
                        </span>
                        {ms.isRigid && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            EI = ∞（剛性桿）
                          </span>
                        )}
                        {ms.isAxial && (
                          <span className="rounded bg-teal-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                            軸力桿（{fmtNum(ms.aRel ?? 1, 2)}A · 計 EA）
                          </span>
                        )}
                        <span className="font-mono text-slate-600 dark:text-slate-300">
                          L = {fmtNum(ms.length, 2)} m · α = {fmtNum(ms.angleDeg, 1)}° · cos ={' '}
                          {fmtNum(ms.cos, 3)} · sin = {fmtNum(ms.sin, 3)}
                        </span>
                      </div>
                      {open ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                    </button>
                    {open && (
                      <div className="space-y-2 border-t border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          對應整體自由度：<MathInline tex={`[${ms.dofMap.join(',\\; ')}]`} />
                        </div>
                        {ms.isRigid && (
                          <div className="rounded border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                            剛性桿（EI = ∞）：下表 [k_loc] 僅列軸向勁度項；零曲率剛體彎曲束制（θ = ψ）以精確 Lagrange 乘子聯立施加並回算最終桿端力 {'{f}'}。
                          </div>
                        )}
                        <div className="text-[11px] font-semibold">局部勁度矩陣 [k_loc]：</div>
                        <MathBlock tex={`[k_{\\text{loc}}]_{${ms.memberId}} = ${formatMatrixLatex(ms.kLocal, 1)}`} />
                        <div className="text-[11px] font-semibold">
                          局部固端力向量 {'{f_FEM}'} 與最終桿端力 {'{f}'}：
                        </div>
                        <MathBlock
                          tex={`\\{f_{\\text{FEM}}\\} = ${formatVectorLatex(ms.femLocal, 2)}^T,\\quad \\{f\\} = ${formatVectorLatex(ms.endForcesLocal, 2)}^T`}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </StepCard>

          <StepCard stepNum={3} title="整體縮減勁度方程式 [K_ff]{D_f} = {P_f}">
            <p>
              組裝所有桿件之 <MathInline tex="[k_{\text{glob}}]" /> 並扣除束制行與列，得{' '}
              <strong className="font-mono">
                {dsm.Kff.length}×{dsm.Kff.length}
              </strong>{' '}
              整體勁度矩陣；等值節點力為 <MathInline tex="\{P_f\} = \{P_{\text{nodal}}\} - \{F_{\text{FEM,glob}}\}" />：
            </p>
            {dsm.Kff.length <= 12 ? (
              <>
                <MathBlock tex={`[K_{ff}] = ${formatMatrixLatex(dsm.Kff, 1)}`} />
                <MathBlock
                  tex={`\\{P_f\\} = ${formatVectorLatex(dsm.Pf, 3)}, \\qquad \\{D_f\\} = [K_{ff}]^{-1}\\{P_f\\} = ${formatVectorLatex(dsm.Df, 6)}`}
                />
              </>
            ) : (
              <p className="text-slate-500">
                自由度數達 {dsm.Kff.length}，為維持版面可讀性僅列出解得之變位向量表格如下：
              </p>
            )}
          </StepCard>

          <StepCard stepNum={4} title="解得自由度位移向量 {D_f} 與桿端力回算">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2 font-medium">自由度</th>
                      <th className="px-3 py-2 text-right font-medium">等值力 P_f</th>
                      <th className="px-3 py-2 text-right font-medium">實數變位 (mm / rad)</th>
                      <th className="px-3 py-2 text-right font-medium">EI₀·D_f</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {dsm.freeDofLabels.map((lbl, idx) => {
                      const isRot = lbl.includes('\\theta');
                      const val = dsm.Df[idx];
                      return (
                        <tr key={lbl}>
                          <td className="px-3 py-1.5">
                            <MathInline tex={lbl} />
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                            {fmtNum(dsm.Pf[idx], 3)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400 whitespace-nowrap">
                            {isRot
                              ? `${fmtNum(val, 6)} rad`
                              : `${fmtNum(val * 1000, 3)} mm`}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {fmtNum(val * result.model.baseEI, 3)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2 font-medium">桿件</th>
                      <th className="px-3 py-2 text-right font-medium">Mᵢⱼ (CW+, {mUnit})</th>
                      <th className="px-3 py-2 text-right font-medium">Mⱼᵢ (CW+, {mUnit})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {result.members.map((m) => (
                      <tr key={m.memberId}>
                        <td className="px-3 py-1.5 font-mono font-bold">{m.memberId}</td>
                        <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                          {fmtNum(cleanZero(-m.endForcesLocal[2], 1e-6), 3)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                          {fmtNum(cleanZero(-m.endForcesLocal[5], 1e-6), 3)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </StepCard>
        </div>
      )}

      {/* ================= 4. 諧合變位法 ================= */}
      {effectiveScope !== 'superpose' && method === 'consistent_deformation' && (
        <div className="space-y-4">
          {renderRedundantSelector()}
          {fe.warning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{fe.warning}</span>
            </div>
          )}

          {fe.applicable && (
            <>
              <StepCard stepNum={1} title="靜不定度判別與靜定基本結構選取">
                {result.staticCheck.axialIndeterminacy > 0 ? (
                  <>
                    <MathBlock
                      tex={`r_{\\text{總}} = R + 3m - 3j - c = ${result.staticCheck.reactionCount} + 3(${result.staticCheck.memberCount}) - 3(${result.staticCheck.nodeCount}) - ${result.staticCheck.internalHingeEquations} = ${result.staticCheck.totalStaticIndeterminacy}`}
                    />
                    <MathBlock
                      tex={`r_{\\text{彎曲（不計軸向）}} = r_{\\text{總}} - r_{\\text{軸向}} = ${result.staticCheck.totalStaticIndeterminacy} - ${result.staticCheck.axialIndeterminacy} = ${fe.indeterminacy}`}
                    />
                  </>
                ) : (
                  <MathBlock
                    tex={`r = R + 3m - 3j - c = ${result.staticCheck.reactionCount} + 3(${result.staticCheck.memberCount}) - 3(${result.staticCheck.nodeCount}) - ${result.staticCheck.internalHingeEquations} = ${fe.indeterminacy}`}
                  />
                )}
                <p>{fe.primaryStructureNote}</p>
                {fe.axialRedundantNotes.length > 0 && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      不計軸向變形時先解除之純軸向多餘束制（不產生彎矩，不納入柔度矩陣 [δ]）：
                    </div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {fe.axialRedundantNotes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {fe.redundants.length > 0 && (
                  <ul className="space-y-1 rounded-lg bg-slate-50 p-3 dark:bg-slate-950/50">
                    {fe.redundants.map((red) => (
                      <li key={red.symbol}>
                        <MathInline tex={`${red.symbol} = ${red.label}`} />：{red.description}
                      </li>
                    ))}
                  </ul>
                )}
              </StepCard>

              <StepCard stepNum={2} title="靜定基本結構彎矩函數 M₀(x) 與單位贅力彎矩 mᵢ(x)">
                <p>
                  沿各桿件起點至終點座標 <MathInline tex="x \in [0, L]" /> 建立解析分段彎矩多項式（使局部底緣受拉為正）：
                </p>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <ForceEnergyStepDiagramSvg
                    result={result}
                    title="圖 2.0：基本靜定結構（外載重作用）— M₀(x) 解析圖"
                    subtitle="解除全部贅力"
                    polysByMember={Object.fromEntries(
                      fe.memberFunctions.map((mf) => [mf.memberId, mf.m0Poly])
                    )}
                    accentColor="#0284C7"
                    redundants={fe.redundants}
                  />
                  {fe.redundants.map((red, idx) => (
                    <ForceEnergyStepDiagramSvg
                      key={red.symbol}
                      result={result}
                      title={`圖 2.${idx + 1}：取第 ${idx + 1} 個贅力（${red.symbol} = 1）— m${idx + 1}(x) 解析圖`}
                      subtitle={red.description}
                      polysByMember={Object.fromEntries(
                        fe.memberFunctions.map((mf) => [mf.memberId, mf.miPolys[idx] ?? []])
                      )}
                      accentColor="#C026D3"
                      redundants={fe.redundants}
                      activeRedundant={red}
                    />
                  ))}
                </div>
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件 (L, I)</th>
                        <th className="px-3 py-2 font-medium">M₀(x)</th>
                        {fe.redundants.map((red) => (
                          <th key={red.symbol} className="px-3 py-2 font-medium">
                            <MathInline tex={`m_{${red.index + 1}}(x)`} />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {fe.memberFunctions.map((mf) => (
                        <tr key={mf.memberId}>
                          <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">
                            {mf.memberId} ({fmtNum(mf.length, 1)}m,{' '}
                            {mf.isAxial
                              ? `軸力桿 ${fmtNum(mf.aRel ?? 1, 2)}A`
                              : mf.isRigid
                                ? 'EI=∞ 剛性'
                                : `${fmtNum(mf.iRel, 2)}I`}
                            )
                          </td>
                          <td className="px-3 py-2">
                            <MathInline tex={mf.m0Latex} />
                          </td>
                          {mf.miLatex.map((tex, idx) => (
                            <td key={idx} className="px-3 py-2">
                              <MathInline tex={tex} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </StepCard>

              {!fe.isStaticallyDeterminate && (
                <>
                  <StepCard stepNum={3} title="解析積分計算基本結構變位 Δᵢ₀ 與柔度係數 δᵢⱼ">
                    <MathBlock
                      tex={
                        result.members.some((m) => m.isAxial) ||
                        result.nodes.some((n) => n.springKx > 0 || n.springKy > 0 || n.springKtheta > 0)
                          ? '\\Delta_{i0} = \\sum \\int_0^L \\frac{m_i M_0}{EI}\\,dx + \\sum \\frac{n_i N_0 L}{EA} + \\sum \\frac{R_{s,i} R_{s,0}}{k_s},\\qquad \\delta_{ij} = \\sum \\int_0^L \\frac{m_i m_j}{EI}\\,dx + \\sum \\frac{n_i n_j L}{EA} + \\sum \\frac{R_{s,i} R_{s,j}}{k_s}'
                          : '\\Delta_{i0} = \\sum \\int_0^L \\frac{m_i(x)\\,M_0(x)}{EI}\\,dx,\\qquad \\delta_{ij} = \\sum \\int_0^L \\frac{m_i(x)\\,m_j(x)}{EI}\\,dx'
                      }
                    />
                    <div className="space-y-3">
                      {fe.redundants.map((red, i) => (
                        <div
                          key={red.symbol}
                          className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/40"
                        >
                          <div className="font-semibold text-slate-900 dark:text-white">
                            <MathInline
                              tex={`\\Delta_{${i + 1}0} = \\frac{1}{EI_0}\\left(${fe.delta0Details[i]
                                .map((d) => `${fmtNum(d.integralEI, 3)}`)
                                .join(' + ')}\\right) = \\frac{${fmtNum(fe.delta0VectorEI[i], 3)}}{EI_0}`}
                            />
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                            {fe.delta0Details[i].map((d) => (
                              <span key={d.memberId} className="font-mono">
                                桿 {d.memberId}：
                                {d.isRigid
                                  ? '0 (EI=∞)'
                                  : d.isAxial
                                    ? `${fmtNum(d.integralEI, 3)}/EI₀ (軸向 NL/EA)`
                                    : `${fmtNum(d.integralEI, 3)}/EI₀`}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>

                    <MathBlock
                      tex={`EI_0\\,[\\delta] = ${formatMatrixLatex(fe.deltaMatrixEI, 3)}, \\qquad EI_0\\,\\{\\Delta_0\\} = ${formatVectorLatex(fe.delta0VectorEI, 3)}`}
                    />
                  </StepCard>

                  <StepCard stepNum={4} title="建立諧合變位方程式並求解贅力 Xᵢ">
                    <MathBlock tex="[\delta]\{X\} + \{\Delta_0\} = \{0\} \;\Rightarrow\; \{X\} = -[\delta]^{-1}\{\Delta_0\}" />
                    <div className="grid grid-cols-1 gap-2 rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 sm:grid-cols-2 dark:border-sky-800/60 dark:bg-sky-950/30">
                      {fe.redundants.map((red) => (
                        <div key={red.symbol} className="font-mono text-xs font-bold text-blue-900 dark:text-sky-200">
                          <MathInline
                            tex={`${red.symbol} = ${red.label} = ${fmtNum(red.solvedValue, 3)}\\;\\text{${red.unit}}`}
                          />
                        </div>
                      ))}
                    </div>
                  </StepCard>
                </>
              )}

              <StepCard stepNum={fe.isStaticallyDeterminate ? 3 : 5} title="疊加求得最終彎矩函數 M(x) 與桿端彎矩">
                <MathBlock tex="M(x) = M_0(x) + \sum_{i=1}^{r} X_i\,m_i(x)" />
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件</th>
                        <th className="px-3 py-2 font-medium">最終彎矩函數 M(x)</th>
                        <th className="px-3 py-2 text-right font-medium">Mᵢⱼ ({mUnit})</th>
                        <th className="px-3 py-2 text-right font-medium">Mⱼᵢ ({mUnit})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {fe.memberFunctions.map((mf) => {
                        const ends = fe.endMoments[mf.memberId];
                        return (
                          <tr key={mf.memberId}>
                            <td className="px-3 py-2 font-mono font-bold">{mf.memberId}</td>
                            <td className="px-3 py-2">
                              <MathInline tex={mf.finalMLatex} />
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                              {fmtNum(ends?.mij ?? 0, 3)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                              {fmtNum(ends?.mji ?? 0, 3)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </StepCard>

              <StepCard
                stepNum={fe.isStaticallyDeterminate ? 4 : 6}
                title="各節點位移與轉角彙總（點擊右側按鈕可檢視單位力法逐桿積分推導）"
              >
                <p>
                  求得最終彎矩函數 <MathInline tex="M(x)" /> 後，任一節點之水平位移、垂直位移或轉角皆可由虛功積分{' '}
                  <MathInline tex="\Delta = \sum \int_0^L \frac{M(x)\,m(x)}{EI}\,dx" /> 求得：
                </p>
                <NodalDisplacementSummaryTable
                  nodeIds={result.nodes.map((n) => n.nodeId)}
                  displacements={Object.fromEntries(
                    result.nodes.map((n) => [n.nodeId, { ux: n.ux, uy: n.uy, theta: n.theta }])
                  )}
                  baseEI={result.model.baseEI}
                  inspectLabel="單位力法"
                  onInspectDof={(nodeId, dof) => {
                    onChangeDisplacementQuery({ nodeId, dof });
                    setMethod('unit_load');
                  }}
                />
              </StepCard>
            </>
          )}
        </div>
      )}

      {/* ================= 5. 最小功法 ================= */}
      {effectiveScope !== 'superpose' && method === 'least_work' && (
        <div className="space-y-4">
          {renderRedundantSelector()}
          {fe.warning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{fe.warning}</span>
            </div>
          )}

          {fe.applicable && (
            <>
              <StepCard stepNum={1} title="總彎曲應變能 U 與最小功定理原理">
                <p>
                  依據最小功定理（卡氏第二定理於不動支承贅力之特例），靜不定結構之真實贅力{' '}
                  <MathInline tex="X_1, \dots, X_r" /> 使系統總應變能 <MathInline tex="U" /> 達極小值：
                </p>
                <MathBlock
                  tex={
                    result.members.some((m) => m.isAxial)
                      ? 'U = \\sum \\int_0^L \\frac{[M(x)]^2}{2EI}\\,dx + \\sum \\frac{N^2 L}{2EA}, \\qquad \\frac{\\partial U}{\\partial X_i} = 0'
                      : 'U = \\sum_{\\text{all members}} \\int_0^L \\frac{\\left[M(x)\\right]^2}{2EI}\\,dx, \\qquad \\frac{\\partial U}{\\partial X_i} = \\sum \\int_0^L \\frac{M(x)}{EI}\\,\\frac{\\partial M(x)}{\\partial X_i}\\,dx = 0'
                  }
                />
                <p>{fe.primaryStructureNote}</p>
                {fe.axialRedundantNotes.length > 0 && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    註：不計軸向變形下，純軸向多餘束制（{fe.axialRedundantNotes.join('；')}）不貢獻彎曲應變能，已於基本結構中先行解除。
                  </p>
                )}
              </StepCard>

              <StepCard stepNum={2} title="各桿件符號彎矩／軸力函數與偏導數 ∂/∂Xᵢ">
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <ForceEnergyStepDiagramSvg
                    result={result}
                    title="圖 2.0：基本靜定結構（外載重作用）— M₀(x) 解析圖"
                    subtitle="解除全部贅力"
                    polysByMember={Object.fromEntries(
                      fe.memberFunctions.map((mf) => [mf.memberId, mf.m0Poly])
                    )}
                    accentColor="#0284C7"
                    redundants={fe.redundants}
                  />
                  {fe.redundants.map((red, idx) => (
                    <ForceEnergyStepDiagramSvg
                      key={red.symbol}
                      result={result}
                      title={`圖 2.${idx + 1}：取第 ${idx + 1} 個贅力（${red.symbol} = 1）— ∂M/∂${red.symbol} 解析圖`}
                      subtitle={red.description}
                      polysByMember={Object.fromEntries(
                        fe.memberFunctions.map((mf) => [mf.memberId, mf.miPolys[idx] ?? []])
                      )}
                      accentColor="#C026D3"
                      redundants={fe.redundants}
                      activeRedundant={red}
                    />
                  ))}
                </div>
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件</th>
                        <th className="px-3 py-2 font-medium">總內力表示式 M(x) / N</th>
                        {fe.redundants.map((red) => (
                          <th key={red.symbol} className="px-3 py-2 font-medium">
                            <MathInline tex={`\\frac{\\partial}{\\partial ${red.symbol}}`} />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {fe.memberFunctions.map((mf) => (
                        <tr key={mf.memberId}>
                          <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">
                            {mf.memberId} (
                            {mf.isAxial
                              ? `軸力桿 ${fmtNum(mf.aRel ?? 1, 2)}A`
                              : mf.isRigid
                                ? 'EI=∞ 剛性'
                                : `${fmtNum(mf.iRel, 2)}I`}
                            )
                          </td>
                          <td className="px-3 py-2">
                            <MathInline tex={mf.symbolicTotalMLatex} />
                          </td>
                          {mf.miLatex.map((tex, idx) => (
                            <td key={idx} className="px-3 py-2">
                              <MathInline tex={tex} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </StepCard>

              {!fe.isStaticallyDeterminate && (
                <StepCard stepNum={3} title="展開 ∂U/∂Xᵢ = 0 積分方程式並求解贅力">
                  <div className="space-y-2">
                    {fe.redundants.map((red, i) => {
                      const terms = fe.redundants
                        .map((rk, j) => `${fmtSigned(fe.deltaMatrixEI[i][j], 3)}\\,${rk.symbol}`)
                        .join(' ');
                      return (
                        <MathBlock
                          key={red.symbol}
                          tex={`EI_0\\frac{\\partial U}{\\partial ${red.symbol}} = ${fmtNum(fe.delta0VectorEI[i], 3)} ${terms} = 0`}
                        />
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-1 gap-2 rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 sm:grid-cols-2 dark:border-sky-800/60 dark:bg-sky-950/30">
                    {fe.redundants.map((red) => (
                      <div key={red.symbol} className="font-mono text-xs font-bold text-blue-900 dark:text-sky-200">
                        <MathInline
                          tex={`${red.symbol} = ${red.label} = ${fmtNum(red.solvedValue, 3)}\\;\\text{${red.unit}}`}
                        />
                      </div>
                    ))}
                  </div>
                </StepCard>
              )}

              <StepCard stepNum={fe.isStaticallyDeterminate ? 3 : 4} title="系統最小總應變能 U 與最終桿端彎矩">
                <MathBlock
                  tex={
                    result.members.some((m) => m.isAxial) ||
                    result.nodes.some((n) => n.springKx > 0 || n.springKy > 0 || n.springKtheta > 0)
                      ? `U_{\\min} = \\sum \\int_0^L \\frac{M(x)^2}{2EI}\\,dx + \\sum \\frac{N^2 L}{2EA} + \\sum \\frac{R_s^2}{2k_s} = \\frac{${fmtNum(fe.strainEnergyEI, 3)}}{EI_0} = ${fmtNum(fe.strainEnergyActual, 5)}\\;\\text{${mUnit}}`
                      : `U_{\\min} = \\sum \\int_0^L \\frac{M(x)^2}{2EI}\\,dx = \\frac{${fmtNum(fe.strainEnergyEI, 3)}}{EI_0} = ${fmtNum(fe.strainEnergyActual, 5)}\\;\\text{${mUnit}}`
                  }
                />
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件</th>
                        <th className="px-3 py-2 text-right font-medium">Mᵢⱼ ({mUnit})</th>
                        <th className="px-3 py-2 text-right font-medium">Mⱼᵢ ({mUnit})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {fe.memberFunctions.map((mf) => {
                        const ends = fe.endMoments[mf.memberId];
                        return (
                          <tr key={mf.memberId}>
                            <td className="px-3 py-2 font-mono font-bold">{mf.memberId}</td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                              {fmtNum(ends?.mij ?? 0, 3)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                              {fmtNum(ends?.mji ?? 0, 3)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </StepCard>

              <StepCard
                stepNum={fe.isStaticallyDeterminate ? 4 : 5}
                title="各節點位移與轉角彙總（點擊右側按鈕可切換卡氏第二定理推導）"
              >
                <p>
                  依據卡氏第二定理，於欲求變位處施加虛擬廣義力 <MathInline tex="Q" /> 並對應變能偏微{' '}
                  <MathInline tex="\Delta_q = \left.\frac{\partial U}{\partial Q}\right|_{Q=0}" /> 即可得下表各節點位移與轉角：
                </p>
                <NodalDisplacementSummaryTable
                  nodeIds={result.nodes.map((n) => n.nodeId)}
                  displacements={Object.fromEntries(
                    result.nodes.map((n) => [n.nodeId, { ux: n.ux, uy: n.uy, theta: n.theta }])
                  )}
                  baseEI={result.model.baseEI}
                  inspectLabel="卡氏第二定理"
                  onInspectDof={(nodeId, dof) => {
                    onChangeDisplacementQuery({ nodeId, dof });
                    setMethod('castigliano');
                  }}
                />
              </StepCard>
            </>
          )}
        </div>
      )}

      {/* ================= 6. 單位力法（虛功法） ================= */}
      {effectiveScope !== 'superpose' && method === 'unit_load' && (
        <div className="space-y-4">
          {renderQuerySelector()}
          {fe.warning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{fe.warning}</span>
            </div>
          )}

          {fe.applicable && (
            <>
              <StepCard stepNum={1} title="建立實功系統與單位虛力系統">
                <p>
                  求解目標：<MathInline tex={fe.query.dofLabel} />。
                </p>
                <p>
                  虛功系統：<MathInline tex={fe.query.unitLoadLabel} />。
                  {!fe.isStaticallyDeterminate && (
                    <span>
                      {' '}
                      （依據靜不定結構位移計算之<strong>降階定理</strong>，實功系統取真實最終內力，單位虛力系統可直接施加於任一穩定之靜定基本結構上計算，積分結果完全精確！）
                    </span>
                  )}
                </p>
                <MathBlock
                  tex={
                    result.members.some((m) => m.isAxial)
                      ? '1 \\cdot \\Delta = \\sum \\int_0^L \\frac{M(x)\\,m(x)}{EI}\\,dx + \\sum \\frac{N\\,n\\,L}{EA}'
                      : '1 \\cdot \\Delta = \\sum_{\\text{all members}} \\int_0^L \\frac{M(x)\\,m(x)}{EI}\\,dx'
                  }
                />
              </StepCard>

              <StepCard stepNum={2} title="各桿件彎矩／軸力函數與逐桿積分表">
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <ForceEnergyStepDiagramSvg
                    result={result}
                    title="圖 2.1：實功系統 — 最終內力 M(x) 解析圖"
                    subtitle="真實外載重作用"
                    polysByMember={Object.fromEntries(
                      fe.memberFunctions.map((mf) => [mf.memberId, mf.finalMPoly])
                    )}
                    accentColor="#0284C7"
                  />
                  <ForceEnergyStepDiagramSvg
                    result={result}
                    title={`圖 2.2：單位虛力系統（${fe.query.unitLoadLabel}）— m̄(x) 解析圖`}
                    subtitle={`目標：節點 ${fe.query.nodeId}`}
                    polysByMember={Object.fromEntries(
                      fe.memberFunctions.map((mf) => [mf.memberId, mf.mQueryPoly])
                    )}
                    accentColor="#7C3AED"
                    redundants={fe.redundants}
                    queryTarget={{
                      nodeId: fe.query.nodeId,
                      dof: fe.query.dof,
                      label: '1',
                    }}
                  />
                </div>
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件 (L, I / A)</th>
                        <th className="px-3 py-2 font-medium">實功內力 M(x) / N</th>
                        <th className="px-3 py-2 font-medium">單位虛力 m(x) / n</th>
                        <th className="px-3 py-2 text-right font-medium">
                          逐桿虛功貢獻 (×EI₀)
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {fe.query.memberDetails.map((d) => (
                        <tr key={d.memberId}>
                          <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">
                            {d.memberId} ({fmtNum(d.length, 1)}m,{' '}
                            {d.isAxial
                              ? `軸力桿 ${fmtNum(d.aRel ?? 1, 2)}A`
                              : d.isRigid
                                ? 'EI=∞ 剛性'
                                : `${fmtNum(d.iRel, 2)}I`}
                            )
                          </td>
                          <td className="px-3 py-2">
                            <MathInline tex={d.mAPolyLatex} />
                          </td>
                          <td className="px-3 py-2">
                            <MathInline tex={d.mBPolyLatex} />
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                            {d.isRigid
                              ? '0（EI=∞）'
                              : d.isAxial
                                ? `${fmtNum(d.integralEI, 3)} / EI₀ (NL/EA)`
                                : `${fmtNum(d.integralEI, 3)} / EI₀`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </StepCard>

              <StepCard stepNum={3} title="加總求得指定節點位移／轉角">
                <MathBlock
                  tex={`\\Delta = \\frac{1}{EI_0}\\left(${fe.query.memberDetails
                    .map((d) => fmtNum(d.integralEI, 3))
                    .join(' + ')}\\right) = \\frac{${fmtNum(fe.query.valueEI, 3)}}{EI_0} = ${fmtNum(fe.query.valueActual, 6)}\\;\\text{${fe.query.resultUnit}}`}
                />
                {fe.query.resultUnit === 'm' && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 font-mono text-xs font-bold text-blue-900 dark:border-sky-800/60 dark:bg-sky-950/30 dark:text-sky-200">
                    實數位移 = {fmtNum(fe.query.valueActual * 1000, 4)} mm（矩陣法檢核：
                    {fmtNum(fe.query.dsmCheckActual * 1000, 4)} mm）
                  </div>
                )}
                {fe.query.resultUnit === 'rad' && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 font-mono text-xs font-bold text-blue-900 dark:border-sky-800/60 dark:bg-sky-950/30 dark:text-sky-200">
                    實數轉角 = {fmtNum(fe.query.valueActual, 6)} rad（
                    {fmtNum((fe.query.valueActual * 180) / Math.PI, 4)}°，矩陣法檢核：
                    {fmtNum(fe.query.dsmCheckActual, 6)} rad）
                  </div>
                )}
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    全結構節點位移與轉角速查（點擊右側 uₓ / uᵧ / θ 即時切換目標並重新執行單位力積分）：
                  </div>
                  <NodalDisplacementSummaryTable
                    nodeIds={result.nodes.map((n) => n.nodeId)}
                    displacements={Object.fromEntries(
                      result.nodes.map((n) => [n.nodeId, { ux: n.ux, uy: n.uy, theta: n.theta }])
                    )}
                    baseEI={result.model.baseEI}
                    inspectLabel="單位力法"
                    onInspectDof={(nodeId, dof) => onChangeDisplacementQuery({ nodeId, dof })}
                  />
                </div>
              </StepCard>
            </>
          )}
        </div>
      )}

      {/* ================= 7. 卡氏第二定理 ================= */}
      {effectiveScope !== 'superpose' && method === 'castigliano' && (
        <div className="space-y-4">
          {renderQuerySelector()}
          {fe.warning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{fe.warning}</span>
            </div>
          )}

          {fe.applicable && (
            <>
              <StepCard stepNum={1} title="引入虛擬廣義力 Q 與卡氏第二定理推導">
                <p>
                  為求解 <MathInline tex={fe.query.dofLabel} />，於該自由度引入廣義力{' '}
                  <MathInline tex="Q" />，由卡氏第二定理，應變能對廣義力 <MathInline tex="Q" /> 之偏導數即為該方向位移：
                </p>
                <MathBlock
                  tex={
                    result.members.some((m) => m.isAxial)
                      ? '\\Delta_q = \\left.\\frac{\\partial U}{\\partial Q}\\right|_{Q=0} = \\sum \\int_0^L \\frac{M(x)}{EI}\\frac{\\partial M}{\\partial Q}\\,dx + \\sum \\frac{N L}{EA}\\frac{\\partial N}{\\partial Q}'
                      : 'U(Q) = \\sum \\int_0^L \\frac{\\left[M(x, Q)\\right]^2}{2EI}\\,dx \\;\\Rightarrow\\; \\Delta_q = \\left.\\frac{\\partial U}{\\partial Q}\\right|_{Q=0} = \\sum \\int_0^L \\frac{M(x)}{EI}\\left(\\frac{\\partial M}{\\partial Q}\\right)dx'
                  }
                />
                {!fe.isStaticallyDeterminate && (
                  <p className="text-slate-600 dark:text-slate-400">
                    （因靜不定贅力已滿足 <MathInline tex="\frac{\partial U}{\partial X_i} = 0" />，故對 <MathInline tex="Q" /> 偏微時僅須保留靜定基本結構上之顯性偏導數，鏈鎖律中 <MathInline tex="\frac{\partial U}{\partial X_i}\frac{\partial X_i}{\partial Q} = 0" /> 自動消去！）
                  </p>
                )}
              </StepCard>

              <StepCard stepNum={2} title="各桿件內力、偏導數 ∂/∂Q 與分段積分計算">
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <ForceEnergyStepDiagramSvg
                    result={result}
                    title="圖 2.1：實際載重系統（令 Q = 0）— M(x) 解析圖"
                    subtitle="真實內力分佈"
                    polysByMember={Object.fromEntries(
                      fe.memberFunctions.map((mf) => [mf.memberId, mf.finalMPoly])
                    )}
                    accentColor="#0284C7"
                  />
                  <ForceEnergyStepDiagramSvg
                    result={result}
                    title={`圖 2.2：虛擬廣義力系統（Q = 1）— ∂M/∂Q 解析圖`}
                    subtitle={`目標：節點 ${fe.query.nodeId} (${fe.query.dofLabel})`}
                    polysByMember={Object.fromEntries(
                      fe.memberFunctions.map((mf) => [mf.memberId, mf.mQueryPoly])
                    )}
                    accentColor="#7C3AED"
                    redundants={fe.redundants}
                    queryTarget={{
                      nodeId: fe.query.nodeId,
                      dof: fe.query.dof,
                      label: 'Q=1',
                    }}
                  />
                </div>
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">桿件</th>
                        <th className="px-3 py-2 font-medium">內力 M(x) / N（令 Q = 0）</th>
                        <th className="px-3 py-2 font-medium">偏導數 ∂M/∂Q 或 ∂N/∂Q</th>
                        <th className="px-3 py-2 text-right font-medium">
                          逐桿偏微積分 (×EI₀)
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {fe.query.memberDetails.map((d) => (
                        <tr key={d.memberId}>
                          <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">
                            {d.memberId} (
                            {d.isAxial
                              ? `軸力桿 ${fmtNum(d.aRel ?? 1, 2)}A`
                              : d.isRigid
                                ? 'EI=∞ 剛性'
                                : `${fmtNum(d.iRel, 2)}I`}
                            )
                          </td>
                          <td className="px-3 py-2">
                            <MathInline tex={d.mAPolyLatex} />
                          </td>
                          <td className="px-3 py-2">
                            <MathInline tex={d.mBPolyLatex} />
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                            {d.isRigid
                              ? '0（EI=∞）'
                              : d.isAxial
                                ? `${fmtNum(d.integralEI, 3)} / EI₀ (NL/EA)`
                                : `${fmtNum(d.integralEI, 3)} / EI₀`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </StepCard>

              <StepCard stepNum={3} title="卡氏第二定理位移結果與應變能彙總">
                <MathBlock
                  tex={`\\Delta_q = \\left.\\frac{\\partial U}{\\partial Q}\\right|_{Q=0} = \\frac{${fmtNum(fe.query.valueEI, 3)}}{EI_0} = ${fmtNum(fe.query.valueActual, 6)}\\;\\text{${fe.query.resultUnit}}`}
                />
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3 font-mono text-xs text-blue-950 dark:border-sky-800/60 dark:bg-sky-950/30 dark:text-sky-100">
                  <span className="font-bold">
                    {fe.query.resultUnit === 'm'
                      ? `計算位移 = ${fmtNum(fe.query.valueActual * 1000, 4)} mm`
                      : `計算轉角 = ${fmtNum(fe.query.valueActual, 6)} rad（${fmtNum((fe.query.valueActual * 180) / Math.PI, 4)}°）`}
                  </span>
                  <span>
                    系統總應變能 U = {fmtNum(fe.strainEnergyEI, 3)} / EI₀ ={' '}
                    {fmtNum(fe.strainEnergyActual, 5)} {mUnit}
                  </span>
                </div>
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    全結構節點位移與轉角速查（點擊右側 uₓ / uᵧ / θ 即時切換目標並重新執行偏微分積分）：
                  </div>
                  <NodalDisplacementSummaryTable
                    nodeIds={result.nodes.map((n) => n.nodeId)}
                    displacements={Object.fromEntries(
                      result.nodes.map((n) => [n.nodeId, { ux: n.ux, uy: n.uy, theta: n.theta }])
                    )}
                    baseEI={result.model.baseEI}
                    inspectLabel="卡氏第二定理"
                    onInspectDof={(nodeId, dof) => onChangeDisplacementQuery({ nodeId, dof })}
                  />
                </div>
              </StepCard>
            </>
          )}
        </div>
      )}
      </>
      )}

      {(method === 'truss_joints' || method === 'truss_sections' || method === 'truss_loop') && (
        <TrussSolutionsSection result={result} method={method} />
      )}

      {effectiveScope !== 'superpose' && method === 'truss_castigliano' && (
        result.truss?.applicable ? (
          <TrussCastiglianoSection
            key={`truss-gc-${configLoadToken}`}
            result={fullResult}
            initialConfig={castiglianoConfig}
            onConfigChange={onChangeCastiglianoConfig}
          />
        ) : (
          <FrameCastiglianoSection
            key={`frame-gc-${configLoadToken}`}
            result={result}
            initialConfig={castiglianoConfig}
            onConfigChange={onChangeCastiglianoConfig}
            renderRedundantSelector={renderRedundantSelector}
            renderStepDiagram={(props) => (
              <ForceEnergyStepDiagramSvg result={result} {...props} />
            )}
          />
        )
      )}
    </div>
  );
};
