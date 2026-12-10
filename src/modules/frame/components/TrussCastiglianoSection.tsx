import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, RotateCcw } from 'lucide-react';
import {
  cloneCastiglianoConfig,
  type FrameAnalysisResult,
  type SupportType,
} from '../types/frame';
import { getSupportRestraints } from '../engine/femEngine';
import { cleanZero, fmtNum, formatMatrixLatex, formatVectorLatex } from '../engine/matrixMath';
import { getLoadDisplayLabel } from '../engine/symbolicLoad';
import {
  solveTrussGeneralizedCastigliano,
  type RedundantPreference,
  type TrussCastiglianoConfig,
  type TrussCastiglianoEffects,
} from '../engine/trussCastiglianoSolver';
import { MathBlock, MathInline } from './MathFormula';

function resolvePrimarySupportType(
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

/** Engineering support glyph (pin, horizontal roller_x, vertical roller_y, fixed) */
const TrussSupportGlyph: React.FC<{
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
    const by = cy + 14;
    return (
      <g>
        <polygon
          points={`${cx},${ty} ${cx - 8},${by} ${cx + 8},${by}`}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.3}
        />
        <line x1={cx - 11} y1={by} x2={cx + 11} y2={by} stroke={stroke} strokeWidth={1.5} />
        {[-8, -3, 2, 7].map((dx) => (
          <line
            key={dx}
            x1={cx + dx}
            y1={by}
            x2={cx + dx - 3}
            y2={by + 4}
            stroke={stroke}
            strokeWidth={1.1}
          />
        ))}
      </g>
    );
  }

  if (support === 'roller_x' || support === 'guided_x') {
    const ty = cy + 3;
    const by = cy + 12.5;
    const ry = by + 2.6;
    const gy = by + 5.4;
    return (
      <g>
        <polygon
          points={`${cx},${ty} ${cx - 7.5},${by} ${cx + 7.5},${by}`}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.3}
        />
        <circle cx={cx - 4.2} cy={ry} r={2.3} fill="#FFFFFF" stroke={stroke} strokeWidth={1.2} />
        <circle cx={cx + 4.2} cy={ry} r={2.3} fill="#FFFFFF" stroke={stroke} strokeWidth={1.2} />
        <line x1={cx - 11} y1={gy} x2={cx + 11} y2={gy} stroke={stroke} strokeWidth={1.5} />
        {[-8, -3, 2, 7].map((dx) => (
          <line
            key={dx}
            x1={cx + dx}
            y1={gy}
            x2={cx + dx - 3}
            y2={gy + 3.5}
            stroke={stroke}
            strokeWidth={1.0}
          />
        ))}
      </g>
    );
  }

  // roller_y / guided_y (vertical roller restraining horizontal Rx, allowing vertical movement)
  const dir = cx >= cxAvg ? 1 : -1;
  const tx = cx + dir * 3;
  const bx = cx + dir * 12.5;
  const rx = bx + dir * 2.6;
  const gx = bx + dir * 5.4;
  return (
    <g>
      <polygon
        points={`${tx},${cy} ${bx},${cy - 7.5} ${bx},${cy + 7.5}`}
        fill={fill}
        stroke={stroke}
        strokeWidth={1.3}
      />
      <circle cx={rx} cy={cy - 4.2} r={2.3} fill="#FFFFFF" stroke={stroke} strokeWidth={1.2} />
      <circle cx={rx} cy={cy + 4.2} r={2.3} fill="#FFFFFF" stroke={stroke} strokeWidth={1.2} />
      <line x1={gx} y1={cy - 11} x2={gx} y2={cy + 11} stroke={stroke} strokeWidth={1.5} />
      {[-8, -3, 2, 7].map((dy) => (
        <line
          key={dy}
          x1={gx}
          y1={cy + dy}
          x2={gx + dir * 3.5}
          y2={cy + dy + 3}
          stroke={stroke}
          strokeWidth={1.0}
        />
      ))}
    </g>
  );
};

interface TrussCastiglianoSectionProps {
  result: FrameAnalysisResult;
  initialConfig?: TrussCastiglianoConfig;
  onConfigChange?: (config: TrussCastiglianoConfig) => void;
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

export const TrussCastiglianoSection: React.FC<TrussCastiglianoSectionProps> = ({
  result,
  initialConfig,
  onConfigChange,
}) => {
  const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';

  const initialCloned = useMemo(() => cloneCastiglianoConfig(initialConfig), [initialConfig]);
  const [preference, setPreference] = useState<RedundantPreference>(initialCloned.preference);
  const [customIds, setCustomIds] = useState<string[]>(initialCloned.customIds);
  const [alpha, setAlpha] = useState<number>(initialCloned.effects.alpha);
  const [uniformTempC, setUniformTempC] = useState<string>('');
  const [supportDisplacementsMm, setSupportDisplacementsMm] = useState<
    Record<string, { dx: number; dy: number; thetaMrad?: number }>
  >(initialCloned.effects.supportDisplacementsMm);
  const [memberErrorsMm, setMemberErrorsMm] = useState<Record<string, number>>(
    initialCloned.effects.memberErrorsMm
  );
  const [memberTempC, setMemberTempC] = useState<Record<string, number>>(
    initialCloned.effects.memberTempC
  );
  const [effectsOpen, setEffectsOpen] = useState<boolean>(true);

  // Prune only deleted nodes/members when topology changes during active editing
  const topoKey = `${result.nodes.map((n) => `${n.nodeId}:${n.support}`).join(',')}|${result.members
    .map((m) => m.memberId)
    .join(',')}`;
  const prevTopoRef = React.useRef(topoKey);
  useEffect(() => {
    if (prevTopoRef.current !== topoKey) {
      prevTopoRef.current = topoKey;
      const validSupportNodeIds = new Set(
        result.nodes.filter((n) => n.support !== 'free').map((n) => n.nodeId)
      );
      const validMemberIds = new Set(result.members.map((m) => m.memberId));
      setCustomIds((prev) =>
        prev.filter((id) => {
          if (id.startsWith('bar:')) return validMemberIds.has(id.slice(4));
          if (id.startsWith('sup:')) {
            const parts = id.split(':');
            return parts.length >= 3 && validSupportNodeIds.has(parts[1]);
          }
          return false;
        })
      );
      setSupportDisplacementsMm((prev) => {
        const next: Record<string, { dx: number; dy: number; thetaMrad?: number }> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (validSupportNodeIds.has(k)) next[k] = v;
        }
        return next;
      });
      setMemberErrorsMm((prev) => {
        const next: Record<string, number> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (validMemberIds.has(k)) next[k] = v;
        }
        return next;
      });
      setMemberTempC((prev) => {
        const next: Record<string, number> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (validMemberIds.has(k)) next[k] = v;
        }
        return next;
      });
    }
  }, [topoKey, result.nodes, result.members]);

  const effects: TrussCastiglianoEffects = useMemo(
    () => ({
      alpha,
      supportDisplacementsMm,
      memberErrorsMm,
      memberTempC,
      memberTempGradC: initialConfig?.effects.memberTempGradC ?? {},
      memberDepthM: initialConfig?.effects.memberDepthM ?? {},
    }),
    [
      alpha,
      supportDisplacementsMm,
      memberErrorsMm,
      memberTempC,
      initialConfig?.effects.memberTempGradC,
      initialConfig?.effects.memberDepthM,
    ]
  );

  useEffect(() => {
    onConfigChange?.({ preference, customIds, effects });
  }, [preference, customIds, effects, onConfigChange]);

  const gc = useMemo(
    () =>
      solveTrussGeneralizedCastigliano(
        result.model,
        result.nodes,
        result.members,
        preference,
        customIds,
        effects
      ),
    [result.model, result.nodes, result.members, preference, customIds, effects]
  );

  const supportNodes = useMemo(
    () => result.nodes.filter((n) => n.support !== 'free'),
    [result.nodes]
  );

  const hasAnyEffect =
    Object.values(supportDisplacementsMm).some(
      (d) => Math.abs(d.dx) > 1e-9 || Math.abs(d.dy) > 1e-9
    ) ||
    Object.values(memberErrorsMm).some((v) => Math.abs(v) > 1e-9) ||
    Object.values(memberTempC).some((v) => Math.abs(v) > 1e-9);

  const handleResetEffects = () => {
    setSupportDisplacementsMm({});
    setMemberErrorsMm({});
    setMemberTempC({});
    setUniformTempC('');
  };

  const handleApplyUniformTemp = () => {
    const val = Number(uniformTempC);
    if (!Number.isFinite(val)) return;
    const next: Record<string, number> = {};
    for (const m of result.members) {
      next[m.memberId] = val;
    }
    setMemberTempC(next);
  };

  const toggleCustomId = (id: string) => {
    setCustomIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  // Render primary truss SVG highlighting chosen external / internal redundants
  const renderPrimaryTrussSvg = () => {
    if (!gc.applicable || result.nodes.length === 0) return null;
    const nodes = result.nodes;
    const members = result.members;
    const xs = nodes.map((n) => n.x);
    const ys = nodes.map((n) => n.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = Math.max(1e-3, maxX - minX);
    const spanY = Math.max(1e-3, maxY - minY);

    const W = 560;
    const H = 228;
    const padX = 72;
    const padTop = 44;
    const padBot = 58;
    const scale = Math.min((W - 2 * padX) / spanX, (H - padTop - padBot) / spanY);
    const offX = (W - spanX * scale) / 2;
    const offY = padTop + (H - padTop - padBot - spanY * scale) / 2;
    const toX = (x: number) => offX + (x - minX) * scale;
    const toY = (y: number) => offY + (maxY - y) * scale;
    const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
    const cxAvg = toX(xs.reduce((a, b) => a + b, 0) / nodes.length);
    const cyAvg = toY(ys.reduce((a, b) => a + b, 0) / nodes.length);
    const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';

    const cutBarSymbols = new Map<string, string>();
    const extRedundants: Array<{ nodeId: string; kind: 'support_rx' | 'support_ry'; symbol: string }> = [];
    const releasedSupportMap = new Map<string, Set<'support_rx' | 'support_ry'>>();
    for (const r of gc.redundants) {
      if (r.candidate.kind === 'internal_bar') {
        cutBarSymbols.set(r.candidate.targetId, r.symbol);
      } else {
        extRedundants.push({
          nodeId: r.candidate.targetId,
          kind: r.candidate.kind,
          symbol: r.symbol,
        });
        const set = releasedSupportMap.get(r.candidate.targetId) ?? new Set<'support_rx' | 'support_ry'>();
        set.add(r.candidate.kind);
        releasedSupportMap.set(r.candidate.targetId, set);
      }
    }

    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-700 dark:bg-slate-950/60">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            基本靜定桁架與幾何贅力配置圖（解除贅力後支承已同步轉換）
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-amber-700 dark:text-amber-400">→ 琥珀箭頭：外載重</span>
            <span className="text-fuchsia-700 dark:text-fuchsia-400">
              ┅ 紫紅虛線／箭頭：選取之幾何贅力 Xᵢ
            </span>
          </div>
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} className="h-[208px] w-full">
          <defs>
            <marker
              id="gc-red-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#C026D3" />
            </marker>
            <marker
              id="gc-pri-load-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#D97706" />
            </marker>
          </defs>
          {members.map((m) => {
            const n1 = nodeMap.get(m.startNodeId);
            const n2 = nodeMap.get(m.endNodeId);
            if (!n1 || !n2) return null;
            const sym = cutBarSymbols.get(m.memberId);
            const x1 = toX(n1.x);
            const y1 = toY(n1.y);
            const x2 = toX(n2.x);
            const y2 = toY(n2.y);
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2;
            return (
              <g key={m.memberId}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={sym ? '#C026D3' : 'currentColor'}
                  strokeWidth={sym ? 2.6 : 1.8}
                  strokeDasharray={sym ? '6 4' : undefined}
                  className={sym ? undefined : 'text-slate-600 dark:text-slate-400'}
                />
                {sym && (
                  <g>
                    <rect
                      x={mx - 22}
                      y={my - 8}
                      width={44}
                      height={16}
                      rx={4}
                      className="fill-white/95 dark:fill-slate-900/95"
                      stroke="#C026D3"
                      strokeWidth={1.1}
                    />
                    <text
                      x={mx}
                      y={my + 3.5}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={800}
                      fill="#C026D3"
                      className="font-mono"
                    >
                      {sym}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {nodes.map((n) => {
            const cx = toX(n.x);
            const cy = toY(n.y);
            const primarySup = resolvePrimarySupportType(
              n.support,
              releasedSupportMap.get(n.nodeId)
            );
            return (
              <g key={n.nodeId}>
                <TrussSupportGlyph
                  support={primarySup.support}
                  cx={cx}
                  cy={cy}
                  cxAvg={cxAvg}
                  transformed={primarySup.transformed}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={3.4}
                  className="fill-white stroke-slate-700 dark:fill-slate-900 dark:stroke-slate-300"
                  strokeWidth={1.5}
                />
                <text
                  x={cx - 7}
                  y={cy - 7}
                  textAnchor="end"
                  fontSize={9.5}
                  fontWeight={700}
                  className="fill-slate-700 font-mono dark:fill-slate-300"
                >
                  {n.nodeId}
                </text>
              </g>
            );
          })}

          {/* External nodal loads on primary truss */}
          {result.model.nodalLoads.map((nl, idx) => {
            const nd = nodeMap.get(nl.nodeId);
            if (!nd) return null;
            const cx = toX(nd.x);
            const cy = toY(nd.y);
            const parts: React.ReactNode[] = [];
            if (Math.abs(nl.fx) > 1e-5) {
              const onRight = cx >= cxAvg;
              const fxRight = nl.fx > 0;
              const arrowLen = 30;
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
              const lx = onRight ? cx + arrowLen + 10 : cx - arrowLen - 10;
              parts.push(
                <g key={`pri-fx-${idx}`}>
                  <line
                    x1={x1}
                    y1={cy}
                    x2={x2}
                    y2={cy}
                    stroke="#D97706"
                    strokeWidth={2.2}
                    markerEnd="url(#gc-pri-load-arrow)"
                  />
                  <text
                    x={Math.max(22, Math.min(W - 22, lx))}
                    y={cy - 5}
                    textAnchor={onRight ? 'start' : 'end'}
                    fontSize={9}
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
              const arrowLen = 28;
              let y1: number;
              let y2: number;
              if (isTop) {
                y1 = fyDown ? cy - arrowLen - 6 : cy - 6;
                y2 = fyDown ? cy - 6 : cy - arrowLen - 6;
              } else {
                y1 = fyDown ? cy + 6 : cy + arrowLen + 6;
                y2 = fyDown ? cy + arrowLen + 6 : cy + 6;
              }
              const ly = isTop ? Math.min(y1, y2) - 4 : Math.max(y1, y2) + 11;
              parts.push(
                <g key={`pri-fy-${idx}`}>
                  <line
                    x1={cx}
                    y1={y1}
                    x2={cx}
                    y2={y2}
                    stroke="#D97706"
                    strokeWidth={2.2}
                    markerEnd="url(#gc-pri-load-arrow)"
                  />
                  <text
                    x={Math.max(24, Math.min(W - 24, cx))}
                    y={Math.max(12, Math.min(H - 6, ly))}
                    textAnchor="middle"
                    fontSize={9}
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

          {extRedundants.map((er) => {
            const nd = nodeMap.get(er.nodeId);
            if (!nd) return null;
            const cx = toX(nd.x);
            const cy = toY(nd.y);
            if (er.kind === 'support_rx') {
              // X_k = +1 acts in +X (rightward): on right side arrow leaves node rightward; on left side arrow points into node rightward
              const onRight = cx >= cxAvg;
              const x1 = onRight ? cx + 8 : cx - 38;
              const x2 = onRight ? cx + 38 : cx - 8;
              return (
                <g key={`${er.nodeId}-rx`}>
                  <line
                    x1={x1}
                    y1={cy}
                    x2={x2}
                    y2={cy}
                    stroke="#C026D3"
                    strokeWidth={2.4}
                    markerEnd="url(#gc-red-arrow)"
                  />
                  <text
                    x={onRight ? cx + 42 : cx - 42}
                    y={cy + 3.5}
                    textAnchor={onRight ? 'start' : 'end'}
                    fontSize={10.5}
                    fontWeight={800}
                    fill="#C026D3"
                    className="font-mono"
                  >
                    {er.symbol}
                  </text>
                </g>
              );
            }
            return (
              <g key={`${er.nodeId}-ry`}>
                <line
                  x1={cx}
                  y1={cy + 38}
                  x2={cx}
                  y2={cy + 8}
                  stroke="#C026D3"
                  strokeWidth={2.4}
                  markerEnd="url(#gc-red-arrow)"
                />
                <text
                  x={cx}
                  y={cy + 50}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={800}
                  fill="#C026D3"
                  className="font-mono"
                >
                  {er.symbol}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  };

  // Render analytical sub-system SVG for N0 (external loads on primary truss) or X_k = 1 (single unit redundant)
  const renderSubSystemSvg = (opts: {
    mode: 'n0' | 'unit';
    redundantIdx?: number;
    title: string;
    subtitle?: string;
    compact?: boolean;
  }) => {
    if (!gc.applicable || result.nodes.length === 0) return null;
    const nodes = result.nodes;
    const members = result.members;
    const xs = nodes.map((n) => n.x);
    const ys = nodes.map((n) => n.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = Math.max(1e-3, maxX - minX);
    const spanY = Math.max(1e-3, maxY - minY);

    const W = 520;
    const H = opts.compact ? 198 : 216;
    const padX = 64;
    const padTop = 34;
    const padBot = 52;
    const scale = Math.min((W - 2 * padX) / spanX, (H - padTop - padBot) / spanY);
    const offX = (W - spanX * scale) / 2;
    const offY = padTop + (H - padTop - padBot - spanY * scale) / 2;
    const toX = (x: number) => offX + (x - minX) * scale;
    const toY = (y: number) => offY + (maxY - y) * scale;
    const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
    const rowMap = new Map(gc.memberRows.map((r) => [r.memberId, r]));

    const allCutBarIds = new Set<string>();
    const releasedSupportMap = new Map<string, Set<'support_rx' | 'support_ry'>>();
    for (const r of gc.redundants) {
      if (r.candidate.kind === 'internal_bar') {
        allCutBarIds.add(r.candidate.targetId);
      } else {
        const set = releasedSupportMap.get(r.candidate.targetId) ?? new Set<'support_rx' | 'support_ry'>();
        set.add(r.candidate.kind);
        releasedSupportMap.set(r.candidate.targetId, set);
      }
    }
    const activeRed =
      opts.mode === 'unit' && opts.redundantIdx !== undefined
        ? gc.redundants[opts.redundantIdx]
        : undefined;
    const markerId =
      opts.mode === 'n0'
        ? 'gc-sub-load-arrow'
        : `gc-sub-unit-arrow-${opts.redundantIdx ?? 0}`;

    // Centroid for outer load placement
    const avgX = xs.reduce((a, b) => a + b, 0) / nodes.length;
    const avgY = ys.reduce((a, b) => a + b, 0) / nodes.length;
    const cxAvg = toX(avgX);
    const cyAvg = toY(avgY);

    return (
      <div className="rounded-lg border border-slate-200 bg-white/90 p-2 dark:border-slate-700 dark:bg-slate-950/70">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5 text-[10.5px]">
          <span className="font-bold text-slate-800 dark:text-slate-100">{opts.title}</span>
          {opts.subtitle && (
            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
              {opts.subtitle}
            </span>
          )}
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} className={opts.compact ? 'h-[164px] w-full' : 'h-[184px] w-full'}>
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
              <path
                d="M 0 1 L 10 5 L 0 9 z"
                fill={opts.mode === 'n0' ? '#D97706' : '#C026D3'}
              />
            </marker>
          </defs>

          {/* Truss bars with N0 or n_{e,k} coloring and pill labels */}
          {members.map((m) => {
            const n1 = nodeMap.get(m.startNodeId);
            const n2 = nodeMap.get(m.endNodeId);
            if (!n1 || !n2) return null;
            const row = rowMap.get(m.memberId);
            const val =
              opts.mode === 'n0'
                ? (row?.n0 ?? 0)
                : (row?.unitForces[opts.redundantIdx ?? 0] ?? 0);
            const isCutBar = allCutBarIds.has(m.memberId);
            const isActiveCutBar =
              activeRed?.candidate.kind === 'internal_bar' &&
              activeRed.candidate.targetId === m.memberId;

            const x1 = toX(n1.x);
            const y1 = toY(n1.y);
            const x2 = toX(n2.x);
            const y2 = toY(n2.y);
            const mx = 0.5 * (x1 + x2);
            const my = 0.5 * (y1 + y2);
            const dx = x2 - x1;
            const dy = y2 - y1;
            const lenPx = Math.hypot(dx, dy) || 1;
            const ux = dx / lenPx;
            const uy = dy / lenPx;

            const absVal = Math.abs(val);
            const strokeColor = isActiveCutBar
              ? '#C026D3'
              : isCutBar
                ? '#CBD5E1'
                : absVal < 1e-4
                  ? '#94A3B8'
                  : val > 0
                    ? '#0284C7'
                    : '#E11D48';

            return (
              <g key={m.memberId}>
                {isActiveCutBar ? (
                  <>
                    {/* Draw cut internal bar as two segments with opposing unit tension arrows */}
                    <line
                      x1={x1}
                      y1={y1}
                      x2={mx - ux * 16}
                      y2={my - uy * 16}
                      stroke="#C026D3"
                      strokeWidth={2.4}
                      strokeDasharray="5 3"
                      markerEnd={`url(#${markerId})`}
                    />
                    <line
                      x1={x2}
                      y1={y2}
                      x2={mx + ux * 16}
                      y2={my + uy * 16}
                      stroke="#C026D3"
                      strokeWidth={2.4}
                      strokeDasharray="5 3"
                      markerEnd={`url(#${markerId})`}
                    />
                  </>
                ) : (
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={strokeColor}
                    strokeWidth={isCutBar ? 1.2 : absVal > 1e-4 ? 2.6 : 1.4}
                    strokeDasharray={isCutBar ? '4 4' : undefined}
                    opacity={isCutBar ? 0.55 : 1}
                  />
                )}

                {/* Force value pill */}
                {(absVal > 1e-4 || isActiveCutBar) && (
                  <g>
                    <rect
                      x={mx - 23}
                      y={my - 8}
                      width={46}
                      height={15}
                      rx={3.5}
                      className="fill-white/95 dark:fill-slate-900/95"
                      stroke={strokeColor}
                      strokeWidth={0.9}
                    />
                    <text
                      x={mx}
                      y={my + 3}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontWeight={700}
                      fill={strokeColor}
                      className="font-mono"
                    >
                      {isActiveCutBar
                        ? `${activeRed.symbol}=1`
                        : `${val > 0 ? '+' : ''}${fmtNum(val, opts.mode === 'n0' ? 1 : 2)}`}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* External nodal loads in N0 diagram */}
          {opts.mode === 'n0' &&
            result.model.nodalLoads.map((nl, idx) => {
              const nd = nodeMap.get(nl.nodeId);
              if (!nd) return null;
              const cx = toX(nd.x);
              const cy = toY(nd.y);
              const fUnitSub = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';
              const parts: React.ReactNode[] = [];
              if (Math.abs(nl.fx) > 1e-5) {
                const dir = nl.fx > 0 ? 1 : -1;
                const sx = cx - dir * 32;
                parts.push(
                  <g key={`fx-${idx}`}>
                    <line
                      x1={sx}
                      y1={cy}
                      x2={cx - dir * 6}
                      y2={cy}
                      stroke="#D97706"
                      strokeWidth={2.2}
                      markerEnd={`url(#${markerId})`}
                    />
                    <text
                      x={sx}
                      y={cy - 6}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontWeight={800}
                      fill="#B45309"
                      className="font-mono"
                    >
                      {getLoadDisplayLabel(nl.fx, nl.fxExpr, fUnitSub, true)}
                    </text>
                  </g>
                );
              }
              if (Math.abs(nl.fy) > 1e-5) {
                // Draw on outer side away from truss centroid
                const isTop = cy <= cyAvg;
                const fyDown = nl.fy < 0;
                const arrowLen = 28;
                let yStart: number;
                let yEnd: number;
                if (isTop) {
                  yStart = fyDown ? cy - arrowLen - 6 : cy - 6;
                  yEnd = fyDown ? cy - 6 : cy - arrowLen - 6;
                } else {
                  yStart = fyDown ? cy + 6 : cy + arrowLen + 6;
                  yEnd = fyDown ? cy + arrowLen + 6 : cy + 6;
                }
                const labelY = isTop ? Math.min(yStart, yEnd) - 4 : Math.max(yStart, yEnd) + 10;
                parts.push(
                  <g key={`fy-${idx}`}>
                    <line
                      x1={cx}
                      y1={yStart}
                      x2={cx}
                      y2={yEnd}
                      stroke="#D97706"
                      strokeWidth={2.2}
                      markerEnd={`url(#${markerId})`}
                    />
                    <text
                      x={cx}
                      y={labelY}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontWeight={800}
                      fill="#B45309"
                      className="font-mono"
                    >
                      {getLoadDisplayLabel(nl.fy, nl.fyExpr, fUnitSub, true)}
                    </text>
                  </g>
                );
              }
              return parts;
            })}

          {/* Active external unit redundant arrow X_k = 1 */}
          {activeRed && activeRed.candidate.kind !== 'internal_bar' && (() => {
            const nd = nodeMap.get(activeRed.candidate.targetId);
            if (!nd) return null;
            const cx = toX(nd.x);
            const cy = toY(nd.y);
            if (activeRed.candidate.kind === 'support_rx') {
              // X_k = +1 acts in +X (rightward): leaving node on right side, pushing into node on left side
              const onRight = cx >= cxAvg;
              const x1 = onRight ? cx + 7 : cx - 36;
              const x2 = onRight ? cx + 36 : cx - 7;
              return (
                <g>
                  <line
                    x1={x1}
                    y1={cy}
                    x2={x2}
                    y2={cy}
                    stroke="#C026D3"
                    strokeWidth={2.5}
                    markerEnd={`url(#${markerId})`}
                  />
                  <text
                    x={onRight ? cx + 40 : cx - 40}
                    y={cy + 3.5}
                    textAnchor={onRight ? 'start' : 'end'}
                    fontSize={9.5}
                    fontWeight={800}
                    fill="#C026D3"
                    className="font-mono"
                  >
                    {activeRed.symbol}=1
                  </text>
                </g>
              );
            }
            return (
              <g>
                <line
                  x1={cx}
                  y1={cy + 34}
                  x2={cx}
                  y2={cy + 7}
                  stroke="#C026D3"
                  strokeWidth={2.5}
                  markerEnd={`url(#${markerId})`}
                />
                <text
                  x={cx}
                  y={cy + 45}
                  textAnchor="middle"
                  fontSize={9.5}
                  fontWeight={800}
                  fill="#C026D3"
                  className="font-mono"
                >
                  {activeRed.symbol}=1
                </text>
              </g>
            );
          })()}

          {/* Nodes & Primary Transformed Supports */}
          {nodes.map((n) => {
            const cx = toX(n.x);
            const cy = toY(n.y);
            const primarySup = resolvePrimarySupportType(
              n.support,
              releasedSupportMap.get(n.nodeId)
            );
            return (
              <g key={n.nodeId}>
                <TrussSupportGlyph
                  support={primarySup.support}
                  cx={cx}
                  cy={cy}
                  cxAvg={cxAvg}
                  transformed={primarySup.transformed}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={3}
                  className="fill-white stroke-slate-700 dark:fill-slate-900 dark:stroke-slate-300"
                  strokeWidth={1.4}
                />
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
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[9.5px] text-slate-500 dark:text-slate-400">
          <span>
            <span className="font-semibold text-sky-600 dark:text-sky-400">藍色 (+T)</span> ·{' '}
            <span className="font-semibold text-rose-600 dark:text-rose-400">紅色 (-C)</span> ·{' '}
            <span>灰線 (0)</span>
          </span>
          <span>
            {opts.mode === 'n0'
              ? `外載重作用於基本靜定桁架（單位：${fUnit}）`
              : '僅施加單位贅力 1（其餘贅力解除）'}
          </span>
        </div>
      </div>
    );
  };

  // Render final axial force & reaction diagram reflecting all effects
  const renderFinalAfdSvg = () => {
    if (!gc.applicable || result.nodes.length === 0) return null;
    const nodes = result.nodes;
    const xs = nodes.map((n) => n.x);
    const ys = nodes.map((n) => n.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = Math.max(1e-3, maxX - minX);
    const spanY = Math.max(1e-3, maxY - minY);

    const W = 680;
    const H = 268;
    const padX = 108;
    const padTop = 48;
    const padBot = 68;
    const scale = Math.min((W - 2 * padX) / spanX, (H - padTop - padBot) / spanY);
    const offX = (W - spanX * scale) / 2;
    const offY = padTop + (H - padTop - padBot - spanY * scale) / 2;
    const toX = (x: number) => offX + (x - minX) * scale;
    const toY = (y: number) => offY + (maxY - y) * scale;
    const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
    const reactMap = new Map(gc.finalReactions.map((r) => [r.nodeId, r]));
    const neighborsByNode = new Map<string, Array<{ x: number; y: number }>>();
    for (const row of gc.memberRows) {
      const n1 = nodeMap.get(row.startNodeId);
      const n2 = nodeMap.get(row.endNodeId);
      if (!n1 || !n2) continue;
      const list1 = neighborsByNode.get(row.startNodeId) ?? [];
      list1.push({ x: n2.x, y: n2.y });
      neighborsByNode.set(row.startNodeId, list1);
      const list2 = neighborsByNode.get(row.endNodeId) ?? [];
      list2.push({ x: n1.x, y: n1.y });
      neighborsByNode.set(row.endNodeId, list2);
    }

    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-700 dark:bg-slate-950/60">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-bold text-slate-800 dark:text-slate-200">
            最終桁架軸力圖（AFD）與支承反力（含外力{hasAnyEffect ? '＋支承變位／誤差／溫差' : ''}，單位：{fUnit}）
          </span>
          <div className="flex flex-wrap items-center gap-3 text-[10.5px] font-semibold">
            <span className="text-sky-600 dark:text-sky-400">■ 拉力 (T)</span>
            <span className="text-rose-600 dark:text-rose-400">■ 壓力 (C)</span>
            <span className="text-slate-500 dark:text-slate-400">┅ 零力 (0)</span>
            <span className="text-emerald-600 dark:text-emerald-400">→ 支承反力</span>
          </div>
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} className="h-[236px] w-full">
          <defs>
            <marker
              id="gc-afd-react"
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

          {gc.memberRows.map((row) => {
            const n1 = nodeMap.get(row.startNodeId);
            const n2 = nodeMap.get(row.endNodeId);
            if (!n1 || !n2) return null;
            const isZero = row.state === '0';
            const stroke = isZero ? '#94A3B8' : row.state === 'T' ? '#0284C7' : '#DC2626';
            return (
              <line
                key={row.memberId}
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

          {nodes.map((n) => {
            const cx = toX(n.x);
            const cy = toY(n.y);
            const cxAvg = toX(xs.reduce((a, b) => a + b, 0) / nodes.length);
            const r = reactMap.get(n.nodeId);
            const rx = r ? cleanZero(r.rx, 1e-3) : 0;
            const ry = r ? cleanZero(r.ry, 1e-3) : 0;
            const neighbors = neighborsByNode.get(n.nodeId) ?? [];
            const hasMemberAbove = neighbors.some((nb) => toY(nb.y) < cy - 2);
            const hasMemberBelow = neighbors.some((nb) => toY(nb.y) > cy + 2);
            const hasMemberLeft = neighbors.some((nb) => toX(nb.x) < cx - 2);
            const hasMemberRight = neighbors.some((nb) => toX(nb.x) > cx + 2);

            // Ground / non-member side for Ry (+1 = below node, -1 = above node)
            const rySide: 1 | -1 = !hasMemberBelow ? 1 : !hasMemberAbove ? -1 : 1;
            const ryInnerY = rySide === 1 ? cy + 22 : cy - 10;
            const ryOuterY = rySide === 1 ? cy + 50 : cy - 38;
            const ryDirSvg: 1 | -1 = ry > 0 ? -1 : 1; // +Ry points up (-Y), -Ry points down (+Y)
            const ryY1 = ryDirSvg === rySide ? ryInnerY : ryOuterY;
            const ryY2 = ryDirSvg === rySide ? ryOuterY : ryInnerY;
            const ryTextY = rySide === 1 ? cy + 61 : cy - 43;

            // Ground / non-member side for Rx (-1 = left, +1 = right)
            const isWallSupport = n.support === 'roller_y' || n.support === 'guided_y';
            const rxSide: 1 | -1 = isWallSupport
              ? cx >= cxAvg
                ? 1
                : -1
              : hasMemberRight && !hasMemberLeft
                ? -1
                : hasMemberLeft && !hasMemberRight
                  ? 1
                  : cx >= cxAvg
                    ? 1
                    : -1;
            const isInteriorBottomSupport = !isWallSupport && hasMemberLeft && hasMemberRight;
            const rxInnerOff = isWallSupport ? 23 : isInteriorBottomSupport ? 14 : 12;
            const rxOuterOff = isWallSupport ? 49 : isInteriorBottomSupport ? 42 : 40;
            const rxY = isInteriorBottomSupport ? cy + (rySide === 1 ? 26 : -24) : cy;
            const rxInnerX = cx + rxSide * rxInnerOff;
            const rxOuterX = cx + rxSide * rxOuterOff;
            const rxDirSvg: 1 | -1 = rx > 0 ? 1 : -1;
            const rxX1 = rxDirSvg === rxSide ? rxInnerX : rxOuterX;
            const rxX2 = rxDirSvg === rxSide ? rxOuterX : rxInnerX;
            const rxTextX = cx + rxSide * (rxOuterOff + 4);

            return (
              <g key={n.nodeId}>
                <TrussSupportGlyph support={n.support} cx={cx} cy={cy} cxAvg={cxAvg} />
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
                {n.support !== 'free' && Math.abs(ry) > 1e-3 && (
                  <g>
                    <line
                      x1={cx}
                      y1={ryY1}
                      x2={cx}
                      y2={ryY2}
                      stroke="#059669"
                      strokeWidth={2.2}
                      markerEnd="url(#gc-afd-react)"
                    />
                    <text
                      x={cx}
                      y={ryTextY}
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
                      x1={rxX1}
                      y1={rxY}
                      x2={rxX2}
                      y2={rxY}
                      stroke="#059669"
                      strokeWidth={2.2}
                      markerEnd="url(#gc-afd-react)"
                    />
                    <text
                      x={rxTextX}
                      y={rxY + 3.5}
                      textAnchor={rxSide < 0 ? 'end' : 'start'}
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

          {gc.memberRows.map((row) => {
            const n1 = nodeMap.get(row.startNodeId);
            const n2 = nodeMap.get(row.endNodeId);
            if (!n1 || !n2) return null;
            const isZero = row.state === '0';
            const stroke = isZero ? '#94A3B8' : row.state === 'T' ? '#0284C7' : '#DC2626';
            const mx = (toX(n1.x) + toX(n2.x)) / 2;
            const my = (toY(n1.y) + toY(n2.y)) / 2;
            const lbl = isZero
              ? '0'
              : `${row.finalForce > 0 ? '+' : ''}${fmtNum(row.finalForce, 1)}(${row.state})`;
            const pillW = Math.max(22, lbl.length * 6.3 + 8);
            const pillH = 15;
            return (
              <g key={`lbl-${row.memberId}`}>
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

  const extCandidates = gc.allCandidates.filter((c) => c.kind !== 'internal_bar');
  const intCandidates = gc.allCandidates.filter((c) => c.kind === 'internal_bar');

  return (
    <div className="space-y-4">
      {/* Interactive Configuration Panel: Redundant Strategy + Settlement / Error / Temperature */}
      <section className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-4 dark:border-sky-900/60 dark:bg-sky-950/20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold text-slate-950 dark:text-white">
              廣義卡氏第二定理設定（外／內幾何贅力、支承變位、桿件誤差、溫差效應）
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              靜不定度 s = {gc.indeterminacy}；變更任一設定將即時重新執行廣義卡二求解。
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {hasAnyEffect && (
              <button
                type="button"
                onClick={handleResetEffects}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                <RotateCcw className="h-3 w-3" />
                <span>清除變位／誤差／溫差</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setEffectsOpen((v) => !v)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              {effectsOpen ? '收合設定' : '展開設定'}
            </button>
          </div>
        </div>

        {effectsOpen && gc.indeterminacy > 0 && (
          <div className="mt-3 space-y-3 border-t border-blue-200/60 pt-3 text-xs dark:border-sky-900/50">
            {/* 1. Redundant selection mode */}
            <div>
              <div className="mb-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                1. 幾何贅力選取方式（需選取 {gc.indeterminacy} 個獨立贅力）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'external_first', label: '優先取外幾何贅力（支承反力）' },
                    { id: 'internal_first', label: '優先取內幾何贅力（內部桿件）' },
                    { id: 'custom', label: '手動自訂外／內贅力組合' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreference(opt.id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      preference === opt.id
                        ? 'bg-blue-600 text-white dark:bg-sky-600'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {preference === 'custom' && (
                <div className="mt-2 grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-white p-2.5 md:grid-cols-2 dark:border-slate-700 dark:bg-slate-900">
                  <div>
                    <div className="mb-1 text-[10.5px] font-bold text-fuchsia-700 dark:text-fuchsia-400">
                      外幾何贅力（支承反力）
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {extCandidates.map((c) => {
                        const checked = customIds.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => toggleCustomId(c.id)}
                            className={`rounded px-2 py-0.5 font-mono text-[10.5px] font-semibold ${
                              checked
                                ? 'bg-fuchsia-600 text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {c.targetId} {c.kind === 'support_rx' ? 'Rx' : 'Ry'}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 text-[10.5px] font-bold text-blue-700 dark:text-sky-400">
                      內幾何贅力（桿件軸力）
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {intCandidates.map((c) => {
                        const checked = customIds.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => toggleCustomId(c.id)}
                            className={`rounded px-2 py-0.5 font-mono text-[10.5px] font-semibold ${
                              checked
                                ? 'bg-blue-600 text-white dark:bg-sky-600'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {c.targetId}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 2. Support settlements */}
            <div>
              <div className="mb-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                2. 支承變位（單位：mm；水平向右 +、垂直向上 +，下沉請輸入負值）
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {supportNodes.map((sn) => {
                  const cur = supportDisplacementsMm[sn.nodeId] ?? { dx: 0, dy: 0 };
                  return (
                    <div
                      key={sn.nodeId}
                      className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900"
                    >
                      <span className="font-mono text-[11px] font-bold text-slate-900 dark:text-white">
                        {sn.nodeId}
                      </span>
                      <label className="flex items-center gap-1 text-[10.5px] text-slate-500">
                        <span>Δx</span>
                        <input
                          type="number"
                          step={1}
                          value={cur.dx || ''}
                          placeholder="0"
                          onChange={(e) => {
                            const v = Number(e.target.value) || 0;
                            setSupportDisplacementsMm((prev) => ({
                              ...prev,
                              [sn.nodeId]: { dx: v, dy: prev[sn.nodeId]?.dy ?? 0 },
                            }));
                          }}
                          className="w-16 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                        />
                      </label>
                      <label className="flex items-center gap-1 text-[10.5px] text-slate-500">
                        <span>Δy</span>
                        <input
                          type="number"
                          step={1}
                          value={cur.dy || ''}
                          placeholder="0"
                          onChange={(e) => {
                            const v = Number(e.target.value) || 0;
                            setSupportDisplacementsMm((prev) => ({
                              ...prev,
                              [sn.nodeId]: { dx: prev[sn.nodeId]?.dx ?? 0, dy: v },
                            }));
                          }}
                          className="w-16 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                        />
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. Member fabrication errors & temperature changes */}
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  3. 桿件製作誤差 e₀（mm，過長 + / 過短 -）與溫差 ΔT（°C，升溫 + / 降溫 -）
                </span>
                <div className="flex flex-wrap items-center gap-2 text-[10.5px]">
                  <label className="flex items-center gap-1">
                    <span className="text-slate-500">α (1/°C)</span>
                    <input
                      type="number"
                      step={0.000001}
                      value={alpha}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 0) setAlpha(v);
                      }}
                      className="w-24 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      step={5}
                      value={uniformTempC}
                      onChange={(e) => setUniformTempC(e.target.value)}
                      placeholder="全桿 ΔT"
                      className="w-20 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    />
                    <button
                      type="button"
                      onClick={handleApplyUniformTemp}
                      className="rounded bg-slate-200 px-2 py-0.5 text-[10.5px] font-semibold text-slate-800 hover:bg-slate-300 dark:bg-slate-700 dark:text-slate-100"
                    >
                      套用全桿溫差
                    </button>
                  </div>
                </div>
              </div>

              <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {result.members.map((m) => (
                    <div
                      key={m.memberId}
                      className="flex items-center justify-between gap-1.5 rounded border border-slate-100 px-2 py-1 dark:border-slate-800"
                    >
                      <span className="font-mono text-[11px] font-bold text-slate-800 dark:text-slate-200">
                        {m.memberId}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <label className="flex items-center gap-0.5 text-[10px] text-slate-500">
                          <span>e₀</span>
                          <input
                            type="number"
                            step={1}
                            value={memberErrorsMm[m.memberId] || ''}
                            placeholder="0"
                            onChange={(e) => {
                              const v = Number(e.target.value) || 0;
                              setMemberErrorsMm((prev) => ({ ...prev, [m.memberId]: v }));
                            }}
                            className="w-14 rounded border border-slate-300 bg-white px-1 py-0.5 font-mono text-[10.5px] dark:border-slate-700 dark:bg-slate-950"
                          />
                        </label>
                        <label className="flex items-center gap-0.5 text-[10px] text-slate-500">
                          <span>ΔT</span>
                          <input
                            type="number"
                            step={5}
                            value={memberTempC[m.memberId] || ''}
                            placeholder="0"
                            onChange={(e) => {
                              const v = Number(e.target.value) || 0;
                              setMemberTempC((prev) => ({ ...prev, [m.memberId]: v }));
                            }}
                            className="w-14 rounded border border-slate-300 bg-white px-1 py-0.5 font-mono text-[10.5px] dark:border-slate-700 dark:bg-slate-950"
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* If not applicable (e.g. statically determinate or invalid custom selection) */}
      {!gc.applicable ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">廣義卡氏第二定理無法求解目前設定</p>
              <p className="mt-1">{gc.reason}</p>
            </div>
          </div>
        </div>
      ) : (
        <>
          {gc.indeterminacy > 3 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-bold">
                    超出考場 3 度靜不定上限（目前 s = {gc.indeterminacy}），已省略詳細計算步驟
                  </p>
                  <p className="mt-1">
                    廣義卡二定理於靜不定度 ≤ 3 時顯示完整逐桿展開與柔度矩陣計算式；超過 3 度時仍即時納入您設定的支承變位／製作誤差／溫差並直接呈現下方最終軸力圖與結果總表。
                  </p>
                </div>
              </div>
            </div>
          )}

          {gc.indeterminacy <= 3 && (
            <>
          {/* Step 1: Indeterminacy & Redundant Selection */}
          <StepCard stepNum={1} title={`靜不定度判別與幾何贅力選取（s = ${gc.indeterminacy}）`}>
            <MathBlock
              tex={`s = m + r - 2j = ${result.members.length} + ${result.truss.reactionCount} - 2(${result.nodes.length}) = ${gc.indeterminacy}`}
            />
            <div className="space-y-1.5">
              {gc.redundants.map((r) => (
                <div
                  key={r.symbol}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-950/50"
                >
                  <span className="font-mono font-bold text-fuchsia-700 dark:text-fuchsia-400">
                    {r.symbol}
                  </span>
                  <span className="text-[11px] text-slate-700 dark:text-slate-300">
                    {r.candidate.label}
                  </span>
                </div>
              ))}
            </div>
            {renderPrimaryTrussSvg()}
          </StepCard>

          {/* Step 2: Primary N0, Unit Forces n_{e,k}, Thermal & Fabrication Error Table */}
          <StepCard
            stepNum={2}
            title="基本靜定桁架軸力 N₀、單位贅力內力 nₑ,ₖ 與非外力變形明細"
          >
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              依線性疊加原理 <MathInline tex="N_e = N_{e,0} + \sum_{k=1}^{s} n_{e,k} X_k" />，故{' '}
              <MathInline tex="\frac{\partial N_e}{\partial X_k} = n_{e,k}" />；各桿總軸向變形量{' '}
              <MathInline tex="\Delta L_e = \frac{N_e L_e}{E_e A_e} + \alpha \Delta T_e L_e + e_{0,e}" />。
            </p>

            {/* Step-by-step analytical diagrams for N0 and each unit redundant X_k = 1 */}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {renderSubSystemSvg({
                mode: 'n0',
                title: '圖 2.0：基本靜定系統（外載重作用）— N₀ 解析圖',
                subtitle: '解除全部贅力',
              })}
              {gc.redundants.map((r, idx) => (
                <React.Fragment key={r.symbol}>
                  {renderSubSystemSvg({
                    mode: 'unit',
                    redundantIdx: idx,
                    title: `圖 2.${idx + 1}：取第 ${idx + 1} 個贅力（${r.symbol} = 1）— nₑ,${idx + 1} 解析圖`,
                    subtitle: r.candidate.label,
                  })}
                </React.Fragment>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left font-mono text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                    <th className="py-1.5 pr-2">桿件</th>
                    <th className="py-1.5 pr-2 text-right">L (m)</th>
                    <th className="py-1.5 pr-2 text-right">N₀ ({fUnit})</th>
                    {gc.redundants.map((r) => (
                      <th key={r.symbol} className="py-1.5 pr-2 text-right">
                        n({r.symbol})
                      </th>
                    ))}
                    <th className="py-1.5 pr-2 text-right">αΔTL (mm)</th>
                    <th className="py-1.5 text-right">e₀ (mm)</th>
                  </tr>
                </thead>
                <tbody>
                  {gc.memberRows.map((row) => (
                    <tr
                      key={row.memberId}
                      className="border-b border-slate-100 dark:border-slate-800/80"
                    >
                      <td className="py-1 pr-2 font-bold text-slate-900 dark:text-white">
                        {row.memberId}
                      </td>
                      <td className="py-1 pr-2 text-right">{fmtNum(row.length, 2)}</td>
                      <td className="py-1 pr-2 text-right">{fmtNum(row.n0, 2)}</td>
                      {row.unitForces.map((u, idx) => (
                        <td key={idx} className="py-1 pr-2 text-right">
                          {fmtNum(u, 3)}
                        </td>
                      ))}
                      <td className="py-1 pr-2 text-right">
                        {fmtNum(row.tempStrainLen * 1000, 3)}
                      </td>
                      <td className="py-1 text-right">{fmtNum(row.errorLen * 1000, 3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </StepCard>

          {/* Step 3: Generalized Castigliano Compatibility Equations */}
          <StepCard stepNum={3} title="廣義卡氏第二定理諧合方程與贅力求解">
            <MathBlock tex="\frac{\partial U^*}{\partial X_i} = \sum_{e=1}^{m}\left(\frac{N_e L_e}{E_e A_e} + \alpha \Delta T_e L_e + e_{0,e}\right) n_{e,i} = \sum_{p}\left(r_{px,i}\Delta_{px} + r_{py,i}\Delta_{py}\right)" />
            <MathBlock tex="\implies \sum_{j=1}^{s} f_{ij} X_j = \delta_i^{\text{sup}} - \delta_{i0}^{\text{load}} - \delta_{i0}^{\text{temp}} - \delta_{i0}^{\text{err}}" />

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left font-mono text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                    <th className="py-1.5 pr-2">贅力</th>
                    <th className="py-1.5 pr-2 text-right">外力項 δ_load (mm)</th>
                    <th className="py-1.5 pr-2 text-right">溫差項 δ_temp (mm)</th>
                    <th className="py-1.5 pr-2 text-right">誤差項 δ_err (mm)</th>
                    <th className="py-1.5 pr-2 text-right">支承變位 δ_sup (mm)</th>
                    <th className="py-1.5 text-right">右式淨位移 RHS (mm)</th>
                  </tr>
                </thead>
                <tbody>
                  {gc.redundants.map((r, i) => (
                    <tr
                      key={r.symbol}
                      className="border-b border-slate-100 dark:border-slate-800/80"
                    >
                      <td className="py-1 pr-2 font-bold text-fuchsia-700 dark:text-fuchsia-400">
                        {r.symbol}
                      </td>
                      <td className="py-1 pr-2 text-right">{fmtNum(gc.deltaLoad[i] * 1000, 4)}</td>
                      <td className="py-1 pr-2 text-right">{fmtNum(gc.deltaTemp[i] * 1000, 4)}</td>
                      <td className="py-1 pr-2 text-right">{fmtNum(gc.deltaError[i] * 1000, 4)}</td>
                      <td className="py-1 pr-2 text-right">
                        {fmtNum(gc.deltaSupport[i] * 1000, 4)}
                      </td>
                      <td className="py-1 text-right font-semibold text-blue-700 dark:text-sky-400">
                        {fmtNum(gc.rhs[i] * 1000, 4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Explicit per-redundant term-by-term expansion formulas + diagram for verification */}
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                各贅力步驟解析圖與逐桿代入展開計算式（供逐項訂正核對）：
              </p>
              {gc.redundants.map((ri, i) => {
                const fiiTerms = gc.memberRows
                  .filter((row) => Math.abs(row.unitForces[i]) > 1e-5)
                  .map(
                    (row) =>
                      `\\frac{(${fmtNum(row.unitForces[i], 3)})^2(${fmtNum(row.length, 2)})}{${fmtNum(row.EA, 0)}}`
                  );
                const loadTerms = gc.memberRows
                  .filter((row) => Math.abs(row.n0 * row.unitForces[i]) > 1e-5)
                  .map(
                    (row) =>
                      `\\frac{(${fmtNum(row.n0, 2)})(${fmtNum(row.unitForces[i], 3)})(${fmtNum(row.length, 2)})}{${fmtNum(row.EA, 0)}}`
                  );
                const tempTerms = gc.memberRows
                  .filter((row) => Math.abs(row.tempStrainLen * row.unitForces[i]) > 1e-9)
                  .map(
                    (row) =>
                      `(${fmtNum(row.tempStrainLen * 1000, 3)})(${fmtNum(row.unitForces[i], 3)})`
                  );
                const errTerms = gc.memberRows
                  .filter((row) => Math.abs(row.errorLen * row.unitForces[i]) > 1e-9)
                  .map(
                    (row) =>
                      `(${fmtNum(row.errorLen * 1000, 3)})(${fmtNum(row.unitForces[i], 3)})`
                  );
                return (
                  <div
                    key={ri.symbol}
                    className="space-y-2 border-b border-slate-200/80 pb-3 last:border-b-0 last:pb-0 dark:border-slate-800"
                  >
                    <div className="font-mono text-[10.5px] font-bold text-fuchsia-700 dark:text-fuchsia-400">
                      第 {i + 1} 個贅力 {ri.symbol}（{ri.candidate.label}）
                    </div>
                    {renderSubSystemSvg({
                      mode: 'unit',
                      redundantIdx: i,
                      title: `步驟 3.${i + 1}：取贅力 ${ri.symbol} = 1 對應解析圖`,
                      subtitle: `∂U*/∂${ri.symbol} = δ_sup`,
                      compact: true,
                    })}
                    {fiiTerms.length > 0 && (
                      <MathBlock
                        tex={`f_{${i + 1}${i + 1}} = ${fiiTerms.join(' + ')} = ${fmtNum(gc.flexMatrix[i][i], 7)}\\;\\text{m/${fUnit}}`}
                      />
                    )}
                    {loadTerms.length > 0 && (
                      <MathBlock
                        tex={`\\delta_{${i + 1},0}^{\\text{load}} = ${loadTerms.join(' + ')} = ${fmtNum(gc.deltaLoad[i] * 1000, 4)}\\;\\text{mm}`}
                      />
                    )}
                    {tempTerms.length > 0 && (
                      <MathBlock
                        tex={`\\delta_{${i + 1},0}^{\\text{temp}} = ${tempTerms.join(' + ')} = ${fmtNum(gc.deltaTemp[i] * 1000, 4)}\\;\\text{mm}`}
                      />
                    )}
                    {errTerms.length > 0 && (
                      <MathBlock
                        tex={`\\delta_{${i + 1},0}^{\\text{err}} = ${errTerms.join(' + ')} = ${fmtNum(gc.deltaError[i] * 1000, 4)}\\;\\text{mm}`}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            <MathBlock
              tex={`${formatMatrixLatex(gc.flexMatrix, 6)} \\begin{bmatrix} ${gc.redundants
                .map((r) => r.symbol)
                .join(' \\\\ ')} \\end{bmatrix} = ${formatVectorLatex(gc.rhs, 6)}`}
            />
            <MathBlock
              tex={`\\implies \\mathbf{X} = ${formatVectorLatex(gc.solvedX, 3)}\\;\\text{${fUnit}}`}
            />
          </StepCard>
            </>
          )}

          {/* Step 4: Final AFD, Reactions & Member Axial Force Table */}
          <StepCard
            stepNum={gc.indeterminacy <= 3 ? 4 : 1}
            title="最終桿件軸力圖（AFD）、支承反力與平衡檢核"
          >
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>
                整體靜力平衡檢核：ΣFx = {fmtNum(gc.equilibriumResidual.sumFx, 5)}、ΣFy ={' '}
                {fmtNum(gc.equilibriumResidual.sumFy, 5)}、ΣMz ={' '}
                {fmtNum(gc.equilibriumResidual.sumMz, 5)}
              </span>
            </div>

            {renderFinalAfdSvg()}

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left font-mono text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                    <th className="py-1.5 pr-3">桿件</th>
                    {gc.indeterminacy <= 3 && (
                      <>
                        <th className="py-1.5 pr-3 text-right">N₀ ({fUnit})</th>
                        <th className="py-1.5 pr-3">疊加計算式 N₀ + Σn·X</th>
                      </>
                    )}
                    <th className="py-1.5 pr-3 text-right">最終軸力 N ({fUnit})</th>
                    <th className="py-1.5 pr-3">拉壓性質</th>
                    <th className="py-1.5 text-right">總變形量 ΔL (mm)</th>
                  </tr>
                </thead>
                <tbody>
                  {gc.memberRows.map((row) => {
                    const exprTerms = [fmtNum(row.n0, 2)];
                    row.unitForces.forEach((u, idx) => {
                      if (Math.abs(u) > 1e-4) {
                        exprTerms.push(`(${fmtNum(u, 3)})(${fmtNum(gc.solvedX[idx], 2)})`);
                      }
                    });
                    return (
                      <tr
                        key={row.memberId}
                        className="border-b border-slate-100 dark:border-slate-800/80"
                      >
                        <td className="py-1.5 pr-3 font-bold text-slate-900 dark:text-white">
                          {row.memberId}
                        </td>
                        {gc.indeterminacy <= 3 && (
                          <>
                            <td className="py-1.5 pr-3 text-right text-slate-500 dark:text-slate-400">
                              {fmtNum(row.n0, 3)}
                            </td>
                            <td className="py-1.5 pr-3 text-[10px] text-slate-600 dark:text-slate-400">
                              {exprTerms.join(' + ')}
                            </td>
                          </>
                        )}
                        <td className="py-1.5 pr-3 text-right font-semibold">
                          {fmtNum(row.finalForce, 3)}
                        </td>
                        <td className="py-1.5 pr-3">
                          <StateBadge state={row.state} />
                        </td>
                        <td className="py-1.5 text-right">
                          {fmtNum(row.totalElongation * 1000, 4)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </StepCard>
        </>
      )}
    </div>
  );
};
