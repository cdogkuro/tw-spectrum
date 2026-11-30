import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Columns4,
  Download,
  FileSpreadsheet,
  Layers,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { downloadChartPng, exportVerticalDistributionCsv } from '../storage/spectrumStorage';
import type { SpectrumResult, StoryInput } from '../types/spectrum';

interface StoryForceDistributionCardProps {
  result: SpectrumResult;
  isDark: boolean;
  recordName: string;
  compactForPrint?: boolean;
  externalSvgRef?: React.MutableRefObject<SVGSVGElement | null>;
  onStoryCountChange?: (nextCount: number) => void;
  onCustomStoriesChange?: (stories: StoryInput[], totalHeight: number, totalWeight: number) => void;
  onResetUniformStories?: () => void;
}

const formatCompact = (val: number, decimals = 1): string => {
  if (!Number.isFinite(val)) return '0';
  if (Math.abs(val) >= 100000) return `${(val / 1000).toFixed(1)}k`;
  return val.toFixed(decimals);
};

interface ClearableStoryInputProps {
  value: number;
  min: number;
  max: number;
  ariaLabel: string;
  className: string;
  onValueChange: (next: number) => void;
}

const ClearableStoryInput: React.FC<ClearableStoryInputProps> = ({
  value,
  min,
  max,
  ariaLabel,
  className,
  onValueChange,
}) => {
  const [text, setText] = useState<string>(() => String(value));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setText(String(value));
    }
  }, [value, isFocused]);

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={text}
      onFocus={() => setIsFocused(true)}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw !== '' && !/^\d*\.?\d*$/.test(raw)) return;
        setText(raw);
        if (raw === '' || raw === '.') return;
        const parsed = parseFloat(raw);
        if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
          onValueChange(parsed);
        }
      }}
      onBlur={() => {
        setIsFocused(false);
        const parsed = parseFloat(text);
        if (text.trim() === '' || !Number.isFinite(parsed) || parsed <= 0) {
          setText(String(value));
        } else {
          const clamped = Math.max(min, Math.min(max, parsed));
          setText(String(clamped));
          if (clamped !== value) {
            onValueChange(clamped);
          }
        }
      }}
      className={className}
    />
  );
};

export const StoryForceDistributionCard: React.FC<StoryForceDistributionCardProps> = ({
  result,
  isDark,
  recordName,
  compactForPrint = false,
  externalSvgRef,
  onStoryCountChange,
  onCustomStoriesChange,
  onResetUniformStories,
}) => {
  const internalSvgRef = useRef<SVGSVGElement | null>(null);
  const [hoveredLevel, setHoveredLevel] = useState<number | null>(null); // 0 = base GL, 1..n = floor
  const [chartViewMode, setChartViewMode] = useState<'panels' | 'overlay'>('panels');
  const [showTable, setShowTable] = useState(true);
  const [showEditor, setShowEditor] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const setSvgRef = (el: SVGSVGElement | null) => {
    internalSvgRef.current = el;
    if (externalSvgRef) {
      externalSvgRef.current = el;
    }
  };

  const vd = result.verticalDistribution;
  const storiesAsc = vd.stories; // level 1 .. n
  const storiesDesc = useMemo(() => [...storiesAsc].reverse(), [storiesAsc]);
  const effectiveViewMode = compactForPrint ? 'panels' : chartViewMode;

  const width = 980;
  const height = 460;
  const padTop = 56;
  const padBottom = 52;
  const plotH = height - padTop - padBottom;

  // 4 synchronized elevation column horizontal spans
  const floorLabelRight = 50;
  const weightX0 = 58;
  const weightW = 148; // 58 .. 206

  const forceAxisLeft = 240;
  const buildingFrameX = 432;
  const buildingFrameW = 36; // 432 .. 468
  const maxArrowLen = buildingFrameX - 8 - forceAxisLeft; // 184 px

  const shearX0 = 524;
  const shearW = 194; // 524 .. 718

  const momentX0 = 758;
  const momentW = 198; // 758 .. 956

  // Overlay chart horizontal bounds
  const overlayLeft = 96;
  const overlayRight = 934;
  const overlayW = overlayRight - overlayLeft;

  const maxElev = Math.max(0.1, vd.totalHeight);
  const maxWeight = Math.max(0.01, ...storiesAsc.map((s) => s.weight));
  const maxForce = Math.max(0.01, ...storiesAsc.map((s) => s.totalForce));
  const maxShear = Math.max(0.01, vd.baseShear);
  const maxMoment = Math.max(
    0.01,
    vd.baseOverturningMomentUnreduced,
    vd.baseOverturningMoment
  );

  const yElev = (h: number) =>
    padTop + plotH - (Math.max(0, Math.min(maxElev, h)) / maxElev) * plotH;
  const weightScale = (w: number) => (Math.max(0, w) / maxWeight) * (weightW - 18);
  const forceScale = (f: number) => (Math.max(0, f) / maxForce) * (maxArrowLen - 38);
  const shearScale = (v: number) => (Math.max(0, v) / maxShear) * (shearW - 14);
  const momentScale = (m: number) => (Math.max(0, m) / maxMoment) * (momentW - 14);
  const overlayX = (ratio: number) =>
    overlayLeft + Math.max(0, Math.min(1, ratio)) * overlayW;

  const useDarkColors = isDark && !compactForPrint;
  const colors = useDarkColors
    ? {
        bg: '#0B1120',
        panelBg: '#0F172A',
        grid: '#263449',
        gridSubtle: '#1E293B',
        axis: '#94A3B8',
        text: '#F1F5F9',
        muted: '#CBD5E1',
        subMuted: '#94A3B8',
        frameFill: '#1E293B',
        frameStroke: '#64748B',
        frameSlab: '#94A3B8',
        weight: '#C084FC',
        weightFill: 'rgba(192, 132, 252, 0.22)',
        weightBar: 'rgba(192, 132, 252, 0.34)',
        force: '#38BDF8',
        forceFill: 'rgba(56, 189, 248, 0.18)',
        ft: '#FCD34D',
        shear: '#FB7185',
        shearFill: 'rgba(251, 113, 133, 0.22)',
        moment: '#34D399',
        momentFill: 'rgba(52, 211, 153, 0.22)',
        momentRaw: '#CBD5E1',
        highlight: 'rgba(56, 189, 248, 0.16)',
        highlightStroke: 'rgba(56, 189, 248, 0.50)',
        ground: '#94A3B8',
        legendBg: 'rgba(15, 23, 42, 0.92)',
        legendBorder: '#334155',
      }
    : {
        bg: '#FFFFFF',
        panelBg: '#F8FAFC',
        grid: '#E2E8F0',
        gridSubtle: '#F1F5F9',
        axis: '#475569',
        text: '#0F172A',
        muted: '#475569',
        subMuted: '#64748B',
        frameFill: '#F1F5F9',
        frameStroke: '#64748B',
        frameSlab: '#94A3B8',
        weight: '#7C3AED',
        weightFill: 'rgba(124, 58, 237, 0.11)',
        weightBar: 'rgba(124, 58, 237, 0.20)',
        force: '#2563EB',
        forceFill: 'rgba(37, 99, 235, 0.12)',
        ft: '#D97706',
        shear: '#E11D48',
        shearFill: 'rgba(225, 29, 72, 0.12)',
        moment: '#059669',
        momentFill: 'rgba(5, 150, 105, 0.12)',
        momentRaw: '#64748B',
        highlight: 'rgba(37, 99, 235, 0.08)',
        highlightStroke: 'rgba(37, 99, 235, 0.35)',
        ground: '#475569',
        legendBg: 'rgba(255, 255, 255, 0.94)',
        legendBorder: '#CBD5E1',
      };

  // Panel 1: Story Weight distribution curve & area (Wx)
  const { weightLinePath, weightAreaPath } = useMemo(() => {
    if (storiesAsc.length === 0) return { weightLinePath: '', weightAreaPath: '' };
    const pts: Array<[number, number]> = [];
    for (let i = storiesAsc.length - 1; i >= 0; i--) {
      const s = storiesAsc[i];
      pts.push([weightX0 + weightScale(s.weight), yElev(s.elevation)]);
    }
    const line = pts
      .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`)
      .join(' ');
    const topY = pts[0][1];
    const botY = pts[pts.length - 1][1];
    const area = `${line} L ${weightX0.toFixed(2)} ${botY.toFixed(2)} L ${weightX0.toFixed(2)} ${topY.toFixed(2)} Z`;
    return { weightLinePath: line, weightAreaPath: area };
  }, [storiesAsc, maxElev, maxWeight]);

  // Panel 2: Horizontal Seismic Force distribution curve & area (Fx + Ft)
  const { forceCurvePath, forceAreaPath } = useMemo(() => {
    if (storiesAsc.length === 0) return { forceCurvePath: '', forceAreaPath: '' };
    const tipX = buildingFrameX - 4;
    const pts: Array<[number, number]> = [];
    for (let i = storiesAsc.length - 1; i >= 0; i--) {
      const s = storiesAsc[i];
      const len = Math.max(12, forceScale(s.totalForce));
      pts.push([tipX - len, yElev(s.elevation)]);
    }
    pts.push([tipX, yElev(0)]);
    const line = pts
      .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`)
      .join(' ');
    const area = `${line} L ${tipX.toFixed(2)} ${yElev(maxElev).toFixed(2)} Z`;
    return { forceCurvePath: line, forceAreaPath: area };
  }, [storiesAsc, maxElev, maxForce]);

  // Panel 3: Build stepped story shear diagram path (from roof down to base GL)
  const { shearLinePath, shearAreaPath } = useMemo(() => {
    if (storiesAsc.length === 0) return { shearLinePath: '', shearAreaPath: '' };
    const pts: Array<[number, number]> = [];
    for (let i = storiesAsc.length - 1; i >= 0; i--) {
      const s = storiesAsc[i];
      const topY = yElev(s.elevation);
      const botY = yElev(i === 0 ? 0 : storiesAsc[i - 1].elevation);
      const x = shearX0 + shearScale(s.storyShear);
      if (i === storiesAsc.length - 1) {
        pts.push([shearX0, topY]);
      }
      pts.push([x, topY]);
      pts.push([x, botY]);
    }
    const line = pts
      .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`)
      .join(' ');
    const area = `${line} L ${shearX0.toFixed(2)} ${yElev(0).toFixed(2)} Z`;
    return { shearLinePath: line, shearAreaPath: area };
  }, [storiesAsc, maxElev, maxShear]);

  // Panel 4: Build overturning moment paths (reduced design Mx and optional unreduced dashed curve)
  const { momentLinePath, momentAreaPath, momentRawPath } = useMemo(() => {
    if (storiesAsc.length === 0) {
      return { momentLinePath: '', momentAreaPath: '', momentRawPath: '' };
    }
    const reducedPts: Array<[number, number]> = [];
    const rawPts: Array<[number, number]> = [];
    for (let i = storiesAsc.length - 1; i >= 0; i--) {
      const s = storiesAsc[i];
      const y = yElev(s.elevation);
      reducedPts.push([momentX0 + momentScale(s.overturningMoment), y]);
      rawPts.push([momentX0 + momentScale(s.overturningMomentUnreduced), y]);
    }
    reducedPts.push([momentX0 + momentScale(vd.baseOverturningMoment), yElev(0)]);
    rawPts.push([momentX0 + momentScale(vd.baseOverturningMomentUnreduced), yElev(0)]);

    const toPath = (pts: Array<[number, number]>) =>
      pts
        .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`)
        .join(' ');

    const line = toPath(reducedPts);
    const area = `${line} L ${momentX0.toFixed(2)} ${yElev(0).toFixed(2)} L ${momentX0.toFixed(2)} ${yElev(maxElev).toFixed(2)} Z`;
    return { momentLinePath: line, momentAreaPath: area, momentRawPath: toPath(rawPts) };
  }, [storiesAsc, vd.baseOverturningMoment, vd.baseOverturningMomentUnreduced, maxElev, maxMoment]);

  // Normalized 0–100% Overlay Curves (Weight, Seismic Force, Story Shear, Overturning Moment)
  const overlayPaths = useMemo(() => {
    if (storiesAsc.length === 0) {
      return { weight: '', force: '', forceArea: '', shear: '', moment: '' };
    }
    const toPath = (pts: Array<[number, number]>) =>
      pts
        .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`)
        .join(' ');

    const wPts: Array<[number, number]> = [];
    const fPts: Array<[number, number]> = [];
    const sPts: Array<[number, number]> = [];
    const mPts: Array<[number, number]> = [];

    for (let i = storiesAsc.length - 1; i >= 0; i--) {
      const s = storiesAsc[i];
      const y = yElev(s.elevation);
      const botY = yElev(i === 0 ? 0 : storiesAsc[i - 1].elevation);
      wPts.push([overlayX(s.weight / maxWeight), y]);
      fPts.push([overlayX(s.totalForce / maxForce), y]);
      const sx = overlayX(s.storyShear / maxShear);
      if (i === storiesAsc.length - 1) sPts.push([overlayX(0), y]);
      sPts.push([sx, y]);
      sPts.push([sx, botY]);
      mPts.push([overlayX(s.overturningMoment / Math.max(0.01, vd.baseOverturningMoment)), y]);
    }
    fPts.push([overlayX(0), yElev(0)]);
    mPts.push([overlayX(1), yElev(0)]);

    const forceLine = toPath(fPts);
    const forceArea = `${forceLine} L ${overlayLeft.toFixed(2)} ${yElev(maxElev).toFixed(2)} Z`;

    return {
      weight: toPath(wPts),
      force: forceLine,
      forceArea,
      shear: toPath(sPts),
      moment: toPath(mPts),
    };
  }, [storiesAsc, maxElev, maxWeight, maxForce, maxShear, vd.baseOverturningMoment]);

  // Determine label stride when building is tall (> 14 floors)
  const labelStride = vd.storyCount <= 14 ? 1 : vd.storyCount <= 28 ? 2 : vd.storyCount <= 48 ? 4 : 5;
  const shouldLabelFloor = (level: number) =>
    level === vd.storyCount ||
    level === 1 ||
    level === hoveredLevel ||
    level % labelStride === 0;

  const activeRow =
    hoveredLevel !== null && hoveredLevel > 0
      ? storiesAsc.find((s) => s.level === hoveredLevel) ?? null
      : null;

  const handleExportPng = async () => {
    if (!internalSvgRef.current) return;
    const ok = await downloadChartPng(
      internalSvgRef.current,
      `${recordName || result.locationLabel}_樓層地震力分佈圖`,
      colors.bg
    );
    setExportMessage(ok ? '已下載分佈圖 PNG' : 'PNG 匯出失敗');
    setTimeout(() => setExportMessage(null), 2400);
  };

  const handleExportCsv = () => {
    exportVerticalDistributionCsv(recordName || result.locationLabel, result);
    setExportMessage('已匯出樓層分配 CSV');
    setTimeout(() => setExportMessage(null), 2400);
  };

  const handleUpdateCustomRow = (levelIdx: number, field: 'storyHeight' | 'weight', value: number) => {
    if (!onCustomStoriesChange) return;
    const next: StoryInput[] = storiesAsc.map((s) => ({
      storyHeight: Number(s.storyHeight.toFixed(3)),
      weight: Number(s.weight.toFixed(2)),
    }));
    next[levelIdx] = {
      ...next[levelIdx],
      [field]: Math.max(field === 'storyHeight' ? 0.1 : 0.01, value),
    };
    const totalH = Number(next.reduce((acc, item) => acc + item.storyHeight, 0).toFixed(2));
    const totalW = Number(next.reduce((acc, item) => acc + item.weight, 0).toFixed(2));
    onCustomStoriesChange(next, totalH, totalW);
  };

  const baseY = yElev(0);

  return (
    <section
      className={`rounded-xl border border-slate-200 bg-white ${
        compactForPrint ? '' : 'dark:border-slate-800 dark:bg-slate-900'
      }`}
    >
      {/* Header */}
      {!compactForPrint && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              樓層地震力分佈圖、基底剪力與傾倒力矩（規範 2.11 & 2.15 節）
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {vd.ftFormulaNote} ·{' '}
              {vd.isCustomStories ? '自訂各層高與層重' : `均勻分配（平均層高 ${(vd.totalHeight / vd.storyCount).toFixed(2)} m）`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* View Mode Toggle: 4-Panel Elevation vs Normalized Overlay Curve */}
            <div
              role="group"
              aria-label="分佈圖顯示模式"
              className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <button
                type="button"
                onClick={() => setChartViewMode('panels')}
                className={`inline-flex min-h-[30px] items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                  chartViewMode === 'panels'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-sky-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Columns4 className="h-3.5 w-3.5" />
                <span>四欄立面圖</span>
              </button>
              <button
                type="button"
                onClick={() => setChartViewMode('overlay')}
                className={`inline-flex min-h-[30px] items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                  chartViewMode === 'overlay'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-sky-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>疊合曲線</span>
              </button>
            </div>

            {onStoryCountChange && (
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950">
                <span className="text-slate-500 dark:text-slate-400">樓層數 n</span>
                <button
                  type="button"
                  onClick={() => onStoryCountChange(Math.max(1, vd.storyCount - 1))}
                  aria-label="減少樓層數"
                  className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <span className="min-w-[2.2rem] text-center font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                  {vd.storyCount}F
                </span>
                <button
                  type="button"
                  onClick={() => onStoryCountChange(Math.min(80, vd.storyCount + 1))}
                  aria-label="增加樓層數"
                  className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            )}

            {onCustomStoriesChange && (
              <button
                type="button"
                onClick={() => setShowEditor((prev) => !prev)}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  showEditor || vd.isCustomStories
                    ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>自訂各層</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 4 Engineering Summary KPIs */}
      {!compactForPrint && (
        <div className="grid grid-cols-2 gap-3 border-b border-slate-200 px-5 py-3.5 xl:grid-cols-4 dark:border-slate-800">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              基底剪力 V_base（= Vd）
            </div>
            <div className="mt-1 flex items-baseline gap-1 font-mono text-lg font-bold tabular-nums text-rose-700 dark:text-rose-400">
              <span>{vd.baseShear.toFixed(2)}</span>
              <span className="text-xs font-normal text-slate-400">tf</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              C = {vd.baseShearCoeff.toFixed(4)}（{(vd.baseShearCoeff * 100).toFixed(2)}% W）
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              頂層集中橫力 Ft（公式 2-17）
            </div>
            <div className="mt-1 flex items-baseline gap-1 font-mono text-lg font-bold tabular-nums text-amber-700 dark:text-amber-400">
              <span>{vd.ft.toFixed(2)}</span>
              <span className="text-xs font-normal text-slate-400">tf</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {vd.ftApplied
                ? `佔 Vd 之 ${((vd.ft / Math.max(1e-9, vd.baseShear)) * 100).toFixed(1)}%${vd.ftCapped ? '（已達 25% 上限）' : ''}`
                : 'T ≤ 0.7s（不外加）'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              基底傾倒力矩 M0（公式 2-21）
            </div>
            <div className="mt-1 flex items-baseline gap-1 font-mono text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              <span>{vd.baseOverturningMoment.toFixed(1)}</span>
              <span className="text-xs font-normal text-slate-400">tf·m</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              折減因子 τ = {vd.baseTau.toFixed(2)}
              {vd.baseTau < 1 ? ` · 未折減 ${vd.baseOverturningMomentUnreduced.toFixed(0)}` : ''}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              合力作用高度 Heff（M0,raw / Vd）
            </div>
            <div className="mt-1 flex items-baseline gap-1 font-mono text-lg font-bold tabular-nums text-blue-700 dark:text-sky-400">
              <span>{vd.effectiveForceHeight.toFixed(2)}</span>
              <span className="text-xs font-normal text-slate-400">m</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {(vd.effectiveForceHeightRatio * 100).toFixed(1)}% hn（hn = {vd.totalHeight.toFixed(1)}m）
            </div>
          </div>
        </div>
      )}

      {/* Interactive Hover Readout Bar */}
      {!compactForPrint && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-5 py-2 font-mono text-xs tabular-nums text-slate-600 dark:border-slate-800/80 dark:bg-slate-950/60 dark:text-slate-200">
          {activeRow ? (
            <>
              <span className="font-sans font-semibold text-slate-900 dark:text-white">
                {activeRow.floorLabel}（{activeRow.storyLabel} 層頂 · h = {activeRow.elevation.toFixed(2)} m）
              </span>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
                <span className="text-violet-700 dark:text-purple-300">
                  層重 Wx = <strong>{activeRow.weight.toFixed(1)}</strong> tf
                </span>
                <span className="text-blue-700 dark:text-sky-300">
                  地震力 = <strong>{activeRow.totalForce.toFixed(2)}</strong> tf
                  {activeRow.ft > 0 ? ` (Fx ${activeRow.fx.toFixed(2)} + Ft ${activeRow.ft.toFixed(2)})` : ''}
                </span>
                <span className="text-rose-700 dark:text-rose-300">
                  層剪力 V({activeRow.storyLabel}) = <strong>{activeRow.storyShear.toFixed(2)}</strong> tf
                </span>
                <span className="text-emerald-700 dark:text-emerald-300">
                  傾倒力矩 M = <strong>{activeRow.overturningMoment.toFixed(1)}</strong> tf·m (τ={activeRow.tau.toFixed(2)})
                </span>
              </div>
            </>
          ) : (
            <>
              <span className="font-sans font-semibold text-slate-900 dark:text-white">
                1F 基底（GL · h = 0.00 m）— 滑鼠移至各樓層可即時檢視 Wx / Fx / Vx / Mx
              </span>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
                <span className="text-violet-700 dark:text-purple-300">
                  總重 W = <strong>{vd.totalWeight.toFixed(1)}</strong> tf
                </span>
                <span className="text-rose-700 dark:text-rose-300">
                  基底剪力 V_base = <strong>{vd.baseShear.toFixed(2)}</strong> tf
                </span>
                <span className="text-emerald-700 dark:text-emerald-300">
                  基底傾倒力矩 M0 = <strong>{vd.baseOverturningMoment.toFixed(1)}</strong> tf·m
                </span>
              </div>
            </>
          )}
        </div>
      )}

      {/* Synchronized SVG Visualization (4-Panel Elevation or Normalized Overlay Curves) */}
      <div className="relative px-3 pt-3 pb-2 sm:px-5">
        <div
          className={`overflow-hidden rounded-lg border ${
            useDarkColors ? 'border-slate-800 bg-[#0B1120]' : 'border-slate-200/80 bg-white'
          }`}
        >
          <svg
            ref={setSvgRef}
            viewBox={`0 0 ${width} ${height}`}
            className="h-auto w-full select-none"
            role="img"
            aria-label="建築物各樓層重量、地震力分佈曲線、層剪力與傾倒力矩視覺化圖表"
            onMouseLeave={() => setHoveredLevel(null)}
          >
            {/* Solid canvas background for crisp dark-mode contrast and PNG export */}
            <rect x={0} y={0} width={width} height={height} fill={colors.bg} />

            {/* Arrowhead Markers */}
            <defs>
              <marker
                id="arrow-fx"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto"
              >
                <path d="M 0 1.2 L 9.5 5 L 0 8.8 z" fill={colors.force} />
              </marker>
            </defs>

            {effectiveViewMode === 'panels' ? (
              <>
                {/* Subtle panel backdrop cards for stronger visual grouping in dark & light modes */}
                <rect
                  x={weightX0}
                  y={padTop}
                  width={weightW}
                  height={plotH}
                  fill={colors.panelBg}
                  rx={3}
                />
                <rect
                  x={shearX0}
                  y={padTop}
                  width={shearW}
                  height={plotH}
                  fill={colors.panelBg}
                  rx={3}
                />
                <rect
                  x={momentX0}
                  y={padTop}
                  width={momentW}
                  height={plotH}
                  fill={colors.panelBg}
                  rx={3}
                />

                {/* Column Titles */}
                <text
                  x={weightX0 + weightW / 2}
                  y={22}
                  textAnchor="middle"
                  fill={colors.text}
                  fontSize="12"
                  fontWeight="700"
                >
                  樓層重量 Wx (tf)
                </text>
                <text
                  x={(forceAxisLeft + buildingFrameX + buildingFrameW) / 2}
                  y={22}
                  textAnchor="middle"
                  fill={colors.text}
                  fontSize="12"
                  fontWeight="700"
                >
                  樓層地震力分佈曲線 Fx + Ft (tf)
                </text>
                <text
                  x={shearX0 + shearW / 2}
                  y={22}
                  textAnchor="middle"
                  fill={colors.text}
                  fontSize="12"
                  fontWeight="700"
                >
                  樓層剪力圖 Vx (tf)
                </text>
                <text
                  x={momentX0 + momentW / 2}
                  y={22}
                  textAnchor="middle"
                  fill={colors.text}
                  fontSize="12"
                  fontWeight="700"
                >
                  傾倒力矩圖 Mx (tf·m)
                </text>

                {/* Sub-legends under titles */}
                <text
                  x={weightX0 + weightW / 2}
                  y={38}
                  textAnchor="middle"
                  fill={colors.weight}
                  fontSize="10"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  ΣW = {vd.totalWeight.toFixed(1)} tf
                </text>
                <text
                  x={(forceAxisLeft + buildingFrameX + buildingFrameW) / 2}
                  y={38}
                  textAnchor="middle"
                  fill={colors.muted}
                  fontSize="10"
                >
                  藍：分配力曲線 Fx{vd.ft > 0 ? ' · 黃：頂層集中力 Ft' : ' · (Ft = 0)'}
                </text>
                <text
                  x={shearX0 + shearW / 2}
                  y={38}
                  textAnchor="middle"
                  fill={colors.shear}
                  fontSize="10"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  V_base = {vd.baseShear.toFixed(2)} tf
                </text>
                <text
                  x={momentX0 + momentW / 2}
                  y={38}
                  textAnchor="middle"
                  fill={colors.moment}
                  fontSize="10"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  M0 = {vd.baseOverturningMoment.toFixed(1)} tf·m (τ={vd.baseTau.toFixed(2)})
                </text>

                {/* Vertical 50% & 100% Gridlines for Weight, Shear, and Moment Panels */}
                {[
                  { x0: weightX0, scale: weightScale(maxWeight) },
                  { x0: shearX0, scale: shearScale(maxShear) },
                  { x0: momentX0, scale: momentScale(maxMoment) },
                ].map((panel, pIdx) => (
                  <g key={`vgrid-${pIdx}`}>
                    <line
                      x1={panel.x0 + panel.scale * 0.5}
                      y1={padTop}
                      x2={panel.x0 + panel.scale * 0.5}
                      y2={baseY}
                      stroke={colors.grid}
                      strokeWidth={0.9}
                      strokeDasharray="3 3"
                    />
                    <line
                      x1={panel.x0 + panel.scale}
                      y1={padTop}
                      x2={panel.x0 + panel.scale}
                      y2={baseY}
                      stroke={colors.grid}
                      strokeWidth={0.9}
                      strokeDasharray="3 3"
                    />
                  </g>
                ))}

                {/* Horizontal Floor Guide Lines across all 4 panels */}
                {storiesAsc.map((s) => {
                  const y = yElev(s.elevation);
                  const isHovered = hoveredLevel === s.level;
                  return (
                    <g key={`guide-${s.level}`}>
                      {isHovered && (
                        <rect
                          x={weightX0 - 4}
                          y={y - 9}
                          width={momentX0 + momentW - weightX0 + 8}
                          height={18}
                          fill={colors.highlight}
                          stroke={colors.highlightStroke}
                          strokeWidth={0.9}
                          rx={3}
                        />
                      )}
                      <line
                        x1={weightX0}
                        y1={y}
                        x2={momentX0 + momentW}
                        y2={y}
                        stroke={colors.grid}
                        strokeWidth={isHovered ? 1.2 : 0.8}
                        strokeDasharray={isHovered ? undefined : '2 3'}
                      />
                      {shouldLabelFloor(s.level) && (
                        <text
                          x={floorLabelRight}
                          y={y + 3.5}
                          textAnchor="end"
                          fill={isHovered ? colors.force : colors.muted}
                          fontSize="10.5"
                          fontWeight={isHovered || s.level === vd.storyCount ? '700' : '600'}
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {s.floorLabel}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Ground Level Base Line (GL = 0.0m) */}
                <line
                  x1={weightX0}
                  y1={baseY}
                  x2={momentX0 + momentW}
                  y2={baseY}
                  stroke={colors.ground}
                  strokeWidth={1.8}
                />
                <text
                  x={floorLabelRight}
                  y={baseY + 4}
                  textAnchor="end"
                  fill={colors.text}
                  fontSize="10.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  GL
                </text>
                {/* Base ground hatching under building frame */}
                {Array.from({ length: 6 }).map((_, i) => {
                  const hx = buildingFrameX - 4 + i * 8;
                  return (
                    <line
                      key={`hatch-${i}`}
                      x1={hx}
                      y1={baseY}
                      x2={hx - 6}
                      y2={baseY + 8}
                      stroke={colors.ground}
                      strokeWidth={1.2}
                    />
                  );
                })}

                {/* PANEL 1: Story Weight Distribution (Wx) */}
                <line
                  x1={weightX0}
                  y1={padTop}
                  x2={weightX0}
                  y2={baseY}
                  stroke={colors.axis}
                  strokeWidth={1.4}
                />
                {weightAreaPath && <path d={weightAreaPath} fill={colors.weightFill} />}
                {storiesAsc.map((s) => {
                  const y = yElev(s.elevation);
                  const wLen = Math.max(4, weightScale(s.weight));
                  const isHovered = hoveredLevel === s.level;
                  const barH = Math.max(3, Math.min(8, plotH / Math.max(6, vd.storyCount * 2.2)));
                  return (
                    <g key={`weight-${s.level}`}>
                      <rect
                        x={weightX0}
                        y={y - barH / 2}
                        width={wLen}
                        height={barH}
                        fill={colors.weightBar}
                        rx={1.5}
                      />
                      <circle
                        cx={weightX0 + wLen}
                        cy={y}
                        r={isHovered ? 4.4 : 2.6}
                        fill={colors.weight}
                        stroke={colors.bg}
                        strokeWidth={isHovered ? 1.8 : 1.1}
                      />
                      {(isHovered || (shouldLabelFloor(s.level) && vd.storyCount <= 16)) && (
                        <text
                          x={weightX0 + wLen + 5}
                          y={y + 3.2}
                          fill={colors.weight}
                          fontSize="9.5"
                          fontWeight={isHovered ? '700' : '600'}
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {formatCompact(s.weight, 0)}
                        </text>
                      )}
                    </g>
                  );
                })}
                {weightLinePath && (
                  <path
                    d={weightLinePath}
                    fill="none"
                    stroke={colors.weight}
                    strokeWidth={2}
                    strokeLinejoin="round"
                  />
                )}
                <text
                  x={weightX0}
                  y={baseY + 18}
                  textAnchor="middle"
                  fill={colors.muted}
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  0
                </text>
                <text
                  x={weightX0 + weightScale(maxWeight)}
                  y={baseY + 18}
                  textAnchor="middle"
                  fill={colors.weight}
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {formatCompact(maxWeight, 0)} tf
                </text>

                {/* PANEL 2: Building Elevation Frame + Seismic Force Distribution Curve & Arrows */}
                <rect
                  x={buildingFrameX}
                  y={padTop}
                  width={buildingFrameW}
                  height={plotH}
                  fill={colors.frameFill}
                  stroke={colors.frameStroke}
                  strokeWidth={1.4}
                />
                <line
                  x1={buildingFrameX + buildingFrameW / 2}
                  y1={padTop}
                  x2={buildingFrameX + buildingFrameW / 2}
                  y2={baseY}
                  stroke={colors.frameStroke}
                  strokeWidth={0.9}
                  opacity={0.7}
                />
                {storiesAsc.map((s) => {
                  const y = yElev(s.elevation);
                  return (
                    <line
                      key={`slab-${s.level}`}
                      x1={buildingFrameX}
                      y1={y}
                      x2={buildingFrameX + buildingFrameW}
                      y2={y}
                      stroke={colors.frameSlab}
                      strokeWidth={1.1}
                    />
                  );
                })}
                {/* Height dimension markers */}
                <text
                  x={buildingFrameX + buildingFrameW + 5}
                  y={padTop + 4}
                  fill={colors.muted}
                  fontSize="9.5"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {vd.totalHeight.toFixed(1)}m
                </text>
                <text
                  x={buildingFrameX + buildingFrameW + 5}
                  y={baseY + 3}
                  fill={colors.muted}
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  0.0m
                </text>

                {/* Shaded Seismic Force Distribution Area & Envelope Curve */}
                {forceAreaPath && <path d={forceAreaPath} fill={colors.forceFill} />}
                {forceCurvePath && (
                  <path
                    d={forceCurvePath}
                    fill="none"
                    stroke={colors.force}
                    strokeWidth={2.2}
                    strokeLinejoin="round"
                  />
                )}

                {/* Horizontal Seismic Force Arrows (Fx + Ft) + Data Nodes */}
                {storiesAsc.map((s) => {
                  const y = yElev(s.elevation);
                  const tipX = buildingFrameX - 4;
                  const totalLen = Math.max(12, forceScale(s.totalForce));
                  const fxLen = s.totalForce > 0 ? totalLen * (s.fx / s.totalForce) : totalLen;
                  const startX = tipX - totalLen;
                  const fxStartX = tipX - fxLen;
                  const isHovered = hoveredLevel === s.level;

                  return (
                    <g key={`arrow-${s.level}`}>
                      {s.ft > 0 && (
                        <line
                          x1={startX}
                          y1={y}
                          x2={fxStartX}
                          y2={y}
                          stroke={colors.ft}
                          strokeWidth={isHovered ? 4 : 3.2}
                          strokeLinecap="round"
                        />
                      )}
                      <line
                        x1={s.ft > 0 ? fxStartX : startX}
                        y1={y}
                        x2={tipX}
                        y2={y}
                        stroke={colors.force}
                        strokeWidth={isHovered ? 3 : 2}
                        markerEnd="url(#arrow-fx)"
                      />
                      <circle
                        cx={startX}
                        cy={y}
                        r={isHovered ? 4.4 : 2.7}
                        fill={s.ft > 0 ? colors.ft : colors.force}
                        stroke={colors.bg}
                        strokeWidth={isHovered ? 1.8 : 1.1}
                      />
                      {shouldLabelFloor(s.level) && (
                        <text
                          x={startX - 6}
                          y={y + 3.5}
                          textAnchor="end"
                          fill={s.ft > 0 ? colors.ft : colors.force}
                          fontSize="10"
                          fontWeight={s.level === vd.storyCount || isHovered ? '700' : '600'}
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {formatCompact(s.totalForce, 1)}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* PANEL 3: Stepped Story Shear Diagram Vx */}
                <line
                  x1={shearX0}
                  y1={padTop}
                  x2={shearX0}
                  y2={baseY}
                  stroke={colors.axis}
                  strokeWidth={1.4}
                />
                {shearAreaPath && <path d={shearAreaPath} fill={colors.shearFill} />}
                {shearLinePath && (
                  <path
                    d={shearLinePath}
                    fill="none"
                    stroke={colors.shear}
                    strokeWidth={2.3}
                    strokeLinejoin="miter"
                  />
                )}
                {storiesAsc.map((s) => {
                  const isHovered = hoveredLevel === s.level;
                  if (!isHovered && vd.storyCount > 24 && !shouldLabelFloor(s.level)) return null;
                  return (
                    <circle
                      key={`shear-pt-${s.level}`}
                      cx={shearX0 + shearScale(s.storyShear)}
                      cy={yElev(s.elevation)}
                      r={isHovered ? 4.5 : 2.3}
                      fill={colors.shear}
                      stroke={colors.bg}
                      strokeWidth={isHovered ? 1.8 : 1}
                    />
                  );
                })}
                {storiesAsc.length > 0 && (
                  <>
                    <text
                      x={shearX0 + shearScale(storiesAsc[storiesAsc.length - 1].storyShear) + 6}
                      y={padTop + 11}
                      fill={colors.shear}
                      fontSize="10"
                      fontWeight="700"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {formatCompact(storiesAsc[storiesAsc.length - 1].storyShear, 1)}
                    </text>
                    <circle
                      cx={shearX0 + shearScale(vd.baseShear)}
                      cy={baseY}
                      r={4.2}
                      fill={colors.shear}
                      stroke={colors.bg}
                      strokeWidth={1.7}
                    />
                    <text
                      x={shearX0 + Math.min(shearW - 36, Math.max(54, shearScale(vd.baseShear)))}
                      y={baseY + 18}
                      textAnchor="middle"
                      fill={colors.shear}
                      fontSize="10.5"
                      fontWeight="700"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      V_base = {vd.baseShear.toFixed(2)} tf
                    </text>
                  </>
                )}

                {/* PANEL 4: Overturning Moment Diagram Mx */}
                <line
                  x1={momentX0}
                  y1={padTop}
                  x2={momentX0}
                  y2={baseY}
                  stroke={colors.axis}
                  strokeWidth={1.4}
                />
                {momentAreaPath && <path d={momentAreaPath} fill={colors.momentFill} />}
                {vd.baseTau < 0.999 && momentRawPath && (
                  <path
                    d={momentRawPath}
                    fill="none"
                    stroke={colors.momentRaw}
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                  />
                )}
                {momentLinePath && (
                  <path
                    d={momentLinePath}
                    fill="none"
                    stroke={colors.moment}
                    strokeWidth={2.4}
                    strokeLinejoin="round"
                  />
                )}
                {storiesAsc.map((s) => {
                  const isHovered = hoveredLevel === s.level;
                  if (!isHovered && vd.storyCount > 24 && !shouldLabelFloor(s.level)) return null;
                  return (
                    <circle
                      key={`moment-pt-${s.level}`}
                      cx={momentX0 + momentScale(s.overturningMoment)}
                      cy={yElev(s.elevation)}
                      r={isHovered ? 4.5 : 2.3}
                      fill={colors.moment}
                      stroke={colors.bg}
                      strokeWidth={isHovered ? 1.8 : 1}
                    />
                  );
                })}
                <circle
                  cx={momentX0 + momentScale(vd.baseOverturningMoment)}
                  cy={baseY}
                  r={4.2}
                  fill={colors.moment}
                  stroke={colors.bg}
                  strokeWidth={1.7}
                />
                <text
                  x={momentX0 + Math.min(momentW - 38, Math.max(54, momentScale(vd.baseOverturningMoment)))}
                  y={baseY + 18}
                  textAnchor="middle"
                  fill={colors.moment}
                  fontSize="10.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  M0 = {vd.baseOverturningMoment.toFixed(1)} tf·m
                </text>

                {/* Bottom Axis Annotations */}
                <text
                  x={(forceAxisLeft + buildingFrameX + buildingFrameW) / 2}
                  y={height - 10}
                  textAnchor="middle"
                  fill={colors.muted}
                  fontSize="10.5"
                  fontWeight="600"
                >
                  ΣF = {vd.baseShear.toFixed(2)} tf（W = {vd.totalWeight.toFixed(1)} tf）
                </text>
                <text
                  x={shearX0}
                  y={baseY + 18}
                  textAnchor="middle"
                  fill={colors.muted}
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  0
                </text>
                <text
                  x={momentX0}
                  y={baseY + 18}
                  textAnchor="middle"
                  fill={colors.muted}
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  0
                </text>
                {vd.baseTau < 0.999 && (
                  <text
                    x={momentX0 + momentW}
                    y={height - 10}
                    textAnchor="end"
                    fill={colors.subMuted}
                    fontSize="9.5"
                  >
                    虛線：未折減力矩 (τ=1.0)
                  </text>
                )}

                {/* Interactive Transparent Hit Zones per Floor */}
                {!compactForPrint &&
                  storiesAsc.map((s, idx) => {
                    const yCurr = yElev(s.elevation);
                    const yAbove =
                      idx < storiesAsc.length - 1 ? yElev(storiesAsc[idx + 1].elevation) : padTop - 10;
                    const yBelow = idx > 0 ? yElev(storiesAsc[idx - 1].elevation) : baseY;
                    const top = (yCurr + yAbove) / 2;
                    const bot = (yCurr + yBelow) / 2;
                    return (
                      <rect
                        key={`hit-${s.level}`}
                        x={weightX0 - 40}
                        y={Math.min(top, bot)}
                        width={momentX0 + momentW - weightX0 + 48}
                        height={Math.max(4, Math.abs(bot - top))}
                        fill="transparent"
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredLevel(s.level)}
                        onClick={() => setHoveredLevel((prev) => (prev === s.level ? null : s.level))}
                      />
                    );
                  })}
              </>
            ) : (
              /* NORMALIZED MULTI-CURVE OVERLAY VIEW (Weight, Seismic Force, Shear, Moment) */
              <>
                <rect
                  x={overlayLeft}
                  y={padTop}
                  width={overlayW}
                  height={plotH}
                  fill={colors.panelBg}
                  rx={4}
                />

                {/* Title & Subtitle */}
                <text
                  x={overlayLeft}
                  y={22}
                  fill={colors.text}
                  fontSize="12.5"
                  fontWeight="700"
                >
                  各樓層重量、地震力、剪力與傾倒力矩正規化疊合曲線圖（0% – 100%）
                </text>
                <text
                  x={overlayLeft}
                  y={39}
                  fill={colors.muted}
                  fontSize="10"
                >
                  各曲線依其最大值正規化對照，直觀比較質量分佈（Wx）與地震力（Fx+Ft）、層剪力（Vx）、傾倒力矩（Mx）隨高程之變化趨勢
                </text>

                {/* Vertical Percentage Gridlines (0%, 25%, 50%, 75%, 100%) */}
                {[0, 0.25, 0.5, 0.75, 1].map((pct) => {
                  const gx = overlayX(pct);
                  return (
                    <g key={`ov-x-${pct}`}>
                      <line
                        x1={gx}
                        y1={padTop}
                        x2={gx}
                        y2={baseY}
                        stroke={pct === 0 ? colors.axis : colors.grid}
                        strokeWidth={pct === 0 ? 1.5 : 1}
                        strokeDasharray={pct === 0 ? undefined : '3 3'}
                      />
                      <text
                        x={gx}
                        y={baseY + 18}
                        textAnchor="middle"
                        fill={colors.muted}
                        fontSize="10"
                        fontWeight="600"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {Math.round(pct * 100)}%
                      </text>
                    </g>
                  );
                })}

                {/* Horizontal Floor Guides + Floor & Elevation Labels */}
                {storiesAsc.map((s) => {
                  const y = yElev(s.elevation);
                  const isHovered = hoveredLevel === s.level;
                  return (
                    <g key={`ov-y-${s.level}`}>
                      {isHovered && (
                        <rect
                          x={overlayLeft}
                          y={y - 9}
                          width={overlayW}
                          height={18}
                          fill={colors.highlight}
                          stroke={colors.highlightStroke}
                          strokeWidth={0.9}
                          rx={2}
                        />
                      )}
                      <line
                        x1={overlayLeft}
                        y1={y}
                        x2={overlayRight}
                        y2={y}
                        stroke={colors.grid}
                        strokeWidth={isHovered ? 1.2 : 0.8}
                        strokeDasharray={isHovered ? undefined : '2 3'}
                      />
                      {shouldLabelFloor(s.level) && (
                        <text
                          x={overlayLeft - 10}
                          y={y + 3.5}
                          textAnchor="end"
                          fill={isHovered ? colors.force : colors.muted}
                          fontSize="10.5"
                          fontWeight={isHovered || s.level === vd.storyCount ? '700' : '600'}
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {s.floorLabel} ({s.elevation.toFixed(1)}m)
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Ground Base Line */}
                <line
                  x1={overlayLeft}
                  y1={baseY}
                  x2={overlayRight}
                  y2={baseY}
                  stroke={colors.ground}
                  strokeWidth={1.8}
                />
                <text
                  x={overlayLeft - 10}
                  y={baseY + 4}
                  textAnchor="end"
                  fill={colors.text}
                  fontSize="10.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  GL (0.0m)
                </text>

                {/* Area Fill under Seismic Force Distribution Curve */}
                {overlayPaths.forceArea && (
                  <path d={overlayPaths.forceArea} fill={colors.forceFill} />
                )}

                {/* 4 High-Contrast Curves */}
                {overlayPaths.weight && (
                  <path
                    d={overlayPaths.weight}
                    fill="none"
                    stroke={colors.weight}
                    strokeWidth={2.2}
                    strokeDasharray="6 3"
                    strokeLinejoin="round"
                  />
                )}
                {overlayPaths.shear && (
                  <path
                    d={overlayPaths.shear}
                    fill="none"
                    stroke={colors.shear}
                    strokeWidth={2.4}
                    strokeLinejoin="miter"
                  />
                )}
                {overlayPaths.moment && (
                  <path
                    d={overlayPaths.moment}
                    fill="none"
                    stroke={colors.moment}
                    strokeWidth={2.4}
                    strokeLinejoin="round"
                  />
                )}
                {overlayPaths.force && (
                  <path
                    d={overlayPaths.force}
                    fill="none"
                    stroke={colors.force}
                    strokeWidth={2.8}
                    strokeLinejoin="round"
                  />
                )}

                {/* Data Nodes along each curve */}
                {storiesAsc.map((s) => {
                  const y = yElev(s.elevation);
                  const isHovered = hoveredLevel === s.level;
                  if (!isHovered && vd.storyCount > 24 && !shouldLabelFloor(s.level)) return null;
                  const r = isHovered ? 4.8 : 2.8;
                  return (
                    <g key={`ov-pts-${s.level}`}>
                      <circle
                        cx={overlayX(s.weight / maxWeight)}
                        cy={y}
                        r={r}
                        fill={colors.weight}
                        stroke={colors.bg}
                        strokeWidth={1.5}
                      />
                      <circle
                        cx={overlayX(s.totalForce / maxForce)}
                        cy={y}
                        r={r + 0.4}
                        fill={s.ft > 0 ? colors.ft : colors.force}
                        stroke={colors.bg}
                        strokeWidth={1.6}
                      />
                      <circle
                        cx={overlayX(s.storyShear / maxShear)}
                        cy={y}
                        r={r}
                        fill={colors.shear}
                        stroke={colors.bg}
                        strokeWidth={1.5}
                      />
                      <circle
                        cx={overlayX(s.overturningMoment / Math.max(0.01, vd.baseOverturningMoment))}
                        cy={y}
                        r={r}
                        fill={colors.moment}
                        stroke={colors.bg}
                        strokeWidth={1.5}
                      />
                    </g>
                  );
                })}

                {/* Compact High-Contrast Inline Legend Card (Top Right inside Plot) */}
                <g transform={`translate(${overlayRight - 270}, ${padTop + 10})`}>
                  <rect
                    x={0}
                    y={0}
                    width={258}
                    height={92}
                    rx={6}
                    fill={colors.legendBg}
                    stroke={colors.legendBorder}
                    strokeWidth={1}
                  />
                  {[
                    {
                      y: 19,
                      color: colors.weight,
                      dashed: true,
                      label: `樓層重量 Wx (max ${formatCompact(maxWeight, 1)} tf)`,
                    },
                    {
                      y: 39,
                      color: colors.force,
                      dashed: false,
                      label: `地震力 Fx+Ft (max ${formatCompact(maxForce, 1)} tf)`,
                    },
                    {
                      y: 59,
                      color: colors.shear,
                      dashed: false,
                      label: `樓層剪力 Vx (max ${formatCompact(vd.baseShear, 1)} tf)`,
                    },
                    {
                      y: 79,
                      color: colors.moment,
                      dashed: false,
                      label: `傾倒力矩 Mx (max ${formatCompact(vd.baseOverturningMoment, 0)} tf·m)`,
                    },
                  ].map((item, idx) => (
                    <g key={`ov-leg-${idx}`}>
                      <line
                        x1={12}
                        y1={item.y}
                        x2={34}
                        y2={item.y}
                        stroke={item.color}
                        strokeWidth={2.6}
                        strokeDasharray={item.dashed ? '5 2.5' : undefined}
                      />
                      <circle cx={23} cy={item.y} r={3} fill={item.color} />
                      <text
                        x={42}
                        y={item.y + 3.5}
                        fill={colors.text}
                        fontSize="10.5"
                        fontWeight="600"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {item.label}
                      </text>
                    </g>
                  ))}
                </g>

                {/* Bottom X-axis title */}
                <text
                  x={overlayLeft + overlayW / 2}
                  y={height - 10}
                  textAnchor="middle"
                  fill={colors.muted}
                  fontSize="10.5"
                  fontWeight="600"
                >
                  正規化比例（各樓層數值 ÷ 該項目最大值 × 100%）
                </text>

                {/* Interactive Hit Zones */}
                {storiesAsc.map((s, idx) => {
                  const yCurr = yElev(s.elevation);
                  const yAbove =
                    idx < storiesAsc.length - 1 ? yElev(storiesAsc[idx + 1].elevation) : padTop - 10;
                  const yBelow = idx > 0 ? yElev(storiesAsc[idx - 1].elevation) : baseY;
                  const top = (yCurr + yAbove) / 2;
                  const bot = (yCurr + yBelow) / 2;
                  return (
                    <rect
                      key={`ov-hit-${s.level}`}
                      x={overlayLeft - 76}
                      y={Math.min(top, bot)}
                      width={overlayW + 84}
                      height={Math.max(4, Math.abs(bot - top))}
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredLevel(s.level)}
                      onClick={() => setHoveredLevel((prev) => (prev === s.level ? null : s.level))}
                    />
                  );
                })}
              </>
            )}
          </svg>
        </div>
      </div>

      {/* Optional Custom Story Height & Weight Editor */}
      {!compactForPrint && showEditor && onCustomStoriesChange && (
        <div className="border-t border-slate-200 bg-slate-50/70 px-5 py-4 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                自訂各樓層層高 Δh (m) 與樓層重量 Wx (tf)
              </h4>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                修改任意樓層後將自動加總並同步更新建築總高度 hn 與總重量 W。
              </p>
            </div>
            {vd.isCustomStories && onResetUniformStories && (
              <button
                type="button"
                onClick={onResetUniformStories}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <RotateCcw className="h-3 w-3" />
                回復均勻分配
              </button>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600 dark:bg-slate-950 dark:text-slate-400">
                <tr className="border-b border-slate-200 dark:border-slate-800">
                  <th className="px-3 py-2 font-medium">樓層</th>
                  <th className="px-3 py-2 font-medium">該層層高 Δh (m)</th>
                  <th className="px-3 py-2 font-medium">距基面高 hx (m)</th>
                  <th className="px-3 py-2 font-medium">樓層重量 Wx (tf)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono tabular-nums dark:divide-slate-800">
                {storiesDesc.map((s) => {
                  const ascIdx = s.level - 1;
                  return (
                    <tr key={`edit-${s.level}`}>
                      <td className="px-3 py-1.5 font-sans font-semibold text-slate-800 dark:text-slate-200">
                        {s.floorLabel} ({s.storyLabel})
                      </td>
                      <td className="px-3 py-1.5">
                        <ClearableStoryInput
                          min={0.1}
                          max={50}
                          value={Number(s.storyHeight.toFixed(3))}
                          ariaLabel={`${s.floorLabel} 層高 (m)`}
                          onValueChange={(val) => handleUpdateCustomRow(ascIdx, 'storyHeight', val)}
                          className="h-8 w-24 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </td>
                      <td className="px-3 py-1.5 text-slate-500 dark:text-slate-400">
                        {s.elevation.toFixed(2)}
                      </td>
                      <td className="px-3 py-1.5">
                        <ClearableStoryInput
                          min={0.01}
                          max={500000}
                          value={Number(s.weight.toFixed(2))}
                          ariaLabel={`${s.floorLabel} 重量 (tf)`}
                          onValueChange={(val) => handleUpdateCustomRow(ascIdx, 'weight', val)}
                          className="h-8 w-28 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Footer Actions & Expandable Story Calculation Table */}
      {!compactForPrint && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 text-xs dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowTable((prev) => !prev)}
              className="inline-flex min-h-[34px] items-center gap-1.5 font-medium text-slate-700 hover:text-blue-700 dark:text-slate-300 dark:hover:text-sky-400"
            >
              {showTable ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              <span>
                {showTable ? '收合' : '展開'}各樓層地震力、層剪力與傾倒力矩計算表（共 {vd.storyCount} 層）
              </span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {exportMessage && (
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  {exportMessage}
                </span>
              )}
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={handleExportPng}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                PNG
              </button>
            </div>
          </div>

          {showTable && (
            <div className="border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div className="max-h-72 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-right font-mono text-xs tabular-nums">
                  <thead className="sticky top-0 z-10 bg-slate-50 font-sans text-slate-600 dark:bg-slate-950 dark:text-slate-400">
                    <tr className="border-b border-slate-200 dark:border-slate-800">
                      <th className="px-2.5 py-2 text-left font-medium">樓層</th>
                      <th className="px-2.5 py-2 font-medium">hx (m)</th>
                      <th className="px-2.5 py-2 font-medium">Wx (tf)</th>
                      <th className="px-2.5 py-2 font-medium">Wx·hx</th>
                      <th className="px-2.5 py-2 font-medium">Fx (tf)</th>
                      <th className="px-2.5 py-2 font-medium">Ft (tf)</th>
                      <th className="px-2.5 py-2 font-medium">合計橫力</th>
                      <th className="px-2.5 py-2 font-medium">層剪力 Vx</th>
                      <th className="px-2.5 py-2 font-medium">τ</th>
                      <th className="px-2.5 py-2 font-medium">傾倒力矩 Mx</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {storiesDesc.map((s) => (
                      <tr
                        key={`row-${s.level}`}
                        onMouseEnter={() => setHoveredLevel(s.level)}
                        onMouseLeave={() => setHoveredLevel(null)}
                        className={
                          hoveredLevel === s.level
                            ? 'bg-blue-50/70 dark:bg-sky-950/40'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="px-2.5 py-1.5 text-left font-sans font-semibold text-slate-800 dark:text-slate-200">
                          {s.floorLabel}
                          <span className="ml-1 font-mono text-[10px] font-normal text-slate-400">
                            ({s.storyLabel})
                          </span>
                        </td>
                        <td className="px-2.5 py-1.5">{s.elevation.toFixed(2)}</td>
                        <td className="px-2.5 py-1.5 font-semibold text-violet-700 dark:text-purple-300">
                          {s.weight.toFixed(1)}
                        </td>
                        <td className="px-2.5 py-1.5 text-slate-500 dark:text-slate-400">
                          {s.wh.toFixed(1)}
                        </td>
                        <td className="px-2.5 py-1.5 text-blue-700 dark:text-sky-400">
                          {s.fx.toFixed(2)}
                        </td>
                        <td className="px-2.5 py-1.5 text-amber-700 dark:text-amber-400">
                          {s.ft > 0 ? s.ft.toFixed(2) : '—'}
                        </td>
                        <td className="px-2.5 py-1.5 font-semibold text-slate-900 dark:text-white">
                          {s.totalForce.toFixed(2)}
                        </td>
                        <td className="px-2.5 py-1.5 font-semibold text-rose-700 dark:text-rose-400">
                          {s.storyShear.toFixed(2)}
                        </td>
                        <td className="px-2.5 py-1.5 text-slate-500 dark:text-slate-400">
                          {s.tau.toFixed(2)}
                        </td>
                        <td className="px-2.5 py-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                          {s.overturningMoment.toFixed(1)}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-slate-100/90 font-semibold dark:bg-slate-950/90">
                      <td className="px-2.5 py-2 text-left font-sans text-slate-950 dark:text-white">
                        1F 基底 (GL)
                      </td>
                      <td className="px-2.5 py-2">0.00</td>
                      <td className="px-2.5 py-2 text-violet-700 dark:text-purple-300">
                        {vd.totalWeight.toFixed(1)}
                      </td>
                      <td className="px-2.5 py-2">{vd.sumWh.toFixed(1)}</td>
                      <td className="px-2.5 py-2 text-blue-700 dark:text-sky-400">
                        {vd.distributedForceTotal.toFixed(2)}
                      </td>
                      <td className="px-2.5 py-2 text-amber-700 dark:text-amber-400">
                        {vd.ft.toFixed(2)}
                      </td>
                      <td className="px-2.5 py-2 text-slate-950 dark:text-white">
                        {vd.baseShear.toFixed(2)}
                      </td>
                      <td className="px-2.5 py-2 text-rose-700 dark:text-rose-400">
                        {vd.baseShear.toFixed(2)}
                      </td>
                      <td className="px-2.5 py-2">{vd.baseTau.toFixed(2)}</td>
                      <td className="px-2.5 py-2 text-emerald-700 dark:text-emerald-400">
                        {vd.baseOverturningMoment.toFixed(1)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              {vd.ft > 0 && (
                <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  ※ 依規範 2.15 節：對規則性建築物計算基礎土壤反力時，屋頂外加集中橫力 Ft 可不計（此時基底傾倒力矩參考值為{' '}
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                    {vd.baseOverturningMomentNoFt.toFixed(1)} tf·m
                  </span>
                  ）。傾倒力矩折減因子 τ 依表 2-8 計算。
                </p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
};
