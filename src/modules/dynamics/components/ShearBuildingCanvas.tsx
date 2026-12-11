import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Layers, Pause, Play, RotateCcw, Waves, BarChart3 } from 'lucide-react';
import { G_ACCEL } from '../engine/dynamicsSolver';
import type {
  DynamicsAnalysisResult,
  DynamicsUnitSystem,
} from '../types/dynamics';

export type CanvasViewMode = 'single' | 'gallery' | 'rsa_forces';

interface ShearBuildingCanvasProps {
  result: DynamicsAnalysisResult;
  unitSystem: DynamicsUnitSystem;
  activeModeIndex: number;
  onChangeActiveModeIndex: (idx: number) => void;
  combinationMethod: 'CQC' | 'SRSS';
  isDark: boolean;
}

/**
 * Generates an exact cubic Hermite double-curvature S-curve for a shear-building column
 * with zero end rotation at both rigid floor diaphragms (dx/dy = 0 at top & bottom).
 */
function buildShearColumnPath(
  xBot: number,
  yBot: number,
  xTop: number,
  yTop: number
): string {
  const dy = yTop - yBot;
  // Control points stay vertically aligned with endpoints => horizontal tangent = 0 (vertical slope)
  const cy1 = yBot + dy * 0.45;
  const cy2 = yTop - dy * 0.45;
  return `M ${xBot.toFixed(1)} ${yBot.toFixed(1)} C ${xBot.toFixed(1)} ${cy1.toFixed(1)}, ${xTop.toFixed(1)} ${cy2.toFixed(1)}, ${xTop.toFixed(1)} ${yTop.toFixed(1)}`;
}

const MODE_COLORS = [
  '#2563eb', // Mode 1: Cobalt Blue
  '#0891b2', // Mode 2: Cyan
  '#d97706', // Mode 3: Amber
  '#e11d48', // Mode 4: Rose
  '#7c3aed', // Mode 5: Violet
  '#059669', // Mode 6: Emerald
];

export const ShearBuildingCanvas: React.FC<ShearBuildingCanvasProps> = ({
  result,
  unitSystem,
  activeModeIndex,
  onChangeActiveModeIndex,
  combinationMethod,
  isDark,
}) => {
  const [viewMode, setViewMode] = useState<CanvasViewMode>('single');
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1.0);
  const [ampScale, setAmpScale] = useState(1.0);
  const [phase, setPhase] = useState(0);

  const rafRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);

  useEffect(() => {
    if (!playing || viewMode === 'rsa_forces') {
      cancelAnimationFrame(rafRef.current);
      return;
    }
    lastTimeRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTimeRef.current) / 1000);
      lastTimeRef.current = now;
      // Base angular animation frequency ~ 3.2 rad/s
      setPhase((prev) => (prev + dt * 3.2 * speed) % (Math.PI * 200));
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing, speed, viewMode]);

  const safeModeIdx = Math.min(activeModeIndex, Math.max(0, result.modes.length - 1));
  const mode = result.modes[safeModeIdx];
  const isTf = unitSystem === 'tf-m';
  const fUnit = isTf ? 'tf' : 'kN';
  const fScale = isTf ? 1 / G_ACCEL : 1;

  // Normalized mode shape for clean visual swing (max |phi| = 1)
  const normSinglePhi = useMemo(() => {
    if (!mode) return [];
    const maxAbs = Math.max(...mode.phi.map((v) => Math.abs(v)), 1e-9);
    return mode.phi.map((v) => v / maxAbs);
  }, [mode]);

  const palette = useMemo(
    () => ({
      bg: isDark ? '#0b1220' : '#f8fafc',
      grid: isDark ? '#1e293b' : '#e2e8f0',
      ground: isDark ? '#334155' : '#94a3b8',
      ghost: isDark ? '#475569' : '#cbd5e1',
      slabFill: isDark ? '#1e293b' : '#ffffff',
      slabStroke: isDark ? '#64748b' : '#334155',
      textPrimary: isDark ? '#f1f5f9' : '#0f172a',
      textMuted: isDark ? '#94a3b8' : '#64748b',
      accent: MODE_COLORS[safeModeIdx % MODE_COLORS.length],
    }),
    [isDark, safeModeIdx]
  );

  // Dynamic vertical geometry: 430px for <= 12 stories, gently taller for high-rise (up to 760px)
  const n = result.storyCount;
  const svgH = n <= 12 ? 430 : Math.min(760, 430 + (n - 12) * 18);
  const groundY = svgH - 48;
  const topMargin = 46;
  const usableH = groundY - topMargin;
  const totalH = Math.max(1, result.totalHeightM);
  const avgStoryGapPx = usableH / Math.max(1, n);
  const labelStep = avgStoryGapPx >= 17 ? 1 : Math.ceil(17 / Math.max(2, avgStoryGapPx));
  const showStoryLabel = (idx: number) =>
    idx === 0 || idx === n - 1 || (idx + 1) % labelStep === 0;
  const slabH = Math.max(5, Math.min(14, avgStoryGapPx * 0.48));
  const showSlabMassText = slabH >= 10.5;
  const showColumnKText = avgStoryGapPx - slabH >= 14;

  const floorYs = useMemo(
    () => result.stories.map((s) => groundY - (s.elevationM / totalH) * usableH),
    [result.stories, groundY, totalH, usableH]
  );

  const sinVal = Math.sin(phase);

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden dark:border-slate-800 dark:bg-slate-900">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-950">
          {(
            [
              { id: 'single', label: '單階振形動畫', Icon: Waves },
              { id: 'gallery', label: '多階振形對照', Icon: Layers },
              { id: 'rsa_forces', label: '反應譜地震力圖', Icon: BarChart3 },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setViewMode(id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-semibold transition-colors cursor-pointer ${
                viewMode === id
                  ? 'bg-blue-600 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Playback Controls (for animation modes) */}
        {viewMode !== 'rsa_forces' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{playing ? '暫停' : '播放'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setPhase(Math.PI / 2); // Peak snapshot
              }}
              title="停在最大振幅峰值"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>峰值定格</span>
            </button>
            <label className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span>速度</span>
              <input
                type="range"
                min={0.3}
                max={2.4}
                step={0.1}
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="w-16 accent-blue-600"
              />
            </label>
            <label className="hidden md:inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span>振幅</span>
              <input
                type="range"
                min={0.4}
                max={1.6}
                step={0.1}
                value={ampScale}
                onChange={(e) => setAmpScale(Number(e.target.value))}
                className="w-16 accent-blue-600"
              />
            </label>
          </div>
        )}
      </div>

      {/* Mode Selector Strip (for Single Mode View) */}
      {viewMode === 'single' && (
        <div
          className={`flex items-center gap-1.5 border-b border-slate-100 bg-slate-50/70 px-4 py-2 dark:border-slate-800 dark:bg-slate-950/40 ${
            n > 12 ? 'overflow-x-auto flex-nowrap' : 'flex-wrap'
          }`}
        >
          {result.modes.map((m, idx) => {
            const active = idx === safeModeIdx;
            const dotColor = MODE_COLORS[idx % MODE_COLORS.length];
            return (
              <button
                key={m.modeNumber}
                type="button"
                onClick={() => onChangeActiveModeIndex(idx)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-mono transition-colors cursor-pointer ${
                  active
                    ? 'border-blue-500 bg-white font-bold text-slate-950 shadow-xs dark:border-sky-500 dark:bg-slate-800 dark:text-white'
                    : 'border-transparent text-slate-600 hover:bg-white/70 dark:text-slate-400 dark:hover:bg-slate-800/60'
                }`}
              >
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: dotColor }}
                />
                <span>Mode {m.modeNumber}</span>
                <span className="text-[11px] text-slate-400">T={m.periodSec.toFixed(3)}s</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Main SVG Stage */}
      <div className="w-full overflow-x-auto" style={{ backgroundColor: palette.bg }}>
        {viewMode === 'single' && mode && (
          <svg
            viewBox={`0 0 760 ${svgH}`}
            className="w-full min-w-[540px] h-auto select-none"
            role="img"
            aria-label={`第 ${mode.modeNumber} 階自然振形動畫`}
          >
            {/* Subtle elevation grid lines */}
            {result.stories.map((s, i) => (
              <g key={`grid-${i}`}>
                <line
                  x1={40}
                  y1={floorYs[i]}
                  x2={720}
                  y2={floorYs[i]}
                  stroke={palette.grid}
                  strokeWidth={1}
                  strokeDasharray="4 4"
                  opacity={showStoryLabel(i) ? 1 : 0.45}
                />
                {showStoryLabel(i) && (
                  <text
                    x={46}
                    y={floorYs[i] - 4}
                    fill={palette.textMuted}
                    fontSize={n > 12 ? 10 : 11}
                    fontFamily="ui-monospace, monospace"
                  >
                    {s.label} ({s.elevationM.toFixed(1)}m)
                  </text>
                )}
              </g>
            ))}

            {/* Ground Base Hatch */}
            <line
              x1={110}
              y1={groundY}
              x2={450}
              y2={groundY}
              stroke={palette.ground}
              strokeWidth={3}
            />
            {Array.from({ length: 17 }).map((_, k) => (
              <line
                key={`hatch-${k}`}
                x1={120 + k * 20}
                y1={groundY}
                x2={110 + k * 20}
                y2={groundY + 12}
                stroke={palette.ground}
                strokeWidth={1.5}
              />
            ))}

            {/* Left Center: Animated 2-Column Multi-Story Shear Frame (cx = 280) */}
            {(() => {
              const cx = 280;
              const bayHalf = 68;
              const maxSwingPx = 56 * ampScale;

              const offsets = normSinglePhi.map((v) => v * maxSwingPx * sinVal);
              const peakOffsets = normSinglePhi.map((v) => v * maxSwingPx);

              return (
                <g>
                  {/* Undeformed ghost columns & slabs */}
                  {result.stories.map((_, i) => {
                    const yBot = i === 0 ? groundY : floorYs[i - 1];
                    const yTop = floorYs[i];
                    return (
                      <g key={`ghost-${i}`} opacity={0.45}>
                        <line
                          x1={cx - bayHalf}
                          y1={yBot}
                          x2={cx - bayHalf}
                          y2={yTop}
                          stroke={palette.ghost}
                          strokeWidth={1.5}
                          strokeDasharray="4 3"
                        />
                        <line
                          x1={cx + bayHalf}
                          y1={yBot}
                          x2={cx + bayHalf}
                          y2={yTop}
                          stroke={palette.ghost}
                          strokeWidth={1.5}
                          strokeDasharray="4 3"
                        />
                      </g>
                    );
                  })}

                  {/* Deformed S-curve double-curvature columns */}
                  {result.stories.map((s, i) => {
                    const yBot = i === 0 ? groundY : floorYs[i - 1];
                    const yTop = floorYs[i];
                    const dxBot = i === 0 ? 0 : offsets[i - 1];
                    const dxTop = offsets[i];
                    const leftPath = buildShearColumnPath(
                      cx - bayHalf + dxBot,
                      yBot,
                      cx - bayHalf + dxTop,
                      yTop
                    );
                    const rightPath = buildShearColumnPath(
                      cx + bayHalf + dxBot,
                      yBot,
                      cx + bayHalf + dxTop,
                      yTop
                    );
                    return (
                      <g key={`col-${i}`}>
                        <path
                          d={leftPath}
                          fill="none"
                          stroke={palette.accent}
                          strokeWidth={n > 24 ? 2.2 : 3.5}
                          strokeLinecap="round"
                        />
                        <path
                          d={rightPath}
                          fill="none"
                          stroke={palette.accent}
                          strokeWidth={n > 24 ? 2.2 : 3.5}
                          strokeLinecap="round"
                        />
                        {/* Story stiffness annotation k_i */}
                        {showColumnKText && (
                          <text
                            x={cx + (dxBot + dxTop) / 2}
                            y={(yBot + yTop) / 2 + 4}
                            textAnchor="middle"
                            fill={palette.textMuted}
                            fontSize={10}
                            fontFamily="ui-monospace, monospace"
                          >
                            k{i + 1}={(s.stiffnessKNm * fScale).toFixed(0)}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Rigid Diaphragm Mass Slabs */}
                  {result.stories.map((s, i) => {
                    const y = floorYs[i];
                    const dx = offsets[i];
                    const slabW = bayHalf * 2 + 24;
                    return (
                      <g key={`slab-${i}`}>
                        <rect
                          x={cx - slabW / 2 + dx}
                          y={y - slabH / 2}
                          width={slabW}
                          height={slabH}
                          rx={Math.min(3, slabH / 2)}
                          fill={palette.slabFill}
                          stroke={palette.accent}
                          strokeWidth={n > 24 ? 1.3 : 2}
                        />
                        {showSlabMassText && (
                          <text
                            x={cx + dx}
                            y={y + 3}
                            textAnchor="middle"
                            fill={palette.textPrimary}
                            fontSize={slabH < 12.5 ? 8.5 : 10}
                            fontWeight={700}
                            fontFamily="ui-monospace, monospace"
                          >
                            m{i + 1}={s.massTon.toFixed(1)}t
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Right Side: Pure Mode Shape Envelope Stick Plot (cx = 575) */}
                  {(() => {
                    const stickX = 575;
                    const stickMaxPx = 68;
                    const envPointsPos = [
                      `${stickX},${groundY}`,
                      ...normSinglePhi.map(
                        (v, i) => `${(stickX + v * stickMaxPx).toFixed(1)},${floorYs[i].toFixed(1)}`
                      ),
                    ].join(' ');
                    const envPointsNeg = [
                      `${stickX},${groundY}`,
                      ...normSinglePhi.map(
                        (v, i) => `${(stickX - v * stickMaxPx).toFixed(1)},${floorYs[i].toFixed(1)}`
                      ),
                    ].join(' ');
                    const livePoints = [
                      `${stickX},${groundY}`,
                      ...normSinglePhi.map(
                        (v, i) =>
                          `${(stickX + v * stickMaxPx * sinVal).toFixed(1)},${floorYs[i].toFixed(1)}`
                      ),
                    ].join(' ');

                    return (
                      <g>
                        <text
                          x={stickX}
                          y={26}
                          textAnchor="middle"
                          fill={palette.textPrimary}
                          fontSize={12}
                          fontWeight={700}
                        >
                          第 {mode.modeNumber} 階振形向量 {'{'}φ_{mode.modeNumber}
                          {'}'}
                        </text>
                        <line
                          x1={stickX}
                          y1={groundY}
                          x2={stickX}
                          y2={topMargin - 8}
                          stroke={palette.ground}
                          strokeWidth={1.5}
                          strokeDasharray="3 3"
                        />
                        <polyline
                          points={envPointsPos}
                          fill="none"
                          stroke={palette.accent}
                          strokeWidth={1.4}
                          strokeDasharray="4 3"
                          opacity={0.45}
                        />
                        <polyline
                          points={envPointsNeg}
                          fill="none"
                          stroke={palette.accent}
                          strokeWidth={1.2}
                          strokeDasharray="4 3"
                          opacity={0.28}
                        />
                        <polyline
                          points={livePoints}
                          fill="none"
                          stroke={palette.accent}
                          strokeWidth={3}
                          strokeLinejoin="round"
                        />
                        {normSinglePhi.map((v, i) => {
                          const px = stickX + v * stickMaxPx * sinVal;
                          const py = floorYs[i];
                          const peakX = stickX + (v >= 0 ? 1 : -1) * Math.max(24, Math.abs(v) * stickMaxPx + 10);
                          return (
                            <g key={`stick-dot-${i}`}>
                              <circle
                                cx={px}
                                cy={py}
                                r={n > 24 ? 3 : 4.5}
                                fill={palette.slabFill}
                                stroke={palette.accent}
                                strokeWidth={n > 24 ? 1.8 : 2.5}
                              />
                              {showStoryLabel(i) && (
                                <text
                                  x={peakX}
                                  y={py + 3.5}
                                  textAnchor={v >= 0 ? 'start' : 'end'}
                                  fill={palette.textPrimary}
                                  fontSize={n > 12 ? 10 : 11}
                                  fontWeight={600}
                                  fontFamily="ui-monospace, monospace"
                                >
                                  {mode.phi[i].toFixed(3)}
                                </text>
                              )}
                            </g>
                          );
                        })}
                        {/* Footer modal telemetry inside canvas */}
                        <text
                          x={stickX}
                          y={groundY + 26}
                          textAnchor="middle"
                          fill={palette.textMuted}
                          fontSize={11}
                          fontFamily="ui-monospace, monospace"
                        >
                          ω={mode.omega.toFixed(2)} rad/s · T={mode.periodSec.toFixed(3)} s · Γ=
                          {mode.participationFactor.toFixed(3)} · M*eff=
                          {mode.effectiveMassPct.toFixed(1)}%
                        </text>
                      </g>
                    );
                  })()}

                  {/* Suppress unused warning by keeping peakOffsets available for future tooltip */}
                  {peakOffsets.length < 0 && null}
                </g>
              );
            })()}
          </svg>
        )}

        {/* Mode Gallery: Side-by-Side Synchronized Multi-Mode Shapes */}
        {viewMode === 'gallery' && (
          <svg
            viewBox={`0 0 760 ${svgH}`}
            className="w-full min-w-[540px] h-auto select-none"
            role="img"
            aria-label="前四階自然振形並排對照動畫"
          >
            {(() => {
              const showModes = result.modes.slice(0, Math.min(4, result.modes.length));
              const colW = 720 / Math.max(1, showModes.length);
              const w1 = Math.max(0.1, showModes[0]?.omega ?? 1);

              return showModes.map((m, idx) => {
                const cx = 20 + colW * idx + colW / 2;
                const color = MODE_COLORS[idx % MODE_COLORS.length];
                const maxAbs = Math.max(...m.phi.map((v) => Math.abs(v)), 1e-9);
                const normPhi = m.phi.map((v) => v / maxAbs);
                // Cap visual frequency multiplier at 2.6x so higher modes stay smooth
                const freqMult = Math.min(2.6, m.omega / w1);
                const sVal = Math.sin(phase * freqMult);
                const maxPx = Math.min(54, colW * 0.3) * ampScale;

                const livePts = [
                  `${cx},${groundY}`,
                  ...normPhi.map(
                    (v, i) => `${(cx + v * maxPx * sVal).toFixed(1)},${floorYs[i].toFixed(1)}`
                  ),
                ].join(' ');
                const envPts = [
                  `${cx},${groundY}`,
                  ...normPhi.map(
                    (v, i) => `${(cx + v * maxPx).toFixed(1)},${floorYs[i].toFixed(1)}`
                  ),
                ].join(' ');

                return (
                  <g
                    key={`gal-${m.modeNumber}`}
                    onClick={() => {
                      onChangeActiveModeIndex(idx);
                      setViewMode('single');
                    }}
                    className="cursor-pointer"
                  >
                    <text
                      x={cx}
                      y={24}
                      textAnchor="middle"
                      fill={color}
                      fontSize={12}
                      fontWeight={700}
                    >
                      第 {m.modeNumber} 振態 (Mode {m.modeNumber})
                    </text>
                    <text
                      x={cx}
                      y={40}
                      textAnchor="middle"
                      fill={palette.textMuted}
                      fontSize={10.5}
                      fontFamily="ui-monospace, monospace"
                    >
                      T={m.periodSec.toFixed(3)}s · {m.effectiveMassPct.toFixed(1)}%
                    </text>

                    {/* Base axis */}
                    <line
                      x1={cx - 40}
                      y1={groundY}
                      x2={cx + 40}
                      y2={groundY}
                      stroke={palette.ground}
                      strokeWidth={2.5}
                    />
                    <line
                      x1={cx}
                      y1={groundY}
                      x2={cx}
                      y2={topMargin + 8}
                      stroke={palette.grid}
                      strokeWidth={1.5}
                      strokeDasharray="3 3"
                    />

                    {/* Peak envelope & animated mode stick */}
                    <polyline
                      points={envPts}
                      fill="none"
                      stroke={color}
                      strokeWidth={1.3}
                      strokeDasharray="4 3"
                      opacity={0.4}
                    />
                    <polyline
                      points={livePts}
                      fill="none"
                      stroke={color}
                      strokeWidth={3}
                      strokeLinejoin="round"
                    />

                    {normPhi.map((v, i) => (
                      <circle
                        key={`gd-${i}`}
                        cx={cx + v * maxPx * sVal}
                        cy={floorYs[i]}
                        r={n > 24 ? 2.6 : 4}
                        fill={palette.slabFill}
                        stroke={color}
                        strokeWidth={n > 24 ? 1.6 : 2.2}
                      />
                    ))}

                    <text
                      x={cx}
                      y={groundY + 24}
                      textAnchor="middle"
                      fill={palette.textMuted}
                      fontSize={10.5}
                      fontFamily="ui-monospace, monospace"
                    >
                      f={m.freqHz.toFixed(2)} Hz · Γ={m.participationFactor.toFixed(2)}
                    </text>
                  </g>
                );
              });
            })()}
          </svg>
        )}

        {/* RSA Lateral Forces & Story Shear Comparison Diagram */}
        {viewMode === 'rsa_forces' && (
          <svg
            viewBox={`0 0 760 ${svgH}`}
            className="w-full min-w-[540px] h-auto select-none"
            role="img"
            aria-label="台灣耐震反應譜層剪力與樓層水平力分布圖"
          >
            {(() => {
              const maxForce = Math.max(
                ...result.stories.map((s) =>
                  Math.max(s.forceCqcKN, s.forceSrssKN, s.forceStaticKN)
                ),
                1
              );
              const maxShear = Math.max(
                ...result.stories.map((s) =>
                  Math.max(s.scaledShearCqcKN, s.scaledShearSrssKN, s.shearStaticKN)
                ),
                1
              );
              const maxDrift = Math.max(
                0.0055,
                ...result.stories.map((s) => Math.max(s.driftCheckCqc, s.driftCheckSrss))
              );

              const frameX = 150;
              const shearX0 = 335;
              const shearMaxW = 165;
              const driftX0 = 565;
              const driftMaxW = 155;

              const useCqc = combinationMethod === 'CQC';
              const scaleFactor = useCqc
                ? result.spectrum.scaleFactorCqc
                : result.spectrum.scaleFactorSrss;

              return (
                <g>
                  {/* Section Titles */}
                  <text
                    x={frameX}
                    y={24}
                    textAnchor="middle"
                    fill={palette.textPrimary}
                    fontSize={12}
                    fontWeight={700}
                  >
                    等效側向地震力 ({combinationMethod})
                  </text>
                  <text
                    x={shearX0 + shearMaxW / 2}
                    y={24}
                    textAnchor="middle"
                    fill={palette.textPrimary}
                    fontSize={12}
                    fontWeight={700}
                  >
                    設計層剪力 V ({fUnit}) · 動力 vs 靜力
                  </text>
                  <text
                    x={driftX0 + driftMaxW / 2}
                    y={24}
                    textAnchor="middle"
                    fill={palette.textPrimary}
                    fontSize={12}
                    fontWeight={700}
                  >
                    層間變位角 (‰) · 限值 5.0‰
                  </text>

                  {/* Ground lines */}
                  <line x1={90} y1={groundY} x2={210} y2={groundY} stroke={palette.ground} strokeWidth={2.5} />
                  <line x1={shearX0} y1={groundY} x2={shearX0} y2={topMargin - 6} stroke={palette.ground} strokeWidth={1.5} />
                  <line x1={driftX0} y1={groundY} x2={driftX0} y2={topMargin - 6} stroke={palette.ground} strokeWidth={1.5} />

                  {/* 5‰ Drift Limit Vertical Line */}
                  {(() => {
                    const limX = driftX0 + (0.005 / maxDrift) * driftMaxW;
                    return (
                      <g>
                        <line
                          x1={limX}
                          y1={groundY}
                          x2={limX}
                          y2={topMargin - 6}
                          stroke="#e11d48"
                          strokeWidth={1.5}
                          strokeDasharray="4 3"
                        />
                        <text
                          x={limX}
                          y={topMargin - 10}
                          textAnchor="middle"
                          fill="#e11d48"
                          fontSize={10}
                          fontFamily="ui-monospace, monospace"
                        >
                          5.0‰
                        </text>
                      </g>
                    );
                  })()}

                  {result.stories.map((s, i) => {
                    const yTop = floorYs[i];
                    const yBot = i === 0 ? groundY : floorYs[i - 1];
                    const yMid = (yTop + yBot) / 2;
                    const storyHpx = Math.max(4, yBot - yTop);
                    const rsaSlabH = Math.max(3, Math.min(8, storyHpx * 0.4));
                    const barPadOuter = storyHpx >= 14 ? 3 : 1;
                    const barPadInner = storyHpx >= 18 ? 6 : Math.max(1.5, storyHpx * 0.2);

                    const dynForce = (useCqc ? s.forceCqcKN : s.forceSrssKN) * scaleFactor;
                    const arrowLen = Math.max(18, (dynForce / (maxForce * scaleFactor)) * 78);

                    const dynShear = useCqc ? s.scaledShearCqcKN : s.scaledShearSrssKN;
                    const dynShearW = (dynShear / maxShear) * shearMaxW;
                    const staticShearW = (s.shearStaticKN / maxShear) * shearMaxW;

                    const driftVal = useCqc ? s.driftCheckCqc : s.driftCheckSrss;
                    const driftW = (driftVal / maxDrift) * driftMaxW;
                    const driftOk = driftVal <= 0.005;

                    const showRsaText = showStoryLabel(i);

                    return (
                      <g key={`rsa-row-${i}`}>
                        {/* Frame stick */}
                        <line x1={frameX - 28} y1={yBot} x2={frameX - 28} y2={yTop} stroke={palette.slabStroke} strokeWidth={n > 24 ? 1.8 : 2.5} />
                        <line x1={frameX + 28} y1={yBot} x2={frameX + 28} y2={yTop} stroke={palette.slabStroke} strokeWidth={n > 24 ? 1.8 : 2.5} />
                        <rect
                          x={frameX - 36}
                          y={yTop - rsaSlabH / 2}
                          width={72}
                          height={rsaSlabH}
                          rx={Math.min(2, rsaSlabH / 2)}
                          fill={palette.slabFill}
                          stroke={palette.slabStroke}
                          strokeWidth={n > 24 ? 1 : 1.5}
                        />
                        {showRsaText && (
                          <text
                            x={frameX + 42}
                            y={yTop + 3.5}
                            fill={palette.textMuted}
                            fontSize={n > 12 ? 9.5 : 10}
                            fontFamily="ui-monospace, monospace"
                          >
                            {s.label}
                          </text>
                        )}

                        {/* Horizontal Earthquake Force Arrow pushing from left */}
                        <line
                          x1={frameX - 40 - arrowLen}
                          y1={yTop}
                          x2={frameX - 42}
                          y2={yTop}
                          stroke="#2563eb"
                          strokeWidth={n > 24 ? 1.8 : 2.5}
                        />
                        <polygon
                          points={`${frameX - 38},${yTop} ${frameX - 45},${yTop - 3.5} ${frameX - 45},${yTop + 3.5}`}
                          fill="#2563eb"
                        />
                        {showRsaText && (
                          <text
                            x={frameX - 44 - arrowLen}
                            y={yTop + 3.5}
                            textAnchor="end"
                            fill="#2563eb"
                            fontSize={n > 12 ? 9.5 : 10}
                            fontWeight={700}
                            fontFamily="ui-monospace, monospace"
                          >
                            {(dynForce * fScale).toFixed(0)}
                          </text>
                        )}

                        {/* Story Shear Bar: Static (ghost outline) vs Dynamic RSA (solid) */}
                        <rect
                          x={shearX0}
                          y={yTop + barPadOuter}
                          width={Math.max(2, staticShearW)}
                          height={Math.max(3, storyHpx - barPadOuter * 2)}
                          fill="none"
                          stroke="#f59e0b"
                          strokeWidth={n > 24 ? 1.2 : 1.8}
                          strokeDasharray="4 2"
                        />
                        <rect
                          x={shearX0}
                          y={yTop + barPadInner}
                          width={Math.max(2, dynShearW)}
                          height={Math.max(3, storyHpx - barPadInner * 2)}
                          fill="#2563eb"
                          opacity={0.78}
                          rx={1.5}
                        />
                        {showRsaText && (
                          <text
                            x={shearX0 + Math.max(dynShearW, staticShearW) + 5}
                            y={yMid + 3.5}
                            fill={palette.textPrimary}
                            fontSize={n > 12 ? 9.5 : 10}
                            fontFamily="ui-monospace, monospace"
                          >
                            {(dynShear * fScale).toFixed(0)}
                          </text>
                        )}

                        {/* Inter-story Drift Bar */}
                        <rect
                          x={driftX0}
                          y={yTop + barPadInner}
                          width={Math.max(2, driftW)}
                          height={Math.max(3, storyHpx - barPadInner * 2)}
                          fill={driftOk ? '#10b981' : '#e11d48'}
                          opacity={0.82}
                          rx={1.5}
                        />
                        {showRsaText && (
                          <text
                            x={driftX0 + driftW + 5}
                            y={yMid + 3.5}
                            fill={driftOk ? '#059669' : '#e11d48'}
                            fontSize={n > 12 ? 9.5 : 10}
                            fontWeight={700}
                            fontFamily="ui-monospace, monospace"
                          >
                            {(driftVal * 1000).toFixed(2)}‰
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Legend at bottom */}
                  <g fontSize={10.5} fontFamily="sans-serif">
                    <rect x={335} y={groundY + 18} width={12} height={8} fill="#2563eb" opacity={0.8} rx={1} />
                    <text x={352} y={groundY + 26} fill={palette.textMuted}>
                      標定後 {combinationMethod} 動力層剪力
                    </text>
                    <rect
                      x={495}
                      y={groundY + 18}
                      width={12}
                      height={8}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth={1.8}
                      strokeDasharray="3 2"
                    />
                    <text x={512} y={groundY + 26} fill={palette.textMuted}>
                      01 模組靜力法 V_d
                    </text>
                  </g>
                </g>
              );
            })()}
          </svg>
        )}
      </div>
    </div>
  );
};
