import React, { useMemo, useState } from 'react';
import {
  Activity,
  Anchor,
  ArrowDownToLine,
  ChevronDown,
  ChevronRight,
  Layers,
  Pencil,
  SquareStack,
  Waypoints,
} from 'lucide-react';
import type { ElementRole3D, Fem3DAnalysisResult, Model3D } from '../types/fem3d';
import { getStoryElevations, getStoryLabel } from '../engine/midasModelOps';
import type { MidasCommandId } from './MidasRibbonBar';

interface MidasWorksTreeProps {
  model: Model3D;
  result: Fem3DAnalysisResult | null;
  selectedNodeIds: string[];
  selectedElementIds: string[];
  onChangeSelection: (nodeIds: string[], elementIds: string[]) => void;
  onOpenCommand: (cmd: MidasCommandId) => void;
}

export const MidasWorksTree: React.FC<MidasWorksTreeProps> = ({
  model,
  result,
  selectedNodeIds,
  selectedElementIds,
  onChangeSelection,
  onOpenCommand,
}) => {
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    geometry: true,
    properties: true,
    boundaries: true,
    loads: true,
    spectrum: true,
  });

  const toggleGroup = (key: string) =>
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));

  const storyElevations = useMemo(() => getStoryElevations(model.nodes), [model.nodes]);

  const roleGroups = useMemo(() => {
    const map: Record<ElementRole3D, string[]> = { column: [], beam: [], brace: [] };
    for (const el of model.elements) {
      map[el.role].push(el.id);
    }
    return map;
  }, [model.elements]);

  const supportGroups = useMemo(() => {
    const fixed: string[] = [];
    const pin: string[] = [];
    const other: string[] = [];
    for (const n of model.nodes) {
      const r = n.restraint;
      const count = r.filter(Boolean).length;
      if (count === 0) continue;
      if (count === 6) fixed.push(n.id);
      else if (r[0] && r[1] && r[2] && !r[3] && !r[4] && !r[5]) pin.push(n.id);
      else other.push(n.id);
    }
    return { fixed, pin, other, all: [...fixed, ...pin, ...other] };
  }, [model.nodes]);

  const loadedNodeIds = useMemo(
    () => Array.from(new Set(model.nodalLoads.map((l) => l.nodeId))),
    [model.nodalLoads]
  );

  const udlElementIds = useMemo(
    () => model.elements.filter((e) => (e.udlGravityKNm ?? 0) > 0).map((e) => e.id),
    [model.elements]
  );

  const isExactNodeSetSelected = (ids: string[]) =>
    ids.length > 0 &&
    selectedElementIds.length === 0 &&
    selectedNodeIds.length === ids.length &&
    ids.every((id) => selectedNodeIds.includes(id));

  const isExactElementSetSelected = (ids: string[]) =>
    ids.length > 0 &&
    selectedNodeIds.length === 0 &&
    selectedElementIds.length === ids.length &&
    ids.every((id) => selectedElementIds.includes(id));

  const rowCls = (active: boolean) =>
    `w-full flex items-center justify-between gap-2 px-2 py-1 rounded-[4px] text-left text-[11px] transition-colors cursor-pointer ${
      active
        ? 'bg-amber-100/90 dark:bg-[#f59e0b]/15 text-amber-900 dark:text-[#fcd34d] font-bold'
        : 'text-slate-700 dark:text-[#8494a7] hover:bg-slate-100 dark:hover:bg-[#0f141c] hover:text-slate-950 dark:hover:text-[#f1f5f9]'
    }`;

  return (
    <div className="space-y-2.5 text-xs select-none">
      <div className="px-0.5 text-[10px] text-slate-500 dark:text-[#8494a7]">
        點選樹狀項目可於 3D 畫面批次選取高亮（搭配上方指令可直接套用）
      </div>

      {/* 1. Geometry: Nodes & Elements */}
      <div className="overflow-hidden rounded-[6px] border border-slate-200 bg-slate-50/70 dark:border-[#212c3d] dark:bg-[#151c27]">
        <button
          type="button"
          onClick={() => toggleGroup('geometry')}
          className="flex w-full items-center justify-between px-2.5 py-2 text-[11px] font-bold text-slate-800 hover:bg-slate-100 dark:text-[#f1f5f9] dark:hover:bg-[#1b2433] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            {openGroups.geometry ? (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400 dark:text-[#8494a7]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-slate-400 dark:text-[#8494a7]" />
            )}
            <Waypoints className="h-3.5 w-3.5 text-blue-600 dark:text-[#38bdf8]" />
            Geometry 幾何拓撲
          </span>
          <span className="font-mono text-[10px] text-slate-400 dark:text-[#8494a7]">
            {model.nodes.length}N / {model.elements.length}E
          </span>
        </button>

        {openGroups.geometry && (
          <div className="space-y-1 border-t border-slate-200/70 px-2 pt-1.5 pb-2 dark:border-[#212c3d]">
            <button
              type="button"
              onClick={() => onChangeSelection(model.nodes.map((n) => n.id), [])}
              className={rowCls(isExactNodeSetSelected(model.nodes.map((n) => n.id)))}
            >
              <span>全部節點 (Nodes)</span>
              <span className="font-mono text-[10px] text-slate-400">{model.nodes.length}</span>
            </button>

            {/* Floor-grouped nodes */}
            <div className="pl-3 space-y-0.5">
              {[...storyElevations].reverse().map((z) => {
                const floorIds = model.nodes
                  .filter((n) => Math.abs(n.z - z) < 0.12)
                  .map((n) => n.id);
                return (
                  <button
                    key={z}
                    type="button"
                    onClick={() => onChangeSelection(floorIds, [])}
                    className={rowCls(isExactNodeSetSelected(floorIds))}
                  >
                    <span className="font-mono">
                      {getStoryLabel(z, storyElevations)} (Z={z}m)
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {floorIds.length} N
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="pt-1 border-t border-slate-200/60 dark:border-slate-800/70 space-y-0.5">
              <button
                type="button"
                onClick={() => onChangeSelection([], model.elements.map((e) => e.id))}
                className={rowCls(isExactElementSetSelected(model.elements.map((e) => e.id)))}
              >
                <span>全部桿件 (Elements)</span>
                <span className="font-mono text-[10px] text-slate-400">
                  {model.elements.length}
                </span>
              </button>
              <div className="pl-3 space-y-0.5">
                {(
                  [
                    { role: 'column', label: '柱構件 (Column)' },
                    { role: 'beam', label: '梁構件 (Beam)' },
                    { role: 'brace', label: '斜撐 (Brace)' },
                  ] as const
                ).map((item) => {
                  const ids = roleGroups[item.role];
                  if (ids.length === 0) return null;
                  return (
                    <button
                      key={item.role}
                      type="button"
                      onClick={() => onChangeSelection([], ids)}
                      className={rowCls(isExactElementSetSelected(ids))}
                    >
                      <span>{item.label}</span>
                      <span className="font-mono text-[10px] text-slate-400">{ids.length}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. Properties: Materials & Sections */}
      <div className="overflow-hidden rounded-[6px] border border-slate-200 bg-slate-50/70 dark:border-[#212c3d] dark:bg-[#151c27]">
        <div className="flex items-center justify-between px-2.5 py-2 hover:bg-slate-100 dark:hover:bg-[#1b2433]">
          <button
            type="button"
            onClick={() => toggleGroup('properties')}
            className="flex flex-1 items-center gap-1.5 text-left text-[11px] font-bold text-slate-800 dark:text-[#f1f5f9] cursor-pointer"
          >
            {openGroups.properties ? (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400 dark:text-[#8494a7]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-slate-400 dark:text-[#8494a7]" />
            )}
            <Layers className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            Properties 材料與斷面
          </button>
          <button
            type="button"
            onClick={() => onOpenCommand('materials_sections')}
            title="管理材料與斷面庫"
            className="rounded p-1 text-slate-400 hover:text-blue-600 dark:text-[#8494a7] dark:hover:text-[#38bdf8] cursor-pointer"
          >
            <Pencil className="h-3 w-3" />
          </button>
        </div>

        {openGroups.properties && (
          <div className="space-y-1.5 border-t border-slate-200/70 px-2 pt-1.5 pb-2 dark:border-[#212c3d]">
            <div>
              <div className="px-1.5 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Materials ({model.materials.length})
              </div>
              {model.materials.map((mat) => {
                const ids = model.elements
                  .filter((e) => e.materialId === mat.id)
                  .map((e) => e.id);
                return (
                  <button
                    key={mat.id}
                    type="button"
                    onClick={() => onChangeSelection([], ids)}
                    className={rowCls(isExactElementSetSelected(ids))}
                  >
                    <span className="truncate">{mat.name}</span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">
                      {ids.length}E
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="pt-1 border-t border-slate-200/60 dark:border-slate-800/70">
              <div className="px-1.5 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Sections ({model.sections.length})
              </div>
              {model.sections.map((sec) => {
                const ids = model.elements
                  .filter((e) => e.sectionId === sec.id)
                  .map((e) => e.id);
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => onChangeSelection([], ids)}
                    className={rowCls(isExactElementSetSelected(ids))}
                  >
                    <span className="truncate">{sec.name}</span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">
                      {ids.length}E
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 3. Boundaries: Supports & Diaphragms */}
      <div className="overflow-hidden rounded-[6px] border border-slate-200 bg-slate-50/70 dark:border-[#212c3d] dark:bg-[#151c27]">
        <div className="flex items-center justify-between px-2.5 py-2 hover:bg-slate-100 dark:hover:bg-[#1b2433]">
          <button
            type="button"
            onClick={() => toggleGroup('boundaries')}
            className="flex flex-1 items-center gap-1.5 text-left text-[11px] font-bold text-slate-800 dark:text-[#f1f5f9] cursor-pointer"
          >
            {openGroups.boundaries ? (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400 dark:text-[#8494a7]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-slate-400 dark:text-[#8494a7]" />
            )}
            <Anchor className="h-3.5 w-3.5 text-emerald-600 dark:text-[#10b981]" />
            Boundaries 邊界與隔版
          </button>
          <button
            type="button"
            onClick={() => onOpenCommand('supports')}
            title="編輯支承邊界"
            className="rounded p-1 text-slate-400 hover:text-blue-600 dark:text-[#8494a7] dark:hover:text-[#38bdf8] cursor-pointer"
          >
            <Pencil className="h-3 w-3" />
          </button>
        </div>

        {openGroups.boundaries && (
          <div className="space-y-0.5 border-t border-slate-200/70 px-2 pt-1.5 pb-2 dark:border-[#212c3d]">
            <button
              type="button"
              onClick={() => onChangeSelection(supportGroups.all, [])}
              className={rowCls(isExactNodeSetSelected(supportGroups.all))}
            >
              <span>所有支承節點 (Supports)</span>
              <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                {supportGroups.all.length}
              </span>
            </button>
            {supportGroups.fixed.length > 0 && (
              <button
                type="button"
                onClick={() => onChangeSelection(supportGroups.fixed, [])}
                className={`pl-5 ${rowCls(isExactNodeSetSelected(supportGroups.fixed))}`}
              >
                <span>Fixed 固定端 (6 DOF)</span>
                <span className="font-mono text-[10px] text-slate-400">
                  {supportGroups.fixed.length}
                </span>
              </button>
            )}
            {supportGroups.pin.length > 0 && (
              <button
                type="button"
                onClick={() => onChangeSelection(supportGroups.pin, [])}
                className={`pl-5 ${rowCls(isExactNodeSetSelected(supportGroups.pin))}`}
              >
                <span>Pin 鉸支承 (Ux/Uy/Uz)</span>
                <span className="font-mono text-[10px] text-slate-400">
                  {supportGroups.pin.length}
                </span>
              </button>
            )}
            {supportGroups.other.length > 0 && (
              <button
                type="button"
                onClick={() => onChangeSelection(supportGroups.other, [])}
                className={`pl-5 ${rowCls(isExactNodeSetSelected(supportGroups.other))}`}
              >
                <span>其他自訂支承</span>
                <span className="font-mono text-[10px] text-slate-400">
                  {supportGroups.other.length}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenCommand('diaphragm')}
              className={`mt-1 pt-1 border-t border-slate-200/60 dark:border-slate-800/70 ${rowCls(false)}`}
            >
              <span className="inline-flex items-center gap-1">
                <SquareStack className="h-3 w-3 text-cyan-600 dark:text-cyan-400" />
                剛性橫隔版 (Rigid Diaphragms)
              </span>
              <span className="font-mono text-[10px] text-cyan-600 dark:text-cyan-400">
                {(model.diaphragms ?? []).filter((d) => d.type === 'rigid').length}/
                {(model.diaphragms ?? []).length}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* 4. Loads */}
      <div className="overflow-hidden rounded-[6px] border border-slate-200 bg-slate-50/70 dark:border-[#212c3d] dark:bg-[#151c27]">
        <div className="flex items-center justify-between px-2.5 py-2 hover:bg-slate-100 dark:hover:bg-[#1b2433]">
          <button
            type="button"
            onClick={() => toggleGroup('loads')}
            className="flex flex-1 items-center gap-1.5 text-left text-[11px] font-bold text-slate-800 dark:text-[#f1f5f9] cursor-pointer"
          >
            {openGroups.loads ? (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400 dark:text-[#8494a7]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-slate-400 dark:text-[#8494a7]" />
            )}
            <ArrowDownToLine className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
            Static Loads 靜力載重
          </button>
          <button
            type="button"
            onClick={() => onOpenCommand('loads_manager')}
            title="管理所有載重"
            className="rounded p-1 text-slate-400 hover:text-blue-600 dark:text-[#8494a7] dark:hover:text-[#38bdf8] cursor-pointer"
          >
            <Pencil className="h-3 w-3" />
          </button>
        </div>

        {openGroups.loads && (
          <div className="space-y-0.5 border-t border-slate-200/70 px-2 pt-1.5 pb-2 dark:border-[#212c3d]">
            <button
              type="button"
              onClick={() => onOpenCommand('loads_manager')}
              className={rowCls(false)}
            >
              <span>構件自重 (Self Weight)</span>
              <span className="font-mono text-[10px] text-slate-500 dark:text-[#8494a7]">
                {model.spectrumConfig.includeSelfWeight ? 'ON' : 'OFF'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onChangeSelection([], udlElementIds)}
              className={rowCls(isExactElementSetSelected(udlElementIds))}
            >
              <span>梁均佈載重 (Beam UDL)</span>
              <span className="font-mono text-[10px] text-violet-600 dark:text-violet-400">
                {udlElementIds.length}E
              </span>
            </button>
            <button
              type="button"
              onClick={() => onChangeSelection(loadedNodeIds, [])}
              className={rowCls(isExactNodeSetSelected(loadedNodeIds))}
            >
              <span>節點集中力 (Nodal Loads)</span>
              <span className="font-mono text-[10px] text-rose-600 dark:text-rose-400">
                {model.nodalLoads.length} 筆
              </span>
            </button>
          </div>
        )}
      </div>

      {/* 5. Response Spectrum Analysis */}
      <div className="overflow-hidden rounded-[6px] border border-slate-200 bg-slate-50/70 dark:border-[#212c3d] dark:bg-[#151c27]">
        <button
          type="button"
          onClick={() => onOpenCommand('spectrum')}
          className="flex w-full items-center justify-between px-2.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-[#1b2433] cursor-pointer"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 dark:text-[#f1f5f9]">
              <Activity className="h-3.5 w-3.5 text-sky-600 dark:text-[#38bdf8]" />
              Taiwan Response Spectrum
            </div>
            <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500 dark:text-[#8494a7]">
              {model.spectrumConfig.city === '自訂'
                ? '自訂震區'
                : `${model.spectrumConfig.city}${model.spectrumConfig.district}`}{' '}
              · {model.spectrumConfig.modalCombination}
              {result?.modes[0] ? ` · T1=${result.modes[0].periodSec.toFixed(3)}s` : ''}
            </div>
          </div>
          <Pencil className="h-3 w-3 shrink-0 text-slate-400 dark:text-[#8494a7]" />
        </button>
      </div>
    </div>
  );
};
