import React, { useMemo } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import {
  DEFAULT_SEMI_RIGID_KTHETA,
  getEffectiveSemiRigidKtheta,
  getSupportRestraints,
} from '../engine/femEngine';
import { fmtNum } from '../engine/matrixMath';
import { extractSymbolicContext, parseSymbolicLoad } from '../engine/symbolicLoad';
import type {
  FrameMember,
  FrameModel,
  FrameNode,
  LoadDirection,
  MemberEndRelease,
  MemberLoad,
  MemberLoadType,
  NodalLoad,
  NodeInternalJoint,
  SupportType,
} from '../types/frame';

export type CanvasEditTool =
  | 'select'
  | 'add_node'
  | 'add_member'
  | 'add_nodal_load'
  | 'add_member_load';

export type CanvasSelection =
  | { kind: 'node'; id: string; focusLoadId?: string }
  | { kind: 'member'; id: string; focusLoadId?: string }
  | null;

export function nextCanvasNodeId(existing: FrameNode[]): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const used = new Set(existing.map((n) => n.id));
  for (const ch of letters) {
    if (!used.has(ch)) return ch;
  }
  let idx = existing.length + 1;
  while (used.has(`N${idx}`)) idx++;
  return `N${idx}`;
}

export function nextCanvasMemberId(
  startNodeId: string,
  endNodeId: string,
  existing: FrameMember[]
): string {
  const used = new Set(existing.map((m) => m.id));
  const base = `${startNodeId}${endNodeId}`;
  if (!used.has(base)) return base;
  let idx = 2;
  while (used.has(`${base}_${idx}`)) idx++;
  return `${base}_${idx}`;
}

const SUPPORT_OPTIONS: Array<{ value: SupportType; label: string }> = [
  { value: 'free', label: '自由節點' },
  { value: 'fixed', label: '水平固定端 (Rx,Ry,Mz)' },
  { value: 'fixed_y', label: '垂直固定端 (Rx,Ry,Mz)' },
  { value: 'pin', label: '鉸支承 (Rx,Ry)' },
  { value: 'roller_x', label: '水平滾支 (Ry)' },
  { value: 'roller_y', label: '垂直滾支 (Rx)' },
  { value: 'guided_x', label: '水平滑動固定 (Ry,Mz)' },
  { value: 'guided_y', label: '垂直滑動固定 (Rx,Mz)' },
];

const INTERNAL_JOINT_OPTIONS: Array<{ value: NodeInternalJoint; label: string }> = [
  { value: 'rigid', label: '剛接（預設）' },
  { value: 'semi_rigid', label: '半剛接 (旋轉彈簧 kθ)' },
  { value: 'hinge', label: '內鉸接 (M=0)' },
  { value: 'roller', label: '內滾接 (N,M=0)' },
  { value: 'slide_shear', label: '剪力滑接 (V=0)' },
  { value: 'slide_axial', label: '軸向滑接 (N=0)' },
];

const LOAD_TYPE_OPTIONS: Array<{ value: MemberLoadType; label: string }> = [
  { value: 'udl', label: '均佈載重' },
  { value: 'point', label: '集中載重' },
  { value: 'linear', label: '線性／三角' },
  { value: 'moment', label: '集中彎矩 (↻+)' },
  { value: 'uniform_moment', label: '均佈彎矩 (↻+)' },
];

const LOAD_DIR_OPTIONS: Array<{ value: LoadDirection; label: string }> = [
  { value: 'global_y', label: '向下 (-Y)' },
  { value: 'global_y_proj', label: '向下 (-Y 投影)' },
  { value: 'global_x', label: '向右 (+X)' },
  { value: 'global_x_proj', label: '向右 (+X 投影)' },
  { value: 'local_perp', label: '垂直桿軸' },
];

interface InlineSymbolicInputProps {
  numValue: number;
  exprValue?: string;
  previewValues?: Record<string, number>;
  onCommit: (numVal: number, exprVal: string | undefined) => void;
  placeholder: string;
  title: string;
}

const InlineSymbolicInput: React.FC<InlineSymbolicInputProps> = ({
  numValue,
  exprValue,
  previewValues,
  onCommit,
  placeholder,
  title,
}) => {
  const displayValue = exprValue !== undefined ? exprValue : String(numValue);
  const parsed = parseSymbolicLoad(displayValue, previewValues);
  const isSymbolic = parsed.valid && parsed.isSymbolic;
  const isInvalid = !parsed.valid && displayValue.trim() !== '';

  return (
    <input
      type="text"
      inputMode="text"
      value={displayValue}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw.trim() === '') {
          onCommit(0, '');
          return;
        }
        const p = parseSymbolicLoad(raw, previewValues);
        if (p.valid) {
          onCommit(p.numericValue, raw);
        } else {
          onCommit(numValue, raw);
        }
      }}
      onBlur={() => {
        const raw = displayValue.trim();
        if (raw === '') {
          onCommit(0, undefined);
          return;
        }
        const p = parseSymbolicLoad(raw, previewValues);
        if (p.valid && !p.isSymbolic) {
          onCommit(p.numericValue, undefined);
        } else if (p.valid && p.isSymbolic) {
          onCommit(p.numericValue, raw);
        }
      }}
      title={`${title}（支援數字或代數如 P、2P、w）`}
      placeholder={placeholder}
      className={`min-w-0 w-full rounded border px-1.5 py-1 font-mono text-xs transition-colors ${
        isInvalid
          ? 'border-rose-400 bg-rose-50/50 text-rose-800 dark:border-rose-600 dark:bg-rose-950/30 dark:text-rose-200'
          : isSymbolic
            ? 'border-violet-400 bg-violet-50/60 font-semibold text-violet-900 dark:border-violet-600 dark:bg-violet-950/30 dark:text-violet-200'
            : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-950'
      }`}
    />
  );
};

interface FrameCanvasInspectorProps {
  model: FrameModel;
  selection: CanvasSelection;
  onChangeModel: (updater: (prev: FrameModel) => FrameModel) => void;
  onSelect: (sel: CanvasSelection) => void;
}

export const FrameCanvasInspector: React.FC<FrameCanvasInspectorProps> = ({
  model,
  selection,
  onChangeModel,
  onSelect,
}) => {
  const symCtx = useMemo(() => extractSymbolicContext(model), [model]);
  const fUnit = model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';

  if (!selection) return null;

  // ===================== NODE INSPECTOR =====================
  if (selection.kind === 'node') {
    const nodeIdx = model.nodes.findIndex((n) => n.id === selection.id);
    if (nodeIdx < 0) return null;
    const node = model.nodes[nodeIdx];
    const [rxLocked, ryLocked, mzLocked] = getSupportRestraints(node.support);
    const hasKx = !rxLocked && (node.springKx ?? 0) > 0;
    const hasKy = !ryLocked && (node.springKy ?? 0) > 0;
    const hasKt = !mzLocked && (node.springKtheta ?? 0) > 0;
    const springCount = (hasKx ? 1 : 0) + (hasKy ? 1 : 0) + (hasKt ? 1 : 0);
    const allLocked = rxLocked && ryLocked && mzLocked;

    const uiSupportValue: string =
      node.support !== 'free'
        ? node.support
        : springCount === 0
          ? 'free'
          : hasKx && hasKy && hasKt
            ? 'spring_all'
            : hasKy && hasKt
              ? 'spring_y_theta'
              : hasKx && hasKt
                ? 'spring_x_theta'
                : hasKx && hasKy
                  ? 'spring_xy'
                  : hasKy
                    ? 'spring_y'
                    : hasKx
                      ? 'spring_x'
                      : 'spring_theta';
    const isFreeNode = uiSupportValue === 'free';

    const updateNode = (patch: Partial<FrameNode>) => {
      onChangeModel((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => (n.id === node.id ? { ...n, ...patch } : n)),
      }));
    };

    const handleSupportSelect = (val: string) => {
      if (val === 'spring_y') {
        updateNode({
          support: 'free',
          internalJoint: 'rigid',
          springKy: (node.springKy ?? 0) > 0 ? node.springKy : 2000,
          springKx: undefined,
          springKtheta: undefined,
        });
      } else if (val === 'spring_x') {
        updateNode({
          support: 'free',
          internalJoint: 'rigid',
          springKx: (node.springKx ?? 0) > 0 ? node.springKx : 2000,
          springKy: undefined,
          springKtheta: undefined,
        });
      } else if (val === 'spring_theta') {
        updateNode({
          support: 'free',
          internalJoint: 'rigid',
          springKtheta: (node.springKtheta ?? 0) > 0 ? node.springKtheta : 10000,
          springKx: undefined,
          springKy: undefined,
        });
      } else if (val === 'spring_y_theta') {
        updateNode({
          support: 'free',
          internalJoint: 'rigid',
          springKy: (node.springKy ?? 0) > 0 ? node.springKy : 2000,
          springKtheta: (node.springKtheta ?? 0) > 0 ? node.springKtheta : 10000,
          springKx: undefined,
        });
      } else if (val === 'spring_x_theta') {
        updateNode({
          support: 'free',
          internalJoint: 'rigid',
          springKx: (node.springKx ?? 0) > 0 ? node.springKx : 2000,
          springKtheta: (node.springKtheta ?? 0) > 0 ? node.springKtheta : 10000,
          springKy: undefined,
        });
      } else if (val === 'spring_xy') {
        updateNode({
          support: 'free',
          internalJoint: 'rigid',
          springKx: (node.springKx ?? 0) > 0 ? node.springKx : 2000,
          springKy: (node.springKy ?? 0) > 0 ? node.springKy : 2000,
          springKtheta: undefined,
        });
      } else if (val === 'spring_all') {
        updateNode({
          support: 'free',
          internalJoint: 'rigid',
          springKx: (node.springKx ?? 0) > 0 ? node.springKx : 2000,
          springKy: (node.springKy ?? 0) > 0 ? node.springKy : 2000,
          springKtheta: (node.springKtheta ?? 0) > 0 ? node.springKtheta : 10000,
        });
      } else {
        const nextSupport = val as SupportType;
        const [nRx, nRy, nMz] = getSupportRestraints(nextSupport);
        updateNode({
          support: nextSupport,
          ...(nextSupport !== 'free' ? { internalJoint: 'rigid' as NodeInternalJoint } : {}),
          springKx: nextSupport === 'free' ? undefined : nRx ? undefined : node.springKx,
          springKy: nextSupport === 'free' ? undefined : nRy ? undefined : node.springKy,
          springKtheta:
            nextSupport === 'free' ? undefined : nMz ? undefined : node.springKtheta,
        });
      }
    };

    const deleteThisNode = () => {
      if (model.nodes.length <= 2) return;
      onChangeModel((prev) => {
        const nextNodes = prev.nodes.filter((n) => n.id !== node.id);
        const removedMemberIds = new Set(
          prev.members
            .filter((m) => m.startNodeId === node.id || m.endNodeId === node.id)
            .map((m) => m.id)
        );
        const nextMembers = prev.members.filter((m) => !removedMemberIds.has(m.id));
        const nextNodalLoads = prev.nodalLoads.filter((nl) => nl.nodeId !== node.id);
        const nextMemberLoads = prev.memberLoads.filter(
          (ml) => !removedMemberIds.has(ml.memberId)
        );
        const nextQuery =
          prev.displacementQuery.nodeId === node.id && nextNodes.length > 0
            ? { ...prev.displacementQuery, nodeId: nextNodes[0].id }
            : prev.displacementQuery;
        return {
          ...prev,
          nodes: nextNodes,
          members: nextMembers,
          nodalLoads: nextNodalLoads,
          memberLoads: nextMemberLoads,
          displacementQuery: nextQuery,
        };
      });
      onSelect(null);
    };

    const nodeLoads = model.nodalLoads.filter((nl) => nl.nodeId === node.id);

    const addNodeLoad = () => {
      const id = `nl-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      onChangeModel((prev) => ({
        ...prev,
        nodalLoads: [
          ...prev.nodalLoads,
          { id, nodeId: node.id, fx: 0, fy: -20, mz: 0 },
        ],
      }));
      onSelect({ kind: 'node', id: node.id, focusLoadId: id });
    };

    const updateNodalLoad = (loadId: string, patch: Partial<NodalLoad>) => {
      onChangeModel((prev) => ({
        ...prev,
        nodalLoads: prev.nodalLoads.map((nl) =>
          nl.id === loadId ? { ...nl, ...patch } : nl
        ),
      }));
    };

    const deleteNodalLoad = (loadId: string) => {
      onChangeModel((prev) => ({
        ...prev,
        nodalLoads: prev.nodalLoads.filter((nl) => nl.id !== loadId),
      }));
    };

    return (
      <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3 text-xs dark:border-sky-800/70 dark:bg-sky-950/25">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200/70 pb-2 dark:border-sky-800/60">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center rounded bg-blue-600 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">
              節點 {node.id}
            </span>
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              畫布直接編輯（可拖曳節點移動位置）
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={deleteThisNode}
              disabled={model.nodes.length <= 2}
              className="inline-flex items-center gap-1 rounded border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-40 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-400"
            >
              <Trash2 className="h-3 w-3" />
              <span>刪除節點</span>
            </button>
            <button
              type="button"
              onClick={() => onSelect(null)}
              aria-label="關閉編輯面板"
              className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <label className="space-y-0.5">
            <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
              X 座標 (m)
            </span>
            <input
              type="number"
              step={0.5}
              value={node.x}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) updateNode({ x: v });
              }}
              className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="space-y-0.5">
            <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
              Y 座標 (m)
            </span>
            <input
              type="number"
              step={0.5}
              value={node.y}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) updateNode({ y: v });
              }}
              className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="space-y-0.5">
            <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
              支承形式
            </span>
            <select
              value={uiSupportValue}
              onChange={(e) => handleSupportSelect(e.target.value)}
              className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <optgroup label="剛性支承">
                {SUPPORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="彈性彈簧支承">
                <option value="spring_y">垂直軸力彈簧 (ky)</option>
                <option value="spring_x">水平軸力彈簧 (kx)</option>
                <option value="spring_theta">抗彎彈簧 (kθ)</option>
                <option value="spring_y_theta">垂直 + 抗彎彈簧</option>
                <option value="spring_x_theta">水平 + 抗彎彈簧</option>
                <option value="spring_xy">雙向軸力彈簧</option>
                <option value="spring_all">三向複合彈簧</option>
              </optgroup>
            </select>
          </label>
          <label
            className="space-y-0.5"
            title={
              isFreeNode
                ? '設定自由節點之內部接頭形式'
                : '僅自由節點開放設定內節點，其他支承形式固定為剛接'
            }
          >
            <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
              內節點
            </span>
            <select
              value={isFreeNode ? (node.internalJoint ?? 'rigid') : 'rigid'}
              disabled={!isFreeNode}
              onChange={(e) => {
                const nextJoint = e.target.value as NodeInternalJoint;
                updateNode({
                  internalJoint: nextJoint,
                  ...(nextJoint === 'semi_rigid' && !node.internalJointKtheta
                    ? { internalJointKtheta: DEFAULT_SEMI_RIGID_KTHETA }
                    : {}),
                });
              }}
              className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:disabled:bg-slate-900 dark:disabled:text-slate-500"
            >
              {isFreeNode ? (
                INTERNAL_JOINT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))
              ) : (
                <option value="rigid">剛接（支承固定）</option>
              )}
            </select>
          </label>
        </div>

        {/* Node-level semi-rigid rotational spring kθ */}
        {isFreeNode && node.internalJoint === 'semi_rigid' && (
          <div className="mt-2 rounded-md border border-amber-300/80 bg-amber-50/70 px-2.5 py-2 dark:border-amber-700/70 dark:bg-amber-950/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                  接點旋轉剛度 kθ ({fUnit}·m/rad)
                </span>
                <input
                  type="number"
                  min={1}
                  step={500}
                  value={getEffectiveSemiRigidKtheta(node.internalJointKtheta)}
                  onChange={(e) =>
                    updateNode({
                      internalJointKtheta: Math.max(1, Number(e.target.value) || DEFAULT_SEMI_RIGID_KTHETA),
                    })
                  }
                  className="w-24 rounded border border-amber-300 bg-white px-1.5 py-0.5 font-mono text-xs text-slate-800 dark:border-amber-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>
              <div className="flex items-center gap-1">
                {(
                  [
                    { label: '柔', val: 2000 },
                    { label: '中', val: 10000 },
                    { label: '剛', val: 50000 },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.val}
                    type="button"
                    onClick={() => updateNode({ internalJointKtheta: p.val })}
                    className="rounded border border-amber-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-300"
                  >
                    {p.label} {p.val}
                  </button>
                ))}
              </div>
            </div>
            <p className="mt-1 text-[10px] text-amber-800/90 dark:text-amber-300/90">
              本構關係 M = kθ·Δθ：相連桿件於此節點透過旋轉彈簧傳遞彎矩，並產生相對轉角 Δθ。
            </p>
          </div>
        )}

        {/* Optional springs row when not all DOFs locked */}
        {!allLocked && (hasKx || hasKy || hasKt) && (
          <div className="mt-2 grid grid-cols-3 gap-2">
            <label className="space-y-0.5">
              <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                水平彈簧 kx ({fUnit}/m)
              </span>
              <input
                type="number"
                min={0}
                step={100}
                disabled={rxLocked}
                value={rxLocked ? '' : (node.springKx ?? 0)}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  updateNode({
                    springKx: val > 0 ? val : undefined,
                    ...(val > 0 ? { internalJoint: 'rigid' as NodeInternalJoint } : {}),
                  });
                }}
                className="w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <label className="space-y-0.5">
              <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                垂直彈簧 ky ({fUnit}/m)
              </span>
              <input
                type="number"
                min={0}
                step={100}
                disabled={ryLocked}
                value={ryLocked ? '' : (node.springKy ?? 0)}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  updateNode({
                    springKy: val > 0 ? val : undefined,
                    ...(val > 0 ? { internalJoint: 'rigid' as NodeInternalJoint } : {}),
                  });
                }}
                className="w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <label className="space-y-0.5">
              <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                抗彎彈簧 kθ ({mUnit}/rad)
              </span>
              <input
                type="number"
                min={0}
                step={500}
                disabled={mzLocked}
                value={mzLocked ? '' : (node.springKtheta ?? 0)}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  updateNode({
                    springKtheta: val > 0 ? val : undefined,
                    ...(val > 0 ? { internalJoint: 'rigid' as NodeInternalJoint } : {}),
                  });
                }}
                className="w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
          </div>
        )}

        {/* Nodal Loads on this node */}
        <div className="mt-3 border-t border-blue-200/70 pt-2.5 dark:border-sky-800/60">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              此節點外力（支援數字或代數 P, M）
            </span>
            <button
              type="button"
              onClick={addNodeLoad}
              className="inline-flex items-center gap-1 rounded border border-blue-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 dark:border-sky-700 dark:bg-slate-900 dark:text-sky-300"
            >
              <Plus className="h-3 w-3" />
              <span>新增節點外力</span>
            </button>
          </div>
          {nodeLoads.length === 0 ? (
            <p className="mt-1 text-[11px] text-slate-400">此節點目前無外力</p>
          ) : (
            <div className="mt-1.5 space-y-1.5">
              {nodeLoads.map((nl) => (
                <div
                  key={nl.id}
                  className={`grid grid-cols-[1fr_1fr_1fr_28px] items-end gap-1.5 rounded-lg border p-2 ${
                    selection.focusLoadId === nl.id
                      ? 'border-violet-400 bg-violet-50/60 dark:border-violet-600 dark:bg-violet-950/30'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <label className="space-y-0.5">
                    <span className="block text-[10px] text-slate-500">Fx ({fUnit}, →)</span>
                    <InlineSymbolicInput
                      numValue={nl.fx}
                      exprValue={nl.fxExpr}
                      previewValues={symCtx.previewValues}
                      onCommit={(numVal, exprVal) =>
                        updateNodalLoad(nl.id, { fx: numVal, fxExpr: exprVal })
                      }
                      title="水平力 Fx"
                      placeholder="0 或 P"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="block text-[10px] text-slate-500">Fy ({fUnit}, ↑)</span>
                    <InlineSymbolicInput
                      numValue={nl.fy}
                      exprValue={nl.fyExpr}
                      previewValues={symCtx.previewValues}
                      onCommit={(numVal, exprVal) =>
                        updateNodalLoad(nl.id, { fy: numVal, fyExpr: exprVal })
                      }
                      title="垂直力 Fy"
                      placeholder="0 或 -P"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="block text-[10px] text-slate-500">Mz ({mUnit}, ↻+)</span>
                    <InlineSymbolicInput
                      numValue={nl.mz}
                      exprValue={nl.mzExpr}
                      previewValues={symCtx.previewValues}
                      onCommit={(numVal, exprVal) =>
                        updateNodalLoad(nl.id, { mz: numVal, mzExpr: exprVal })
                      }
                      title="節點彎矩 Mz"
                      placeholder="0 或 M"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => deleteNodalLoad(nl.id)}
                    aria-label="刪除此節點外力"
                    className="flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ===================== MEMBER INSPECTOR =====================
  const mem = model.members.find((m) => m.id === selection.id);
  if (!mem) return null;
  const nStart = model.nodes.find((n) => n.id === mem.startNodeId);
  const nEnd = model.nodes.find((n) => n.id === mem.endNodeId);
  const memLen =
    nStart && nEnd ? Math.hypot(nEnd.x - nStart.x, nEnd.y - nStart.y) : 0;

  const updateMember = (patch: Partial<FrameMember>) => {
    const becomesAxial = Boolean(patch.isAxial || patch.tensionOnly);
    onChangeModel((prev) => ({
      ...prev,
      members: prev.members.map((m) => (m.id === mem.id ? { ...m, ...patch } : m)),
      memberLoads: becomesAxial
        ? prev.memberLoads.filter((ml) => ml.memberId !== mem.id)
        : prev.memberLoads,
    }));
  };

  const deleteThisMember = () => {
    if (model.members.length <= 1) return;
    onChangeModel((prev) => ({
      ...prev,
      members: prev.members.filter((m) => m.id !== mem.id),
      memberLoads: prev.memberLoads.filter((ml) => ml.memberId !== mem.id),
    }));
    onSelect(null);
  };

  const memLoads = model.memberLoads.filter((ml) => ml.memberId === mem.id);

  const addMemberLoad = (type: MemberLoadType) => {
    const id = `ml-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const midA = Number((memLen / 2).toFixed(2)) || 2;
    const newLoad: MemberLoad =
      type === 'point'
        ? { id, memberId: mem.id, type: 'point', direction: 'global_y', w: 20, a: midA }
        : type === 'linear'
          ? { id, memberId: mem.id, type: 'linear', direction: 'global_y', w: 0, w2: 20 }
          : type === 'moment'
            ? { id, memberId: mem.id, type: 'moment', direction: 'global_y', w: 15, a: midA }
            : type === 'uniform_moment'
              ? { id, memberId: mem.id, type: 'uniform_moment', direction: 'global_y', w: 10 }
              : { id, memberId: mem.id, type: 'udl', direction: 'global_y', w: 15 };
    onChangeModel((prev) => ({
      ...prev,
      memberLoads: [...prev.memberLoads, newLoad],
    }));
    onSelect({ kind: 'member', id: mem.id, focusLoadId: id });
  };

  const updateMemberLoad = (loadId: string, patch: Partial<MemberLoad>) => {
    onChangeModel((prev) => ({
      ...prev,
      memberLoads: prev.memberLoads.map((ml) =>
        ml.id === loadId ? { ...ml, ...patch } : ml
      ),
    }));
  };

  const deleteMemberLoad = (loadId: string) => {
    onChangeModel((prev) => ({
      ...prev,
      memberLoads: prev.memberLoads.filter((ml) => ml.id !== loadId),
    }));
  };

  return (
    <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3 text-xs dark:border-sky-800/70 dark:bg-sky-950/25">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200/70 pb-2 dark:border-sky-800/60">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center rounded bg-blue-600 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">
            桿件 {mem.id}
          </span>
          <span className="font-mono text-slate-600 dark:text-slate-300">
            {mem.startNodeId} → {mem.endNodeId}（L = {fmtNum(memLen, 2)} m）
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={deleteThisMember}
            disabled={model.members.length <= 1}
            className="inline-flex items-center gap-1 rounded border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-40 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-400"
          >
            <Trash2 className="h-3 w-3" />
            <span>刪除桿件</span>
          </button>
          <button
            type="button"
            onClick={() => onSelect(null)}
            aria-label="關閉編輯面板"
            className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Member Stiffness & Type */}
      <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="space-y-0.5">
          <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
            桿件性質
          </span>
          <div className="grid grid-cols-4 gap-1 rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => updateMember({ isRigid: false, isAxial: false, tensionOnly: false })}
              className={`rounded py-1 text-[11px] font-semibold transition-colors ${
                !mem.isRigid && !mem.isAxial && !mem.tensionOnly
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              一般
            </button>
            <button
              type="button"
              onClick={() => updateMember({ isRigid: true, isAxial: false, tensionOnly: false })}
              className={`rounded py-1 text-[11px] font-semibold transition-colors ${
                mem.isRigid && !mem.isAxial && !mem.tensionOnly
                  ? 'bg-amber-500 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              剛性 ∞
            </button>
            <button
              type="button"
              onClick={() => updateMember({ isAxial: true, isRigid: false, tensionOnly: false })}
              className={`rounded py-1 text-[11px] font-semibold transition-colors ${
                mem.isAxial && !mem.tensionOnly
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              軸力桿
            </button>
            <button
              type="button"
              onClick={() => updateMember({ isAxial: true, isRigid: false, tensionOnly: true })}
              title="只受拉桿件（雙端鉸接；受壓時自動鬆弛退出工作 N = 0）"
              className={`rounded py-1 text-[11px] font-semibold transition-colors ${
                mem.tensionOnly
                  ? 'bg-cyan-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              只受拉
            </button>
          </div>
        </div>

        <label className="space-y-0.5">
          <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
            {mem.isAxial || mem.tensionOnly
              ? '相對斷面積 A / A₀'
              : mem.isRigid
                ? '抗彎剛度'
                : '相對慣性矩 I / I₀'}
          </span>
          {mem.isRigid && !mem.isAxial && !mem.tensionOnly ? (
            <div className="flex h-[28px] items-center justify-center rounded border border-amber-300 bg-amber-50 font-mono text-xs font-bold text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
              EI = ∞
            </div>
          ) : mem.isAxial || mem.tensionOnly ? (
            <input
              type="number"
              step={0.5}
              min={0.1}
              value={mem.aRel}
              onChange={(e) =>
                updateMember({ aRel: Math.max(0.1, Number(e.target.value) || 1) })
              }
              className={`w-full rounded border bg-white px-2 py-1 font-mono text-xs dark:bg-slate-950 ${
                mem.tensionOnly
                  ? 'border-cyan-400 dark:border-cyan-700'
                  : 'border-teal-400 dark:border-teal-700'
              }`}
            />
          ) : (
            <input
              type="number"
              step={0.5}
              min={0.1}
              value={mem.iRel}
              onChange={(e) =>
                updateMember({ iRel: Math.max(0.1, Number(e.target.value) || 1) })
              }
              className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          )}
        </label>

        {mem.tensionOnly ? (
          <div className="flex items-center rounded-md border border-cyan-200 bg-cyan-50/70 px-2.5 py-1.5 text-[11px] font-medium text-cyan-900 dark:border-cyan-800/70 dark:bg-cyan-950/40 dark:text-cyan-200">
            只受拉桿件（雙端鉸接，受壓自動鬆弛退出工作 N = 0，必計軸向變形 EA）
          </div>
        ) : !mem.isAxial && (() => {
          const relS = mem.releaseStart ?? (mem.hingeStart ? 'hinge' : 'rigid');
          const relE = mem.releaseEnd ?? (mem.hingeEnd ? 'hinge' : 'rigid');
          const hasSemi = relS === 'semi_rigid' || relE === 'semi_rigid';
          const nS = model.nodes.find((n) => n.id === mem.startNodeId);
          const nE = model.nodes.find((n) => n.id === mem.endNodeId);
          const memL = nS && nE ? Math.hypot(nE.x - nS.x, nE.y - nS.y) : 0;
          const memEI = model.baseEI * mem.iRel;
          const fixityPct = (kVal: number): string => {
            if (memL <= 1e-6 || mem.isRigid) return '—';
            const p = 1 / (1 + (3 * memEI) / (Math.max(1e-6, kVal) * memL));
            return `${(p * 100).toFixed(1)}%`;
          };
          return (
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-1.5">
                <label className="space-y-0.5">
                  <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    {mem.startNodeId} 端接頭
                  </span>
                  <select
                    value={relS}
                    onChange={(e) => {
                      const rel = e.target.value as MemberEndRelease;
                      updateMember({
                        releaseStart: rel,
                        hingeStart: rel === 'hinge' || rel === 'roller',
                        ...(rel === 'semi_rigid' && !mem.semiRigidKthetaStart
                          ? { semiRigidKthetaStart: DEFAULT_SEMI_RIGID_KTHETA }
                          : {}),
                      });
                    }}
                    className="w-full rounded border border-slate-300 bg-white px-1 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                  >
                    {INTERNAL_JOINT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-0.5">
                  <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    {mem.endNodeId} 端接頭
                  </span>
                  <select
                    value={relE}
                    onChange={(e) => {
                      const rel = e.target.value as MemberEndRelease;
                      updateMember({
                        releaseEnd: rel,
                        hingeEnd: rel === 'hinge' || rel === 'roller',
                        ...(rel === 'semi_rigid' && !mem.semiRigidKthetaEnd
                          ? { semiRigidKthetaEnd: DEFAULT_SEMI_RIGID_KTHETA }
                          : {}),
                      });
                    }}
                    className="w-full rounded border border-slate-300 bg-white px-1 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                  >
                    {INTERNAL_JOINT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {hasSemi && (
                <div className="grid grid-cols-2 gap-1.5 rounded-md border border-amber-300/80 bg-amber-50/70 p-1.5 dark:border-amber-700/70 dark:bg-amber-950/30">
                  {relS === 'semi_rigid' ? (
                    <label className="space-y-0.5">
                      <span className="flex items-center justify-between text-[10px] font-semibold text-amber-900 dark:text-amber-200">
                        <span>{mem.startNodeId} 端 kθ</span>
                        <span className="font-mono text-[9px] text-amber-700 dark:text-amber-300">
                          固接率 {fixityPct(getEffectiveSemiRigidKtheta(mem.semiRigidKthetaStart))}
                        </span>
                      </span>
                      <input
                        type="number"
                        min={1}
                        step={500}
                        value={getEffectiveSemiRigidKtheta(mem.semiRigidKthetaStart)}
                        onChange={(e) =>
                          updateMember({
                            semiRigidKthetaStart: Math.max(
                              1,
                              Number(e.target.value) || DEFAULT_SEMI_RIGID_KTHETA
                            ),
                          })
                        }
                        className="w-full rounded border border-amber-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-amber-700 dark:bg-slate-950"
                      />
                    </label>
                  ) : (
                    <div />
                  )}
                  {relE === 'semi_rigid' ? (
                    <label className="space-y-0.5">
                      <span className="flex items-center justify-between text-[10px] font-semibold text-amber-900 dark:text-amber-200">
                        <span>{mem.endNodeId} 端 kθ</span>
                        <span className="font-mono text-[9px] text-amber-700 dark:text-amber-300">
                          固接率 {fixityPct(getEffectiveSemiRigidKtheta(mem.semiRigidKthetaEnd))}
                        </span>
                      </span>
                      <input
                        type="number"
                        min={1}
                        step={500}
                        value={getEffectiveSemiRigidKtheta(mem.semiRigidKthetaEnd)}
                        onChange={(e) =>
                          updateMember({
                            semiRigidKthetaEnd: Math.max(
                              1,
                              Number(e.target.value) || DEFAULT_SEMI_RIGID_KTHETA
                            ),
                          })
                        }
                        className="w-full rounded border border-amber-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-amber-700 dark:bg-slate-950"
                      />
                    </label>
                  ) : (
                    <div />
                  )}
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Member Loads on this member */}
      <div className="mt-3 border-t border-blue-200/70 pt-2.5 dark:border-sky-800/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            此桿件載重（支援數字或代數 P, w）
          </span>
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { type: 'udl', label: '均佈' },
                { type: 'point', label: '集中力' },
                { type: 'linear', label: '線性/三角' },
                { type: 'moment', label: '集中彎矩' },
                { type: 'uniform_moment', label: '均佈彎矩' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.type}
                type="button"
                onClick={() => addMemberLoad(btn.type)}
                className="inline-flex items-center gap-0.5 rounded border border-blue-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 dark:border-sky-700 dark:bg-slate-900 dark:text-sky-300"
              >
                <Plus className="h-3 w-3" />
                <span>{btn.label}</span>
              </button>
            ))}
          </div>
        </div>

        {memLoads.length === 0 ? (
          <p className="mt-1 text-[11px] text-slate-400">此桿件目前無外載重</p>
        ) : (
          <div className="mt-1.5 space-y-1.5">
            {memLoads.map((ml) => (
              <div
                key={ml.id}
                className={`grid grid-cols-2 gap-1.5 rounded-lg border p-2 sm:grid-cols-[96px_124px_minmax(80px,1fr)_168px_28px] sm:items-center ${
                  selection.focusLoadId === ml.id
                    ? 'border-violet-400 bg-violet-50/60 dark:border-violet-600 dark:bg-violet-950/30'
                    : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                }`}
              >
                <select
                  value={ml.type}
                  onChange={(e) => {
                    const nextType = e.target.value as MemberLoadType;
                    const nextDir: LoadDirection =
                      nextType === 'point' && ml.direction === 'global_y_proj'
                        ? 'global_y'
                        : nextType === 'point' && ml.direction === 'global_x_proj'
                          ? 'global_x'
                          : ml.direction;
                    updateMemberLoad(ml.id, { type: nextType, direction: nextDir });
                  }}
                  className="min-w-0 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                >
                  {LOAD_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {ml.type !== 'moment' && ml.type !== 'uniform_moment' ? (
                  <select
                    value={ml.direction}
                    onChange={(e) =>
                      updateMemberLoad(ml.id, {
                        direction: e.target.value as LoadDirection,
                      })
                    }
                    className="min-w-0 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                  >
                    {LOAD_DIR_OPTIONS.filter(
                      (opt) =>
                        ml.type !== 'point' ||
                        (opt.value !== 'global_y_proj' && opt.value !== 'global_x_proj')
                    ).map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="truncate text-[11px] text-slate-500">
                    {ml.type === 'uniform_moment' ? `均佈彎矩 (${mUnit}/m)` : `集中彎矩 (${mUnit})`}
                  </span>
                )}
                <InlineSymbolicInput
                  numValue={ml.w}
                  exprValue={ml.wExpr}
                  previewValues={symCtx.previewValues}
                  onCommit={(numVal, exprVal) =>
                    updateMemberLoad(ml.id, { w: numVal, wExpr: exprVal })
                  }
                  title="載重大小"
                  placeholder={ml.type === 'point' ? 'P 或數值' : 'w 或數值'}
                />
                {ml.type === 'point' || ml.type === 'moment' ? (
                  <input
                    type="number"
                    step={0.5}
                    min={0}
                    max={memLen || undefined}
                    value={ml.a ?? Number((memLen / 2).toFixed(2))}
                    onChange={(e) =>
                      updateMemberLoad(ml.id, { a: Math.max(0, Number(e.target.value) || 0) })
                    }
                    title="距起點距離 a (m)"
                    placeholder="a (m)"
                    className="min-w-0 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                ) : ml.type === 'linear' ? (
                  <InlineSymbolicInput
                    numValue={ml.w2 ?? 0}
                    exprValue={ml.w2Expr}
                    previewValues={symCtx.previewValues}
                    onCommit={(numVal, exprVal) =>
                      updateMemberLoad(ml.id, { w2: numVal, w2Expr: exprVal })
                    }
                    title="終點強度 w2"
                    placeholder="w2"
                  />
                ) : ml.type === 'udl' || ml.type === 'uniform_moment' ? (
                  <div className="col-span-2 flex items-center gap-1 sm:col-span-1">
                    <input
                      type="number"
                      step={0.5}
                      min={0}
                      max={memLen || undefined}
                      value={ml.a ?? 0}
                      onChange={(e) => {
                        const nextA = Math.max(0, Math.min(memLen, Number(e.target.value) || 0));
                        const curB = ml.b ?? memLen;
                        const isFull = nextA <= 1e-4 && curB >= memLen - 1e-4;
                        updateMemberLoad(ml.id, {
                          a: isFull ? undefined : nextA,
                          b: isFull ? undefined : Math.max(curB, nextA),
                        });
                      }}
                      title="均佈起點距離 a (m)（亦可於畫布直接拖拉起點方塊）"
                      placeholder="a"
                      className="min-w-0 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                    <span className="shrink-0 text-[10px] text-slate-400">~</span>
                    <input
                      type="number"
                      step={0.5}
                      min={0}
                      max={memLen || undefined}
                      value={ml.b ?? Number(memLen.toFixed(2))}
                      onChange={(e) => {
                        const nextB = Math.max(0, Math.min(memLen, Number(e.target.value) || 0));
                        const curA = ml.a ?? 0;
                        const isFull = curA <= 1e-4 && nextB >= memLen - 1e-4;
                        updateMemberLoad(ml.id, {
                          a: isFull ? undefined : Math.min(curA, nextB),
                          b: isFull ? undefined : nextB,
                        });
                      }}
                      title="均佈終點距離 b (m)（亦可於畫布直接拖拉終點方塊）"
                      placeholder="b"
                      className="min-w-0 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                ) : (
                  <span className="text-[10px] text-slate-400">全跨</span>
                )}
                <button
                  type="button"
                  onClick={() => deleteMemberLoad(ml.id)}
                  aria-label="刪除此桿件載重"
                  className="flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
                {ml.type === 'linear' && (
                  <div className="col-span-2 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-1.5 text-[11px] sm:col-span-5 dark:border-slate-800">
                    <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      作用區間 (m)：
                    </span>
                    <div className="flex w-44 items-center gap-1">
                      <input
                        type="number"
                        step={0.5}
                        min={0}
                        max={memLen || undefined}
                        value={ml.a ?? 0}
                        onChange={(e) => {
                          const nextA = Math.max(0, Math.min(memLen, Number(e.target.value) || 0));
                          const curB = ml.b ?? memLen;
                          const isFull = nextA <= 1e-4 && curB >= memLen - 1e-4;
                          updateMemberLoad(ml.id, {
                            a: isFull ? undefined : nextA,
                            b: isFull ? undefined : Math.max(curB, nextA),
                          });
                        }}
                        title="線性載重起點距離 a (m)（亦可於畫布直接拖拉起點方塊）"
                        placeholder="起點 a"
                        className="min-w-0 w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                      <span className="shrink-0 text-[10px] text-slate-400">~</span>
                      <input
                        type="number"
                        step={0.5}
                        min={0}
                        max={memLen || undefined}
                        value={ml.b ?? Number(memLen.toFixed(2))}
                        onChange={(e) => {
                          const nextB = Math.max(0, Math.min(memLen, Number(e.target.value) || 0));
                          const curA = ml.a ?? 0;
                          const isFull = curA <= 1e-4 && nextB >= memLen - 1e-4;
                          updateMemberLoad(ml.id, {
                            a: isFull ? undefined : Math.min(curA, nextB),
                            b: isFull ? undefined : nextB,
                          });
                        }}
                        title="線性載重終點距離 b (m)（亦可於畫布直接拖拉終點方塊）"
                        placeholder="終點 b"
                        className="min-w-0 w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
