import React, { useMemo, useState } from 'react';
import { Crosshair, Download, RotateCcw } from 'lucide-react';
import { FrameDef, NodeDef, StructuralModel } from '../types/structural';
import {
  ColumnScheduleSheetItem,
  DrawingCatalog,
  ElevationSheetItem,
  getColumnsForPlanStory,
  GRID_TOL_M,
  intersectGridAxes,
  PlanSheetItem,
  pointDistToAxis,
  projectPointOnAxis,
} from '../utils/drawingCatalog';
import {
  buildColumnCrossSectionSteelGeometry,
  primitivesToSvgPath,
} from '../utils/stirrupHookGeometry';
import {
  CNS_REBAR_TABLE,
  ConcreteDesignParams,
  DEFAULT_CONCRETE_PARAMS,
  deriveConcreteParamsFromModel,
  formatUniqueStrengthLabel,
  getActualMemberSectionCm,
  getColumnMidZoneStirrup,
  getColumnWidthAlongAxisCm,
  getMaxAggSizeCm,
} from '../utils/twConcreteCode';
import { getColumnPlanOrientation, getColumnPlanScheduleOrientation } from '../utils/localAxes';
import { formatStoryMemberLabel, stripStoryPrefixFromLabel } from '../utils/storyConvention';

/**
 * 1. 一般事項 (General Notes & RC Design Criteria Sheet)
 */
export const GeneralNotesCadView: React.FC<{
  model: StructuralModel;
  catalog: DrawingCatalog;
  params: ConcreteDesignParams;
  onChangeParams: React.Dispatch<React.SetStateAction<ConcreteDesignParams>>;
}> = ({ model, catalog, params, onChangeParams }) => {
  const beamCount = model.frames.filter((f) => f.type === 'beam').length;
  const colCount = model.frames.filter((f) => f.type === 'column').length;

  const fcOptions = useMemo(() => {
    const set = new Set<number>([210, 245, 280, 315, 350, 420, 490, params.fc]);
    model.midasMaterials?.forEach((m) => {
      if (m.fcKgfCm2 > 0) set.add(Math.round(m.fcKgfCm2));
    });
    if (model.midasMaterial?.fcKgfCm2) set.add(Math.round(model.midasMaterial.fcKgfCm2));
    return Array.from(set).sort((a, b) => a - b);
  }, [params.fc, model.midasMaterial, model.midasMaterials]);

  const fyOptions = useMemo(() => {
    const set = new Set<number>([2800, 4200, 4900, 5500, params.fy]);
    model.midasMaterials?.forEach((m) => {
      if (m.fyKgfCm2 && m.fyKgfCm2 > 0) set.add(Math.round(m.fyKgfCm2));
    });
    return Array.from(set).sort((a, b) => a - b);
  }, [params.fy, model.midasMaterials]);

  const fysOptions = useMemo(() => {
    const set = new Set<number>([2800, 4200, 4900, params.fyt]);
    model.midasMaterials?.forEach((m) => {
      if (m.fysKgfCm2 && m.fysKgfCm2 > 0) set.add(Math.round(m.fysKgfCm2));
    });
    return Array.from(set).sort((a, b) => a - b);
  }, [params.fyt, model.midasMaterials]);

  // Group concrete f'c by story when .mgn carries per-story/per-member materials
  const perStoryFcSummary = useMemo(() => {
    if (params.useMemberMaterial === false) return null;
    const byFc = new Map<number, Set<string>>();
    for (const f of model.frames) {
      if ((f.type === 'beam' || f.type === 'column') && f.fcKgfCm2 && f.fcKgfCm2 > 0) {
        const fc = Math.round(f.fcKgfCm2);
        if (!byFc.has(fc)) byFc.set(fc, new Set<string>());
        byFc.get(fc)!.add(f.story);
      }
    }
    if (byFc.size <= 1) return null;
    const storyIdx = new Map<string, number>();
    catalog.storiesTopDown.forEach((s, i) => storyIdx.set(s.name, i));
    return Array.from(byFc.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([fc, stSet]) => {
        const stList = Array.from(stSet).sort(
          (a, b) => (storyIdx.get(a) ?? 999) - (storyIdx.get(b) ?? 999)
        );
        return `${stList.join('、')}：f'c = ${fc} kgf/cm²`;
      })
      .join('；');
  }, [model.frames, catalog.storiesTopDown, params.useMemberMaterial]);

  const formatRebarOptionLabel = (val: number) => {
    if (val === 2800) return 'SD280W (2800)';
    if (val === 4200) return 'SD420W (4200)';
    if (val === 4900) return 'SD490 (4900)';
    if (val === 5500) return 'SD550W (5500)';
    return `SD${Math.round(val / 10)} (${val})`;
  };

  return (
    <div className="space-y-4">
      {/* Editable Taiwan 112 RC Design Criteria Bar */}
      <div className="rounded-lg bg-[#111827] border border-slate-800/90 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              結構設計一般事項 · 混凝土與鋼筋材料參數設定
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {model.midasMaterial && params.useMemberMaterial !== false
                ? '已自動套用 .mgn 檔案內之混凝土 f\'c、主筋 fy 與箍筋 fys；手動調整下拉值將覆寫為全模型統一強度'
                : '修改下列規範參數將即時套用至所有大梁、小梁及柱配筋詳圖與檢核計算'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {model.midasMaterial && (
              <button
                type="button"
                onClick={() => onChangeParams((p) => deriveConcreteParamsFromModel(model, p))}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded bg-sky-500/15 border border-sky-500/40 text-sky-300 hover:bg-sky-500/25 transition-colors"
              >
                <span>套用 .mgn 材料</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onChangeParams({ ...DEFAULT_CONCRETE_PARAMS, useMemberMaterial: false })}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded bg-slate-800 border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>重設預設值</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <label className="space-y-1">
            <span className="block text-[11px] text-slate-400">混凝土強度 f&apos;c (kgf/cm²)</span>
            <select
              value={params.fc}
              onChange={(e) =>
                onChangeParams((p) => ({
                  ...p,
                  fc: Number(e.target.value),
                  useMemberMaterial: false,
                }))
              }
              className="w-full bg-[#090d16] border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100"
            >
              {fcOptions.map((v) => (
                <option key={v} value={v}>
                  {v} kgf/cm²
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="block text-[11px] text-slate-400">主筋降伏強度 fy (kgf/cm²)</span>
            <select
              value={params.fy}
              onChange={(e) =>
                onChangeParams((p) => ({
                  ...p,
                  fy: Number(e.target.value),
                  useMemberMaterial: false,
                }))
              }
              className="w-full bg-[#090d16] border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100"
            >
              {fyOptions.map((v) => (
                <option key={v} value={v}>
                  {formatRebarOptionLabel(v)}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="block text-[11px] text-slate-400">箍筋降伏強度 fys (kgf/cm²)</span>
            <select
              value={params.fyt}
              onChange={(e) =>
                onChangeParams((p) => ({
                  ...p,
                  fyt: Number(e.target.value),
                  useMemberMaterial: false,
                }))
              }
              className="w-full bg-[#090d16] border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100"
            >
              {fysOptions.map((v) => (
                <option key={v} value={v}>
                  {formatRebarOptionLabel(v)}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="block text-[11px] text-slate-400">耐震構架等級</span>
            <select
              value={params.seismicClass}
              onChange={(e) =>
                onChangeParams((p) => ({
                  ...p,
                  seismicClass: e.target.value as 'SMRF' | 'IMRF',
                }))
              }
              className="w-full bg-[#090d16] border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100"
            >
              <option value="SMRF">SMRF 特別抗彎矩構架</option>
              <option value="IMRF">IMRF 中度抗彎矩構架</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="block text-[11px] text-slate-400">梁主筋優先號數</span>
            <select
              value={params.preferredBeamBar}
              onChange={(e) =>
                onChangeParams((p) => ({ ...p, preferredBeamBar: e.target.value }))
              }
              className="w-full bg-[#090d16] border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100"
            >
              {CNS_REBAR_TABLE.slice(2).map((r) => (
                <option key={r.size} value={r.size}>
                  {r.metricName} ({r.size})
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="block text-[11px] text-slate-400">柱主筋優先號數</span>
            <select
              value={params.preferredColBar}
              onChange={(e) =>
                onChangeParams((p) => ({ ...p, preferredColBar: e.target.value }))
              }
              className="w-full bg-[#090d16] border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100"
            >
              {CNS_REBAR_TABLE.slice(3).map((r) => (
                <option key={r.size} value={r.size}>
                  {r.metricName} ({r.size})
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="block text-[11px] text-slate-400">箍筋優先號數</span>
            <select
              value={params.preferredStirrup}
              onChange={(e) =>
                onChangeParams((p) => ({ ...p, preferredStirrup: e.target.value }))
              }
              className="w-full bg-[#090d16] border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100"
            >
              {CNS_REBAR_TABLE.slice(0, 3).map((r) => (
                <option key={r.size} value={r.size}>
                  {r.metricName} ({r.size})
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="block text-[11px] text-slate-400">保護層厚度 cover (cm)</span>
            <input
              type="number"
              min={2}
              max={8}
              step={0.5}
              value={params.cover}
              onChange={(e) =>
                onChangeParams((p) => ({
                  ...p,
                  cover: Math.max(2, Math.min(8, Number(e.target.value) || 4)),
                }))
              }
              className="w-full bg-[#090d16] border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>

          <label className="space-y-1">
            <span className="block text-[11px] text-slate-400">粗粒料最大粒徑 dagg (cm)</span>
            <select
              value={getMaxAggSizeCm(params)}
              onChange={(e) =>
                onChangeParams((p) => ({
                  ...p,
                  maxAggSizeCm: Number(e.target.value),
                }))
              }
              className="w-full bg-[#090d16] border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100"
            >
              <option value={1.25}>1.25 cm (1/2&quot; 四分石)</option>
              <option value={1.9}>1.90 cm (3/4&quot; 六分石 · 常用)</option>
              <option value={2.5}>2.50 cm (1&quot; 八分石)</option>
            </select>
          </label>
        </div>
      </div>

      {/* Black CAD General Notes Sheet */}
      <div className="rounded-lg bg-black border border-slate-800/90 p-5 font-mono text-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-cyan-500/40">
          <span className="text-base font-bold text-[#00ffff] tracking-wide">
            結構設計一般事項與施工標準說明 (GENERAL STRUCTURAL NOTES)
          </span>
          <span className="text-[11px] text-[#ffff00]">
            {model.metadata.name} · {catalog.storiesTopDown.length} 層 · {beamCount} 支梁 · {colCount} 支柱
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 leading-relaxed">
          <div className="space-y-3">
            <div>
              <div className="text-[#ffff00] font-semibold mb-1">一、設計規範與載重基準</div>
              <ul className="space-y-1 text-[#00ff00] text-[11.5px] pl-3">
                <li>1. 內政部《建築物混凝土結構設計規範》（民國 112 年修訂版）。</li>
                <li>2. 內政部《建築物耐震設計規範及解說》，本構架採 {params.seismicClass} 耐震標準配筋。</li>
                <li>3. 設計來源：{model.metadata.designCode}（共 {model.loadCases.length} 組載重組合）。</li>
              </ul>
            </div>

            <div>
              <div className="text-[#ffff00] font-semibold mb-1">二、構造材料規定</div>
              <ul className="space-y-1 text-[#00ff00] text-[11.5px] pl-3">
                <li>
                  1. 混凝土 28 天設計抗壓強度：
                  {perStoryFcSummary ? perStoryFcSummary : `f'c = ${params.fc} kgf/cm²`}。
                </li>
                <li>2. 竹節鋼筋符合 CNS 560 規定：主筋 fy = {params.fy} kgf/cm²、箍筋 fys = {params.fyt} kgf/cm²。</li>
                <li>3. 梁柱淨保護層厚度除圖面另有註明外，採 {params.cover.toFixed(1)} cm（接觸土壤處採 7.5 cm）。</li>
              </ul>
            </div>

            <div>
              <div className="text-[#ffff00] font-semibold mb-1">三、耐震配筋細則與彎鉤</div>
              <ul className="space-y-1 text-[#00ff00] text-[11.5px] pl-3">
                <li>1. 第一個閉合箍筋距支承構材面不得大於 5 cm。</li>
                <li>
                  2. 在距梁端 2h 閉合箍筋之範圍內，其主鋼筋及每隔一根主鋼筋，均須以閉合箍筋之轉角或繫筋之彎鉤作橫向支撐，閉合箍筋之內轉角不得大於 135°；主鋼筋無橫向支承者至有橫向支承者之淨距不得大於 15 cm。
                </li>
                <li>
                  3. 柱閉合箍筋兩端須設 135° 標準耐震彎鉤；梁採兩片式耐震箍筋（U 型箍筋兩端 135° 彎鉤＋上蓋筋一端 135°、一端 90° 彎鉤）；梁垂直繫筋一律採上端 135° 彎鉤、下端 90° 彎鉤勾掛下層主筋，柱繫筋採一端 135°、另一端 90° 彎鉤交錯配置，延伸長度 ≥ max(6db, 7.5 cm)。
                </li>
                <li>4. 梁頂層主筋錨定於邊柱時須設 90° 向下標準彎鉤，伸入柱核心區並滿足 Ldh 規定。</li>
                <li>5. 柱端圍束區 lo = max(Ln/6, 柱大邊, 50 cm)，每隔一根主筋受支撐且水平支撐間距 hx ≤ 35 cm、無支承淨距 ≤ 15 cm。</li>
                <li>
                  6. 鋼筋最小淨間距（規範 25.2.1～25.2.3，dagg = {getMaxAggSizeCm(params).toFixed(2)} cm，並計入規範 25.3.2 箍筋轉角內彎半徑內縮量）：梁同層水平淨間距 ≥ max(2.5 cm, db, 4/3 dagg)，排不下自動排第二排並直接對齊下層主筋、層間淨距 ≥ 2.5 cm；柱縱向主筋淨距 ≥ max(4.0 cm, 1.5 db, 4/3 dagg)，外排排不下自動排內排。
                </li>
              </ul>
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-[#ffff00] font-semibold">四、CNS 560 竹節鋼筋規格對照表</div>
            <div className="overflow-x-auto border border-emerald-500/40 rounded">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="border-b border-emerald-500/40 text-[#00ffff]">
                    <th className="py-1.5 px-2.5">公制標稱</th>
                    <th className="py-1.5 px-2.5">英制號數</th>
                    <th className="py-1.5 px-2.5 text-right">標稱直徑 db (cm)</th>
                    <th className="py-1.5 px-2.5 text-right">斷面積 Ab (cm²)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-900/60 text-[#00ff00]">
                  {CNS_REBAR_TABLE.map((bar) => (
                    <tr key={bar.size}>
                      <td className="py-1 px-2.5 font-semibold">{bar.metricName}</td>
                      <td className="py-1 px-2.5 text-slate-300">{bar.size}</td>
                      <td className="py-1 px-2.5 text-right tabular-nums">{bar.db.toFixed(3)}</td>
                      <td className="py-1 px-2.5 text-right tabular-nums">{bar.area.toFixed(3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pt-1 text-[11px] text-[#00ffff]">
              圖集清單統計：平面圖 {catalog.plans.length} 張 · 立面圖 {catalog.elevations.length} 張 ·
              大梁縱向配筋表 {catalog.girderSheets.length} 張 · 柱斷面表 {catalog.columnSheets.length} 張
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * 2. 平面圖 (CAD Structural Framing Plan per Story)
 */
export const StructuralPlanCadView: React.FC<{
  model: StructuralModel;
  catalog: DrawingCatalog;
  plan: PlanSheetItem;
  onInspectFrame: (frame: FrameDef) => void;
  onLocateIn3D: (frameId: string) => void;
}> = ({ model, catalog, plan, onInspectFrame, onLocateIn3D }) => {
  const [hoveredFrameId, setHoveredFrameId] = useState<string | null>(null);
  const [pickedFrameId, setPickedFrameId] = useState<string | null>(null);

  const nodeMap = useMemo(
    () => new Map<string, NodeDef>(model.nodes.map((n) => [n.id, n])),
    [model.nodes]
  );

  const storyBeams = useMemo(
    () => model.frames.filter((f) => f.type === 'beam' && f.story === plan.story),
    [model.frames, plan.story]
  );
  const storyCols = useMemo(
    () => getColumnsForPlanStory(model, plan.story, plan.elevation),
    [model, plan.story, plan.elevation]
  );

  const pickedFrame = useMemo(
    () =>
      pickedFrameId
        ? storyBeams.find((f) => f.id === pickedFrameId) ||
          storyCols.find((f) => f.id === pickedFrameId) ||
          null
        : null,
    [pickedFrameId, storyBeams, storyCols]
  );

  const orthoXAxes = useMemo(
    () => catalog.xAxes.filter((a) => !a.isSkewed),
    [catalog.xAxes]
  );
  const orthoYAxes = useMemo(
    () => catalog.yAxes.filter((a) => !a.isSkewed),
    [catalog.yAxes]
  );
  const skewedAxes = useMemo(
    () => [...catalog.xAxes, ...catalog.yAxes].filter((a) => a.isSkewed),
    [catalog.xAxes, catalog.yAxes]
  );

  // Plan bounding box (orthogonal axes + skewed axis extents + story frames)
  const bounds = useMemo(() => {
    const xs: number[] = orthoXAxes.map((a) => a.coord);
    const ys: number[] = orthoYAxes.map((a) => a.coord);
    for (const sk of skewedAxes) {
      xs.push(sk.originX + sk.sMin * sk.dirX, sk.originX + sk.sMax * sk.dirX);
      ys.push(sk.originY + sk.sMin * sk.dirY, sk.originY + sk.sMax * sk.dirY);
    }
    for (const f of [...storyBeams, ...storyCols]) {
      const nI = nodeMap.get(f.nodeI);
      const nJ = nodeMap.get(f.nodeJ);
      if (nI) {
        xs.push(nI.x);
        ys.push(nI.y);
      }
      if (nJ) {
        xs.push(nJ.x);
        ys.push(nJ.y);
      }
    }
    const minX = xs.length ? Math.min(...xs) : 0;
    const maxX = xs.length ? Math.max(...xs) : 20;
    const minY = ys.length ? Math.min(...ys) : 0;
    const maxY = ys.length ? Math.max(...ys) : 16;
    return {
      minX,
      maxX,
      minY,
      maxY,
      spanX: Math.max(maxX - minX, 4),
      spanY: Math.max(maxY - minY, 4),
    };
  }, [orthoXAxes, orthoYAxes, skewedAxes, storyBeams, storyCols, nodeMap]);

  const svgW = 1120;
  const svgH = 740;
  const padL = 110;
  const padR = 96;
  const padT = 110;
  const padB = 88;
  const drawW = svgW - padL - padR;
  const drawH = svgH - padT - padB;
  const scale = Math.min(drawW / bounds.spanX, drawH / bounds.spanY);
  const offX = padL + (drawW - bounds.spanX * scale) / 2;
  const offY = padT + (drawH - bounds.spanY * scale) / 2;

  const toX = (x: number) => offX + (x - bounds.minX) * scale;
  // Architectural plan: Y increases upward on screen
  const toY = (y: number) => offY + (bounds.maxY - y) * scale;

  const colNodeCoordKeys = useMemo(() => {
    const set = new Set<string>();
    for (const c of storyCols) {
      const nI = nodeMap.get(c.nodeI);
      const nJ = nodeMap.get(c.nodeJ);
      if (nI) set.add(`${Math.round(nI.x * 2)}:${Math.round(nI.y * 2)}`);
      if (nJ) set.add(`${Math.round(nJ.x * 2)}:${Math.round(nJ.y * 2)}`);
    }
    return set;
  }, [storyCols, nodeMap]);

  // Precompute top X-bubble layout so closely spaced axes (e.g. X1/X2 at 120cm) stagger cleanly
  const xBubbleLayout = useMemo(() => {
    const baseY = padT - 34;
    let prevRightX = -Infinity;
    let prevStaggered = false;
    return orthoXAxes.map((ax) => {
      const gx = toX(ax.coord);
      const r = 13;
      const needsStagger = !prevStaggered && gx - r < prevRightX + 4;
      const cy = needsStagger ? baseY - 24 : baseY;
      prevStaggered = needsStagger;
      prevRightX = gx + r;
      return { ax, gx, cy, r };
    });
  }, [orthoXAxes, bounds.minX, offX, scale]);

  return (
    <div className="rounded-lg bg-[#111827] border border-slate-800/90 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-sm font-semibold text-slate-100">{plan.label}</span>
          <span className="text-xs font-mono text-slate-400">
            EL. +{plan.elevation.toFixed(2)}m · 層高 {plan.height.toFixed(2)}m · 梁 {storyBeams.length} 支 · 柱 {storyCols.length} 支
          </span>
        </div>
        {pickedFrame && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-cyan-300">
              已選：{formatStoryMemberLabel(pickedFrame.story, pickedFrame.label)} ({pickedFrame.section}
              {pickedFrame.type === 'column'
                ? (() => {
                    const o = getColumnPlanScheduleOrientation(pickedFrame);
                    return ` · X(${o.localAxisX})/Y(${o.localAxisY}) β=${Number(o.betaAngleDeg.toFixed(1))}°`;
                  })()
                : ''}
              )
            </span>
            <button
              type="button"
              onClick={() => onInspectFrame(pickedFrame)}
              className="px-2.5 py-1 text-xs font-semibold rounded bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors"
            >
              檢視配筋詳圖
            </button>
            <button
              type="button"
              onClick={() => onLocateIn3D(pickedFrame.id)}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-slate-800 text-slate-200 hover:bg-slate-700"
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>3D</span>
            </button>
          </div>
        )}
      </div>

      <div className="rounded-md bg-black border border-slate-800 overflow-hidden">
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto block select-none bg-black">
          <rect x="0" y="0" width={svgW} height={svgH} fill="#000000" />

          {/* Grid Lines & Bubbles: Orthogonal X1..Xn (vertical lines) */}
          {xBubbleLayout.map(({ ax, gx, cy, r }, i) => {
            const yBot = svgH - padB + 22;
            const nextItem = xBubbleLayout[i + 1];
            const bayPx = nextItem ? nextItem.gx - gx : 0;
            return (
              <g key={`gx-${ax.id}`}>
                <line
                  x1={gx}
                  y1={cy + r}
                  x2={gx}
                  y2={yBot}
                  stroke="#334155"
                  strokeWidth="0.9"
                  strokeDasharray="8 4 2 4"
                />
                <circle cx={gx} cy={cy} r={r} fill="#000000" stroke="#00ffff" strokeWidth="1.2" />
                <text
                  x={gx}
                  y={cy + 4}
                  textAnchor="middle"
                  fill="#00ffff"
                  fontSize="11"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {ax.id}
                </text>
                {nextItem && (
                  <g>
                    <line
                      x1={gx}
                      y1={padT - 10}
                      x2={nextItem.gx}
                      y2={padT - 10}
                      stroke="#ffff00"
                      strokeWidth="0.85"
                    />
                    <line x1={gx} y1={padT - 14} x2={gx} y2={padT - 6} stroke="#ffff00" strokeWidth="0.85" />
                    <line
                      x1={nextItem.gx}
                      y1={padT - 14}
                      x2={nextItem.gx}
                      y2={padT - 6}
                      stroke="#ffff00"
                      strokeWidth="0.85"
                    />
                    <text
                      x={(gx + nextItem.gx) / 2}
                      y={padT - 15}
                      textAnchor="middle"
                      fill="#ffff00"
                      fontSize={bayPx < 36 ? '9' : '10.5'}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {Math.round((nextItem.ax.coord - ax.coord) * 100)}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Grid Lines & Bubbles: Orthogonal Y1..Yk (horizontal lines) */}
          {orthoYAxes.map((ax, i) => {
            const gy = toY(ax.coord);
            const xLeft = padL - 56;
            const xRight = svgW - padR + 24;
            const nextAx = orthoYAxes[i + 1];
            return (
              <g key={`gy-${ax.id}`}>
                <line
                  x1={xLeft + 14}
                  y1={gy}
                  x2={xRight}
                  y2={gy}
                  stroke="#334155"
                  strokeWidth="0.9"
                  strokeDasharray="8 4 2 4"
                />
                <circle cx={xLeft} cy={gy} r={13} fill="#000000" stroke="#00ffff" strokeWidth="1.2" />
                <text
                  x={xLeft}
                  y={gy + 4}
                  textAnchor="middle"
                  fill="#00ffff"
                  fontSize="11"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {ax.id}
                </text>
                {nextAx && (
                  <g>
                    <line
                      x1={padL - 26}
                      y1={gy}
                      x2={padL - 26}
                      y2={toY(nextAx.coord)}
                      stroke="#ffff00"
                      strokeWidth="0.85"
                    />
                    <line x1={padL - 30} y1={gy} x2={padL - 22} y2={gy} stroke="#ffff00" strokeWidth="0.85" />
                    <line
                      x1={padL - 30}
                      y1={toY(nextAx.coord)}
                      x2={padL - 22}
                      y2={toY(nextAx.coord)}
                      stroke="#ffff00"
                      strokeWidth="0.85"
                    />
                    <text
                      x={padL - 31}
                      y={(gy + toY(nextAx.coord)) / 2 + 4}
                      textAnchor="end"
                      fill="#ffff00"
                      fontSize="10.5"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {Math.round((nextAx.coord - ax.coord) * 100)}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Skewed Grid Lines & Bubbles (e.g. Y5, Y6 sloped axes) */}
          {skewedAxes.map((ax) => {
            const extStart = 0.8;
            const extEnd = 1.9;
            const sx1 = toX(ax.originX + (ax.sMin - extStart) * ax.dirX);
            const sy1 = toY(ax.originY + (ax.sMin - extStart) * ax.dirY);
            const sx2 = toX(ax.originX + (ax.sMax + extEnd) * ax.dirX);
            const sy2 = toY(ax.originY + (ax.sMax + extEnd) * ax.dirY);
            const bCx = Math.max(24, Math.min(svgW - 22, sx2));
            const bCy = Math.max(24, Math.min(svgH - 42, sy2));
            return (
              <g key={`gskew-${ax.id}`}>
                <line
                  x1={sx1}
                  y1={sy1}
                  x2={bCx}
                  y2={bCy}
                  stroke="#0e7490"
                  strokeWidth="1"
                  strokeDasharray="8 4 2 4"
                />
                <circle cx={bCx} cy={bCy} r={13} fill="#000000" stroke="#22d3ee" strokeWidth="1.25" />
                <text
                  x={bCx}
                  y={bCy + 4}
                  textAnchor="middle"
                  fill="#22d3ee"
                  fontSize="11"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {ax.id}
                </text>
              </g>
            );
          })}

          {/* Beams (Magenta = Girder, Cyan = Secondary Beam) */}
          {storyBeams.map((bf) => {
            const nI = nodeMap.get(bf.nodeI);
            const nJ = nodeMap.get(bf.nodeJ);
            if (!nI || !nJ) return null;
            const x1 = toX(nI.x);
            const y1 = toY(nI.y);
            const x2 = toX(nJ.x);
            const y2 = toY(nJ.y);
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2;
            const dx = x2 - x1;
            const dy = y2 - y1;
            const len = Math.hypot(dx, dy);
            if (len < 1) return null;
            const sec = getActualMemberSectionCm(bf);
            const halfW = Math.max(2.5, Math.min(7, (sec.b / 100) * scale * 0.5));
            const nx = (-dy / len) * halfW;
            const ny = (dx / len) * halfW;

            const touchesCol =
              colNodeCoordKeys.has(`${Math.round(nI.x * 2)}:${Math.round(nI.y * 2)}`) ||
              colNodeCoordKeys.has(`${Math.round(nJ.x * 2)}:${Math.round(nJ.y * 2)}`);
            const isSel = pickedFrameId === bf.id;
            const isHov = hoveredFrameId === bf.id;
            const strokeColor = isSel
              ? '#00ff00'
              : isHov
                ? '#ffffff'
                : touchesCol
                  ? '#ff00ff'
                  : '#00ffff';

            let angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
            if (angleDeg > 90) angleDeg -= 180;
            if (angleDeg < -90) angleDeg += 180;
            const shortLbl = bf.label.replace(new RegExp(`^${plan.story}-`, 'i'), '');

            return (
              <g
                key={bf.id}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredFrameId(bf.id)}
                onMouseLeave={() => setHoveredFrameId(null)}
                onClick={() => setPickedFrameId(bf.id)}
                onDoubleClick={() => onInspectFrame(bf)}
              >
                {/* Beam twin outline */}
                <line
                  x1={x1 + nx}
                  y1={y1 + ny}
                  x2={x2 + nx}
                  y2={y2 + ny}
                  stroke={strokeColor}
                  strokeWidth={isSel || isHov ? 2.1 : 1.25}
                />
                <line
                  x1={x1 - nx}
                  y1={y1 - ny}
                  x2={x2 - nx}
                  y2={y2 - ny}
                  stroke={strokeColor}
                  strokeWidth={isSel || isHov ? 2.1 : 1.25}
                />
                {/* Invisible wider hit target */}
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="transparent"
                  strokeWidth="14"
                />
                {len > 55 && (
                  <text
                    x={mx}
                    y={my - halfW - 4}
                    textAnchor="middle"
                    fill="#00ff00"
                    fontSize="9.5"
                    fontFamily="JetBrains Mono, monospace"
                    transform={`rotate(${angleDeg.toFixed(1)}, ${mx}, ${my})`}
                  >
                    {shortLbl} ({sec.b}x{sec.h})
                  </text>
                )}
              </g>
            );
          })}

          {/* Columns (Yellow solid/outlined squares; slanted columns anchored at plan elevation node with dashed lean line) */}
          {storyCols.map((cf) => {
            const nI = nodeMap.get(cf.nodeI);
            const nJ = nodeMap.get(cf.nodeJ);
            if (!nI || !nJ) return null;
            const nTop = nI.z >= nJ.z ? nI : nJ;
            const nBot = nI.z >= nJ.z ? nJ : nI;
            const isSlanted = Math.hypot(nTop.x - nBot.x, nTop.y - nBot.y) > 0.05;
            const anchorNode =
              Math.abs(nBot.z - plan.elevation) <= Math.abs(nTop.z - plan.elevation)
                ? nBot
                : nTop;
            const farNode = anchorNode === nBot ? nTop : nBot;
            const cx = toX(anchorNode.x);
            const cy = toY(anchorNode.y);
            const bx = toX(farNode.x);
            const by = toY(farNode.y);
            const sec = getActualMemberSectionCm(cf);
            // Midas Gen column orientation in Plan XY:
            // At Beta = 0°: H (sec.h, Local z = Size[0]) lies along Global X (horizontal),
            //               B (sec.b, Local y = Size[1]) lies along Global Y (vertical).
            // Rotated CCW by Beta Angle in Plan XY (svgRotateDeg in SVG coordinates).
            const planOrient = getColumnPlanOrientation(nI, nJ, cf.betaAngleDeg ?? 0);
            const cw = Math.max(9, Math.min(30, (sec.h / 100) * scale));
            const ch = Math.max(9, Math.min(30, (sec.b / 100) * scale));
            const rotAnchor =
              planOrient.svgRotateDeg !== 0
                ? `rotate(${planOrient.svgRotateDeg}, ${cx.toFixed(1)}, ${cy.toFixed(1)})`
                : undefined;
            const rotFar =
              planOrient.svgRotateDeg !== 0
                ? `rotate(${planOrient.svgRotateDeg}, ${bx.toFixed(1)}, ${by.toFixed(1)})`
                : undefined;
            const isSel = pickedFrameId === cf.id;
            const isHov = hoveredFrameId === cf.id;
            const shortLbl = stripStoryPrefixFromLabel(
              cf.story,
              stripStoryPrefixFromLabel(plan.story, cf.label)
            );
            const labelOffsetR = Math.max(cw, ch) / 2;

            return (
              <g
                key={cf.id}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredFrameId(cf.id)}
                onMouseLeave={() => setHoveredFrameId(null)}
                onClick={() => setPickedFrameId(cf.id)}
                onDoubleClick={() => onInspectFrame(cf)}
              >
                {isSlanted && (
                  <>
                    <line
                      x1={bx}
                      y1={by}
                      x2={cx}
                      y2={cy}
                      stroke="#f59e0b"
                      strokeWidth="1.4"
                      strokeDasharray="4 3"
                    />
                    <rect
                      x={bx - cw / 2}
                      y={by - ch / 2}
                      width={cw}
                      height={ch}
                      transform={rotFar}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth="1"
                      strokeDasharray="3 2"
                    />
                  </>
                )}
                <rect
                  x={cx - cw / 2}
                  y={cy - ch / 2}
                  width={cw}
                  height={ch}
                  transform={rotAnchor}
                  fill={isSel ? '#00ff00' : '#ffff00'}
                  fillOpacity={isSel ? 0.5 : 0.28}
                  stroke={isSel ? '#00ff00' : isHov ? '#ffffff' : '#ffff00'}
                  strokeWidth={isSel || isHov ? 2.2 : 1.4}
                />
                <text
                  x={cx + labelOffsetR + 4}
                  y={cy + labelOffsetR + 10}
                  textAnchor="start"
                  fill="#ffff00"
                  fontSize="9.5"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {isSlanted ? `${shortLbl}(斜)` : shortLbl}
                </text>
              </g>
            );
          })}

          {/* Bottom Centered Cyan Underlined Drawing Title */}
          <text
            x={svgW / 2}
            y={svgH - 28}
            textAnchor="middle"
            fill="#00ffff"
            fontSize="18"
            fontWeight="600"
            fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
          >
            {plan.label} (EL. +{plan.elevation.toFixed(2)}m)
          </text>
          <line
            x1={svgW / 2 - 140}
            y1={svgH - 22}
            x2={svgW / 2 + 140}
            y2={svgH - 22}
            stroke="#00ffff"
            strokeWidth="1.2"
          />
        </svg>
      </div>
      <div className="text-[11px] text-slate-400">
        提示：單擊平面圖上任一梁或柱即可檢視構件資訊，雙擊可直接跳轉至該構件之配筋詳圖。
      </div>
    </div>
  );
};

/**
 * 3. 立面圖 (CAD Column-Line Frame Elevation View)
 */
export const FrameElevationCadView: React.FC<{
  model: StructuralModel;
  catalog: DrawingCatalog;
  elevation: ElevationSheetItem;
  onInspectFrame: (frame: FrameDef) => void;
  onLocateIn3D: (frameId: string) => void;
}> = ({ model, catalog, elevation, onInspectFrame, onLocateIn3D }) => {
  const [pickedFrameId, setPickedFrameId] = useState<string | null>(null);
  const [hoveredFrameId, setHoveredFrameId] = useState<string | null>(null);

  const nodeMap = useMemo(
    () => new Map<string, NodeDef>(model.nodes.map((n) => [n.id, n])),
    [model.nodes]
  );

  // Frames belonging to this grid line (computed accurately in extractModelGridAxes, incl. sloped axes & slanted columns)
  const axisFrames = useMemo(() => {
    if (elevation.frameIds && elevation.frameIds.length > 0) {
      const idSet = new Set(elevation.frameIds);
      return model.frames.filter((f) => idSet.has(f.id));
    }
    return model.frames.filter((f) => {
      const nI = nodeMap.get(f.nodeI);
      const nJ = nodeMap.get(f.nodeJ);
      if (!nI || !nJ) return false;
      return (
        pointDistToAxis(nI.x, nI.y, elevation) <= GRID_TOL_M &&
        pointDistToAxis(nJ.x, nJ.y, elevation) <= GRID_TOL_M
      );
    });
  }, [model.frames, nodeMap, elevation]);

  const getHoriz = (n: NodeDef) => projectPointOnAxis(n.x, n.y, elevation);

  // Intersect this elevation axis with all perpendicular/crossing axes (incl. sloped Y5/Y6!)
  // and keep only grid lines that actually intersect within this elevation's span.
  const perpMarkers = useMemo(() => {
    const otherAxes = elevation.direction === 'X' ? catalog.yAxes : catalog.xAxes;
    const frameHs: number[] = [];
    for (const f of axisFrames) {
      const nI = nodeMap.get(f.nodeI);
      const nJ = nodeMap.get(f.nodeJ);
      if (nI) frameHs.push(projectPointOnAxis(nI.x, nI.y, elevation));
      if (nJ) frameHs.push(projectPointOnAxis(nJ.x, nJ.y, elevation));
    }
    const hasFrames = frameHs.length > 0;
    const fMin = hasFrames ? Math.min(...frameHs) : elevation.sMin;
    const fMax = hasFrames ? Math.max(...frameHs) : elevation.sMax;

    const rawHits: Array<{ s: number; id: string; isSkewed: boolean }> = [];
    for (const oax of otherAxes) {
      const hit = intersectGridAxes(elevation, oax);
      if (!hit) continue;
      const onOtherSpan = hit.s2 >= oax.sMin - 0.6 && hit.s2 <= oax.sMax + 0.6;
      const onThisSpan = !hasFrames || (hit.s1 >= fMin - 0.6 && hit.s1 <= fMax + 0.6);
      if (onOtherSpan && onThisSpan) {
        rawHits.push({ s: hit.s1, id: oax.id, isSkewed: Boolean(oax.isSkewed) });
      }
    }

    rawHits.sort((a, b) => a.s - b.s);

    // Merge coincident intersections (e.g. Y1/Y5 at X3, Y2/Y6 at X4)
    const merged: Array<{ s: number; ids: string[]; label: string; isSkewed: boolean }> = [];
    for (const h of rawHits) {
      const last = merged[merged.length - 1];
      if (last && Math.abs(h.s - last.s) <= 0.25) {
        if (!last.ids.includes(h.id)) {
          last.ids.push(h.id);
          last.label = last.ids.join('/');
          last.isSkewed = last.isSkewed || h.isSkewed;
        }
      } else {
        merged.push({ s: h.s, ids: [h.id], label: h.id, isSkewed: h.isSkewed });
      }
    }
    return merged;
  }, [elevation, catalog.xAxes, catalog.yAxes, axisFrames, nodeMap]);

  const bounds = useMemo(() => {
    const hs: number[] = perpMarkers.map((m) => m.s);
    const zs: number[] = catalog.storiesTopDown.map((s) => s.elevation);
    for (const f of axisFrames) {
      const nI = nodeMap.get(f.nodeI);
      const nJ = nodeMap.get(f.nodeJ);
      if (nI) {
        hs.push(projectPointOnAxis(nI.x, nI.y, elevation));
        zs.push(nI.z);
      }
      if (nJ) {
        hs.push(projectPointOnAxis(nJ.x, nJ.y, elevation));
        zs.push(nJ.z);
      }
    }
    if (zs.length === 0) zs.push(0);
    const minH = hs.length ? Math.min(...hs) : 0;
    const maxH = hs.length ? Math.max(...hs) : 20;
    const minZ = Math.min(...zs);
    const maxZ = Math.max(...zs);
    return {
      minH,
      maxH,
      minZ,
      maxZ,
      spanH: Math.max(maxH - minH, 4),
      spanZ: Math.max(maxZ - minZ, 4),
    };
  }, [perpMarkers, catalog.storiesTopDown, axisFrames, nodeMap, elevation]);

  const svgW = 1120;
  const svgH = 740;
  const padL = 136;
  const padR = 72;
  const padT = 112;
  const padB = 84;
  const drawW = svgW - padL - padR;
  const drawH = svgH - padT - padB;
  const scale = Math.min(drawW / bounds.spanH, drawH / bounds.spanZ);
  const offX = padL + (drawW - bounds.spanH * scale) / 2;
  const offY = padT + (drawH - bounds.spanZ * scale) / 2;

  const toX = (h: number) => offX + (h - bounds.minH) * scale;
  const toY = (z: number) => offY + (bounds.maxZ - z) * scale;

  // Precompute top bubble layout with smart staggering for narrow bays (e.g. X1/X2 at 120cm)
  const bubbleLayout = useMemo(() => {
    const baseY = padT - 34;
    let prevRightX = -Infinity;
    let prevStaggered = false;
    return perpMarkers.map((m) => {
      const gx = toX(m.s);
      const w = m.ids.length > 1 ? Math.max(32, m.label.length * 7.2 + 12) : 26;
      const halfW = w / 2;
      const needsStagger = !prevStaggered && gx - halfW < prevRightX + 5;
      const cy = needsStagger ? baseY - 24 : baseY;
      prevStaggered = needsStagger;
      prevRightX = gx + halfW;
      return { marker: m, gx, cy, w, halfW };
    });
  }, [perpMarkers, bounds.minH, offX, scale]);

  const hasStoryAtBase = useMemo(
    () => catalog.storiesTopDown.some((st) => Math.abs(st.elevation - bounds.minZ) < 0.05),
    [catalog.storiesTopDown, bounds.minZ]
  );

  const pickedFrame = useMemo(
    () => (pickedFrameId ? axisFrames.find((f) => f.id === pickedFrameId) || null : null),
    [pickedFrameId, axisFrames]
  );

  const beamFrames = axisFrames.filter((f) => f.type === 'beam');
  const colFrames = axisFrames.filter((f) => f.type === 'column');

  const axisSubtitle = elevation.isSkewed
    ? `斜軸 ${elevation.angleDeg?.toFixed(1) ?? '0.0'}° · 投影長 ${(elevation.sMax - elevation.sMin).toFixed(2)}m · 梁 ${beamFrames.length} 支 · 柱 ${colFrames.length} 支`
    : `${elevation.direction} = ${elevation.coord.toFixed(2)}m · 梁 ${beamFrames.length} 支 · 柱 ${colFrames.length} 支`;

  const bottomTitle = elevation.isSkewed
    ? elevation.label
    : `${elevation.label} (${elevation.direction}=${elevation.coord.toFixed(2)}m)`;

  return (
    <div className="rounded-lg bg-[#111827] border border-slate-800/90 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-sm font-semibold text-slate-100">{elevation.label}</span>
          <span className="text-xs font-mono text-slate-400">{axisSubtitle}</span>
        </div>
        {pickedFrame && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-cyan-300">
              已選：{formatStoryMemberLabel(pickedFrame.story, pickedFrame.label)} ({pickedFrame.section})
            </span>
            <button
              type="button"
              onClick={() => onInspectFrame(pickedFrame)}
              className="px-2.5 py-1 text-xs font-semibold rounded bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors"
            >
              檢視配筋詳圖
            </button>
            <button
              type="button"
              onClick={() => onLocateIn3D(pickedFrame.id)}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-slate-800 text-slate-200 hover:bg-slate-700"
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>3D</span>
            </button>
          </div>
        )}
      </div>

      <div className="rounded-md bg-black border border-slate-800 overflow-hidden">
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto block select-none bg-black">
          <rect x="0" y="0" width={svgW} height={svgH} fill="#000000" />

          {/* Vertical Grid Lines, Crossing Bubbles & Bay Spacing Dimensions */}
          {bubbleLayout.map(({ marker, gx, cy, w, halfW }, idx) => {
            const nextItem = bubbleLayout[idx + 1];
            const bayPx = nextItem ? nextItem.gx - gx : 0;
            const bayCm = nextItem ? Math.round((nextItem.marker.s - marker.s) * 100) : 0;
            const strokeColor = marker.isSkewed ? '#22d3ee' : '#00ffff';
            return (
              <g key={`el-gx-${marker.label}-${idx}`}>
                <line
                  x1={gx}
                  y1={cy + 13}
                  x2={gx}
                  y2={toY(bounds.minZ) + 14}
                  stroke="#334155"
                  strokeWidth="0.9"
                  strokeDasharray="8 4 2 4"
                />
                {marker.ids.length > 1 ? (
                  <rect
                    x={gx - halfW}
                    y={cy - 13}
                    width={w}
                    height={26}
                    rx={13}
                    fill="#000000"
                    stroke={strokeColor}
                    strokeWidth="1.2"
                  />
                ) : (
                  <circle
                    cx={gx}
                    cy={cy}
                    r={13}
                    fill="#000000"
                    stroke={strokeColor}
                    strokeWidth="1.2"
                  />
                )}
                <text
                  x={gx}
                  y={cy + 4}
                  textAnchor="middle"
                  fill={strokeColor}
                  fontSize={marker.ids.length > 1 ? '10' : '11'}
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {marker.label}
                </text>
                {nextItem && bayCm > 0 && (
                  <g>
                    <line
                      x1={gx}
                      y1={padT - 10}
                      x2={nextItem.gx}
                      y2={padT - 10}
                      stroke="#ffff00"
                      strokeWidth="0.85"
                    />
                    <line x1={gx} y1={padT - 14} x2={gx} y2={padT - 6} stroke="#ffff00" strokeWidth="0.85" />
                    <line
                      x1={nextItem.gx}
                      y1={padT - 14}
                      x2={nextItem.gx}
                      y2={padT - 6}
                      stroke="#ffff00"
                      strokeWidth="0.85"
                    />
                    <text
                      x={(gx + nextItem.gx) / 2}
                      y={padT - 15}
                      textAnchor="middle"
                      fill="#ffff00"
                      fontSize={bayPx < 36 ? '9' : '10.5'}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {bayCm}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Horizontal Story Elevation Lines & Vertical Story Height Dimensions */}
          {catalog.storiesTopDown.map((st, idx) => {
            const sy = toY(st.elevation);
            const nextSt = catalog.storiesTopDown[idx + 1];
            const storyHcm = nextSt ? Math.round((st.elevation - nextSt.elevation) * 100) : 0;
            const nextSy = nextSt ? toY(nextSt.elevation) : sy;
            return (
              <g key={`el-st-${st.name}`}>
                <line
                  x1={padL - 38}
                  y1={sy}
                  x2={svgW - padR + 18}
                  y2={sy}
                  stroke="#1e293b"
                  strokeWidth="0.8"
                  strokeDasharray="6 4"
                />
                <text
                  x={padL - 52}
                  y={sy + 3}
                  textAnchor="end"
                  fill="#00ffff"
                  fontSize="11.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {st.name}
                </text>
                <text
                  x={padL - 52}
                  y={sy + 14}
                  textAnchor="end"
                  fill="#64748b"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  +{st.elevation.toFixed(1)}m
                </text>
                {nextSt && storyHcm > 0 && (
                  <g>
                    <line
                      x1={padL - 22}
                      y1={sy}
                      x2={padL - 22}
                      y2={nextSy}
                      stroke="#ffff00"
                      strokeWidth="0.8"
                    />
                    <line x1={padL - 26} y1={sy} x2={padL - 18} y2={sy} stroke="#ffff00" strokeWidth="0.8" />
                    <line
                      x1={padL - 26}
                      y1={nextSy}
                      x2={padL - 18}
                      y2={nextSy}
                      stroke="#ffff00"
                      strokeWidth="0.8"
                    />
                    <text
                      x={padL - 27}
                      y={(sy + nextSy) / 2 + 3.5}
                      textAnchor="end"
                      fill="#ffff00"
                      fontSize="9.5"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {storyHcm}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Ground / Base Line (avoid colliding GL / BASE label with an existing story at minZ) */}
          <g>
            <line
              x1={padL - 38}
              y1={toY(bounds.minZ)}
              x2={svgW - padR + 24}
              y2={toY(bounds.minZ)}
              stroke="#ffff00"
              strokeWidth="1.4"
            />
            {!hasStoryAtBase && (
              <text
                x={padL - 52}
                y={toY(bounds.minZ) + 4}
                textAnchor="end"
                fill="#ffff00"
                fontSize="11"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
              >
                GL / BASE
              </text>
            )}
          </g>

          {/* Columns (Yellow; true slanted polygon for in-plane slanted cols, dashed amber for out-of-plane slanted cols) */}
          {colFrames.map((cf) => {
            const nI = nodeMap.get(cf.nodeI);
            const nJ = nodeMap.get(cf.nodeJ);
            if (!nI || !nJ) return null;
            const nTop = nI.z >= nJ.z ? nI : nJ;
            const nBot = nI.z >= nJ.z ? nJ : nI;
            const xTop = toX(getHoriz(nTop));
            const yTop = toY(nTop.z);
            const xBot = toX(getHoriz(nBot));
            const yBot = toY(nBot.z);
            const dI = pointDistToAxis(nI.x, nI.y, elevation);
            const dJ = pointDistToAxis(nJ.x, nJ.y, elevation);
            const horizLean = Math.hypot(nJ.x - nI.x, nJ.y - nI.y);
            const isOutOfPlaneSlanted = horizLean > 0.05 && (dI > 0.12 || dJ > 0.12);
            const isInPlaneSlanted = !isOutOfPlaneSlanted && Math.abs(xTop - xBot) > 1.5;

            const colWAlongElevCm = getColumnWidthAlongAxisCm(cf, elevation.dirX, elevation.dirY);
            const wPx = Math.max(8, Math.min(24, (colWAlongElevCm / 100) * scale));
            const isSel = pickedFrameId === cf.id;
            const isHov = hoveredFrameId === cf.id;
            const baseStroke = isOutOfPlaneSlanted ? '#f59e0b' : '#ffff00';
            const strokeColor = isSel ? '#00ff00' : isHov ? '#ffffff' : baseStroke;
            const fillColor = isSel ? '#00ff00' : baseStroke;
            const fillOpacity = isSel ? 0.3 : isOutOfPlaneSlanted ? 0.09 : 0.16;
            const midX = (xTop + xBot) / 2;
            const midY = (yTop + yBot) / 2;
            const colTag = isInPlaneSlanted || isOutOfPlaneSlanted ? `${cf.section}(斜)` : cf.section;

            return (
              <g
                key={cf.id}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredFrameId(cf.id)}
                onMouseLeave={() => setHoveredFrameId(null)}
                onClick={() => setPickedFrameId(cf.id)}
                onDoubleClick={() => onInspectFrame(cf)}
              >
                {isInPlaneSlanted ? (
                  <polygon
                    points={`${(xTop - wPx / 2).toFixed(1)},${yTop.toFixed(1)} ${(xTop + wPx / 2).toFixed(1)},${yTop.toFixed(1)} ${(xBot + wPx / 2).toFixed(1)},${yBot.toFixed(1)} ${(xBot - wPx / 2).toFixed(1)},${yBot.toFixed(1)}`}
                    fill={fillColor}
                    fillOpacity={fillOpacity}
                    stroke={strokeColor}
                    strokeWidth={isSel || isHov ? 2.1 : 1.35}
                  />
                ) : (
                  <rect
                    x={midX - wPx / 2}
                    y={yTop}
                    width={wPx}
                    height={Math.max(4, yBot - yTop)}
                    fill={fillColor}
                    fillOpacity={fillOpacity}
                    stroke={strokeColor}
                    strokeWidth={isSel || isHov ? 2 : 1.2}
                    strokeDasharray={isOutOfPlaneSlanted ? '5 3' : undefined}
                  />
                )}
                {yBot - yTop > 28 && (
                  <text
                    x={midX + wPx / 2 + 4}
                    y={midY + 3}
                    textAnchor="start"
                    fill={baseStroke}
                    fontSize="8.8"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {colTag}
                  </text>
                )}
              </g>
            );
          })}

          {/* Beams (Magenta; true projected length along orthogonal or skewed axis) */}
          {beamFrames.map((bf) => {
            const nI = nodeMap.get(bf.nodeI);
            const nJ = nodeMap.get(bf.nodeJ);
            if (!nI || !nJ) return null;
            const hI = getHoriz(nI);
            const hJ = getHoriz(nJ);
            const leftN = hI <= hJ ? nI : nJ;
            const rightN = hI <= hJ ? nJ : nI;
            const x1 = toX(Math.min(hI, hJ));
            const x2 = toX(Math.max(hI, hJ));
            const y1 = toY(leftN.z);
            const y2 = toY(rightN.z);
            const isSlopedBeamZ = Math.abs(leftN.z - rightN.z) > 0.05;
            const sec = getActualMemberSectionCm(bf);
            const hPx = Math.max(7, Math.min(18, (sec.h / 100) * scale));
            const isSel = pickedFrameId === bf.id;
            const isHov = hoveredFrameId === bf.id;
            const shortLbl = bf.label.replace(new RegExp(`^${bf.story}-`, 'i'), '');
            const spanPx = x2 - x1;

            return (
              <g
                key={bf.id}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredFrameId(bf.id)}
                onMouseLeave={() => setHoveredFrameId(null)}
                onClick={() => setPickedFrameId(bf.id)}
                onDoubleClick={() => onInspectFrame(bf)}
              >
                {isSlopedBeamZ ? (
                  <polygon
                    points={`${x1.toFixed(1)},${y1.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)} ${x2.toFixed(1)},${(y2 + hPx).toFixed(1)} ${x1.toFixed(1)},${(y1 + hPx).toFixed(1)}`}
                    fill={isSel ? '#00ff00' : '#ff00ff'}
                    fillOpacity={isSel ? 0.35 : 0.18}
                    stroke={isSel ? '#00ff00' : isHov ? '#ffffff' : '#ff00ff'}
                    strokeWidth={isSel || isHov ? 2 : 1.25}
                  />
                ) : (
                  <rect
                    x={x1}
                    y={y1}
                    width={Math.max(4, spanPx)}
                    height={hPx}
                    fill={isSel ? '#00ff00' : '#ff00ff'}
                    fillOpacity={isSel ? 0.35 : 0.18}
                    stroke={isSel ? '#00ff00' : isHov ? '#ffffff' : '#ff00ff'}
                    strokeWidth={isSel || isHov ? 2 : 1.25}
                  />
                )}
                {spanPx > 54 ? (
                  <text
                    x={(x1 + x2) / 2}
                    y={(y1 + y2) / 2 - 4}
                    textAnchor="middle"
                    fill="#00ff00"
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {shortLbl} ({sec.b}x{sec.h})
                  </text>
                ) : spanPx > 24 ? (
                  <text
                    x={(x1 + x2) / 2}
                    y={(y1 + y2) / 2 - 4}
                    textAnchor="middle"
                    fill="#00ff00"
                    fontSize="8.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {shortLbl}
                  </text>
                ) : null}
              </g>
            );
          })}

          {/* Bottom Centered Cyan Underlined Drawing Title */}
          <text
            x={svgW / 2}
            y={svgH - 28}
            textAnchor="middle"
            fill="#00ffff"
            fontSize="18"
            fontWeight="600"
            fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
          >
            {bottomTitle}
          </text>
          <line
            x1={svgW / 2 - 165}
            y1={svgH - 22}
            x2={svgW / 2 + 165}
            y2={svgH - 22}
            stroke="#00ffff"
            strokeWidth="1.2"
          />
        </svg>
      </div>
      <div className="text-[11px] text-slate-400">
        提示：單擊立面圖上任一梁或柱即可檢視構件資訊，雙擊可直接開啟該構件配筋詳圖。
      </div>
    </div>
  );
};

/**
 * 4. 柱斷面表 (Taiwan RC Column Cross-Section Schedule Sheet)
 */
export const ColumnScheduleCadView: React.FC<{
  sheet: ColumnScheduleSheetItem;
  selectedFrameId: string | null;
  params: ConcreteDesignParams;
  onSelectColumnFrame: (frameId: string) => void;
  onExportScheduleDxf?: () => void;
}> = ({ sheet, selectedFrameId, params, onSelectColumnFrame, onExportScheduleDxf }) => {
  const STANDARD_COLS_PER_SHEET = 5;
  const numCols = Math.max(sheet.stacks.length, 1);
  const numRows = Math.max(sheet.stories.length, 1);
  const storyColW = 92;
  const colW = 248;
  const headerH = 66;
  const rowH = 172;
  const pad = 24;
  const tableW = storyColW + numCols * colW;
  const canvasCols = Math.max(numCols, STANDARD_COLS_PER_SHEET);
  const svgW = pad * 2 + storyColW + canvasCols * colW;
  const svgH = pad * 2 + headerH + numRows * rowH + 56;

  const sheetColDesigns = sheet.stacks.flatMap((st) =>
    Object.values(st.byStory).map((e) => e.design)
  );
  const colSheetFc = formatUniqueStrengthLabel(
    sheetColDesigns.map((d) => d.fc),
    params.fc
  );
  const colSheetFy = formatUniqueStrengthLabel(
    sheetColDesigns.map((d) => d.fy),
    params.fy
  );
  const colSheetFys = formatUniqueStrengthLabel(
    sheetColDesigns.map((d) => d.fyt),
    params.fyt
  );

  return (
    <div className="rounded-lg bg-[#111827] border border-slate-800/90 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-sm font-semibold text-slate-100">{sheet.label}</span>
          <span className="text-xs font-mono text-slate-400">
            柱編號 {sheet.rangeSummary} · 共 {sheet.stories.length} 層 · 含端部圍束區 / 中央非圍束區雙斷面 · 點擊任一柱斷面檢視 P-M 曲線與規範檢核
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="text-[11px] font-mono text-emerald-400">
            f&apos;c={colSheetFc} · fy={colSheetFy} · fys={colSheetFys} · {params.seismicClass}
          </span>
          {onExportScheduleDxf && (
            <button
              type="button"
              onClick={onExportScheduleDxf}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded bg-sky-500/15 border border-sky-500/40 text-sky-300 hover:bg-sky-500/25 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>匯出全部柱斷面 A1 .DXF</span>
            </button>
          )}
        </div>
      </div>

      <div className="rounded-md bg-black border border-slate-800 overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full min-w-[760px] h-auto block select-none bg-black"
        >
          <rect x="0" y="0" width={svgW} height={svgH} fill="#000000" />

          {/* Outer table border */}
          <rect
            x={pad}
            y={pad}
            width={tableW}
            height={headerH + numRows * rowH}
            fill="none"
            stroke="#00ff00"
            strokeWidth="1.5"
          />

          {/* Header row separator */}
          <line
            x1={pad}
            y1={pad + headerH}
            x2={pad + tableW}
            y2={pad + headerH}
            stroke="#00ff00"
            strokeWidth="1.3"
          />

          {/* Story column vertical separator */}
          <line
            x1={pad + storyColW}
            y1={pad}
            x2={pad + storyColW}
            y2={pad + headerH + numRows * rowH}
            stroke="#00ff00"
            strokeWidth="1.2"
          />

          <text
            x={pad + storyColW / 2}
            y={pad + headerH / 2 + 5}
            textAnchor="middle"
            fill="#00ffff"
            fontSize="14"
            fontWeight="700"
            fontFamily="'Noto Sans TC', sans-serif"
          >
            樓層 \ 柱號
          </text>

          {/* Column stack headers */}
          {sheet.stacks.map((stack, ci) => {
            const x0 = pad + storyColW + ci * colW;
            const axisX = stack.localAxisX ?? 'z';
            const axisY = stack.localAxisY ?? 'y';
            const betaDeg = Number((stack.betaAngleDeg ?? 0).toFixed(1));
            const isRotated = Math.abs(betaDeg % 180) > 0.5;
            const fullGridTitle =
              stack.gridTags && stack.gridTags.length > 1
                ? `${stack.stackId} 柱線位置（共 ${stack.gridTags.length} 處 · X(${axisX})/Y(${axisY}) β=${betaDeg}°）：${stack.gridTags.join(', ')}`
                : `${stack.stackId} 柱線 ${stack.gridTag} · X(${axisX})/Y(${axisY}) β=${betaDeg}°`;
            return (
              <g key={`ch-${stack.stackId}-${stack.gridTag}-${ci}`}>
                <title>{fullGridTitle}</title>
                {ci > 0 && (
                  <line
                    x1={x0}
                    y1={pad}
                    x2={x0}
                    y2={pad + headerH + numRows * rowH}
                    stroke="#00ff00"
                    strokeWidth="0.95"
                  />
                )}
                <text
                  x={x0 + colW / 2}
                  y={pad + 21}
                  textAnchor="middle"
                  fill="#00ffff"
                  fontSize="15"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {stack.stackId}
                </text>
                <text
                  x={x0 + colW / 2}
                  y={pad + 39}
                  textAnchor="middle"
                  fill="#ffff00"
                  fontSize="10.5"
                  fontFamily="JetBrains Mono, 'Noto Sans TC', monospace"
                >
                  柱線 {stack.gridTag}
                </text>
                <text
                  x={x0 + colW / 2}
                  y={pad + 55}
                  textAnchor="middle"
                  fill={isRotated ? '#f59e0b' : '#38bdf8'}
                  fontSize="9.8"
                  fontWeight={isRotated ? '700' : '500'}
                  fontFamily="JetBrains Mono, monospace"
                >
                  X({axisX})/Y({axisY}) · β={betaDeg}°
                </text>
              </g>
            );
          })}

          {/* Story rows & Column section cells */}
          {sheet.stories.map((storyName, ri) => {
            const y0 = pad + headerH + ri * rowH;
            return (
              <g key={`cr-${storyName}`}>
                {ri > 0 && (
                  <line
                    x1={pad}
                    y1={y0}
                    x2={pad + tableW}
                    y2={y0}
                    stroke="#00ff00"
                    strokeWidth="0.95"
                  />
                )}
                <text
                  x={pad + storyColW / 2}
                  y={y0 + rowH / 2 + 5}
                  textAnchor="middle"
                  fill="#00ffff"
                  fontSize="15"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {storyName}
                </text>

                {sheet.stacks.map((stack, ci) => {
                  const x0 = pad + storyColW + ci * colW;
                  const cell = stack.byStory[storyName];
                  if (!cell) {
                    return (
                      <text
                        key={`empty-${ci}`}
                        x={x0 + colW / 2}
                        y={y0 + rowH / 2 + 4}
                        textAnchor="middle"
                        fill="#475569"
                        fontSize="12"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        —
                      </text>
                    );
                  }

                  const { frame, design, memberIds } = cell;
                  const isSel =
                    selectedFrameId === frame.id ||
                    Boolean(selectedFrameId && memberIds?.includes(selectedFrameId));
                  const midStirrup = getColumnMidZoneStirrup(design);
                  const maxDim = Math.max(design.b, design.h, 60);
                  const secScale = 64 / maxDim;
                  const dw = design.b * secScale;
                  const dh = design.h * secScale;
                  const cxEnd = x0 + colW * 0.26;
                  const cxMid = x0 + colW * 0.74;
                  const sxEnd = cxEnd - dw / 2;
                  const sxMid = cxMid - dw / 2;
                  const sy = y0 + 38 + (66 - dh) / 2;
                  const barR = Math.max(1.8, (design.mainBar.db / 2) * secScale);
                  const swConc = Math.max(0.35, 0.55 * secScale);
                  const swHoop = Math.max(0.3, 0.45 * secScale);
                  const swTie = Math.max(0.28, 0.4 * secScale);

                  const colSteelEnd = buildColumnCrossSectionSteelGeometry({
                    b: design.b,
                    h: design.h,
                    cover: params.cover,
                    stirrupDb: design.stirrupBar.db,
                    mainDb: design.mainBar.db,
                    nx: design.nx,
                    ny: design.ny,
                    legsX: design.legsX,
                    legsY: design.legsY,
                    barCoords: design.barCoords,
                  });
                  const outerHoopEndPath = primitivesToSvgPath(
                    colSteelEnd.outerHoop,
                    sxEnd,
                    sy,
                    design.h,
                    secScale
                  );
                  const crosstiesEndPath =
                    colSteelEnd.crossties.length > 0
                      ? primitivesToSvgPath(colSteelEnd.crossties, sxEnd, sy, design.h, secScale)
                      : '';

                  const colSteelMid = buildColumnCrossSectionSteelGeometry({
                    b: design.b,
                    h: design.h,
                    cover: params.cover,
                    stirrupDb: midStirrup.stirrupBar.db,
                    mainDb: design.mainBar.db,
                    nx: design.nx,
                    ny: design.ny,
                    legsX: midStirrup.legsX,
                    legsY: midStirrup.legsY,
                    barCoords: design.barCoords,
                  });
                  const outerHoopMidPath = primitivesToSvgPath(
                    colSteelMid.outerHoop,
                    sxMid,
                    sy,
                    design.h,
                    secScale
                  );
                  const crosstiesMidPath =
                    colSteelMid.crossties.length > 0
                      ? primitivesToSvgPath(colSteelMid.crossties, sxMid, sy, design.h, secScale)
                      : '';

                  const zoneRenderList = [
                    {
                      key: 'end',
                      cx: cxEnd,
                      sx: sxEnd,
                      zoneLabel: `端部 lo=${design.loCm}`,
                      zoneColor: '#facc15',
                      outerPath: outerHoopEndPath,
                      tiesPath: crosstiesEndPath,
                      stirrupText: `${design.stirrupBar.metricName}@${design.stirrupSpacingEndCm}`,
                      legsText: `(${design.legsX}×${design.legsY}肢)`,
                    },
                    {
                      key: 'mid',
                      cx: cxMid,
                      sx: sxMid,
                      zoneLabel: '中央 非圍束',
                      zoneColor: '#38bdf8',
                      outerPath: outerHoopMidPath,
                      tiesPath: crosstiesMidPath,
                      stirrupText: `${midStirrup.stirrupBar.metricName}@${midStirrup.spacingCm}`,
                      legsText: `(${midStirrup.legsX}×${midStirrup.legsY}肢)`,
                    },
                  ];

                  return (
                    <g
                      key={`cell-${frame.id}`}
                      className="cursor-pointer"
                      onClick={() => onSelectColumnFrame(frame.id)}
                    >
                      <rect
                        x={x0 + 2}
                        y={y0 + 2}
                        width={colW - 4}
                        height={rowH - 4}
                        fill={isSel ? '#0284c7' : 'transparent'}
                        fillOpacity={isSel ? 0.22 : 0}
                        stroke={isSel ? '#38bdf8' : 'none'}
                        strokeWidth={isSel ? 1.5 : 0}
                      />

                      {/* Header: Section dimensions & Main longitudinal bars */}
                      <text
                        x={x0 + colW / 2}
                        y={y0 + 16}
                        textAnchor="middle"
                        fill="#00ffff"
                        fontSize="11"
                        fontWeight="700"
                        fontFamily="'Times New Roman', JetBrains Mono, serif"
                      >
                        {design.b}×{design.h} · {design.totalBars}-{design.mainBar.metricName}
                        {design.innerBarCount && design.innerBarCount > 0
                          ? ` (${design.totalBars - design.innerBarCount}+${design.innerBarCount})`
                          : ''}
                      </text>

                      {/* Center subtle dashed separator between End and Mid cross-sections */}
                      <line
                        x1={x0 + colW / 2}
                        y1={y0 + 24}
                        x2={x0 + colW / 2}
                        y2={y0 + 142}
                        stroke="#1e293b"
                        strokeWidth="0.8"
                        strokeDasharray="2 2"
                      />

                      {/* Dual Cross-Sections: End Zone (端部圍束區) & Mid Zone (中央非圍束區) */}
                      {zoneRenderList.map((z) => (
                        <g key={`${frame.id}-${z.key}`}>
                          <text
                            x={z.cx}
                            y={y0 + 31}
                            textAnchor="middle"
                            fill={z.zoneColor}
                            fontSize="9.5"
                            fontWeight="700"
                            fontFamily="'Noto Sans TC', JetBrains Mono, sans-serif"
                          >
                            {z.zoneLabel}
                          </text>
                          {/* Concrete outline (Yellow) */}
                          <rect
                            x={z.sx}
                            y={sy}
                            width={dw}
                            height={dh}
                            fill="none"
                            stroke="#ffff00"
                            strokeWidth={swConc}
                          />
                          {/* Seismic outer hoop (dual 135° hooks) + alternating 135°/90° crossties (Green) */}
                          <g
                            fill="none"
                            stroke="#00ff00"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d={z.outerPath} strokeWidth={swHoop} />
                            {z.tiesPath && <path d={z.tiesPath} strokeWidth={swTie} />}
                          </g>
                          {/* Main longitudinal bars (Red) */}
                          {design.barCoords.map((pt, bi) => (
                            <circle
                              key={bi}
                              cx={z.sx + pt.x * secScale}
                              cy={sy + (design.h - pt.y) * secScale}
                              r={barR}
                              fill="#ff0000"
                            />
                          ))}
                          {/* Zone stirrup callouts */}
                          <text
                            x={z.cx}
                            y={y0 + 121}
                            textAnchor="middle"
                            fill="#00ff00"
                            fontSize="10.2"
                            fontFamily="'Times New Roman', JetBrains Mono, serif"
                          >
                            {z.stirrupText}
                          </text>
                          <text
                            x={z.cx}
                            y={y0 + 134}
                            textAnchor="middle"
                            fill="#4ade80"
                            fontSize="9.2"
                            fontFamily="'Times New Roman', JetBrains Mono, serif"
                          >
                            {z.legsText}
                          </text>
                        </g>
                      ))}

                      {/* Footer: Steel ratio, P-M D/C & Midas Local Axis orientation */}
                      <text
                        x={x0 + colW / 2}
                        y={y0 + 157}
                        textAnchor="middle"
                        fill={design.allPassed ? '#94a3b8' : '#ef4444'}
                        fontSize="9.5"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        ρ={(design.rhoG * 100).toFixed(2)}% · D/C={design.pmUtilization.toFixed(2)} · X({design.localAxisX ?? 'z'})/Y({design.localAxisY ?? 'y'})
                        {design.betaAngleDeg ? ` β=${Number(design.betaAngleDeg.toFixed(0))}°` : ''}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* Sheet Title */}
          <text
            x={svgW / 2}
            y={svgH - 22}
            textAnchor="middle"
            fill="#00ffff"
            fontSize="18"
            fontWeight="600"
            fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
          >
            {sheet.label} ({sheet.rangeSummary})
          </text>
          <line
            x1={svgW / 2 - 120}
            y1={svgH - 16}
            x2={svgW / 2 + 120}
            y2={svgH - 16}
            stroke="#00ffff"
            strokeWidth="1.2"
          />
        </svg>
      </div>
    </div>
  );
};
