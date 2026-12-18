import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  BookOpen,
  Compass,
  Plus,
  Route,
  Sliders,
  Trash2,
  TrendingUp,
  Truck,
} from 'lucide-react';
import type { FrameAnalysisResult } from '../types/frame';
import { cleanZero, fmtNum } from '../engine/matrixMath';
import {
  TRUCK_PRESETS,
  computeInfluenceLine,
  detectInfluencePaths,
  evaluateMovingLoads,
  evaluateTruckAtPosition,
  getAvailableInfluenceTargets,
  getDefaultInfluenceTarget,
  type InfluencePoint,
  type InfluenceTarget,
  type InfluenceTargetKind,
  type TruckAxleInput,
} from '../engine/influenceLineSolver';
import { MathBlock } from './MathFormula';
import { useIsDarkMode } from '../../../hooks/useIsDarkMode';

interface FrameInfluenceLineViewProps {
  result: FrameAnalysisResult;
  onSelectionChange?: (selection: { pathId: string; target: InfluenceTarget }) => void;
}

const SECTION_QUICK_RATIOS: Array<{ label: string; ratio: number }> = [
  { label: '0 (起點)', ratio: 0 },
  { label: 'L/4', ratio: 0.25 },
  { label: 'L/2 (跨中)', ratio: 0.5 },
  { label: '3L/4', ratio: 0.75 },
  { label: 'L (終點)', ratio: 1 },
];

export const FrameInfluenceLineView: React.FC<FrameInfluenceLineViewProps> = ({
  result,
  onSelectionChange,
}) => {
  const isDark = useIsDarkMode();
  const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const chartColors = {
    grid: isDark ? '#334660' : '#cbd5e1',
    gridOpacity: isDark ? 0.65 : 0.55,
    axis: isDark ? '#7c93b2' : '#94a3b8',
    tick: isDark ? '#cbd5e1' : '#475569',
    zeroLine: isDark ? '#94a3b8' : '#475569',
    nodeLine: isDark ? '#64748b' : '#94a3b8',
    nodeLabel: isDark ? '#e2e8f0' : '#475569',
    sectionLine: isDark ? '#38bdf8' : '#2563eb',
  };

  const paths = useMemo(() => detectInfluencePaths(result), [result]);
  const targetOptions = useMemo(() => getAvailableInfluenceTargets(result), [result]);

  const [selectedPathId, setSelectedPathId] = useState<string>(() => paths[0]?.id ?? '');
  const [target, setTarget] = useState<InfluenceTarget>(() => getDefaultInfluenceTarget(result));

  // Moving live load controls
  const [udlLoad, setUdlLoad] = useState<number>(10);
  const [allowReverse, setAllowReverse] = useState<boolean>(true);
  const [axles, setAxles] = useState<TruckAxleInput[]>(() =>
    TRUCK_PRESETS[2].axles.map((a, idx) => ({
      id: `ax-${idx + 1}`,
      load: a.load,
      spacingFromPrev: a.spacingFromPrev,
    }))
  );
  const [showTruckOnChart, setShowTruckOnChart] = useState<boolean>(true);
  const [truckPreviewMode, setTruckPreviewMode] = useState<'max_pos' | 'max_neg' | 'manual'>(
    'max_pos'
  );
  const [manualLeadX, setManualLeadX] = useState<number>(0);
  const [manualReversed, setManualReversed] = useState<boolean>(false);

  // Sync path & target when model topology changes
  useEffect(() => {
    if (paths.length > 0 && !paths.some((p) => p.id === selectedPathId)) {
      setSelectedPathId(paths[0].id);
    }
  }, [paths, selectedPathId]);

  useEffect(() => {
    const valid = targetOptions.some(
      (o) => o.kind === target.kind && o.targetId === target.targetId
    );
    if (!valid) {
      setTarget(getDefaultInfluenceTarget(result));
    }
  }, [targetOptions, target.kind, target.targetId, result]);

  const activePath = useMemo(
    () => paths.find((p) => p.id === selectedPathId) ?? paths[0] ?? null,
    [paths, selectedPathId]
  );

  useEffect(() => {
    if (activePath && onSelectionChange) {
      onSelectionChange({ pathId: activePath.id, target });
    }
  }, [activePath, target, onSelectionChange]);

  const il = useMemo(() => {
    if (!activePath) return null;
    try {
      return computeInfluenceLine(result, activePath, target);
    } catch {
      return null;
    }
  }, [result, activePath, target]);

  const movingEnvelope = useMemo(() => {
    if (!il) return null;
    return evaluateMovingLoads(il, udlLoad, axles, allowReverse);
  }, [il, udlLoad, axles, allowReverse]);

  // Active truck position shown on the chart
  const activeTruckEval = useMemo(() => {
    if (!il || !movingEnvelope) return null;
    if (truckPreviewMode === 'max_pos') return movingEnvelope.truckMaxPos;
    if (truckPreviewMode === 'max_neg') return movingEnvelope.truckMaxNeg;
    return evaluateTruckAtPosition(il, axles, manualLeadX, manualReversed, 'right');
  }, [il, movingEnvelope, truckPreviewMode, axles, manualLeadX, manualReversed]);

  // Target dropdown grouping
  const groupedTargetOptions = useMemo(() => {
    const groups = new Map<string, typeof targetOptions>();
    for (const opt of targetOptions) {
      const arr = groups.get(opt.group) ?? [];
      arr.push(opt);
      groups.set(opt.group, arr);
    }
    return Array.from(groups.entries());
  }, [targetOptions]);

  const selectedMember = useMemo(
    () => result.members.find((m) => m.memberId === target.targetId),
    [result.members, target.targetId]
  );

  const isSectionTarget = target.kind === 'member_shear' || target.kind === 'member_moment';
  const sectionRatio = target.sectionRatio ?? 0.5;

  const handleSelectTargetKey = (val: string) => {
    const [kind, targetId] = val.split('::') as [InfluenceTargetKind, string];
    setTarget((prev) => ({
      kind,
      targetId,
      sectionRatio:
        kind === 'member_shear' || kind === 'member_moment'
          ? prev.targetId === targetId && prev.sectionRatio !== undefined
            ? prev.sectionRatio
            : 0.5
          : undefined,
    }));
  };

  const handleApplyTruckPreset = (presetId: string) => {
    const found = TRUCK_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setAxles(
      found.axles.map((a, idx) => ({
        id: `ax-${Date.now()}-${idx}`,
        load: a.load,
        spacingFromPrev: a.spacingFromPrev,
      }))
    );
    setTruckPreviewMode('max_pos');
  };

  const handleAddAxle = () => {
    setAxles((prev) => [
      ...prev,
      { id: `ax-${Date.now()}`, load: 80, spacingFromPrev: prev.length === 0 ? 0 : 4 },
    ]);
  };

  const handleRemoveAxle = (id: string) => {
    setAxles((prev) => {
      const next = prev.filter((a) => a.id !== id);
      if (next.length > 0) next[0] = { ...next[0], spacingFromPrev: 0 };
      return next;
    });
  };

  const handleUpdateAxle = (id: string, field: 'load' | 'spacingFromPrev', raw: string) => {
    const num = Number(raw);
    setAxles((prev) =>
      prev.map((a) =>
        a.id === id ? { ...a, [field]: Number.isFinite(num) && num >= 0 ? num : 0 } : a
      )
    );
  };

  if (!activePath || !il || !movingEnvelope) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
        <div>
          <div className="font-bold">目前模型無可用的水平承載路徑</div>
          <p className="mt-1">
            請確認模型至少包含一段水平梁、連續梁、複式梁、門型剛架橫梁或橋梁桁架節點路徑，系統將自動計算對應之影響線。
          </p>
        </div>
      </div>
    );
  }

  const minSliderX = activePath.xMin;
  const maxSliderX = activePath.xMax + movingEnvelope.wheelbase;

  return (
    <div className="space-y-4">
      {/* 1. Target & Path Control Strip */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-blue-600 dark:text-sky-400" />
            <div>
              <h2 className="text-sm font-bold text-slate-950 dark:text-white">
                影響線分析與移動活載重包絡（Influence Lines）
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                支援靜定分段直線與靜不定連續彈性曲線影響線、斷面剪力精確 1.000 跳躍、Müller-Breslau 原理與多軸卡車最不利位置自動掃描。
              </p>
            </div>
          </div>

          <span
            className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-bold ${
              il.isStaticallyDeterminate
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
            }`}
          >
            {il.isStaticallyDeterminate
              ? '靜定結構（分段直線影響線）'
              : `靜不定 r = ${result.staticCheck.staticIndeterminacy}（彈性曲線影響線）`}
          </span>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Target Selector */}
          <div>
            <label
              htmlFor="il-target-select"
              className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300"
            >
              <Compass className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
              <span>選擇影響線目標響應（反力／剪力／彎矩／軸力／撓度）</span>
            </label>
            <select
              id="il-target-select"
              value={`${target.kind}::${target.targetId}`}
              onChange={(e) => handleSelectTargetKey(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              {groupedTargetOptions.map(([groupName, opts]) => (
                <optgroup key={groupName} label={groupName}>
                  {opts.map((opt) => (
                    <option
                      key={`${opt.kind}::${opt.targetId}`}
                      value={`${opt.kind}::${opt.targetId}`}
                    >
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {/* Moving Load Path Selector */}
          <div>
            <label
              htmlFor="il-path-select"
              className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300"
            >
              <Route className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400" />
              <span>移動單位載重 P = 1 行駛路徑</span>
            </label>
            <select
              id="il-path-select"
              value={activePath.id}
              onChange={(e) => setSelectedPathId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              {paths.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Section Position Slider when member_shear or member_moment */}
        {isSectionTarget && selectedMember && (
          <div className="mt-3 rounded-lg border border-blue-200/80 bg-blue-50/45 p-3 dark:border-sky-900/60 dark:bg-sky-950/20">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5 font-bold text-blue-950 dark:text-sky-200">
                <Sliders className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                <span>桿件 {selectedMember.memberId} 斷面位置 x₀ =</span>
                <input
                  type="number"
                  min={0}
                  max={Number(selectedMember.length.toFixed(4))}
                  step={0.1}
                  value={Number((sectionRatio * selectedMember.length).toFixed(3))}
                  onChange={(e) => {
                    const raw = Number(e.target.value);
                    if (!Number.isFinite(raw)) return;
                    const clampedX = Math.max(0, Math.min(selectedMember.length, raw));
                    const nextRatio =
                      selectedMember.length > 1e-9 ? clampedX / selectedMember.length : 0;
                    setTarget((prev) => ({ ...prev, sectionRatio: nextRatio }));
                  }}
                  aria-label="直接輸入斷面位置 x₀ (m)"
                  className="w-20 rounded-md border border-blue-300 bg-white px-2 py-0.5 text-right font-mono text-xs font-bold text-slate-900 focus:border-blue-500 focus:outline-none dark:border-sky-700 dark:bg-slate-900 dark:text-white"
                />
                <span>
                  m / {fmtNum(selectedMember.length, 2)} m（{fmtNum(sectionRatio * 100, 0)}%）
                  {il.sectionGlobalX !== undefined && (
                    <span className="ml-2 font-mono text-[11px] font-normal text-slate-600 dark:text-slate-400">
                      整體座標 X = {fmtNum(il.sectionGlobalX, 2)} m
                    </span>
                  )}
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                {SECTION_QUICK_RATIOS.map((qr) => (
                  <button
                    key={qr.label}
                    type="button"
                    onClick={() => setTarget((prev) => ({ ...prev, sectionRatio: qr.ratio }))}
                    className={`rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                      Math.abs(sectionRatio - qr.ratio) < 0.005
                        ? 'bg-blue-600 text-white dark:bg-sky-500 dark:text-slate-950'
                        : 'border border-blue-200 bg-white text-blue-800 hover:bg-blue-100 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-300'
                    }`}
                  >
                    {qr.label}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={sectionRatio}
              onChange={(e) =>
                setTarget((prev) => ({ ...prev, sectionRatio: Number(e.target.value) }))
              }
              aria-label="調整斷面位置比例"
              className="mt-2 w-full accent-blue-600 dark:accent-sky-400"
            />
          </div>
        )}
      </div>

      {/* 2. Key Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            最大正縱距 η_max⁺ ({il.ordinateUnit})
          </div>
          <div className="mt-1 font-mono text-lg font-bold text-cyan-700 dark:text-cyan-400">
            {il.maxPositive.eta > 1e-7 ? `+${fmtNum(il.maxPositive.eta, 4)}` : '0.0000'}
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
            {il.maxPositive.eta > 1e-7
              ? `出現於 x = ${fmtNum(il.maxPositive.x, 4)} m`
              : '無正影響區'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            最大負縱距 η_max⁻ ({il.ordinateUnit})
          </div>
          <div className="mt-1 font-mono text-lg font-bold text-rose-700 dark:text-rose-400">
            {il.maxNegative.eta < -1e-7 ? fmtNum(il.maxNegative.eta, 4) : '0.0000'}
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
            {il.maxNegative.eta < -1e-7
              ? `出現於 x = ${fmtNum(il.maxNegative.x, 4)} m`
              : '無負影響區'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            正 / 負影響線面積 ({il.areaUnit})
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-2 font-mono text-sm font-bold">
            <span className="text-cyan-700 dark:text-cyan-400">
              A⁺ = +{fmtNum(il.positiveArea, 3)}
            </span>
            <span className="text-slate-300 dark:text-slate-700">/</span>
            <span className="text-rose-700 dark:text-rose-400">
              A⁻ = {fmtNum(il.negativeArea, 3)}
            </span>
          </div>
          <div className="mt-1 font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
            全跨淨面積 A_net = {fmtNum(il.netArea, 3)} {il.areaUnit}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            零點位置（正負轉換點）
          </div>
          <div className="mt-1 font-mono text-xs font-bold text-slate-900 dark:text-white">
            {il.zeroCrossings.length > 0
              ? il.zeroCrossings.map((z) => `${fmtNum(z, 2)}m`).join('、')
              : '無跨內零點'}
          </div>
          <div className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
            路徑總長 {fmtNum(activePath.totalLength, 2)} m（{activePath.nodes.length} 個節點）
          </div>
        </div>
      </div>

      {/* 3. Main Interactive Recharts Influence Line Diagram */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold text-slate-950 dark:text-white">{il.targetTitle}</h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              藍綠色填色為正影響區（η &gt; 0），玫瑰紅填色為負影響區（η &lt; 0）；懸停曲線可讀取任意位置之精確縱距。
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <input
              type="checkbox"
              checked={showTruckOnChart}
              onChange={(e) => setShowTruckOnChart(e.target.checked)}
              className="rounded accent-amber-600"
            />
            <span>於圖上疊加顯示車輪位置</span>
          </label>
        </div>

        <div className="h-[320px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={il.points}
              margin={{ top: 22, right: 24, left: 6, bottom: 10 }}
            >
              <defs>
                <linearGradient id="ilPosGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0891b2" stopOpacity={0.34} />
                  <stop offset="95%" stopColor="#0891b2" stopOpacity={0.05} />
                </linearGradient>
                <linearGradient id="ilNegGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#e11d48" stopOpacity={0.05} />
                  <stop offset="95%" stopColor="#e11d48" stopOpacity={0.32} />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke={chartColors.grid}
                strokeOpacity={chartColors.gridOpacity}
              />
              <XAxis
                dataKey="x"
                type="number"
                domain={[activePath.xMin, activePath.xMax]}
                tick={{ fontSize: 11, fill: chartColors.tick, fontWeight: isDark ? 500 : 400 }}
                tickFormatter={(v: number) => `${fmtNum(v, 1)}m`}
                axisLine={{ stroke: chartColors.axis }}
                tickLine={{ stroke: chartColors.axis }}
              />
              <YAxis
                tick={{ fontSize: 11, fill: chartColors.tick, fontWeight: isDark ? 500 : 400 }}
                tickFormatter={(v: number) => fmtNum(v, 2)}
                axisLine={{ stroke: chartColors.axis }}
                tickLine={{ stroke: chartColors.axis }}
                width={56}
              />
              <ReferenceLine y={0} stroke={chartColors.zeroLine} strokeWidth={1.6} />

              {/* Structural Node / Support Reference Lines */}
              {activePath.nodes.map((nd) => (
                <ReferenceLine
                  key={`il-node-${nd.nodeId}`}
                  x={nd.x}
                  stroke={chartColors.nodeLine}
                  strokeDasharray="3 3"
                  strokeWidth={1.2}
                  label={{
                    value: nd.label,
                    position: 'top',
                    fill: chartColors.nodeLabel,
                    fontSize: 10.5,
                    fontWeight: 600,
                  }}
                />
              ))}

              {/* Target Section Reference Line */}
              {il.sectionGlobalX !== undefined && (
                <ReferenceLine
                  x={il.sectionGlobalX}
                  stroke={chartColors.sectionLine}
                  strokeDasharray="5 3"
                  strokeWidth={1.8}
                  label={{
                    value: `斷面 x₀`,
                    position: 'insideTopRight',
                    fill: chartColors.sectionLine,
                    fontSize: 10.5,
                    fontWeight: 700,
                  }}
                />
              )}

              {/* Live Truck Wheel Position Markers */}
              {showTruckOnChart &&
                activeTruckEval?.wheels
                  .filter((w) => w.onSpan)
                  .map((w) => (
                    <ReferenceLine
                      key={`wheel-${w.axleIndex}`}
                      x={w.x}
                      stroke="#d97706"
                      strokeWidth={2}
                      label={{
                        value: `${w.label}(${fmtNum(w.load, 0)})`,
                        position: 'insideBottomRight',
                        fill: '#b45309',
                        fontSize: 10,
                        fontWeight: 700,
                      }}
                    />
                  ))}

              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const pt = payload[0].payload as InfluencePoint;
                  return (
                    <div className="rounded-lg border border-slate-200 bg-white/95 p-2.5 text-[11px] shadow-md backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
                      <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-1 font-bold text-slate-900 dark:border-slate-700 dark:text-white">
                        <span>單位力位置 x = {fmtNum(pt.x, 3)} m</span>
                        {pt.tag && (
                          <span className="rounded bg-blue-100 px-1.5 py-0.2 text-[10px] text-blue-800 dark:bg-sky-900/60 dark:text-sky-300">
                            {pt.tag}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 flex items-baseline justify-between gap-4 font-mono">
                        <span className="font-sans text-slate-500 dark:text-slate-400">
                          影響線縱距 η(x)：
                        </span>
                        <strong
                          className={
                            pt.eta > 1e-7
                              ? 'text-cyan-700 dark:text-cyan-300'
                              : pt.eta < -1e-7
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-slate-600 dark:text-slate-300'
                          }
                        >
                          {pt.eta > 0 ? `+${fmtNum(pt.eta, 4)}` : fmtNum(pt.eta, 4)}{' '}
                          {il.ordinateUnit}
                        </strong>
                      </div>
                    </div>
                  );
                }}
              />

              <Area
                type="linear"
                dataKey="etaPos"
                stroke="none"
                fill="url(#ilPosGrad)"
                baseValue={0}
                isAnimationActive={false}
              />
              <Area
                type="linear"
                dataKey="etaNeg"
                stroke="none"
                fill="url(#ilNegGrad)"
                baseValue={0}
                isAnimationActive={false}
              />
              <Line
                type="linear"
                dataKey="eta"
                name={il.targetTitle}
                stroke="#0f766e"
                strokeWidth={2.5}
                dot={
                  activePath.mode === 'truss_nodes'
                    ? { r: 3.5, fill: '#0f766e', stroke: '#ffffff', strokeWidth: 1.2 }
                    : false
                }
                activeDot={{ r: 5.5, fill: '#2563eb', stroke: '#ffffff', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 4. Moving Live Load & Truck Axle Train Scanner */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Truck className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <div>
              <h3 className="text-xs font-bold text-slate-950 dark:text-white">
                移動活載重最不利位置試算（均佈活載重 w_L ＋ 多軸車輪集中載重群）
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                自動依影響線正負區分段佈載均佈載重，並滑動掃描車輪序列於所有尖點與節點對齊位置，精準求取正負極值。
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {TRUCK_PRESETS.map((tp) => (
              <button
                key={tp.id}
                type="button"
                onClick={() => handleApplyTruckPreset(tp.id)}
                title={tp.subtitle}
                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10.5px] font-semibold text-slate-700 transition-colors hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-amber-700 dark:hover:bg-amber-950/40"
              >
                {tp.name}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Load Inputs */}
          <div className="space-y-3 lg:col-span-5">
            {/* UDL Live Load Input */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="il-udl-input"
                  className="text-[11.5px] font-bold text-slate-800 dark:text-slate-200"
                >
                  移動均佈活載重 w_L ({fUnit}/m)
                </label>
                <input
                  id="il-udl-input"
                  type="number"
                  min={0}
                  step={0.5}
                  value={udlLoad}
                  onChange={(e) => setUdlLoad(Math.max(0, Number(e.target.value) || 0))}
                  className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 font-mono text-[10.5px]">
                <div className="rounded bg-white p-1.5 dark:bg-slate-900">
                  <div className="font-sans text-slate-500">正區佈載 w·A⁺</div>
                  <div className="font-bold text-cyan-700 dark:text-cyan-400">
                    +{fmtNum(movingEnvelope.udlMaxPos, 2)} {il.responseUnit}
                  </div>
                </div>
                <div className="rounded bg-white p-1.5 dark:bg-slate-900">
                  <div className="font-sans text-slate-500">負區佈載 w·A⁻</div>
                  <div className="font-bold text-rose-700 dark:text-rose-400">
                    {fmtNum(movingEnvelope.udlMaxNeg, 2)} {il.responseUnit}
                  </div>
                </div>
                <div className="rounded bg-white p-1.5 dark:bg-slate-900">
                  <div className="font-sans text-slate-500">全跨滿佈</div>
                  <div className="font-bold text-slate-700 dark:text-slate-200">
                    {fmtNum(movingEnvelope.udlFullSpan, 2)} {il.responseUnit}
                  </div>
                </div>
              </div>
            </div>

            {/* Axle Load Train Editor */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11.5px] font-bold text-slate-800 dark:text-slate-200">
                  移動集中車輪載重群（總軸距 {fmtNum(movingEnvelope.wheelbase, 2)} m）
                </span>
                <div className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1 text-[10.5px] text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={allowReverse}
                      onChange={(e) => setAllowReverse(e.target.checked)}
                      className="rounded accent-blue-600"
                    />
                    <span>雙向掉頭包絡</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleAddAxle}
                    className="inline-flex items-center gap-0.5 rounded-md bg-blue-600 px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-blue-700 dark:bg-sky-600"
                  >
                    <Plus className="h-3 w-3" />
                    <span>增軸</span>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                {axles.map((ax, idx) => (
                  <div
                    key={ax.id}
                    className="grid grid-cols-[44px_1fr_1fr_28px] items-center gap-1.5 text-[11px]"
                  >
                    <span className="font-mono font-bold text-amber-700 dark:text-amber-400">
                      P{idx + 1}
                    </span>
                    <label className="flex items-center gap-1">
                      <span className="text-[10px] text-slate-500">軸重</span>
                      <input
                        type="number"
                        min={0}
                        step={5}
                        value={ax.load}
                        onChange={(e) => handleUpdateAxle(ax.id, 'load', e.target.value)}
                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-right font-mono text-[11px] font-semibold dark:border-slate-700 dark:bg-slate-900"
                      />
                    </label>
                    <label className="flex items-center gap-1">
                      <span className="text-[10px] text-slate-500">距前軸</span>
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        disabled={idx === 0}
                        value={idx === 0 ? 0 : ax.spacingFromPrev}
                        onChange={(e) =>
                          handleUpdateAxle(ax.id, 'spacingFromPrev', e.target.value)
                        }
                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-right font-mono text-[11px] font-semibold disabled:bg-slate-100 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:disabled:bg-slate-800"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={axles.length <= 1}
                      onClick={() => handleRemoveAxle(ax.id)}
                      aria-label={`刪除車軸 P${idx + 1}`}
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right: Envelope Results & Interactive Truck Slider */}
          <div className="space-y-3 lg:col-span-7">
            {/* Worst-Case Summary Cards */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="rounded-lg border border-cyan-200 bg-cyan-50/50 p-3 dark:border-cyan-900/60 dark:bg-cyan-950/25">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-cyan-950 dark:text-cyan-200">
                    卡車最不利正極值
                  </span>
                  <button
                    type="button"
                    onClick={() => setTruckPreviewMode('max_pos')}
                    className={`rounded px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                      truckPreviewMode === 'max_pos'
                        ? 'bg-cyan-600 text-white'
                        : 'border border-cyan-300 bg-white text-cyan-800 hover:bg-cyan-100 dark:border-cyan-700 dark:bg-slate-900 dark:text-cyan-300'
                    }`}
                  >
                    定位於圖上
                  </button>
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-cyan-700 dark:text-cyan-300">
                  {movingEnvelope.truckMaxPos.totalResponse > 0 ? '+' : ''}
                  {fmtNum(movingEnvelope.truckMaxPos.totalResponse, 3)} {il.responseUnit}
                </div>
                <div className="mt-0.5 text-[10.5px] text-slate-600 dark:text-slate-400">
                  前軸位置 x = {fmtNum(movingEnvelope.truckMaxPos.leadX, 2)} m（
                  {movingEnvelope.truckMaxPos.reversed ? '← 反向行駛' : '→ 正向行駛'}）
                  {udlLoad > 0 && (
                    <span className="ml-1.5 font-mono font-semibold text-cyan-800 dark:text-cyan-200">
                      ｜含 w_L 組合：{fmtNum(movingEnvelope.combinedMaxPos, 2)} {il.responseUnit}
                    </span>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3 dark:border-rose-900/60 dark:bg-rose-950/25">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-rose-950 dark:text-rose-200">
                    卡車最不利負極值
                  </span>
                  <button
                    type="button"
                    onClick={() => setTruckPreviewMode('max_neg')}
                    className={`rounded px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                      truckPreviewMode === 'max_neg'
                        ? 'bg-rose-600 text-white'
                        : 'border border-rose-300 bg-white text-rose-800 hover:bg-rose-100 dark:border-rose-700 dark:bg-slate-900 dark:text-rose-300'
                    }`}
                  >
                    定位於圖上
                  </button>
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-rose-700 dark:text-rose-400">
                  {fmtNum(movingEnvelope.truckMaxNeg.totalResponse, 3)} {il.responseUnit}
                </div>
                <div className="mt-0.5 text-[10.5px] text-slate-600 dark:text-slate-400">
                  前軸位置 x = {fmtNum(movingEnvelope.truckMaxNeg.leadX, 2)} m（
                  {movingEnvelope.truckMaxNeg.reversed ? '← 反向行駛' : '→ 正向行駛'}）
                  {udlLoad > 0 && (
                    <span className="ml-1.5 font-mono font-semibold text-rose-800 dark:text-rose-300">
                      ｜含 w_L 組合：{fmtNum(movingEnvelope.combinedMaxNeg, 2)} {il.responseUnit}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Interactive Sliding Truck Preview */}
            {activeTruckEval && (
              <div className="space-y-2 rounded-lg border border-amber-200/80 bg-amber-50/40 p-3 dark:border-amber-900/60 dark:bg-amber-950/20">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-amber-950 dark:text-amber-200">
                    互動車輪滑動預覽（目前總效應 Σ Pᵢ·η(xᵢ) ={' '}
                    <span className="font-mono text-xs">
                      {activeTruckEval.totalResponse > 0 ? '+' : ''}
                      {fmtNum(activeTruckEval.totalResponse, 3)} {il.responseUnit}
                    </span>
                    ）
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setTruckPreviewMode('manual');
                        setManualLeadX(activeTruckEval.leadX);
                        setManualReversed((r) => !r);
                      }}
                      className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-300"
                    >
                      目前方向：{activeTruckEval.reversed ? '← 向左行駛' : '→ 向右行駛'}（切換）
                    </button>
                  </div>
                </div>

                <input
                  type="range"
                  min={activeTruckEval.reversed ? activePath.xMin - movingEnvelope.wheelbase : minSliderX}
                  max={activeTruckEval.reversed ? activePath.xMax : maxSliderX}
                  step={Math.max(0.05, activePath.totalLength / 200)}
                  value={activeTruckEval.leadX}
                  onChange={(e) => {
                    setTruckPreviewMode('manual');
                    setManualReversed(activeTruckEval.reversed);
                    setManualLeadX(Number(e.target.value));
                  }}
                  aria-label="拖曳移動卡車位置"
                  className="w-full accent-amber-600 dark:accent-amber-400"
                />

                <div className="flex flex-wrap gap-1.5 font-mono text-[10.5px]">
                  {activeTruckEval.wheels.map((w) => (
                    <span
                      key={`we-${w.axleIndex}`}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 ${
                        w.onSpan
                          ? 'border-amber-300 bg-white text-slate-800 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-200'
                          : 'border-slate-200 bg-slate-100/70 text-slate-400 dark:border-slate-800 dark:bg-slate-950'
                      }`}
                    >
                      <strong className="text-amber-700 dark:text-amber-400">{w.label}</strong>
                      <span>
                        ({fmtNum(w.load, 1)} {fUnit})
                      </span>
                      <span>@ x={fmtNum(w.x, 2)}m:</span>
                      {w.onSpan ? (
                        <strong>
                          η={fmtNum(w.eta, 3)} → {w.contribution > 0 ? '+' : ''}
                          {fmtNum(w.contribution, 2)}
                        </strong>
                      ) : (
                        <span className="font-sans">未上橋</span>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 5. Müller-Breslau Principle & Control Points Table */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Müller-Breslau Explanation */}
        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1.5 border-b border-slate-100 pb-2 dark:border-slate-800">
            <BookOpen className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-xs font-bold text-slate-950 dark:text-white">
              {il.mullerBreslauTitle}
            </h3>
          </div>
          <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
            {il.mullerBreslauSteps.map((step, idx) => (
              <li key={`mb-${idx}`}>{step}</li>
            ))}
          </ol>
          <div className="overflow-x-auto pt-1">
            <MathBlock tex={il.mullerBreslauLatex} />
          </div>
        </div>

        {/* Key Control Points Table */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="mb-2 border-b border-slate-100 pb-2 text-xs font-bold text-slate-950 dark:border-slate-800 dark:text-white">
            影響線關鍵控制點縱距表
          </h3>
          <div className="max-h-[240px] overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <tr>
                  <th className="px-2.5 py-1.5 font-medium">控制點</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">x (m)</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">
                    縱距 η ({il.ordinateUnit})
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {il.controlPoints.map((cp, idx) => {
                  const etaClean = cleanZero(cp.eta, 1e-7);
                  return (
                    <tr key={`cp-${idx}-${cp.label}`}>
                      <td className="px-2.5 py-1.5 font-semibold text-slate-800 dark:text-slate-200">
                        {cp.label}
                        <div className="text-[10px] font-normal text-slate-400">{cp.note}</div>
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {fmtNum(cp.x, 2)}
                      </td>
                      <td
                        className={`px-2.5 py-1.5 text-right font-mono font-bold tabular-nums ${
                          etaClean > 1e-7
                            ? 'text-cyan-700 dark:text-cyan-400'
                            : etaClean < -1e-7
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {etaClean > 0 ? `+${fmtNum(etaClean, 4)}` : fmtNum(etaClean, 4)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
