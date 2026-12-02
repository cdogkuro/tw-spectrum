import React, { useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { calculateSaWithDamping } from '../engine/spectrumEngine';
import type { SpectrumDisplayMode, SpectrumResult } from '../types/spectrum';

interface SpectrumChartProps {
  result: SpectrumResult;
  compareResult?: { name: string; result: SpectrumResult } | null;
  displayMode: SpectrumDisplayMode;
  showBaseSpectrum: boolean;
  showIndividualFaults: boolean;
  showEnvelope: boolean;
  isDark: boolean;
  recordName?: string;
  compactForPrint?: boolean;
  externalSvgRef?: React.MutableRefObject<SVGSVGElement | null>;
  onClearCompare?: () => void;
}

const FAULT_PALETTE_LIGHT = ['#7C3AED', '#0D9488', '#E11D48', '#EA580C', '#4F46E5'];
const FAULT_PALETTE_DARK = ['#A78BFA', '#2DD4BF', '#FB7185', '#FB923C', '#818CF8'];

export const SpectrumChart: React.FC<SpectrumChartProps> = ({
  result,
  compareResult,
  displayMode,
  showBaseSpectrum,
  showIndividualFaults,
  showEnvelope,
  isDark,
  compactForPrint = false,
  externalSvgRef,
  onClearCompare,
}) => {
  const internalSvgRef = useRef<SVGSVGElement | null>(null);
  const [probePeriod, setProbePeriod] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const setSvgRef = (el: SVGSVGElement | null) => {
    internalSvgRef.current = el;
    if (externalSvgRef) {
      externalSvgRef.current = el;
    }
  };

  const width = 880;
  const height = 430;
  const pad = { top: 34, right: 28, bottom: 52, left: 66 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const tMax = useMemo(() => {
    const compareMax = compareResult ? compareResult.result.tMax : 0;
    return Math.max(result.tMax, compareMax);
  }, [result.tMax, compareResult]);

  const showAll = displayMode === 'all' || displayMode === 'both';
  const showDbe = showAll || displayMode === 'dbe';
  const showMce = showAll || displayMode === 'mce';
  const showModerate = showAll || displayMode === 'moderate';
  const isModerateOnly = displayMode === 'moderate';

  const yMax = useMemo(() => {
    const candidates: number[] = [];
    if (showDbe) {
      candidates.push(...result.saDValues);
      if (result.baseSaDValues) candidates.push(...result.baseSaDValues);
      if (compareResult) candidates.push(...compareResult.result.saDValues);
    }
    if (showMce) {
      candidates.push(...result.saMValues);
      if (result.baseSaMValues) candidates.push(...result.baseSaMValues);
      if (compareResult) candidates.push(...compareResult.result.saMValues);
    }
    if (showModerate) {
      candidates.push(...result.saDModerateValues);
      if (compareResult) candidates.push(...compareResult.result.saDModerateValues);
    }
    for (const fd of result.faultDetails) {
      if (showDbe) candidates.push(...fd.saDValues);
      if (showMce) candidates.push(...fd.saMValues);
    }
    if (isModerateOnly) {
      const maxVal = Math.max(0.15, ...candidates);
      const step = maxVal <= 0.25 ? 0.05 : maxVal <= 0.6 ? 0.1 : 0.2;
      return Math.ceil((maxVal * 1.15) / step) * step;
    }
    const maxVal = Math.max(0.5, ...candidates);
    const step = maxVal <= 1.2 ? 0.2 : maxVal <= 2.4 ? 0.4 : 0.5;
    return Math.ceil((maxVal * 1.12) / step) * step;
  }, [result, compareResult, showDbe, showMce, showModerate, isModerateOnly]);

  const xScale = (t: number) => pad.left + (Math.max(0, Math.min(tMax, t)) / tMax) * plotW;
  const yScale = (sa: number) => pad.top + plotH - (Math.max(0, sa) / yMax) * plotH;

  const buildPath = (ts: number[], ys: number[]) => {
    if (ts.length === 0) return '';
    return ts
      .map((t, idx) => `${idx === 0 ? 'M' : 'L'} ${xScale(t).toFixed(2)} ${yScale(ys[idx]).toFixed(2)}`)
      .join(' ');
  };

  const xTicks = useMemo(() => {
    const rawStep = tMax / 7;
    const step = rawStep <= 0.25 ? 0.25 : rawStep <= 0.5 ? 0.5 : rawStep <= 1 ? 1 : 1.5;
    const ticks: number[] = [];
    for (let t = 0; t <= tMax + 1e-6; t += step) {
      ticks.push(Number(t.toFixed(2)));
    }
    return ticks;
  }, [tMax]);

  const yTicks = useMemo(() => {
    const count = 5;
    const ticks: number[] = [];
    for (let i = 0; i <= count; i++) {
      ticks.push(Number(((yMax / count) * i).toFixed(3)));
    }
    return ticks;
  }, [yMax]);

  const updateProbeFromClientX = (clientX: number) => {
    const svg = internalSvgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(pad.left, Math.min(pad.left + plotW, relX));
    const t = ((clamped - pad.left) / plotW) * tMax;
    setProbePeriod(Math.round(t * 1000) / 1000);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (compactForPrint) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    updateProbeFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (compactForPrint) return;
    if (isDragging || e.pointerType === 'mouse') {
      updateProbeFromClientX(e.clientX);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isDragging) {
      setIsDragging(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handlePointerLeave = () => {
    if (!isDragging) {
      setProbePeriod(null);
    }
  };

  const activeT = probePeriod ?? result.usedPeriod;
  const isProbing = probePeriod !== null;
  const activeSaD = calculateSaWithDamping(
    activeT,
    result.Sds,
    result.Sd1,
    result.T0,
    result.bs,
    result.b1,
    result.isTaipei
  );
  const activeBaseSaD =
    result.nearFaultActive &&
    !result.isTaipei &&
    result.baseSds !== null &&
    result.baseSd1 !== null &&
    result.baseT0 !== null
      ? calculateSaWithDamping(
          activeT,
          result.baseSds,
          result.baseSd1,
          result.baseT0,
          result.bs,
          result.b1,
          false
        )
      : activeSaD;
  const activeSaDModerate = activeBaseSaD / result.moderateDivisor;
  const activeSaM = calculateSaWithDamping(
    activeT,
    result.Sms,
    result.Sm1,
    result.T0Mce,
    result.bs,
    result.b1,
    result.isTaipei
  );
  const compareSaD = compareResult
    ? calculateSaWithDamping(
        activeT,
        compareResult.result.Sds,
        compareResult.result.Sd1,
        compareResult.result.T0,
        compareResult.result.bs,
        compareResult.result.b1,
        compareResult.result.isTaipei
      )
    : null;
  const compareSaModerate = compareResult
    ? (compareResult.result.nearFaultActive &&
      !compareResult.result.isTaipei &&
      compareResult.result.baseSds !== null &&
      compareResult.result.baseSd1 !== null &&
      compareResult.result.baseT0 !== null
        ? calculateSaWithDamping(
            activeT,
            compareResult.result.baseSds,
            compareResult.result.baseSd1,
            compareResult.result.baseT0,
            compareResult.result.bs,
            compareResult.result.b1,
            false
          )
        : compareSaD!) / compareResult.result.moderateDivisor
    : null;

  const useDarkColors = isDark && !compactForPrint;
  const colors = useDarkColors
    ? {
        bg: '#111827',
        grid: '#1E293B',
        axis: '#64748B',
        text: '#CBD5E1',
        muted: '#94A3B8',
        dbe: '#38BDF8',
        dbeFill: 'rgba(56, 189, 248, 0.10)',
        mce: '#FBBF24',
        moderate: '#34D399',
        moderateFill: 'rgba(52, 211, 153, 0.12)',
        baseDbe: '#94A3B8',
        baseMce: '#78716C',
        compare: '#A78BFA',
        structMarker: '#F43F5E',
        probeMarker: '#22D3EE',
        corner: '#475569',
      }
    : {
        bg: '#FFFFFF',
        grid: '#E2E8F0',
        axis: '#64748B',
        text: '#334155',
        muted: '#64748B',
        dbe: '#2563EB',
        dbeFill: 'rgba(37, 99, 235, 0.08)',
        mce: '#D97706',
        moderate: '#059669',
        moderateFill: 'rgba(5, 150, 105, 0.09)',
        baseDbe: '#64748B',
        baseMce: '#A8A29E',
        compare: '#7C3AED',
        structMarker: '#DC2626',
        probeMarker: '#0891B2',
        corner: '#94A3B8',
      };

  const faultPalette = useDarkColors ? FAULT_PALETTE_DARK : FAULT_PALETTE_LIGHT;

  const dbePath = useMemo(() => buildPath(result.tValues, result.saDValues), [result, tMax, yMax]);
  const mcePath = useMemo(() => buildPath(result.tValues, result.saMValues), [result, tMax, yMax]);
  const moderatePath = useMemo(
    () => buildPath(result.tValues, result.saDModerateValues),
    [result, tMax, yMax]
  );
  const dbeAreaPath = useMemo(() => {
    if (!dbePath) return '';
    const lastT = result.tValues[result.tValues.length - 1];
    return `${dbePath} L ${xScale(lastT).toFixed(2)} ${yScale(0).toFixed(2)} L ${xScale(0).toFixed(2)} ${yScale(0).toFixed(2)} Z`;
  }, [dbePath, result.tValues, tMax, yMax]);
  const moderateAreaPath = useMemo(() => {
    if (!moderatePath) return '';
    const lastT = result.tValues[result.tValues.length - 1];
    return `${moderatePath} L ${xScale(lastT).toFixed(2)} ${yScale(0).toFixed(2)} L ${xScale(0).toFixed(2)} ${yScale(0).toFixed(2)} Z`;
  }, [moderatePath, result.tValues, tMax, yMax]);

  const svgLegendItems = useMemo(() => {
    const items: Array<{ label: string; color: string; dashed?: boolean }> = [];
    if (showMce && (!result.nearFaultActive || showEnvelope)) {
      items.push({
        label: result.nearFaultActive ? '包絡最大考量譜 SaM (MCE)' : '最大考量地震譜 SaM (MCE)',
        color: colors.mce,
      });
    }
    if (showDbe && (!result.nearFaultActive || showEnvelope)) {
      items.push({
        label: result.nearFaultActive ? '包絡設計譜 SaD (DBE)' : '設計地震譜 SaD (DBE)',
        color: colors.dbe,
      });
    }
    if (showModerate) {
      items.push({
        label: `中小度地震譜 SaD* (/${result.moderateDivisor})`,
        color: colors.moderate,
      });
    }
    items.push({
      label: `結構週期 T = ${result.usedPeriod.toFixed(3)}s`,
      color: colors.structMarker,
      dashed: true,
    });
    return items;
  }, [
    showMce,
    showDbe,
    showModerate,
    result.nearFaultActive,
    showEnvelope,
    result.moderateDivisor,
    result.usedPeriod,
    colors.mce,
    colors.dbe,
    colors.moderate,
    colors.structMarker,
  ]);

  const cornerLines = isModerateOnly
    ? [
        { label: `0.2T0* (${result.tsModerate.toFixed(2)}s)`, t: result.tsModerate },
        { label: `T0* (${result.T0ModerateDamped.toFixed(2)}s)`, t: result.T0ModerateDamped },
        { label: `2.5T0* (${result.tlModerate.toFixed(2)}s)`, t: result.tlModerate },
      ]
    : [
        { label: `0.2T0 (${result.tsD.toFixed(2)}s)`, t: result.tsD },
        { label: `T0 (${result.T0Damped.toFixed(2)}s)`, t: result.T0Damped },
        { label: `2.5T0 (${result.tlD.toFixed(2)}s)`, t: result.tlD },
      ];

  const legendBoxW = 210;
  const legendBoxH = 14 + svgLegendItems.length * 18;
  const legendBoxX = pad.left + plotW - legendBoxW - 6;
  const legendBoxY = pad.top + 8;

  return (
    <section
      className={`rounded-xl border border-slate-200 bg-white ${
        compactForPrint ? '' : 'dark:border-slate-800 dark:bg-slate-900'
      }`}
    >
      {/* Header & Live Crosshair HUD */}
      {!compactForPrint && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              設計、最大考量與中小度地震反應譜
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {isProbing
                ? '手指滑動量測中 · 放開即回到結構週期 T_struct'
                : `紅線為結構基本週期 T = ${result.usedPeriod.toFixed(3)}s · 滑動圖表可量測任意週期`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs tabular-nums">
            <span className="text-slate-600 dark:text-slate-300">
              T = <strong className="text-slate-950 dark:text-white">{activeT.toFixed(3)}</strong> s
            </span>
            {showMce && (
              <span className="text-amber-700 dark:text-amber-400">
                SaM = <strong>{activeSaM.toFixed(4)}</strong> g
              </span>
            )}
            {showDbe && (
              <span className="text-blue-700 dark:text-sky-400">
                SaD = <strong>{activeSaD.toFixed(4)}</strong> g
              </span>
            )}
            {showModerate && (
              <span className="text-emerald-700 dark:text-emerald-400">
                SaD* = <strong>{activeSaDModerate.toFixed(4)}</strong> g
              </span>
            )}
            {compareResult && (isModerateOnly ? compareSaModerate !== null : compareSaD !== null) && (
              <span className="text-violet-700 dark:text-violet-400">
                對照 {isModerateOnly ? 'SaD*' : 'SaD'} ={' '}
                <strong>{(isModerateOnly ? compareSaModerate! : compareSaD!).toFixed(4)}</strong> g
              </span>
            )}
          </div>
        </div>
      )}

      {/* Interactive SVG Canvas */}
      <div className="relative px-3 pt-3 pb-2 sm:px-5">
        <svg
          ref={setSvgRef}
          viewBox={`0 0 ${width} ${height}`}
          className={`h-auto w-full select-none ${
            compactForPrint ? '' : 'touch-none cursor-crosshair'
          }`}
          role="img"
          aria-label="台灣建築物耐震設計反應譜圖表"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerLeave}
        >
          {/* Horizontal grid lines & Y axis labels */}
          {yTicks.map((val) => {
            const y = yScale(val);
            return (
              <g key={`y-${val}`}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={pad.left + plotW}
                  y2={y}
                  stroke={colors.grid}
                  strokeWidth={1}
                />
                <text
                  x={pad.left - 10}
                  y={y + 4}
                  textAnchor="end"
                  fill={colors.muted}
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {yMax <= 0.35 ? val.toFixed(3) : val.toFixed(2)}
                </text>
              </g>
            );
          })}

          {/* Vertical grid lines & X axis labels */}
          {xTicks.map((t) => {
            const x = xScale(t);
            return (
              <g key={`x-${t}`}>
                <line
                  x1={x}
                  y1={pad.top}
                  x2={x}
                  y2={pad.top + plotH}
                  stroke={colors.grid}
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={pad.top + plotH + 20}
                  textAnchor="middle"
                  fill={colors.muted}
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {t.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Corner Period Reference Lines */}
          {cornerLines
            .filter((item) => item.t > 0 && item.t <= tMax)
            .map((item) => {
              const x = xScale(item.t);
              return (
                <g key={item.label}>
                  <line
                    x1={x}
                    y1={pad.top}
                    x2={x}
                    y2={pad.top + plotH}
                    stroke={colors.corner}
                    strokeWidth={1}
                    strokeDasharray="3 4"
                    opacity={0.75}
                  />
                  <text
                    x={x}
                    y={pad.top - 10}
                    textAnchor="middle"
                    fill={colors.muted}
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {item.label}
                  </text>
                </g>
              );
            })}

          {/* Axes */}
          <line
            x1={pad.left}
            y1={pad.top}
            x2={pad.left}
            y2={pad.top + plotH}
            stroke={colors.axis}
            strokeWidth={1.5}
          />
          <line
            x1={pad.left}
            y1={pad.top + plotH}
            x2={pad.left + plotW}
            y2={pad.top + plotH}
            stroke={colors.axis}
            strokeWidth={1.5}
          />

          {/* Axis Titles */}
          <text
            x={pad.left + plotW / 2}
            y={height - 10}
            textAnchor="middle"
            fill={colors.text}
            fontSize="12"
            fontWeight="600"
          >
            結構週期 T (sec)
          </text>
          <text
            x={18}
            y={pad.top + plotH / 2}
            textAnchor="middle"
            fill={colors.text}
            fontSize="12"
            fontWeight="600"
            transform={`rotate(-90 18 ${pad.top + plotH / 2})`}
          >
            譜加速度係數 Sa (g)
          </text>

          {/* Subtle Area Fill */}
          {showDbe && (!result.nearFaultActive || showEnvelope) && dbeAreaPath && (
            <path d={dbeAreaPath} fill={colors.dbeFill} />
          )}
          {isModerateOnly && moderateAreaPath && (
            <path d={moderateAreaPath} fill={colors.moderateFill} />
          )}

          {/* Base spectrum curves when near-fault active */}
          {result.nearFaultActive && showBaseSpectrum && result.baseSaDValues && showDbe && (
            <path
              d={buildPath(result.tValues, result.baseSaDValues)}
              fill="none"
              stroke={colors.baseDbe}
              strokeWidth={1.6}
              strokeDasharray="6 4"
            />
          )}
          {result.nearFaultActive && showBaseSpectrum && result.baseSaMValues && showMce && (
            <path
              d={buildPath(result.tValues, result.baseSaMValues)}
              fill="none"
              stroke={colors.baseMce}
              strokeWidth={1.6}
              strokeDasharray="6 4"
            />
          )}

          {/* Individual near-fault curves */}
          {result.nearFaultActive &&
            showIndividualFaults &&
            result.faultDetails.map((fd, idx) => {
              const stroke = faultPalette[idx % faultPalette.length];
              return (
                <g key={fd.name}>
                  {showDbe && (
                    <path
                      d={buildPath(result.tValues, fd.saDValues)}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                      opacity={0.85}
                    />
                  )}
                  {showMce && (
                    <path
                      d={buildPath(result.tValues, fd.saMValues)}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={1.5}
                      strokeDasharray="2 3"
                      opacity={0.7}
                    />
                  )}
                </g>
              );
            })}

          {/* Compare saved record overlay */}
          {compareResult && showDbe && (
            <path
              d={buildPath(compareResult.result.tValues, compareResult.result.saDValues)}
              fill="none"
              stroke={colors.compare}
              strokeWidth={2}
              strokeDasharray="7 4"
            />
          )}
          {compareResult && isModerateOnly && (
            <path
              d={buildPath(compareResult.result.tValues, compareResult.result.saDModerateValues)}
              fill="none"
              stroke={colors.compare}
              strokeWidth={2}
              strokeDasharray="7 4"
            />
          )}

          {/* Primary MCE Curve */}
          {showMce && (!result.nearFaultActive || showEnvelope) && (
            <path
              d={mcePath}
              fill="none"
              stroke={colors.mce}
              strokeWidth={2.5}
              strokeLinejoin="round"
            />
          )}

          {/* Primary DBE Curve */}
          {showDbe && (!result.nearFaultActive || showEnvelope) && (
            <path
              d={dbePath}
              fill="none"
              stroke={colors.dbe}
              strokeWidth={2.75}
              strokeLinejoin="round"
            />
          )}

          {/* Primary Moderate Earthquake Curve (Section 2.10.1, excludes near-fault amplification) */}
          {showModerate && (
            <path
              d={moderatePath}
              fill="none"
              stroke={colors.moderate}
              strokeWidth={2.35}
              strokeLinejoin="round"
            />
          )}

          {/* Fixed Structural Period Marker T_struct */}
          <line
            x1={xScale(result.usedPeriod)}
            y1={pad.top}
            x2={xScale(result.usedPeriod)}
            y2={pad.top + plotH}
            stroke={colors.structMarker}
            strokeWidth={1.6}
            strokeDasharray="5 3"
          />
          {showMce && (
            <circle
              cx={xScale(result.usedPeriod)}
              cy={yScale(result.saMStruct)}
              r={5}
              fill={colors.mce}
              stroke={colors.bg}
              strokeWidth={2}
            />
          )}
          {showDbe && (
            <circle
              cx={xScale(result.usedPeriod)}
              cy={yScale(result.saDStruct)}
              r={5.5}
              fill={colors.structMarker}
              stroke={colors.bg}
              strokeWidth={2}
            />
          )}
          {showModerate && (
            <circle
              cx={xScale(result.usedPeriod)}
              cy={yScale(result.saDModerateStruct)}
              r={4.75}
              fill={colors.moderate}
              stroke={colors.bg}
              strokeWidth={2}
            />
          )}

          {/* Compact Inline SVG Legend (ensures PNG / Print / Word exports are self-labeled) */}
          <g>
            <rect
              x={legendBoxX}
              y={legendBoxY}
              width={legendBoxW}
              height={legendBoxH}
              rx={6}
              fill={colors.bg}
              fillOpacity={0.92}
              stroke={colors.grid}
              strokeWidth={1}
            />
            {svgLegendItems.map((item, idx) => {
              const rowY = legendBoxY + 15 + idx * 18;
              return (
                <g key={item.label}>
                  <line
                    x1={legendBoxX + 10}
                    y1={rowY}
                    x2={legendBoxX + 28}
                    y2={rowY}
                    stroke={item.color}
                    strokeWidth={item.dashed ? 1.8 : 2.5}
                    strokeDasharray={item.dashed ? '4 2.5' : undefined}
                  />
                  <text
                    x={legendBoxX + 35}
                    y={rowY + 3.5}
                    fill={colors.text}
                    fontSize="10.5"
                    fontFamily="sans-serif"
                  >
                    {item.label}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Interactive Probe Crosshair when dragging/hovering */}
          {isProbing && (
            <>
              <line
                x1={xScale(activeT)}
                y1={pad.top}
                x2={xScale(activeT)}
                y2={pad.top + plotH}
                stroke={colors.probeMarker}
                strokeWidth={1.4}
              />
              {showMce && (
                <circle
                  cx={xScale(activeT)}
                  cy={yScale(activeSaM)}
                  r={4.2}
                  fill={colors.mce}
                  stroke={colors.bg}
                  strokeWidth={2}
                />
              )}
              {showDbe && (
                <circle
                  cx={xScale(activeT)}
                  cy={yScale(activeSaD)}
                  r={4.5}
                  fill={colors.dbe}
                  stroke={colors.bg}
                  strokeWidth={2}
                />
              )}
              {showModerate && (
                <circle
                  cx={xScale(activeT)}
                  cy={yScale(activeSaDModerate)}
                  r={4.2}
                  fill={colors.moderate}
                  stroke={colors.bg}
                  strokeWidth={2}
                />
              )}
            </>
          )}
        </svg>
      </div>

      {/* Legend & Export Footer */}
      {!compactForPrint && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 text-xs dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-slate-600 dark:text-slate-300">
            {showMce && (
              <span className="inline-flex items-center gap-2">
                <span className="h-0.5 w-4 bg-amber-600 dark:bg-amber-400" />
                {result.nearFaultActive ? '包絡最大考量譜 SaM (MCE)' : '最大考量地震譜 SaM (MCE)'}
              </span>
            )}
            {showDbe && (
              <span className="inline-flex items-center gap-2">
                <span className="h-0.5 w-4 bg-blue-600 dark:bg-sky-400" />
                {result.nearFaultActive ? '包絡設計譜 SaD (DBE)' : '設計地震譜 SaD (DBE)'}
              </span>
            )}
            {showModerate && (
              <span className="inline-flex items-center gap-2">
                <span className="h-0.5 w-4 bg-emerald-600 dark:bg-emerald-400" />
                中小度地震譜 SaD*（SaD{result.nearFaultActive ? ',base' : ''} / {result.moderateDivisor}
                {result.nearFaultActive ? '，不計近斷層' : ''}）
              </span>
            )}
            <span className="inline-flex items-center gap-2">
              <span className="h-0 w-4 border-t-2 border-dashed border-rose-600 dark:border-rose-400" />
              結構週期 T = {result.usedPeriod.toFixed(3)}s
            </span>
            {compareResult && (
              <span className="inline-flex items-center gap-2 text-violet-700 dark:text-violet-400">
                <span className="h-0 w-4 border-t-2 border-dashed border-violet-500" />
                對照：{compareResult.name}
                {onClearCompare && (
                  <button
                    type="button"
                    onClick={onClearCompare}
                    className="ml-1 inline-flex items-center gap-0.5 text-slate-500 underline hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    <RotateCcw className="h-3 w-3" />
                    取消
                  </button>
                )}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
