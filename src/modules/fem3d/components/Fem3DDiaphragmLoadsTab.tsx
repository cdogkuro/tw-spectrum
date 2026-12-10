import React, { useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  Check,
  Layers,
  Plus,
  RefreshCw,
  Trash2,
  Weight,
} from 'lucide-react';
import type { Diaphragm3D, Model3D, NodalLoad3D } from '../types/fem3d';
import { applyFloorLoadToBeams, detectDiaphragmsFromNodes } from '../data/fem3dPresets';
import { Fem3DNumberInput } from './Fem3DNumberInput';

const TF_DIV = 9.80665;
const INPUT_CLS =
  'w-full px-2 py-1 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500';

// ============================================================================
// 1. Rigid Diaphragm Configuration Tab (比照 ETABS / MIDAS Gen 樓層橫隔版)
// ============================================================================

interface Fem3DDiaphragmTabProps {
  model: Model3D;
  onChangeModel: (next: Model3D) => void;
}

export const Fem3DDiaphragmTab: React.FC<Fem3DDiaphragmTabProps> = ({ model, onChangeModel }) => {
  const diaphragms = model.diaphragms ?? [];

  const handleAutoDetect = (defaultType: 'rigid' | 'none' = 'rigid') => {
    const detected = detectDiaphragmsFromNodes(
      model.nodes,
      defaultType,
      diaphragms,
      model.spectrumConfig.floorLoadKNm2
    );
    onChangeModel({ ...model, diaphragms: detected });
  };

  const handleSetAll = (type: 'rigid' | 'none') => {
    const base =
      diaphragms.length > 0
        ? diaphragms
        : detectDiaphragmsFromNodes(model.nodes, type, [], model.spectrumConfig.floorLoadKNm2);
    onChangeModel({
      ...model,
      diaphragms: base.map((d) => ({ ...d, type })),
    });
  };

  const handleToggleOne = (id: string, type: 'rigid' | 'none') => {
    onChangeModel({
      ...model,
      diaphragms: diaphragms.map((d) => (d.id === id ? { ...d, type } : d)),
    });
  };

  const handleUpdateDiaphragm = (id: string, patch: Partial<Diaphragm3D>) => {
    onChangeModel({
      ...model,
      diaphragms: diaphragms.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    });
  };

  const handleDeleteDiaphragm = (id: string) => {
    onChangeModel({
      ...model,
      diaphragms: diaphragms.filter((d) => d.id !== id),
    });
  };

  const activeRigidCount = diaphragms.filter((d) => d.type === 'rigid').length;

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-cyan-200 dark:border-cyan-900/60 bg-cyan-50/60 dark:bg-cyan-950/25 p-2.5 text-[11px] text-cyan-900 dark:text-cyan-200 leading-relaxed">
        <div className="font-bold flex items-center gap-1.5 mb-1">
          <Layers className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400" />
          剛性橫隔版運動學主從縮減（Rigid Diaphragm）
        </div>
        啟用後，同樓層所有無水平束制節點之平面內自由度{' '}
        <span className="font-mono font-semibold">(Ux, Uy, Rz)</span>{' '}
        會透過精確主從轉換矩陣耦合至樓層質心 3 自由度（含樓板平面旋轉慣量{' '}
        <span className="font-mono">Izz</span>），樓板面外彎曲與垂直自由度{' '}
        <span className="font-mono">(Uz, Rx, Ry)</span> 維持獨立釋放。
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => handleAutoDetect('rigid')}
          className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
        >
          <RefreshCw className="h-3 w-3" />
          自動偵測
        </button>
        <button
          type="button"
          onClick={() => handleSetAll('rigid')}
          className="px-2 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white text-[11px] font-semibold cursor-pointer"
        >
          全設剛性
        </button>
        <button
          type="button"
          onClick={() => handleSetAll('none')}
          className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
        >
          全設撓性
        </button>
      </div>

      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-0.5">
        <span>共設定 {diaphragms.length} 層樓板</span>
        <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-400">
          剛性啟用：{activeRigidCount} 層
        </span>
      </div>

      {diaphragms.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center space-y-2">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            目前尚未定義任何樓層橫隔版（結構以純空間構架自由度求解）。
          </p>
          <button
            type="button"
            onClick={() => handleAutoDetect('rigid')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            依節點高程自動建立各層剛性橫隔版
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {[...diaphragms].reverse().map((d) => {
            const floorNodes = model.nodes.filter(
              (n) =>
                Math.abs(n.z - d.elevationM) < 0.15 &&
                !n.restraint[0] &&
                !n.restraint[1] &&
                !n.restraint[5]
            );
            const isRigid = d.type === 'rigid';
            return (
              <div
                key={d.id}
                className={`rounded-lg border p-2.5 space-y-2 transition-colors ${
                  isRigid
                    ? 'border-cyan-300/80 dark:border-cyan-800 bg-cyan-50/40 dark:bg-cyan-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <input
                      type="text"
                      value={d.label}
                      onChange={(e) => handleUpdateDiaphragm(d.id, { label: e.target.value })}
                      className="w-12 px-1.5 py-0.5 text-xs font-bold font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                    />
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      Z={d.elevationM.toFixed(2)}m · {floorNodes.length} 節點
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[10px]">
                      <button
                        type="button"
                        onClick={() => handleToggleOne(d.id, 'rigid')}
                        className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                          isRigid
                            ? 'bg-cyan-600 text-white'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        剛性
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleOne(d.id, 'none')}
                        className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                          !isRigid
                            ? 'bg-slate-600 text-white'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        撓性
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteDiaphragm(d.id)}
                      title="移除此樓層橫隔版項目"
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {isRigid && floorNodes.length < 2 && (
                  <p className="text-[10px] text-amber-600 dark:text-amber-400">
                    此高程自由節點少於 2 個，剛性橫隔版約束不會生效。
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 2. Loads & Mass Source Tab (樓板面載重 / 梁均佈載重 / 節點集中載重 / 集中質量)
// ============================================================================

interface Fem3DLoadsTabProps {
  model: Model3D;
  selectedNodeId: string | null;
  selectedElementId: string | null;
  onChangeModel: (next: Model3D) => void;
  onSelectNode?: (nodeId: string | null) => void;
  onSelectElement?: (elId: string | null) => void;
}

export const Fem3DLoadsTab: React.FC<Fem3DLoadsTabProps> = ({
  model,
  selectedNodeId,
  selectedElementId,
  onChangeModel,
  onSelectNode,
  onSelectElement,
}) => {
  const isTf = model.unitSystem === 'tf-m';
  const fUnit = isTf ? 'tf' : 'kN';
  const mUnit = isTf ? 'tf·m' : 'kN·m';
  const udlUnit = isTf ? 'tf/m' : 'kN/m';
  const areaUnit = isTf ? 'tf/m²' : 'kN/m²';
  const toDisp = (kn: number) => (isTf ? kn / TF_DIV : kn);
  const toKN = (disp: number) => (isTf ? disp * TF_DIV : disp);

  const [floorLoadInput, setFloorLoadInput] = useState(
    Number(toDisp(model.spectrumConfig.floorLoadKNm2).toFixed(2))
  );
  const [bulkBeamUdlDisp, setBulkBeamUdlDisp] = useState(Number(toDisp(18).toFixed(2)));
  const [targetFloorZ, setTargetFloorZ] = useState<string>('all');

  // New Nodal Load draft
  const elevatedNodes = useMemo(() => {
    const minZ = Math.min(...model.nodes.map((n) => n.z));
    return model.nodes.filter((n) => n.z > minZ + 0.05);
  }, [model.nodes]);

  const defaultLoadNodeId =
    selectedNodeId && model.nodes.some((n) => n.id === selectedNodeId)
      ? selectedNodeId
      : (elevatedNodes[elevatedNodes.length - 1]?.id ?? model.nodes[0]?.id ?? '');

  const [newNodeId, setNewNodeId] = useState<string>(defaultLoadNodeId);
  const [newFx, setNewFx] = useState(0);
  const [newFy, setNewFy] = useState(0);
  const [newFz, setNewFz] = useState(Number(toDisp(-50).toFixed(1)));
  const [newMx, setNewMx] = useState(0);
  const [newMy, setNewMy] = useState(0);
  const [newMz, setNewMz] = useState(0);

  // Extra Nodal Mass Weight draft
  const [extraWeightNodeId, setExtraWeightNodeId] = useState<string>(defaultLoadNodeId);
  const [extraWeightDisp, setExtraWeightDisp] = useState(Number(toDisp(100).toFixed(1)));

  const [feedback, setFeedback] = useState<string | null>(null);
  const flash = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2000);
  };

  const floorElevations = useMemo(() => {
    const zs: number[] = [];
    for (const n of model.nodes) {
      const z = Number(n.z.toFixed(2));
      if (!zs.some((v) => Math.abs(v - z) < 0.15)) zs.push(z);
    }
    zs.sort((a, b) => a - b);
    return zs.slice(1); // elevated only
  }, [model.nodes]);

  const effectiveLoadNodeId = model.nodes.some((n) => n.id === (selectedNodeId || newNodeId))
    ? (selectedNodeId || newNodeId)
    : defaultLoadNodeId;

  const handleApplyFloorAreaLoad = () => {
    const loadKNm2 = toKN(floorLoadInput);
    const zFilter = targetFloorZ === 'all' ? undefined : Number(targetFloorZ);
    const next = applyFloorLoadToBeams(model, loadKNm2, zFilter);
    onChangeModel(next);
    flash(
      `已將 ${floorLoadInput.toFixed(2)} ${areaUnit} 依從屬寬度分攤至${
        zFilter === undefined ? '所有樓層梁' : ` Z=${zFilter}m 樓層梁`
      }`
    );
  };

  const handleBulkBeamUdl = () => {
    const udlKNm = Math.max(0, toKN(bulkBeamUdlDisp));
    const zFilter = targetFloorZ === 'all' ? undefined : Number(targetFloorZ);
    const nodeById = new Map(model.nodes.map((n) => [n.id, n]));
    let count = 0;
    const nextElements = model.elements.map((el) => {
      if (el.role !== 'beam') return el;
      const ni = nodeById.get(el.iNodeId);
      const nj = nodeById.get(el.jNodeId);
      if (!ni || !nj) return el;
      if (zFilter !== undefined && Math.abs(0.5 * (ni.z + nj.z) - zFilter) > 0.2) return el;
      count++;
      return { ...el, udlGravityKNm: Number(udlKNm.toFixed(2)) };
    });
    onChangeModel({ ...model, elements: nextElements });
    flash(`已更新 ${count} 根梁均佈載重為 ${bulkBeamUdlDisp.toFixed(2)} ${udlUnit}`);
  };

  const handleAddNodalLoad = () => {
    const nodeId = effectiveLoadNodeId;
    if (!nodeId) return;
    if (
      Math.abs(newFx) < 1e-6 &&
      Math.abs(newFy) < 1e-6 &&
      Math.abs(newFz) < 1e-6 &&
      Math.abs(newMx) < 1e-6 &&
      Math.abs(newMy) < 1e-6 &&
      Math.abs(newMz) < 1e-6
    ) {
      return;
    }
    const nl: NodalLoad3D = {
      id: `NL_${Date.now().toString(36).slice(-4)}`,
      nodeId,
      fx: Number(toKN(newFx).toFixed(3)),
      fy: Number(toKN(newFy).toFixed(3)),
      fz: Number(toKN(newFz).toFixed(3)),
      mx: Number(toKN(newMx).toFixed(3)),
      my: Number(toKN(newMy).toFixed(3)),
      mz: Number(toKN(newMz).toFixed(3)),
    };
    onChangeModel({
      ...model,
      nodalLoads: [...model.nodalLoads, nl],
    });
    onSelectNode?.(nodeId);
    flash(`已於節點 ${nodeId} 施加集中載重`);
  };

  const handleDeleteNodalLoad = (id: string) => {
    onChangeModel({
      ...model,
      nodalLoads: model.nodalLoads.filter((l) => l.id !== id),
    });
  };

  const handleSetExtraWeight = () => {
    const nodeId = model.nodes.some((n) => n.id === extraWeightNodeId)
      ? extraWeightNodeId
      : defaultLoadNodeId;
    if (!nodeId) return;
    const wKN = Math.max(0, Number(toKN(extraWeightDisp).toFixed(2)));
    onChangeModel({
      ...model,
      nodes: model.nodes.map((n) => (n.id === nodeId ? { ...n, extraWeightKN: wKN } : n)),
    });
    onSelectNode?.(nodeId);
    flash(`已設定節點 ${nodeId} 額外地震重量 = ${extraWeightDisp.toFixed(1)} ${fUnit}`);
  };

  const beams = useMemo(() => model.elements.filter((el) => el.role === 'beam'), [model.elements]);
  const nodesWithExtraWeight = useMemo(
    () => model.nodes.filter((n) => (n.extraWeightKN ?? 0) > 0),
    [model.nodes]
  );

  return (
    <div className="space-y-4">
      {feedback && (
        <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
          <Check className="h-3.5 w-3.5 shrink-0" />
          {feedback}
        </div>
      )}

      {/* === 1. Mass Source === */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2.5 space-y-2">
        <div className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
          <Weight className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
          地震質量來源設定 (Mass Source)
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={model.spectrumConfig.includeSelfWeight}
            onChange={(e) =>
              onChangeModel({
                ...model,
                spectrumConfig: { ...model.spectrumConfig, includeSelfWeight: e.target.checked },
              })
            }
            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          計入梁柱桿件自重（γ × A × L）
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={model.spectrumConfig.convertNodalFzToMass ?? true}
            onChange={(e) =>
              onChangeModel({
                ...model,
                spectrumConfig: {
                  ...model.spectrumConfig,
                  convertNodalFzToMass: e.target.checked,
                },
              })
            }
            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          節點向下載重 (Fz &lt; 0) 自動轉為地震質量
        </label>
      </div>

      {/* === 2. Floor Area Load & Bulk Beam UDL === */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
            <ArrowDownToLine className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
            樓板面載重 / 梁均佈載重 (UDL)
          </span>
          <select
            value={targetFloorZ}
            onChange={(e) => setTargetFloorZ(e.target.value)}
            className="px-1.5 py-0.5 text-[10px] font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
          >
            <option value="all">全部樓層</option>
            {floorElevations.map((z, idx) => (
              <option key={z} value={String(z)}>
                {idx === floorElevations.length - 1 ? 'RF' : `${idx + 2}F`} (Z={z}m)
              </option>
            ))}
          </select>
        </div>

        {/* Floor area load distribution */}
        <div className="flex items-end gap-1.5">
          <label className="flex-1 text-[10px] text-slate-500 dark:text-slate-400">
            樓板面載重 ({areaUnit})
            <Fem3DNumberInput
              value={floorLoadInput}
              min={0}
              max={100}
              decimals={2}
              onChange={setFloorLoadInput}
              className={`mt-0.5 ${INPUT_CLS}`}
            />
          </label>
          <button
            type="button"
            onClick={handleApplyFloorAreaLoad}
            className="shrink-0 px-2.5 py-1.5 rounded-md bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-semibold cursor-pointer"
          >
            分攤至各梁
          </button>
        </div>

        {/* Direct beam UDL batch override */}
        <div className="flex items-end gap-1.5 pt-1 border-t border-slate-200/70 dark:border-slate-800">
          <label className="flex-1 text-[10px] text-slate-500 dark:text-slate-400">
            直接統一設定梁均佈載重 ({udlUnit})
            <Fem3DNumberInput
              value={bulkBeamUdlDisp}
              min={0}
              max={500}
              decimals={2}
              onChange={setBulkBeamUdlDisp}
              className={`mt-0.5 ${INPUT_CLS}`}
            />
          </label>
          <button
            type="button"
            onClick={handleBulkBeamUdl}
            className="shrink-0 px-2.5 py-1.5 rounded-md border border-violet-300 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/40 hover:bg-violet-100 text-violet-700 dark:text-violet-300 text-[11px] font-semibold cursor-pointer"
          >
            批次套用
          </button>
        </div>

        {/* Individual Beam UDL Quick List */}
        {beams.length > 0 && (
          <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800 space-y-1">
            <div className="flex justify-between text-[10px] text-slate-500 dark:text-slate-400">
              <span>單根梁均佈載重微調（共 {beams.length} 根）</span>
              <span>單位：{udlUnit}</span>
            </div>
            <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              {beams.map((b) => (
                <div
                  key={b.id}
                  onClick={() => onSelectElement?.(b.id)}
                  className={`flex items-center justify-between gap-2 px-2 py-1 text-[11px] cursor-pointer ${
                    selectedElementId === b.id
                      ? 'bg-violet-50 dark:bg-violet-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                    {b.id}{' '}
                    <span className="font-normal text-slate-400">
                      ({b.iNodeId}→{b.jNodeId})
                    </span>
                  </span>
                  <div className="w-20" onClick={(e) => e.stopPropagation()}>
                    <Fem3DNumberInput
                      value={Number(toDisp(b.udlGravityKNm ?? 0).toFixed(2))}
                      min={0}
                      max={1000}
                      decimals={2}
                      onChange={(val) =>
                        onChangeModel({
                          ...model,
                          elements: model.elements.map((el) =>
                            el.id === b.id
                              ? { ...el, udlGravityKNm: Number(toKN(val).toFixed(2)) }
                              : el
                          ),
                        })
                      }
                      className="w-full px-1.5 py-0.5 text-right text-[11px] font-mono rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* === 3. Nodal Concentrated Loads (Fx, Fy, Fz, Mx, My, Mz) === */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
            節點集中載重 (Nodal Loads)
          </span>
          <span className="text-[10px] font-mono text-slate-400">
            {model.nodalLoads.length} 筆（-Z 向下）
          </span>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
            目標節點
          </label>
          <select
            value={effectiveLoadNodeId}
            onChange={(e) => {
              setNewNodeId(e.target.value);
              onSelectNode?.(e.target.value);
            }}
            className="flex-1 px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
          >
            {model.nodes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.id} ({n.x}, {n.y}, {n.z}m)
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <label className="text-[10px] text-slate-500 dark:text-slate-400">
            Fx ({fUnit})
            <Fem3DNumberInput
              value={newFx}
              decimals={1}
              onChange={setNewFx}
              className={`mt-0.5 ${INPUT_CLS}`}
            />
          </label>
          <label className="text-[10px] text-slate-500 dark:text-slate-400">
            Fy ({fUnit})
            <Fem3DNumberInput
              value={newFy}
              decimals={1}
              onChange={setNewFy}
              className={`mt-0.5 ${INPUT_CLS}`}
            />
          </label>
          <label className="text-[10px] text-slate-500 dark:text-slate-400">
            Fz ({fUnit})
            <Fem3DNumberInput
              value={newFz}
              decimals={1}
              onChange={setNewFz}
              className={`mt-0.5 ${INPUT_CLS}`}
            />
          </label>
          <label className="text-[10px] text-slate-500 dark:text-slate-400">
            Mx ({mUnit})
            <Fem3DNumberInput
              value={newMx}
              decimals={1}
              onChange={setNewMx}
              className={`mt-0.5 ${INPUT_CLS}`}
            />
          </label>
          <label className="text-[10px] text-slate-500 dark:text-slate-400">
            My ({mUnit})
            <Fem3DNumberInput
              value={newMy}
              decimals={1}
              onChange={setNewMy}
              className={`mt-0.5 ${INPUT_CLS}`}
            />
          </label>
          <label className="text-[10px] text-slate-500 dark:text-slate-400">
            Mz ({mUnit})
            <Fem3DNumberInput
              value={newMz}
              decimals={1}
              onChange={setNewMz}
              className={`mt-0.5 ${INPUT_CLS}`}
            />
          </label>
        </div>

        <button
          type="button"
          onClick={handleAddNodalLoad}
          className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          施加節點集中載重（於 3D 畫面即時顯示箭頭）
        </button>

        {model.nodalLoads.length > 0 && (
          <div className="space-y-1 max-h-40 overflow-y-auto">
            {model.nodalLoads.map((nl) => (
              <div
                key={nl.id}
                onClick={() => onSelectNode?.(nl.nodeId)}
                className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md border border-rose-200/70 dark:border-rose-900/60 bg-white dark:bg-slate-900 text-[11px] font-mono cursor-pointer hover:bg-rose-50/40 dark:hover:bg-rose-950/20"
              >
                <div className="min-w-0 truncate">
                  <span className="font-bold text-rose-700 dark:text-rose-400 mr-1.5">
                    {nl.nodeId}
                  </span>
                  <span className="text-slate-600 dark:text-slate-300">
                    {[
                      nl.fx !== 0 ? `Fx=${toDisp(nl.fx).toFixed(1)}` : null,
                      nl.fy !== 0 ? `Fy=${toDisp(nl.fy).toFixed(1)}` : null,
                      nl.fz !== 0 ? `Fz=${toDisp(nl.fz).toFixed(1)}` : null,
                      nl.mx !== 0 ? `Mx=${toDisp(nl.mx).toFixed(1)}` : null,
                      nl.my !== 0 ? `My=${toDisp(nl.my).toFixed(1)}` : null,
                      nl.mz !== 0 ? `Mz=${toDisp(nl.mz).toFixed(1)}` : null,
                    ]
                      .filter(Boolean)
                      .join(', ')}{' '}
                    {fUnit}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteNodalLoad(nl.id);
                  }}
                  className="shrink-0 p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* === 4. Nodal Extra Seismic Weight (e.g. Roof Water Tank / Equipment) === */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2.5 space-y-2">
        <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
          節點額外集中重量（設備 / 水塔質量）
        </div>
        <div className="flex items-end gap-1.5">
          <label className="flex-1 text-[10px] text-slate-500 dark:text-slate-400">
            節點
            <select
              value={extraWeightNodeId}
              onChange={(e) => setExtraWeightNodeId(e.target.value)}
              className="mt-0.5 w-full px-1.5 py-1 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
            >
              {model.nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.id} (Z={n.z}m)
                </option>
              ))}
            </select>
          </label>
          <label className="w-24 text-[10px] text-slate-500 dark:text-slate-400">
            重量 ({fUnit})
            <Fem3DNumberInput
              value={extraWeightDisp}
              min={0}
              max={10000}
              decimals={1}
              onChange={setExtraWeightDisp}
              className={`mt-0.5 ${INPUT_CLS}`}
            />
          </label>
          <button
            type="button"
            onClick={handleSetExtraWeight}
            className="shrink-0 px-2.5 py-1.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold cursor-pointer"
          >
            套用
          </button>
        </div>

        {nodesWithExtraWeight.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {nodesWithExtraWeight.map((n) => (
              <span
                key={n.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-mono"
              >
                {n.id}: {toDisp(n.extraWeightKN ?? 0).toFixed(1)} {fUnit}
                <button
                  type="button"
                  onClick={() =>
                    onChangeModel({
                      ...model,
                      nodes: model.nodes.map((x) =>
                        x.id === n.id ? { ...x, extraWeightKN: 0 } : x
                      ),
                    })
                  }
                  className="hover:text-rose-600 cursor-pointer"
                  title="清除此節點額外重量"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
