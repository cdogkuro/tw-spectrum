import React from 'react';
import { BarChart3 } from 'lucide-react';
import type {
  GeneralWindResult,
  WindCalculationResult,
  WindDirectionKey,
} from '../types/wind';

export interface WindChartsViewProps {
  result: WindCalculationResult;
  isDark: boolean;
}

function niceMax(values: number[]): number {
  const max = Math.max(0, ...values.map((v) => Math.abs(v)));
  if (max === 0) return 10;
  const pow = Math.pow(10, Math.floor(Math.log10(max)));
  const norm = max / pow;
  const mult = norm <= 1.2 ? 1.2 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return mult * pow;
}

function niceRange(values: number[]): [number, number] {
  const minVal = Math.min(0, ...values);
  const maxVal = Math.max(0, ...values);
  const absMax = Math.max(Math.abs(minVal), Math.abs(maxVal), 1);
  const step = niceMax([absMax]) / 4;
  const lo = minVal < 0 ? -Math.ceil(Math.abs(minVal) / step) * step : 0;
  const hi = maxVal > 0 ? Math.ceil(maxVal / step) * step : step;
  return [lo, hi];
}

const PressureProfileSvg: React.FC<{
  result: GeneralWindResult;
  directionKey: WindDirectionKey;
  title: string;
  isDark: boolean;
}> = ({ result, directionKey, title, isDark }) => {
  const levels = result.directions?.[directionKey]?.levels ?? [];
  const isSurface = result.calculation_method === 'surface';
  const zVals = levels.map((l) => l.z_top);
  const maxZ = Math.max(1, ...zVals);

  const allP = isSurface
    ? levels.map((l) => l.p_net)
    : levels.flatMap((l) => [
        l.p_windward_pos ?? l.p_windward,
        l.p_leeward_pos ?? l.p_leeward,
        l.p_windward_neg ?? l.p_windward,
        l.p_leeward_neg ?? l.p_leeward,
        l.p_net,
      ]);
  const [minP, maxP] = niceRange(allP);
  const spanP = Math.max(1e-6, maxP - minP);

  const W = 440;
  const H = 260;
  const pad = { top: 28, right: 20, bottom: 40, left: 52 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const xOf = (p: number) => pad.left + ((p - minP) / spanP) * plotW;
  const yOf = (z: number) => pad.top + plotH - (z / maxZ) * plotH;

  const gridColor = isDark ? '#334660' : '#e2e8f0';
  const axisColor = isDark ? '#94a3b8' : '#64748b';
  const tickColor = isDark ? '#cbd5e1' : '#475569';
  const textColor = isDark ? '#f1f5f9' : '#334155';
  const windwardColor = isDark ? '#38bdf8' : '#2563eb';
  const windwardNegColor = isDark ? '#7dd3fc' : '#60a5fa';
  const leewardColor = isDark ? '#34d399' : '#10b981';
  const netColor = isDark ? '#fb7185' : '#e11d48';

  const makePath = (pts: Array<[number, number]>) =>
    pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => minP + t * spanP);
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * maxZ);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-xs font-bold text-slate-900 dark:text-white">{title}</h4>
        <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-500 dark:text-slate-400">
          {!isSurface && (
            <>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-blue-600" />
                迎風面 p₁(±GCpi)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-600" />
                背風面 p₂(±GCpi)
              </span>
            </>
          )}
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-rose-600" />
            {isSurface ? '等效淨風壓' : '淨風壓 p₁−p₂'}
          </span>
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible">
        {/* Grid */}
        {xTicks.map((v, i) => (
          <g key={`x-${i}`}>
            <line x1={xOf(v)} y1={pad.top} x2={xOf(v)} y2={pad.top + plotH} stroke={gridColor} strokeDasharray="3 3" />
            <text x={xOf(v)} y={pad.top + plotH + 15} textAnchor="middle" fontSize="10" fill={tickColor}>
              {v.toFixed(0)}
            </text>
          </g>
        ))}
        {yTicks.map((v, i) => (
          <g key={`y-${i}`}>
            <line x1={pad.left} y1={yOf(v)} x2={pad.left + plotW} y2={yOf(v)} stroke={gridColor} strokeDasharray="3 3" />
            <text x={pad.left - 8} y={yOf(v) + 3} textAnchor="end" fontSize="10" fill={tickColor}>
              {v.toFixed(0)}
            </text>
          </g>
        ))}

        {/* Zero line */}
        {minP < 0 && maxP > 0 && (
          <line x1={xOf(0)} y1={pad.top} x2={xOf(0)} y2={pad.top + plotH} stroke={axisColor} strokeWidth="1.2" />
        )}

        {/* Axes */}
        <line x1={pad.left} y1={pad.top} x2={pad.left} y2={pad.top + plotH} stroke={axisColor} strokeWidth="1.15" />
        <line x1={pad.left} y1={pad.top + plotH} x2={pad.left + plotW} y2={pad.top + plotH} stroke={axisColor} strokeWidth="1.15" />

        {/* Series */}
        {!isSurface && (
          <>
            <path
              d={makePath(levels.map((l) => [xOf(l.p_windward_neg ?? l.p_windward), yOf(l.z_top)]))}
              fill="none"
              stroke={windwardNegColor}
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
            <path
              d={makePath(levels.map((l) => [xOf(l.p_leeward_neg ?? l.p_leeward), yOf(l.z_top)]))}
              fill="none"
              stroke={leewardColor}
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
            <path
              d={makePath(levels.map((l) => [xOf(l.p_windward_pos ?? l.p_windward), yOf(l.z_top)]))}
              fill="none"
              stroke={windwardColor}
              strokeWidth="2"
            />
            {levels.map((l, idx) => (
              <circle
                key={`pw-${idx}`}
                cx={xOf(l.p_windward_pos ?? l.p_windward)}
                cy={yOf(l.z_top)}
                r="3"
                fill={windwardColor}
              />
            ))}
            <path
              d={makePath(levels.map((l) => [xOf(l.p_leeward_pos ?? l.p_leeward), yOf(l.z_top)]))}
              fill="none"
              stroke={leewardColor}
              strokeWidth="2"
            />
            {levels.map((l, idx) => (
              <rect
                key={`pl-${idx}`}
                x={xOf(l.p_leeward_pos ?? l.p_leeward) - 2.5}
                y={yOf(l.z_top) - 2.5}
                width="5"
                height="5"
                fill={leewardColor}
              />
            ))}
          </>
        )}
        <path
          d={makePath(levels.map((l) => [xOf(l.p_net), yOf(l.z_top)]))}
          fill="none"
          stroke={netColor}
          strokeWidth="2.2"
        />
        {levels.map((l, idx) => (
          <circle key={`pn-${idx}`} cx={xOf(l.p_net)} cy={yOf(l.z_top)} r="3.2" fill={netColor} />
        ))}

        {/* Labels */}
        <text x={pad.left + plotW / 2} y={H - 6} textAnchor="middle" fontSize="11" fill={textColor}>
          設計風壓 (kgf/m²)
        </text>
        <text
          x={14}
          y={pad.top + plotH / 2}
          textAnchor="middle"
          fontSize="11"
          fill={textColor}
          transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
        >
          高度 z (m)
        </text>
      </svg>
    </div>
  );
};

const LevelForceSvg: React.FC<{
  result: WindCalculationResult;
  directionKey: WindDirectionKey;
  title: string;
  isDark: boolean;
}> = ({ result, directionKey, title, isDark }) => {
  const levels = result.directions?.[directionKey]?.levels ?? [];
  const cw = directionKey === 'primary' ? result.crosswind : result.crosswind_orthogonal;
  const tor = directionKey === 'primary' ? result.torsion : result.torsion_orthogonal;

  const cwByZ = new Map<number, number>();
  for (const lv of cw?.level_forces ?? []) {
    cwByZ.set(Number(lv.z_top.toFixed(4)), lv.W_Lz / 1000);
  }
  const torByZ = new Map<number, number>();
  for (const lv of tor?.level_torsion ?? []) {
    torByZ.set(Number(lv.z_top.toFixed(4)), (lv.M_Tz ?? lv.S_Tz ?? 0) / 1000);
  }

  const rows = levels.map((lv) => {
    const z = lv.z_top;
    const zKey = Number(z.toFixed(4));
    const wd = (('W_Dz' in lv ? lv.W_Dz : lv.S_Dz) ?? 0) / 1000;
    const wl = cwByZ.get(zKey) ?? 0;
    const mt = torByZ.get(zKey);
    return { z, wd, wl, mt };
  });

  const maxZ = Math.max(1, ...rows.map((r) => r.z));
  const maxForce = niceMax(rows.flatMap((r) => [r.wd, r.wl]));
  const torVals = rows.map((r) => r.mt).filter((v): v is number => v !== undefined);
  const maxTor = torVals.length > 0 ? niceMax(torVals) : 10;

  const W = 440;
  const H = 280;
  const pad = { top: 38, right: 20, bottom: 40, left: 52 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const xForce = (f: number) => pad.left + (Math.max(0, f) / maxForce) * plotW;
  const xTor = (m: number) => pad.left + (Math.max(0, m) / maxTor) * plotW;
  const yOf = (z: number) => pad.top + plotH - (z / maxZ) * plotH;

  const gridColor = isDark ? '#334660' : '#e2e8f0';
  const axisColor = isDark ? '#94a3b8' : '#64748b';
  const tickColor = isDark ? '#cbd5e1' : '#475569';
  const textColor = isDark ? '#f1f5f9' : '#334155';
  const torsionColor = isDark ? '#c4b5fd' : '#7c3aed';
  const barH = Math.max(3, Math.min(10, plotH / Math.max(rows.length * 2.8, 8)));

  const forceTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * maxForce);
  const torTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * maxTor);
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * maxZ);

  const torPts = rows
    .filter((r): r is { z: number; wd: number; wl: number; mt: number } => r.mt !== undefined)
    .map((r) => [xTor(r.mt), yOf(r.z)] as [number, number]);
  const torPath = torPts
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-bold text-slate-900 dark:text-white">{title}</h4>
        <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" />
            順風力
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs bg-rose-500" />
            橫風力
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rotate-45 bg-violet-500" />
            逐層扭矩
          </span>
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible">
        {/* Top torsion axis ticks */}
        {torVals.length > 0 &&
          torTicks.map((v, i) => (
            <text
              key={`t-${i}`}
              x={xTor(v)}
              y={pad.top - 8}
              textAnchor="middle"
              fontSize="9.5"
              fill={torsionColor}
            >
              {v.toFixed(0)}
            </text>
          ))}
        {torVals.length > 0 && (
          <text x={pad.left + plotW / 2} y={11} textAnchor="middle" fontSize="10" fill={torsionColor}>
            逐層扭矩 (tf-m)
          </text>
        )}

        {/* Force grid & ticks */}
        {forceTicks.map((v, i) => (
          <g key={`fx-${i}`}>
            <line
              x1={xForce(v)}
              y1={pad.top}
              x2={xForce(v)}
              y2={pad.top + plotH}
              stroke={gridColor}
              strokeDasharray="3 3"
            />
            <text x={xForce(v)} y={pad.top + plotH + 15} textAnchor="middle" fontSize="10" fill={tickColor}>
              {v.toFixed(1)}
            </text>
          </g>
        ))}

        {yTicks.map((v, i) => (
          <g key={`fy-${i}`}>
            <line
              x1={pad.left}
              y1={yOf(v)}
              x2={pad.left + plotW}
              y2={yOf(v)}
              stroke={gridColor}
              strokeDasharray="3 3"
              strokeOpacity="0.65"
            />
            <text x={pad.left - 8} y={yOf(v) + 3} textAnchor="end" fontSize="10" fill={tickColor}>
              {v.toFixed(0)}
            </text>
          </g>
        ))}

        <line x1={pad.left} y1={pad.top} x2={pad.left} y2={pad.top + plotH} stroke={axisColor} strokeWidth="1.15" />
        <line x1={pad.left} y1={pad.top + plotH} x2={pad.left + plotW} y2={pad.top + plotH} stroke={axisColor} strokeWidth="1.15" />
        <line x1={pad.left} y1={pad.top} x2={pad.left + plotW} y2={pad.top} stroke={torsionColor} strokeOpacity="0.6" />

        {/* Horizontal bars */}
        {rows.map((r, idx) => (
          <g key={`bar-${idx}`}>
            <rect
              x={pad.left}
              y={yOf(r.z)}
              width={Math.max(0, xForce(r.wd) - pad.left)}
              height={barH}
              fill="#2563eb"
              fillOpacity="0.85"
            />
            <rect
              x={pad.left}
              y={yOf(r.z) - barH}
              width={Math.max(0, xForce(r.wl) - pad.left)}
              height={barH}
              fill="#f43f5e"
              fillOpacity="0.85"
            />
          </g>
        ))}

        {/* Torsion overlay */}
        {torPts.length > 0 && (
          <>
            <path d={torPath} fill="none" stroke={torsionColor} strokeWidth="1.8" />
            {torPts.map(([x, y], i) => (
              <polygon
                key={`td-${i}`}
                points={`${x},${y - 3.5} ${x + 3.5},${y} ${x},${y + 3.5} ${x - 3.5},${y}`}
                fill={torsionColor}
              />
            ))}
          </>
        )}

        <text x={pad.left + plotW / 2} y={H - 6} textAnchor="middle" fontSize="11" fill={textColor}>
          逐層剪力 (tf)
        </text>
        <text
          x={14}
          y={pad.top + plotH / 2}
          textAnchor="middle"
          fontSize="11"
          fill={textColor}
          transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
        >
          高度 z (m)
        </text>
      </svg>
    </div>
  );
};

const BaseComparisonSvg: React.FC<{
  result: WindCalculationResult;
  directionKey: WindDirectionKey;
  title: string;
  isDark: boolean;
}> = ({ result, directionKey, title, isDark }) => {
  const dir = result.directions?.[directionKey];
  const cw = directionKey === 'primary' ? result.crosswind : result.crosswind_orthogonal;
  const tor = directionKey === 'primary' ? result.torsion : result.torsion_orthogonal;

  const vd = dir?.base_shear_D !== undefined ? dir.base_shear_D / 1000 : null;
  const vl = cw?.base_shear_L !== null && cw?.base_shear_L !== undefined ? cw.base_shear_L / 1000 : null;
  const mt = tor?.base_torsion !== null && tor?.base_torsion !== undefined ? tor.base_torsion / 1000 : null;

  const maxShear = niceMax([vd ?? 0, vl ?? 0]);
  const maxTor = niceMax([mt ?? 0]);

  const W = 440;
  const H = 220;
  const pad = { top: 26, right: 62, bottom: 36, left: 54 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const yShear = (v: number) => pad.top + plotH - (Math.max(0, v) / maxShear) * plotH;
  const yTor = (v: number) => pad.top + plotH - (Math.max(0, v) / maxTor) * plotH;

  const gridColor = isDark ? '#334660' : '#e2e8f0';
  const axisColor = isDark ? '#94a3b8' : '#64748b';
  const tickColor = isDark ? '#cbd5e1' : '#475569';
  const textColor = isDark ? '#f1f5f9' : '#334155';
  const torsionColor = isDark ? '#c4b5fd' : '#7c3aed';

  const barW = 54;
  const xD = pad.left + plotW * 0.22 - barW / 2;
  const xL = pad.left + plotW * 0.56 - barW / 2;
  const xT = pad.left + plotW * 0.86;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
      <h4 className="mb-2 text-xs font-bold text-slate-900 dark:text-white">{title}</h4>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible">
        {[0, 0.25, 0.5, 0.75, 1].map((t, i) => {
          const y = pad.top + plotH * (1 - t);
          return (
            <g key={i}>
              <line x1={pad.left} y1={y} x2={pad.left + plotW} y2={y} stroke={gridColor} strokeDasharray="3 3" />
              <text x={pad.left - 8} y={y + 3} textAnchor="end" fontSize="10" fill={tickColor}>
                {(t * maxShear).toFixed(0)}
              </text>
              <text x={pad.left + plotW + 8} y={y + 3} textAnchor="start" fontSize="10" fill={torsionColor}>
                {(t * maxTor).toFixed(0)}
              </text>
            </g>
          );
        })}

        <line x1={pad.left} y1={pad.top} x2={pad.left} y2={pad.top + plotH} stroke={axisColor} strokeWidth="1.15" />
        <line x1={pad.left} y1={pad.top + plotH} x2={pad.left + plotW} y2={pad.top + plotH} stroke={axisColor} strokeWidth="1.15" />
        <line x1={pad.left + plotW} y1={pad.top} x2={pad.left + plotW} y2={pad.top + plotH} stroke={torsionColor} strokeWidth="1.15" />

        {/* VD bar */}
        <rect
          x={xD}
          y={yShear(vd ?? 0)}
          width={barW}
          height={pad.top + plotH - yShear(vd ?? 0)}
          rx="4"
          fill="#2563eb"
        />
        <text x={xD + barW / 2} y={yShear(vd ?? 0) - 6} textAnchor="middle" fontSize="10.5" fontWeight="600" fill={textColor}>
          {vd !== null ? `${vd.toFixed(1)}` : '不適用'}
        </text>
        <text x={xD + barW / 2} y={pad.top + plotH + 16} textAnchor="middle" fontSize="10.5" fill={textColor}>
          順風向 V_D
        </text>

        {/* VL bar */}
        <rect
          x={xL}
          y={yShear(vl ?? 0)}
          width={barW}
          height={pad.top + plotH - yShear(vl ?? 0)}
          rx="4"
          fill="#f43f5e"
        />
        <text x={xL + barW / 2} y={yShear(vl ?? 0) - 6} textAnchor="middle" fontSize="10.5" fontWeight="600" fill={textColor}>
          {vl !== null ? `${vl.toFixed(1)}` : '不適用'}
        </text>
        <text x={xL + barW / 2} y={pad.top + plotH + 16} textAnchor="middle" fontSize="10.5" fill={textColor}>
          橫風向 V_L
        </text>

        {/* Torsion marker */}
        <line x1={xT} y1={pad.top + plotH} x2={xT} y2={yTor(mt ?? 0)} stroke={torsionColor} strokeWidth="2.5" strokeDasharray="3 2" />
        <polygon
          points={`${xT},${yTor(mt ?? 0) - 6} ${xT + 6},${yTor(mt ?? 0)} ${xT},${yTor(mt ?? 0) + 6} ${xT - 6},${yTor(mt ?? 0)}`}
          fill={torsionColor}
        />
        <text x={xT} y={yTor(mt ?? 0) - 10} textAnchor="middle" fontSize="10.5" fontWeight="600" fill={torsionColor}>
          {mt !== null ? `${mt.toFixed(1)}` : '不適用'}
        </text>
        <text x={xT} y={pad.top + plotH + 16} textAnchor="middle" fontSize="10.5" fill={torsionColor}>
          扭矩 T
        </text>

        <text
          x={14}
          y={pad.top + plotH / 2}
          textAnchor="middle"
          fontSize="10"
          fill={textColor}
          transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
        >
          基底剪力 (tf)
        </text>
        <text
          x={W - 10}
          y={pad.top + plotH / 2}
          textAnchor="middle"
          fontSize="10"
          fill={torsionColor}
          transform={`rotate(90 ${W - 10} ${pad.top + plotH / 2})`}
        >
          基底扭矩 (tf-m)
        </text>
      </svg>
    </div>
  );
};

export const WindChartsView: React.FC<WindChartsViewProps> = ({ result, isDark }) => {
  if (result.method === 'general' && result.open_structure) {
    const forceTf = (result.open_force?.F ?? 0) / 1000;
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <BarChart3 className="h-4 w-4 text-blue-600 dark:text-sky-400" />
          <span>式 (2.4) 開放式建築物設計風力</span>
        </div>
        <div className="flex flex-col items-center justify-center rounded-lg border border-slate-100 bg-slate-50/70 py-10 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="text-xs text-slate-500 dark:text-slate-400">設計風力 F = q(zAc)·G·Cf·Ac</div>
          <div className="mt-2 font-mono text-3xl font-bold text-blue-700 dark:text-sky-400">
            {forceTf.toFixed(2)} tf
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400">
            ({(result.open_force?.F ?? 0).toLocaleString('en-US', { maximumFractionDigits: 1 })} kgf)
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {result.method === 'general' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <PressureProfileSvg
            result={result}
            directionKey="primary"
            title="X 向來風｜逐層風壓分布"
            isDark={isDark}
          />
          <PressureProfileSvg
            result={result}
            directionKey="orthogonal"
            title="Y 向來風｜逐層風壓分布"
            isDark={isDark}
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <LevelForceSvg
          result={result}
          directionKey="primary"
          title="X 向來風｜逐層設計風力與扭矩"
          isDark={isDark}
        />
        <LevelForceSvg
          result={result}
          directionKey="orthogonal"
          title="Y 向來風｜逐層設計風力與扭矩"
          isDark={isDark}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <BaseComparisonSvg
          result={result}
          directionKey="primary"
          title="X 向來風｜基底設計力比較"
          isDark={isDark}
        />
        <BaseComparisonSvg
          result={result}
          directionKey="orthogonal"
          title="Y 向來風｜基底設計力比較"
          isDark={isDark}
        />
      </div>
    </div>
  );
};
