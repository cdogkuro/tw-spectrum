import React, { useMemo } from 'react';
import {
  Activity,
  Anchor,
  ArrowDownToLine,
  ArrowUpRight,
  BarChart3,
  Box,
  Building2,
  Copy,
  Eye,
  FolderOpen,
  GitCommitHorizontal,
  Hash,
  Layers,
  MousePointer2,
  PlusCircle,
  Redo2,
  Scissors,
  Sliders,
  Spline,
  SquareStack,
  Table2,
  Trash2,
  Undo2,
  Waypoints,
} from 'lucide-react';
import type { ElementRole3D, Model3D, Restraint6 } from '../types/fem3d';
import { getStoryElevations, getStoryLabel, SUPPORT_PRESETS } from '../engine/midasModelOps';
import type {
  CameraPresetKey,
  ViewportDisplayMode,
  ViewportRenderStyle,
} from './Viewport3D';

export type MidasRibbonTab =
  | 'structure'
  | 'node_elem'
  | 'properties'
  | 'boundary'
  | 'load'
  | 'analysis';

export type MidasCommandId =
  | 'select'
  | 'structure_wizard'
  | 'create_node'
  | 'create_element'
  | 'translate'
  | 'extrude'
  | 'divide'
  | 'table_editor'
  | 'assign_props'
  | 'materials_sections'
  | 'supports'
  | 'diaphragm'
  | 'nodal_loads'
  | 'loads_manager'
  | 'spectrum'
  | 'archive';

export type MainWorkspaceTab = 'viewport' | 'spectrum' | 'forces';

interface MidasRibbonBarProps {
  model: Model3D;
  activeRibbonTab: MidasRibbonTab;
  onChangeRibbonTab: (tab: MidasRibbonTab) => void;
  activeCommand: MidasCommandId;
  onSelectCommand: (cmd: MidasCommandId) => void;
  selectedNodeCount: number;
  selectedElementCount: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onDeleteSelected: () => void;
  onQuickAssignSupport: (restraint: Restraint6, label: string) => void;
  onQuickSelect: (
    kind:
      | 'all_nodes'
      | 'all_elements'
      | 'supports'
      | 'clear'
      | { type: 'role'; role: ElementRole3D }
      | { type: 'story'; z: number }
  ) => void;
  renderStyle: ViewportRenderStyle;
  onToggleRenderStyle: () => void;
  showNodeLabels: boolean;
  onToggleNodeLabels: () => void;
  showElementLabels: boolean;
  onToggleElementLabels: () => void;
  onTriggerCamera: (preset: CameraPresetKey) => void;
  mainWorkspaceTab: MainWorkspaceTab;
  onChangeMainWorkspaceTab: (tab: MainWorkspaceTab) => void;
  displayMode: ViewportDisplayMode;
  onChangeDisplayMode: (mode: ViewportDisplayMode) => void;
}

const RIBBON_TABS: Array<{ id: MidasRibbonTab; label: string }> = [
  { id: 'structure', label: 'Structure 結構' },
  { id: 'node_elem', label: 'Node/Element 節點桿件' },
  { id: 'properties', label: 'Properties 材斷' },
  { id: 'boundary', label: 'Boundary 邊界' },
  { id: 'load', label: 'Load 載重' },
  { id: 'analysis', label: 'Analysis / Results 分析結果' },
];

export const MidasRibbonBar: React.FC<MidasRibbonBarProps> = ({
  model,
  activeRibbonTab,
  onChangeRibbonTab,
  activeCommand,
  onSelectCommand,
  selectedNodeCount,
  selectedElementCount,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onDeleteSelected,
  onQuickAssignSupport,
  onQuickSelect,
  renderStyle,
  onToggleRenderStyle,
  showNodeLabels,
  onToggleNodeLabels,
  showElementLabels,
  onToggleElementLabels,
  onTriggerCamera,
  mainWorkspaceTab,
  onChangeMainWorkspaceTab,
  displayMode,
  onChangeDisplayMode,
}) => {
  const storyElevations = useMemo(() => getStoryElevations(model.nodes), [model.nodes]);

  const cmdBtnCls = (active: boolean, danger = false) =>
    `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer border ${
      active
        ? 'bg-[#2563eb] border-[#2563eb] text-white'
        : danger
          ? 'border-red-300 dark:border-red-500/30 bg-red-50 dark:bg-red-500/15 text-red-600 dark:text-[#fca5a5] hover:bg-red-100 dark:hover:bg-red-500/25'
          : 'border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#151c27] text-slate-700 dark:text-[#f1f5f9] hover:border-blue-400 dark:hover:border-[#3b82f6] hover:text-blue-700 dark:hover:text-[#38bdf8]'
    }`;

  const iconToggleCls = (active: boolean) =>
    `inline-flex items-center gap-1 px-2 py-1 rounded-[3px] text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer border ${
      active
        ? 'border-[#3b82f6] bg-blue-50 dark:bg-[#151c27] text-blue-700 dark:text-[#38bdf8]'
        : 'border-transparent hover:border-slate-300 dark:hover:border-[#212c3d] bg-transparent hover:bg-slate-100 dark:hover:bg-[#151c27] text-slate-600 dark:text-[#8494a7] hover:text-slate-900 dark:hover:text-[#f1f5f9]'
    }`;

  const hasSelection = selectedNodeCount + selectedElementCount > 0;

  return (
    <div className="border-b border-slate-200 bg-white dark:border-[#212c3d] dark:bg-[#0f141c]">
      {/* Row 1: MIDAS Gen Ribbon Menu Tabs + Quick CAD History / View Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-1 dark:border-[#212c3d]">
        <div className="flex items-center gap-1 overflow-x-auto">
          {RIBBON_TABS.map((t) => {
            const active = activeRibbonTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeRibbonTab(t.id)}
                className={`rounded-[3px] border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'border-[#3b82f6] bg-blue-50 text-blue-700 dark:border-[#3b82f6] dark:bg-[#151c27] dark:text-[#38bdf8]'
                    : 'border-transparent bg-transparent text-slate-600 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 dark:text-[#8494a7] dark:hover:border-[#212c3d] dark:hover:bg-[#151c27] dark:hover:text-[#f1f5f9]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Always-available CAD Toolbar: Undo/Redo, Quick Select, View Style, Labels, Camera */}
        <div className="flex items-center gap-1 overflow-x-auto">
          <div className="inline-flex items-center gap-0.5 pr-1.5 border-r border-slate-200 dark:border-[#212c3d]">
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title="復原 (Ctrl+Z)"
              className={`p-1 rounded-[3px] border text-xs ${
                canUndo
                  ? 'border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#151c27] text-slate-700 dark:text-[#f1f5f9] hover:border-blue-500 dark:hover:border-[#3b82f6] cursor-pointer'
                  : 'border-transparent text-slate-300 dark:text-[#4c5d73] cursor-not-allowed'
              }`}
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              title="重做 (Ctrl+Y)"
              className={`p-1 rounded-[3px] border text-xs ${
                canRedo
                  ? 'border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#151c27] text-slate-700 dark:text-[#f1f5f9] hover:border-blue-500 dark:hover:border-[#3b82f6] cursor-pointer'
                  : 'border-transparent text-slate-300 dark:text-[#4c5d73] cursor-not-allowed'
              }`}
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Quick Selection Dropdown (MIDAS Gen Select Identity / Plane) */}
          <select
            aria-label="快速選取篩選"
            value=""
            onChange={(e) => {
              const v = e.target.value;
              if (!v) return;
              if (v === 'all_nodes' || v === 'all_elements' || v === 'supports' || v === 'clear') {
                onQuickSelect(v);
              } else if (v.startsWith('role:')) {
                onQuickSelect({ type: 'role', role: v.slice(5) as ElementRole3D });
              } else if (v.startsWith('story:')) {
                onQuickSelect({ type: 'story', z: Number(v.slice(6)) });
              }
            }}
            className="rounded-[4px] border border-slate-300 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] cursor-pointer"
          >
            <option value="">快速選取…</option>
            <option value="all_nodes">全選節點 ({model.nodes.length})</option>
            <option value="all_elements">全選桿件 ({model.elements.length})</option>
            <option value="supports">選取所有支承節點</option>
            <option value="role:column">選取所有柱 (Column)</option>
            <option value="role:beam">選取所有梁 (Beam)</option>
            <option value="role:brace">選取所有斜撐 (Brace)</option>
            {storyElevations.map((z) => (
              <option key={z} value={`story:${z}`}>
                選取樓層 {getStoryLabel(z, storyElevations)} (Z={z}m)
              </option>
            ))}
            <option value="clear">取消所有選取 (Esc)</option>
          </select>

          <button
            type="button"
            onClick={onToggleRenderStyle}
            title="切換實體斷面顯示 / 線框骨架模式 (Hidden View)"
            className={iconToggleCls(renderStyle === 'solid')}
          >
            <Eye className="h-3 w-3" />
            {renderStyle === 'solid' ? '實體斷面' : '線框骨架'}
          </button>

          <button
            type="button"
            onClick={onToggleNodeLabels}
            title="顯示/隱藏節點編號 (Node Number)"
            className={iconToggleCls(showNodeLabels)}
          >
            <Hash className="h-3 w-3" />
            節點號
          </button>

          <button
            type="button"
            onClick={onToggleElementLabels}
            title="顯示/隱藏桿件編號 (Element Number)"
            className={iconToggleCls(showElementLabels)}
          >
            <Hash className="h-3 w-3" />
            桿件號
          </button>

          <div className="hidden xl:inline-flex items-center gap-0.5 pl-1.5 border-l border-slate-200 dark:border-[#212c3d]">
            {(
              [
                { id: 'iso', label: 'ISO' },
                { id: 'xy', label: 'XY' },
                { id: 'xz', label: 'XZ' },
                { id: 'yz', label: 'YZ' },
              ] as const
            ).map((cam) => (
              <button
                key={cam.id}
                type="button"
                onClick={() => {
                  onChangeMainWorkspaceTab('viewport');
                  onTriggerCamera(cam.id);
                }}
                className="rounded-[3px] border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 hover:border-blue-500 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#8494a7] dark:hover:border-[#3b82f6] dark:hover:text-[#38bdf8] cursor-pointer"
              >
                {cam.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Row 2: Active Ribbon Tab Commands */}
      <div className="flex flex-wrap items-center gap-1.5 bg-slate-50/80 px-3 py-1.5 dark:bg-[#0f141c]">
        {activeRibbonTab === 'structure' && (
          <>
            <button
              type="button"
              onClick={() => onSelectCommand('structure_wizard')}
              className={cmdBtnCls(activeCommand === 'structure_wizard')}
            >
              <Building2 className="h-3.5 w-3.5" />
              建築精靈 / 範例範本
            </button>
            <button
              type="button"
              onClick={() => onSelectCommand('diaphragm')}
              className={cmdBtnCls(activeCommand === 'diaphragm')}
            >
              <SquareStack className="h-3.5 w-3.5" />
              剛性橫隔版 (Diaphragm)
            </button>
            <button
              type="button"
              onClick={() => onSelectCommand('archive')}
              className={cmdBtnCls(activeCommand === 'archive')}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              專案管理 / 存取
            </button>
            <span className="ml-auto hidden sm:inline text-[11px] font-mono text-slate-500 dark:text-slate-400">
              Structure Wizard · Rigid Floor Diaphragms · Saved Projects
            </span>
          </>
        )}

        {activeRibbonTab === 'node_elem' && (
          <>
            <button
              type="button"
              onClick={() => onSelectCommand('select')}
              className={cmdBtnCls(activeCommand === 'select')}
            >
              <MousePointer2 className="h-3.5 w-3.5" />
              選取 (Select)
            </button>
            <button
              type="button"
              onClick={() => onSelectCommand('create_node')}
              className={cmdBtnCls(activeCommand === 'create_node')}
            >
              <PlusCircle className="h-3.5 w-3.5" />
              新增節點 (Create Nodes)
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeMainWorkspaceTab('viewport');
                onChangeDisplayMode('model');
                onSelectCommand('create_element');
              }}
              className={cmdBtnCls(activeCommand === 'create_element')}
            >
              <Spline className="h-3.5 w-3.5" />
              互動拉桿 (Create Elements)
            </button>
            <button
              type="button"
              onClick={() => onSelectCommand('translate')}
              className={cmdBtnCls(activeCommand === 'translate')}
            >
              <Copy className="h-3.5 w-3.5" />
              平移複製 (Translate)
            </button>
            <button
              type="button"
              onClick={() => onSelectCommand('extrude')}
              className={cmdBtnCls(activeCommand === 'extrude')}
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              節點擠出 (Extrude)
            </button>
            <button
              type="button"
              onClick={() => onSelectCommand('divide')}
              className={cmdBtnCls(activeCommand === 'divide')}
            >
              <Scissors className="h-3.5 w-3.5" />
              等分切割 (Divide)
            </button>
            <button
              type="button"
              onClick={() => onSelectCommand('table_editor')}
              className={cmdBtnCls(activeCommand === 'table_editor')}
            >
              <Table2 className="h-3.5 w-3.5" />
              節點/桿件清單
            </button>
            <button
              type="button"
              disabled={!hasSelection}
              onClick={onDeleteSelected}
              className={`${cmdBtnCls(false, true)} ${!hasSelection ? 'opacity-45 cursor-not-allowed' : ''}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              刪除選取 (Del)
            </button>
          </>
        )}

        {activeRibbonTab === 'properties' && (
          <>
            <button
              type="button"
              onClick={() => onSelectCommand('assign_props')}
              className={cmdBtnCls(activeCommand === 'assign_props')}
            >
              <Waypoints className="h-3.5 w-3.5" />
              批次指派選取桿件 ({selectedElementCount})
            </button>
            <button
              type="button"
              onClick={() => onSelectCommand('materials_sections')}
              className={cmdBtnCls(activeCommand === 'materials_sections')}
            >
              <Layers className="h-3.5 w-3.5" />
              材料與斷面庫管理 ({model.materials.length} 材 / {model.sections.length} 斷面)
            </button>
          </>
        )}

        {activeRibbonTab === 'boundary' && (
          <>
            <button
              type="button"
              onClick={() => onSelectCommand('supports')}
              className={cmdBtnCls(activeCommand === 'supports')}
            >
              <Anchor className="h-3.5 w-3.5" />
              定義支承 (Define Supports)
            </button>
            <div className="h-5 w-px bg-slate-200 dark:bg-slate-800 mx-1" />
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              一鍵指派至已選節點 ({selectedNodeCount})：
            </span>
            {(['fixed', 'pin', 'roller_z', 'free'] as const).map((k) => {
              const p = SUPPORT_PRESETS[k];
              return (
                <button
                  key={k}
                  type="button"
                  disabled={selectedNodeCount === 0}
                  onClick={() => onQuickAssignSupport(p.restraint, p.short)}
                  className={`${cmdBtnCls(false)} ${
                    selectedNodeCount === 0 ? 'opacity-45 cursor-not-allowed' : ''
                  }`}
                >
                  <GitCommitHorizontal className="h-3.5 w-3.5" />
                  {p.label}
                </button>
              );
            })}
          </>
        )}

        {activeRibbonTab === 'load' && (
          <>
            <button
              type="button"
              onClick={() => onSelectCommand('nodal_loads')}
              className={cmdBtnCls(activeCommand === 'nodal_loads')}
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              節點集中力 (Nodal Loads)
            </button>
            <button
              type="button"
              onClick={() => onSelectCommand('loads_manager')}
              className={cmdBtnCls(activeCommand === 'loads_manager')}
            >
              <Layers className="h-3.5 w-3.5" />
              梁均佈 / 樓板面載重 / 質量源
            </button>
            <span className="ml-auto text-[11px] font-mono text-slate-500 dark:text-slate-400">
              自重：{model.spectrumConfig.includeSelfWeight ? 'ON' : 'OFF'} · 集中載重：
              {model.nodalLoads.length} 筆
            </span>
          </>
        )}

        {activeRibbonTab === 'analysis' && (
          <>
            <button
              type="button"
              onClick={() => onSelectCommand('spectrum')}
              className={cmdBtnCls(activeCommand === 'spectrum')}
            >
              <Sliders className="h-3.5 w-3.5" />
              台灣耐震反應譜設定 (模組 01)
            </button>
            <div className="h-5 w-px bg-slate-200 dark:bg-slate-800 mx-1" />
            {(
              [
                { id: 'model', label: '3D 原模型' },
                { id: 'modal', label: '3D 振態動畫' },
                { id: 'deformed', label: '3D 反應譜變形' },
                { id: 'contour', label: '3D 內力色階' },
              ] as Array<{ id: ViewportDisplayMode; label: string }>
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  onChangeMainWorkspaceTab('viewport');
                  onChangeDisplayMode(m.id);
                }}
                className={cmdBtnCls(mainWorkspaceTab === 'viewport' && displayMode === m.id)}
              >
                <Box className="h-3.5 w-3.5" />
                {m.label}
              </button>
            ))}
            <div className="h-5 w-px bg-slate-200 dark:bg-slate-800 mx-1" />
            <button
              type="button"
              onClick={() => onChangeMainWorkspaceTab('spectrum')}
              className={cmdBtnCls(mainWorkspaceTab === 'spectrum')}
            >
              <Activity className="h-3.5 w-3.5" />
              模態與反應譜
            </button>
            <button
              type="button"
              onClick={() => onChangeMainWorkspaceTab('forces')}
              className={cmdBtnCls(mainWorkspaceTab === 'forces')}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              層剪力與桿件內力
            </button>
          </>
        )}
      </div>
    </div>
  );
};
