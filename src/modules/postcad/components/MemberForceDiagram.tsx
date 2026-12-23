import React, { useState } from 'react';
import { FrameDef, FrameForceResult } from '../types/structural';

type ForceComponent = 'm3' | 'v2' | 'p';

interface MemberForceDiagramProps {
  frame: FrameDef;
  force: FrameForceResult;
  compact?: boolean;
}

const FORCE_META: Record<ForceComponent, { label: string; unit: string; short: string }> = {
  m3: { label: '主軸彎矩 M3', unit: 'kN·m', short: '彎矩 M3' },
  v2: { label: '主軸剪力 V2', unit: 'kN', short: '剪力 V2' },
  p: { label: '桿件軸力 P', unit: 'kN', short: '軸力 P' },
};

export const MemberForceDiagram: React.FC<MemberForceDiagramProps> = ({
  frame,
  force,
  compact = false,
}) => {
  const [component, setComponent] = useState<ForceComponent>('m3');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const stations = force.stations.length > 0
    ? force.stations
    : [
        { ratio: 0, dist: 0, p: force.maxP, v2: force.maxV2, m3: force.maxM3 },
        { ratio: 1, dist: frame.length, p: force.maxP, v2: force.maxV2, m3: -force.maxM3 },
      ];

  const values = stations.map((s) => s[component]);
  const absMax = Math.max(...values.map((v) => Math.abs(v)), 1);

  // SVG coordinate box
  const width = compact ? 300 : 520;
  const height = compact ? 156 : 210;
  const padL = 38;
  const padR = 20;
  const padT = 24;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const zeroY = padT + plotH / 2;

  const toX = (ratio: number) => padL + ratio * plotW;
  const toY = (val: number) => zeroY - (val / absMax) * (plotH * 0.44);

  // Build SVG path for curve & shaded fill back to zero line
  const points = stations.map((s) => ({
    x: toX(s.ratio),
    y: toY(s[component]),
    val: s[component],
    dist: s.dist,
    ratio: s.ratio,
    station: s,
  }));

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.length > 1
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${points[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`
      : '';

  // Find peak station
  let peakIdx = 0;
  for (let i = 1; i < points.length; i++) {
    if (Math.abs(points[i].val) > Math.abs(points[peakIdx].val)) {
      peakIdx = i;
    }
  }

  const activePoint = hoverIdx !== null ? points[hoverIdx] : points[peakIdx];
  const meta = FORCE_META[component];
  const strokeColor = component === 'm3' ? '#38bdf8' : component === 'v2' ? '#f59e0b' : '#10b981';

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-300">
          桿件內力分佈圖 · {meta.label}
        </span>
        <div className="flex items-center gap-0.5 rounded-md bg-[#090d16] p-0.5 border border-slate-800">
          {(['m3', 'v2', 'p'] as ForceComponent[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setComponent(key)}
              className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                component === key
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {FORCE_META[key].short}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-lg bg-[#090d16] border border-slate-800/90 p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto select-none"
          role="img"
          aria-label={`${frame.label} ${meta.label} 內力圖`}
        >
          {/* Subtle grid lines */}
          <line
            x1={padL}
            y1={padT}
            x2={width - padR}
            y2={padT}
            stroke="#1e293b"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <line
            x1={padL}
            y1={height - padB}
            x2={width - padR}
            y2={height - padB}
            stroke="#1e293b"
            strokeWidth="1"
            strokeDasharray="3 3"
          />

          {/* Zero axis (member neutral line) */}
          <line
            x1={padL}
            y1={zeroY}
            x2={width - padR}
            y2={zeroY}
            stroke="#475569"
            strokeWidth="1.5"
          />

          {/* Vertical tick guides at stations */}
          {points.map((pt, i) => (
            <line
              key={i}
              x1={pt.x}
              y1={padT}
              x2={pt.x}
              y2={height - padB}
              stroke="#1e293b"
              strokeWidth="1"
              opacity={hoverIdx === i ? 0.9 : 0.4}
            />
          ))}

          {/* Shaded area under diagram */}
          {areaPath && (
            <path d={areaPath} fill={strokeColor} fillOpacity="0.16" />
          )}

          {/* Force curve */}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
          )}

          {/* Y axis limit labels */}
          <text
            x={padL - 5}
            y={padT + 4}
            textAnchor="end"
            fill="#64748b"
            fontSize="9.5"
            fontFamily="JetBrains Mono, monospace"
          >
            +{absMax.toFixed(0)}
          </text>
          <text
            x={padL - 5}
            y={zeroY + 3}
            textAnchor="end"
            fill="#94a3b8"
            fontSize="9.5"
            fontFamily="JetBrains Mono, monospace"
          >
            0
          </text>
          <text
            x={padL - 5}
            y={height - padB + 3}
            textAnchor="end"
            fill="#64748b"
            fontSize="9.5"
            fontFamily="JetBrains Mono, monospace"
          >
            -{absMax.toFixed(0)}
          </text>

          {/* End node markers I -> J */}
          <text
            x={padL}
            y={height - 8}
            textAnchor="start"
            fill="#94a3b8"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
          >
            I 端 (0.0m)
          </text>
          <text
            x={padL + plotW / 2}
            y={height - 8}
            textAnchor="middle"
            fill="#64748b"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
          >
            {(frame.length / 2).toFixed(2)}m
          </text>
          <text
            x={width - padR}
            y={height - 8}
            textAnchor="end"
            fill="#94a3b8"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
          >
            J 端 ({frame.length.toFixed(2)}m)
          </text>

          {/* Station nodes & hover targets */}
          {points.map((pt, i) => {
            const isHighlighted = hoverIdx === i || (hoverIdx === null && i === peakIdx);
            return (
              <g key={i}>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isHighlighted ? 4.5 : 3}
                  fill={isHighlighted ? '#f8fafc' : strokeColor}
                  stroke={strokeColor}
                  strokeWidth="1.8"
                />
                <rect
                  x={pt.x - 18}
                  y={padT - 8}
                  width={36}
                  height={plotH + 16}
                  fill="transparent"
                  className="cursor-crosshair"
                  onMouseEnter={() => setHoverIdx(i)}
                  onMouseLeave={() => setHoverIdx(null)}
                />
              </g>
            );
          })}
        </svg>

        {/* Active Station Precision Readout */}
        {activePoint && (
          <div className="mt-1.5 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-300 px-1">
            <span className="text-slate-400">
              測站 x = {activePoint.dist.toFixed(2)} m ({Math.round(activePoint.ratio * 100)}% L)
            </span>
            <span className="font-semibold text-sky-300">
              {activePoint.val >= 0 ? '+' : ''}
              {activePoint.val.toFixed(1)} {meta.unit}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
