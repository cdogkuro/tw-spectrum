import React, { useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import type { FrameAnalysisResult, SupportType } from '../types/frame';
import { getSupportRestraints } from '../engine/femEngine';
import { cleanZero, fmtNum, formatMatrixLatex, formatVectorLatex } from '../engine/matrixMath';
import { getLoadDisplayLabel } from '../engine/symbolicLoad';
import { MathBlock, MathInline } from './MathFormula';

function resolveTrussPrimarySupport(
  origSupport: SupportType,
  releasedKinds?: Set<'support_rx' | 'support_ry'>
): { support: SupportType; transformed: boolean } {
  if (!releasedKinds || releasedKinds.size === 0) {
    return { support: origSupport, transformed: false };
  }
  const [origRx, origRy] = getSupportRestraints(origSupport);
  const keepRx = origRx && !releasedKinds.has('support_rx');
  const keepRy = origRy && !releasedKinds.has('support_ry');
  const next: SupportType =
    keepRx && keepRy ? 'pin' : keepRx ? 'roller_y' : keepRy ? 'roller_x' : 'free';
  return { support: next, transformed: next !== origSupport };
}

const TrussStepSupportGlyph: React.FC<{
  support: SupportType;
  cx: number;
  cy: number;
  cxAvg: number;
  transformed?: boolean;
}> = ({ support, cx, cy, cxAvg, transformed }) => {
  if (support === 'free') return null;
  const stroke = transformed ? '#0369A1' : '#334155';
  const fill = transformed ? '#E0F2FE' : '#E2E8F0';
  if (support === 'pin' || support === 'fixed' || support === 'fixed_y') {
    const ty = cy + 3;
    const by = cy + 13;
    return (
      <g>
        <polygon points={`${cx},${ty} ${cx - 7.5},${by} ${cx + 7.5},${by}`} fill={fill} stroke={stroke} strokeWidth={1.25} />
        <line x1={cx - 10} y1={by} x2={cx + 10} y2={by} stroke={stroke} strokeWidth={1.4} />
        {[-7, -2.5, 2, 6.5].map((dx) => (
          <line key={dx} x1={cx + dx} y1={by} x2={cx + dx - 2.6} y2={by + 3.5} stroke={stroke} strokeWidth={1.0} />
        ))}
      </g>
    );
  }
  if (support === 'roller_x' || support === 'guided_x') {
    const ty = cy + 3;
    const by = cy + 11.5;
    const ry = by + 2.4;
    const gy = by + 5;
    return (
      <g>
        <polygon points={`${cx},${ty} ${cx - 7},${by} ${cx + 7},${by}`} fill={fill} stroke={stroke} strokeWidth={1.25} />
        <circle cx={cx - 4} cy={ry} r={2.1} fill="#FFFFFF" stroke={stroke} strokeWidth={1.15} />
        <circle cx={cx + 4} cy={ry} r={2.1} fill="#FFFFFF" stroke={stroke} strokeWidth={1.15} />
        <line x1={cx - 10} y1={gy} x2={cx + 10} y2={gy} stroke={stroke} strokeWidth={1.4} />
      </g>
    );
  }
  const dir = cx >= cxAvg ? 1 : -1;
  const tx = cx + dir * 3;
  const bx = cx + dir * 11.5;
  const rx = bx + dir * 2.4;
  const gx = bx + dir * 5;
  return (
    <g>
      <polygon points={`${tx},${cy} ${bx},${cy - 7} ${bx},${cy + 7}`} fill={fill} stroke={stroke} strokeWidth={1.25} />
      <circle cx={rx} cy={cy - 4} r={2.1} fill="#FFFFFF" stroke={stroke} strokeWidth={1.15} />
      <circle cx={rx} cy={cy + 4} r={2.1} fill="#FFFFFF" stroke={stroke} strokeWidth={1.15} />
      <line x1={gx} y1={cy - 10} x2={gx} y2={cy + 10} stroke={stroke} strokeWidth={1.4} />
    </g>
  );
};

interface TrussSolutionsSectionProps {
  result: FrameAnalysisResult;
  method: 'truss_joints' | 'truss_sections' | 'truss_loop';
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

const StateBadge: React.FC<{ state: 'T' | 'C' | '0' }> = ({ state }) => {
  if (state === 'T') {
    return (
      <span className="inline-flex rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800 dark:bg-sky-900/50 dark:text-sky-300">
        拉力 (T)
      </span>
    );
  }
  if (state === 'C') {
    return (
      <span className="inline-flex rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800 dark:bg-rose-900/50 dark:text-rose-300">
        壓力 (C)
      </span>
    );
  }
  return (
    <span className="inline-flex rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
      零力桿 (0)
    </span>
  );
};

/** Compact schematic SVG for highlighting a Section Cut or a Closed Loop */
const TrussHighlightSvg: React.FC<{
  result: FrameAnalysisResult;
  highlightMemberIds: Set<string>;
  fbdNodeIds?: Set<string>;
  cutX?: number;
  cutPath?: Array<{ x: number; y: number }>;
  momentCenters?: Array<{ x: number; y: number; label: string }>;
  highlightColor?: string;
}> = ({
  result,
  highlightMemberIds,
  fbdNodeIds,
  cutX,
  cutPath,
  momentCenters,
  highlightColor = '#D97706',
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

  const W = 460;
  const H = 198;
  const padX = 56;
  const padTop = 38;
  const padBot = 46;
  const scale = Math.min((W - 2 * padX) / spanX, (H - padTop - padBot) / spanY);
  const offX = (W - spanX * scale) / 2;
  const offY = padTop + (H - padTop - padBot - spanY * scale) / 2;
  const toX = (x: number) => offX + (x - minX) * scale;
  const toY = (y: number) => offY + (maxY - y) * scale;
  const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
  const cxAvg = toX(xs.reduce((a, b) => a + b, 0) / nodes.length);
  const cyAvg = toY(ys.reduce((a, b) => a + b, 0) / nodes.length);
  const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-700 dark:bg-slate-950/60">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[184px] w-full">
        <defs>
          <marker
            id="truss-hl-load-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#D97706" />
          </marker>
        </defs>
        {members.map((m) => {
          const n1 = nodeMap.get(m.startNodeId);
          const n2 = nodeMap.get(m.endNodeId);
          if (!n1 || !n2) return null;
          const isHl = highlightMemberIds.has(m.memberId);
          const inFbd = fbdNodeIds
            ? fbdNodeIds.has(m.startNodeId) && fbdNodeIds.has(m.endNodeId)
            : true;
          const x1 = toX(n1.x);
          const y1 = toY(n1.y);
          const x2 = toX(n2.x);
          const y2 = toY(n2.y);
          const mx = 0.5 * (x1 + x2);
          const my = 0.5 * (y1 + y2);
          return (
            <g key={m.memberId}>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={isHl ? highlightColor : 'currentColor'}
                strokeWidth={isHl ? 3.2 : 1.6}
                opacity={isHl ? 1 : inFbd ? 0.72 : 0.2}
                className={isHl ? undefined : 'text-slate-600 dark:text-slate-400'}
              />
              {isHl && (
                <text
                  x={mx}
                  y={my - 5}
                  textAnchor="middle"
                  fill={highlightColor}
                  fontSize={9.5}
                  fontWeight={800}
                  className="font-mono"
                >
                  {m.memberId}
                </text>
              )}
            </g>
          );
        })}

        {cutPath && cutPath.length >= 2 ? (
          <polyline
            points={cutPath.map((pt) => `${toX(pt.x).toFixed(1)},${toY(pt.y).toFixed(1)}`).join(' ')}
            fill="none"
            stroke="#DC2626"
            strokeWidth={2}
            strokeDasharray="6 4"
          />
        ) : (
          cutX !== undefined && (
            <line
              x1={toX(cutX)}
              y1={8}
              x2={toX(cutX)}
              y2={H - 8}
              stroke="#DC2626"
              strokeWidth={2}
              strokeDasharray="6 4"
            />
          )
        )}

        {/* External nodal loads (active FBD loads full opacity, outside FBD dimmed) */}
        {result.model.nodalLoads.map((nl, idx) => {
          const nd = nodeMap.get(nl.nodeId);
          if (!nd) return null;
          const cx = toX(nd.x);
          const cy = toY(nd.y);
          const inFbd = fbdNodeIds ? fbdNodeIds.has(nl.nodeId) : true;
          const parts: React.ReactNode[] = [];
          if (Math.abs(nl.fx) > 1e-5) {
            const onRight = cx >= cxAvg;
            const fxRight = nl.fx > 0;
            const arrowLen = 26;
            const x1 = onRight
              ? fxRight
                ? cx + 6
                : cx + arrowLen + 6
              : fxRight
                ? cx - arrowLen - 6
                : cx - 6;
            const x2 = onRight
              ? fxRight
                ? cx + arrowLen + 6
                : cx + 6
              : fxRight
                ? cx - 6
                : cx - arrowLen - 6;
            const lx = onRight ? cx + arrowLen + 9 : cx - arrowLen - 9;
            parts.push(
              <g key={`hl-fx-${idx}`} opacity={inFbd ? 1 : 0.22}>
                <line
                  x1={x1}
                  y1={cy}
                  x2={x2}
                  y2={cy}
                  stroke="#D97706"
                  strokeWidth={2}
                  markerEnd="url(#truss-hl-load-arrow)"
                />
                <text
                  x={Math.max(20, Math.min(W - 20, lx))}
                  y={cy - 4}
                  textAnchor={onRight ? 'start' : 'end'}
                  fontSize={8.5}
                  fontWeight={800}
                  fill="#B45309"
                  className="font-mono"
                >
                  {getLoadDisplayLabel(nl.fx, nl.fxExpr, fUnit, true)}
                </text>
              </g>
            );
          }
          if (Math.abs(nl.fy) > 1e-5) {
            const isTop = cy <= cyAvg;
            const fyDown = nl.fy < 0;
            const arrowLen = 24;
            let y1: number;
            let y2: number;
            if (isTop) {
              y1 = fyDown ? cy - arrowLen - 6 : cy - 6;
              y2 = fyDown ? cy - 6 : cy - arrowLen - 6;
            } else {
              y1 = fyDown ? cy + 6 : cy + arrowLen + 6;
              y2 = fyDown ? cy + arrowLen + 6 : cy + 6;
            }
            const ly = isTop ? Math.min(y1, y2) - 4 : Math.max(y1, y2) + 10;
            parts.push(
              <g key={`hl-fy-${idx}`} opacity={inFbd ? 1 : 0.22}>
                <line
                  x1={cx}
                  y1={y1}
                  x2={cx}
                  y2={y2}
                  stroke="#D97706"
                  strokeWidth={2}
                  markerEnd="url(#truss-hl-load-arrow)"
                />
                <text
                  x={Math.max(20, Math.min(W - 20, cx))}
                  y={Math.max(11, Math.min(H - 5, ly))}
                  textAnchor="middle"
                  fontSize={8.5}
                  fontWeight={800}
                  fill="#B45309"
                  className="font-mono"
                >
                  {getLoadDisplayLabel(nl.fy, nl.fyExpr, fUnit, true)}
                </text>
              </g>
            );
          }
          return parts;
        })}

        {nodes.map((n) => {
          const cx = toX(n.x);
          const cy = toY(n.y);
          const inFbd = fbdNodeIds ? fbdNodeIds.has(n.nodeId) : true;
          return (
            <g key={n.nodeId} opacity={inFbd ? 1 : 0.25}>
              <TrussStepSupportGlyph support={n.support} cx={cx} cy={cy} cxAvg={cxAvg} />
              <circle
                cx={cx}
                cy={cy}
                r={3.2}
                className="fill-white stroke-slate-700 dark:fill-slate-900 dark:stroke-slate-300"
                strokeWidth={1.4}
              />
              <text
                x={cx}
                y={cy - 6}
                textAnchor="middle"
                fontSize={9}
                fontWeight={700}
                className="fill-slate-700 font-mono dark:fill-slate-300"
              >
                {n.nodeId}
              </text>
            </g>
          );
        })}

        {momentCenters?.map((mc, idx) => {
          const cx = toX(mc.x);
          const cy = toY(mc.y);
          if (cx < 4 || cx > W - 4 || cy < 4 || cy > H - 4) return null;
          return (
            <g key={idx}>
              <circle
                cx={cx}
                cy={cy}
                r={6}
                fill="none"
                stroke="#7C3AED"
                strokeWidth={1.8}
                strokeDasharray="2 2"
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
};

/** Compact Free-Body Diagram (FBD) SVG for a single joint in Method of Joints */
const JointFbdSvg: React.FC<{
  step: FrameAnalysisResult['truss']['joints']['steps'][number];
  fUnit: string;
}> = ({ step, fUnit }) => {
  const W = 210;
  const H = 160;
  const cx = W / 2;
  const cy = H / 2;
  const barLen = 48;
  const extLen = 36;
  const uid = `jfbd-${step.step}-${step.nodeId}`;

  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-white/90 p-1.5 dark:border-slate-700 dark:bg-slate-900/70">
      <div className="mb-0.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
        節點 {step.nodeId} 自由體圖 (FBD)
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[148px] w-full max-w-[210px]">
        <defs>
          <marker id={`${uid}-unk`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#2563EB" />
          </marker>
          <marker id={`${uid}-ten`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#0284C7" />
          </marker>
          <marker id={`${uid}-cmp`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#E11D48" />
          </marker>
          <marker id={`${uid}-knw`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748B" />
          </marker>
          <marker id={`${uid}-ext`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#D97706" />
          </marker>
          <marker id={`${uid}-rxn`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669" />
          </marker>
        </defs>

        {/* Faint coordinate axes */}
        <line x1={12} y1={cy} x2={W - 12} y2={cy} stroke="#E2E8F0" strokeWidth={1} strokeDasharray="3 3" />
        <line x1={cx} y1={12} x2={cx} y2={H - 12} stroke="#E2E8F0" strokeWidth={1} strokeDasharray="3 3" />

        {/* Incident bars: tension leaves node (+), compression points into node (-), unknown assumes tension (leaves node) */}
        {step.bars.map((b) => {
          const ex = cx + b.ux * barLen;
          const ey = cy - b.uy * barLen;
          const lx = cx + b.ux * (barLen + 15);
          const ly = cy - b.uy * (barLen + 13);
          const isComp = b.known && b.force < -1e-5;
          const isTens = b.known && b.force > 1e-5;
          const color = !b.known ? '#2563EB' : isComp ? '#E11D48' : isTens ? '#0284C7' : '#64748B';
          const mk = !b.known ? 'unk' : isComp ? 'cmp' : isTens ? 'ten' : 'knw';
          const x1 = isComp ? ex : cx + b.ux * 5;
          const y1 = isComp ? ey : cy - b.uy * 5;
          const x2 = isComp ? cx + b.ux * 7 : ex;
          const y2 = isComp ? cy - b.uy * 7 : ey;
          return (
            <g key={b.memberId}>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={color}
                strokeWidth={b.known ? 2 : 2.4}
                markerEnd={`url(#${uid}-${mk})`}
              />
              <text
                x={Math.max(22, Math.min(W - 22, lx))}
                y={Math.max(12, Math.min(H - 6, ly + 3))}
                textAnchor="middle"
                fontSize={8.5}
                fontWeight={700}
                fill={color}
                className="font-mono"
              >
                {b.known ? `${b.memberId}:${b.force > 1e-5 ? '+' : ''}${fmtNum(b.force, 1)}` : `${b.memberId}(?)`}
              </text>
            </g>
          );
        })}

        {/* External loads Fx, Fy */}
        {Math.abs(step.externalFx) > 1e-5 && (() => {
          const s = step.externalFx > 0 ? 1 : -1;
          return (
            <g>
              <line x1={cx - s * extLen} y1={cy} x2={cx - s * 6} y2={cy} stroke="#D97706" strokeWidth={2.2} markerEnd={`url(#${uid}-ext)`} />
              <text x={cx - s * (extLen + 4)} y={cy - 6} textAnchor="middle" fontSize={8} fontWeight={800} fill="#B45309" className="font-mono">
                {fmtNum(Math.abs(step.externalFx), 1)}{fUnit}
              </text>
            </g>
          );
        })()}
        {Math.abs(step.externalFy) > 1e-5 && (() => {
          const s = step.externalFy > 0 ? 1 : -1;
          return (
            <g>
              <line x1={cx} y1={cy + s * extLen} x2={cx} y2={cy + s * 6} stroke="#D97706" strokeWidth={2.2} markerEnd={`url(#${uid}-ext)`} />
              <text x={cx + 18} y={cy + s * (extLen - 4)} textAnchor="start" fontSize={8} fontWeight={800} fill="#B45309" className="font-mono">
                {fmtNum(Math.abs(step.externalFy), 1)}{fUnit}
              </text>
            </g>
          );
        })()}

        {/* Support reactions Rx, Ry */}
        {Math.abs(step.reactionFx) > 1e-5 && (() => {
          const s = step.reactionFx > 0 ? 1 : -1;
          return (
            <g>
              <line x1={cx - s * extLen} y1={cy + 8} x2={cx - s * 6} y2={cy + 8} stroke="#059669" strokeWidth={2.2} markerEnd={`url(#${uid}-rxn)`} />
              <text x={cx - s * (extLen - 2)} y={cy + 19} textAnchor="middle" fontSize={8} fontWeight={800} fill="#047857" className="font-mono">
                Rx={fmtNum(step.reactionFx, 1)}
              </text>
            </g>
          );
        })()}
        {Math.abs(step.reactionFy) > 1e-5 && (() => {
          const s = step.reactionFy > 0 ? 1 : -1;
          return (
            <g>
              <line x1={cx} y1={cy + s * extLen} x2={cx} y2={cy + s * 6} stroke="#059669" strokeWidth={2.2} markerEnd={`url(#${uid}-rxn)`} />
              <text x={cx - 6} y={cy + s * (extLen - 2)} textAnchor="end" fontSize={8} fontWeight={800} fill="#047857" className="font-mono">
                Ry={fmtNum(step.reactionFy, 1)}
              </text>
            </g>
          );
        })()}

        {/* Center node */}
        <circle cx={cx} cy={cy} r={5} className="fill-white stroke-slate-800 dark:fill-slate-900 dark:stroke-slate-200" strokeWidth={1.8} />
        <text x={cx} y={cy + 2.8} textAnchor="middle" fontSize={7.5} fontWeight={800} className="fill-slate-900 font-mono dark:fill-white">
          {step.nodeId}
        </text>
      </svg>
    </div>
  );
};

/** Analytical sub-system SVG for Indeterminate Truss Loop Method (N0 or X_k = 1) */
const TrussLoopSubSystemSvg: React.FC<{
  result: FrameAnalysisResult;
  forcesByMember: Record<string, number>;
  title: string;
  subtitle?: string;
  cutBarIds?: Set<string>;
  highlightMemberId?: string;
  highlightSymbol?: string;
  releasedSupportMap?: Map<string, Set<'support_rx' | 'support_ry'>>;
  activeSupportRedundant?: { nodeId: string; kind: 'support_rx' | 'support_ry'; symbol: string };
  showLoads?: boolean;
}> = ({
  result,
  forcesByMember,
  title,
  subtitle,
  cutBarIds,
  highlightMemberId,
  highlightSymbol,
  releasedSupportMap,
  activeSupportRedundant,
  showLoads,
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

  const W = 480;
  const H = 200;
  const padX = 56;
  const padTop = 32;
  const padBot = 50;
  const scale = Math.min((W - 2 * padX) / spanX, (H - padTop - padBot) / spanY);
  const offX = (W - spanX * scale) / 2;
  const offY = padTop + (H - padTop - padBot - spanY * scale) / 2;
  const toX = (x: number) => offX + (x - minX) * scale;
  const toY = (y: number) => offY + (maxY - y) * scale;
  const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
  const cxAvg = toX(xs.reduce((a, b) => a + b, 0) / nodes.length);
  const avgY = ys.reduce((a, b) => a + b, 0) / nodes.length;
  const cyAvg = toY(avgY);
  const mid = `loop-sub-${highlightSymbol ?? 'n0'}`.replace(/[^a-zA-Z0-9_-]/g, '');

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
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[184px] w-full">
        <defs>
          <marker id={mid} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill={showLoads ? '#D97706' : '#7C3AED'} />
          </marker>
        </defs>
        {members.map((m) => {
          const n1 = nodeMap.get(m.startNodeId);
          const n2 = nodeMap.get(m.endNodeId);
          if (!n1 || !n2) return null;
          const val = forcesByMember[m.memberId] ?? 0;
          const absVal = Math.abs(val);
          const isHl = highlightMemberId === m.memberId;
          const isCut = cutBarIds?.has(m.memberId) ?? false;
          const x1 = toX(n1.x);
          const y1 = toY(n1.y);
          const x2 = toX(n2.x);
          const y2 = toY(n2.y);
          const mx = 0.5 * (x1 + x2);
          const my = 0.5 * (y1 + y2);
          const color = isHl
            ? '#7C3AED'
            : absVal < 1e-4
              ? '#94A3B8'
              : val > 0
                ? '#0284C7'
                : '#E11D48';
          return (
            <g key={m.memberId}>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={color}
                strokeWidth={isHl ? 2.8 : absVal > 1e-4 ? 2.4 : 1.3}
                strokeDasharray={isHl ? '5 3' : isCut ? '4 3' : undefined}
                opacity={!isHl && isCut ? 0.5 : 1}
              />
              {(absVal > 1e-4 || isHl) && (
                <g>
                  <rect
                    x={mx - 22}
                    y={my - 7.5}
                    width={44}
                    height={14}
                    rx={3}
                    className="fill-white/95 dark:fill-slate-900/95"
                    stroke={color}
                    strokeWidth={0.9}
                  />
                  <text
                    x={mx}
                    y={my + 2.8}
                    textAnchor="middle"
                    fontSize={8.2}
                    fontWeight={700}
                    fill={color}
                    className="font-mono"
                  >
                    {isHl && highlightSymbol
                      ? `${highlightSymbol}=1`
                      : `${val > 0 ? '+' : ''}${fmtNum(val, showLoads ? 1 : 2)}`}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {showLoads &&
          result.model.nodalLoads.map((nl, idx) => {
            const nd = nodeMap.get(nl.nodeId);
            if (!nd || Math.abs(nl.fy) < 1e-5) return null;
            const cx = toX(nd.x);
            const cy = toY(nd.y);
            const isTop = cy <= cyAvg;
            const fyDown = nl.fy < 0;
            const len = 24;
            const yStart = isTop ? (fyDown ? cy - len - 5 : cy - 5) : fyDown ? cy + 5 : cy + len + 5;
            const yEnd = isTop ? (fyDown ? cy - 5 : cy - len - 5) : fyDown ? cy + len + 5 : cy + 5;
            return (
              <line
                key={idx}
                x1={cx}
                y1={yStart}
                x2={cx}
                y2={yEnd}
                stroke="#D97706"
                strokeWidth={2}
                markerEnd={`url(#${mid})`}
              />
            );
          })}

        {activeSupportRedundant && (() => {
          const nd = nodeMap.get(activeSupportRedundant.nodeId);
          if (!nd) return null;
          const cx = toX(nd.x);
          const cy = toY(nd.y);
          if (activeSupportRedundant.kind === 'support_rx') {
            const onRight = cx >= cxAvg;
            const x1 = onRight ? cx + 7 : cx - 34;
            const x2 = onRight ? cx + 34 : cx - 7;
            return (
              <g>
                <line x1={x1} y1={cy} x2={x2} y2={cy} stroke="#7C3AED" strokeWidth={2.4} markerEnd={`url(#${mid})`} />
                <text x={onRight ? cx + 38 : cx - 38} y={cy + 3.5} textAnchor={onRight ? 'start' : 'end'} fontSize={9} fontWeight={800} fill="#7C3AED" className="font-mono">
                  {activeSupportRedundant.symbol}=1
                </text>
              </g>
            );
          }
          return (
            <g>
              <line x1={cx} y1={cy + 34} x2={cx} y2={cy + 7} stroke="#7C3AED" strokeWidth={2.4} markerEnd={`url(#${mid})`} />
              <text x={cx} y={cy + 45} textAnchor="middle" fontSize={9} fontWeight={800} fill="#7C3AED" className="font-mono">
                {activeSupportRedundant.symbol}=1
              </text>
            </g>
          );
        })()}

        {nodes.map((n) => {
          const cx = toX(n.x);
          const cy = toY(n.y);
          const primarySup = resolveTrussPrimarySupport(n.support, releasedSupportMap?.get(n.nodeId));
          return (
            <g key={n.nodeId}>
              <TrussStepSupportGlyph
                support={primarySup.support}
                cx={cx}
                cy={cy}
                cxAvg={cxAvg}
                transformed={primarySup.transformed}
              />
              <circle
                cx={cx}
                cy={cy}
                r={2.8}
                className="fill-white stroke-slate-700 dark:fill-slate-900 dark:stroke-slate-300"
                strokeWidth={1.3}
              />
              <text
                x={cx - 5}
                y={cy - 5}
                textAnchor="end"
                fontSize={8}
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

export const TrussSolutionsSection: React.FC<TrussSolutionsSectionProps> = ({
  result,
  method,
}) => {
  const truss = result.truss;
  const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const [selectedCutIdx, setSelectedCutIdx] = useState(0);
  const [selectedLoopIdx, setSelectedLoopIdx] = useState(0);

  if (!truss?.applicable) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-bold">此方法僅適用於純平面桁架結構</p>
            <p className="mt-1">{truss?.reason ?? '請切換至完整結構或純桁架模型。'}</p>
          </div>
        </div>
      </div>
    );
  }

  const renderReactionsAndZeroBars = () => (
    <StepCard stepNum={1} title="靜定度判別、支承反力與零力桿辨識">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
          m = {truss.memberCount} 桿件 · j = {truss.nodeCount} 節點 · r = {truss.reactionCount} 反力
        </span>
        <span
          className={`rounded-md px-2 py-1 font-mono text-[11px] font-bold ${
            truss.indeterminacy === 0
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
              : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
          }`}
        >
          s = m + r - 2j = {truss.indeterminacy}（
          {truss.indeterminacy === 0 ? '靜定桁架' : `${truss.indeterminacy} 次靜不定桁架`}）
        </span>
      </div>

      <MathBlock
        tex={`m + r - 2j = ${truss.memberCount} + ${truss.reactionCount} - 2(${truss.nodeCount}) = ${truss.indeterminacy}`}
      />

      <div>
        <p className="mb-1.5 font-semibold text-slate-800 dark:text-slate-200">
          {truss.reactionCount > 3
            ? `最終支承反力（r = ${truss.reactionCount} > 3 為外靜不定，須先求解靜不定贅力後才可決定全部反力；符號慣例：向右 +X、向上 +Y）`
            : '支承反力平衡計算式與結果（符號慣例：向右 +X、向上 +Y、逆時針 +M）'}
        </p>
        {truss.reactionEqsLatex && truss.reactionEqsLatex.length > 0 && (
          <div className="mb-2.5 space-y-1 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
            {truss.reactionEqsLatex.map((eq, idx) => (
              <MathBlock key={idx} tex={eq} />
            ))}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left font-mono text-[11px]">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                <th className="py-1.5 pr-3">節點</th>
                <th className="py-1.5 pr-3">支承形式</th>
                <th className="py-1.5 pr-3 text-right">R_x ({fUnit})</th>
                <th className="py-1.5 text-right">R_y ({fUnit})</th>
              </tr>
            </thead>
            <tbody>
              {truss.reactions.map((r) => (
                <tr
                  key={r.nodeId}
                  className="border-b border-slate-100 dark:border-slate-800/80"
                >
                  <td className="py-1.5 pr-3 font-bold text-slate-900 dark:text-white">
                    {r.nodeId}
                  </td>
                  <td className="py-1.5 pr-3">{r.support}</td>
                  <td className="py-1.5 pr-3 text-right">{fmtNum(r.rx, 3)}</td>
                  <td className="py-1.5 text-right">{fmtNum(r.ry, 3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {truss.zeroForceMembers.length > 0 && (
        <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 dark:border-sky-900/50 dark:bg-sky-950/30">
          <p className="font-bold text-sky-900 dark:text-sky-200">
            自動辨識零力桿（共 {truss.zeroForceMembers.length} 支）
          </p>
          <ul className="mt-1.5 space-y-1 text-[11px] text-sky-800 dark:text-sky-300">
            {truss.zeroForceMembers.map((zf, idx) => (
              <li key={`${zf.memberId}-${idx}`}>
                • <span className="font-mono font-bold">{zf.memberId}</span>（N = 0）：{zf.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </StepCard>
  );

  const renderTrussAxialDiagram = () => {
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

    const W = 680;
    const H = 260;
    const padX = 82;
    const padTop = 36;
    const padBot = 62;
    const scale = Math.min((W - 2 * padX) / spanX, (H - padTop - padBot) / spanY);
    const offX = (W - spanX * scale) / 2;
    const offY = padTop + (H - padTop - padBot - spanY * scale) / 2;
    const toX = (x: number) => offX + (x - minX) * scale;
    const toY = (y: number) => offY + (maxY - y) * scale;
    const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
    const markerId = `truss-afd-react-${method}`;

    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-700 dark:bg-slate-950/60">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-bold text-slate-800 dark:text-slate-200">
            桁架軸力圖（AFD）與支承反力標註（單位：{fUnit}）
          </span>
          <div className="flex flex-wrap items-center gap-3 text-[10.5px] font-semibold">
            <span className="text-sky-600 dark:text-sky-400">■ 拉力 (T)</span>
            <span className="text-rose-600 dark:text-rose-400">■ 壓力 (C)</span>
            <span className="text-slate-500 dark:text-slate-400">┅ 零力桿 (0)</span>
            <span className="text-emerald-600 dark:text-emerald-400">→ 支承反力</span>
          </div>
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} className="h-[230px] w-full">
          <defs>
            <marker
              id={markerId}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669" />
            </marker>
          </defs>

          {/* Bars color-coded by tension / compression / zero */}
          {members.map((m) => {
            const n1 = nodeMap.get(m.startNodeId);
            const n2 = nodeMap.get(m.endNodeId);
            if (!n1 || !n2) return null;
            const nVal = cleanZero(m.samples[0]?.N ?? 0, 1e-4);
            const isZero = Math.abs(nVal) < 1e-3;
            const isTension = nVal > 1e-3;
            const stroke = isZero ? '#94A3B8' : isTension ? '#0284C7' : '#DC2626';
            return (
              <line
                key={m.memberId}
                x1={toX(n1.x)}
                y1={toY(n1.y)}
                x2={toX(n2.x)}
                y2={toY(n2.y)}
                stroke={stroke}
                strokeWidth={isZero ? 2 : 3.2}
                strokeDasharray={isZero ? '6 4' : undefined}
                strokeLinecap="round"
              />
            );
          })}

          {/* Supports, single pin-joint circles, node labels, and green reaction arrows */}
          {nodes.map((n) => {
            const cx = toX(n.x);
            const cy = toY(n.y);
            const cxAvg = toX(xs.reduce((a, b) => a + b, 0) / nodes.length);
            const rx = cleanZero(n.rx, 1e-3);
            const ry = cleanZero(n.ry, 1e-3);
            return (
              <g key={n.nodeId}>
                <TrussStepSupportGlyph support={n.support} cx={cx} cy={cy} cxAvg={cxAvg} />
                <circle
                  cx={cx}
                  cy={cy}
                  r={3.8}
                  className="fill-white stroke-slate-800 dark:fill-slate-900 dark:stroke-slate-200"
                  strokeWidth={1.6}
                />
                <text
                  x={cx - 8}
                  y={cy - 8}
                  textAnchor="end"
                  fontSize={10.5}
                  fontWeight={700}
                  className="fill-slate-800 font-mono dark:fill-slate-200"
                >
                  {n.nodeId}
                </text>

                {/* Reaction arrows */}
                {n.support !== 'free' && Math.abs(ry) > 1e-3 && (
                  <g>
                    <line
                      x1={cx}
                      y1={ry > 0 ? cy + 44 : cy - 40}
                      x2={cx}
                      y2={ry > 0 ? cy + 16 : cy - 10}
                      stroke="#059669"
                      strokeWidth={2.2}
                      markerEnd={`url(#${markerId})`}
                    />
                    <text
                      x={cx}
                      y={ry > 0 ? cy + 56 : cy - 45}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={700}
                      className="fill-emerald-700 font-mono dark:fill-emerald-400"
                    >
                      Ry={fmtNum(Math.abs(ry), 2)}
                      {ry > 0 ? '↑' : '↓'}
                    </text>
                  </g>
                )}
                {n.support !== 'free' && Math.abs(rx) > 1e-3 && (
                  <g>
                    <line
                      x1={rx > 0 ? cx - 44 : cx + 44}
                      y1={cy}
                      x2={rx > 0 ? cx - 12 : cx + 12}
                      y2={cy}
                      stroke="#059669"
                      strokeWidth={2.2}
                      markerEnd={`url(#${markerId})`}
                    />
                    <text
                      x={rx > 0 ? cx - 48 : cx + 48}
                      y={cy + 3.5}
                      textAnchor={rx > 0 ? 'end' : 'start'}
                      fontSize={10}
                      fontWeight={700}
                      className="fill-emerald-700 font-mono dark:fill-emerald-400"
                    >
                      Rx={fmtNum(Math.abs(rx), 2)}
                      {rx > 0 ? '→' : '←'}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Axial force pill labels on top of bars */}
          {members.map((m) => {
            const n1 = nodeMap.get(m.startNodeId);
            const n2 = nodeMap.get(m.endNodeId);
            if (!n1 || !n2) return null;
            const nVal = cleanZero(m.samples[0]?.N ?? 0, 1e-4);
            const isZero = Math.abs(nVal) < 1e-3;
            const isTension = nVal > 1e-3;
            const stroke = isZero ? '#94A3B8' : isTension ? '#0284C7' : '#DC2626';
            const mx = (toX(n1.x) + toX(n2.x)) / 2;
            const my = (toY(n1.y) + toY(n2.y)) / 2;
            const lbl = isZero
              ? '0'
              : `${nVal > 0 ? '+' : ''}${fmtNum(nVal, 1)}${isTension ? '(T)' : '(C)'}`;
            const pillW = Math.max(22, lbl.length * 6.3 + 8);
            const pillH = 15;
            return (
              <g key={`lbl-${m.memberId}`}>
                <rect
                  x={mx - pillW / 2}
                  y={my - pillH / 2}
                  width={pillW}
                  height={pillH}
                  rx={3.5}
                  className="fill-white/95 dark:fill-slate-900/95"
                  stroke={stroke}
                  strokeWidth={1}
                />
                <text
                  x={mx}
                  y={my + 3.5}
                  textAnchor="middle"
                  fontSize={9.5}
                  fontWeight={700}
                  fill={isZero ? '#64748B' : stroke}
                  className="font-mono"
                >
                  {lbl}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  };

  const renderMemberSummaryTable = (stepNum: number, maxError?: number) => (
    <StepCard stepNum={stepNum} title="桁架軸力圖（AFD）與全桿件軸力總表（拉力 + / 壓力 -）">
      {maxError !== undefined && (
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>
            與結構矩陣法（FEM）最大誤差：{maxError < 1e-6 ? '< 10⁻⁶' : fmtNum(maxError, 5)} {fUnit}
          </span>
        </div>
      )}
      {renderTrussAxialDiagram()}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left font-mono text-[11px]">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
              <th className="py-1.5 pr-3">桿件</th>
              <th className="py-1.5 pr-3">端點</th>
              <th className="py-1.5 pr-3 text-right">長度 L (m)</th>
              <th className="py-1.5 pr-3 text-right">軸力 N ({fUnit})</th>
              <th className="py-1.5 pr-3">拉壓性質</th>
              <th className="py-1.5 text-right">伸長量 ΔL (mm)</th>
            </tr>
          </thead>
          <tbody>
            {truss.memberSummary.map((ms) => (
              <tr
                key={ms.memberId}
                className="border-b border-slate-100 dark:border-slate-800/80"
              >
                <td className="py-1.5 pr-3 font-bold text-slate-900 dark:text-white">
                  {ms.memberId}
                </td>
                <td className="py-1.5 pr-3 text-slate-500 dark:text-slate-400">
                  {ms.startNodeId} → {ms.endNodeId}
                </td>
                <td className="py-1.5 pr-3 text-right">{fmtNum(ms.length, 3)}</td>
                <td className="py-1.5 pr-3 text-right font-semibold">{fmtNum(ms.force, 3)}</td>
                <td className="py-1.5 pr-3">
                  <StateBadge state={ms.state} />
                </td>
                <td className="py-1.5 text-right">{fmtNum(ms.elongation * 1000, 4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </StepCard>
  );

  // ==================== 1. METHOD OF JOINTS (節點法) ====================
  if (method === 'truss_joints') {
    const jData = truss.joints;
    return (
      <div className="space-y-4">
        {renderReactionsAndZeroBars()}
        {!jData.applicable ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-bold">節點法無法獨立解出此靜不定桁架</p>
                <p className="mt-1">{jData.reason}</p>
              </div>
            </div>
          </div>
        ) : (
          <>
            <StepCard stepNum={2} title="節點法逐點平衡求解（假設桿件皆受拉力 N > 0，背離節點）">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                依「未知桿數 ≤ 2」原則依序挑選節點，建立 <MathInline tex="\sum F_x = 0" /> 與{' '}
                <MathInline tex="\sum F_y = 0" /> 平衡方程求解：
              </p>
              {jData.reason && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-[11px] text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300">
                  {jData.reason}
                </div>
              )}
              <div className="space-y-3">
                {jData.steps.map((st) => (
                  <div
                    key={st.nodeId}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">
                        ({st.step}) 節點 {st.nodeId}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                        {(Math.abs(st.externalFx) > 1e-5 || Math.abs(st.externalFy) > 1e-5) && (
                          <span>
                            外力 ({fmtNum(st.externalFx, 2)}, {fmtNum(st.externalFy, 2)})
                          </span>
                        )}
                        {(Math.abs(st.reactionFx) > 1e-5 || Math.abs(st.reactionFy) > 1e-5) && (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            反力 ({fmtNum(st.reactionFx, 2)}, {fmtNum(st.reactionFy, 2)})
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Incident bar direction cosines + FBD diagram */}
                    <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-[216px_1fr]">
                      <JointFbdSvg step={st} fUnit={fUnit} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          <span>桿件方向餘弦 (cos, sin)：</span>
                          {st.bars.map((b) => (
                            <span
                              key={b.memberId}
                              className={`rounded px-1.5 py-0.5 ${
                                b.known
                                  ? 'bg-slate-200/70 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                  : 'bg-blue-100/80 text-blue-800 dark:bg-sky-900/50 dark:text-sky-300'
                              }`}
                            >
                              {b.memberId} ({fmtNum(b.ux, 3)}, {fmtNum(b.uy, 3)})
                              {b.known ? ` [已知=${fmtNum(b.force, 2)}]` : ' [未知]'}
                            </span>
                          ))}
                        </div>

                        <div className="mt-2 space-y-1">
                          <MathBlock tex={st.expandedFxLatex ?? st.eqFxLatex} />
                          <MathBlock tex={st.expandedFyLatex ?? st.eqFyLatex} />
                          {st.solveStepsLatex && st.solveStepsLatex.length > 0 && (
                            <div className="mt-1.5 space-y-1 border-t border-dashed border-slate-200 pt-1.5 dark:border-slate-800">
                              {st.solveStepsLatex.map((sl, sIdx) => (
                                <MathBlock key={sIdx} tex={sl} />
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-2 dark:border-slate-800">
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        求得：
                      </span>
                      {st.solved.map((sv) => (
                        <span
                          key={sv.memberId}
                          className="inline-flex items-center gap-1.5 rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-slate-900 shadow-2xs ring-1 ring-slate-200 dark:bg-slate-900 dark:text-white dark:ring-slate-700"
                        >
                          <span>
                            N_{sv.memberId} = {fmtNum(sv.force, 2)} {fUnit}
                          </span>
                          <StateBadge state={sv.state} />
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </StepCard>
            {renderMemberSummaryTable(3, jData.maxErrorVsFem)}
          </>
        )}
      </div>
    );
  }

  // ==================== 2. METHOD OF SECTIONS (剖面法) ====================
  if (method === 'truss_sections') {
    const sData = truss.sections;
    const safeCutIdx = Math.min(selectedCutIdx, Math.max(0, sData.cuts.length - 1));
    const activeCut = sData.cuts[safeCutIdx];

    return (
      <div className="space-y-4">
        {renderReactionsAndZeroBars()}
        {!sData.applicable || !activeCut ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-bold">剖面法無法直接求解此桁架</p>
                <p className="mt-1">{sData.reason}</p>
              </div>
            </div>
          </div>
        ) : (
          <>
            <StepCard stepNum={2} title="剖面切斷與自由體（FBD）獨立方程推導">
              <div className="flex flex-wrap items-center gap-1.5">
                {sData.cuts.map((c, idx) => (
                  <button
                    key={c.cutIndex}
                    type="button"
                    onClick={() => setSelectedCutIdx(idx)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      idx === safeCutIdx
                        ? 'bg-blue-600 text-white dark:bg-sky-600'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                <span>
                  取
                  <strong className="text-slate-900 dark:text-white">
                    {activeCut.fbdNodeIds.length === 1
                      ? '局部'
                      : activeCut.fbdSide === 'left'
                        ? '左側'
                        : '右側'}
                  </strong>
                  自由體（節點：
                  <span className="font-mono">{activeCut.fbdNodeIds.join('、')}</span>）
                </span>
                <span>
                  切斷桿件：
                  <span className="font-mono font-bold text-amber-700 dark:text-amber-400">
                    {activeCut.cutMemberIds.join('、')}
                  </span>
                </span>
              </div>

              <TrussHighlightSvg
                result={result}
                highlightMemberIds={new Set(activeCut.cutMemberIds)}
                fbdNodeIds={new Set(activeCut.fbdNodeIds)}
                cutX={activeCut.xCut}
                cutPath={activeCut.cutPath}
                momentCenters={activeCut.equations
                  .filter((e) => e.momentCenterX !== undefined && e.momentCenterY !== undefined)
                  .map((e) => ({
                    x: e.momentCenterX!,
                    y: e.momentCenterY!,
                    label: e.momentCenterLabel ?? 'O',
                  }))}
              />

              <div className="space-y-2.5">
                {activeCut.equations.map((eq, idx) => (
                  <div
                    key={`${eq.targetMemberId}-${idx}`}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">
                        目標桿件 <span className="font-mono">{eq.targetMemberId}</span>
                      </span>
                      <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold">
                        <span>
                          {fmtNum(eq.solvedForce, 2)} {fUnit}
                        </span>
                        <StateBadge state={eq.state} />
                      </div>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                      {eq.description}
                    </p>
                    <div className="mt-1.5 space-y-1">
                      <MathBlock tex={eq.expandedEqLatex ?? eq.eqLatex} />
                    </div>
                  </div>
                ))}
              </div>
            </StepCard>
            {renderMemberSummaryTable(3, sData.maxErrorVsFem)}
          </>
        )}
      </div>
    );
  }

  // ==================== 3. LOOP / CIRCUIT METHOD (迴路法) ====================
  const lData = truss.loop;
  const indet = lData.indeterminate;
  const safeLoopIdx = Math.min(selectedLoopIdx, Math.max(0, lData.fundamentalLoops.length - 1));
  const activeLoop = lData.fundamentalLoops[safeLoopIdx];

  return (
    <div className="space-y-4">
      {renderReactionsAndZeroBars()}

      {indet && truss.indeterminacy > 3 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">
                超出考場 3 度靜不定上限（目前 s = {truss.indeterminacy}），已省略詳細計算步驟
              </p>
              <p className="mt-1">
                本系統於靜不定度 ≤ 3 時展開完整迴路柔度矩陣與逐桿疊加計算式；超過 3 度時直接呈現下方最終桁架軸力圖與桿件軸力總表。
              </p>
            </div>
          </div>
        </div>
      )}

      {indet && truss.indeterminacy <= 3 && (
        <StepCard
          stepNum={2}
          title={`靜不定桁架迴路柔度法（${indet.redundants.length} 個獨立自平衡迴路冗力）`}
        >
          <p className="text-[11px] text-slate-600 dark:text-slate-400">
            選取 {indet.redundants.length} 個獨立迴路冗力構成靜定基本桁架，分別計算外載重下之基本軸力{' '}
            <MathInline tex="N_0" /> 與各單位自平衡迴路內力 <MathInline tex="n_{e,k}" />，再建立封閉迴路變形諧和方程：
          </p>
          <MathBlock tex="\sum_{j=1}^{s} f_{ij}\, X_j + \delta_{i0} = 0, \qquad f_{ij} = \sum_e \frac{n_{e,i}\,n_{e,j}\,L_e}{E_e A_e}, \qquad \delta_{i0} = \sum_e \frac{N_{e,0}\,n_{e,i}\,L_e}{E_e A_e}" />

          <div className="space-y-2">
            {indet.redundants.map((red) => (
              <div
                key={red.symbol}
                className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-bold text-blue-700 dark:text-sky-400">
                    {red.symbol} = {fmtNum(red.solvedValue, 3)} {fUnit}
                  </span>
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">
                    {red.description}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Analytical diagrams for N0 and each unit loop redundant X_k = 1 */}
          {(() => {
            const loopCutBarIds = new Set(
              indet.redundants.filter((r) => r.kind === 'internal_bar').map((r) => r.targetId)
            );
            const loopReleasedMap = new Map<string, Set<'support_rx' | 'support_ry'>>();
            for (const r of indet.redundants) {
              if (r.kind !== 'internal_bar') {
                const set =
                  loopReleasedMap.get(r.targetId) ?? new Set<'support_rx' | 'support_ry'>();
                set.add(r.kind);
                loopReleasedMap.set(r.targetId, set);
              }
            }
            return (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <TrussLoopSubSystemSvg
                  result={result}
                  forcesByMember={indet.primaryForces}
                  title="圖 2.0：基本靜定桁架（外載重作用）— N₀ 解析圖"
                  subtitle={`單位：${fUnit}`}
                  cutBarIds={loopCutBarIds}
                  releasedSupportMap={loopReleasedMap}
                  showLoads
                />
                {indet.redundants.map((red, idx) => (
                  <TrussLoopSubSystemSvg
                    key={red.symbol}
                    result={result}
                    forcesByMember={red.unitForces}
                    title={`圖 2.${idx + 1}：取第 ${idx + 1} 個冗力（${red.symbol} = 1）— nₑ,${idx + 1} 解析圖`}
                    subtitle={red.description}
                    cutBarIds={loopCutBarIds}
                    releasedSupportMap={loopReleasedMap}
                    highlightMemberId={red.kind === 'internal_bar' ? red.targetId : undefined}
                    highlightSymbol={red.symbol}
                    activeSupportRedundant={
                      red.kind !== 'internal_bar'
                        ? { nodeId: red.targetId, kind: red.kind, symbol: red.symbol }
                        : undefined
                    }
                  />
                ))}
              </div>
            );
          })()}

          {/* Per-bar breakdown of N0, n_{e,k}, and superposition formula */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left font-mono text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  <th className="py-1.5 pr-2">桿件</th>
                  <th className="py-1.5 pr-2 text-right">L/EA (×10⁻⁶)</th>
                  <th className="py-1.5 pr-2 text-right">N₀ ({fUnit})</th>
                  {indet.redundants.map((r) => (
                    <th key={r.symbol} className="py-1.5 pr-2 text-right">
                      n({r.symbol})
                    </th>
                  ))}
                  <th className="py-1.5 pr-2">疊加計算式 N₀ + Σn·X</th>
                  <th className="py-1.5 text-right">最終 N ({fUnit})</th>
                </tr>
              </thead>
              <tbody>
                {truss.memberSummary.map((ms) => {
                  const n0 = indet.primaryForces[ms.memberId] ?? 0;
                  const finalN = indet.finalForces[ms.memberId] ?? ms.force;
                  const terms = [fmtNum(n0, 2)];
                  indet.redundants.forEach((r, idx) => {
                    const u = r.unitForces[ms.memberId] ?? 0;
                    if (Math.abs(u) > 1e-4) {
                      terms.push(`(${fmtNum(u, 3)})(${fmtNum(indet.solvedX[idx], 2)})`);
                    }
                  });
                  return (
                    <tr
                      key={ms.memberId}
                      className="border-b border-slate-100 dark:border-slate-800/80"
                    >
                      <td className="py-1 pr-2 font-bold text-slate-900 dark:text-white">
                        {ms.memberId}
                      </td>
                      <td className="py-1 pr-2 text-right">
                        {fmtNum((ms.length / ms.EA) * 1e6, 3)}
                      </td>
                      <td className="py-1 pr-2 text-right">{fmtNum(n0, 2)}</td>
                      {indet.redundants.map((r) => (
                        <td key={r.symbol} className="py-1 pr-2 text-right">
                          {fmtNum(r.unitForces[ms.memberId] ?? 0, 3)}
                        </td>
                      ))}
                      <td className="py-1 pr-2 text-[10px] text-slate-600 dark:text-slate-400">
                        {terms.join(' + ')}
                      </td>
                      <td className="py-1 text-right font-semibold">{fmtNum(finalN, 2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="space-y-1.5">
            <p className="font-semibold text-slate-800 dark:text-slate-200">
              迴路柔度矩陣方程 <MathInline tex="\mathbf{F}\,\mathbf{X} = -\boldsymbol{\delta}_0" />（單位：m/{fUnit} 與 m）：
            </p>
            <MathBlock
              tex={`${formatMatrixLatex(indet.flexMatrix, 6)} \\begin{bmatrix} ${indet.redundants
                .map((r) => r.symbol)
                .join(' \\\\ ')} \\end{bmatrix} = ${formatVectorLatex(
                indet.delta0.map((d) => -d),
                6
              )}`}
            />
            <MathBlock
              tex={`\\implies \\mathbf{X} = ${formatVectorLatex(indet.solvedX, 3)}\\;\\text{${fUnit}}`}
            />
          </div>

          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>
              疊加後 <MathInline tex="N_e = N_{e,0} + \sum n_{e,k} X_k" /> 與 FEM 最大誤差：
              {indet.maxErrorVsFem < 1e-6 ? '< 10⁻⁶' : fmtNum(indet.maxErrorVsFem, 5)} {fUnit}
            </span>
          </div>
        </StepCard>
      )}

      <StepCard
        stepNum={indet ? 3 : 2}
        title={`獨立基本封閉迴路分解與位移閉合檢核（共 c = m - j + 1 = ${lData.cycleCount} 個迴路）`}
      >
        {lData.reason && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-[11px] text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300">
            {lData.reason}
          </div>
        )}

        <p className="text-[11px] text-slate-600 dark:text-slate-400">
          任何平面桁架圖共有 <MathInline tex="c = m - j + 1" /> 個獨立封閉迴路；每個封閉迴路沿各桿端累積之節點位移向量必須滿足閉合條件{' '}
          <MathInline tex="\oint_{C_r} d\mathbf{u} = \mathbf{0}" />。點選下方迴路可高亮檢視：
        </p>

        {lData.fundamentalLoops.length > 0 && activeLoop && (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              {lData.fundamentalLoops.map((lp, idx) => (
                <button
                  key={lp.loopIndex}
                  type="button"
                  onClick={() => setSelectedLoopIdx(idx)}
                  className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition-colors ${
                    idx === safeLoopIdx
                      ? 'bg-violet-600 text-white dark:bg-violet-500'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {lp.label}
                </button>
              ))}
            </div>

            <TrussHighlightSvg
              result={result}
              highlightMemberIds={new Set(activeLoop.memberIds)}
              highlightColor="#7C3AED"
            />

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {activeLoop.label}（閉合弦桿：{activeLoop.closingMemberId}）
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  閉合殘差 ({cleanZero(activeLoop.closureResidualX, 1e-9)},{' '}
                  {cleanZero(activeLoop.closureResidualY, 1e-9)}) m
                </span>
              </div>

              <div className="mt-2 overflow-x-auto">
                <table className="w-full border-collapse text-left font-mono text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                      <th className="py-1 pr-3">迴路桿件</th>
                      <th className="py-1 pr-3 text-right">L (m)</th>
                      <th className="py-1 pr-3 text-right">軸力 N ({fUnit})</th>
                      <th className="py-1 text-right">軸向伸長量 ΔL = NL/EA (mm)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeLoop.bars.map((b) => (
                      <tr
                        key={b.memberId}
                        className="border-b border-slate-100 dark:border-slate-800/80"
                      >
                        <td className="py-1 pr-3 font-bold text-slate-900 dark:text-white">
                          {b.memberId}
                        </td>
                        <td className="py-1 pr-3 text-right">{fmtNum(b.length, 3)}</td>
                        <td className="py-1 pr-3 text-right">{fmtNum(b.force, 3)}</td>
                        <td className="py-1 text-right">{fmtNum(b.elongation * 1000, 4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </StepCard>

      {renderMemberSummaryTable(indet ? 4 : 3, indet?.maxErrorVsFem)}
    </div>
  );
};
