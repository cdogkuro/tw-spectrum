import React, { useRef, useState } from 'react';
import { formatForce, formatMoment, formatStress, KN_PER_TF } from '../engine/steelDesignEngine';
import {
  BasePlate3DObliqueGroup,
  BASE_PLATE_3D_PRESETS,
  type BasePlate3DCamera,
  type BasePlate3DPresetId,
  type BasePlateViewMode,
} from './BasePlate3DObliqueGroup';
import type {
  CustomAnchorCoord,
  CustomBoltCoord,
  SteelBasePlateInput,
  SteelBasePlateResult,
  SteelConnectionInput,
  SteelConnectionResult,
  SteelMemberInput,
  SteelMemberResult,
  SteelRbsInput,
  SteelRbsResult,
  SteelUnitSystem,
} from '../types/steel';

export { BASE_PLATE_3D_PRESETS };
export type { BasePlate3DCamera, BasePlate3DPresetId, BasePlateViewMode };

interface ThemePalette {
  bg: string;
  grid: string;
  steelFill: string;
  steelStroke: string;
  accent: string;
  accentFill: string;
  ink: string;
  muted: string;
  ok: string;
  warn: string;
  ng: string;
  concreteFill: string;
  concreteStroke: string;
}

function getPalette(isDark: boolean): ThemePalette {
  if (isDark) {
    return {
      bg: '#090c10',
      grid: '#2a3c54',
      steelFill: '#1e2c40',
      steelStroke: '#38bdf8',
      accent: '#38bdf8',
      accentFill: 'rgba(56, 189, 248, 0.14)',
      ink: '#f8fafc',
      muted: '#cbd5e1',
      ok: '#10b981',
      warn: '#f59e0b',
      ng: '#ef4444',
      concreteFill: '#151c27',
      concreteStroke: '#7a90ad',
    };
  }
  return {
    bg: '#f8fafc',
    grid: '#e2e8f0',
    steelFill: '#dbeafe',
    steelStroke: '#1d4ed8',
    accent: '#2563eb',
    accentFill: 'rgba(37, 99, 235, 0.10)',
    ink: '#0f172a',
    muted: '#64748b',
    ok: '#059669',
    warn: '#d97706',
    ng: '#dc2626',
    concreteFill: '#f1f5f9',
    concreteStroke: '#94a3b8',
  };
}

/** 1A. Cross Section CAD Blueprint (H-Shape or BOX) */
export const SteelSectionSvg: React.FC<{
  result: SteelMemberResult;
  isDark: boolean;
}> = ({ result, isDark }) => {
  const c = getPalette(isDark);
  const { section } = result;
  const W = 280;
  const H = 260;
  const maxDim = Math.max(section.dMm, section.bfMm, 1);
  const scale = 152 / maxDim;
  const cx = W / 2;
  const cy = H / 2 + 4;
  const drawH = section.dMm * scale;
  const drawB = section.bfMm * scale;
  const drawTf = Math.max(section.tfMm * scale, 5);
  const drawTw = Math.max(section.twMm * scale, 4);

  const x0 = cx - drawB / 2;
  const y0 = cy - drawH / 2;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full select-none">
      <rect width={W} height={H} fill={c.bg} rx={4} />
      {/* Subtle CAD centerlines */}
      <line x1={22} y1={cy} x2={W - 22} y2={cy} stroke={c.grid} strokeDasharray="5 4" strokeWidth={1} />
      <line x1={cx} y1={24} x2={cx} y2={H - 22} stroke={c.grid} strokeDasharray="5 4" strokeWidth={1} />
      <text x={W - 24} y={cy - 5} fill={c.muted} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="end">X</text>
      <text x={cx + 6} y={32} fill={c.muted} fontSize={9.5} fontFamily="JetBrains Mono, monospace">Y</text>

      {section.category === 'BOX' ? (
        <g>
          <rect
            x={x0}
            y={y0}
            width={drawB}
            height={drawH}
            fill={c.steelFill}
            stroke={c.steelStroke}
            strokeWidth={1.8}
          />
          <rect
            x={x0 + drawTw}
            y={y0 + drawTf}
            width={Math.max(drawB - 2 * drawTw, 6)}
            height={Math.max(drawH - 2 * drawTf, 6)}
            fill={c.bg}
            stroke={c.steelStroke}
            strokeWidth={1.3}
          />
        </g>
      ) : section.category === 'PIPE' ? (
        <g>
          <circle
            cx={cx}
            cy={cy}
            r={drawH / 2}
            fill={c.steelFill}
            stroke={c.steelStroke}
            strokeWidth={1.8}
          />
          <circle
            cx={cx}
            cy={cy}
            r={Math.max(drawH / 2 - drawTw, 4)}
            fill={c.bg}
            stroke={c.steelStroke}
            strokeWidth={1.3}
          />
        </g>
      ) : section.category === 'C' ? (
        <path
          d={[
            `M ${x0} ${y0}`,
            `H ${x0 + drawB}`,
            `V ${y0 + drawTf}`,
            `H ${x0 + drawTw}`,
            `V ${y0 + drawH - drawTf}`,
            `H ${x0 + drawB}`,
            `V ${y0 + drawH}`,
            `H ${x0}`,
            'Z',
          ].join(' ')}
          fill={c.steelFill}
          stroke={c.steelStroke}
          strokeWidth={1.8}
          strokeLinejoin="miter"
        />
      ) : section.category === 'L' ? (
        <path
          d={[
            `M ${x0} ${y0}`,
            `H ${x0 + drawTw}`,
            `V ${y0 + drawH - drawTf}`,
            `H ${x0 + drawB}`,
            `V ${y0 + drawH}`,
            `H ${x0}`,
            'Z',
          ].join(' ')}
          fill={c.steelFill}
          stroke={c.steelStroke}
          strokeWidth={1.8}
          strokeLinejoin="miter"
        />
      ) : section.category === 'WT' ? (
        <path
          d={[
            `M ${x0} ${y0}`,
            `H ${x0 + drawB}`,
            `V ${y0 + drawTf}`,
            `H ${cx + drawTw / 2}`,
            `V ${y0 + drawH}`,
            `H ${cx - drawTw / 2}`,
            `V ${y0 + drawTf}`,
            `H ${x0}`,
            'Z',
          ].join(' ')}
          fill={c.steelFill}
          stroke={c.steelStroke}
          strokeWidth={1.8}
          strokeLinejoin="miter"
        />
      ) : (
        <path
          d={[
            `M ${x0} ${y0}`,
            `H ${x0 + drawB}`,
            `V ${y0 + drawTf}`,
            `H ${cx + drawTw / 2}`,
            `V ${y0 + drawH - drawTf}`,
            `H ${x0 + drawB}`,
            `V ${y0 + drawH}`,
            `H ${x0}`,
            `V ${y0 + drawH - drawTf}`,
            `H ${cx - drawTw / 2}`,
            `V ${y0 + drawTf}`,
            `H ${x0}`,
            'Z',
          ].join(' ')}
          fill={c.steelFill}
          stroke={c.steelStroke}
          strokeWidth={1.8}
          strokeLinejoin="miter"
        />
      )}

      {/* Dimension: bf (top) */}
      <line x1={x0} y1={y0 - 16} x2={x0 + drawB} y2={y0 - 16} stroke={c.muted} strokeWidth={1} />
      <line x1={x0} y1={y0 - 20} x2={x0} y2={y0 - 12} stroke={c.muted} strokeWidth={1} />
      <line x1={x0 + drawB} y1={y0 - 20} x2={x0 + drawB} y2={y0 - 12} stroke={c.muted} strokeWidth={1} />
      <text x={cx} y={y0 - 21} fill={c.ink} fontSize={10} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
        B={section.bfMm} mm
      </text>

      {/* Dimension: d (left) */}
      <line x1={x0 - 16} y1={y0} x2={x0 - 16} y2={y0 + drawH} stroke={c.muted} strokeWidth={1} />
      <line x1={x0 - 20} y1={y0} x2={x0 - 12} y2={y0} stroke={c.muted} strokeWidth={1} />
      <line x1={x0 - 20} y1={y0 + drawH} x2={x0 - 12} y2={y0 + drawH} stroke={c.muted} strokeWidth={1} />
      <text
        x={x0 - 22}
        y={cy}
        fill={c.ink}
        fontSize={10}
        fontFamily="JetBrains Mono, monospace"
        textAnchor="middle"
        transform={`rotate(-90 ${x0 - 22} ${cy})`}
      >
        H={section.dMm} mm
      </text>

      {/* Thickness callout */}
      <text x={cx} y={H - 10} fill={c.muted} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
        {section.category === 'BOX' || section.category === 'PIPE' || section.category === 'L'
          ? `t=${section.twMm}mm · ${section.weightKgPerM.toFixed(1)} kg/m`
          : `tw=${section.twMm} · tf=${section.tfMm}mm · ${section.weightKgPerM.toFixed(1)} kg/m`}
      </text>
    </svg>
  );
};

/** 1B. P-Mx Interaction Curve SVG */
export const MemberPmChartSvg: React.FC<{
  input: SteelMemberInput;
  result: SteelMemberResult;
  unit: SteelUnitSystem;
  isDark: boolean;
}> = ({ input, result, unit, isDark }) => {
  const c = getPalette(isDark);
  const W = 380;
  const H = 260;
  const padL = 56;
  const padR = 20;
  const padT = 26;
  const padB = 38;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const scaleF = 1 / KN_PER_TF;
  const maxM = Math.max(result.mcxKNm, Math.abs(input.muxKNm) * 1.15, 10) * scaleF;
  const maxP = Math.max(result.pcKN, Math.abs(input.puKN) * 1.15, 10) * scaleF;

  const sx = (mDisp: number) => padL + (mDisp / maxM) * plotW;
  const sy = (pDisp: number) => padT + plotH - (pDisp / maxP) * plotH;

  const polyPts = result.pmCurve
    .map((pt) => `${sx(pt.mxKNm * scaleF).toFixed(1)},${sy(pt.pKN * scaleF).toFixed(1)}`)
    .join(' ');
  const fillPts = `${padL},${padT + plotH} ${polyPts} ${padL},${sy(result.pcKN * scaleF).toFixed(1)}`;

  const demX = sx(Math.abs(input.muxKNm) * scaleF);
  const demY = sy(Math.abs(input.puKN) * scaleF);
  const ptColor = result.pmmRatio <= 1.0 ? c.ok : c.ng;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full select-none">
      <rect width={W} height={H} fill={c.bg} rx={4} />
      {/* Grid */}
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <g key={f}>
          <line x1={padL} y1={padT + plotH * (1 - f)} x2={W - padR} y2={padT + plotH * (1 - f)} stroke={c.grid} strokeWidth={1} />
          <line x1={padL + plotW * f} y1={padT} x2={padL + plotW * f} y2={padT + plotH} stroke={c.grid} strokeWidth={1} />
        </g>
      ))}
      {/* Axes */}
      <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke={c.muted} strokeWidth={1.2} />
      <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke={c.muted} strokeWidth={1.2} />

      {/* Envelope */}
      <polygon points={fillPts} fill={c.accentFill} />
      <polyline points={polyPts} fill="none" stroke={c.accent} strokeWidth={2.2} />

      {/* Vector from origin to demand */}
      <line x1={padL} y1={padT + plotH} x2={demX} y2={demY} stroke={ptColor} strokeWidth={1.2} strokeDasharray="4 3" />
      <circle cx={demX} cy={demY} r={5} fill={ptColor} stroke={c.bg} strokeWidth={1.5} />

      {/* Labels */}
      <text x={padL + 6} y={16} fill={c.ink} fontSize={10.5} fontWeight={700}>
        P-Mx 壓彎互制包絡圖 ({result.pmmFormula})
      </text>
      <text x={W - padR} y={16} fill={ptColor} fontSize={10.5} fontFamily="JetBrains Mono, monospace" fontWeight={700} textAnchor="end">
        PMM = {result.pmmRatio.toFixed(3)}
      </text>

      {/* Axis ticks */}
      <text x={padL - 6} y={padT + 4} fill={c.muted} fontSize={9} fontFamily="JetBrains Mono, monospace" textAnchor="end">
        {maxP.toFixed(0)}
      </text>
      <text x={padL - 6} y={padT + plotH / 2 + 3} fill={c.muted} fontSize={9} fontFamily="JetBrains Mono, monospace" textAnchor="end">
        {(maxP / 2).toFixed(0)}
      </text>
      <text x={padL - 6} y={padT + plotH + 3} fill={c.muted} fontSize={9} fontFamily="JetBrains Mono, monospace" textAnchor="end">
        0
      </text>
      <text x={padL + plotW / 2} y={H - 8} fill={c.muted} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
        強軸彎矩 Mx (tonf·m)
      </text>
      <text
        x={14}
        y={padT + plotH / 2}
        fill={c.muted}
        fontSize={9.5}
        fontFamily="JetBrains Mono, monospace"
        textAnchor="middle"
        transform={`rotate(-90 14 ${padT + plotH / 2})`}
      >
        軸力 P (tonf)
      </text>
      <text x={W - padR} y={padT + plotH + 14} fill={c.muted} fontSize={9} fontFamily="JetBrains Mono, monospace" textAnchor="end">
        {maxM.toFixed(0)}
      </text>
    </svg>
  );
};

/** 1C. Lateral-Torsional Buckling (LTB) Curve SVG */
export const MemberLtbChartSvg: React.FC<{
  input: SteelMemberInput;
  result: SteelMemberResult;
  unit: SteelUnitSystem;
  isDark: boolean;
}> = ({ input, result, unit, isDark }) => {
  const c = getPalette(isDark);
  const W = 380;
  const H = 260;
  const padL = 56;
  const padR = 20;
  const padT = 26;
  const padB = 38;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const scaleF = 1 / KN_PER_TF;
  const maxLb = Math.max(result.ltbCurve[result.ltbCurve.length - 1]?.lbM ?? 6, 1);
  const maxMc = Math.max(...result.ltbCurve.map((p) => p.mcKNm), Math.abs(input.muxKNm) * 1.15, 10) * scaleF * 1.08;

  const sx = (lb: number) => padL + (lb / maxLb) * plotW;
  const sy = (mcDisp: number) => padT + plotH - (mcDisp / maxMc) * plotH;

  const pts = result.ltbCurve
    .map((p) => `${sx(p.lbM).toFixed(1)},${sy(p.mcKNm * scaleF).toFixed(1)}`)
    .join(' ');
  const lpX = sx(Math.min(result.lpM, maxLb));
  const lrX = sx(Math.min(result.lrM, maxLb));
  const demX = sx(Math.min(input.lbM, maxLb));
  const demY = sy(Math.abs(input.muxKNm) * scaleF);
  const capY = sy(result.mcxKNm * scaleF);
  const ptColor = result.flexXRatio <= 1.0 ? c.ok : c.ng;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full select-none">
      <rect width={W} height={H} fill={c.bg} rx={4} />
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <line key={f} x1={padL} y1={padT + plotH * (1 - f)} x2={W - padR} y2={padT + plotH * (1 - f)} stroke={c.grid} strokeWidth={1} />
      ))}

      {/* Lp and Lr vertical markers */}
      <line x1={lpX} y1={padT} x2={lpX} y2={padT + plotH} stroke={c.ok} strokeDasharray="3 3" strokeWidth={1.1} />
      <text x={lpX + 3} y={padT + 12} fill={c.ok} fontSize={8.5} fontFamily="JetBrains Mono, monospace">
        Lp={result.lpM.toFixed(1)}m
      </text>
      {result.lrM < maxLb && (
        <>
          <line x1={lrX} y1={padT} x2={lrX} y2={padT + plotH} stroke={c.warn} strokeDasharray="3 3" strokeWidth={1.1} />
          <text x={lrX + 3} y={padT + 24} fill={c.warn} fontSize={8.5} fontFamily="JetBrains Mono, monospace">
            Lr={result.lrM.toFixed(1)}m
          </text>
        </>
      )}

      {/* Axes */}
      <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke={c.muted} strokeWidth={1.2} />
      <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke={c.muted} strokeWidth={1.2} />

      {/* Curve */}
      <polyline points={pts} fill="none" stroke={c.accent} strokeWidth={2.2} />

      {/* Current Lb vertical line and demand point */}
      <line x1={demX} y1={capY} x2={demX} y2={padT + plotH} stroke={c.muted} strokeDasharray="2 2" strokeWidth={1} />
      <circle cx={demX} cy={capY} r={3.5} fill={c.accent} />
      <circle cx={demX} cy={demY} r={5} fill={ptColor} stroke={c.bg} strokeWidth={1.5} />

      <text x={padL + 6} y={16} fill={c.ink} fontSize={10.5} fontWeight={700}>
        側向扭轉挫屈曲線 (LTB · Cb={input.cb.toFixed(2)})
      </text>
      <text x={W - padR} y={16} fill={ptColor} fontSize={10.5} fontFamily="JetBrains Mono, monospace" fontWeight={700} textAnchor="end">
        {result.ltbZone}
      </text>

      <text x={padL - 6} y={padT + 4} fill={c.muted} fontSize={9} fontFamily="JetBrains Mono, monospace" textAnchor="end">
        {maxMc.toFixed(0)}
      </text>
      <text x={padL - 6} y={padT + plotH + 3} fill={c.muted} fontSize={9} fontFamily="JetBrains Mono, monospace" textAnchor="end">
        0
      </text>
      <text x={padL + plotW / 2} y={H - 8} fill={c.muted} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
        無側撐長度 Lb (m)
      </text>
      <text x={W - padR} y={padT + plotH + 14} fill={c.muted} fontSize={9} fontFamily="JetBrains Mono, monospace" textAnchor="end">
        {maxLb.toFixed(1)}m
      </text>
    </svg>
  );
};

/** 2. Beam-Column RBS Moment Connection CAD Elevation & Top Flange Cutout */
export const RbsConnectionSvg: React.FC<{
  input: SteelRbsInput;
  result: SteelRbsResult;
  unit: SteelUnitSystem;
  isDark: boolean;
}> = ({ input, result, unit, isDark }) => {
  const c = getPalette(isDark);
  const W = 720;
  const H = 310;
  const colX = 110;
  const colW = 110;
  const beamY = 66;
  const beamH = 128;
  const beamStartX = colX + colW;
  const beamEndX = 655;
  const flgH = 14;

  // Map RBS a, b, c visually
  const scaleX = 0.34;
  const aPx = Math.min(Math.max(input.rbsAMm * scaleX, 34), 95);
  const bPx = Math.min(Math.max(input.rbsBMm * scaleX, 85), 210);
  const shPx = aPx + bPx / 2;

  const isRbs = input.connectionType === 'RBS';

  // Top Flange Plan View box (bottom half)
  const planY = 232;
  const planH = 52;
  const cutDepthPx = isRbs ? Math.min(Math.max((input.rbsCMm / result.beamSection.bfMm) * planH * 1.4, 8), 18) : 0;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full select-none">
      <rect width={W} height={H} fill={c.bg} rx={4} />

      {/* Title */}
      <text x={16} y={22} fill={c.ink} fontSize={11.5} fontWeight={700}>
        {isRbs ? 'RBS 削骨式梁柱抗彎剛接工程詳圖（台灣規範 §13.4.5）' : '全滲透焊接梁柱剛接詳圖（WUF-W）'}
      </text>
      <text x={W - 16} y={22} fill={result.overallPass ? c.ok : c.ng} fontSize={11} fontFamily="JetBrains Mono, monospace" fontWeight={700} textAnchor="end">
        SCWB = {result.scwbRatio.toFixed(2)} {result.scwbOk ? '≥ 1.0 OK' : '< 1.0 NG'} · PZ = {result.pzRatio.toFixed(2)}
      </text>

      {/* Column */}
      <rect x={colX} y={36} width={colW} height={184} fill={c.steelFill} stroke={c.steelStroke} strokeWidth={1.6} />
      {/* Column inner walls */}
      <line x1={colX + 12} y1={36} x2={colX + 12} y2={220} stroke={c.steelStroke} strokeWidth={1} strokeOpacity={0.55} />
      <line x1={colX + colW - 12} y1={36} x2={colX + colW - 12} y2={220} stroke={c.steelStroke} strokeWidth={1} strokeOpacity={0.55} />

      {/* Continuity plates / Internal diaphragms */}
      <rect x={colX + 12} y={beamY} width={colW - 24} height={flgH} fill={c.accent} fillOpacity={0.35} stroke={c.accent} strokeWidth={1.2} />
      <rect x={colX + 12} y={beamY + beamH - flgH} width={colW - 24} height={flgH} fill={c.accent} fillOpacity={0.35} stroke={c.accent} strokeWidth={1.2} />
      <text x={colX + colW / 2} y={beamY + beamH / 2 + 4} fill={c.ink} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
        PZ (tpz)
      </text>

      {/* Beam elevation */}
      <rect x={beamStartX} y={beamY} width={beamEndX - beamStartX} height={beamH} fill={c.steelFill} fillOpacity={0.5} stroke={c.steelStroke} strokeWidth={1.4} />
      {/* Beam top & bottom flanges */}
      <rect x={beamStartX} y={beamY} width={beamEndX - beamStartX} height={flgH} fill={c.steelFill} stroke={c.steelStroke} strokeWidth={1.6} />
      <rect x={beamStartX} y={beamY + beamH - flgH} width={beamEndX - beamStartX} height={flgH} fill={c.steelFill} stroke={c.steelStroke} strokeWidth={1.6} />

      {/* CJP Flange welds */}
      <polygon points={`${beamStartX},${beamY} ${beamStartX + 9},${beamY} ${beamStartX},${beamY + flgH}`} fill={c.warn} />
      <polygon points={`${beamStartX},${beamY + beamH} ${beamStartX + 9},${beamY + beamH} ${beamStartX},${beamY + beamH - flgH}`} fill={c.warn} />

      {/* Web shear tab or CJP */}
      <rect x={beamStartX} y={beamY + flgH + 10} width={34} height={beamH - 2 * flgH - 20} fill={c.accentFill} stroke={c.accent} strokeWidth={1.1} />
      {input.webConnType === 'BOLTED' &&
        Array.from({ length: Math.min(input.webBoltCount, 6) }).map((_, i, arr) => {
          const span = beamH - 2 * flgH - 36;
          const by = beamY + flgH + 18 + (arr.length > 1 ? (span * i) / (arr.length - 1) : span / 2);
          return <circle key={i} cx={beamStartX + 19} cy={by} r={3.5} fill={c.ink} />;
        })}

      {/* RBS highlight zone on elevation */}
      {isRbs && (
        <g>
          <rect
            x={beamStartX + aPx}
            y={beamY - 2}
            width={bPx}
            height={beamH + 4}
            fill="none"
            stroke={c.warn}
            strokeWidth={1.3}
            strokeDasharray="4 3"
          />
          <line
            x1={beamStartX + shPx}
            y1={beamY - 18}
            x2={beamStartX + shPx}
            y2={beamY + beamH + 14}
            stroke={c.warn}
            strokeWidth={1.4}
            strokeDasharray="5 3"
          />
          <text x={beamStartX + shPx} y={beamY - 22} fill={c.warn} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle" fontWeight={700}>
            塑鉸中心 sh={result.shMm.toFixed(0)}mm · Mpr={formatMoment(result.mprKNm, unit, 0)}
          </text>
        </g>
      )}

      {/* Column face moment callout */}
      <text x={beamStartX + 8} y={beamY + beamH + 18} fill={c.accent} fontSize={9.5} fontFamily="JetBrains Mono, monospace">
        柱面 Mf={formatMoment(result.mfKNm, unit, 0)} · VRBS={formatForce(result.vRbsKN, unit, 0)}
      </text>

      {/* Column & Beam Section Labels */}
      <text x={colX + colW / 2} y={52} fill={c.ink} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
        {result.colSection.name}
      </text>
      <text x={beamEndX - 8} y={beamY + beamH / 2 + 4} fill={c.ink} fontSize={10} fontFamily="JetBrains Mono, monospace" textAnchor="end">
        {result.beamSection.name} ({result.beamMaterial.id})
      </text>

      {/* Bottom: Top Flange Plan View showing smooth circular RBS cutout */}
      <text x={16} y={planY + planH / 2 + 4} fill={c.muted} fontSize={10} fontWeight={600}>
        梁翼板俯視圖
      </text>
      <rect x={colX} y={planY - 4} width={colW} height={planH + 8} fill={c.steelFill} stroke={c.steelStroke} strokeWidth={1.2} />
      {isRbs ? (
        <path
          d={[
            `M ${beamStartX} ${planY}`,
            `H ${beamStartX + aPx}`,
            `Q ${beamStartX + aPx + bPx / 2} ${planY + cutDepthPx * 1.9} ${beamStartX + aPx + bPx} ${planY}`,
            `H ${beamEndX}`,
            `V ${planY + planH}`,
            `H ${beamStartX + aPx + bPx}`,
            `Q ${beamStartX + aPx + bPx / 2} ${planY + planH - cutDepthPx * 1.9} ${beamStartX + aPx} ${planY + planH}`,
            `H ${beamStartX}`,
            'Z',
          ].join(' ')}
          fill={c.steelFill}
          stroke={c.steelStroke}
          strokeWidth={1.6}
        />
      ) : (
        <rect x={beamStartX} y={planY} width={beamEndX - beamStartX} height={planH} fill={c.steelFill} stroke={c.steelStroke} strokeWidth={1.6} />
      )}

      {isRbs && (
        <text x={beamStartX + aPx + bPx / 2} y={planY + planH / 2 + 4} fill={c.warn} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle" fontWeight={700}>
          a={input.rbsAMm} · b={input.rbsBMm} · c={input.rbsCMm} · R={result.cutRadiusMm.toFixed(0)}mm
        </text>
      )}
    </svg>
  );
};

/** 3. Shear Tab, High-Strength Bolt Group & Fillet Weld Vector Diagram (Interactive) */
export type ConnectionFailurePathView = 'all' | 'gross' | 'net' | 'block' | 'none';

export const BoltConnectionSvg: React.FC<{
  input: SteelConnectionInput;
  result: SteelConnectionResult;
  unit: SteelUnitSystem;
  isDark: boolean;
  interactive?: boolean;
  snapMm?: number;
  failurePathView?: ConnectionFailurePathView;
  selectedBoltId?: string | null;
  selectedBoltIds?: string[];
  onSelectBolt?: (id: string | null) => void;
  onSelectBolts?: (ids: string[]) => void;
  onChangeCustomBolts?: (
    bolts: CustomBoltCoord[],
    plateWidthMm: number,
    plateHeightMm: number
  ) => void;
}> = ({
  input,
  result,
  unit,
  isDark,
  interactive = false,
  snapMm = 5,
  failurePathView = 'all',
  selectedBoltId = null,
  selectedBoltIds,
  onSelectBolt,
  onSelectBolts,
  onChangeCustomBolts,
}) => {
  const c = getPalette(isDark);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  type PlateResizeHandle = 'e' | 'n' | 's' | 'ne' | 'se';
  const [resizingHandle, setResizingHandle] = useState<PlateResizeHandle | null>(null);
  const [hoveredHandle, setHoveredHandle] = useState<PlateResizeHandle | null>(null);
  const [marquee, setMarquee] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    additive: boolean;
  } | null>(null);
  const justMarqueedRef = useRef(false);
  const dragSnapshotRef = useRef<{
    boltId: string;
    movingIds: Set<string>;
    startPosMm: { xMm: number; yMm: number };
    origBolts: CustomBoltCoord[];
    plateW: number;
    plateH: number;
  } | null>(null);
  const resizeSnapshotRef = useRef<{
    handle: PlateResizeHandle;
    startSvgPt: { x: number; y: number };
    startScale: number;
    startPlateW: number;
    startPlateH: number;
    minW: number;
    minH: number;
    origBolts: CustomBoltCoord[];
  } | null>(null);

  const effectiveSelectedIds = selectedBoltIds ?? (selectedBoltId ? [selectedBoltId] : []);
  const selectedSet = new Set(effectiveSelectedIds);
  const notifySelection = (ids: string[]) => {
    const dedup = Array.from(new Set(ids));
    if (onSelectBolts) {
      onSelectBolts(dedup);
    } else {
      onSelectBolt?.(dedup.length > 0 ? dedup[dedup.length - 1] : null);
    }
  };

  const W = 620;
  const H = 370;

  const colW = 54;
  const colX = 34;
  const plateLeftX = colX + colW;

  const availW = 210;
  const availH = 200;
  const scale = Math.min(
    availW / Math.max(result.plateWidthMm, 100),
    availH / Math.max(result.plateHeightMm, 120)
  );
  const pH = result.plateHeightMm * scale;
  const pW = result.plateWidthMm * scale;
  const pY = 66 + (availH - pH) / 2;
  const plateMidY = pY + pH / 2;

  const toSvgX = (plateXMm: number) => plateLeftX + plateXMm * scale;
  const toSvgY = (plateYMm: number) => plateMidY - plateYMm * scale;

  const cgSvgX = toSvgX(result.centroidXMm);
  const cgSvgY = toSvgY(result.centroidYMm);
  const maxForce = Math.max(result.maxBoltShearKN, 1);

  const clientToSvgPt = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const svgPt = pt.matrixTransform(ctm.inverse());
    return { x: svgPt.x, y: svgPt.y };
  };

  const clientToPlateMm = (clientX: number, clientY: number) => {
    const svgPt = clientToSvgPt(clientX, clientY);
    if (!svgPt) return null;
    const rawX = (svgPt.x - plateLeftX) / scale;
    const rawY = (plateMidY - svgPt.y) / scale;
    return { xMm: rawX, yMm: rawY };
  };

  const snapAndClamp = (xMm: number, yMm: number, plateW: number, plateH: number, step: number) => {
    const s = Math.max(step, 1);
    const sx = Math.round(xMm / s) * s;
    const sy = Math.round(yMm / s) * s;
    const cx = Math.min(Math.max(sx, 10), Math.max(plateW - 10, 10));
    const halfH = Math.max(plateH / 2 - 10, 0);
    const cy = Math.min(Math.max(sy, -halfH), halfH);
    return { xMm: cx, yMm: cy };
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!interactive || e.button !== 0) return;
    const svgPt = clientToSvgPt(e.clientX, e.clientY);
    if (!svgPt) return;
    (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
    setMarquee({
      x1: svgPt.x,
      y1: svgPt.y,
      x2: svgPt.x,
      y2: svgPt.y,
      additive: e.shiftKey,
    });
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!marquee) return;
    const svgPt = clientToSvgPt(e.clientX, e.clientY);
    if (!svgPt) return;
    setMarquee((prev) => (prev ? { ...prev, x2: svgPt.x, y2: svgPt.y } : null));
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!marquee) return;
    try {
      (e.currentTarget as SVGSVGElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    const dist = Math.hypot(marquee.x2 - marquee.x1, marquee.y2 - marquee.y1);
    if (dist >= 5) {
      const minX = Math.min(marquee.x1, marquee.x2);
      const maxX = Math.max(marquee.x1, marquee.x2);
      const minY = Math.min(marquee.y1, marquee.y2);
      const maxY = Math.max(marquee.y1, marquee.y2);
      const hitIds = result.boltForces
        .filter((bf) => {
          const bx = toSvgX(bf.plateXMm);
          const by = toSvgY(bf.plateYMm);
          return bx >= minX && bx <= maxX && by >= minY && by <= maxY;
        })
        .map((bf) => bf.id);
      const nextIds = marquee.additive ? [...effectiveSelectedIds, ...hitIds] : hitIds;
      notifySelection(nextIds);
      justMarqueedRef.current = true;
      window.setTimeout(() => {
        justMarqueedRef.current = false;
      }, 0);
    }
    setMarquee(null);
  };

  const handleBoltPointerDown = (
    e: React.PointerEvent<SVGGElement>,
    boltId: string
  ) => {
    if (!interactive || !onChangeCustomBolts) return;
    e.stopPropagation();
    if (e.shiftKey) {
      const next = selectedSet.has(boltId)
        ? effectiveSelectedIds.filter((id) => id !== boltId)
        : [...effectiveSelectedIds, boltId];
      notifySelection(next);
      return;
    }
    const pos = clientToPlateMm(e.clientX, e.clientY);
    if (!pos) return;
    (e.currentTarget as SVGGElement).setPointerCapture(e.pointerId);
    const movingIds = selectedSet.has(boltId)
      ? new Set(effectiveSelectedIds)
      : new Set([boltId]);
    if (!selectedSet.has(boltId)) {
      notifySelection([boltId]);
    }
    setDraggingId(boltId);
    dragSnapshotRef.current = {
      boltId,
      movingIds,
      startPosMm: pos,
      origBolts: result.boltForces.map((bf) => ({
        id: bf.id,
        xMm: Math.round(bf.plateXMm * 10) / 10,
        yMm: Math.round(bf.plateYMm * 10) / 10,
      })),
      plateW: Math.round(result.plateWidthMm),
      plateH: Math.round(result.plateHeightMm),
    };
  };

  const handleBoltPointerMove = (e: React.PointerEvent<SVGGElement>) => {
    const snap = dragSnapshotRef.current;
    if (!snap || !onChangeCustomBolts) return;
    const pos = clientToPlateMm(e.clientX, e.clientY);
    if (!pos) return;
    const step = e.shiftKey ? 1 : snapMm;
    if (snap.movingIds.size <= 1) {
      const nextCoord = snapAndClamp(pos.xMm, pos.yMm, snap.plateW, snap.plateH, step);
      const updated = snap.origBolts.map((b) =>
        b.id === snap.boltId ? { ...b, xMm: nextCoord.xMm, yMm: nextCoord.yMm } : b
      );
      onChangeCustomBolts(updated, snap.plateW, snap.plateH);
      return;
    }
    // Rigid-body group drag preserving bolt-to-bolt spacing
    const s = Math.max(step, 1);
    const rawDx = Math.round((pos.xMm - snap.startPosMm.xMm) / s) * s;
    const rawDy = Math.round((pos.yMm - snap.startPosMm.yMm) / s) * s;
    const minXBound = 10;
    const maxXBound = Math.max(snap.plateW - 10, 10);
    const halfH = Math.max(snap.plateH / 2 - 10, 0);
    let minDx = -Infinity;
    let maxDx = Infinity;
    let minDy = -Infinity;
    let maxDy = Infinity;
    for (const b of snap.origBolts) {
      if (!snap.movingIds.has(b.id)) continue;
      minDx = Math.max(minDx, minXBound - b.xMm);
      maxDx = Math.min(maxDx, maxXBound - b.xMm);
      minDy = Math.max(minDy, -halfH - b.yMm);
      maxDy = Math.min(maxDy, halfH - b.yMm);
    }
    const clampedDx = Math.max(minDx, Math.min(maxDx, rawDx));
    const clampedDy = Math.max(minDy, Math.min(maxDy, rawDy));
    const updated = snap.origBolts.map((b) =>
      snap.movingIds.has(b.id)
        ? {
            ...b,
            xMm: Math.round((b.xMm + clampedDx) * 10) / 10,
            yMm: Math.round((b.yMm + clampedDy) * 10) / 10,
          }
        : b
    );
    onChangeCustomBolts(updated, snap.plateW, snap.plateH);
  };

  const handleBoltPointerUp = (e: React.PointerEvent<SVGGElement>) => {
    if (dragSnapshotRef.current) {
      try {
        (e.currentTarget as SVGGElement).releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture already released
      }
    }
    dragSnapshotRef.current = null;
    setDraggingId(null);
  };

  const handlePlateDoubleClick = (e: React.MouseEvent<SVGRectElement>) => {
    if (!interactive || !onChangeCustomBolts) return;
    e.stopPropagation();
    const pos = clientToPlateMm(e.clientX, e.clientY);
    if (!pos) return;
    const plateW = Math.round(result.plateWidthMm);
    const plateH = Math.round(result.plateHeightMm);
    const coord = snapAndClamp(pos.xMm, pos.yMm, plateW, plateH, snapMm);
    const newId = `b-${Date.now().toString(36)}`;
    const nextBolts: CustomBoltCoord[] = [
      ...result.boltForces.map((bf) => ({
        id: bf.id,
        xMm: Math.round(bf.plateXMm * 10) / 10,
        yMm: Math.round(bf.plateYMm * 10) / 10,
      })),
      { id: newId, xMm: coord.xMm, yMm: coord.yMm },
    ];
    onChangeCustomBolts(nextBolts, plateW, plateH);
    notifySelection([newId]);
  };

  const handleResizePointerDown = (
    e: React.PointerEvent<SVGGElement>,
    handle: PlateResizeHandle
  ) => {
    if (!interactive || !onChangeCustomBolts || e.button !== 0) return;
    e.stopPropagation();
    const svgPt = clientToSvgPt(e.clientX, e.clientY);
    if (!svgPt || scale <= 0) return;
    (e.currentTarget as SVGGElement).setPointerCapture(e.pointerId);
    const origBolts: CustomBoltCoord[] = result.boltForces.map((bf) => ({
      id: bf.id,
      xMm: Math.round(bf.plateXMm * 10) / 10,
      yMm: Math.round(bf.plateYMm * 10) / 10,
    }));
    const minW = Math.max(60, ...origBolts.map((b) => Math.ceil(b.xMm + 10)));
    const minH = Math.max(60, ...origBolts.map((b) => Math.ceil(Math.abs(b.yMm) * 2 + 20)));
    setResizingHandle(handle);
    resizeSnapshotRef.current = {
      handle,
      startSvgPt: svgPt,
      startScale: scale,
      startPlateW: Math.round(result.plateWidthMm),
      startPlateH: Math.round(result.plateHeightMm),
      minW,
      minH,
      origBolts,
    };
  };

  const handleResizePointerMove = (e: React.PointerEvent<SVGGElement>) => {
    const snap = resizeSnapshotRef.current;
    if (!snap || !onChangeCustomBolts) return;
    const svgPt = clientToSvgPt(e.clientX, e.clientY);
    if (!svgPt) return;
    const step = Math.max(e.shiftKey ? 1 : snapMm, 1);
    const dxMm = (svgPt.x - snap.startSvgPt.x) / snap.startScale;
    const dyMm = (svgPt.y - snap.startSvgPt.y) / snap.startScale;

    let nextW = snap.startPlateW;
    let nextH = snap.startPlateH;

    if (snap.handle === 'e' || snap.handle === 'ne' || snap.handle === 'se') {
      const snappedW = Math.round((snap.startPlateW + dxMm) / step) * step;
      nextW = Math.min(800, Math.max(snap.minW, snappedW));
    }
    if (snap.handle === 'n' || snap.handle === 'ne') {
      // Plate is symmetric about horizontal centerline, so moving top edge changes H by 2*|Δy|
      const snappedH = Math.round((snap.startPlateH - 2 * dyMm) / step) * step;
      nextH = Math.min(1200, Math.max(snap.minH, snappedH));
    } else if (snap.handle === 's' || snap.handle === 'se') {
      const snappedH = Math.round((snap.startPlateH + 2 * dyMm) / step) * step;
      nextH = Math.min(1200, Math.max(snap.minH, snappedH));
    }

    onChangeCustomBolts(snap.origBolts, nextW, nextH);
  };

  const handleResizePointerUp = (e: React.PointerEvent<SVGGElement>) => {
    if (resizeSnapshotRef.current) {
      try {
        (e.currentTarget as SVGGElement).releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture already released
      }
    }
    resizeSnapshotRef.current = null;
    setResizingHandle(null);
  };

  // Live preview of bolts inside active marquee box
  const marqueePreviewSet = (() => {
    const s = new Set<string>();
    if (!marquee || Math.hypot(marquee.x2 - marquee.x1, marquee.y2 - marquee.y1) < 5) return s;
    const minX = Math.min(marquee.x1, marquee.x2);
    const maxX = Math.max(marquee.x1, marquee.x2);
    const minY = Math.min(marquee.y1, marquee.y2);
    const maxY = Math.max(marquee.y1, marquee.y2);
    for (const bf of result.boltForces) {
      const bx = toSvgX(bf.plateXMm);
      const by = toSvgY(bf.plateYMm);
      if (bx >= minX && bx <= maxX && by >= minY && by <= maxY) s.add(bf.id);
    }
    return s;
  })();

  // Subtle CAD snap grid inside the shear tab plate
  const gridStepMm = result.plateHeightMm > 450 || result.plateWidthMm > 350 ? 50 : 25;
  const gridLinesX: number[] = [];
  for (let gx = gridStepMm; gx < result.plateWidthMm; gx += gridStepMm) {
    gridLinesX.push(toSvgX(gx));
  }
  const gridLinesY: number[] = [];
  const halfPlateH = result.plateHeightMm / 2;
  for (let gy = gridStepMm; gy < halfPlateH; gy += gridStepMm) {
    gridLinesY.push(toSvgY(gy), toSvgY(-gy));
  }

  // Cluster unique sorted bolt X (left→right) and Y (top→bottom) levels for CAD dimension chains
  const clusterValues = (vals: number[], desc = false, tol = 2): number[] => {
    const sorted = [...vals].sort((a, b) => (desc ? b - a : a - b));
    const clusters: Array<{ sum: number; count: number }> = [];
    for (const v of sorted) {
      const last = clusters[clusters.length - 1];
      if (last && Math.abs(v - last.sum / last.count) <= tol) {
        last.sum += v;
        last.count += 1;
      } else {
        clusters.push({ sum: v, count: 1 });
      }
    }
    return clusters.map((cl) => cl.sum / cl.count);
  };

  const xLevels = clusterValues(result.boltForces.map((b) => b.plateXMm), false);
  const yLevels = clusterValues(result.boltForces.map((b) => b.plateYMm), true);

  const isEdgeOk = (e: number) =>
    e >= result.minEdgeMm - 1e-6 && e <= result.maxEdgeMm + 1e-6;
  const isSpacingOk = (s: number) =>
    s >= result.minPitchMm - 1e-6 && s <= result.maxPitchMm + 1e-6;

  // Build vertical CAD chain segments (top edge -> bolt rows -> bottom edge)
  const vChainStops: number[] = [halfPlateH, ...yLevels, -halfPlateH];
  const vSegments = vChainStops.slice(0, -1).map((yTopMm, idx) => {
    const yBotMm = vChainStops[idx + 1];
    const distMm = Math.max(yTopMm - yBotMm, 0);
    const isTopEdge = idx === 0;
    const isBotEdge = idx === vChainStops.length - 2;
    const isEdge = isTopEdge || isBotEdge;
    const ok = isEdge
      ? isEdgeOk(distMm)
      : result.layoutMode === 'grid'
        ? isSpacingOk(distMm)
        : distMm <= result.maxPitchMm + 1e-6;
    return {
      y1: toSvgY(yTopMm),
      y2: toSvgY(yBotMm),
      distMm,
      label: isTopEdge
        ? `eT=${distMm.toFixed(0)}`
        : isBotEdge
          ? `eB=${distMm.toFixed(0)}`
          : `p=${distMm.toFixed(0)}`,
      isEdge,
      ok,
    };
  });

  // Build horizontal CAD chain segments (left edge -> bolt cols -> right edge)
  const hChainStops: number[] = [0, ...xLevels, result.plateWidthMm];
  const hSegments = hChainStops.slice(0, -1).map((xLeftMm, idx) => {
    const xRightMm = hChainStops[idx + 1];
    const distMm = Math.max(xRightMm - xLeftMm, 0);
    const isLeftEdge = idx === 0;
    const isRightEdge = idx === hChainStops.length - 2;
    const isEdge = isLeftEdge || isRightEdge;
    const ok = isEdge
      ? isEdgeOk(distMm)
      : result.layoutMode === 'grid'
        ? isSpacingOk(distMm)
        : distMm <= result.maxPitchMm + 1e-6;
    return {
      x1: toSvgX(xLeftMm),
      x2: toSvgX(xRightMm),
      distMm,
      label: isLeftEdge
        ? `eL=${distMm.toFixed(0)}`
        : isRightEdge
          ? `eR=${distMm.toFixed(0)}`
          : `g=${distMm.toFixed(0)}`,
      isEdge,
      ok,
    };
  });

  const xDimV = plateLeftX + pW + 16;
  const yDimH = pY + pH + 15;
  const yDimW = pY + pH + 39;

  // Controlling bolt spacing pair lines (for staggered/custom or any spacing violation)
  const boltById = new Map(result.boltForces.map((b) => [b.id, b]));
  const minPairBolts =
    result.minSpacingPair &&
    (result.minActualSpacingMm < result.minPitchMm - 1e-6 || result.layoutMode !== 'grid')
      ? {
          a: boltById.get(result.minSpacingPair.aId),
          b: boltById.get(result.minSpacingPair.bId),
          distMm: result.minSpacingPair.distMm,
          ok: result.minActualSpacingMm >= result.minPitchMm - 1e-6,
        }
      : null;

  const maxPairSameAsMin =
    result.minSpacingPair &&
    result.maxSpacingPair &&
    ((result.minSpacingPair.aId === result.maxSpacingPair.aId &&
      result.minSpacingPair.bId === result.maxSpacingPair.bId) ||
      (result.minSpacingPair.aId === result.maxSpacingPair.bId &&
        result.minSpacingPair.bId === result.maxSpacingPair.aId));

  const maxPairBolts =
    result.maxSpacingPair &&
    !maxPairSameAsMin &&
    (result.maxActualSpacingMm > result.maxPitchMm + 1e-6 ||
      (result.layoutMode !== 'grid' &&
        result.maxActualSpacingMm > result.minActualSpacingMm + 1.5))
      ? {
          a: boltById.get(result.maxSpacingPair.aId),
          b: boltById.get(result.maxSpacingPair.bId),
          distMm: result.maxSpacingPair.distMm,
          ok: result.maxActualSpacingMm <= result.maxPitchMm + 1e-6,
        }
      : null;

  const vuX = Math.min(Math.max(cgSvgX + input.eccentricityMm * scale, plateLeftX + 12), 330);
  const selectedBolt = result.boltForces.find((b) => b.id === selectedBoltId) ?? null;

  const selEdgeL = selectedBolt ? selectedBolt.plateXMm : 0;
  const selEdgeR = selectedBolt ? result.plateWidthMm - selectedBolt.plateXMm : 0;
  const selEdgeT = selectedBolt ? halfPlateH - selectedBolt.plateYMm : 0;
  const selEdgeB = selectedBolt ? halfPlateH + selectedBolt.plateYMm : 0;

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      className="h-full w-full select-none touch-none"
      onPointerDown={handleSvgPointerDown}
      onPointerMove={handleSvgPointerMove}
      onPointerUp={handleSvgPointerUp}
      onPointerCancel={handleSvgPointerUp}
      onClick={() => {
        if (justMarqueedRef.current) {
          justMarqueedRef.current = false;
          return;
        }
        notifySelection([]);
      }}
    >
      <defs>
        <pattern
          id="conn-block-shear-hatch"
          width="7"
          height="7"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <line
            x1="0"
            y1="0"
            x2="0"
            y2="7"
            stroke={isDark ? '#fb7185' : '#e11d48'}
            strokeWidth="1.2"
            strokeOpacity={isDark ? 0.38 : 0.28}
          />
        </pattern>
      </defs>
      <rect width={W} height={H} fill={c.bg} rx={4} />
      <text x={14} y={20} fill={c.ink} fontSize={11.5} fontWeight={700}>
        剪力接合板、偏心螺栓群合力向量與破壞斷面路線圖
      </text>
      <text
        x={W - 14}
        y={20}
        fill={result.overallPass ? c.ok : c.ng}
        fontSize={10.5}
        fontFamily="JetBrains Mono, monospace"
        fontWeight={700}
        textAnchor="end"
      >
        最大單栓 {formatForce(result.maxBoltShearKN, unit)} (
        {(result.boltInteractionRatio * 100).toFixed(0)}%) · 幾何 {result.geometryOk ? 'OK' : 'NG'}
      </text>

      {/* Support Column */}
      <rect
        x={colX}
        y={36}
        width={colW}
        height={H - 54}
        fill={c.concreteFill}
        stroke={c.concreteStroke}
        strokeWidth={1.4}
      />
      <text x={colX + colW / 2} y={H / 2 + 4} fill={c.muted} fontSize={9.8} textAnchor="middle">
        支承柱
      </text>

      {/* Fillet Weld Strip */}
      <rect x={plateLeftX - 5} y={pY} width={6} height={pH} fill={c.warn} />

      {/* Shear Tab Plate */}
      <rect
        x={plateLeftX}
        y={pY}
        width={pW}
        height={pH}
        fill={c.steelFill}
        stroke={resizingHandle ? c.accent : result.geometryOk ? c.steelStroke : c.ng}
        strokeWidth={resizingHandle ? 2 : 1.6}
        strokeDasharray={resizingHandle ? '5 2.5' : undefined}
        className={interactive ? 'cursor-crosshair' : undefined}
        onDoubleClick={handlePlateDoubleClick}
      />

      {/* Plate Internal CAD Grid & Centerline */}
      <g pointerEvents="none" opacity={0.45}>
        {gridLinesX.map((gx, i) => (
          <line key={`gx-${i}`} x1={gx} y1={pY} x2={gx} y2={pY + pH} stroke={c.grid} strokeWidth={0.7} />
        ))}
        {gridLinesY.map((gy, i) => (
          <line key={`gy-${i}`} x1={plateLeftX} y1={gy} x2={plateLeftX + pW} y2={gy} stroke={c.grid} strokeWidth={0.7} />
        ))}
        <line
          x1={plateLeftX}
          y1={plateMidY}
          x2={plateLeftX + pW}
          y2={plateMidY}
          stroke={c.muted}
          strokeWidth={0.75}
          strokeDasharray="4 3"
        />
      </g>

      {/* Shear Tab Plate Failure Section Path Overlays (A-A Gross, B-B Net, C Block Shear) */}
      {failurePathView !== 'none' && (() => {
        const fp = result.plateFailurePaths;
        const showGross = failurePathView === 'all' || failurePathView === 'gross';
        const showNet = failurePathView === 'all' || failurePathView === 'net';
        const showBlock = failurePathView === 'all' || failurePathView === 'block';
        const isAll = failurePathView === 'all';

        const grossCol = isDark ? '#34d399' : '#059669';
        const netCol = isDark ? '#fbbf24' : '#d97706';
        const blockShearCol = isDark ? '#fb7185' : '#e11d48';
        const blockTensionCol = isDark ? '#f472b6' : '#be185d';

        const xGrossSvg = plateLeftX + 4;
        const netBolts = fp.netShear.bolts;
        const xNetSvg = toSvgX(fp.netShear.xMm);
        const netStartX = netBolts.length > 0 ? toSvgX(netBolts[0].xMm) : xNetSvg;
        const netEndX = netBolts.length > 0 ? toSvgX(netBolts[netBolts.length - 1].xMm) : xNetSvg;
        const netPathPoints = [
          `${netStartX.toFixed(1)},${(pY - 7).toFixed(1)}`,
          ...netBolts.map((b) => `${toSvgX(b.xMm).toFixed(1)},${toSvgY(b.yMm).toFixed(1)}`),
          `${netEndX.toFixed(1)},${(pY + pH + 7).toFixed(1)}`,
        ].join(' ');

        const xBlockShearSvg = toSvgX(fp.blockShear.xShearMm);
        const yBlockTopSvg = toSvgY(fp.blockShear.yTopMm);
        const blockW = Math.max(plateLeftX + pW - xBlockShearSvg, 2);
        const blockH = Math.max(pY + pH - yBlockTopSvg, 2);
        const closeAB = Math.abs(netStartX - xGrossSvg) < 28;

        return (
          <g pointerEvents="none" fontFamily="JetBrains Mono, monospace">
            {/* Mode C: Block Shear Rupture (Tear-out hatched zone + Shear Lv + Tension Lt) */}
            {showBlock && (
              <g opacity={isAll ? 0.92 : 1}>
                <rect
                  x={xBlockShearSvg}
                  y={yBlockTopSvg}
                  width={blockW}
                  height={blockH}
                  fill={blockShearCol}
                  fillOpacity={isAll ? 0.09 : 0.14}
                />
                <rect
                  x={xBlockShearSvg}
                  y={yBlockTopSvg}
                  width={blockW}
                  height={blockH}
                  fill="url(#conn-block-shear-hatch)"
                />
                {/* Vertical Shear Failure Plane (C-V: top corner bolt down to bottom free edge) */}
                <line
                  x1={xBlockShearSvg}
                  y1={yBlockTopSvg}
                  x2={xBlockShearSvg}
                  y2={pY + pH + 5}
                  stroke={blockShearCol}
                  strokeWidth={isAll ? 2.1 : 2.8}
                />
                {/* Horizontal Tension Failure Plane (C-T: leftmost top bolt right to free edge) */}
                <line
                  x1={xBlockShearSvg}
                  y1={yBlockTopSvg}
                  x2={plateLeftX + pW + 5}
                  y2={yBlockTopSvg}
                  stroke={blockTensionCol}
                  strokeWidth={isAll ? 2.1 : 2.8}
                  strokeDasharray="5 2.5"
                />
                {/* Corner tear-out pivot marker */}
                <circle
                  cx={xBlockShearSvg}
                  cy={yBlockTopSvg}
                  r={isAll ? 8.5 : 9.5}
                  fill="none"
                  stroke={blockShearCol}
                  strokeWidth={1.3}
                  strokeDasharray="2.5 1.8"
                />
                {/* Downward tear-out direction arrow inside block */}
                {blockW >= 26 && blockH >= 30 && (
                  <g opacity={isAll ? 0.65 : 0.9}>
                    <line
                      x1={xBlockShearSvg + blockW * 0.56}
                      y1={yBlockTopSvg + blockH * 0.34}
                      x2={xBlockShearSvg + blockW * 0.56}
                      y2={yBlockTopSvg + blockH * 0.68}
                      stroke={blockShearCol}
                      strokeWidth={1.5}
                    />
                    <polygon
                      points={`${xBlockShearSvg + blockW * 0.56 - 3.5},${yBlockTopSvg + blockH * 0.63} ${xBlockShearSvg + blockW * 0.56 + 3.5},${yBlockTopSvg + blockH * 0.63} ${xBlockShearSvg + blockW * 0.56},${yBlockTopSvg + blockH * 0.72}`}
                      fill={blockShearCol}
                    />
                  </g>
                )}
                {/* Tension plane Lt label */}
                {(!isAll || blockW >= 34) && (
                  <g>
                    <rect
                      x={xBlockShearSvg + blockW / 2 - 26}
                      y={yBlockTopSvg - 16}
                      width={52}
                      height={12}
                      rx={2}
                      fill={c.bg}
                      fillOpacity={0.92}
                      stroke={blockTensionCol}
                      strokeWidth={0.8}
                    />
                    <text
                      x={xBlockShearSvg + blockW / 2}
                      y={yBlockTopSvg - 7.5}
                      fill={blockTensionCol}
                      fontSize={7.3}
                      fontWeight={700}
                      textAnchor="middle"
                    >
                      Lt={fp.blockShear.ltMm.toFixed(0)}
                    </text>
                  </g>
                )}
                {/* Shear plane Lv label */}
                {(!isAll || blockH >= 42) && (
                  <g>
                    <rect
                      x={Math.max(plateLeftX + 10, xBlockShearSvg - 54)}
                      y={yBlockTopSvg + blockH * 0.52 - 6}
                      width={48}
                      height={12}
                      rx={2}
                      fill={c.bg}
                      fillOpacity={0.92}
                      stroke={blockShearCol}
                      strokeWidth={0.8}
                    />
                    <text
                      x={Math.max(plateLeftX + 10, xBlockShearSvg - 54) + 24}
                      y={yBlockTopSvg + blockH * 0.52 + 2.5}
                      fill={blockShearCol}
                      fontSize={7.3}
                      fontWeight={700}
                      textAnchor="middle"
                    >
                      Lv={fp.blockShear.lvMm.toFixed(0)}
                    </text>
                  </g>
                )}
              </g>
            )}

            {/* Mode B-B: Net Shear Rupture Line through critical bolt column */}
            {showNet && (
              <g opacity={isAll ? 0.92 : 1}>
                <polyline
                  points={netPathPoints}
                  fill="none"
                  stroke={netCol}
                  strokeWidth={isAll ? 1.8 : 2.5}
                  strokeDasharray="6 2.5 2 2.5"
                />
                {netBolts.map((b) => (
                  <circle
                    key={`net-ring-${b.id}`}
                    cx={toSvgX(b.xMm)}
                    cy={toSvgY(b.yMm)}
                    r={8.8}
                    fill="none"
                    stroke={netCol}
                    strokeWidth={1.2}
                    strokeDasharray="2.5 1.8"
                  />
                ))}
                <rect
                  x={netStartX - 13 + (closeAB && showGross ? 11 : 0)}
                  y={pY - 22}
                  width={26}
                  height={12}
                  rx={2}
                  fill={c.bg}
                  stroke={netCol}
                  strokeWidth={0.9}
                />
                <text
                  x={netStartX + (closeAB && showGross ? 11 : 0)}
                  y={pY - 13.5}
                  fill={netCol}
                  fontSize={7.6}
                  fontWeight={700}
                  textAnchor="middle"
                >
                  B-B
                </text>
                {!isAll && (
                  <g>
                    <rect
                      x={Math.max(plateLeftX + 4, netEndX - 46)}
                      y={pY + pH + 6}
                      width={92}
                      height={13}
                      rx={2}
                      fill={c.bg}
                      stroke={netCol}
                      strokeWidth={0.85}
                    />
                    <text
                      x={Math.max(plateLeftX + 4, netEndX - 46) + 46}
                      y={pY + pH + 15}
                      fill={netCol}
                      fontSize={7.4}
                      fontWeight={700}
                      textAnchor="middle"
                    >
                      扣{fp.netShear.holeCount}孔 Anv={fp.netShear.anvMm2.toFixed(0)}
                    </text>
                  </g>
                )}
              </g>
            )}

            {/* Mode A-A: Gross Shear Yielding Section near weld face */}
            {showGross && (
              <g opacity={isAll ? 0.92 : 1}>
                {!isAll && (
                  <rect
                    x={plateLeftX}
                    y={pY}
                    width={8}
                    height={pH}
                    fill={grossCol}
                    fillOpacity={0.22}
                  />
                )}
                <line
                  x1={xGrossSvg}
                  y1={pY - 7}
                  x2={xGrossSvg}
                  y2={pY + pH + 7}
                  stroke={grossCol}
                  strokeWidth={isAll ? 1.9 : 2.6}
                  strokeDasharray="4 2"
                />
                <polygon
                  points={`${xGrossSvg},${pY - 7} ${xGrossSvg + 5.5},${pY - 4.5} ${xGrossSvg},${pY - 2}`}
                  fill={grossCol}
                />
                <polygon
                  points={`${xGrossSvg},${pY + pH + 7} ${xGrossSvg + 5.5},${pY + pH + 4.5} ${xGrossSvg},${pY + pH + 2}`}
                  fill={grossCol}
                />
                <rect
                  x={xGrossSvg - 13 - (closeAB && showNet ? 6 : 0)}
                  y={pY - 22}
                  width={26}
                  height={12}
                  rx={2}
                  fill={c.bg}
                  stroke={grossCol}
                  strokeWidth={0.9}
                />
                <text
                  x={xGrossSvg - (closeAB && showNet ? 6 : 0)}
                  y={pY - 13.5}
                  fill={grossCol}
                  fontSize={7.6}
                  fontWeight={700}
                  textAnchor="middle"
                >
                  A-A
                </text>
                {!isAll && (
                  <g>
                    <rect
                      x={plateLeftX + 10}
                      y={plateMidY - 7}
                      width={96}
                      height={14}
                      rx={2}
                      fill={c.bg}
                      stroke={grossCol}
                      strokeWidth={0.85}
                    />
                    <text
                      x={plateLeftX + 58}
                      y={plateMidY + 2.5}
                      fill={grossCol}
                      fontSize={7.5}
                      fontWeight={700}
                      textAnchor="middle"
                    >
                      Agv={fp.grossShear.agvMm2.toFixed(0)} mm²
                    </text>
                  </g>
                )}
              </g>
            )}
          </g>
        );
      })()}

      {/* Controlling Bolt-to-Bolt Center Spacing Callouts (min / max / diagonal) */}
      <g pointerEvents="none" fontFamily="JetBrains Mono, monospace">
        {minPairBolts?.a && minPairBolts?.b && (() => {
          const ax = toSvgX(minPairBolts.a.plateXMm);
          const ay = toSvgY(minPairBolts.a.plateYMm);
          const bx = toSvgX(minPairBolts.b.plateXMm);
          const by = toSvgY(minPairBolts.b.plateYMm);
          const mx = (ax + bx) / 2;
          const my = (ay + by) / 2;
          const lineCol = minPairBolts.ok ? c.ok : c.ng;
          const txt = `s=${minPairBolts.distMm.toFixed(0)}`;
          return (
            <g>
              <line
                x1={ax}
                y1={ay}
                x2={bx}
                y2={by}
                stroke={lineCol}
                strokeWidth={minPairBolts.ok ? 1.3 : 1.9}
                strokeDasharray="3 2"
              />
              <rect
                x={mx - 17}
                y={my - 7}
                width={34}
                height={13}
                rx={2.5}
                fill={c.bg}
                stroke={lineCol}
                strokeWidth={0.9}
              />
              <text
                x={mx}
                y={my + 2.5}
                fill={lineCol}
                fontSize={7.8}
                fontWeight={700}
                textAnchor="middle"
              >
                {txt}
              </text>
            </g>
          );
        })()}

        {maxPairBolts?.a && maxPairBolts?.b && (() => {
          const ax = toSvgX(maxPairBolts.a.plateXMm);
          const ay = toSvgY(maxPairBolts.a.plateYMm);
          const bx = toSvgX(maxPairBolts.b.plateXMm);
          const by = toSvgY(maxPairBolts.b.plateYMm);
          const mx = (ax + bx) / 2;
          const my = (ay + by) / 2;
          const lineCol = maxPairBolts.ok ? c.warn : c.ng;
          const txt = `smax=${maxPairBolts.distMm.toFixed(0)}`;
          return (
            <g>
              <line
                x1={ax}
                y1={ay}
                x2={bx}
                y2={by}
                stroke={lineCol}
                strokeWidth={maxPairBolts.ok ? 1.2 : 1.9}
                strokeDasharray="4 2"
              />
              <rect
                x={mx - 23}
                y={my - 7}
                width={46}
                height={13}
                rx={2.5}
                fill={c.bg}
                stroke={lineCol}
                strokeWidth={0.9}
              />
              <text
                x={mx}
                y={my + 2.5}
                fill={lineCol}
                fontSize={7.6}
                fontWeight={700}
                textAnchor="middle"
              >
                {txt}
              </text>
            </g>
          );
        })()}
      </g>

      {/* Detailed Vertical Edge & Pitch Dimension Chain (Right of Plate: eT, p..., eB) */}
      <g pointerEvents="none" fontFamily="JetBrains Mono, monospace">
        {vChainStops.map((yMm, idx) => {
          const sy = toSvgY(yMm);
          return (
            <g key={`vext-${idx}`}>
              <line
                x1={plateLeftX + pW + 2}
                y1={sy}
                x2={xDimV + 5}
                y2={sy}
                stroke={c.grid}
                strokeWidth={0.75}
                strokeDasharray={idx === 0 || idx === vChainStops.length - 1 ? undefined : '2 2'}
              />
              <line
                x1={xDimV - 3}
                y1={sy + 3}
                x2={xDimV + 3}
                y2={sy - 3}
                stroke={c.muted}
                strokeWidth={0.9}
              />
            </g>
          );
        })}
        {vSegments.map((seg, idx) => {
          const segPx = Math.abs(seg.y2 - seg.y1);
          const col = !seg.ok ? c.ng : seg.isEdge ? c.accent : c.muted;
          const showLabel = seg.isEdge || segPx >= 13;
          const midY = (seg.y1 + seg.y2) / 2;
          return (
            <g key={`vseg-${idx}`}>
              <line
                x1={xDimV}
                y1={seg.y1}
                x2={xDimV}
                y2={seg.y2}
                stroke={col}
                strokeWidth={!seg.ok ? 1.5 : 0.9}
              />
              {showLabel && (
                <text
                  x={xDimV + 6}
                  y={midY + 3}
                  fill={col}
                  fontSize={seg.isEdge || !seg.ok ? 8.2 : 7.8}
                  fontWeight={seg.isEdge || !seg.ok ? 700 : 500}
                >
                  {seg.label}
                </text>
              )}
            </g>
          );
        })}
      </g>

      {/* Detailed Horizontal Edge & Gage Dimension Chain (Below Plate: eL, g..., eR + Total W) */}
      <g pointerEvents="none" fontFamily="JetBrains Mono, monospace">
        {hChainStops.map((xMm, idx) => {
          const sx = toSvgX(xMm);
          return (
            <g key={`hext-${idx}`}>
              <line
                x1={sx}
                y1={pY + pH + 2}
                x2={sx}
                y2={yDimH + 5}
                stroke={c.grid}
                strokeWidth={0.75}
                strokeDasharray={idx === 0 || idx === hChainStops.length - 1 ? undefined : '2 2'}
              />
              <line
                x1={sx - 3}
                y1={yDimH + 3}
                x2={sx + 3}
                y2={yDimH - 3}
                stroke={c.muted}
                strokeWidth={0.9}
              />
            </g>
          );
        })}
        {hSegments.map((seg, idx) => {
          const segPx = Math.abs(seg.x2 - seg.x1);
          const col = !seg.ok ? c.ng : seg.isEdge ? c.accent : c.muted;
          const midX = (seg.x1 + seg.x2) / 2;
          const compactLabel = segPx < 30 ? `${seg.distMm.toFixed(0)}` : seg.label;
          const showLabel = seg.isEdge || segPx >= 15;
          return (
            <g key={`hseg-${idx}`}>
              <line
                x1={seg.x1}
                y1={yDimH}
                x2={seg.x2}
                y2={yDimH}
                stroke={col}
                strokeWidth={!seg.ok ? 1.5 : 0.9}
              />
              {showLabel && (
                <text
                  x={midX}
                  y={yDimH + 11}
                  fill={col}
                  fontSize={seg.isEdge || !seg.ok ? 8.1 : 7.7}
                  fontWeight={seg.isEdge || !seg.ok ? 700 : 500}
                  textAnchor="middle"
                >
                  {compactLabel}
                </text>
              )}
            </g>
          );
        })}

        {/* Total Width dimension below horizontal chain */}
        <line x1={plateLeftX} y1={yDimW} x2={plateLeftX + pW} y2={yDimW} stroke={c.muted} strokeWidth={0.85} />
        <line x1={plateLeftX} y1={yDimW - 4} x2={plateLeftX} y2={yDimW + 4} stroke={c.muted} strokeWidth={0.85} />
        <line x1={plateLeftX + pW} y1={yDimW - 4} x2={plateLeftX + pW} y2={yDimW + 4} stroke={c.muted} strokeWidth={0.85} />
        <text x={plateLeftX + pW / 2} y={yDimW + 12} textAnchor="middle" fontSize={8.4} fill={c.muted}>
          W = {result.plateWidthMm.toFixed(0)} mm
        </text>

        {/* Total Height dimension on far left of column */}
        <line x1={22} y1={pY} x2={22} y2={pY + pH} stroke={c.muted} strokeWidth={0.85} />
        <line x1={18} y1={pY} x2={26} y2={pY} stroke={c.muted} strokeWidth={0.85} />
        <line x1={18} y1={pY + pH} x2={26} y2={pY + pH} stroke={c.muted} strokeWidth={0.85} />
        <text
          x={14}
          y={plateMidY}
          textAnchor="middle"
          fontSize={8.4}
          fill={c.muted}
          transform={`rotate(-90 14 ${plateMidY})`}
        >
          H = {result.plateHeightMm.toFixed(0)} mm
        </text>
      </g>

      {/* Bolt Group Centroid Crosshair (CG) */}
      <g pointerEvents="none">
        <line x1={cgSvgX - 7} y1={cgSvgY} x2={cgSvgX + 7} y2={cgSvgY} stroke={c.ok} strokeWidth={1.2} />
        <line x1={cgSvgX} y1={cgSvgY - 7} x2={cgSvgX} y2={cgSvgY + 7} stroke={c.ok} strokeWidth={1.2} />
        <circle cx={cgSvgX} cy={cgSvgY} r={2.2} fill="none" stroke={c.ok} strokeWidth={1.1} />
        <text
          x={cgSvgX + 5}
          y={cgSvgY - 5}
          fill={c.ok}
          fontSize={8.4}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={700}
        >
          CG
        </text>
      </g>

      {/* Eccentricity Leader Line & Vu Arrow */}
      <g pointerEvents="none">
        {input.eccentricityMm > 0 && (
          <line
            x1={cgSvgX}
            y1={pY - 14}
            x2={vuX}
            y2={pY - 14}
            stroke={c.ng}
            strokeWidth={0.9}
            strokeDasharray="3 2"
          />
        )}
        <line x1={vuX} y1={34} x2={vuX} y2={pY - 2} stroke={c.ng} strokeWidth={2} />
        <polygon
          points={`${vuX - 4.2},${pY - 8} ${vuX + 4.2},${pY - 8} ${vuX},${pY + 1}`}
          fill={c.ng}
        />
        <text
          x={vuX + 7}
          y={45}
          fill={c.ng}
          fontSize={9.2}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={700}
        >
          Vu={formatForce(input.vuKN, unit, 0)}
        </text>
        <text
          x={vuX + 7}
          y={57}
          fill={c.ng}
          fontSize={8.3}
          fontFamily="JetBrains Mono, monospace"
        >
          ex={input.eccentricityMm}mm
        </text>
      </g>

      {/* Bolts & Resultant Force Vectors */}
      {result.boltForces.map((bf, idx) => {
        const bx = toSvgX(bf.plateXMm);
        const by = toSvgY(bf.plateYMm);
        const isMax = Math.abs(bf.resultantKN - result.maxBoltShearKN) < 0.05;
        const isSelected = selectedSet.has(bf.id) || marqueePreviewSet.has(bf.id);
        const isDragging =
          bf.id === draggingId ||
          (draggingId !== null && dragSnapshotRef.current?.movingIds.has(bf.id));
        const arrowLen = (bf.resultantKN / maxForce) * 28;
        const ux = bf.resultantKN > 0 ? bf.vxKN / bf.resultantKN : 0;
        const uy = bf.resultantKN > 0 ? bf.vyKN / bf.resultantKN : 1;
        const ax = bx + ux * arrowLen;
        const ay = by + uy * arrowLen;
        const headSize = 4;
        const px = -uy;
        const py = ux;
        const ah1x = ax - ux * headSize + px * (headSize * 0.55);
        const ah1y = ay - uy * headSize + py * (headSize * 0.55);
        const ah2x = ax - ux * headSize - px * (headSize * 0.55);
        const ah2y = ay - uy * headSize - py * (headSize * 0.55);

        const col = bf.utilization > 1.0 ? c.ng : isMax ? c.warn : c.accent;

        return (
          <g
            key={bf.id}
            onPointerDown={(e) => handleBoltPointerDown(e, bf.id)}
            onPointerMove={handleBoltPointerMove}
            onPointerUp={handleBoltPointerUp}
            onClick={(e) => {
              e.stopPropagation();
            }}
            className={
              interactive
                ? isDragging
                  ? 'cursor-grabbing'
                  : 'cursor-grab'
                : undefined
            }
          >
            {arrowLen > 3 && (
              <g pointerEvents="none">
                <line x1={bx} y1={by} x2={ax} y2={ay} stroke={col} strokeWidth={1.5} />
                <polygon points={`${ax},${ay} ${ah1x},${ah1y} ${ah2x},${ah2y}`} fill={col} />
              </g>
            )}
            {interactive && <circle cx={bx} cy={by} r={11} fill="transparent" />}
            {isSelected && (
              <circle
                cx={bx}
                cy={by}
                r={10}
                fill="none"
                stroke={c.ink}
                strokeWidth={1.4}
                strokeDasharray="2.5 2"
              />
            )}
            <circle
              cx={bx}
              cy={by}
              r={isDragging ? 7 : 6}
              fill={c.bg}
              stroke={col}
              strokeWidth={isSelected || isMax ? 2.2 : 1.5}
            />
            <circle cx={bx} cy={by} r={2} fill={col} />
            <text
              x={bx - 8}
              y={by - 6.5}
              fill={isSelected ? c.ink : c.muted}
              fontSize={7.6}
              fontFamily="JetBrains Mono, monospace"
              fontWeight={isSelected ? 700 : 500}
              textAnchor="end"
              pointerEvents="none"
            >
              {idx + 1}
            </text>
          </g>
        );
      })}

      {/* Selected Bolt Live Readout Badge (top-right) */}
      {selectedBolt && (
        <g transform={`translate(${W - 204}, 36)`} pointerEvents="none">
          <rect width={190} height={82} rx={4} fill={c.concreteFill} stroke={c.accent} strokeWidth={1} />
          <text x={9} y={16} fill={c.ink} fontSize={9.2} fontWeight={700}>
            選取螺栓 #{result.boltForces.findIndex((b) => b.id === selectedBolt.id) + 1}
          </text>
          <text x={9} y={31} fill={c.muted} fontSize={8.4} fontFamily="JetBrains Mono, monospace">
            X={selectedBolt.plateXMm.toFixed(0)} · Y={selectedBolt.plateYMm.toFixed(0)} mm
          </text>
          <text x={9} y={45} fill={c.accent} fontSize={8.4} fontFamily="JetBrains Mono, monospace">
            R={formatForce(selectedBolt.resultantKN, unit)} ({(selectedBolt.utilization * 100).toFixed(0)}%)
          </text>
          <text x={9} y={60} fill={c.muted} fontSize={8} fontFamily="JetBrains Mono, monospace">
            左{selEdgeL.toFixed(0)} / 右{selEdgeR.toFixed(0)} mm
          </text>
          <text x={9} y={73} fill={c.muted} fontSize={8} fontFamily="JetBrains Mono, monospace">
            上{selEdgeT.toFixed(0)} / 下{selEdgeB.toFixed(0)} mm
          </text>
        </g>
      )}

      {/* Plate Failure Section Path Legend & Governing Summary Box (middle-right, y=123..220) */}
      {failurePathView !== 'none' && (() => {
        const fp = result.plateFailurePaths;
        const grossCol = isDark ? '#34d399' : '#059669';
        const netCol = isDark ? '#fbbf24' : '#d97706';
        const blockCol = isDark ? '#fb7185' : '#e11d48';
        const blockTensCol = isDark ? '#f472b6' : '#be185d';
        const govLabel =
          fp.governingMode === 'block'
            ? '控制: 塊狀撕裂'
            : fp.governingMode === 'net'
              ? '控制: 淨斷面'
              : '控制: 剪力降伏';
        const rowOp = (mode: 'gross' | 'net' | 'block') =>
          failurePathView === 'all' || failurePathView === mode ? 1 : 0.38;

        return (
          <g transform={`translate(${W - 204}, 123)`} pointerEvents="none">
            <rect
              width={190}
              height={97}
              rx={4}
              fill={c.concreteFill}
              stroke={c.grid}
              strokeWidth={1}
            />
            <text x={9} y={15} fill={c.ink} fontSize={9.1} fontWeight={700}>
              接合板破壞斷面路線
            </text>
            <text
              x={182}
              y={15}
              fill={
                fp.governingMode === 'block'
                  ? blockCol
                  : fp.governingMode === 'net'
                    ? netCol
                    : grossCol
              }
              fontSize={7.8}
              fontFamily="JetBrains Mono, monospace"
              fontWeight={700}
              textAnchor="end"
            >
              {govLabel}
            </text>

            {/* Row A-A */}
            <g opacity={rowOp('gross')}>
              <line x1={9} y1={31} x2={23} y2={31} stroke={grossCol} strokeWidth={2} strokeDasharray="4 2" />
              <text x={27} y={34} fill={c.ink} fontSize={8} fontFamily="JetBrains Mono, monospace" fontWeight={fp.governingMode === 'gross' ? 700 : 500}>
                A-A 降伏 Agv={fp.grossShear.agvMm2.toFixed(0)}
              </text>
              <text
                x={182}
                y={34}
                fill={fp.grossShear.pass ? grossCol : c.ng}
                fontSize={8}
                fontFamily="JetBrains Mono, monospace"
                fontWeight={700}
                textAnchor="end"
              >
                {fp.grossShear.ratio.toFixed(2)}
              </text>
            </g>

            {/* Row B-B */}
            <g opacity={rowOp('net')}>
              <line x1={9} y1={48} x2={23} y2={48} stroke={netCol} strokeWidth={2} strokeDasharray="5 2 1.5 2" />
              <text x={27} y={51} fill={c.ink} fontSize={8} fontFamily="JetBrains Mono, monospace" fontWeight={fp.governingMode === 'net' ? 700 : 500}>
                B-B 淨斷 Anv={fp.netShear.anvMm2.toFixed(0)}
              </text>
              <text
                x={182}
                y={51}
                fill={fp.netShear.pass ? netCol : c.ng}
                fontSize={8}
                fontFamily="JetBrains Mono, monospace"
                fontWeight={700}
                textAnchor="end"
              >
                {fp.netShear.ratio.toFixed(2)}
              </text>
            </g>

            {/* Row C Block Shear */}
            <g opacity={rowOp('block')}>
              <line x1={9} y1={63} x2={16} y2={63} stroke={blockCol} strokeWidth={2.2} />
              <line x1={16} y1={63} x2={23} y2={63} stroke={blockTensCol} strokeWidth={2.2} strokeDasharray="3 1.5" />
              <text x={27} y={67} fill={c.ink} fontSize={8} fontFamily="JetBrains Mono, monospace" fontWeight={fp.governingMode === 'block' ? 700 : 500}>
                C 塊狀 Lv{fp.blockShear.lvMm.toFixed(0)}/Lt{fp.blockShear.ltMm.toFixed(0)}
              </text>
              <text
                x={182}
                y={67}
                fill={fp.blockShear.pass ? blockCol : c.ng}
                fontSize={8}
                fontFamily="JetBrains Mono, monospace"
                fontWeight={700}
                textAnchor="end"
              >
                {fp.blockShear.ratio.toFixed(2)}
              </text>
            </g>

            {/* Micro-footer */}
            <text x={9} y={86} fill={c.muted} fontSize={7.6} fontFamily="JetBrains Mono, monospace">
              孔 dh={fp.dhMm.toFixed(1)} · 淨扣 {fp.netHoleWidthMm.toFixed(1)} mm · t={fp.plateThicknessMm} mm
            </text>
          </g>
        );
      })()}

      {/* Detailed Spacing, Edge Distance & Weld Spec Box (bottom-right) */}
      <g transform={`translate(${W - 204}, ${H - 144})`} pointerEvents="none">
        <rect
          width={190}
          height={130}
          rx={4}
          fill={c.concreteFill}
          stroke={result.geometryOk ? c.grid : c.ng}
          strokeWidth={1}
        />
        <text x={9} y={16} fill={c.ink} fontSize={9.3} fontWeight={700}>
          邊距與間距規範檢核 (§10.3.11~13)
        </text>
        <text x={9} y={31} fill={c.muted} fontSize={8.2} fontFamily="JetBrains Mono, monospace">
          板 {result.plateWidthMm.toFixed(0)}×{result.plateHeightMm.toFixed(0)}×{input.plateThicknessMm} mm ({result.totalBolts}栓)
        </text>
        <text
          x={9}
          y={47}
          fill={
            result.totalBolts <= 1 ||
            (result.minActualSpacingMm >= result.minPitchMm - 1e-6 &&
              result.maxActualSpacingMm <= result.maxPitchMm + 1e-6)
              ? c.ok
              : c.ng
          }
          fontSize={8.2}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={600}
        >
          孔距 {result.totalBolts > 1 ? `${result.minActualSpacingMm.toFixed(0)}~${result.maxActualSpacingMm.toFixed(0)}` : '—'} mm
        </text>
        <text x={9} y={59} fill={c.muted} fontSize={7.8} fontFamily="JetBrains Mono, monospace">
          限值 [{result.minPitchMm}~{result.maxPitchMm}] ({input.corrosionCondition === 'weathering' ? '耐候鋼 14t' : '塗裝 24t'})
        </text>
        <text
          x={9}
          y={75}
          fill={
            result.minActualEdgeMm >= result.minEdgeMm - 1e-6 &&
            result.maxActualEdgeMm <= result.maxEdgeMm + 1e-6
              ? c.ok
              : c.ng
          }
          fontSize={8.2}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={600}
        >
          邊距 {result.minActualEdgeMm.toFixed(0)}~{result.maxActualEdgeMm.toFixed(0)} mm (限[{result.minEdgeMm}~{result.maxEdgeMm}])
        </text>
        <text x={9} y={89} fill={c.muted} fontSize={7.9} fontFamily="JetBrains Mono, monospace">
          <tspan fill={isEdgeOk(result.edgeLeftMm) ? c.muted : c.ng}>左{result.edgeLeftMm.toFixed(0)}</tspan>
          {' · '}
          <tspan fill={isEdgeOk(result.edgeRightMm) ? c.muted : c.ng}>右{result.edgeRightMm.toFixed(0)}</tspan>
          {' · '}
          <tspan fill={isEdgeOk(result.edgeTopMm) ? c.muted : c.ng}>上{result.edgeTopMm.toFixed(0)}</tspan>
          {' · '}
          <tspan fill={isEdgeOk(result.edgeBottomMm) ? c.muted : c.ng}>下{result.edgeBottomMm.toFixed(0)}</tspan>
        </text>
        <text x={9} y={105} fill={c.ok} fontSize={8} fontFamily="JetBrains Mono, monospace">
          CG=({result.centroidXMm.toFixed(0)}, {result.centroidYMm.toFixed(0)}) · D/C={result.geomRatio.toFixed(2)}
        </text>
        <text x={9} y={120} fill={c.warn} fontSize={8} fontFamily="JetBrains Mono, monospace">
          {input.weldSides === 2 ? '雙側' : '單側'}角焊 w={input.weldLegMm} · L={input.weldLengthMm} mm
        </text>
      </g>

      {/* Interactive Shear Tab Plate Resize Handles (right, top, bottom edges & corners) */}
      {interactive && onChangeCustomBolts && (() => {
        const edgeRightX = plateLeftX + pW;
        const edgeBotY = pY + pH;
        const edgeMidX = plateLeftX + pW / 2;
        const gripColor = (h: PlateResizeHandle) =>
          resizingHandle === h || hoveredHandle === h ? c.accent : c.steelStroke;
        const gripFill = (h: PlateResizeHandle) =>
          resizingHandle === h || hoveredHandle === h ? c.accent : c.bg;
        const gripOpacity = (h: PlateResizeHandle) =>
          resizingHandle === h ? 1 : hoveredHandle === h ? 0.95 : 0.72;
        const barLenX = Math.max(Math.min(pW * 0.36, 36), 16);
        const barLenY = Math.max(Math.min(pH * 0.28, 36), 16);
        const cornerSize = 6.5;

        return (
          <g>
            {/* Right edge (width W) */}
            <g
              className="cursor-ew-resize"
              onPointerDown={(e) => handleResizePointerDown(e, 'e')}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              onPointerCancel={handleResizePointerUp}
              onPointerEnter={() => setHoveredHandle('e')}
              onPointerLeave={() => setHoveredHandle((prev) => (prev === 'e' ? null : prev))}
              onClick={(e) => e.stopPropagation()}
            >
              <rect
                x={edgeRightX - 5}
                y={pY + 8}
                width={10}
                height={Math.max(pH - 16, 12)}
                fill="transparent"
              />
              <rect
                x={edgeRightX - 2.2}
                y={plateMidY - barLenY / 2}
                width={4.4}
                height={barLenY}
                rx={2.2}
                fill={gripFill('e')}
                stroke={gripColor('e')}
                strokeWidth={1.1}
                opacity={gripOpacity('e')}
              />
            </g>

            {/* Top edge (height H, symmetric) */}
            <g
              className="cursor-ns-resize"
              onPointerDown={(e) => handleResizePointerDown(e, 'n')}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              onPointerCancel={handleResizePointerUp}
              onPointerEnter={() => setHoveredHandle('n')}
              onPointerLeave={() => setHoveredHandle((prev) => (prev === 'n' ? null : prev))}
              onClick={(e) => e.stopPropagation()}
            >
              <rect
                x={plateLeftX + 8}
                y={pY - 5}
                width={Math.max(pW - 16, 12)}
                height={10}
                fill="transparent"
              />
              <rect
                x={edgeMidX - barLenX / 2}
                y={pY - 2.2}
                width={barLenX}
                height={4.4}
                rx={2.2}
                fill={gripFill('n')}
                stroke={gripColor('n')}
                strokeWidth={1.1}
                opacity={gripOpacity('n')}
              />
            </g>

            {/* Bottom edge (height H, symmetric) */}
            <g
              className="cursor-ns-resize"
              onPointerDown={(e) => handleResizePointerDown(e, 's')}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              onPointerCancel={handleResizePointerUp}
              onPointerEnter={() => setHoveredHandle('s')}
              onPointerLeave={() => setHoveredHandle((prev) => (prev === 's' ? null : prev))}
              onClick={(e) => e.stopPropagation()}
            >
              <rect
                x={plateLeftX + 8}
                y={edgeBotY - 5}
                width={Math.max(pW - 16, 12)}
                height={10}
                fill="transparent"
              />
              <rect
                x={edgeMidX - barLenX / 2}
                y={edgeBotY - 2.2}
                width={barLenX}
                height={4.4}
                rx={2.2}
                fill={gripFill('s')}
                stroke={gripColor('s')}
                strokeWidth={1.1}
                opacity={gripOpacity('s')}
              />
            </g>

            {/* Top-right corner (W & H) */}
            <g
              className="cursor-nesw-resize"
              onPointerDown={(e) => handleResizePointerDown(e, 'ne')}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              onPointerCancel={handleResizePointerUp}
              onPointerEnter={() => setHoveredHandle('ne')}
              onPointerLeave={() => setHoveredHandle((prev) => (prev === 'ne' ? null : prev))}
              onClick={(e) => e.stopPropagation()}
            >
              <rect x={edgeRightX - 8} y={pY - 8} width={16} height={16} fill="transparent" />
              <rect
                x={edgeRightX - cornerSize / 2}
                y={pY - cornerSize / 2}
                width={cornerSize}
                height={cornerSize}
                rx={1.5}
                fill={gripFill('ne')}
                stroke={gripColor('ne')}
                strokeWidth={1.2}
                opacity={gripOpacity('ne')}
              />
            </g>

            {/* Bottom-right corner (W & H) */}
            <g
              className="cursor-nwse-resize"
              onPointerDown={(e) => handleResizePointerDown(e, 'se')}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              onPointerCancel={handleResizePointerUp}
              onPointerEnter={() => setHoveredHandle('se')}
              onPointerLeave={() => setHoveredHandle((prev) => (prev === 'se' ? null : prev))}
              onClick={(e) => e.stopPropagation()}
            >
              <rect x={edgeRightX - 8} y={edgeBotY - 8} width={16} height={16} fill="transparent" />
              <rect
                x={edgeRightX - cornerSize / 2}
                y={edgeBotY - cornerSize / 2}
                width={cornerSize}
                height={cornerSize}
                rx={1.5}
                fill={gripFill('se')}
                stroke={gripColor('se')}
                strokeWidth={1.2}
                opacity={gripOpacity('se')}
              />
            </g>

            {/* Live dimension badge while dragging plate edge/corner */}
            {resizingHandle && (
              <g pointerEvents="none">
                <rect
                  x={Math.min(edgeRightX + 10, W - 142)}
                  y={Math.max(pY - 24, 30)}
                  width={126}
                  height={20}
                  rx={4}
                  fill={c.ink}
                  opacity={0.92}
                />
                <text
                  x={Math.min(edgeRightX + 10, W - 142) + 63}
                  y={Math.max(pY - 24, 30) + 13}
                  fill={c.bg}
                  fontSize={8.8}
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight={700}
                  textAnchor="middle"
                >
                  W={result.plateWidthMm.toFixed(0)} × H={result.plateHeightMm.toFixed(0)} mm
                </text>
              </g>
            )}
          </g>
        );
      })()}

      {/* Active Marquee Selection Box */}
      {marquee && Math.hypot(marquee.x2 - marquee.x1, marquee.y2 - marquee.y1) >= 5 && (() => {
        const mx = Math.min(marquee.x1, marquee.x2);
        const my = Math.min(marquee.y1, marquee.y2);
        const mw = Math.abs(marquee.x2 - marquee.x1);
        const mh = Math.abs(marquee.y2 - marquee.y1);
        return (
          <g pointerEvents="none">
            <rect
              x={mx}
              y={my}
              width={mw}
              height={mh}
              fill={c.accent}
              fillOpacity={0.14}
              stroke={c.accent}
              strokeWidth={1.2}
              strokeDasharray="4 2.5"
            />
            {marqueePreviewSet.size > 0 && (
              <text
                x={mx + mw - 3}
                y={my + mh - 4}
                fill={c.accent}
                fontSize={8.2}
                fontFamily="JetBrains Mono, monospace"
                fontWeight={700}
                textAnchor="end"
              >
                窗選 {marqueePreviewSet.size} 支
              </text>
            )}
          </g>
        );
      })()}
    </svg>
  );
};

/** Helper: cluster nearby 1D coordinates within tolerance (mm) for clean CAD dimension chains */
function clusterAxisCoords(values: number[], tolMm = 2.0): number[] {
  if (values.length === 0) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const groups: number[][] = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i++) {
    const cur = groups[groups.length - 1];
    if (Math.abs(sorted[i] - cur[cur.length - 1]) <= tolMm) {
      cur.push(sorted[i]);
    } else {
      groups.push([sorted[i]]);
    }
  }
  return groups.map((g) => g.reduce((s, v) => s + v, 0) / g.length);
}

const ANCHOR_STRESS_STOPS: Array<{ ratio: number; hex: string; rgb: [number, number, number] }> = [
  { ratio: 0.0, hex: '#0284c7', rgb: [2, 132, 199] },     // 深天藍（無拉力／極低受力）
  { ratio: 0.15, hex: '#06b6d4', rgb: [6, 182, 212] },    // 青藍
  { ratio: 0.3, hex: '#10b981', rgb: [16, 185, 129] },    // 翠綠
  { ratio: 0.45, hex: '#84cc16', rgb: [132, 204, 22] },   // 萊姆綠
  { ratio: 0.6, hex: '#eab308', rgb: [234, 179, 8] },     // 金黃
  { ratio: 0.75, hex: '#f97316', rgb: [249, 115, 22] },   // 鮮橘
  { ratio: 0.9, hex: '#ef4444', rgb: [239, 68, 68] },     // 正紅
  { ratio: 1.0, hex: '#be123c', rgb: [190, 18, 60] },     // 緋紅（極限 1.0）
  { ratio: 1.25, hex: '#7e22ce', rgb: [126, 34, 206] },   // 深紫紅（超限 NG）
];

function getAnchorStressStyle(ratio: number): { fill: string; textFill: string } {
  const r = Math.max(0, Number.isFinite(ratio) ? ratio : 0);
  const last = ANCHOR_STRESS_STOPS[ANCHOR_STRESS_STOPS.length - 1];
  let rgb: [number, number, number] = last.rgb;
  if (r <= ANCHOR_STRESS_STOPS[0].ratio) {
    rgb = ANCHOR_STRESS_STOPS[0].rgb;
  } else if (r < last.ratio) {
    for (let i = 0; i < ANCHOR_STRESS_STOPS.length - 1; i++) {
      const a = ANCHOR_STRESS_STOPS[i];
      const b = ANCHOR_STRESS_STOPS[i + 1];
      if (r >= a.ratio && r <= b.ratio) {
        const t = (r - a.ratio) / Math.max(b.ratio - a.ratio, 1e-6);
        rgb = [
          Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t),
          Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t),
          Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t),
        ];
        break;
      }
    }
  }
  const lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
  return {
    fill: `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`,
    textFill: lum > 162 ? '#0f172a' : '#ffffff',
  };
}

/** 求直線 c0 + cx·x + cy·y = level 與底板矩形 [-N/2,N/2]×[-B/2,B/2] 的交點線段與傾角 */
function computePlateIsoSegment(
  N: number,
  B: number,
  c0: number,
  cx: number,
  cy: number,
  level = 0
): { p1: { x: number; y: number }; p2: { x: number; y: number }; angleDeg: number } | null {
  const halfN = N / 2;
  const halfB = B / 2;
  const cEff = c0 - level;
  const eps = 1e-6;
  const hits: Array<{ x: number; y: number }> = [];

  if (Math.abs(cy) > 1e-12) {
    const yL = -(cEff + cx * -halfN) / cy;
    if (yL >= -halfB - eps && yL <= halfB + eps) {
      hits.push({ x: -halfN, y: Math.max(-halfB, Math.min(halfB, yL)) });
    }
    const yR = -(cEff + cx * halfN) / cy;
    if (yR >= -halfB - eps && yR <= halfB + eps) {
      hits.push({ x: halfN, y: Math.max(-halfB, Math.min(halfB, yR)) });
    }
  }
  if (Math.abs(cx) > 1e-12) {
    const xB = -(cEff + cy * -halfB) / cx;
    if (xB >= -halfN - eps && xB <= halfN + eps) {
      hits.push({ x: Math.max(-halfN, Math.min(halfN, xB)), y: -halfB });
    }
    const xT = -(cEff + cy * halfB) / cx;
    if (xT >= -halfN - eps && xT <= halfN + eps) {
      hits.push({ x: Math.max(-halfN, Math.min(halfN, xT)), y: halfB });
    }
  }

  // Deduplicate corner hits
  const unique: Array<{ x: number; y: number }> = [];
  for (const h of hits) {
    if (!unique.some((u) => Math.hypot(u.x - h.x, u.y - h.y) < 1e-2)) {
      unique.push(h);
    }
  }
  if (unique.length < 2) return null;

  // Pick the farthest pair if >2 due to numerical tolerance
  let p1 = unique[0];
  let p2 = unique[1];
  let bestDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  for (let i = 0; i < unique.length; i++) {
    for (let j = i + 1; j < unique.length; j++) {
      const d = Math.hypot(unique[j].x - unique[i].x, unique[j].y - unique[i].y);
      if (d > bestDist) {
        bestDist = d;
        p1 = unique[i];
        p2 = unique[j];
      }
    }
  }
  if (bestDist < 1e-2) return null;

  // Order consistently so dx >= 0 (or dy >= 0 when vertical)
  if (p2.x < p1.x - 1e-4 || (Math.abs(p2.x - p1.x) <= 1e-4 && p2.y < p1.y)) {
    const tmp = p1;
    p1 = p2;
    p2 = tmp;
  }
  const angleDeg = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
  return { p1, p2, angleDeg };
}

/** Sutherland-Hodgman 裁剪：求底板矩形 [-N/2,N/2]×[-B/2,B/2] 內滿足 sign*(c0 + cx·x + cy·y) ≥ 0 之半平面多邊形 */
function clipPlateHalfPlanePolygon(
  N: number,
  B: number,
  c0: number,
  cx: number,
  cy: number,
  sign: 1 | -1 = 1
): Array<{ x: number; y: number }> {
  const poly: Array<{ x: number; y: number }> = [
    { x: -N / 2, y: -B / 2 },
    { x: N / 2, y: -B / 2 },
    { x: N / 2, y: B / 2 },
    { x: -N / 2, y: B / 2 },
  ];
  const evalFn = (p: { x: number; y: number }) => sign * (c0 + cx * p.x + cy * p.y);
  const out: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const fa = evalFn(a);
    const fb = evalFn(b);
    const inA = fa >= -1e-9;
    const inB = fb >= -1e-9;
    if (inA && inB) {
      out.push(b);
    } else if (inA && !inB) {
      const t = Math.max(0, Math.min(1, fa / Math.max(fa - fb, 1e-12)));
      out.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    } else if (!inA && inB) {
      const t = Math.max(0, Math.min(1, -fa / Math.max(fb - fa, 1e-12)));
      out.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
      out.push(b);
    }
  }
  return out;
}

const PLATE_TENSION_COLOR_STOPS: Array<{ t: number; hex: string }> = [
  { t: 0.0, hex: '#dbeafe' }, // 靠中性軸：極淺冰藍
  { t: 0.35, hex: '#7dd3fc' }, // 淺天藍
  { t: 0.7, hex: '#3b82f6' }, // 亮藍
  { t: 1.0, hex: '#1d4ed8' }, // 最大拉區：深鈷藍
];

const PLATE_COMPRESSION_COLOR_STOPS = (overBearing: boolean): Array<{ t: number; hex: string }> => [
  { t: 0.0, hex: '#d1fae5' }, // 靠中性軸：極淺薄荷綠
  { t: 0.25, hex: '#4ade80' }, // 翠綠
  { t: 0.5, hex: '#facc15' }, // 金黃
  { t: 0.75, hex: '#fb923c' }, // 鮮橘
  { t: 1.0, hex: overBearing ? '#b91c1c' : '#ef4444' }, // 最大壓區：正紅／超限深紅
];

/** 4. Column Base Plate & Anchor Rod Plan + Stress Elevation SVG (Interactive X/Y Anchors + Column X/Y Rotation) */
export const BasePlateSvg: React.FC<{
  input: SteelBasePlateInput;
  result: SteelBasePlateResult;
  unit: SteelUnitSystem;
  isDark: boolean;
  interactive?: boolean;
  snapMm?: number;
  selectedAnchorId?: string | null;
  selectedAnchorIds?: string[];
  onSelectAnchor?: (id: string | null) => void;
  onSelectAnchors?: (ids: string[]) => void;
  onChangeCustomAnchors?: (anchors: CustomAnchorCoord[]) => void;
  sectionViewMode?: BasePlateViewMode;
  camera3D?: BasePlate3DCamera;
  onChangeCamera3D?: (next: BasePlate3DCamera) => void;
}> = ({
  input,
  result,
  unit,
  isDark,
  interactive = false,
  snapMm = 10,
  selectedAnchorId = null,
  selectedAnchorIds,
  onSelectAnchor,
  onSelectAnchors,
  onChangeCustomAnchors,
  sectionViewMode = '3d',
  camera3D,
  onChangeCamera3D,
}) => {
  const c = getPalette(isDark);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [marquee, setMarquee] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    additive: boolean;
  } | null>(null);
  const justMarqueedRef = useRef(false);
  const dragSnapshotRef = useRef<{
    anchorId: string;
    movingIds: Set<string>;
    startPosMm: { xMm: number; yMm: number };
    origAnchors: CustomAnchorCoord[];
  } | null>(null);
  const [internalCamera, setInternalCamera] = useState<BasePlate3DCamera>({
    yawDeg: BASE_PLATE_3D_PRESETS[0].yawDeg,
    pitchDeg: BASE_PLATE_3D_PRESETS[0].pitchDeg,
  });
  const activeCamera = camera3D ?? internalCamera;
  const handleCameraChange = onChangeCamera3D ?? setInternalCamera;

  const effectiveSelectedIds = selectedAnchorIds ?? (selectedAnchorId ? [selectedAnchorId] : []);
  const selectedSet = new Set(effectiveSelectedIds);
  const notifySelection = (ids: string[]) => {
    const dedup = Array.from(new Set(ids));
    if (onSelectAnchors) {
      onSelectAnchors(dedup);
    } else {
      onSelectAnchor?.(dedup.length > 0 ? dedup[dedup.length - 1] : null);
    }
  };

  const W = 796;
  const H = 456;

  // Left half: Plan view (shows Concrete Pedestal N2 x B2 + Steel Base Plate N x B + Anchors)
  const planCx = 204;
  const planCy = 206;
  const plateN = Math.max(input.plateNMm, 1);
  const plateB = Math.max(input.plateBMm, 1);
  const pedN = Math.max(input.pedestalNMm, plateN);
  const pedB = Math.max(input.pedestalBMm, plateB);
  const pedHeightMm = result.concreteCh17.pedestalHeightMm;

  const maxPlate = Math.max(plateN, plateB);
  const pScale = 152 / maxPlate;
  const drawN = plateN * pScale;
  const drawB = plateB * pScale;
  const plateLeft = planCx - drawN / 2;
  const plateRight = planCx + drawN / 2;
  const plateTop = planCy - drawB / 2;
  const plateBottom = planCy + drawB / 2;

  // Concrete pedestal outer frame around base plate (proportional margin clamped so anchors stay crisp & draggable)
  const pedMarginX =
    pedN <= plateN + 1
      ? 0
      : Math.min(Math.max(((pedN - plateN) / 2) * pScale, 14), 34);
  const pedMarginY =
    pedB <= plateB + 1
      ? 0
      : Math.min(Math.max(((pedB - plateB) / 2) * pScale, 14), 32);
  const pedLeft = plateLeft - pedMarginX;
  const pedRight = plateRight + pedMarginX;
  const pedTop = plateTop - pedMarginY;
  const pedBottom = plateBottom + pedMarginY;
  const drawPedN = pedRight - pedLeft;
  const drawPedB = pedBottom - pedTop;

  const toPlanX = (xMm: number) => planCx + xMm * pScale;
  const toPlanY = (yMm: number) => planCy - yMm * pScale;

  // True scaled column cross-section geometry with X / Y orientation (NO column dimensions)
  const colSec = result.colSection;
  const isRotatedY = result.columnOrientation === 'Y';
  const colD = colSec.dMm * pScale;
  const colBf = colSec.bfMm * pScale;
  const colTf = Math.min(Math.max(colSec.tfMm * pScale, 2.2), colD * 0.42);
  const colTw = Math.min(Math.max(colSec.twMm * pScale, 2.0), colBf * 0.42);

  // Anchor coordinates in plate-center frame (xMm: +right, yMm: +up)
  const anchors = result.anchors;
  const minEdgeClamp = Math.min(Math.max(input.anchorDiaMm, 20), Math.min(plateN, plateB) * 0.35);

  const clientToSvgPt = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const local = pt.matrixTransform(ctm.inverse());
    return { x: local.x, y: local.y };
  };

  const clientToPlateCenterMm = (clientX: number, clientY: number) => {
    const local = clientToSvgPt(clientX, clientY);
    if (!local) return null;
    return {
      xMm: (local.x - planCx) / pScale,
      yMm: (planCy - local.y) / pScale,
    };
  };

  const snapAndClamp = (rawX: number, rawY: number, step: number) => {
    const s = Math.max(step, 1);
    const maxX = Math.max(plateN / 2 - minEdgeClamp, 0);
    const maxY = Math.max(plateB / 2 - minEdgeClamp, 0);
    const clampedX = Math.max(-maxX, Math.min(maxX, Math.round(rawX / s) * s));
    const clampedY = Math.max(-maxY, Math.min(maxY, Math.round(rawY / s) * s));
    return {
      xMm: Math.round(clampedX * 10) / 10,
      yMm: Math.round(clampedY * 10) / 10,
    };
  };

  const handlePlanSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!interactive || e.button !== 0) return;
    const pt = clientToSvgPt(e.clientX, e.clientY);
    // Start marquee only inside the left Plan View pane (right pane x >= 404 is 3D orbit / elevation)
    if (!pt || pt.x >= 404) return;
    (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
    setMarquee({
      x1: pt.x,
      y1: pt.y,
      x2: pt.x,
      y2: pt.y,
      additive: e.shiftKey,
    });
  };

  const handlePlanSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!marquee) return;
    const pt = clientToSvgPt(e.clientX, e.clientY);
    if (!pt) return;
    setMarquee((prev) =>
      prev
        ? {
            ...prev,
            x2: Math.max(2, Math.min(402, pt.x)),
            y2: Math.max(2, Math.min(H - 2, pt.y)),
          }
        : null
    );
  };

  const handlePlanSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!marquee) return;
    try {
      (e.currentTarget as SVGSVGElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const dist = Math.hypot(marquee.x2 - marquee.x1, marquee.y2 - marquee.y1);
    if (dist >= 5) {
      const minX = Math.min(marquee.x1, marquee.x2);
      const maxX = Math.max(marquee.x1, marquee.x2);
      const minY = Math.min(marquee.y1, marquee.y2);
      const maxY = Math.max(marquee.y1, marquee.y2);
      const hitIds = anchors
        .filter((a) => {
          const ax = toPlanX(a.xMm);
          const ay = toPlanY(a.yMm);
          return ax >= minX && ax <= maxX && ay >= minY && ay <= maxY;
        })
        .map((a) => a.id);
      const nextIds = marquee.additive ? [...effectiveSelectedIds, ...hitIds] : hitIds;
      notifySelection(nextIds);
      justMarqueedRef.current = true;
      window.setTimeout(() => {
        justMarqueedRef.current = false;
      }, 0);
    }
    setMarquee(null);
  };

  const handleAnchorPointerDown = (
    e: React.PointerEvent<SVGGElement>,
    anchorId: string
  ) => {
    if (!interactive || !onChangeCustomAnchors) return;
    e.stopPropagation();
    if (e.shiftKey) {
      const next = selectedSet.has(anchorId)
        ? effectiveSelectedIds.filter((id) => id !== anchorId)
        : [...effectiveSelectedIds, anchorId];
      notifySelection(next);
      return;
    }
    const pos = clientToPlateCenterMm(e.clientX, e.clientY);
    if (!pos) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const movingIds = selectedSet.has(anchorId)
      ? new Set(effectiveSelectedIds)
      : new Set([anchorId]);
    if (!selectedSet.has(anchorId)) {
      notifySelection([anchorId]);
    }
    setDraggingId(anchorId);
    dragSnapshotRef.current = {
      anchorId,
      movingIds,
      startPosMm: pos,
      origAnchors: anchors.map((a) => ({ ...a })),
    };
  };

  const handleAnchorPointerMove = (e: React.PointerEvent<SVGGElement>) => {
    const snap = dragSnapshotRef.current;
    if (!draggingId || !snap || !interactive || !onChangeCustomAnchors) return;
    const pos = clientToPlateCenterMm(e.clientX, e.clientY);
    if (!pos) return;
    const step = e.shiftKey ? 1 : snapMm;
    if (snap.movingIds.size <= 1) {
      const { xMm, yMm } = snapAndClamp(pos.xMm, pos.yMm, step);
      const next = snap.origAnchors.map((a) =>
        a.id === draggingId ? { ...a, xMm, yMm } : a
      );
      onChangeCustomAnchors(next);
      return;
    }
    // Rigid-body group drag preserving anchor-to-anchor spacing
    const s = Math.max(step, 1);
    const rawDx = Math.round((pos.xMm - snap.startPosMm.xMm) / s) * s;
    const rawDy = Math.round((pos.yMm - snap.startPosMm.yMm) / s) * s;
    const maxX = Math.max(plateN / 2 - minEdgeClamp, 0);
    const maxY = Math.max(plateB / 2 - minEdgeClamp, 0);
    let minDx = -Infinity;
    let maxDx = Infinity;
    let minDy = -Infinity;
    let maxDy = Infinity;
    for (const a of snap.origAnchors) {
      if (!snap.movingIds.has(a.id)) continue;
      minDx = Math.max(minDx, -maxX - a.xMm);
      maxDx = Math.min(maxDx, maxX - a.xMm);
      minDy = Math.max(minDy, -maxY - a.yMm);
      maxDy = Math.min(maxDy, maxY - a.yMm);
    }
    const clampedDx = Math.max(minDx, Math.min(maxDx, rawDx));
    const clampedDy = Math.max(minDy, Math.min(maxDy, rawDy));
    const next = snap.origAnchors.map((a) =>
      snap.movingIds.has(a.id)
        ? {
            ...a,
            xMm: Math.round((a.xMm + clampedDx) * 10) / 10,
            yMm: Math.round((a.yMm + clampedDy) * 10) / 10,
          }
        : a
    );
    onChangeCustomAnchors(next);
  };

  const handleAnchorPointerUp = (e: React.PointerEvent<SVGGElement>) => {
    if (!draggingId) return;
    try {
      (e.currentTarget as Element).releasePointerCapture(e.pointerId);
    } catch {
      // ignore if pointer capture already released
    }
    dragSnapshotRef.current = null;
    setDraggingId(null);
  };

  const handlePlateDoubleClick = (e: React.MouseEvent<SVGRectElement>) => {
    if (!interactive || !onChangeCustomAnchors) return;
    const pos = clientToPlateCenterMm(e.clientX, e.clientY);
    if (!pos) return;
    const { xMm, yMm } = snapAndClamp(pos.xMm, pos.yMm, snapMm);
    const newId = `a-${Date.now().toString(36)}`;
    const next: CustomAnchorCoord[] = [
      ...anchors.map((a) => ({ ...a })),
      { id: newId, xMm, yMm },
    ];
    onChangeCustomAnchors(next);
    notifySelection([newId]);
  };

  const marqueePreviewSet = (() => {
    const s = new Set<string>();
    if (!marquee || Math.hypot(marquee.x2 - marquee.x1, marquee.y2 - marquee.y1) < 5) return s;
    const minX = Math.min(marquee.x1, marquee.x2);
    const maxX = Math.max(marquee.x1, marquee.x2);
    const minY = Math.min(marquee.y1, marquee.y2);
    const maxY = Math.max(marquee.y1, marquee.y2);
    for (const a of anchors) {
      const ax = toPlanX(a.xMm);
      const ay = toPlanY(a.yMm);
      if (ax >= minX && ax <= maxX && ay >= minY && ay <= maxY) s.add(a.id);
    }
    return s;
  })();

  // Clustered unique X-coordinates (measured from left plate edge, 0 -> plateN)
  const xFromLeftMm = clusterAxisCoords(
    anchors.map((a) => a.xMm + plateN / 2),
    2.0
  );
  const hStopsMm = [0, ...xFromLeftMm, plateN];
  const hStopsPx = hStopsMm.map((v) => plateLeft + v * pScale);

  // Clustered unique Y-coordinates (measured from top plate edge downward, 0 -> plateB)
  const yFromTopMm = clusterAxisCoords(
    anchors.map((a) => plateB / 2 - a.yMm),
    2.0
  );
  const vStopsMm = [0, ...yFromTopMm, plateB];
  const vStopsPx = vStopsMm.map((v) => plateTop + v * pScale);

  // Check whether inner X/Y pitches are uniform & crowded for compact display
  const innerVSegsMm = vStopsMm.slice(1, -2).map((v, i) => vStopsMm[i + 2] - v);
  const innerVUniform =
    innerVSegsMm.length > 2 &&
    innerVSegsMm.every((d) => Math.abs(d - innerVSegsMm[0]) <= 2.5);
  const minInnerVPx =
    innerVSegsMm.length > 0 ? Math.min(...innerVSegsMm) * pScale : 999;
  const compactVerticalPitches = innerVUniform && minInnerVPx < 13.5;

  const innerHSegsMm = hStopsMm.slice(1, -2).map((v, i) => hStopsMm[i + 2] - v);
  const innerHUniform =
    innerHSegsMm.length > 2 &&
    innerHSegsMm.every((d) => Math.abs(d - innerHSegsMm[0]) <= 2.5);
  const minInnerHPx =
    innerHSegsMm.length > 0 ? Math.min(...innerHSegsMm) * pScale : 999;
  const compactHorizPitches = innerHUniform && minInnerHPx < 18;

  // Dimension line positions (clearly separated between pedestal outer dimensions & plate/anchor chains)
  const xDimRight = pedRight + 14;
  const xDimLeftPlate = pedLeft - 14;
  const xDimLeftPed = pedLeft - 36;
  const yDimTopPed = pedTop - 16;
  const yDimBot1 = pedBottom + 14;
  const yDimBot2 = pedBottom + 36;

  // Build H-section (RH/BH) SVG path for both X (0°) and Y (90°) column orientations
  const buildHSectionPath = () => {
    if (!isRotatedY) {
      const xL = planCx - colD / 2;
      const xR = planCx + colD / 2;
      const yT = planCy - colBf / 2;
      const yB = planCy + colBf / 2;
      const xLi = xL + colTf;
      const xRi = xR - colTf;
      const yWt = planCy - colTw / 2;
      const yWb = planCy + colTw / 2;
      return [
        `M ${xL} ${yT}`,
        `H ${xLi}`,
        `V ${yWt}`,
        `H ${xRi}`,
        `V ${yT}`,
        `H ${xR}`,
        `V ${yB}`,
        `H ${xRi}`,
        `V ${yWb}`,
        `H ${xLi}`,
        `V ${yB}`,
        `H ${xL}`,
        'Z',
      ].join(' ');
    }
    const xL = planCx - colBf / 2;
    const xR = planCx + colBf / 2;
    const yT = planCy - colD / 2;
    const yB = planCy + colD / 2;
    const yTi = yT + colTf;
    const yBi = yB - colTf;
    const xWl = planCx - colTw / 2;
    const xWr = planCx + colTw / 2;
    return [
      `M ${xL} ${yT}`,
      `H ${xR}`,
      `V ${yTi}`,
      `H ${xWr}`,
      `V ${yBi}`,
      `H ${xR}`,
      `V ${yB}`,
      `H ${xL}`,
      `V ${yBi}`,
      `H ${xWl}`,
      `V ${yTi}`,
      `H ${xL}`,
      'Z',
    ].join(' ');
  };

  // Right half: Side elevation & stress block (looking along Y, horizontal = X / plate N & pedestal N2)
  const groutMm =
    input.groutThicknessMm !== undefined
      ? Math.max(0, input.groutThicknessMm)
      : result.contactSurfaceType === 'grout_above'
        ? 50
        : 0;
  const elX0 = 472;
  const elW = 240;
  const plateTopY = 166;
  const plateH = 14;
  const plateBotY = plateTopY + plateH;
  const groutH = groutMm > 0 ? Math.min(Math.max(groutMm * 0.22, 10), 16) : 0;
  const pedTopY = plateBotY + groutH;
  const pedH = 333 - pedTopY;
  const elPedMarginX =
    pedN <= plateN + 1
      ? 6
      : Math.min(Math.max(((pedN - plateN) / 2 / plateN) * elW, 18), 40);
  const elPedX = elX0 - elPedMarginX;
  const elPedW = elW + 2 * elPedMarginX;
  const yFrac = Math.min(Math.max(result.bearingLengthYMm / plateN, 0.08), 1.0);
  const yWidthPx = elW * yFrac;

  // Elevation column shaft scaled to actual column dimension along N/X (d if X, bf if Y)
  const colWidthAlongNMm = isRotatedY ? colSec.bfMm : colSec.dMm;
  const colShaftW = Math.min(Math.max((colWidthAlongNMm / plateN) * elW, 34), elW * 0.88);
  const colShaftX = elX0 + (elW - colShaftW) / 2;
  const colShaftCenter = elX0 + elW / 2;
  const colShaftWallPx = Math.min(
    Math.max(
      ((colSec.category === 'RH' || colSec.category === 'BH' ? colSec.tfMm : colSec.twMm) / plateN) * elW,
      2.5
    ),
    colShaftW * 0.22
  );
  const colWebHalfPx = Math.min(
    Math.max(((colSec.twMm / plateN) * elW) / 2, 1.8),
    colShaftW * 0.16
  );

  // Elevation anchor rod horizontal positions for every unique clustered X-position
  const elAnchorXs = xFromLeftMm.map((xLmm) => ({
    xFromLeftMm: xLmm,
    xCenterMm: xLmm - plateN / 2,
    svgX: elX0 + Math.min(Math.max(xLmm / plateN, 0.03), 0.97) * elW,
  }));
  const elLeftmost = elAnchorXs[0];
  const elRightmost = elAnchorXs[elAnchorXs.length - 1];
  const hefRatio = Math.min(Math.max(input.anchorEmbedmentMm / Math.max(pedHeightMm, 150), 0.25), 0.88);
  const elAnchorBotY = pedTopY + pedH * hefRatio;

  // Compute governing per-anchor D/C utilization (combining TW steel §10.3-3 & Concrete Ch.17 §17.6.1/§17.7.1/§17.8)
  const anchorUtils = anchors.map((_, idx) => {
    const af = result.anchorForces[idx];
    const tKN = af?.tensionKN ?? 0;
    const vKN = af?.shearResultantKN ?? 0;
    const rN = tKN > 1e-4 ? tKN / Math.max(result.concreteCh17.phiNsaSingleKN, 0.1) : 0;
    const rV = vKN > 1e-4 ? vKN / Math.max(result.concreteCh17.phiVsaSingleKN, 0.1) : 0;
    const ch17Comb = rN <= 0.2 || rV <= 0.2 ? Math.max(rN, rV) : (rN + rV) / 1.2;
    return Math.max(af?.steelInteractionRatio ?? 0, ch17Comb);
  });

  // Selected anchor live readout details
  const primaryAnchorId =
    effectiveSelectedIds.length === 1 ? effectiveSelectedIds[0] : selectedAnchorId;
  const selectedIndex =
    effectiveSelectedIds.length === 1 && primaryAnchorId
      ? anchors.findIndex((a) => a.id === primaryAnchorId)
      : -1;
  const selectedAnchor = selectedIndex >= 0 ? anchors[selectedIndex] : null;
  const pedStrokeCol = isDark ? '#94a3b8' : '#475569';

  // Compute multi-stop diverging stress gradient & inclined neutral axis across the steel base plate
  const plateStressField = (() => {
    const c0 = result.bearingPlaneC0;
    const cx = result.bearingPlaneCx;
    const cy = result.bearingPlaneCy;
    const gMag = Math.hypot(cx, cy);
    const corners = [
      { x: -plateN / 2, y: -plateB / 2 },
      { x: plateN / 2, y: -plateB / 2 },
      { x: plateN / 2, y: plateB / 2 },
      { x: -plateN / 2, y: plateB / 2 },
    ];
    const sVals = corners.map((pt) => c0 + cx * pt.x + cy * pt.y);
    const sMin = Math.min(...sVals);
    const sMax = Math.max(...sVals);
    const overBearing = result.bearingRatio > 1.0;
    const compStops = PLATE_COMPRESSION_COLOR_STOPS(overBearing);
    const naNeutralHex = isDark ? '#1e293b' : '#f8fafc';

    // Uniform pure compression, pure uplift, or unloaded neutral state (no bending gradient)
    if (gMag < 1e-9 || sMax - sMin < 1e-9) {
      const isNeutralZero = Math.abs(c0) < 1e-6;
      const isUniformComp = c0 > 1e-6;
      const uniformFill = isNeutralZero
        ? c.steelFill
        : isUniformComp
          ? overBearing
            ? '#ef4444'
            : result.bearingRatio > 0.75
              ? '#fb923c'
              : result.bearingRatio > 0.45
                ? '#facc15'
                : '#4ade80'
          : '#3b82f6';
      return {
        hasGradient: false,
        uniformFill,
        uniformLabel: isNeutralZero ? '' : isUniformComp ? '底板全壓 C+' : '底板全拉 T−',
        isUniformComp,
        x1: plateLeft,
        y1: planCy,
        x2: plateRight,
        y2: planCy,
        stops: [] as Array<{ offset: number; color: string }>,
        naSeg: null as ReturnType<typeof computePlateIsoSegment>,
        compIsoSegs: [] as Array<NonNullable<ReturnType<typeof computePlateIsoSegment>>>,
        tensIsoSegs: [] as Array<NonNullable<ReturnType<typeof computePlateIsoSegment>>>,
        hasComp: isUniformComp,
        hasTens: !isNeutralZero && !isUniformComp,
        compBadgePos: null as { x: number; y: number } | null,
        tensBadgePos: null as { x: number; y: number } | null,
      };
    }

    // SVG gradient unit vector pointing strictly toward increasing compression (+s), perpendicular to inclined N.A.
    const ux = cx / gMag;
    const uy = -cy / gMag; // SVG Y is downward while engineering +Y is upward
    const tMin = ((sMin - c0) / gMag) * pScale;
    const tMax = ((sMax - c0) / gMag) * pScale;
    const x1 = planCx + ux * tMin;
    const y1 = planCy + uy * tMin;
    const x2 = planCx + ux * tMax;
    const y2 = planCy + uy * tMax;

    const span = sMax - sMin;
    const toOffset = (sVal: number) => Math.max(0, Math.min(1, (sVal - sMin) / span));
    const stops: Array<{ offset: number; color: string }> = [];

    const hasTens = sMin < -1e-6;
    const hasComp = sMax > 1e-6;

    if (hasTens && hasComp) {
      // Tension side (sMin -> 0): deep cobalt -> bright blue -> sky -> ice blue
      for (let i = PLATE_TENSION_COLOR_STOPS.length - 1; i >= 0; i--) {
        const st = PLATE_TENSION_COLOR_STOPS[i];
        const sVal = sMin * Math.max(st.t, 0.02);
        stops.push({ offset: toOffset(sVal), color: st.hex });
      }
      // Crisp neutral axis band at s = 0
      stops.push({ offset: toOffset(0), color: naNeutralHex });
      // Compression side (0 -> sMax): mint -> emerald -> yellow -> orange -> red
      for (let i = 0; i < compStops.length; i++) {
        const st = compStops[i];
        const sVal = sMax * Math.max(st.t, 0.02);
        stops.push({ offset: toOffset(sVal), color: st.hex });
      }
    } else if (hasComp) {
      // Entire plate in compression (e.g., kern small eccentricity): map [sMin/sMax, 1] on compression spectrum
      const fracMin = Math.max(0, sMin / Math.max(sMax, 1e-9));
      for (const st of compStops) {
        if (st.t <= fracMin) continue;
        stops.push({ offset: toOffset(st.t * sMax), color: st.hex });
      }
      // Interpolate start color at offset 0
      const startStop =
        compStops.find((st) => st.t >= fracMin) ?? compStops[compStops.length - 1];
      stops.unshift({ offset: 0, color: startStop.hex });
    } else {
      // Entire plate in tension/uplift
      const fracMax = Math.max(0, sMax / Math.min(sMin, -1e-9));
      for (let i = PLATE_TENSION_COLOR_STOPS.length - 1; i >= 0; i--) {
        const st = PLATE_TENSION_COLOR_STOPS[i];
        if (st.t <= fracMax) continue;
        stops.push({ offset: toOffset(st.t * sMin), color: st.hex });
      }
      const endStop =
        PLATE_TENSION_COLOR_STOPS.find((st) => st.t >= fracMax) ??
        PLATE_TENSION_COLOR_STOPS[0];
      stops.push({ offset: 1, color: endStop.hex });
    }

    stops.sort((a, b) => a.offset - b.offset);

    const naSeg = hasTens && hasComp ? computePlateIsoSegment(plateN, plateB, c0, cx, cy, 0) : null;

    // Iso-stress contour lines parallel to the neutral axis
    const compIsoSegs: Array<NonNullable<ReturnType<typeof computePlateIsoSegment>>> = [];
    if (hasComp) {
      for (const frac of [0.25, 0.5, 0.75]) {
        const lvl = sMax * frac;
        if (lvl > Math.max(sMin, 0) + 1e-6 && lvl < sMax - 1e-6) {
          const seg = computePlateIsoSegment(plateN, plateB, c0, cx, cy, lvl);
          if (seg) compIsoSegs.push(seg);
        }
      }
    }
    const tensIsoSegs: Array<NonNullable<ReturnType<typeof computePlateIsoSegment>>> = [];
    if (hasTens) {
      for (const frac of [0.35, 0.7]) {
        const lvl = sMin * frac;
        if (lvl < Math.min(sMax, 0) - 1e-6 && lvl > sMin + 1e-6) {
          const seg = computePlateIsoSegment(plateN, plateB, c0, cx, cy, lvl);
          if (seg) tensIsoSegs.push(seg);
        }
      }
    }

    // Place C+ and T- labels inside their respective polygons, nudged gently toward the peak corner away from the column
    const placeZoneBadge = (sign: 1 | -1) => {
      const poly = clipPlateHalfPlanePolygon(plateN, plateB, c0, cx, cy, sign);
      if (poly.length < 3) return null;
      const cxP = poly.reduce((acc, p) => acc + p.x, 0) / poly.length;
      const cyP = poly.reduce((acc, p) => acc + p.y, 0) / poly.length;
      // Find peak vertex in this zone
      let peak = poly[0];
      let bestVal = sign * (c0 + cx * peak.x + cy * peak.y);
      for (const p of poly) {
        const v = sign * (c0 + cx * p.x + cy * p.y);
        if (v > bestVal) {
          bestVal = v;
          peak = p;
        }
      }
      // Blend centroid toward peak corner (45%) so label clears the central column cross-section
      const bxMm = cxP * 0.55 + peak.x * 0.45;
      const byMm = cyP * 0.55 + peak.y * 0.45;
      const sx = Math.max(plateLeft + 27, Math.min(plateRight - 27, toPlanX(bxMm)));
      const sy = Math.max(plateTop + 10, Math.min(plateBottom - 10, toPlanY(byMm)));
      return { x: sx, y: sy };
    };

    return {
      hasGradient: true,
      uniformFill: c.steelFill,
      uniformLabel: '',
      isUniformComp: false,
      x1,
      y1,
      x2,
      y2,
      stops,
      naSeg,
      compIsoSegs,
      tensIsoSegs,
      hasComp,
      hasTens,
      compBadgePos: hasComp ? placeZoneBadge(1) : null,
      tensBadgePos: hasTens ? placeZoneBadge(-1) : null,
    };
  })();

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      className="h-full w-full select-none touch-none"
      onPointerDown={handlePlanSvgPointerDown}
      onPointerMove={handlePlanSvgPointerMove}
      onPointerUp={handlePlanSvgPointerUp}
      onPointerCancel={handlePlanSvgPointerUp}
      onClick={() => {
        if (justMarqueedRef.current) {
          justMarqueedRef.current = false;
          return;
        }
        if (interactive && !draggingId) notifySelection([]);
      }}
    >
      <defs>
        <linearGradient id="anchor-stress-scale-grad" x1="0%" y1="0%" x2="100%" y2="0%">
          {ANCHOR_STRESS_STOPS.map((st) => (
            <stop
              key={st.ratio}
              offset={`${Math.min(100, (st.ratio / 1.25) * 100).toFixed(1)}%`}
              stopColor={st.hex}
            />
          ))}
        </linearGradient>
        <clipPath id="bp-plate-clip">
          <rect x={plateLeft} y={plateTop} width={drawN} height={drawB} />
        </clipPath>
        {plateStressField.hasGradient && (
          <linearGradient
            id="bp-plate-stress-grad"
            gradientUnits="userSpaceOnUse"
            x1={plateStressField.x1}
            y1={plateStressField.y1}
            x2={plateStressField.x2}
            y2={plateStressField.y2}
          >
            {plateStressField.stops.map((st, i) => (
              <stop
                key={`bps-${i}`}
                offset={`${(st.offset * 100).toFixed(2)}%`}
                stopColor={st.color}
              />
            ))}
          </linearGradient>
        )}
        <linearGradient id="bp-plate-legend-grad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#1d4ed8" />
          <stop offset="18%" stopColor="#3b82f6" />
          <stop offset="36%" stopColor="#7dd3fc" />
          <stop offset="48%" stopColor="#dbeafe" />
          <stop offset="50%" stopColor={isDark ? '#1e293b' : '#f8fafc'} />
          <stop offset="52%" stopColor="#d1fae5" />
          <stop offset="65%" stopColor="#4ade80" />
          <stop offset="78%" stopColor="#facc15" />
          <stop offset="90%" stopColor="#fb923c" />
          <stop offset="100%" stopColor={result.bearingRatio > 1.0 ? '#b91c1c' : '#ef4444'} />
        </linearGradient>
        <pattern id="bp-grout-stipple" width="8" height="6" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="0.85" fill={isDark ? '#fbbf24' : '#b45309'} fillOpacity={isDark ? 0.55 : 0.45} />
          <circle cx="6" cy="4.5" r="0.75" fill={isDark ? '#f59e0b' : '#92400e'} fillOpacity={isDark ? 0.48 : 0.4} />
          <circle cx="5.5" cy="1.5" r="0.55" fill={isDark ? '#fde68a' : '#d97706'} fillOpacity={0.35} />
        </pattern>
      </defs>
      <rect width={W} height={H} fill={c.bg} rx={4} />
      <text x={16} y={22} fill={c.ink} fontSize={11.5} fontWeight={700}>
        柱底板（線性接觸＋2D 板 FEM）與錨栓受力分佈圖
      </text>
      <text
        x={W - 16}
        y={22}
        fill={result.overallPass ? c.ok : c.ng}
        fontSize={10.3}
        fontFamily="JetBrains Mono, monospace"
        fontWeight={700}
        textAnchor="end"
      >
        {result.caseLabel} · 基座 {pedN}×{pedB}×{pedHeightMm}mm · tp,req={result.tpReqMm.toFixed(1)}/{input.plateThicknessMm}mm
      </text>

      {/* Subtle center divider between Plan and Elevation */}
      <line
        x1={404}
        y1={36}
        x2={404}
        y2={H - 12}
        stroke={c.grid}
        strokeWidth={1}
        strokeDasharray="4 3"
      />

      {/* ================= PLAN VIEW (Left) ================= */}
      <text x={planCx} y={42} fill={c.muted} fontSize={9.4} textAnchor="middle">
        平面圖 · 基座 {pedN}×{pedB} / 底板 {input.plateNMm}×{input.plateBMm} mm · 鋼柱 {result.columnOrientation} 向
      </text>

      {/* Compact 3D Right-Hand Coordinate Compass (+X right, +Y up, +Z out of page) */}
      <g fontFamily="JetBrains Mono, monospace" fontSize={7.8} fill={c.muted} pointerEvents="none">
        <line x1={18} y1={72} x2={38} y2={72} stroke={c.accent} strokeWidth={1.2} />
        <polygon points="40,72 35.5,69.5 35.5,74.5" fill={c.accent} />
        <text x={43} y={74.8} fill={c.accent} fontWeight={700}>
          +X
        </text>
        <line x1={18} y1={72} x2={18} y2={52} stroke={c.accent} strokeWidth={1.2} />
        <polygon points="18,50 15.5,54.5 20.5,54.5" fill={c.accent} />
        <text x={14} y={46.5} fill={c.accent} fontWeight={700}>
          +Y
        </text>
        {/* +Z out of page symbol ⊙ */}
        <circle cx={18} cy={72} r={3.6} fill={c.bg} stroke={c.accent} strokeWidth={1.1} />
        <circle cx={18} cy={72} r={1.3} fill={c.accent} />
        <text x={11} y={84.5} fill={c.accent} fontSize={7.0} fontWeight={600}>
          +Z⊙ 右手定則
        </text>
      </g>

      {/* Concrete Pedestal Outer Footprint (N2 x B2) */}
      <rect
        x={pedLeft}
        y={pedTop}
        width={drawPedN}
        height={drawPedB}
        fill={c.concreteFill}
        fillOpacity={0.75}
        stroke={pedStrokeCol}
        strokeWidth={1.5}
        strokeDasharray="6 3"
        pointerEvents="none"
      />

      {/* Concrete Pedestal Corner Hatch Accent */}
      {pedMarginX >= 10 && pedMarginY >= 10 && (
        <text
          x={pedLeft + 5}
          y={pedTop + 10}
          fill={pedStrokeCol}
          fontSize={7.2}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={600}
          pointerEvents="none"
        >
          RC基座
        </text>
      )}

      {/* Plan View: Top Concrete Pedestal Length N2 Dimension */}
      <g fontFamily="JetBrains Mono, monospace" fontSize={8.4} fill={pedStrokeCol} pointerEvents="none">
        <line x1={pedLeft} y1={pedTop - 2} x2={pedLeft} y2={yDimTopPed - 4} stroke={c.grid} strokeWidth={0.8} />
        <line x1={pedRight} y1={pedTop - 2} x2={pedRight} y2={yDimTopPed - 4} stroke={c.grid} strokeWidth={0.8} />
        <line x1={pedLeft} y1={yDimTopPed} x2={pedRight} y2={yDimTopPed} stroke={pedStrokeCol} strokeWidth={1.0} />
        <line x1={pedLeft - 3} y1={yDimTopPed + 3} x2={pedLeft + 3} y2={yDimTopPed - 3} stroke={pedStrokeCol} strokeWidth={1.0} />
        <line x1={pedRight - 3} y1={yDimTopPed + 3} x2={pedRight + 3} y2={yDimTopPed - 3} stroke={pedStrokeCol} strokeWidth={1.0} />
        <text x={planCx} y={yDimTopPed - 5} textAnchor="middle" fontWeight={700}>
          基座 N₂ = {pedN} mm (X向)
        </text>
      </g>

      {/* Plan View: Far-Left Concrete Pedestal Width B2 Dimension */}
      <g fontFamily="JetBrains Mono, monospace" fontSize={8.3} fill={pedStrokeCol} pointerEvents="none">
        <line x1={pedLeft - 2} y1={pedTop} x2={xDimLeftPed - 4} y2={pedTop} stroke={c.grid} strokeWidth={0.8} />
        <line x1={pedLeft - 2} y1={pedBottom} x2={xDimLeftPed - 4} y2={pedBottom} stroke={c.grid} strokeWidth={0.8} />
        <line x1={xDimLeftPed} y1={pedTop} x2={xDimLeftPed} y2={pedBottom} stroke={pedStrokeCol} strokeWidth={1.0} />
        <line x1={xDimLeftPed - 3} y1={pedTop + 3} x2={xDimLeftPed + 3} y2={pedTop - 3} stroke={pedStrokeCol} strokeWidth={1.0} />
        <line x1={xDimLeftPed - 3} y1={pedBottom + 3} x2={xDimLeftPed + 3} y2={pedBottom - 3} stroke={pedStrokeCol} strokeWidth={1.0} />
        <text
          x={xDimLeftPed - 7}
          y={planCy}
          textAnchor="middle"
          fontWeight={700}
          transform={`rotate(-90 ${xDimLeftPed - 7} ${planCy})`}
        >
          基座 B₂ = {pedB} mm (Y向)
        </text>
      </g>

      {/* Base plate rectangle with multi-stop diverging tension/compression stress field (double-click to add anchor) */}
      <rect
        x={plateLeft}
        y={plateTop}
        width={drawN}
        height={drawB}
        fill={plateStressField.hasGradient ? 'url(#bp-plate-stress-grad)' : plateStressField.uniformFill}
        fillOpacity={plateStressField.hasGradient ? (isDark ? 0.44 : 0.42) : (isDark ? 0.28 : 0.24)}
        stroke={c.steelStroke}
        strokeWidth={1.7}
        className={interactive ? 'cursor-crosshair' : undefined}
        onDoubleClick={handlePlateDoubleClick}
      />

      {/* Clipped Iso-Stress Contour Lines Parallel to Inclined Neutral Axis */}
      {plateStressField.hasGradient && (
        <g clipPath="url(#bp-plate-clip)" pointerEvents="none">
          {plateStressField.compIsoSegs.map((seg, i) => (
            <line
              key={`iso-c-${i}`}
              x1={toPlanX(seg.p1.x)}
              y1={toPlanY(seg.p1.y)}
              x2={toPlanX(seg.p2.x)}
              y2={toPlanY(seg.p2.y)}
              stroke={isDark ? '#fef08a' : '#9a3412'}
              strokeWidth={0.75}
              strokeDasharray="2.5 2.5"
              strokeOpacity={isDark ? 0.42 : 0.36}
            />
          ))}
          {plateStressField.tensIsoSegs.map((seg, i) => (
            <line
              key={`iso-t-${i}`}
              x1={toPlanX(seg.p1.x)}
              y1={toPlanY(seg.p1.y)}
              x2={toPlanX(seg.p2.x)}
              y2={toPlanY(seg.p2.y)}
              stroke={isDark ? '#bae6fd' : '#1e40af'}
              strokeWidth={0.75}
              strokeDasharray="2.5 2.5"
              strokeOpacity={isDark ? 0.45 : 0.36}
            />
          ))}
        </g>
      )}

      {/* Inclined / Axial Neutral Axis Line (N.A.) Separating Compression (C+) and Tension (T-) Zones */}
      {plateStressField.naSeg && (() => {
        const seg = plateStressField.naSeg;
        const sx1 = toPlanX(seg.p1.x);
        const sy1 = toPlanY(seg.p1.y);
        const sx2 = toPlanX(seg.p2.x);
        const sy2 = toPlanY(seg.p2.y);
        const dLen = Math.max(Math.hypot(sx2 - sx1, sy2 - sy1), 1);
        const ex = ((sx2 - sx1) / dLen) * 7;
        const ey = ((sy2 - sy1) / dLen) * 7;
        const nx1 = sx1 - ex;
        const ny1 = sy1 - ey;
        const nx2 = sx2 + ex;
        const ny2 = sy2 + ey;
        const absAng = Math.abs(seg.angleDeg);
        const isInclined = absAng > 1.5 && absAng < 88.5;
        const naLabel = isInclined
          ? `N.A. ${seg.angleDeg >= 0 ? '+' : ''}${seg.angleDeg.toFixed(0)}°`
          : 'N.A.';
        const naStroke = isDark ? '#f8fafc' : '#0f172a';
        const pillW = isInclined ? 46 : 24;
        // Anchor N.A. label near the upper plate-edge intersection, nudged inward along the N.A. so it never overlaps the central column
        const useP1 = sy1 <= sy2;
        const startX = useP1 ? sx1 : sx2;
        const startY = useP1 ? sy1 : sy2;
        const dirToOtherX = (useP1 ? sx2 - sx1 : sx1 - sx2) / dLen;
        const dirToOtherY = (useP1 ? sy2 - sy1 : sy1 - sy2) / dLen;
        const nudge = Math.min(14, dLen * 0.25);
        const labelX = Math.max(
          plateLeft + pillW / 2 + 2,
          Math.min(plateRight - pillW / 2 - 2, startX + dirToOtherX * nudge)
        );
        const labelY = Math.max(
          plateTop + 8,
          Math.min(plateBottom - 8, startY + dirToOtherY * nudge)
        );
        return (
          <g pointerEvents="none">
            <line
              x1={nx1}
              y1={ny1}
              x2={nx2}
              y2={ny2}
              stroke={c.bg}
              strokeWidth={3.0}
              strokeOpacity={0.75}
            />
            <line
              x1={nx1}
              y1={ny1}
              x2={nx2}
              y2={ny2}
              stroke={naStroke}
              strokeWidth={1.6}
              strokeDasharray="6 2.5 1.5 2.5"
            />
            <rect
              x={labelX - pillW / 2}
              y={labelY - 6.5}
              width={pillW}
              height={12.5}
              rx={2.5}
              fill={c.bg}
              fillOpacity={0.9}
              stroke={naStroke}
              strokeWidth={0.8}
            />
            <text
              x={labelX}
              y={labelY + 2.5}
              fill={naStroke}
              fontSize={6.8}
              fontFamily="JetBrains Mono, monospace"
              fontWeight={700}
              textAnchor="middle"
            >
              {naLabel}
            </text>
          </g>
        );
      })()}

      {/* Clear Base Plate Compression (底板受壓 C+) & Tension/Uplift (底板受拉 T−) Zone Callout Badges */}
      <g pointerEvents="none" fontFamily="JetBrains Mono, monospace">
        {!plateStressField.hasGradient && plateStressField.uniformLabel && (
          <g>
            <rect
              x={planCx - 30}
              y={plateTop + 5}
              width={60}
              height={13}
              rx={2.5}
              fill={c.bg}
              fillOpacity={0.85}
              stroke={plateStressField.isUniformComp ? (result.bearingRatio <= 1.0 ? c.ok : c.ng) : '#2563eb'}
              strokeWidth={0.75}
            />
            <text
              x={planCx}
              y={plateTop + 14}
              fill={plateStressField.isUniformComp ? (result.bearingRatio <= 1.0 ? c.ok : c.ng) : '#2563eb'}
              fontSize={6.8}
              fontWeight={700}
              textAnchor="middle"
            >
              {plateStressField.uniformLabel}
            </text>
          </g>
        )}
        {plateStressField.compBadgePos && (
          <g>
            <rect
              x={plateStressField.compBadgePos.x - 25}
              y={plateStressField.compBadgePos.y - 6.5}
              width={50}
              height={12.5}
              rx={2.5}
              fill={c.bg}
              fillOpacity={0.85}
              stroke={result.bearingRatio > 1.0 ? '#b91c1c' : '#dc2626'}
              strokeWidth={0.75}
            />
            <text
              x={plateStressField.compBadgePos.x}
              y={plateStressField.compBadgePos.y + 2.5}
              fill={isDark ? '#fca5a5' : '#b91c1c'}
              fontSize={6.6}
              fontWeight={700}
              textAnchor="middle"
            >
              底板受壓 C+
            </text>
          </g>
        )}
        {plateStressField.tensBadgePos && (
          <g>
            <rect
              x={plateStressField.tensBadgePos.x - 25}
              y={plateStressField.tensBadgePos.y - 6.5}
              width={50}
              height={12.5}
              rx={2.5}
              fill={c.bg}
              fillOpacity={0.85}
              stroke="#2563eb"
              strokeWidth={0.75}
            />
            <text
              x={plateStressField.tensBadgePos.x}
              y={plateStressField.tensBadgePos.y + 2.5}
              fill={isDark ? '#93c5fd' : '#1d4ed8'}
              fontSize={6.6}
              fontWeight={700}
              textAnchor="middle"
            >
              底板受拉 T−
            </text>
          </g>
        )}
      </g>

      {/* Plate centerlines */}
      <line
        x1={pedLeft - 4}
        y1={planCy}
        x2={pedRight + 4}
        y2={planCy}
        stroke={c.grid}
        strokeWidth={0.75}
        strokeDasharray="6 3 1.5 3"
        pointerEvents="none"
      />
      <line
        x1={planCx}
        y1={pedTop - 4}
        x2={planCx}
        y2={pedBottom + 4}
        stroke={c.grid}
        strokeWidth={0.75}
        strokeDasharray="6 3 1.5 3"
        pointerEvents="none"
      />

      {/* True scaled steel column cross-section shape rotated by X / Y orientation (NO column dimensions) */}
      <g pointerEvents="none">
        {colSec.category === 'PIPE' ? (
          <g>
            <circle
              cx={planCx}
              cy={planCy}
              r={Math.max(colD / 2, 4)}
              fill={c.steelFill}
              stroke={c.accent}
              strokeWidth={1.8}
            />
            <circle
              cx={planCx}
              cy={planCy}
              r={Math.max(colD / 2 - colTw, 1.5)}
              fill={c.bg}
              fillOpacity={0.85}
              stroke={c.accent}
              strokeWidth={1.2}
            />
          </g>
        ) : colSec.category === 'BOX' ? (
          (() => {
            const boxW = isRotatedY ? colBf : colD;
            const boxH = isRotatedY ? colD : colBf;
            const wallX = Math.min(isRotatedY ? colTf : colTw, boxW * 0.45);
            const wallY = Math.min(isRotatedY ? colTw : colTf, boxH * 0.45);
            const ox0 = planCx - boxW / 2;
            const oy0 = planCy - boxH / 2;
            const ix0 = ox0 + wallX;
            const iy0 = oy0 + wallY;
            const iw = Math.max(boxW - 2 * wallX, 2);
            const ih = Math.max(boxH - 2 * wallY, 2);
            const framePath = [
              `M ${ox0} ${oy0} H ${ox0 + boxW} V ${oy0 + boxH} H ${ox0} Z`,
              `M ${ix0} ${iy0} H ${ix0 + iw} V ${iy0 + ih} H ${ix0} Z`,
            ].join(' ');
            return (
              <g>
                <path
                  d={framePath}
                  fill={c.steelFill}
                  fillRule="evenodd"
                  stroke={c.accent}
                  strokeWidth={1.6}
                  strokeLinejoin="miter"
                />
                <rect
                  x={ix0}
                  y={iy0}
                  width={iw}
                  height={ih}
                  fill="none"
                  stroke={c.accent}
                  strokeWidth={1.0}
                />
              </g>
            );
          })()
        ) : (
          <path
            d={buildHSectionPath()}
            fill={c.steelFill}
            stroke={c.accent}
            strokeWidth={1.7}
            strokeLinejoin="miter"
          />
        )}

        {/* Right-Hand-Rule Applied Force & Moment Vectors on Plan View */}
        {/* 1. Double-headed Right-Hand-Rule Moment Vector Mux (along +X if Mux>0, -X if Mux<0) */}
        {Math.abs(result.muXKNm) > 1e-3 && (() => {
          const sgn = result.muXKNm >= 0 ? 1 : -1;
          const len = 34;
          const x1 = planCx;
          const x2 = planCx + sgn * len;
          const y0 = planCy;
          return (
            <g>
              <line x1={x1} y1={y0} x2={x2} y2={y0} stroke={c.warn} strokeWidth={1.7} />
              <polygon
                points={`${x2 + sgn * 2},${y0} ${x2 - sgn * 4.5},${y0 - 3} ${x2 - sgn * 4.5},${y0 + 3}`}
                fill={c.warn}
              />
              <polygon
                points={`${x2 - sgn * 4},${y0} ${x2 - sgn * 10.5},${y0 - 3} ${x2 - sgn * 10.5},${y0 + 3}`}
                fill={c.warn}
              />
              <text
                x={x2 + sgn * 5}
                y={y0 - 4.5}
                fill={c.warn}
                fontSize={7.5}
                fontFamily="JetBrains Mono, monospace"
                fontWeight={700}
                textAnchor={sgn > 0 ? 'start' : 'end'}
              >
                {sgn > 0 ? '+Mux' : '-Mux'}
              </text>
            </g>
          );
        })()}

        {/* 2. Double-headed Right-Hand-Rule Moment Vector Muy (along +Y if Muy>0, -Y if Muy<0) */}
        {Math.abs(result.muYKNm) > 1e-3 && (() => {
          const sgn = result.muYKNm >= 0 ? 1 : -1; // +1 = +Y (SVG up => -y), -1 = -Y (SVG down => +y)
          const len = 34;
          const x0 = planCx;
          const y1 = planCy;
          const y2 = planCy - sgn * len;
          return (
            <g>
              <line x1={x0} y1={y1} x2={x0} y2={y2} stroke={c.warn} strokeWidth={1.7} />
              <polygon
                points={`${x0},${y2 - sgn * 2} ${x0 - 3},${y2 + sgn * 4.5} ${x0 + 3},${y2 + sgn * 4.5}`}
                fill={c.warn}
              />
              <polygon
                points={`${x0},${y2 + sgn * 4} ${x0 - 3},${y2 + sgn * 10.5} ${x0 + 3},${y2 + sgn * 10.5}`}
                fill={c.warn}
              />
              <text
                x={x0 + 5}
                y={y2 + (sgn > 0 ? 2 : 6)}
                fill={c.warn}
                fontSize={7.5}
                fontFamily="JetBrains Mono, monospace"
                fontWeight={700}
                textAnchor="start"
              >
                {sgn > 0 ? '+Muy' : '-Muy'}
              </text>
            </g>
          );
        })()}

        {/* 3. Resultant Shear Vector V = (Vux, Vuy) pointing along actual shear direction */}
        {result.vuResultantKN > 1e-3 && (() => {
          const ux = result.vuXKN / result.vuResultantKN;
          const uy = result.vuYKN / result.vuResultantKN;
          const len = 26;
          const dx = ux * len;
          const dy = -uy * len; // SVG Y is downward
          const vx2 = planCx + dx;
          const vy2 = planCy + dy;
          const px = -dy / len;
          const py = dx / len;
          const tipX = vx2 + (dx / len) * 2.5;
          const tipY = vy2 + (dy / len) * 2.5;
          const baseX = vx2 - (dx / len) * 4.5;
          const baseY = vy2 - (dy / len) * 4.5;
          const shearCol = isDark ? '#38bdf8' : '#0284c7';
          return (
            <g>
              <line
                x1={planCx}
                y1={planCy}
                x2={vx2}
                y2={vy2}
                stroke={shearCol}
                strokeWidth={1.6}
                strokeDasharray="3 1.5"
              />
              <polygon
                points={`${tipX.toFixed(1)},${tipY.toFixed(1)} ${(baseX + px * 3).toFixed(1)},${(baseY + py * 3).toFixed(1)} ${(baseX - px * 3).toFixed(1)},${(baseY - py * 3).toFixed(1)}`}
                fill={shearCol}
              />
              <text
                x={vx2 + (dx / len) * 9}
                y={vy2 + (dy / len) * 9 + 2.5}
                fill={shearCol}
                fontSize={7.4}
                fontFamily="JetBrains Mono, monospace"
                fontWeight={700}
                textAnchor="middle"
              >
                V
              </text>
            </g>
          );
        })()}
      </g>

      {/* Arbitrary X/Y Anchor Rods colored by continuous 9-stop D/C stress spectrum */}
      {anchors.map((a, idx) => {
        const ax = toPlanX(a.xMm);
        const ay = toPlanY(a.yMm);
        const isSelected = selectedSet.has(a.id) || marqueePreviewSet.has(a.id);
        const af = result.anchorForces[idx];
        const util = anchorUtils[idx] ?? 0;
        const { fill: fillCol, textFill } = getAnchorStressStyle(util);
        const isOverstressed = util > 1.0;
        const haloR = util > 0.05 ? 6.0 + Math.min(util, 1.25) * 2.4 : 0;
        return (
          <g
            key={a.id}
            className={interactive ? 'cursor-grab active:cursor-grabbing' : undefined}
            onClick={(e) => {
              if (!interactive) return;
              e.stopPropagation();
            }}
            onPointerDown={(e) => handleAnchorPointerDown(e, a.id)}
            onPointerMove={handleAnchorPointerMove}
            onPointerUp={handleAnchorPointerUp}
          >
            <title>
              {`#${idx + 1} (${a.xMm.toFixed(0)}, ${a.yMm.toFixed(0)} mm) · 拉力 T=${formatForce(af?.tensionKN ?? 0, unit, 1)} · 剪力 V=${formatForce(af?.shearResultantKN ?? 0, unit, 1)} · 單栓 D/C=${util.toFixed(2)}`}
            </title>
            {interactive && <circle cx={ax} cy={ay} r={9.5} fill="transparent" />}
            {haloR > 0 && (
              <circle
                cx={ax}
                cy={ay}
                r={haloR}
                fill={fillCol}
                fillOpacity={isOverstressed ? 0.28 : 0.2}
                stroke={isOverstressed ? fillCol : 'none'}
                strokeWidth={isOverstressed ? 1.0 : 0}
                strokeOpacity={0.75}
                pointerEvents="none"
              />
            )}
            {isSelected && (
              <circle
                cx={ax}
                cy={ay}
                r={8.6}
                fill="none"
                stroke={c.accent}
                strokeWidth={1.5}
                strokeDasharray="2.5 1.5"
              />
            )}
            <line x1={ax - 6.5} y1={ay} x2={ax + 6.5} y2={ay} stroke={c.muted} strokeWidth={0.6} />
            <line x1={ax} y1={ay - 6.5} x2={ax} y2={ay + 6.5} stroke={c.muted} strokeWidth={0.6} />
            <circle
              cx={ax}
              cy={ay}
              r={isSelected ? 5.3 : 4.7}
              fill={fillCol}
              stroke={isSelected ? c.ink : c.bg}
              strokeWidth={isSelected ? 1.5 : 1.1}
            />
            {anchors.length <= 16 && (
              <text
                x={ax}
                y={ay + 2.4}
                fill={textFill}
                fontSize={5.8}
                fontFamily="JetBrains Mono, monospace"
                fontWeight={700}
                textAnchor="middle"
                pointerEvents="none"
              >
                {idx + 1}
              </text>
            )}
          </g>
        );
      })}

      {/* Plan View: Inner-Left Steel Base Plate width B dimension (Y-direction) */}
      <g fontFamily="JetBrains Mono, monospace" fontSize={8.0} fill={c.muted} pointerEvents="none">
        <line x1={plateLeft - 2} y1={plateTop} x2={xDimLeftPlate - 4} y2={plateTop} stroke={c.grid} strokeWidth={0.75} strokeDasharray="2 2" />
        <line x1={plateLeft - 2} y1={plateBottom} x2={xDimLeftPlate - 4} y2={plateBottom} stroke={c.grid} strokeWidth={0.75} strokeDasharray="2 2" />
        <line x1={xDimLeftPlate} y1={plateTop} x2={xDimLeftPlate} y2={plateBottom} stroke={c.muted} strokeWidth={0.9} />
        <line x1={xDimLeftPlate - 2.5} y1={plateTop + 2.5} x2={xDimLeftPlate + 2.5} y2={plateTop - 2.5} stroke={c.muted} strokeWidth={0.9} />
        <line x1={xDimLeftPlate - 2.5} y1={plateBottom + 2.5} x2={xDimLeftPlate + 2.5} y2={plateBottom - 2.5} stroke={c.muted} strokeWidth={0.9} />
        <text
          x={xDimLeftPlate - 6}
          y={planCy}
          textAnchor="middle"
          transform={`rotate(-90 ${xDimLeftPlate - 6} ${planCy})`}
        >
          底板 B = {input.plateBMm}
        </text>
      </g>

      {/* Plan View: Right vertical Y-direction anchor dimension chain */}
      <g fontFamily="JetBrains Mono, monospace" pointerEvents="none">
        {vStopsPx.map((sy, idx) => {
          const isBoundary = idx === 0 || idx === vStopsPx.length - 1;
          const yClusterFromTopMm = vStopsMm[idx];
          const matchingAnchors = !isBoundary
            ? anchors.filter((a) => Math.abs(plateB / 2 - a.yMm - yClusterFromTopMm) <= 2.5)
            : [];
          const extStartX =
            matchingAnchors.length > 0
              ? Math.max(...matchingAnchors.map((a) => toPlanX(a.xMm))) + 6
              : plateRight + 2;
          return (
            <g key={`bp-vstop-${idx}`}>
              <line
                x1={isBoundary ? plateRight + 2 : extStartX}
                y1={sy}
                x2={xDimRight + 5}
                y2={sy}
                stroke={c.grid}
                strokeWidth={0.75}
                strokeDasharray={isBoundary ? undefined : '2 2'}
              />
              <line
                x1={xDimRight - 3}
                y1={sy + 3}
                x2={xDimRight + 3}
                y2={sy - 3}
                stroke={c.muted}
                strokeWidth={0.9}
              />
            </g>
          );
        })}
        <line x1={xDimRight} y1={plateTop} x2={xDimRight} y2={plateBottom} stroke={c.accent} strokeWidth={0.95} />
        {vStopsMm.slice(0, -1).map((yStartMm, idx) => {
          const yEndMm = vStopsMm[idx + 1];
          const segMm = yEndMm - yStartMm;
          const isEdge = idx === 0 || idx === vStopsMm.length - 2;
          const midY = (vStopsPx[idx] + vStopsPx[idx + 1]) / 2;
          if (!isEdge && compactVerticalPitches) {
            if (idx !== Math.floor(vStopsMm.length / 2) - 1) return null;
            return (
              <text
                key={`bp-vseg-${idx}`}
                x={xDimRight + 6}
                y={planCy + 3}
                fill={c.ink}
                fontSize={8.0}
                fontWeight={600}
              >
                {innerVSegsMm.length}@{innerVSegsMm[0].toFixed(0)}
              </text>
            );
          }
          return (
            <text
              key={`bp-vseg-${idx}`}
              x={xDimRight + 6}
              y={midY + 3}
              fill={isEdge ? c.accent : c.ink}
              fontSize={isEdge ? 8.0 : 7.8}
              fontWeight={isEdge ? 700 : 600}
            >
              {segMm.toFixed(0)}
            </text>
          );
        })}
      </g>

      {/* Plan View: Bottom horizontal X-direction anchor dimension chain + Total Steel Plate N */}
      <g fontFamily="JetBrains Mono, monospace" pointerEvents="none">
        {hStopsPx.map((sx, idx) => {
          const isBoundary = idx === 0 || idx === hStopsPx.length - 1;
          const xClusterFromLeftMm = hStopsMm[idx];
          const matchingAnchors = !isBoundary
            ? anchors.filter((a) => Math.abs(a.xMm + plateN / 2 - xClusterFromLeftMm) <= 2.5)
            : [];
          const extStartY =
            matchingAnchors.length > 0
              ? Math.max(...matchingAnchors.map((a) => toPlanY(a.yMm))) + 6
              : plateBottom + 2;
          return (
            <g key={`bp-hstop-${idx}`}>
              <line
                x1={sx}
                y1={isBoundary ? plateBottom + 2 : extStartY}
                x2={sx}
                y2={yDimBot1 + 5}
                stroke={c.grid}
                strokeWidth={0.75}
                strokeDasharray={isBoundary ? undefined : '2 2'}
              />
              <line
                x1={sx - 3}
                y1={yDimBot1 + 3}
                x2={sx + 3}
                y2={yDimBot1 - 3}
                stroke={c.muted}
                strokeWidth={0.9}
              />
            </g>
          );
        })}
        <line x1={plateLeft} y1={yDimBot1} x2={plateRight} y2={yDimBot1} stroke={c.accent} strokeWidth={0.95} />
        {hStopsMm.slice(0, -1).map((xStartMm, idx) => {
          const xEndMm = hStopsMm[idx + 1];
          const segMm = xEndMm - xStartMm;
          const isLeftEdge = idx === 0;
          const isRightEdge = idx === hStopsMm.length - 2;
          const isEdge = isLeftEdge || isRightEdge;
          const segPx = hStopsPx[idx + 1] - hStopsPx[idx];
          let midX = (hStopsPx[idx] + hStopsPx[idx + 1]) / 2;
          if (isLeftEdge && segPx < 16) midX -= 3;
          if (isRightEdge && segPx < 16) midX += 3;

          if (!isEdge && compactHorizPitches) {
            if (idx !== Math.floor(hStopsMm.length / 2) - 1) return null;
            return (
              <text
                key={`bp-hseg-${idx}`}
                x={planCx}
                y={yDimBot1 + 11}
                fill={c.ink}
                fontSize={8.0}
                fontWeight={700}
                textAnchor="middle"
              >
                {innerHSegsMm.length}@{innerHSegsMm[0].toFixed(0)}
              </text>
            );
          }
          const staggerY = !isEdge && segPx < 22 && idx % 2 === 0 ? 19.5 : 11;
          return (
            <text
              key={`bp-hseg-${idx}`}
              x={midX}
              y={yDimBot1 + staggerY}
              fill={isEdge ? c.accent : c.ink}
              fontSize={isEdge ? 8.0 : 7.8}
              fontWeight={700}
              textAnchor="middle"
            >
              {segMm.toFixed(0)}
            </text>
          );
        })}

        {/* Tier 2: Total steel base plate length N (X-direction) */}
        <line x1={plateLeft} y1={yDimBot2} x2={plateRight} y2={yDimBot2} stroke={c.muted} strokeWidth={0.9} />
        <line x1={plateLeft} y1={yDimBot2 - 4} x2={plateLeft} y2={yDimBot2 + 4} stroke={c.muted} strokeWidth={0.9} />
        <line x1={plateRight} y1={yDimBot2 - 4} x2={plateRight} y2={yDimBot2 + 4} stroke={c.muted} strokeWidth={0.9} />
        <text x={planCx} y={yDimBot2 + 12} fill={c.muted} fontSize={8.2} textAnchor="middle">
          底板 N = {input.plateNMm} mm (X向)
        </text>
      </g>

      {/* Plan View Row 1: Diverging Base Plate Underside Tension / Neutral Axis / Compression Color-Scale Legend */}
      <g fontFamily="JetBrains Mono, monospace" pointerEvents="none">
        <rect
          x={18}
          y={H - 65.5}
          width={7.5}
          height={7.5}
          rx={1.2}
          fill="url(#bp-plate-legend-grad)"
          fillOpacity={0.8}
          stroke={c.steelStroke}
          strokeWidth={0.7}
        />
        <text x={29} y={H - 59} fill={c.muted} fontSize={7.3} fontWeight={600}>
          柱底板色階
        </text>
        <rect
          x={116}
          y={H - 66}
          width={260}
          height={7.5}
          rx={2}
          fill="url(#bp-plate-legend-grad)"
          fillOpacity={0.75}
          stroke={c.grid}
          strokeWidth={0.7}
        />
        <line x1={246} y1={H - 67.5} x2={246} y2={H - 57} stroke={c.ink} strokeWidth={1.1} />
        <text x={116} y={H - 50} fill={isDark ? '#93c5fd' : '#1d4ed8'} fontSize={6.8} fontWeight={700} textAnchor="start">
          底板受拉 T− (上拔·錨栓受拉)
        </text>
        <text x={246} y={H - 50} fill={c.ink} fontSize={6.8} fontWeight={700} textAnchor="middle">
          N.A.
        </text>
        <text x={376} y={H - 50} fill={isDark ? '#fca5a5' : '#b91c1c'} fontSize={6.8} fontWeight={700} textAnchor="end">
          底板受壓 C+ ({formatStress(result.bearingStressMpa, 1)})
        </text>
      </g>

      {/* Plan View Row 2: Continuous 9-Stop Anchor Bolt Circle Stress Color-Scale Legend Bar */}
      <g fontFamily="JetBrains Mono, monospace" pointerEvents="none">
        <circle cx={21.8} cy={H - 36.2} r={3.6} fill="#f97316" stroke={c.bg} strokeWidth={0.9} />
        <text x={29} y={H - 33} fill={c.muted} fontSize={7.3} fontWeight={600}>
          錨栓圓點(D/C)
        </text>
        <rect
          x={116}
          y={H - 40}
          width={260}
          height={7.5}
          rx={2}
          fill="url(#anchor-stress-scale-grad)"
          stroke={c.grid}
          strokeWidth={0.7}
        />
        {[
          { label: '0', frac: 0 },
          { label: '0.25', frac: 0.2 },
          { label: '0.50', frac: 0.4 },
          { label: '0.75', frac: 0.6 },
          { label: '1.0', frac: 0.8 },
          { label: '1.25+', frac: 1.0 },
        ].map((tick) => {
          const tx = 116 + tick.frac * 260;
          return (
            <g key={tick.label}>
              <line x1={tx} y1={H - 32.5} x2={tx} y2={H - 30} stroke={c.muted} strokeWidth={0.7} />
              <text
                x={tx}
                y={H - 22.5}
                fill={tick.label === '1.0' || tick.label === '1.25+' ? c.ng : c.muted}
                fontSize={7.0}
                fontWeight={tick.label === '1.0' ? 700 : 500}
                textAnchor={tick.frac === 0 ? 'start' : tick.frac === 1 ? 'end' : 'middle'}
              >
                {tick.label}
              </text>
            </g>
          );
        })}
      </g>

      {/* Active Plan View Marquee Selection Box */}
      {marquee && Math.hypot(marquee.x2 - marquee.x1, marquee.y2 - marquee.y1) >= 5 && (() => {
        const mx = Math.min(marquee.x1, marquee.x2);
        const my = Math.min(marquee.y1, marquee.y2);
        const mw = Math.abs(marquee.x2 - marquee.x1);
        const mh = Math.abs(marquee.y2 - marquee.y1);
        return (
          <g pointerEvents="none">
            <rect
              x={mx}
              y={my}
              width={mw}
              height={mh}
              fill={c.accent}
              fillOpacity={0.14}
              stroke={c.accent}
              strokeWidth={1.2}
              strokeDasharray="4 2.5"
            />
            {marqueePreviewSet.size > 0 && (
              <text
                x={mx + mw - 3}
                y={my + mh - 4}
                fill={c.accent}
                fontSize={8.0}
                fontFamily="JetBrains Mono, monospace"
                fontWeight={700}
                textAnchor="end"
              >
                窗選 {marqueePreviewSet.size} 支
              </text>
            )}
          </g>
        );
      })()}

      {/* Bottom Plan Summary OR Selected Anchor(s) Live Readout */}
      {effectiveSelectedIds.length > 1 ? (
        <text
          x={planCx}
          y={H - 9}
          fill={c.accent}
          fontSize={8.0}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={700}
          textAnchor="middle"
        >
          已窗選 {effectiveSelectedIds.length} 支錨栓 · 可直接拖曳群組或使用上方 ΔX/ΔY 平移
        </text>
      ) : selectedAnchor ? (() => {
        const selForce = result.anchorForces[selectedIndex];
        const selUtil = anchorUtils[selectedIndex] ?? 0;
        const caL = pedN / 2 + selectedAnchor.xMm;
        const caR = pedN / 2 - selectedAnchor.xMm;
        const caT = pedB / 2 - selectedAnchor.yMm;
        const caB = pedB / 2 + selectedAnchor.yMm;
        return (
          <text
            x={planCx}
            y={H - 9}
            fill={c.accent}
            fontSize={7.8}
            fontFamily="JetBrains Mono, monospace"
            fontWeight={700}
            textAnchor="middle"
          >
            #{selectedIndex + 1} ({selectedAnchor.xMm.toFixed(0)},{selectedAnchor.yMm.toFixed(0)}) · T=
            {formatForce(selForce?.tensionKN ?? 0, unit, 1)} V={formatForce(selForce?.shearResultantKN ?? 0, unit, 1)} · D/C=
            {selUtil.toFixed(2)} · ca={Math.min(caL, caR, caT, caB).toFixed(0)}mm
          </text>
        );
      })() : (
        <text
          x={planCx}
          y={H - 9}
          fill={c.muted}
          fontSize={8.2}
          fontFamily="JetBrains Mono, monospace"
          textAnchor="middle"
        >
          基座最小邊距 ca,min={result.concreteCh17.caMinMm.toFixed(0)}mm · 最小間距 s={result.totalAnchorCount > 1 ? result.concreteCh17.minSpacingMm.toFixed(0) : '—'}mm ·{' '}
          {result.totalAnchorCount}-M{input.anchorDiaMm}
        </text>
      )}

      {/* ================= ELEVATION / 3D OBLIQUE VIEW (Right Pane) ================= */}
      {sectionViewMode === '3d' ? (
        <BasePlate3DObliqueGroup
          input={input}
          result={result}
          unit={unit}
          isDark={isDark}
          camera={activeCamera}
          onChangeCamera={handleCameraChange}
          anchorUtils={anchorUtils}
          selectedAnchorId={primaryAnchorId}
          selectedAnchorIds={effectiveSelectedIds}
          onSelectAnchor={(id) => notifySelection(id ? [id] : [])}
          interactive={interactive}
          paneLeft={406}
          paneTop={34}
          paneWidth={388}
          paneHeight={414}
          svgHeight={H}
        />
      ) : (
        <>
          <text x={elX0 + elW / 2} y={42} fill={c.muted} fontSize={9.4} textAnchor="middle">
            側視立面圖 (X-Z 平面) · 基座 ({pedN} × {pedHeightMm} mm) 與支承應力
          </text>

      {/* Elevation Coordinate Triad (+X right, +Z up, +Y into screen ⊗) */}
      <g fontFamily="JetBrains Mono, monospace" fontSize={7.4} fill={c.accent} pointerEvents="none">
        <line x1={422} y1={72} x2={440} y2={72} stroke={c.accent} strokeWidth={1.1} />
        <polygon points="442,72 438,69.8 438,74.2" fill={c.accent} />
        <text x={444} y={74.5} fontWeight={700}>+X</text>
        <line x1={422} y1={72} x2={422} y2={54} stroke={c.accent} strokeWidth={1.1} />
        <polygon points="422,52 419.8,56 424.2,56" fill={c.accent} />
        <text x={418} y={49.5} fontWeight={700}>+Z</text>
        <circle cx={422} cy={72} r={3.2} fill={c.bg} stroke={c.accent} strokeWidth={1.0} />
        <line x1={420} y1={70} x2={424} y2={74} stroke={c.accent} strokeWidth={0.9} />
        <line x1={424} y1={70} x2={420} y2={74} stroke={c.accent} strokeWidth={0.9} />
        <text x={416} y={84} fontSize={6.8} fontWeight={600}>+Y⊗</text>
      </g>

      {/* Column shaft (scaled to true dimension along N/X, rotated profile lines, NO dimensions) */}
      <g pointerEvents="none">
        <rect
          x={colShaftX}
          y={66}
          width={colShaftW}
          height={plateTopY - 66}
          fill={c.steelFill}
          stroke={c.steelStroke}
          strokeWidth={1.6}
        />
        {(colSec.category === 'RH' || colSec.category === 'BH') && isRotatedY ? (
          <>
            <line
              x1={colShaftCenter - colWebHalfPx}
              y1={66}
              x2={colShaftCenter - colWebHalfPx}
              y2={plateTopY}
              stroke={c.accent}
              strokeWidth={1}
              strokeDasharray="3 2"
            />
            <line
              x1={colShaftCenter + colWebHalfPx}
              y1={66}
              x2={colShaftCenter + colWebHalfPx}
              y2={plateTopY}
              stroke={c.accent}
              strokeWidth={1}
              strokeDasharray="3 2"
            />
          </>
        ) : (
          <>
            <line
              x1={colShaftX + colShaftWallPx}
              y1={66}
              x2={colShaftX + colShaftWallPx}
              y2={plateTopY}
              stroke={c.accent}
              strokeWidth={1}
              strokeDasharray={colSec.category === 'RH' || colSec.category === 'BH' ? undefined : '3 2'}
            />
            <line
              x1={colShaftX + colShaftW - colShaftWallPx}
              y1={66}
              x2={colShaftX + colShaftW - colShaftWallPx}
              y2={plateTopY}
              stroke={c.accent}
              strokeWidth={1}
              strokeDasharray={colSec.category === 'RH' || colSec.category === 'BH' ? undefined : '3 2'}
            />
          </>
        )}

        {/* Right-Hand-Rule Elevation Force Arrows: Pu (-Z down if comp, +Z up if tension), Vux (±X), Muy (CW if +Muy, CCW if -Muy) */}
        {Math.abs(input.puKN) > 1e-3 && (() => {
          const isComp = input.puKN >= 0;
          const px0 = colShaftCenter;
          const yTop = 48;
          const yBot = 64;
          const colP = isComp ? c.ink : c.ng;
          return (
            <g>
              <line x1={px0} y1={yTop} x2={px0} y2={yBot} stroke={colP} strokeWidth={1.6} />
              {isComp ? (
                <polygon points={`${px0},${yBot + 2} ${px0 - 3.2},${yBot - 3.5} ${px0 + 3.2},${yBot - 3.5}`} fill={colP} />
              ) : (
                <polygon points={`${px0},${yTop - 2} ${px0 - 3.2},${yTop + 3.5} ${px0 + 3.2},${yTop + 3.5}`} fill={colP} />
              )}
            </g>
          );
        })()}
        {Math.abs(result.vuXKN) > 1e-3 && (() => {
          const sgn = result.vuXKN >= 0 ? 1 : -1;
          const vx1 = colShaftCenter - sgn * 18;
          const vx2 = colShaftCenter + sgn * 18;
          const vy = 136;
          const shearCol = isDark ? '#38bdf8' : '#0284c7';
          return (
            <g>
              <line x1={vx1} y1={vy} x2={vx2} y2={vy} stroke={shearCol} strokeWidth={1.5} />
              <polygon
                points={`${vx2 + sgn * 2},${vy} ${vx2 - sgn * 4.5},${vy - 2.8} ${vx2 - sgn * 4.5},${vy + 2.8}`}
                fill={shearCol}
              />
              <text
                x={colShaftCenter}
                y={vy - 4}
                fill={shearCol}
                fontSize={7.6}
                fontFamily="JetBrains Mono, monospace"
                fontWeight={700}
                textAnchor="middle"
              >
                Vux={formatForce(result.vuXKN, unit, 0)}
              </text>
            </g>
          );
        })()}
        {Math.abs(result.muYKNm) > 1e-3 && (() => {
          // +Y points INTO screen (⊗) => +Muy curls CLOCKWISE (pushes +X right down, lifts -X left up)
          const cw = result.muYKNm >= 0;
          const mx = colShaftCenter;
          const my = 152;
          return (
            <g>
              <path
                d={`M ${mx - 14} ${my} A 14 9 0 0 1 ${mx + 14} ${my}`}
                fill="none"
                stroke={c.warn}
                strokeWidth={1.5}
              />
              {cw ? (
                <polygon points={`${mx + 15.5},${my + 2} ${mx + 10.5},${my - 3} ${mx + 16},${my - 4.5}`} fill={c.warn} />
              ) : (
                <polygon points={`${mx - 15.5},${my + 2} ${mx - 10.5},${my - 3} ${mx - 16},${my - 4.5}`} fill={c.warn} />
              )}
            </g>
          );
        })()}
      </g>

      {/* Load Pu + Biaxial Mu + Biaxial Vu labels */}
      <text x={elX0 + elW / 2} y={84} fill={c.ink} fontSize={8.8} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
        Pu={formatForce(input.puKN, unit, 0)} · Vu={formatForce(result.vuResultantKN, unit, 0)}
      </text>
      <text x={elX0 + elW / 2} y={98} fill={c.warn} fontSize={8.6} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
        Mux={formatMoment(result.muXKNm, unit, 0)} · Muy={formatMoment(result.muYKNm, unit, 0)}
      </text>
      {(Math.abs(input.vuyKN ?? 0) > 1e-3 || result.shearTransferMode === 'shear_lug') && (
        <text x={elX0 + elW / 2} y={112} fill={c.muted} fontSize={7.8} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
          {Math.abs(input.vuyKN ?? 0) > 1e-3
            ? `Vux=${formatForce(result.vuXKN, unit, 0)} / Vuy=${formatForce(result.vuYKN, unit, 0)}`
            : `剪力榫 ${input.shearLugWidthMm ?? 300}×${input.shearLugDepthMm ?? 150}mm (§17.11)`}
        </text>
      )}

      {/* Base Plate */}
      <rect
        x={elX0}
        y={plateTopY}
        width={elW}
        height={plateH}
        fill={c.accent}
        fillOpacity={0.35}
        stroke={c.accent}
        strokeWidth={1.6}
      />

      {/* Non-Shrink Cement Grout Layer (無收縮水泥層, beveled mortar pad between base plate and RC pedestal) */}
      {groutH > 0 && (() => {
        const groutBevel = Math.min(Math.max(groutH * 0.55, 4), Math.max(elPedMarginX - 1.5, 2));
        const groutPts = [
          `${elX0.toFixed(1)},${plateBotY.toFixed(1)}`,
          `${(elX0 + elW).toFixed(1)},${plateBotY.toFixed(1)}`,
          `${(elX0 + elW + groutBevel).toFixed(1)},${pedTopY.toFixed(1)}`,
          `${(elX0 - groutBevel).toFixed(1)},${pedTopY.toFixed(1)}`,
        ].join(' ');
        const groutMidY = plateBotY + groutH / 2;
        const groutStroke = isDark ? '#f59e0b' : '#b45309';
        const groutLabelCol = isDark ? '#fbbf24' : '#92400e';
        const anchorPtX = elX0 + elW + groutBevel * 0.55;
        const elbowX = Math.min(elX0 + elW + 18, W - 64);
        const shelfY = plateTopY - 2;
        return (
          <g pointerEvents="none">
            <polygon
              points={groutPts}
              fill={isDark ? '#78350f' : '#fef3c7'}
              fillOpacity={isDark ? 0.55 : 0.92}
              stroke={groutStroke}
              strokeWidth={1.25}
            />
            <polygon points={groutPts} fill="url(#bp-grout-stipple)" />
            {/* Leader & Callout for Non-Shrink Cement Grout Layer */}
            <polyline
              points={`${anchorPtX.toFixed(1)},${groutMidY.toFixed(1)} ${elbowX.toFixed(1)},${shelfY.toFixed(1)} ${(W - 10).toFixed(1)},${shelfY.toFixed(1)}`}
              fill="none"
              stroke={groutStroke}
              strokeWidth={0.95}
            />
            <circle cx={anchorPtX} cy={groutMidY} r={1.8} fill={groutStroke} />
            <text
              x={W - 10}
              y={shelfY - 4}
              fill={groutLabelCol}
              fontSize={7.8}
              fontWeight={700}
              textAnchor="end"
            >
              無收縮水泥層
            </text>
            <text
              x={W - 10}
              y={shelfY + 9.5}
              fill={groutLabelCol}
              fontSize={7.6}
              fontFamily="JetBrains Mono, monospace"
              fontWeight={700}
              textAnchor="end"
            >
              tg={groutMm}mm
            </text>
          </g>
        );
      })()}

      {/* Concrete Pedestal (N2 x ha) */}
      <rect
        x={elPedX}
        y={pedTopY}
        width={elPedW}
        height={pedH}
        fill={c.concreteFill}
        stroke={pedStrokeCol}
        strokeWidth={1.5}
      />

      {/* Elevation Left Dimension: Concrete Pedestal Height ha */}
      <g fontFamily="JetBrains Mono, monospace" fontSize={8.2} fill={pedStrokeCol} pointerEvents="none">
        <line x1={elPedX - 2} y1={pedTopY} x2={elPedX - 18} y2={pedTopY} stroke={c.grid} strokeWidth={0.75} />
        <line x1={elPedX - 2} y1={pedTopY + pedH} x2={elPedX - 18} y2={pedTopY + pedH} stroke={c.grid} strokeWidth={0.75} />
        <line x1={elPedX - 13} y1={pedTopY} x2={elPedX - 13} y2={pedTopY + pedH} stroke={pedStrokeCol} strokeWidth={1.0} />
        <line x1={elPedX - 16} y1={pedTopY + 3} x2={elPedX - 10} y2={pedTopY - 3} stroke={pedStrokeCol} strokeWidth={1.0} />
        <line x1={elPedX - 16} y1={pedTopY + pedH + 3} x2={elPedX - 10} y2={pedTopY + pedH - 3} stroke={pedStrokeCol} strokeWidth={1.0} />
        <text
          x={elPedX - 21}
          y={pedTopY + pedH / 2}
          textAnchor="middle"
          fontWeight={700}
          transform={`rotate(-90 ${elPedX - 21} ${pedTopY + pedH / 2})`}
        >
          基座厚 ha = {pedHeightMm} mm
        </text>
      </g>

      {/* Elevation Bottom Dimension: Concrete Pedestal Length N2 */}
      <g fontFamily="JetBrains Mono, monospace" fontSize={8.4} fill={pedStrokeCol} pointerEvents="none">
        <line x1={elPedX} y1={pedTopY + pedH + 2} x2={elPedX} y2={pedTopY + pedH + 20} stroke={c.grid} strokeWidth={0.75} />
        <line x1={elPedX + elPedW} y1={pedTopY + pedH + 2} x2={elPedX + elPedW} y2={pedTopY + pedH + 20} stroke={c.grid} strokeWidth={0.75} />
        <line x1={elPedX} y1={pedTopY + pedH + 15} x2={elPedX + elPedW} y2={pedTopY + pedH + 15} stroke={pedStrokeCol} strokeWidth={1.0} />
        <line x1={elPedX - 3} y1={pedTopY + pedH + 18} x2={elPedX + 3} y2={pedTopY + pedH + 12} stroke={pedStrokeCol} strokeWidth={1.0} />
        <line x1={elPedX + elPedW - 3} y1={pedTopY + pedH + 18} x2={elPedX + elPedW + 3} y2={pedTopY + pedH + 12} stroke={pedStrokeCol} strokeWidth={1.0} />
        <text x={elX0 + elW / 2} y={pedTopY + pedH + 28} textAnchor="middle" fontWeight={700}>
          混凝土基座長 N₂ = {pedN} mm · 基座寬 B₂ = {pedB} mm
        </text>
      </g>

      {/* Optional Shear Lug (§10.10.2 解說(7) & §17.11) — penetrates through grout pad into RC pedestal */}
      {result.shearTransferMode === 'shear_lug' && (() => {
        const lugConcretePx = Math.min(Math.max(((input.shearLugDepthMm ?? 150) / Math.max(pedHeightMm, 400)) * pedH, 22), 54);
        const lugTotalH = groutH + lugConcretePx;
        return (
          <g pointerEvents="none">
            <rect
              x={elX0 + elW / 2 - 7}
              y={plateBotY}
              width={14}
              height={lugTotalH}
              fill={c.accent}
              fillOpacity={0.55}
              stroke={c.accent}
              strokeWidth={1.4}
            />
            <text
              x={elX0 + elW / 2}
              y={plateBotY + lugTotalH + 11}
              fill={c.accent}
              fontSize={7.6}
              fontFamily="JetBrains Mono, monospace"
              textAnchor="middle"
              fontWeight={700}
            >
              剪力榫
            </text>
          </g>
        );
      })()}

      {/* Embedded Anchor Rods at every unique clustered X-position (synced to max stress color in that column) */}
      {elAnchorXs.map((rod, idx) => {
        const colUtils = anchors
          .map((a, i) => (Math.abs(a.xMm - rod.xCenterMm) <= 3.0 ? anchorUtils[i] ?? 0 : -1))
          .filter((u) => u >= 0);
        const maxColUtil = colUtils.length > 0 ? Math.max(...colUtils) : 0;
        const rodStroke = maxColUtil > 0.05 ? getAnchorStressStyle(maxColUtil).fill : c.muted;
        const isHook = result.concreteCh17.installType === 'cast_hook';
        return (
          <g key={`el-rod-${idx}`}>
            <line
              x1={rod.svgX}
              y1={plateTopY - 8}
              x2={rod.svgX}
              y2={elAnchorBotY}
              stroke={rodStroke}
              strokeWidth={2.8}
            />
            {isHook ? (
              <path
                d={`M ${rod.svgX} ${elAnchorBotY} L ${rod.svgX + 9} ${elAnchorBotY}`}
                stroke={rodStroke}
                strokeWidth={2.6}
                fill="none"
              />
            ) : (
              <line
                x1={rod.svgX - 5.5}
                y1={elAnchorBotY}
                x2={rod.svgX + 5.5}
                y2={elAnchorBotY}
                stroke={rodStroke}
                strokeWidth={2.4}
              />
            )}
          </g>
        );
      })}

      {/* Elevation Anchor Edge Distance & Embedment Depth (hef) Dimensions */}
      <g fontFamily="JetBrains Mono, monospace" fontSize={8} fill={c.accent} pointerEvents="none">
        {elLeftmost && (
          <>
            <line x1={elX0} y1={plateTopY - 14} x2={elLeftmost.svgX} y2={plateTopY - 14} stroke={c.accent} strokeWidth={0.9} />
            <line x1={elX0} y1={plateTopY - 18} x2={elX0} y2={plateTopY - 2} stroke={c.grid} strokeWidth={0.75} />
            <text
              x={(elX0 + elLeftmost.svgX) / 2}
              y={plateTopY - 20}
              textAnchor="middle"
              fontWeight={700}
            >
              {elLeftmost.xFromLeftMm.toFixed(0)}
            </text>
          </>
        )}
        {elRightmost && elRightmost !== elLeftmost && (
          <>
            <line x1={elRightmost.svgX} y1={plateTopY - 14} x2={elX0 + elW} y2={plateTopY - 14} stroke={c.accent} strokeWidth={0.9} />
            <line x1={elX0 + elW} y1={plateTopY - 18} x2={elX0 + elW} y2={plateTopY - 2} stroke={c.grid} strokeWidth={0.75} />
            <text
              x={(elRightmost.svgX + elX0 + elW) / 2}
              y={plateTopY - 20}
              textAnchor="middle"
              fontWeight={700}
            >
              {(plateN - elRightmost.xFromLeftMm).toFixed(0)}
            </text>
          </>
        )}
        {/* Embedment depth hef on right side of pedestal */}
        <line
          x1={(elRightmost?.svgX ?? elX0 + elW - 20) + 8}
          y1={elAnchorBotY}
          x2={elPedX + elPedW + 20}
          y2={elAnchorBotY}
          stroke={c.grid}
          strokeWidth={0.75}
          strokeDasharray="2 2"
        />
        <line x1={elPedX + elPedW + 2} y1={pedTopY} x2={elPedX + elPedW + 20} y2={pedTopY} stroke={c.grid} strokeWidth={0.75} />
        <line x1={elPedX + elPedW + 14} y1={pedTopY} x2={elPedX + elPedW + 14} y2={elAnchorBotY} stroke={c.accent} strokeWidth={0.95} />
        <line x1={elPedX + elPedW + 11} y1={pedTopY + 3} x2={elPedX + elPedW + 17} y2={pedTopY - 3} stroke={c.accent} strokeWidth={0.9} />
        <line x1={elPedX + elPedW + 11} y1={elAnchorBotY + 3} x2={elPedX + elPedW + 17} y2={elAnchorBotY - 3} stroke={c.accent} strokeWidth={0.9} />
        <text
          x={elPedX + elPedW + 24}
          y={(pedTopY + elAnchorBotY) / 2}
          textAnchor="middle"
          fontWeight={700}
          transform={`rotate(-90 ${elPedX + elPedW + 24} ${(pedTopY + elAnchorBotY) / 2})`}
        >
          hef={input.anchorEmbedmentMm}mm
        </text>
      </g>

      {/* Tension force Tu indicator positioned on actual right-hand-rule tension side */}
      {result.tensionForceTuKN > 0 && (() => {
        const compOnLeft = result.bearingPlaneCx < -1e-6;
        const tensAnchor = compOnLeft ? elRightmost : elLeftmost;
        if (!tensAnchor) return null;
        return (
          <text
            x={compOnLeft ? tensAnchor.svgX - 8 : tensAnchor.svgX + 8}
            y={pedTopY + 70}
            fill={c.ng}
            fontSize={9.0}
            fontFamily="JetBrains Mono, monospace"
            fontWeight={700}
            textAnchor={compOnLeft ? 'end' : 'start'}
          >
            ↑ Tu={formatForce(result.tensionForceTuKN, unit, 0)}
          </text>
        );
      })()}

      {/* Concrete Bearing Stress Block (positioned on actual right-hand-rule compressed side along X) */}
      {result.compressionAreaRatio > 0.005 && (() => {
        const compOnLeft = result.bearingPlaneCx < -1e-6;
        const compOnRight = result.bearingPlaneCx > 1e-6;
        const blockW = compOnLeft || compOnRight ? yWidthPx : elW;
        const blockX = compOnRight ? elX0 + elW - blockW : elX0;
        const dimLabel =
          Math.abs(result.muXKNm) > 1e-3 && Math.abs(result.muYKNm) <= 1e-3
            ? `By=${result.bearingLengthBMm.toFixed(0)}mm`
            : `Y=${result.bearingLengthYMm.toFixed(0)}mm`;
        return (
          <>
            <rect
              x={blockX}
              y={pedTopY + 5}
              width={blockW}
              height={30}
              fill={result.bearingRatio <= 1.0 ? c.ok : c.ng}
              fillOpacity={0.28}
              stroke={result.bearingRatio <= 1.0 ? c.ok : c.ng}
              strokeWidth={1.4}
            />
            <text
              x={blockX + blockW / 2}
              y={pedTopY + 24}
              fill={c.ink}
              fontSize={8.5}
              fontFamily="JetBrains Mono, monospace"
              textAnchor="middle"
              fontWeight={700}
            >
              fp={formatStress(result.bearingStressMpa, 1)} · {dimLabel}
            </text>
          </>
        );
      })()}

          <text x={elX0 + elW / 2} y={H - 10} fill={c.muted} fontSize={8.0} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
            fc&apos;={formatStress(input.concreteFcMpa, 0)} · tp={input.plateThicknessMm}mm{groutMm > 0 ? ` · 無收縮水泥層 tg=${groutMm}mm` : ''} · ex={result.eccentricityMm.toFixed(0)} ey={result.eccentricityYMm.toFixed(0)} mm
          </text>
        </>
      )}
    </svg>
  );
};
