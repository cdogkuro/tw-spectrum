import React, { useRef, useState } from 'react';
import { formatForce, formatMoment, KN_PER_TF } from '../engine/steelDesignEngine';
import type {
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
      grid: '#182231',
      steelFill: '#1e2c40',
      steelStroke: '#38bdf8',
      accent: '#38bdf8',
      accentFill: 'rgba(56, 189, 248, 0.14)',
      ink: '#f1f5f9',
      muted: '#8494a7',
      ok: '#10b981',
      warn: '#f59e0b',
      ng: '#ef4444',
      concreteFill: '#151c27',
      concreteStroke: '#4c5d73',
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

  const scaleF = unit === 'tf-m' ? 1 / KN_PER_TF : 1;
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
        強軸彎矩 Mx ({unit === 'tf-m' ? 'tf·m' : 'kN·m'})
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
        軸力 P ({unit === 'tf-m' ? 'tf' : 'kN'})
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

  const scaleF = unit === 'tf-m' ? 1 / KN_PER_TF : 1;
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
        {isRbs ? 'RBS 削骨式梁柱抗彎剛接工程詳圖（AISC 358 Ch. 5）' : '全滲透焊接梁柱剛接詳圖（WUF-W）'}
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
export const BoltConnectionSvg: React.FC<{
  input: SteelConnectionInput;
  result: SteelConnectionResult;
  unit: SteelUnitSystem;
  isDark: boolean;
  interactive?: boolean;
  snapMm?: number;
  selectedBoltId?: string | null;
  onSelectBolt?: (id: string | null) => void;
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
  selectedBoltId = null,
  onSelectBolt,
  onChangeCustomBolts,
}) => {
  const c = getPalette(isDark);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragSnapshotRef = useRef<{
    boltId: string;
    bolts: CustomBoltCoord[];
    plateW: number;
    plateH: number;
  } | null>(null);

  const W = 560;
  const H = 330;

  const colW = 64;
  const colX = 34;
  const plateLeftX = colX + colW;

  const availW = 245;
  const availH = 212;
  const scale = Math.min(
    availW / Math.max(result.plateWidthMm, 100),
    availH / Math.max(result.plateHeightMm, 120)
  );
  const pH = result.plateHeightMm * scale;
  const pW = result.plateWidthMm * scale;
  const pY = (H - pH) / 2 + 10;
  const plateMidY = pY + pH / 2;

  const toSvgX = (plateXMm: number) => plateLeftX + plateXMm * scale;
  const toSvgY = (plateYMm: number) => plateMidY - plateYMm * scale;

  const cgSvgX = toSvgX(result.centroidXMm);
  const cgSvgY = toSvgY(result.centroidYMm);
  const maxForce = Math.max(result.maxBoltShearKN, 1);

  const clientToPlateMm = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const svgPt = pt.matrixTransform(ctm.inverse());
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

  const handleBoltPointerDown = (
    e: React.PointerEvent<SVGGElement>,
    boltId: string
  ) => {
    if (!interactive || !onChangeCustomBolts) return;
    e.stopPropagation();
    (e.currentTarget as SVGGElement).setPointerCapture(e.pointerId);
    onSelectBolt?.(boltId);
    setDraggingId(boltId);
    dragSnapshotRef.current = {
      boltId,
      bolts: result.boltForces.map((bf) => ({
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
    const nextCoord = snapAndClamp(pos.xMm, pos.yMm, snap.plateW, snap.plateH, step);
    const updated = snap.bolts.map((b) =>
      b.id === snap.boltId ? { ...b, xMm: nextCoord.xMm, yMm: nextCoord.yMm } : b
    );
    snap.bolts = updated;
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
    onSelectBolt?.(newId);
  };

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

  const vuX = Math.min(cgSvgX + input.eccentricityMm * scale, W - 92);
  const selectedBolt = result.boltForces.find((b) => b.id === selectedBoltId) ?? null;

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      className="h-full w-full select-none touch-none"
      onClick={() => onSelectBolt?.(null)}
    >
      <rect width={W} height={H} fill={c.bg} rx={4} />
      <text x={14} y={20} fill={c.ink} fontSize={11.5} fontWeight={700}>
        剪力接合板、偏心螺栓群合力向量與角焊道圖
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
        {(result.boltInteractionRatio * 100).toFixed(0)}%)
      </text>

      {/* Support Column */}
      <rect
        x={colX}
        y={34}
        width={colW}
        height={H - 54}
        fill={c.concreteFill}
        stroke={c.concreteStroke}
        strokeWidth={1.4}
      />
      <text x={colX + colW / 2} y={H / 2 + 4} fill={c.muted} fontSize={10} textAnchor="middle">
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
        stroke={result.geometryOk ? c.steelStroke : c.ng}
        strokeWidth={1.6}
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

      {/* Plate Dimensions (W bottom, H right/left) */}
      <g pointerEvents="none" fontFamily="JetBrains Mono, monospace" fontSize={8.5} fill={c.muted}>
        {/* Width dimension below plate */}
        <line x1={plateLeftX} y1={pY + pH + 12} x2={plateLeftX + pW} y2={pY + pH + 12} stroke={c.muted} strokeWidth={0.8} />
        <line x1={plateLeftX} y1={pY + pH + 8} x2={plateLeftX} y2={pY + pH + 16} stroke={c.muted} strokeWidth={0.8} />
        <line x1={plateLeftX + pW} y1={pY + pH + 8} x2={plateLeftX + pW} y2={pY + pH + 16} stroke={c.muted} strokeWidth={0.8} />
        <text x={plateLeftX + pW / 2} y={pY + pH + 23} textAnchor="middle">
          W={result.plateWidthMm.toFixed(0)}mm
        </text>
        {/* Height dimension on left of column edge */}
        <text
          x={colX - 8}
          y={plateMidY}
          textAnchor="middle"
          transform={`rotate(-90 ${colX - 8} ${plateMidY})`}
        >
          H={result.plateHeightMm.toFixed(0)}mm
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
          fontSize={8.5}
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
            y1={pY - 11}
            x2={vuX}
            y2={pY - 11}
            stroke={c.ng}
            strokeWidth={0.9}
            strokeDasharray="3 2"
          />
        )}
        <line x1={vuX} y1={pY - 22} x2={vuX} y2={pY + 28} stroke={c.ng} strokeWidth={2} />
        <polygon
          points={`${vuX - 4.5},${pY + 22} ${vuX + 4.5},${pY + 22} ${vuX},${pY + 32}`}
          fill={c.ng}
        />
        <text
          x={vuX + 7}
          y={pY - 2}
          fill={c.ng}
          fontSize={9.5}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={700}
        >
          Vu={formatForce(input.vuKN, unit, 0)}
        </text>
        <text
          x={vuX + 7}
          y={pY + 11}
          fill={c.ng}
          fontSize={8.5}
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
        const isSelected = bf.id === selectedBoltId;
        const isDragging = bf.id === draggingId;
        const arrowLen = (bf.resultantKN / maxForce) * 32;
        const ux = bf.resultantKN > 0 ? bf.vxKN / bf.resultantKN : 0;
        const uy = bf.resultantKN > 0 ? bf.vyKN / bf.resultantKN : 1;
        const ax = bx + ux * arrowLen;
        const ay = by + uy * arrowLen;
        // Small directional arrowhead
        const headSize = 4.2;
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
              onSelectBolt?.(bf.id);
            }}
            className={
              interactive
                ? isDragging
                  ? 'cursor-grabbing'
                  : 'cursor-grab'
                : undefined
            }
          >
            {/* Force Vector */}
            {arrowLen > 3 && (
              <g pointerEvents="none">
                <line x1={bx} y1={by} x2={ax} y2={ay} stroke={col} strokeWidth={1.6} />
                <polygon points={`${ax},${ay} ${ah1x},${ah1y} ${ah2x},${ah2y}`} fill={col} />
              </g>
            )}
            {/* Hit Area for easier dragging */}
            {interactive && <circle cx={bx} cy={by} r={11} fill="transparent" />}
            {/* Selection Ring */}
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
            {/* Bolt Body */}
            <circle
              cx={bx}
              cy={by}
              r={isDragging ? 7.2 : 6.2}
              fill={c.bg}
              stroke={col}
              strokeWidth={isSelected || isMax ? 2.2 : 1.5}
            />
            <circle cx={bx} cy={by} r={2} fill={col} />
            {/* Compact Bolt Index */}
            <text
              x={bx - 8}
              y={by - 7}
              fill={isSelected ? c.ink : c.muted}
              fontSize={7.8}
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

      {/* Selected Bolt Live Readout Badge (top-right under header) */}
      {selectedBolt && (
        <g transform={`translate(${W - 180}, 42)`} pointerEvents="none">
          <rect width={166} height={64} rx={4} fill={c.concreteFill} stroke={c.accent} strokeWidth={1} />
          <text x={9} y={16} fill={c.ink} fontSize={9.2} fontWeight={700}>
            選取螺栓 #{result.boltForces.findIndex((b) => b.id === selectedBolt.id) + 1}
          </text>
          <text x={9} y={31} fill={c.muted} fontSize={8.5} fontFamily="JetBrains Mono, monospace">
            X={selectedBolt.plateXMm.toFixed(0)} · Y={selectedBolt.plateYMm.toFixed(0)} mm
          </text>
          <text x={9} y={45} fill={c.accent} fontSize={8.5} fontFamily="JetBrains Mono, monospace">
            R={formatForce(selectedBolt.resultantKN, unit)} ({(selectedBolt.utilization * 100).toFixed(0)}%)
          </text>
          <text x={9} y={58} fill={c.muted} fontSize={8} fontFamily="JetBrains Mono, monospace">
            dx={selectedBolt.xMm.toFixed(0)} · dy={selectedBolt.yMm.toFixed(0)} mm
          </text>
        </g>
      )}

      {/* Weld, Plate & Actual Spacing Legend Box */}
      <g transform={`translate(${W - 180}, ${H - 110})`} pointerEvents="none">
        <rect width={166} height={96} rx={4} fill={c.concreteFill} stroke={c.grid} strokeWidth={1} />
        <text x={10} y={17} fill={c.ink} fontSize={9.5} fontWeight={700}>
          接合板、孔距與角焊道
        </text>
        <text x={10} y={33} fill={c.muted} fontSize={8.6} fontFamily="JetBrains Mono, monospace">
          板 {result.plateWidthMm.toFixed(0)}×{result.plateHeightMm.toFixed(0)}×{input.plateThicknessMm} mm
        </text>
        <text
          x={10}
          y={48}
          fill={
            result.totalBolts <= 1 || result.minActualSpacingMm >= result.minPitchMm
              ? c.muted
              : c.ng
          }
          fontSize={8.6}
          fontFamily="JetBrains Mono, monospace"
        >
          最小孔距 {result.totalBolts > 1 ? `${result.minActualSpacingMm.toFixed(0)}mm` : '—'} (≥{result.minPitchMm})
        </text>
        <text
          x={10}
          y={63}
          fill={result.minActualEdgeMm >= result.minEdgeMm ? c.muted : c.ng}
          fontSize={8.6}
          fontFamily="JetBrains Mono, monospace"
        >
          最小邊距 {result.minActualEdgeMm.toFixed(0)}mm (≥{result.minEdgeMm})
        </text>
        <text x={10} y={78} fill={c.ok} fontSize={8.4} fontFamily="JetBrains Mono, monospace">
          CG=({result.centroidXMm.toFixed(0)}, {result.centroidYMm.toFixed(0)}) · {result.totalBolts}栓
        </text>
        <text x={10} y={91} fill={c.warn} fontSize={8.4} fontFamily="JetBrains Mono, monospace">
          {input.weldSides === 2 ? '雙側' : '單側'} w={input.weldLegMm} · L={input.weldLengthMm}
        </text>
      </g>
    </svg>
  );
};

/** 4. Column Base Plate & Anchor Rod Plan + Stress Elevation SVG */
export const BasePlateSvg: React.FC<{
  input: SteelBasePlateInput;
  result: SteelBasePlateResult;
  unit: SteelUnitSystem;
  isDark: boolean;
}> = ({ input, result, unit, isDark }) => {
  const c = getPalette(isDark);
  const W = 720;
  const H = 300;

  // Left half: Plan view
  const planCx = 165;
  const planCy = 162;
  const maxPlate = Math.max(input.plateNMm, input.plateBMm, 1);
  const pScale = 170 / maxPlate;
  const drawN = input.plateNMm * pScale;
  const drawB = input.plateBMm * pScale;
  const colD = result.colSection.dMm * pScale;
  const colBf = result.colSection.bfMm * pScale;
  const edgePx = Math.min(input.anchorEdgeDistMm * pScale, drawN * 0.25);

  const halfAnchors = Math.max(Math.floor(input.anchorTotalCount / 2), 1);

  // Right half: Side elevation & stress block
  const elX0 = 370;
  const elW = 290;
  const plateTopY = 148;
  const plateH = 16;
  const pedTopY = plateTopY + plateH;
  const yFrac = Math.min(Math.max(result.bearingLengthYMm / input.plateNMm, 0.08), 1.0);
  const yWidthPx = elW * yFrac;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full select-none">
      <rect width={W} height={H} fill={c.bg} rx={4} />
      <text x={16} y={22} fill={c.ink} fontSize={11.5} fontWeight={700}>
        柱底板平面配置與混凝土支承應力／錨栓拉力分佈圖
      </text>
      <text x={W - 16} y={22} fill={result.overallPass ? c.ok : c.ng} fontSize={10.5} fontFamily="JetBrains Mono, monospace" fontWeight={700} textAnchor="end">
        {result.caseLabel} · tp,req={result.tpReqMm.toFixed(1)}mm / {input.plateThicknessMm}mm
      </text>

      {/* PLAN VIEW (Left) */}
      <text x={planCx} y={46} fill={c.muted} fontSize={10} textAnchor="middle">平面圖 ({input.plateNMm} × {input.plateBMm} mm)</text>
      <rect
        x={planCx - drawN / 2}
        y={planCy - drawB / 2}
        width={drawN}
        height={drawB}
        fill={c.steelFill}
        fillOpacity={0.45}
        stroke={c.steelStroke}
        strokeWidth={1.6}
      />
      {/* Column footprint */}
      <rect
        x={planCx - colD / 2}
        y={planCy - colBf / 2}
        width={colD}
        height={colBf}
        fill={c.steelFill}
        stroke={c.accent}
        strokeWidth={2}
      />
      {/* Anchor rods left & right */}
      {Array.from({ length: halfAnchors }).map((_, idx) => {
        const yPos =
          halfAnchors === 1
            ? planCy
            : planCy - drawB / 2 + edgePx + ((drawB - 2 * edgePx) * idx) / (halfAnchors - 1);
        const leftX = planCx - drawN / 2 + edgePx;
        const rightX = planCx + drawN / 2 - edgePx;
        return (
          <g key={idx}>
            <circle cx={leftX} cy={yPos} r={4.5} fill={result.tensionForceTuKN > 0 ? c.ng : c.warn} stroke={c.bg} strokeWidth={1.2} />
            <circle cx={rightX} cy={yPos} r={4.5} fill={c.ok} stroke={c.bg} strokeWidth={1.2} />
          </g>
        );
      })}
      <text x={planCx} y={H - 14} fill={c.muted} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
        m={result.mMm.toFixed(0)}mm · n={result.nMm.toFixed(0)}mm · {input.anchorTotalCount}-M{input.anchorDiaMm}
      </text>

      {/* ELEVATION VIEW (Right) */}
      <text x={elX0 + elW / 2} y={46} fill={c.muted} fontSize={10} textAnchor="middle">側視承壓與錨栓受力圖</text>
      {/* Column shaft */}
      <rect
        x={elX0 + elW / 2 - 44}
        y={62}
        width={88}
        height={plateTopY - 62}
        fill={c.steelFill}
        stroke={c.steelStroke}
        strokeWidth={1.6}
      />
      {/* Load Pu + Mu labels */}
      <text x={elX0 + elW / 2} y={88} fill={c.ink} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
        Pu={formatForce(input.puKN, unit, 0)}
      </text>
      <text x={elX0 + elW / 2} y={104} fill={c.warn} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
        Mu={formatMoment(input.muKNm, unit, 0)}
      </text>

      {/* Base Plate */}
      <rect x={elX0} y={plateTopY} width={elW} height={plateH} fill={c.accent} fillOpacity={0.35} stroke={c.accent} strokeWidth={1.6} />

      {/* Concrete Pedestal */}
      <rect x={elX0 - 24} y={pedTopY} width={elW + 48} height={96} fill={c.concreteFill} stroke={c.concreteStroke} strokeWidth={1.3} />

      {/* Embedded Anchor Rods */}
      <line x1={elX0 + 26} y1={plateTopY - 8} x2={elX0 + 26} y2={pedTopY + 72} stroke={result.tensionForceTuKN > 0 ? c.ng : c.muted} strokeWidth={3} />
      <line x1={elX0 + elW - 26} y1={plateTopY - 8} x2={elX0 + elW - 26} y2={pedTopY + 72} stroke={c.muted} strokeWidth={3} />

      {/* Tension force Tu indicator on left anchor */}
      {result.tensionForceTuKN > 0 && (
        <text x={elX0 + 34} y={pedTopY + 62} fill={c.ng} fontSize={9.5} fontFamily="JetBrains Mono, monospace" fontWeight={700}>
          ↑ Tu={formatForce(result.tensionForceTuKN, unit, 0)}
        </text>
      )}

      {/* Concrete Bearing Stress Block (Right compressed side, length Y) */}
      <rect
        x={elX0 + elW - yWidthPx}
        y={pedTopY + 4}
        width={yWidthPx}
        height={32}
        fill={result.bearingRatio <= 1.0 ? c.ok : c.ng}
        fillOpacity={0.28}
        stroke={result.bearingRatio <= 1.0 ? c.ok : c.ng}
        strokeWidth={1.4}
      />
      <text
        x={elX0 + elW - yWidthPx / 2}
        y={pedTopY + 24}
        fill={c.ink}
        fontSize={9.5}
        fontFamily="JetBrains Mono, monospace"
        textAnchor="middle"
        fontWeight={700}
      >
        fp={result.bearingStressMpa.toFixed(1)} MPa · Y={result.bearingLengthYMm.toFixed(0)}mm
      </text>
      <text x={elX0 + elW / 2} y={H - 14} fill={c.muted} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
        fc'={input.concreteFcMpa} MPa · hef={input.anchorEmbedmentMm} mm · e={result.eccentricityMm.toFixed(0)} mm
      </text>
    </svg>
  );
};
