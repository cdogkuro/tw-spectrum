import React, { useMemo, useState } from 'react';
import { Check, GitCommitHorizontal, Plus, Trash2, Waypoints } from 'lucide-react';
import type { Element3D, ElementRole3D, Model3D, Node3D } from '../types/fem3d';
import { detectDiaphragmsFromNodes } from '../data/fem3dPresets';
import { Fem3DNumberInput } from './Fem3DNumberInput';

interface Fem3DGeometryEditorProps {
  model: Model3D;
  selectedNodeId: string | null;
  selectedElementId: string | null;
  onChangeModel: (next: Model3D) => void;
  onSelectNode: (nodeId: string | null) => void;
  onSelectElement: (elId: string | null) => void;
}

type SupportPreset = 'free' | 'fixed' | 'pin' | 'roller_z';

const SUPPORT_PRESETS: Record<
  SupportPreset,
  { label: string; restraint: [boolean, boolean, boolean, boolean, boolean, boolean] }
> = {
  free: { label: '自由 (Free)', restraint: [false, false, false, false, false, false] },
  fixed: { label: '固定端 (Fixed)', restraint: [true, true, true, true, true, true] },
  pin: { label: '鉸支承 (Pin)', restraint: [true, true, true, false, false, false] },
  roller_z: { label: '垂直滾支 (Uz)', restraint: [false, false, true, false, false, false] },
};

const DOF_LABELS = ['Ux', 'Uy', 'Uz', 'Rx', 'Ry', 'Rz'] as const;

const INPUT_CLS =
  'w-full px-2 py-1 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500';

export const Fem3DGeometryEditor: React.FC<Fem3DGeometryEditorProps> = ({
  model,
  selectedNodeId,
  selectedElementId,
  onChangeModel,
  onSelectNode,
  onSelectElement,
}) => {
  const [editorMode, setEditorMode] = useState<'nodes' | 'elements'>('elements');
  const [floorFilterZ, setFloorFilterZ] = useState<string>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | ElementRole3D>('all');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Add Node form
  const [newX, setNewX] = useState(0);
  const [newY, setNewY] = useState(0);
  const [newZ, setNewZ] = useState(3.5);
  const [newSupport, setNewSupport] = useState<SupportPreset>('free');

  // Add Element form
  const [iNodeId, setINodeId] = useState<string>(model.nodes[0]?.id ?? '');
  const [jNodeId, setJNodeId] = useState<string>(model.nodes[1]?.id ?? model.nodes[0]?.id ?? '');
  const [newRole, setNewRole] = useState<ElementRole3D>('brace');
  const [newMatId, setNewMatId] = useState<string>(model.materials[0]?.id ?? '');
  const [newSecId, setNewSecId] = useState<string>(model.sections[0]?.id ?? '');
  const [newBetaDeg, setNewBetaDeg] = useState(0);
  const [newUdl, setNewUdl] = useState(0);

  const flash = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 1800);
  };

  const uniqueZs = useMemo(() => {
    const zs: number[] = [];
    for (const n of model.nodes) {
      const zr = Number(n.z.toFixed(2));
      if (!zs.some((v) => Math.abs(v - zr) < 0.15)) zs.push(zr);
    }
    return zs.sort((a, b) => a - b);
  }, [model.nodes]);

  const filteredNodes = useMemo(() => {
    if (floorFilterZ === 'all') return model.nodes;
    const zVal = Number(floorFilterZ);
    return model.nodes.filter((n) => Math.abs(n.z - zVal) < 0.15);
  }, [model.nodes, floorFilterZ]);

  const filteredElements = useMemo(() => {
    if (roleFilter === 'all') return model.elements;
    return model.elements.filter((el) => el.role === roleFilter);
  }, [model.elements, roleFilter]);

  const effectiveINode = model.nodes.some((n) => n.id === iNodeId)
    ? iNodeId
    : (model.nodes[0]?.id ?? '');
  const effectiveJNode = model.nodes.some((n) => n.id === jNodeId)
    ? jNodeId
    : (model.nodes[1]?.id ?? model.nodes[0]?.id ?? '');
  const effectiveMatId = model.materials.some((m) => m.id === newMatId)
    ? newMatId
    : (model.materials[0]?.id ?? '');
  const effectiveSecId = model.sections.some((s) => s.id === newSecId)
    ? newSecId
    : (model.sections[0]?.id ?? '');

  // --- Node CRUD ---
  const handleAddNode = () => {
    const usedIds = new Set(model.nodes.map((n) => n.id));
    let num = model.nodes.length + 1;
    while (usedIds.has(`N${num}`)) num++;
    const id = `N${num}`;
    const node: Node3D = {
      id,
      x: Number(newX.toFixed(3)),
      y: Number(newY.toFixed(3)),
      z: Number(newZ.toFixed(3)),
      restraint: [...SUPPORT_PRESETS[newSupport].restraint] as Node3D['restraint'],
      extraWeightKN: 0,
    };
    const nextNodes = [...model.nodes, node];
    const nextDiaphragms =
      (model.diaphragms?.length ?? 0) > 0
        ? detectDiaphragmsFromNodes(
            nextNodes,
            'rigid',
            model.diaphragms,
            model.spectrumConfig.floorLoadKNm2
          )
        : model.diaphragms;
    onChangeModel({ ...model, nodes: nextNodes, diaphragms: nextDiaphragms });
    onSelectNode(id);
    flash(`已新增節點 ${id} (${node.x}, ${node.y}, ${node.z}m)`);
  };

  const handleUpdateNode = (nodeId: string, patch: Partial<Node3D>) => {
    onChangeModel({
      ...model,
      nodes: model.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
    });
  };

  const handleToggleDof = (node: Node3D, dofIdx: number) => {
    const nextR = [...node.restraint] as Node3D['restraint'];
    nextR[dofIdx] = !nextR[dofIdx];
    handleUpdateNode(node.id, { restraint: nextR });
  };

  const handleDeleteNode = (nodeId: string) => {
    if (model.nodes.length <= 2) return;
    const nextNodes = model.nodes.filter((n) => n.id !== nodeId);
    const nextElements = model.elements.filter(
      (el) => el.iNodeId !== nodeId && el.jNodeId !== nodeId
    );
    const nextLoads = model.nodalLoads.filter((l) => l.nodeId !== nodeId);
    onChangeModel({
      ...model,
      nodes: nextNodes,
      elements: nextElements,
      nodalLoads: nextLoads,
    });
    if (selectedNodeId === nodeId) onSelectNode(null);
    flash(`已刪除節點 ${nodeId} 及其相連桿件`);
  };

  // --- Element CRUD ---
  const handleAddElement = () => {
    if (!effectiveINode || !effectiveJNode || effectiveINode === effectiveJNode) return;
    const prefix = newRole === 'column' ? 'C' : newRole === 'beam' ? 'B' : 'BR';
    const usedIds = new Set(model.elements.map((e) => e.id));
    let num = model.elements.length + 1;
    while (usedIds.has(`${prefix}${num}`)) num++;
    const id = `${prefix}${num}`;
    const el: Element3D = {
      id,
      iNodeId: effectiveINode,
      jNodeId: effectiveJNode,
      materialId: effectiveMatId,
      sectionId: effectiveSecId,
      role: newRole,
      betaDeg: newBetaDeg,
      udlGravityKNm: Math.max(0, newUdl),
    };
    onChangeModel({ ...model, elements: [...model.elements, el] });
    onSelectElement(id);
    flash(`已新增桿件 ${id} (${effectiveINode} → ${effectiveJNode})`);
  };

  const handleUpdateElement = (elId: string, patch: Partial<Element3D>) => {
    onChangeModel({
      ...model,
      elements: model.elements.map((el) => (el.id === elId ? { ...el, ...patch } : el)),
    });
  };

  const handleDeleteElement = (elId: string) => {
    if (model.elements.length <= 1) return;
    onChangeModel({
      ...model,
      elements: model.elements.filter((el) => el.id !== elId),
    });
    if (selectedElementId === elId) onSelectElement(null);
    flash(`已刪除桿件 ${elId}`);
  };

  const selectedElement = useMemo(
    () => (selectedElementId ? model.elements.find((e) => e.id === selectedElementId) ?? null : null),
    [model.elements, selectedElementId]
  );

  const selectedNode = useMemo(
    () => (selectedNodeId ? model.nodes.find((n) => n.id === selectedNodeId) ?? null : null),
    [model.nodes, selectedNodeId]
  );

  return (
    <div className="space-y-3">
      {feedback && (
        <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
          <Check className="h-3.5 w-3.5 shrink-0" />
          {feedback}
        </div>
      )}

      {/* Selected Element Quick Inspector (Synced with 3D Viewport click!) */}
      {selectedElement && (
        <div className="rounded-lg border-2 border-blue-400/70 dark:border-sky-500/60 bg-blue-50/50 dark:bg-sky-950/30 p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-blue-800 dark:text-sky-300 font-mono">
              已選取桿件：{selectedElement.id} ({selectedElement.iNodeId}→{selectedElement.jNodeId})
            </span>
            <button
              type="button"
              onClick={() => handleDeleteElement(selectedElement.id)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-semibold cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              刪除
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <label className="text-[10px] text-slate-600 dark:text-slate-300">
              類型
              <select
                value={selectedElement.role}
                onChange={(e) =>
                  handleUpdateElement(selectedElement.id, { role: e.target.value as ElementRole3D })
                }
                className="mt-0.5 w-full px-1.5 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="column">柱 (Column)</option>
                <option value="beam">梁 (Beam)</option>
                <option value="brace">斜撐 (Brace)</option>
              </select>
            </label>
            <label className="text-[10px] text-slate-600 dark:text-slate-300">
              材質
              <select
                value={selectedElement.materialId}
                onChange={(e) =>
                  handleUpdateElement(selectedElement.id, { materialId: e.target.value })
                }
                className="mt-0.5 w-full px-1.5 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {model.materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[10px] text-slate-600 dark:text-slate-300">
              斷面
              <select
                value={selectedElement.sectionId}
                onChange={(e) =>
                  handleUpdateElement(selectedElement.id, { sectionId: e.target.value })
                }
                className="mt-0.5 w-full px-1.5 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {model.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-1">
              <label className="text-[10px] text-slate-600 dark:text-slate-300">
                β (°)
                <Fem3DNumberInput
                  value={selectedElement.betaDeg ?? 0}
                  min={-180}
                  max={180}
                  decimals={0}
                  onChange={(v) => handleUpdateElement(selectedElement.id, { betaDeg: v })}
                  className={`mt-0.5 ${INPUT_CLS}`}
                />
              </label>
              <label className="text-[10px] text-slate-600 dark:text-slate-300">
                UDL(kN/m)
                <Fem3DNumberInput
                  value={selectedElement.udlGravityKNm ?? 0}
                  min={0}
                  max={1000}
                  decimals={1}
                  onChange={(v) => handleUpdateElement(selectedElement.id, { udlGravityKNm: v })}
                  className={`mt-0.5 ${INPUT_CLS}`}
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Selected Node Quick Inspector */}
      {selectedNode && !selectedElement && (
        <div className="rounded-lg border-2 border-amber-400/70 dark:border-amber-500/60 bg-amber-50/50 dark:bg-amber-950/30 p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-800 dark:text-amber-300 font-mono">
              已選取節點：{selectedNode.id} ({selectedNode.x}, {selectedNode.y}, {selectedNode.z}m)
            </span>
            <button
              type="button"
              onClick={() => handleDeleteNode(selectedNode.id)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-semibold cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              刪除
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <label className="text-[10px] text-slate-600 dark:text-slate-300">
              X (m)
              <Fem3DNumberInput
                value={selectedNode.x}
                decimals={2}
                onChange={(v) => handleUpdateNode(selectedNode.id, { x: v })}
                className={`mt-0.5 ${INPUT_CLS}`}
              />
            </label>
            <label className="text-[10px] text-slate-600 dark:text-slate-300">
              Y (m)
              <Fem3DNumberInput
                value={selectedNode.y}
                decimals={2}
                onChange={(v) => handleUpdateNode(selectedNode.id, { y: v })}
                className={`mt-0.5 ${INPUT_CLS}`}
              />
            </label>
            <label className="text-[10px] text-slate-600 dark:text-slate-300">
              Z (m)
              <Fem3DNumberInput
                value={selectedNode.z}
                decimals={2}
                onChange={(v) => handleUpdateNode(selectedNode.id, { z: v })}
                className={`mt-0.5 ${INPUT_CLS}`}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {DOF_LABELS.map((lbl, idx) => (
              <button
                key={lbl}
                type="button"
                onClick={() => handleToggleDof(selectedNode, idx)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border cursor-pointer ${
                  selectedNode.restraint[idx]
                    ? 'bg-rose-600 border-rose-600 text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Switcher: Elements vs Nodes */}
      <div className="grid grid-cols-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 p-0.5 text-xs">
        <button
          type="button"
          onClick={() => setEditorMode('elements')}
          className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-md font-semibold cursor-pointer ${
            editorMode === 'elements'
              ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-sky-400 shadow-xs'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <GitCommitHorizontal className="h-3.5 w-3.5" />
          桿件 ({model.elements.length})
        </button>
        <button
          type="button"
          onClick={() => setEditorMode('nodes')}
          className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-md font-semibold cursor-pointer ${
            editorMode === 'nodes'
              ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-sky-400 shadow-xs'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Waypoints className="h-3.5 w-3.5" />
          節點 ({model.nodes.length})
        </button>
      </div>

      {/* === ELEMENTS EDITOR === */}
      {editorMode === 'elements' && (
        <div className="space-y-2.5">
          {/* Add New Element Form */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2.5 space-y-2">
            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              手動新增空間桿件（連接任意兩節點）
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="text-[10px] text-slate-500 dark:text-slate-400">
                起點 i
                <select
                  value={effectiveINode}
                  onChange={(e) => setINodeId(e.target.value)}
                  className="mt-0.5 w-full px-1.5 py-1 text-[11px] font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {model.nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.id} ({n.x},{n.y},{n.z})
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-[10px] text-slate-500 dark:text-slate-400">
                訖點 j
                <select
                  value={effectiveJNode}
                  onChange={(e) => setJNodeId(e.target.value)}
                  className="mt-0.5 w-full px-1.5 py-1 text-[11px] font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {model.nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.id} ({n.x},{n.y},{n.z})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="text-[10px] text-slate-500 dark:text-slate-400">
                角色
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as ElementRole3D)}
                  className="mt-0.5 w-full px-1.5 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="column">柱</option>
                  <option value="beam">梁</option>
                  <option value="brace">斜撐</option>
                </select>
              </label>
              <label className="text-[10px] text-slate-500 dark:text-slate-400">
                旋轉角 β (°)
                <Fem3DNumberInput
                  value={newBetaDeg}
                  min={-180}
                  max={180}
                  decimals={0}
                  onChange={setNewBetaDeg}
                  className={`mt-0.5 ${INPUT_CLS}`}
                />
              </label>
              <label className="text-[10px] text-slate-500 dark:text-slate-400">
                UDL (kN/m)
                <Fem3DNumberInput
                  value={newUdl}
                  min={0}
                  max={1000}
                  decimals={1}
                  onChange={setNewUdl}
                  className={`mt-0.5 ${INPUT_CLS}`}
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="text-[10px] text-slate-500 dark:text-slate-400">
                材質
                <select
                  value={effectiveMatId}
                  onChange={(e) => setNewMatId(e.target.value)}
                  className="mt-0.5 w-full px-1.5 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {model.materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-[10px] text-slate-500 dark:text-slate-400">
                斷面
                <select
                  value={effectiveSecId}
                  onChange={(e) => setNewSecId(e.target.value)}
                  className="mt-0.5 w-full px-1.5 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {model.sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <button
              type="button"
              disabled={effectiveINode === effectiveJNode}
              onClick={handleAddElement}
              className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              新增桿件
            </button>
          </div>

          {/* Element Filter & List */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              點擊桿件可於 3D 高亮並編輯
            </span>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | ElementRole3D)}
              className="px-2 py-0.5 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="all">全部 ({model.elements.length})</option>
              <option value="column">僅柱</option>
              <option value="beam">僅梁</option>
              <option value="brace">僅斜撐</option>
            </select>
          </div>

          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            {filteredElements.map((el) => {
              const secName = model.sections.find((s) => s.id === el.sectionId)?.name ?? el.sectionId;
              const isSel = selectedElementId === el.id;
              return (
                <div
                  key={el.id}
                  onClick={() => onSelectElement(el.id)}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] cursor-pointer ${
                    isSel
                      ? 'bg-blue-50 dark:bg-sky-950/50'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-mono font-bold text-slate-800 dark:text-slate-100">
                      {el.id}{' '}
                      <span className="font-normal text-slate-400">
                        {el.iNodeId}→{el.jNodeId}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {secName}
                      {(el.udlGravityKNm ?? 0) > 0 ? ` · w=${el.udlGravityKNm} kN/m` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteElement(el.id);
                    }}
                    className="shrink-0 p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    title="刪除桿件"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* === NODES EDITOR === */}
      {editorMode === 'nodes' && (
        <div className="space-y-2.5">
          {/* Add New Node Form */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2.5 space-y-2">
            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              手動新增空間節點與支承邊界
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <label className="text-[10px] text-slate-500 dark:text-slate-400">
                X (m)
                <Fem3DNumberInput
                  value={newX}
                  decimals={2}
                  onChange={setNewX}
                  className={`mt-0.5 ${INPUT_CLS}`}
                />
              </label>
              <label className="text-[10px] text-slate-500 dark:text-slate-400">
                Y (m)
                <Fem3DNumberInput
                  value={newY}
                  decimals={2}
                  onChange={setNewY}
                  className={`mt-0.5 ${INPUT_CLS}`}
                />
              </label>
              <label className="text-[10px] text-slate-500 dark:text-slate-400">
                Z (m)
                <Fem3DNumberInput
                  value={newZ}
                  decimals={2}
                  onChange={setNewZ}
                  className={`mt-0.5 ${INPUT_CLS}`}
                />
              </label>
            </div>
            <div className="flex items-center gap-1.5">
              <select
                value={newSupport}
                onChange={(e) => setNewSupport(e.target.value as SupportPreset)}
                className="flex-1 px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {(Object.keys(SUPPORT_PRESETS) as SupportPreset[]).map((k) => (
                  <option key={k} value={k}>
                    支承：{SUPPORT_PRESETS[k].label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddNode}
                className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                新增節點
              </button>
            </div>
          </div>

          {/* Floor filter & node list */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              點選節點可微調座標與 6-DOF 支承
            </span>
            <select
              value={floorFilterZ}
              onChange={(e) => setFloorFilterZ(e.target.value)}
              className="px-2 py-0.5 text-[11px] font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="all">全部高程 ({model.nodes.length})</option>
              {uniqueZs.map((z) => (
                <option key={z} value={String(z)}>
                  Z = {z} m
                </option>
              ))}
            </select>
          </div>

          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            {filteredNodes.map((n) => {
              const isSel = selectedNodeId === n.id;
              const isFixed = n.restraint.every(Boolean);
              const isPin =
                n.restraint[0] &&
                n.restraint[1] &&
                n.restraint[2] &&
                !n.restraint[3] &&
                !n.restraint[4] &&
                !n.restraint[5];
              const isFree = n.restraint.every((r) => !r);
              const badge = isFixed ? 'Fixed' : isPin ? 'Pin' : isFree ? 'Free' : 'Custom';
              return (
                <div
                  key={n.id}
                  onClick={() => {
                    onSelectElement(null);
                    onSelectNode(n.id);
                  }}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] cursor-pointer ${
                    isSel
                      ? 'bg-amber-50 dark:bg-amber-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="font-mono">
                    <span className="font-bold text-slate-800 dark:text-slate-100 mr-1.5">
                      {n.id}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      ({n.x}, {n.y}, {n.z})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                        isFree
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                          : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {badge}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteNode(n.id);
                      }}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      title="刪除節點"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
