import React, { useMemo, useState } from 'react';
import type { BuriedPipeInput, BuriedPipeResult } from '../types/pipe';

interface CrossSectionProps {
  input: BuriedPipeInput;
  result: BuriedPipeResult;
  activeView: 'both' | 'case1' | 'case2';
  isDark: boolean;
}

function renderSingleCrossSection(
  mode: 'case1' | 'case2',
  input: BuriedPipeInput,
  result: BuriedPipeResult,
  isDark: boolean
) {
  const W = 440;
  const H = 330;

  const bg = isDark ? '#0b1018' : '#f8fafc';
  const gridColor = isDark ? '#162032' : '#e2e8f0';
  const soilFill = isDark ? '#182130' : '#f1ede4';
  const soilStroke = isDark ? '#2a384e' : '#cbd5e1';
  const pavementFill = isDark ? '#273449' : '#64748b';
  const beddingFill = isDark ? '#1e2c3f' : '#e5dfd1';
  const dimColor = isDark ? '#94a3b8' : '#475569';
  const textMain = isDark ? '#e2e8f0' : '#0f172a';
  const textSub = isDark ? '#94a3b8' : '#64748b';

  const isCase1 = mode === 'case1';
  const coverM = isCase1 ? result.case1.coverDepthM : result.case2.coverDepthM;
  const deflPct = isCase1 ? result.case1.deflectionPct : result.case2.deflectionPct;
  const deflMm = isCase1 ? result.case1.deflectionMm : result.case2.deflectionMm;
  const pass = isCase1 ? result.case1.overallPass : result.case2.overallPass;
  const pd = isCase1 ? result.case1.deadLoadKpa : result.case2.deadLoadKpa;
  const pl = isCase1 ? result.case1.liveLoadKpa : result.case2.liveLoadKpa;
  const ptot = isCase1 ? result.case1.totalPressureKpa : result.case2.totalPressureKpa;

  const pipeColor = pass
    ? isDark
      ? '#38bdf8'
      : '#2563eb'
    : isDark
    ? '#f87171'
    : '#dc2626';
  const spreadFill = isCase1
    ? isDark
      ? 'rgba(245, 158, 11, 0.16)'
      : 'rgba(245, 158, 11, 0.18)'
    : isDark
    ? 'rgba(56, 189, 248, 0.14)'
    : 'rgba(37, 99, 235, 0.14)';
  const spreadStroke = isCase1
    ? isDark
      ? '#fbbf24'
      : '#d97706'
    : isDark
    ? '#38bdf8'
    : '#2563eb';
  const overlapFill = isDark
    ? 'rgba(244, 63, 94, 0.24)'
    : 'rgba(225, 29, 72, 0.18)';

  // 垂直空間配置：地面 yGround = 88，管頂 yCrown 隨覆土比例微調以保有可讀性
  const yGround = 88;
  const pavementH = isCase1 ? 0 : 14;
  const pipeRadiusPx = 46;
  const visualCoverPx = Math.min(110, Math.max(46, 36 + coverM * 36));
  const yCrown = yGround + visualCoverPx;
  const yPipeCenter = yCrown + pipeRadiusPx;
  const xCenter = W / 2;

  // 水平比例尺 (px / m)：依據寬度需求自適應
  const maxSpanM = isCase1
    ? Math.max(result.case1.spreadWidthM, result.shared.diameterM * 2.2, 2.8)
    : Math.max(result.case2.effectiveTotalWidthM, input.wheelSpacingM + input.tireWidthM + 0.8, 3.6);
  const pxPerM = Math.min(82, 310 / maxSpanM);

  // 變形誇張係數（便於視覺辨識 Δx 膨脹與 Δy 壓縮，上限 26% 避免圖形失真）
  const visualExag = Math.min(0.26, Math.max(0.025, (deflPct / 100) * 5.2));
  const rxDeformed = pipeRadiusPx * (1 + visualExag);
  const ryDeformed = pipeRadiusPx * (1 - visualExag);

  // 地下水位線位置
  const hwEff = isCase1 ? result.case1.effectiveHwM : result.case2.effectiveHwM;
  const showWater = input.groundwaterHeightM > 0 && coverM > 0;
  const yWater = showWater
    ? yCrown - (hwEff / coverM) * visualCoverPx
    : yCrown;

  // 工況一夯實梯形座標
  const b1HalfPx = (input.compactorWidthM * pxPerM) / 2;
  const b1SpreadHalfPx = (result.case1.spreadWidthM * pxPerM) / 2;

  // 工況二雙輪組座標
  const swHalfPx = (input.wheelSpacingM * pxPerM) / 2;
  const b0HalfPx = (input.tireWidthM * pxPerM) / 2;
  const bSpreadHalfPx = (result.case2.spreadWidthM * pxPerM) / 2;
  const xLeftWheel = xCenter - swHalfPx;
  const xRightWheel = xCenter + swHalfPx;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-auto block select-none"
      role="img"
      aria-label={isCase1 ? '工況一施工回填夯實斷面圖' : '工況二完工通車斷面圖'}
    >
      <defs>
        <pattern
          id={`grid-${mode}-${isDark ? 'd' : 'l'}`}
          width="20"
          height="20"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M 20 0 L 0 0 0 20"
            fill="none"
            stroke={gridColor}
            strokeWidth="0.6"
          />
        </pattern>
        <pattern
          id={`soil-dots-${mode}-${isDark ? 'd' : 'l'}`}
          width="14"
          height="14"
          patternUnits="userSpaceOnUse"
        >
          <circle
            cx="3"
            cy="4"
            r="0.9"
            fill={isDark ? '#334155' : '#cbd5e1'}
          />
          <circle
            cx="10"
            cy="11"
            r="0.8"
            fill={isDark ? '#27354a' : '#d6d3d1'}
          />
        </pattern>
      </defs>

      {/* 背景與 CAD 格線 */}
      <rect width={W} height={H} fill={bg} />
      <rect width={W} height={H} fill={`url(#grid-${mode}-${isDark ? 'd' : 'l'})`} />

      {/* 頂部標題條 */}
      <text
        x={14}
        y={20}
        fontSize={11}
        fontWeight={700}
        fill={textMain}
        fontFamily="ui-sans-serif, system-ui, sans-serif"
      >
        {isCase1 ? 'CASE 1 · 施工回填夯實斷面' : 'CASE 2 · 完工通車活載重斷面'}
      </text>
      <text
        x={W - 14}
        y={20}
        fontSize={10.5}
        fontWeight={700}
        textAnchor="end"
        fill={pass ? (isDark ? '#34d399' : '#059669') : isDark ? '#f87171' : '#dc2626'}
        fontFamily="ui-monospace, monospace"
      >
        {pass ? 'PASS · OK' : 'FAIL · NG'}
      </text>

      {/* 回填土層 */}
      <rect
        x={12}
        y={yGround}
        width={W - 24}
        height={H - yGround - 12}
        fill={soilFill}
        stroke={soilStroke}
        strokeWidth={1}
      />
      <rect
        x={12}
        y={yGround}
        width={W - 24}
        height={H - yGround - 12}
        fill={`url(#soil-dots-${mode}-${isDark ? 'd' : 'l'})`}
      />

      {/* 管底墊層區域 */}
      <rect
        x={xCenter - pipeRadiusPx - 36}
        y={yPipeCenter + 14}
        width={(pipeRadiusPx + 36) * 2}
        height={H - (yPipeCenter + 14) - 12}
        fill={beddingFill}
        stroke={soilStroke}
        strokeWidth={0.8}
        strokeDasharray="3 2"
      />
      <text
        x={xCenter}
        y={H - 18}
        fontSize={9.5}
        textAnchor="middle"
        fill={textSub}
        fontFamily="ui-monospace, monospace"
      >
        墊層係數 K = {input.beddingConstantK.toFixed(3)} · E&apos; = {input.soilReactionModulusMpa} MPa
      </text>

      {/* 工況二：完工鋪面層 */}
      {!isCase1 && (
        <>
          <rect
            x={12}
            y={yGround}
            width={W - 24}
            height={pavementH}
            fill={pavementFill}
          />
          <line
            x1={24}
            y1={yGround + pavementH / 2}
            x2={W - 24}
            y2={yGround + pavementH / 2}
            stroke={isDark ? '#94a3b8' : '#e2e8f0'}
            strokeWidth={1}
            strokeDasharray="10 8"
          />
        </>
      )}

      {/* 地表線 */}
      <line
        x1={12}
        y1={yGround}
        x2={W - 12}
        y2={yGround}
        stroke={isDark ? '#64748b' : '#334155'}
        strokeWidth={1.6}
      />

      {/* 應力擴散梯形 */}
      {isCase1 ? (
        <g>
          <polygon
            points={`
              ${xCenter - b1HalfPx},${yGround}
              ${xCenter + b1HalfPx},${yGround}
              ${xCenter + b1SpreadHalfPx},${yCrown}
              ${xCenter - b1SpreadHalfPx},${yCrown}
            `}
            fill={spreadFill}
            stroke={spreadStroke}
            strokeWidth={1.2}
            strokeDasharray="4 3"
          />
          {/* 壓路機鋼輪與震動箭頭 */}
          <rect
            x={xCenter - b1HalfPx}
            y={yGround - 28}
            width={b1HalfPx * 2}
            height={28}
            rx={4}
            fill={isDark ? '#d97706' : '#f59e0b'}
            fillOpacity={0.28}
            stroke={spreadStroke}
            strokeWidth={1.5}
          />
          <line
            x1={xCenter - b1HalfPx + 8}
            y1={yGround - 14}
            x2={xCenter + b1HalfPx - 8}
            y2={yGround - 14}
            stroke={spreadStroke}
            strokeWidth={1}
            strokeDasharray="4 3"
          />
          {/* 下壓力箭頭 */}
          {[-0.45, 0, 0.45].map((ratio, idx) => (
            <g key={idx}>
              <line
                x1={xCenter + b1HalfPx * ratio}
                y1={yGround - 44}
                x2={xCenter + b1HalfPx * ratio}
                y2={yGround - 30}
                stroke={spreadStroke}
                strokeWidth={1.4}
              />
              <polygon
                points={`${xCenter + b1HalfPx * ratio},${yGround - 28} ${xCenter + b1HalfPx * ratio - 3.5},${yGround - 34} ${xCenter + b1HalfPx * ratio + 3.5},${yGround - 34}`}
                fill={spreadStroke}
              />
            </g>
          ))}
          <text
            x={xCenter}
            y={yGround - 48}
            fontSize={10}
            fontWeight={700}
            textAnchor="middle"
            fill={spreadStroke}
            fontFamily="ui-monospace, monospace"
          >
            F1 = {result.case1.effectiveForceKN.toFixed(1)} kN (B1={input.compactorWidthM}m, α1={input.stressSpreadAlpha1})
          </text>
        </g>
      ) : (
        <g>
          {/* 左輪擴散 */}
          <polygon
            points={`
              ${xLeftWheel - b0HalfPx},${yGround}
              ${xLeftWheel + b0HalfPx},${yGround}
              ${xLeftWheel + bSpreadHalfPx},${yCrown}
              ${xLeftWheel - bSpreadHalfPx},${yCrown}
            `}
            fill={spreadFill}
            stroke={spreadStroke}
            strokeWidth={1.1}
            strokeDasharray="4 3"
          />
          {/* 右輪擴散 */}
          <polygon
            points={`
              ${xRightWheel - b0HalfPx},${yGround}
              ${xRightWheel + b0HalfPx},${yGround}
              ${xRightWheel + bSpreadHalfPx},${yCrown}
              ${xRightWheel - bSpreadHalfPx},${yCrown}
            `}
            fill={spreadFill}
            stroke={spreadStroke}
            strokeWidth={1.1}
            strokeDasharray="4 3"
          />
          {/* 若發生同軸重疊，以紅框高亮重疊區 */}
          {result.case2.isOverlapping && (
            <polygon
              points={`
                ${xCenter},${yGround + ((input.wheelSpacingM - input.tireWidthM) / (2 * Math.max(0.05, input.lldf))) * (visualCoverPx / Math.max(0.1, coverM))}
                ${xLeftWheel + bSpreadHalfPx},${yCrown}
                ${xRightWheel - bSpreadHalfPx},${yCrown}
              `}
              fill={overlapFill}
              stroke={isDark ? '#fb7185' : '#e11d48'}
              strokeWidth={1}
            />
          )}
          {/* 左右雙輪組圖示 */}
          {[xLeftWheel, xRightWheel].map((xw, idx) => (
            <g key={idx}>
              <rect
                x={xw - b0HalfPx}
                y={yGround - 24}
                width={Math.max(18, b0HalfPx * 2)}
                height={24}
                rx={3}
                fill={isDark ? '#1e293b' : '#334155'}
                stroke={spreadStroke}
                strokeWidth={1.3}
              />
              <line
                x1={xw}
                y1={yGround - 42}
                x2={xw}
                y2={yGround - 26}
                stroke={spreadStroke}
                strokeWidth={1.5}
              />
              <polygon
                points={`${xw},${yGround - 24} ${xw - 3.5},${yGround - 30} ${xw + 3.5},${yGround - 30}`}
                fill={spreadStroke}
              />
            </g>
          ))}
          {/* 車軸連接線與輪距 Sw */}
          <line
            x1={xLeftWheel}
            y1={yGround - 12}
            x2={xRightWheel}
            y2={yGround - 12}
            stroke={dimColor}
            strokeWidth={2}
          />
          <text
            x={xCenter}
            y={yGround - 48}
            fontSize={10}
            fontWeight={700}
            textAnchor="middle"
            fill={spreadStroke}
            fontFamily="ui-monospace, monospace"
          >
            Pw = {input.wheelLoadKN} kN × 2 · Sw = {input.wheelSpacingM}m · IM = {result.case2.impactFactorPct.toFixed(1)}%
          </text>
          <text
            x={xCenter}
            y={yCrown - 6}
            fontSize={9.5}
            fontWeight={700}
            textAnchor="middle"
            fill={
              result.case2.isOverlapping
                ? isDark
                  ? '#fda4af'
                  : '#be123c'
                : spreadStroke
            }
            fontFamily="ui-monospace, monospace"
          >
            {result.case2.isOverlapping
              ? `重疊合併 b_total = ${result.case2.effectiveTotalWidthM.toFixed(2)}m`
              : `無重疊 b_spread = ${result.case2.spreadWidthM.toFixed(2)}m`}
          </text>
        </g>
      )}

      {/* 地下水位線 */}
      {showWater && (
        <g>
          <line
            x1={14}
            y1={yWater}
            x2={W - 14}
            y2={yWater}
            stroke={isDark ? '#38bdf8' : '#0284c7'}
            strokeWidth={1.2}
            strokeDasharray="6 3"
          />
          <polygon
            points={`${W - 36},${yWater} ${W - 41},${yWater - 7} ${W - 31},${yWater - 7}`}
            fill={isDark ? '#38bdf8' : '#0284c7'}
          />
          <text
            x={W - 44}
            y={yWater - 4}
            fontSize={9}
            textAnchor="end"
            fill={isDark ? '#38bdf8' : '#0284c7'}
            fontFamily="ui-monospace, monospace"
          >
            G.W.L hw={input.groundwaterHeightM}m
          </text>
        </g>
      )}

      {/* 管頂均佈總壓力箭頭 */}
      {[-32, -16, 0, 16, 32].map((dx, idx) => (
        <g key={idx}>
          <line
            x1={xCenter + dx}
            y1={yCrown - 16}
            x2={xCenter + dx}
            y2={yCrown - 3}
            stroke={pipeColor}
            strokeWidth={1.1}
          />
          <polygon
            points={`${xCenter + dx},${yCrown - 1} ${xCenter + dx - 2.6},${yCrown - 6} ${xCenter + dx + 2.6},${yCrown - 6}`}
            fill={pipeColor}
          />
        </g>
      ))}

      {/* 鋼管原始圓形虛線對照 */}
      <circle
        cx={xCenter}
        cy={yPipeCenter}
        r={pipeRadiusPx}
        fill="none"
        stroke={isDark ? '#475569' : '#94a3b8'}
        strokeWidth={1}
        strokeDasharray="3 3"
      />

      {/* 變形後鋼管橢圓（誇張示意 Δx / Δy） */}
      <ellipse
        cx={xCenter}
        cy={yPipeCenter}
        rx={rxDeformed}
        ry={ryDeformed}
        fill={isDark ? '#0f172a' : '#ffffff'}
        stroke={pipeColor}
        strokeWidth={4.5}
      />

      {/* 水平膨脹 Δx 雙向標註箭頭 */}
      <line
        x1={xCenter - rxDeformed + 6}
        y1={yPipeCenter}
        x2={xCenter + rxDeformed - 6}
        y2={yPipeCenter}
        stroke={pipeColor}
        strokeWidth={1}
        strokeDasharray="2 2"
      />
      <text
        x={xCenter}
        y={yPipeCenter - 6}
        fontSize={11}
        fontWeight={700}
        textAnchor="middle"
        fill={textMain}
        fontFamily="ui-monospace, monospace"
      >
        Δx/D = {deflPct.toFixed(3)}%
      </text>
      <text
        x={xCenter}
        y={yPipeCenter + 9}
        fontSize={10}
        textAnchor="middle"
        fill={pipeColor}
        fontFamily="ui-monospace, monospace"
      >
        Δx = {deflMm.toFixed(2)} mm
      </text>
      <text
        x={xCenter}
        y={yPipeCenter + 23}
        fontSize={9}
        textAnchor="middle"
        fill={textSub}
        fontFamily="ui-monospace, monospace"
      >
        Ø{input.diameterMm} × t{input.thicknessMm}
      </text>

      {/* 左側覆土深度 H 尺寸線 */}
      <g>
        <line
          x1={34}
          y1={yGround}
          x2={34}
          y2={yCrown}
          stroke={dimColor}
          strokeWidth={1}
        />
        <line x1={28} y1={yGround} x2={40} y2={yGround} stroke={dimColor} strokeWidth={1} />
        <line x1={28} y1={yCrown} x2={40} y2={yCrown} stroke={dimColor} strokeWidth={1} />
        <text
          x={40}
          y={(yGround + yCrown) / 2 + 3}
          fontSize={10}
          fontWeight={700}
          fill={textMain}
          fontFamily="ui-monospace, monospace"
        >
          {isCase1 ? `H1=${coverM.toFixed(2)}m` : `H2=${coverM.toFixed(2)}m`}
        </text>
      </g>

      {/* 右側荷載摘要框 */}
      <g>
        <rect
          x={W - 122}
          y={yPipeCenter - 32}
          width={106}
          height={64}
          rx={3}
          fill={isDark ? '#0f141c' : '#ffffff'}
          fillOpacity={0.94}
          stroke={isDark ? '#212c3d' : '#cbd5e1'}
          strokeWidth={1}
        />
        <text
          x={W - 115}
          y={yPipeCenter - 16}
          fontSize={9.5}
          fill={textSub}
          fontFamily="ui-monospace, monospace"
        >
          Pd: {pd.toFixed(2)} kPa
        </text>
        <text
          x={W - 115}
          y={yPipeCenter - 1}
          fontSize={9.5}
          fill={textSub}
          fontFamily="ui-monospace, monospace"
        >
          PL: {pl.toFixed(2)} kPa
        </text>
        <line
          x1={W - 116}
          y1={yPipeCenter + 6}
          x2={W - 22}
          y2={yPipeCenter + 6}
          stroke={isDark ? '#212c3d' : '#e2e8f0'}
          strokeWidth={1}
        />
        <text
          x={W - 115}
          y={yPipeCenter + 20}
          fontSize={9.8}
          fontWeight={700}
          fill={textMain}
          fontFamily="ui-monospace, monospace"
        >
          Ptot: {ptot.toFixed(2)}
        </text>
      </g>
    </svg>
  );
}

export const PipeTrenchCrossSectionSvg: React.FC<CrossSectionProps> = ({
  input,
  result,
  activeView,
  isDark,
}) => {
  if (activeView === 'case1') {
    return (
      <div className="w-full max-w-2xl mx-auto">
        {renderSingleCrossSection('case1', input, result, isDark)}
      </div>
    );
  }
  if (activeView === 'case2') {
    return (
      <div className="w-full max-w-2xl mx-auto">
        {renderSingleCrossSection('case2', input, result, isDark)}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
      <div className="border border-slate-200 dark:border-[#212c3d] rounded overflow-hidden">
        {renderSingleCrossSection('case1', input, result, isDark)}
      </div>
      <div className="border border-slate-200 dark:border-[#212c3d] rounded overflow-hidden">
        {renderSingleCrossSection('case2', input, result, isDark)}
      </div>
    </div>
  );
};

interface CoverCurveProps {
  input: BuriedPipeInput;
  result: BuriedPipeResult;
  isDark: boolean;
}

export const PipeCoverCurveSvg: React.FC<CoverCurveProps> = ({
  input,
  result,
  isDark,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const pts = result.curvePoints;

  const W = 680;
  const H = 290;
  const pad = { top: 28, right: 24, bottom: 42, left: 56 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const minH = pts[0]?.coverDepthM ?? 0.3;
  const maxH = pts[pts.length - 1]?.coverDepthM ?? 4.0;

  // 圖表一：變形率 Y 軸上限
  const maxDeflY = useMemo(() => {
    const rawMax = Math.max(
      result.shared.allowableDeflectionPct * 1.25,
      ...pts.map((p) => Math.max(p.case1DeflectionPct, p.case2DeflectionPct))
    );
    return Math.min(12, Math.max(2.5, Math.ceil(rawMax * 2) / 2));
  }, [pts, result.shared.allowableDeflectionPct]);

  // 圖表二：壓力 vs 挫屈 Y 軸上限
  const maxPressY = useMemo(() => {
    const rawMax = Math.max(
      ...pts.map((p) =>
        Math.max(
          p.case1TotalPressureKpa,
          p.case2TotalPressureKpa,
          p.case1AllowableBucklingKpa,
          p.case2AllowableBucklingKpa
        )
      )
    );
    return Math.max(100, Math.ceil(rawMax / 50) * 50);
  }, [pts]);

  const xScale = (h: number) =>
    pad.left + ((h - minH) / Math.max(0.1, maxH - minH)) * plotW;
  const yDeflScale = (v: number) =>
    pad.top + plotH - (Math.min(maxDeflY, Math.max(0, v)) / maxDeflY) * plotH;
  const yPressScale = (v: number) =>
    pad.top + plotH - (Math.min(maxPressY, Math.max(0, v)) / maxPressY) * plotH;

  const buildPolyline = (getter: (p: (typeof pts)[number]) => number, yFn: (v: number) => number) =>
    pts.map((p) => `${xScale(p.coverDepthM).toFixed(1)},${yFn(getter(p)).toFixed(1)}`).join(' ');

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    if (relX < pad.left || relX > W - pad.right) {
      setHoverIdx(null);
      return;
    }
    const targetH = minH + ((relX - pad.left) / plotW) * (maxH - minH);
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < pts.length; i += 1) {
      const d = Math.abs(pts[i].coverDepthM - targetH);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    setHoverIdx(bestIdx);
  };

  const hovered = hoverIdx !== null ? pts[hoverIdx] : null;

  const bg = isDark ? '#0b1018' : '#ffffff';
  const grid = isDark ? '#1e293b' : '#e2e8f0';
  const axis = isDark ? '#64748b' : '#475569';
  const label = isDark ? '#cbd5e1' : '#334155';
  const c1Color = isDark ? '#fbbf24' : '#d97706';
  const c2Color = isDark ? '#38bdf8' : '#2563eb';
  const limitColor = isDark ? '#f87171' : '#dc2626';
  const qaColor = isDark ? '#34d399' : '#059669';

  const xTicks: number[] = [];
  for (let t = Math.ceil(minH * 2) / 2; t <= maxH + 0.001; t += 0.5) {
    xTicks.push(Number(t.toFixed(1)));
  }

  return (
    <div className="space-y-4">
      {/* 互動游標即時讀數條 */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border border-slate-200 dark:border-[#212c3d] bg-slate-50 dark:bg-[#0f141c] rounded text-xs font-mono">
        <span className="text-slate-600 dark:text-slate-400">
          {hovered
            ? `游標覆土深度 H = ${hovered.coverDepthM.toFixed(1)} m`
            : '移動滑鼠至曲線圖上可檢視任意覆土深度 H 之雙工況變形與挫屈數值'}
        </span>
        {hovered && (
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <span className="text-amber-600 dark:text-amber-400">
              工況一 Δx/D: {hovered.case1DeflectionPct.toFixed(3)}% | Ptot: {hovered.case1TotalPressureKpa.toFixed(1)} kPa
            </span>
            <span className="text-blue-600 dark:text-sky-400">
              工況二 Δx/D: {hovered.case2DeflectionPct.toFixed(3)}% | Ptot: {hovered.case2TotalPressureKpa.toFixed(1)} kPa
            </span>
            <span className="text-emerald-600 dark:text-emerald-400">
              qa: {hovered.case1AllowableBucklingKpa.toFixed(1)} kPa
            </span>
          </div>
        )}
      </div>

      {/* 圖表 A：徑向變形率 vs 覆土深度 */}
      <div className="border border-slate-200 dark:border-[#212c3d] rounded overflow-hidden bg-white dark:bg-[#0b1018]">
        <div className="flex flex-wrap items-center justify-between px-3 py-2 border-b border-slate-200 dark:border-[#212c3d] bg-slate-50 dark:bg-[#0f141c]">
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
            徑向變形率 Δx/D (%) — 覆土深度敏感度分析曲線
          </span>
          <div className="flex items-center gap-3 text-[11px] font-mono">
            <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
              <span className="inline-block w-3 h-0.5 bg-amber-500" />
              工況一夯實
            </span>
            <span className="flex items-center gap-1 text-blue-600 dark:text-sky-400">
              <span className="inline-block w-3 h-0.5 bg-blue-500 dark:bg-sky-400" />
              工況二通車
            </span>
            <span className="flex items-center gap-1 text-red-600 dark:text-red-400">
              <span className="inline-block w-3 h-0.5 border-t border-dashed border-red-500" />
              允許限值 {result.shared.allowableDeflectionPct.toFixed(1)}%
            </span>
          </div>
        </div>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto block cursor-crosshair"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <rect width={W} height={H} fill={bg} />

          {/* 格線與 Y 刻度 */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
            const val = maxDeflY * frac;
            const y = yDeflScale(val);
            return (
              <g key={idx}>
                <line x1={pad.left} y1={y} x2={W - pad.right} y2={y} stroke={grid} strokeWidth={1} />
                <text
                  x={pad.left - 8}
                  y={y + 3.5}
                  fontSize={10}
                  textAnchor="end"
                  fill={label}
                  fontFamily="ui-monospace, monospace"
                >
                  {val.toFixed(1)}%
                </text>
              </g>
            );
          })}

          {/* X 刻度 */}
          {xTicks.map((t) => {
            const x = xScale(t);
            return (
              <g key={t}>
                <line x1={x} y1={pad.top} x2={x} y2={H - pad.bottom} stroke={grid} strokeWidth={0.8} />
                <text
                  x={x}
                  y={H - pad.bottom + 16}
                  fontSize={10}
                  textAnchor="middle"
                  fill={label}
                  fontFamily="ui-monospace, monospace"
                >
                  {t.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* 軸線 */}
          <line x1={pad.left} y1={pad.top} x2={pad.left} y2={H - pad.bottom} stroke={axis} strokeWidth={1.2} />
          <line x1={pad.left} y1={H - pad.bottom} x2={W - pad.right} y2={H - pad.bottom} stroke={axis} strokeWidth={1.2} />

          {/* 允許限值水平線 */}
          <line
            x1={pad.left}
            y1={yDeflScale(result.shared.allowableDeflectionPct)}
            x2={W - pad.right}
            y2={yDeflScale(result.shared.allowableDeflectionPct)}
            stroke={limitColor}
            strokeWidth={1.5}
            strokeDasharray="6 4"
          />
          <text
            x={W - pad.right - 4}
            y={yDeflScale(result.shared.allowableDeflectionPct) - 5}
            fontSize={10}
            fontWeight={700}
            textAnchor="end"
            fill={limitColor}
            fontFamily="ui-monospace, monospace"
          >
            [Δx/D] = {result.shared.allowableDeflectionPct.toFixed(1)}%
          </text>

          {/* 最小安全覆土標示線 Hmin */}
          {result.minCover.minSafeCoverStep01M !== null && (
            <g>
              <line
                x1={xScale(result.minCover.minSafeCoverStep01M)}
                y1={pad.top}
                x2={xScale(result.minCover.minSafeCoverStep01M)}
                y2={H - pad.bottom}
                stroke={qaColor}
                strokeWidth={1.2}
                strokeDasharray="3 3"
              />
              <text
                x={xScale(result.minCover.minSafeCoverStep01M) + 4}
                y={pad.top + 12}
                fontSize={10}
                fontWeight={700}
                fill={qaColor}
                fontFamily="ui-monospace, monospace"
              >
                Hmin={result.minCover.minSafeCoverStep01M.toFixed(1)}m
              </text>
            </g>
          )}

          {/* 曲線 */}
          <polyline
            fill="none"
            stroke={c1Color}
            strokeWidth={2.2}
            points={buildPolyline((p) => p.case1DeflectionPct, yDeflScale)}
          />
          <polyline
            fill="none"
            stroke={c2Color}
            strokeWidth={2.2}
            points={buildPolyline((p) => p.case2DeflectionPct, yDeflScale)}
          />

          {/* 當前設計點 H1 與 H2 */}
          {input.coverDepth1M >= minH && input.coverDepth1M <= maxH && (
            <g>
              <circle
                cx={xScale(input.coverDepth1M)}
                cy={yDeflScale(result.case1.deflectionPct)}
                r={5}
                fill={c1Color}
                stroke={bg}
                strokeWidth={1.8}
              />
              <text
                x={xScale(input.coverDepth1M) + 7}
                y={yDeflScale(result.case1.deflectionPct) - 6}
                fontSize={10}
                fontWeight={700}
                fill={c1Color}
                fontFamily="ui-monospace, monospace"
              >
                H1 ({result.case1.deflectionPct.toFixed(2)}%)
              </text>
            </g>
          )}
          {input.coverDepth2M >= minH && input.coverDepth2M <= maxH && (
            <g>
              <circle
                cx={xScale(input.coverDepth2M)}
                cy={yDeflScale(result.case2.deflectionPct)}
                r={5}
                fill={c2Color}
                stroke={bg}
                strokeWidth={1.8}
              />
              <text
                x={xScale(input.coverDepth2M) + 7}
                y={yDeflScale(result.case2.deflectionPct) + 13}
                fontSize={10}
                fontWeight={700}
                fill={c2Color}
                fontFamily="ui-monospace, monospace"
              >
                H2 ({result.case2.deflectionPct.toFixed(2)}%)
              </text>
            </g>
          )}

          {/* Hover 垂直參考線 */}
          {hovered && (
            <g>
              <line
                x1={xScale(hovered.coverDepthM)}
                y1={pad.top}
                x2={xScale(hovered.coverDepthM)}
                y2={H - pad.bottom}
                stroke={axis}
                strokeWidth={1}
                strokeDasharray="2 2"
              />
              <circle
                cx={xScale(hovered.coverDepthM)}
                cy={yDeflScale(hovered.case1DeflectionPct)}
                r={4}
                fill={c1Color}
              />
              <circle
                cx={xScale(hovered.coverDepthM)}
                cy={yDeflScale(hovered.case2DeflectionPct)}
                r={4}
                fill={c2Color}
              />
            </g>
          )}

          {/* 軸標題 */}
          <text
            x={pad.left + plotW / 2}
            y={H - 8}
            fontSize={10.5}
            textAnchor="middle"
            fill={label}
          >
            管頂覆土深度 H (m)
          </text>
          <text
            x={14}
            y={pad.top + plotH / 2}
            fontSize={10.5}
            textAnchor="middle"
            fill={label}
            transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
          >
            徑向變形率 Δx/D (%)
          </text>
        </svg>
      </div>

      {/* 圖表 B：管頂總垂直壓力 vs 允許環向挫屈壓力 */}
      <div className="border border-slate-200 dark:border-[#212c3d] rounded overflow-hidden bg-white dark:bg-[#0b1018]">
        <div className="flex flex-wrap items-center justify-between px-3 py-2 border-b border-slate-200 dark:border-[#212c3d] bg-slate-50 dark:bg-[#0f141c]">
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
            管頂總垂直壓力 Ptotal 與允許環向挫屈壓力 qa (kPa) 對照曲線
          </span>
          <div className="flex items-center gap-3 text-[11px] font-mono">
            <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
              <span className="inline-block w-3 h-0.5 bg-emerald-500" />
              允許挫屈 qa
            </span>
            <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
              <span className="inline-block w-3 h-0.5 bg-amber-500" />
              工況一 Ptot,1
            </span>
            <span className="flex items-center gap-1 text-blue-600 dark:text-sky-400">
              <span className="inline-block w-3 h-0.5 bg-blue-500 dark:bg-sky-400" />
              工況二 Ptot,2
            </span>
          </div>
        </div>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto block cursor-crosshair"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <rect width={W} height={H} fill={bg} />

          {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
            const val = maxPressY * frac;
            const y = yPressScale(val);
            return (
              <g key={idx}>
                <line x1={pad.left} y1={y} x2={W - pad.right} y2={y} stroke={grid} strokeWidth={1} />
                <text
                  x={pad.left - 8}
                  y={y + 3.5}
                  fontSize={10}
                  textAnchor="end"
                  fill={label}
                  fontFamily="ui-monospace, monospace"
                >
                  {val.toFixed(0)}
                </text>
              </g>
            );
          })}

          {xTicks.map((t) => {
            const x = xScale(t);
            return (
              <g key={t}>
                <line x1={x} y1={pad.top} x2={x} y2={H - pad.bottom} stroke={grid} strokeWidth={0.8} />
                <text
                  x={x}
                  y={H - pad.bottom + 16}
                  fontSize={10}
                  textAnchor="middle"
                  fill={label}
                  fontFamily="ui-monospace, monospace"
                >
                  {t.toFixed(1)}
                </text>
              </g>
            );
          })}

          <line x1={pad.left} y1={pad.top} x2={pad.left} y2={H - pad.bottom} stroke={axis} strokeWidth={1.2} />
          <line x1={pad.left} y1={H - pad.bottom} x2={W - pad.right} y2={H - pad.bottom} stroke={axis} strokeWidth={1.2} />

          <polyline
            fill="none"
            stroke={qaColor}
            strokeWidth={2.2}
            strokeDasharray="6 3"
            points={buildPolyline((p) => p.case1AllowableBucklingKpa, yPressScale)}
          />
          <polyline
            fill="none"
            stroke={c1Color}
            strokeWidth={2.2}
            points={buildPolyline((p) => p.case1TotalPressureKpa, yPressScale)}
          />
          <polyline
            fill="none"
            stroke={c2Color}
            strokeWidth={2.2}
            points={buildPolyline((p) => p.case2TotalPressureKpa, yPressScale)}
          />

          {hovered && (
            <line
              x1={xScale(hovered.coverDepthM)}
              y1={pad.top}
              x2={xScale(hovered.coverDepthM)}
              y2={H - pad.bottom}
              stroke={axis}
              strokeWidth={1}
              strokeDasharray="2 2"
            />
          )}

          <text
            x={pad.left + plotW / 2}
            y={H - 8}
            fontSize={10.5}
            textAnchor="middle"
            fill={label}
          >
            管頂覆土深度 H (m)
          </text>
          <text
            x={14}
            y={pad.top + plotH / 2}
            fontSize={10.5}
            textAnchor="middle"
            fill={label}
            transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
          >
            壓力 (kPa)
          </text>
        </svg>
      </div>
    </div>
  );
};
