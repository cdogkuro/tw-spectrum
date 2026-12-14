import React from 'react';
import { formatForce, KN_PER_TF } from '../engine/steelDesignEngine';
import type { SteelUnitSystem } from '../types/steel';
import type {
  TwCompositeInput,
  TwCompositeResult,
  TwConcentratedForceInput,
  TwConcentratedForceResult,
  TwConnDetailInput,
  TwConnDetailResult,
  TwLoadCombServiceInput,
  TwLoadCombServiceResult,
} from '../engine/twLrfdExtendedEngine';

interface Palette {
  bg: string;
  grid: string;
  steelFill: string;
  steelStroke: string;
  concreteFill: string;
  concreteStroke: string;
  accent: string;
  ink: string;
  muted: string;
  ok: string;
  warn: string;
  ng: string;
}

function getPalette(isDark: boolean): Palette {
  if (isDark) {
    return {
      bg: '#090c10',
      grid: '#1e293b',
      steelFill: '#1e3a5f',
      steelStroke: '#38bdf8',
      concreteFill: '#1c2430',
      concreteStroke: '#64748b',
      accent: '#10b981',
      ink: '#f1f5f9',
      muted: '#94a3b8',
      ok: '#10b981',
      warn: '#f59e0b',
      ng: '#ef4444',
    };
  }
  return {
    bg: '#f8fafc',
    grid: '#e2e8f0',
    steelFill: '#dbeafe',
    steelStroke: '#1d4ed8',
    concreteFill: '#e2e8f0',
    concreteStroke: '#64748b',
    accent: '#059669',
    ink: '#0f172a',
    muted: '#475569',
    ok: '#059669',
    warn: '#d97706',
    ng: '#dc2626',
  };
}

// ============================================================================
// 1. 台灣 LRFD 第九章：合成構材詳圖（合成梁 / CFT 柱 / SRC 柱）
// ============================================================================
export const TwCompositeDiagram: React.FC<{
  input: TwCompositeInput;
  result: TwCompositeResult;
  isDark: boolean;
}> = ({ input, result, isDark }) => {
  const c = getPalette(isDark);
  const W = 560;
  const H = 240;

  if (input.mode === 'beam') {
    const cx = 195;
    const slabW = 240;
    const slabH = 44;
    const deckH = input.deckRibHeightMm > 0 ? 14 : 0;
    const slabTop = 44;
    const beamTop = slabTop + slabH;
    const beamH = 112;
    const beamBf = 86;
    const tf = 11;
    const tw = 9;
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full select-none rounded-[6px] border border-slate-200 dark:border-[#212c3d]">
        <rect width={W} height={H} fill={c.bg} />
        <text x={14} y={20} fill={c.ink} fontSize={11} fontWeight={700} fontFamily="JetBrains Mono, monospace">
          合成梁斷面與塑性應力分佈詳圖（台灣 LRFD §9.4 / §9.6.3）
        </text>

        {/* Concrete slab */}
        <rect
          x={cx - slabW / 2}
          y={slabTop}
          width={slabW}
          height={slabH - deckH}
          fill={c.concreteFill}
          stroke={c.concreteStroke}
          strokeWidth={1.5}
        />
        {deckH > 0 && (
          <path
            d={`M ${cx - slabW / 2} ${slabTop + slabH - deckH} L ${cx - slabW / 2 + 12} ${beamTop} H ${cx + slabW / 2 - 12} L ${cx + slabW / 2} ${slabTop + slabH - deckH} Z`}
            fill={c.concreteFill}
            stroke={c.concreteStroke}
            strokeWidth={1.3}
            strokeDasharray="4 2"
          />
        )}
        {/* Compression block highlight */}
        <rect
          x={cx - slabW / 2 + 1}
          y={slabTop + 1}
          width={slabW - 2}
          height={16}
          fill={c.accent}
          fillOpacity={0.22}
        />

        {/* Shear studs */}
        {[-16, 16].map((dx, i) => (
          <g key={i}>
            <line x1={cx + dx} y1={beamTop} x2={cx + dx} y2={beamTop - 28} stroke={c.warn} strokeWidth={3} />
            <rect x={cx + dx - 5} y={beamTop - 32} width={10} height={4} fill={c.warn} />
          </g>
        ))}

        {/* Steel H-beam */}
        <path
          d={`M ${cx - beamBf / 2} ${beamTop} H ${cx + beamBf / 2} V ${beamTop + tf} H ${cx + tw / 2} V ${beamTop + beamH - tf} H ${cx + beamBf / 2} V ${beamTop + beamH} H ${cx - beamBf / 2} V ${beamTop + beamH - tf} H ${cx - tw / 2} V ${beamTop + tf} H ${cx - beamBf / 2} Z`}
          fill={c.steelFill}
          stroke={c.steelStroke}
          strokeWidth={1.8}
        />

        {/* Dimension beff */}
        <line x1={cx - slabW / 2} y1={34} x2={cx + slabW / 2} y2={34} stroke={c.muted} strokeWidth={1} />
        <text x={cx} y={31} fill={c.ink} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
          有效翼寬 beff = {(result.beffMm ?? 0).toFixed(0)} mm
        </text>

        {/* Dimension tc & hr */}
        <line x1={cx - slabW / 2 - 12} y1={slabTop} x2={cx - slabW / 2 - 12} y2={beamTop} stroke={c.muted} strokeWidth={1} />
        <text x={cx - slabW / 2 - 16} y={slabTop + slabH / 2 + 3} fill={c.muted} fontSize={9} fontFamily="JetBrains Mono, monospace" textAnchor="end">
          tc={input.slabThicknessMm}
        </text>
        {input.deckRibHeightMm > 0 && (
          <text x={cx - slabW / 2 - 16} y={beamTop - 2} fill={c.muted} fontSize={8.5} fontFamily="JetBrains Mono, monospace" textAnchor="end">
            hr={input.deckRibHeightMm}
          </text>
        )}

        {/* Stud callout */}
        <text x={cx + 56} y={beamTop - 16} fill={c.warn} fontSize={9} fontFamily="JetBrains Mono, monospace">
          剪力釘 φ{input.studDiaMm}×{input.studCountHalfSpan}支/半跨
        </text>
        <text x={cx} y={beamTop + beamH + 16} fill={c.steelStroke} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
          {result.sectionName} ({result.materialName})
        </text>

        {/* Right: Plastic Stress Distribution */}
        <g transform="translate(385, 44)">
          <line x1={40} y1={0} x2={40} y2={slabH + beamH} stroke={c.muted} strokeWidth={1} strokeDasharray="3 3" />
          {/* Concrete C = 0.85fc' */}
          <rect x={40} y={0} width={58} height={18} fill={c.accent} fillOpacity={0.35} stroke={c.accent} strokeWidth={1.3} />
          <text x={104} y={13} fill={c.accent} fontSize={9.5} fontFamily="JetBrains Mono, monospace">
            0.85 fc&apos; (C)
          </text>
          {/* Steel T = Fy */}
          <rect x={0} y={slabH} width={40} height={beamH} fill={c.steelFill} stroke={c.steelStroke} strokeWidth={1.3} />
          <text x={46} y={slabH + beamH / 2 + 4} fill={c.steelStroke} fontSize={9.5} fontFamily="JetBrains Mono, monospace">
            Fy (T = As·Fy)
          </text>
          <text x={40} y={slabH + beamH + 16} fill={c.muted} fontSize={9} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
            合成度 {((result.compositeDegree ?? 0) * 100).toFixed(0)}% · φb=0.85
          </text>
        </g>
      </svg>
    );
  }

  // CFT or SRC Column
  const isCft = input.mode === 'cft';
  const cx = 175;
  const cy = 128;
  const boxSize = 136;
  const wall = 14;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full select-none rounded-[6px] border border-slate-200 dark:border-[#212c3d]">
      <rect width={W} height={H} fill={c.bg} />
      <text x={14} y={20} fill={c.ink} fontSize={11} fontWeight={700} fontFamily="JetBrains Mono, monospace">
        {isCft
          ? 'CFT 鋼管混凝土柱斷面詳圖（台灣 LRFD §9.3）'
          : 'SRC 混凝土包覆型合成柱斷面詳圖（台灣 LRFD §9.3）'}
      </text>

      {isCft ? (
        <g>
          {/* Outer steel tube */}
          <rect x={cx - boxSize / 2} y={cy - boxSize / 2} width={boxSize} height={boxSize} fill={c.steelFill} stroke={c.steelStroke} strokeWidth={2} />
          {/* Inner concrete core */}
          <rect x={cx - boxSize / 2 + wall} y={cy - boxSize / 2 + wall} width={boxSize - 2 * wall} height={boxSize - 2 * wall} fill={c.concreteFill} stroke={c.concreteStroke} strokeWidth={1.2} />
          <text x={cx} y={cy + 4} fill={c.muted} fontSize={10} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
            填充混凝土 fc&apos;={input.fcMpa} MPa
          </text>
          <text x={cx} y={cy - boxSize / 2 - 8} fill={c.ink} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
            {result.sectionName} (c1=1.0, c2=0.85, c3=0.4)
          </text>
        </g>
      ) : (
        <g>
          {/* Outer RC section */}
          <rect x={cx - boxSize / 2} y={cy - boxSize / 2} width={boxSize} height={boxSize} fill={c.concreteFill} stroke={c.concreteStroke} strokeWidth={1.8} />
          {/* Stirrup */}
          <rect x={cx - boxSize / 2 + 12} y={cy - boxSize / 2 + 12} width={boxSize - 24} height={boxSize - 24} fill="none" stroke={c.warn} strokeWidth={1.2} strokeDasharray="4 2" rx={3} />
          {/* Rebar dots */}
          {[
            [-50, -50], [0, -50], [50, -50],
            [-50, 0], [50, 0],
            [-50, 50], [0, 50], [50, 50],
          ].map(([dx, dy], idx) => (
            <circle key={idx} cx={cx + dx} cy={cy + dy} r={3.5} fill={c.warn} />
          ))}
          {/* Embedded H-steel */}
          <path
            d={`M ${cx - 28} ${cy - 36} H ${cx + 28} V ${cy - 28} H ${cx + 4} V ${cy + 28} H ${cx + 28} V ${cy + 36} H ${cx - 28} V ${cy + 28} H ${cx - 4} V ${cy - 28} H ${cx - 28} Z`}
            fill={c.steelFill}
            stroke={c.steelStroke}
            strokeWidth={1.6}
          />
          <text x={cx} y={cy - boxSize / 2 - 8} fill={c.ink} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
            Bc×Hc = {input.srcWidthMm}×{input.srcDepthMm} mm · 主筋 Ar={input.rebarAreaCm2} cm²
          </text>
        </g>
      )}

      {/* Right parameter summary box */}
      <g transform="translate(305, 58)">
        <rect width={230} height={140} rx={5} fill={isDark ? '#0f141c' : '#ffffff'} stroke={c.grid} strokeWidth={1.2} />
        <text x={14} y={24} fill={c.accent} fontSize={10.5} fontWeight={700} fontFamily="JetBrains Mono, monospace">
          等效合成斷面參數 (§9.3.1)
        </text>
        <text x={14} y={48} fill={c.ink} fontSize={10} fontFamily="JetBrains Mono, monospace">
          • Fmy = {(result.fmyMpa ?? 0).toFixed(1)} MPa
        </text>
        <text x={14} y={70} fill={c.ink} fontSize={10} fontFamily="JetBrains Mono, monospace">
          • Em  = {((result.emMpa ?? 0) / 1000).toFixed(1)} GPa
        </text>
        <text x={14} y={92} fill={c.ink} fontSize={10} fontFamily="JetBrains Mono, monospace">
          • λc  = {(result.lambdaC ?? 0).toFixed(3)} (φc = 0.85)
        </text>
        <text x={14} y={114} fill={c.muted} fontSize={9.5} fontFamily="JetBrains Mono, monospace">
          • 鋼骨比 As/Ag = {(result.steelRatioPct ?? 0).toFixed(2)}% (≥4%)
        </text>
      </g>
    </svg>
  );
};

// ============================================================================
// 2. 台灣 LRFD 第十一章 §11.2：集中力應力擴散梯度詳圖（對應圖 C11.2-1）
// ============================================================================
export const TwConcentratedForceDiagram: React.FC<{
  input: TwConcentratedForceInput;
  result: TwConcentratedForceResult;
  unit: SteelUnitSystem;
  isDark: boolean;
}> = ({ input, result, unit, isDark }) => {
  const c = getPalette(isDark);
  const W = 560;
  const H = 230;
  const isEnd = input.location === 'end';
  const beamX = 80;
  const beamY = 76;
  const beamW = 390;
  const beamH = 104;
  const tf = 14;
  const loadCenterX = isEnd ? beamX + 46 : beamX + beamW / 2;
  const plateW = 64;
  const spread = 36;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full select-none rounded-[6px] border border-slate-200 dark:border-[#212c3d]">
      <rect width={W} height={H} fill={c.bg} />
      <text x={14} y={20} fill={c.ink} fontSize={11} fontWeight={700} fontFamily="JetBrains Mono, monospace">
        集中載重 2.5:1 應力擴散與臨界斷面詳圖（台灣 LRFD §11.2 / 圖 C11.2-1）
      </text>

      {/* Beam elevation */}
      <rect x={beamX} y={beamY} width={beamW} height={beamH} fill={c.steelFill} fillOpacity={0.35} stroke={c.steelStroke} strokeWidth={1.6} />
      {/* Top & bottom flanges */}
      <rect x={beamX} y={beamY} width={beamW} height={tf} fill={c.steelFill} stroke={c.steelStroke} strokeWidth={1.5} />
      <rect x={beamX} y={beamY + beamH - tf} width={beamW} height={tf} fill={c.steelFill} stroke={c.steelStroke} strokeWidth={1.5} />
      {/* k-line (toe of fillet) */}
      <line x1={beamX} y1={beamY + tf + 8} x2={beamX + beamW} y2={beamY + tf + 8} stroke={c.warn} strokeWidth={1} strokeDasharray="5 3" />

      {/* Bearing plate N */}
      <rect x={loadCenterX - plateW / 2} y={beamY - 12} width={plateW} height={12} fill={c.accent} fillOpacity={0.35} stroke={c.accent} strokeWidth={1.5} />

      {/* Load arrow Ru */}
      <line x1={loadCenterX} y1={32} x2={loadCenterX} y2={beamY - 14} stroke={c.ng} strokeWidth={2.5} />
      <polygon points={`${loadCenterX},${beamY - 12} ${loadCenterX - 6},${beamY - 22} ${loadCenterX + 6},${beamY - 22}`} fill={c.ng} />
      <text x={loadCenterX + 10} y={44} fill={c.ng} fontSize={10.5} fontWeight={700} fontFamily="JetBrains Mono, monospace">
        Ru = {formatForce(input.ruKN, unit)} (N = {input.bearingLengthMm} mm)
      </text>

      {/* 2.5:1 stress dispersion trapezoid */}
      <polygon
        points={`${loadCenterX - plateW / 2},${beamY} ${loadCenterX + plateW / 2},${beamY} ${Math.min(loadCenterX + plateW / 2 + spread, beamX + beamW)},${beamY + tf + 8} ${Math.max(loadCenterX - plateW / 2 - spread, beamX)},${beamY + tf + 8}`}
        fill={c.warn}
        fillOpacity={0.35}
        stroke={c.warn}
        strokeWidth={1.4}
      />

      {/* Effective width label */}
      <text x={loadCenterX} y={beamY + tf + 26} fill={c.warn} fontSize={10} fontWeight={700} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
        有效降伏寬 = {isEnd ? 'N + 2.5k (端部)' : 'N + 5k (中段)'} · 梯度 2.5:1
      </text>

      {/* Double-sided compression arrow */}
      {input.doubleSidedCompression && (
        <g>
          <line x1={loadCenterX} y1={beamY + beamH + 34} x2={loadCenterX} y2={beamY + beamH + 4} stroke={c.ng} strokeWidth={2.2} />
          <polygon points={`${loadCenterX},${beamY + beamH + 2} ${loadCenterX - 5},${beamY + beamH + 12} ${loadCenterX + 5},${beamY + beamH + 12}`} fill={c.ng} />
          <text x={loadCenterX + 10} y={beamY + beamH + 26} fill={c.muted} fontSize={9.5} fontFamily="JetBrains Mono, monospace">
            雙側相對壓力（檢核 §11.2.6 腹板受壓挫屈）
          </text>
        </g>
      )}

      {/* Right side k & h dimensions */}
      <text x={beamX + beamW + 8} y={beamY + tf + 10} fill={c.warn} fontSize={9} fontFamily="JetBrains Mono, monospace">
        k 線
      </text>
      <text x={beamX + beamW + 8} y={beamY + beamH / 2 + 4} fill={c.muted} fontSize={9} fontFamily="JetBrains Mono, monospace">
        腹板淨深 h
      </text>
      <text x={14} y={H - 10} fill={c.muted} fontSize={9.5} fontFamily="JetBrains Mono, monospace">
        斷面：{result.sectionName} ({result.materialName}) · 檢核：局部彎曲 / 腹板降伏 / 腹板壓皺 / 受壓挫屈
      </text>
    </svg>
  );
};

// ============================================================================
// 3. 台灣 LRFD 第二章載重組合與第十一章使用性撓度詳圖
// ============================================================================
export const TwLoadCombServiceDiagram: React.FC<{
  input: TwLoadCombServiceInput;
  result: TwLoadCombServiceResult;
  unit: SteelUnitSystem;
  isDark: boolean;
}> = ({ input, result, unit, isDark }) => {
  const c = getPalette(isDark);
  const W = 560;
  const H = 220;
  const maxAbs = Math.max(...result.combinations.map((r) => Math.abs(r.value)), 1);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full select-none rounded-[6px] border border-slate-200 dark:border-[#212c3d]">
      <rect width={W} height={H} fill={c.bg} />
      <text x={14} y={20} fill={c.ink} fontSize={11} fontWeight={700} fontFamily="JetBrains Mono, monospace">
        簡支梁撓度變形與 §2.2 載重組合包絡圖
      </text>

      {/* Left: Simply supported beam deflection schematic */}
      <g transform="translate(24, 52)">
        <text x={0} y={-6} fill={c.muted} fontSize={9.5} fontFamily="JetBrains Mono, monospace">
          wD=
          {unit === 'tf-m'
            ? (input.wDeadKNPerM / KN_PER_TF).toFixed(2)
            : input.wDeadKNPerM}
          {' + wL='}
          {unit === 'tf-m'
            ? (input.wLiveKNPerM / KN_PER_TF).toFixed(2)
            : input.wLiveKNPerM}{' '}
          {unit === 'tf-m' ? 'tf/m' : 'kN/m'} · L={input.spanM} m
        </text>
        {/* Uniform load arrows */}
        {[20, 55, 90, 125, 160, 195].map((x) => (
          <g key={x}>
            <line x1={x} y1={6} x2={x} y2={24} stroke={c.steelStroke} strokeWidth={1.3} />
            <polygon points={`${x},26 ${x - 3},20 ${x + 3},20`} fill={c.steelStroke} />
          </g>
        ))}
        <line x1={20} y1={6} x2={195} y2={6} stroke={c.steelStroke} strokeWidth={1.3} />

        {/* Undeformed beam */}
        <line x1={10} y1={32} x2={205} y2={32} stroke={c.muted} strokeWidth={2} strokeDasharray="4 3" />
        {/* Supports */}
        <polygon points="10,34 2,48 18,48" fill="none" stroke={c.ink} strokeWidth={1.4} />
        <polygon points="205,34 197,48 213,48" fill="none" stroke={c.ink} strokeWidth={1.4} />

        {/* Deflected elastic curve */}
        <path
          d="M 10 32 Q 107.5 102 205 32"
          fill="none"
          stroke={result.servicePass ? c.ok : c.ng}
          strokeWidth={2.4}
        />
        {/* Midspan deflection callout */}
        <line x1={107.5} y1={32} x2={107.5} y2={67} stroke={c.warn} strokeWidth={1.4} strokeDasharray="3 2" />
        <text x={107.5} y={88} fill={c.ink} fontSize={9.5} fontWeight={700} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
          ΔL = {result.deltaLiveMm.toFixed(1)} mm (限 {result.deltaLiveLimitMm.toFixed(1)})
        </text>
        <text x={107.5} y={104} fill={c.muted} fontSize={9} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
          Δ(D+L) = {result.deltaTotalMm.toFixed(1)} mm · fn = {result.naturalFreqHz.toFixed(2)} Hz
        </text>
      </g>

      {/* Right: Top 6 load combinations bar chart */}
      <g transform="translate(270, 38)">
        <text x={0} y={0} fill={c.muted} fontSize={9.5} fontFamily="JetBrains Mono, monospace">
          §2.2 載重組合包絡比較（正／負控制）
        </text>
        {result.combinations.slice(0, 7).map((row, idx) => {
          const y = 14 + idx * 22;
          const barW = (Math.abs(row.value) / maxAbs) * 145;
          const color = row.isMaxGoverning ? c.ok : row.isMinGoverning ? c.steelStroke : c.muted;
          return (
            <g key={row.eqRef}>
              <text x={0} y={y + 11} fill={c.muted} fontSize={8.5} fontFamily="JetBrains Mono, monospace">
                {row.eqRef}
              </text>
              <rect x={68} y={y + 2} width={Math.max(barW, 4)} height={12} rx={2} fill={color} fillOpacity={0.75} />
              <text x={74 + Math.max(barW, 4)} y={y + 11} fill={c.ink} fontSize={8.5} fontFamily="JetBrains Mono, monospace">
                {row.value.toFixed(0)}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
};

// ============================================================================
// 4. 台灣 LRFD 接合細部詳圖（端板撬力效應 / 第五章 §5.4 樞接構材）
// ============================================================================
export const TwConnDetailDiagram: React.FC<{
  input: TwConnDetailInput;
  result: TwConnDetailResult;
  unit: SteelUnitSystem;
  isDark: boolean;
}> = ({ input, result, unit, isDark }) => {
  const c = getPalette(isDark);
  const W = 560;
  const H = 225;

  if (input.mode === 'prying') {
    const cx = 240;
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full select-none rounded-[6px] border border-slate-200 dark:border-[#212c3d]">
        <rect width={W} height={H} fill={c.bg} />
        <text x={14} y={20} fill={c.ink} fontSize={11} fontWeight={700} fontFamily="JetBrains Mono, monospace">
          受拉端板／T 型接頭撬力效應 (Prying Action) 幾何與受力詳圖
        </text>

        {/* T-stub stem + flange */}
        <path
          d={`M ${cx - 10} 45 H ${cx + 10} V 125 H ${cx + 125} V 145 H ${cx - 125} V 125 H ${cx - 10} Z`}
          fill={c.steelFill}
          stroke={c.steelStroke}
          strokeWidth={1.8}
        />
        {/* Support base */}
        <rect x={cx - 145} y={145} width={290} height={14} fill={c.concreteFill} stroke={c.concreteStroke} strokeWidth={1.3} />

        {/* Tension bolts */}
        {[-65, 65].map((dx, i) => (
          <g key={i}>
            <rect x={cx + dx - 5} y={118} width={10} height={48} fill={c.warn} fillOpacity={0.85} stroke={c.ink} strokeWidth={1} />
            {/* Bolt reaction arrow T+Q */}
            <line x1={cx + dx} y1={170} x2={cx + dx} y2={198} stroke={c.warn} strokeWidth={2} />
            <polygon points={`${cx + dx},202 ${cx + dx - 4},193 ${cx + dx + 4},193`} fill={c.warn} />
            <text x={cx + dx} y={214} fill={c.warn} fontSize={9.5} fontWeight={700} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
              T + Q
            </text>
          </g>
        ))}

        {/* External tension 2T */}
        <line x1={cx} y1={72} x2={cx} y2={36} stroke={c.ng} strokeWidth={2.5} />
        <polygon points={`${cx},32 ${cx - 6},42 ${cx + 6},42`} fill={c.ng} />
        <text x={cx + 14} y={48} fill={c.ng} fontSize={10} fontWeight={700} fontFamily="JetBrains Mono, monospace">
          2T（單栓外拉 T={formatForce(input.boltTensionKN, unit)}）
        </text>

        {/* Prying forces Q at flange tips */}
        {[-120, 120].map((dx, i) => (
          <g key={i}>
            <line x1={cx + dx} y1={165} x2={cx + dx} y2={147} stroke={c.accent} strokeWidth={2} />
            <polygon points={`${cx + dx},145 ${cx + dx - 4},153 ${cx + dx + 4},153`} fill={c.accent} />
            <text x={cx + dx} y={178} fill={c.accent} fontSize={9.5} fontWeight={700} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
              撬力 Q
            </text>
          </g>
        ))}

        {/* Dimensions b, a, tp */}
        <line x1={cx + 10} y1={108} x2={cx + 65} y2={108} stroke={c.muted} strokeWidth={1} />
        <text x={cx + 38} y={104} fill={c.ink} fontSize={9} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
          b={input.distBMm}
        </text>
        <line x1={cx + 65} y1={108} x2={cx + 125} y2={108} stroke={c.muted} strokeWidth={1} />
        <text x={cx + 95} y={104} fill={c.ink} fontSize={9} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
          a={input.distAMm}
        </text>
        <text x={cx + 135} y={139} fill={c.steelStroke} fontSize={9.5} fontFamily="JetBrains Mono, monospace">
          tp={input.plateThicknessMm}mm
        </text>
      </svg>
    );
  }

  // Pin-connected member (§5.4)
  const px = 110;
  const py = 58;
  const plateW = 260;
  const plateH = 116;
  const holeCx = px + 185;
  const holeCy = py + plateH / 2;
  const holeR = 24;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full select-none rounded-[6px] border border-slate-200 dark:border-[#212c3d]">
      <rect width={W} height={H} fill={c.bg} />
      <text x={14} y={20} fill={c.ink} fontSize={11} fontWeight={700} fontFamily="JetBrains Mono, monospace">
        樞接構材（Pin-Connected Member）破壞面詳圖（台灣 LRFD §5.4）
      </text>

      {/* Main plate */}
      <rect x={px} y={py} width={plateW} height={plateH} rx={8} fill={c.steelFill} stroke={c.steelStroke} strokeWidth={1.8} />
      {/* Pin hole */}
      <circle cx={holeCx} cy={holeCy} r={holeR} fill={c.bg} stroke={c.warn} strokeWidth={2.2} />
      <text x={holeCx} y={holeCy + 4} fill={c.warn} fontSize={9.5} fontWeight={700} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
        d={input.pinDiaMm}
      </text>

      {/* Net tension section (beff) */}
      <line x1={holeCx} y1={py} x2={holeCx} y2={holeCy - holeR} stroke={c.ng} strokeWidth={2.4} strokeDasharray="4 2" />
      <line x1={holeCx} y1={holeCy + holeR} x2={holeCx} y2={py + plateH} stroke={c.ng} strokeWidth={2.4} strokeDasharray="4 2" />
      <text x={holeCx} y={py - 8} fill={c.ng} fontSize={9.5} fontFamily="JetBrains Mono, monospace" textAnchor="middle">
        有效淨寬 beff (式5.4-1)
      </text>

      {/* Shear failure planes Asf */}
      <line x1={holeCx} y1={holeCy - holeR} x2={px + plateW} y2={holeCy - holeR} stroke={c.accent} strokeWidth={2.2} strokeDasharray="5 2" />
      <line x1={holeCx} y1={holeCy + holeR} x2={px + plateW} y2={holeCy + holeR} stroke={c.accent} strokeWidth={2.2} strokeDasharray="5 2" />
      <text x={px + plateW + 10} y={holeCy - 14} fill={c.accent} fontSize={9.5} fontFamily="JetBrains Mono, monospace">
        剪力面 Asf (式5.4-2)
      </text>
      <text x={px + plateW + 10} y={holeCy + 2} fill={c.muted} fontSize={9} fontFamily="JetBrains Mono, monospace">
        端距 a={input.pinEndDistMm} mm
      </text>
      <text x={px + plateW + 10} y={holeCy + 18} fill={c.muted} fontSize={9} fontFamily="JetBrains Mono, monospace">
        板厚 t={input.pinPlateThicknessMm} mm
      </text>

      {/* Tension force Tu */}
      <line x1={px - 58} y1={holeCy} x2={px - 6} y2={holeCy} stroke={c.ng} strokeWidth={2.5} />
      <polygon points={`${px - 66},${holeCy} ${px - 54},${holeCy - 6} ${px - 54},${holeCy + 6}`} fill={c.ng} />
      <text x={px - 66} y={holeCy - 12} fill={c.ng} fontSize={10} fontWeight={700} fontFamily="JetBrains Mono, monospace">
        Tu={formatForce(input.pinTensionKN, unit)}
      </text>

      {/* Width w dimension */}
      <text x={px - 10} y={py + plateH + 18} fill={c.ink} fontSize={9.5} fontFamily="JetBrains Mono, monospace">
        板寬 w={input.pinPlateWidthMm} mm · 控制 D/C = {result.governingRatio.toFixed(3)}
      </text>
    </svg>
  );
};
