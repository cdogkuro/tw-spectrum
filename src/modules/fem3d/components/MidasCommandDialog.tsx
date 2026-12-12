import React, { useMemo, useState } from 'react';
import {
  Anchor,
  ArrowDownToLine,
  ArrowUpRight,
  Building2,
  Check,
  Copy,
  FolderOpen,
  Layers,
  MousePointer2,
  PlusCircle,
  Save,
  Scissors,
  Sliders,
  Sparkles,
  Spline,
  SquareStack,
  Table2,
  Trash2,
  Waypoints,
} from 'lucide-react';
import type {
  ElementRole3D,
  Model3D,
  Restraint6,
  SavedFem3DRecord,
} from '../types/fem3d';
import { FEM3D_PRESETS, generateBuildingGrid3D } from '../data/fem3dPresets';
import {
  assignElementPropertiesOp,
  assignNodalLoadsOp,
  assignSupportsOp,
  createElementOp,
  createNodeOp,
  divideElementsOp,
  extrudeNodesOp,
  SUPPORT_PRESETS,
  translateElementsOp,
  translateNodesOp,
  type MidasOpResult,
} from '../engine/midasModelOps';
import type { MidasCommandId } from './MidasRibbonBar';
import { Fem3DNumberInput } from './Fem3DNumberInput';
import { Fem3DMaterialsSectionsTab } from './Fem3DMaterialsSectionsTab';
import { Fem3DDiaphragmTab, Fem3DLoadsTab } from './Fem3DDiaphragmLoadsTab';
import { Fem3DGeometryEditor } from './Fem3DGeometryEditor';
import { Fem3DSpectrumPanel } from './Fem3DSpectrumPanel';

export interface CreateElementDraftSettings {
  role: ElementRole3D | 'auto';
  materialId: string;
  sectionId: string;
  betaDeg: number;
  udlGravityKNm: number;
  chainMode: boolean;
}

interface MidasCommandDialogProps {
  command: MidasCommandId;
  model: Model3D;
  selectedNodeIds: string[];
  selectedElementIds: string[];
  pendingStartNodeId: string | null;
  createElSettings: CreateElementDraftSettings;
  onChangeCreateElSettings: (next: CreateElementDraftSettings) => void;
  onClearPendingStartNode: () => void;
  onApplyModelOp: (res: MidasOpResult, selectCreated?: boolean) => void;
  onChangeModel: (next: Model3D, statusMsg?: string) => void;
  onChangeSelection: (nodeIds: string[], elementIds: string[]) => void;
  onOpenCommand: (cmd: MidasCommandId) => void;
  onDeleteSelected: () => void;
  savedRecords: SavedFem3DRecord[];
  onSaveRecord: (name: string) => void;
  onLoadRecord: (rec: SavedFem3DRecord) => void;
  onDeleteRecord: (id: string) => void;
  onToast?: (msg: string) => void;
}

const INPUT_CLS =
  'w-full px-2 py-1 text-xs rounded-[4px] border border-slate-300 dark:border-[#212c3d] bg-white dark:bg-[#0a0d13] text-slate-900 dark:text-[#f1f5f9] focus:outline-none focus:border-[#3b82f6]';

const APPLY_BTN_CLS =
  'w-full py-2 px-3 rounded-[4px] bg-[#2563eb] hover:bg-blue-500 text-white text-xs font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5';

const DOF_LABELS = ['Ux', 'Uy', 'Uz', 'Rx', 'Ry', 'Rz'] as const;
const TF_DIV = 9.80665;

function parseSpanArray(text: string, fallback: number[], minVal: number, maxVal: number): number[] {
  const nums = text
    .split(/[\s,，;；]+/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n >= minVal && n <= maxVal);
  return nums.length > 0 ? nums.slice(0, 8) : fallback;
}

const COMMAND_TITLES: Record<MidasCommandId, { title: string; subtitle: string; icon: React.FC<{ className?: string }> }> = {
  select: { title: '選取檢視器 (Inspector)', subtitle: '點選 3D 物件或 Shift+點選多選', icon: MousePointer2 },
  structure_wizard: { title: '建築結構精靈 (Structure Wizard)', subtitle: '範例範本 / 自訂不等跨構架', icon: Building2 },
  create_node: { title: '新增節點 (Create Nodes)', subtitle: '輸入全域座標 (X, Y, Z) 與支承', icon: PlusCircle },
  create_element: { title: '互動拉桿 (Create Elements)', subtitle: '在 3D 視窗依序點選兩節點建立桿件', icon: Spline },
  translate: { title: '平移複製 / 移動 (Translate)', subtitle: '依向量 ΔX, ΔY, ΔZ 複製或移動選取物件', icon: Copy },
  extrude: { title: '節點擠出桿件 (Extrude)', subtitle: '由選取節點沿向量擠出柱/梁構件', icon: ArrowUpRight },
  divide: { title: '等分切割桿件 (Divide)', subtitle: '將選取桿件分割為 N 等段並建立中間節點', icon: Scissors },
  table_editor: { title: '節點 / 桿件表格編輯器', subtitle: '直接檢視與微調個別節點與桿件參數', icon: Table2 },
  assign_props: { title: '批次指派性質 (Assign Properties)', subtitle: '套用材料、斷面、類型、轉角至選取桿件', icon: Waypoints },
  materials_sections: { title: '材料與斷面庫 (Properties)', subtitle: '定義 E/ν/γ 材質與 RC/鋼構斷面尺寸', icon: Layers },
  supports: { title: '定義支承邊界 (Define Supports)', subtitle: '套用 6 自由度邊界束制至選取節點', icon: Anchor },
  diaphragm: { title: '樓層剛性橫隔版 (Diaphragm)', subtitle: '設定各層剛性樓板主從運動學約束', icon: SquareStack },
  nodal_loads: { title: '節點集中載重 (Nodal Loads)', subtitle: '批次施加 Fx/Fy/Fz/Mx/My/Mz 至選取節點', icon: ArrowDownToLine },
  loads_manager: { title: '載重與地震質量管理', subtitle: '樓板面載重分攤、梁 UDL、集中重量', icon: Layers },
  spectrum: { title: '台灣耐震反應譜設定', subtitle: '內建台灣規範震區與模組 01 一鍵同步', icon: Sliders },
  archive: { title: '專案存取管理 (Model Archive)', subtitle: '儲存、載入或刪除 3D 結構分析模型', icon: FolderOpen },
};

export const MidasCommandDialog: React.FC<MidasCommandDialogProps> = ({
  command,
  model,
  selectedNodeIds,
  selectedElementIds,
  pendingStartNodeId,
  createElSettings,
  onChangeCreateElSettings,
  onClearPendingStartNode,
  onApplyModelOp,
  onChangeModel,
  onChangeSelection,
  onOpenCommand,
  onDeleteSelected,
  savedRecords,
  onSaveRecord,
  onLoadRecord,
  onDeleteRecord,
  onToast,
}) => {
  const isTf = model.unitSystem === 'tf-m';
  const fUnit = isTf ? 'tf' : 'kN';
  const mUnit = isTf ? 'tf·m' : 'kN·m';
  const udlUnit = isTf ? 'tf/m' : 'kN/m';
  const toKN = (disp: number) => (isTf ? disp * TF_DIV : disp);

  // --- Structure Wizard state ---
  const [xSpansText, setXSpansText] = useState('6, 6');
  const [ySpansText, setYSpansText] = useState('5, 5');
  const [storyHeightsText, setStoryHeightsText] = useState('3.6, 3.4, 3.4');
  const [genSystem, setGenSystem] = useState<'rc' | 'steel'>('rc');
  const [genBrace, setGenBrace] = useState<'none' | 'eccentric_west_north' | 'symmetric_perimeter'>('none');
  const [genSetback, setGenSetback] = useState(false);
  const [genRigidDiaphragm, setGenRigidDiaphragm] = useState(true);
  const [genFloorLoad, setGenFloorLoad] = useState(6.8);

  // --- Create Node state ---
  const [cnX, setCnX] = useState(0);
  const [cnY, setCnY] = useState(0);
  const [cnZ, setCnZ] = useState(0);
  const [cnRestraint, setCnRestraint] = useState<Restraint6>([false, false, false, false, false, false]);

  // --- Manual Create Element fallback dropdowns ---
  const [manualNodeI, setManualNodeI] = useState('');
  const [manualNodeJ, setManualNodeJ] = useState('');

  // --- Translate state ---
  const [trTarget, setTrTarget] = useState<'auto' | 'nodes' | 'elements'>('auto');
  const [trCopy, setTrCopy] = useState(true);
  const [trDx, setTrDx] = useState(6);
  const [trDy, setTrDy] = useState(0);
  const [trDz, setTrDz] = useState(0);
  const [trTimes, setTrTimes] = useState(1);

  // --- Extrude state ---
  const [exDx, setExDx] = useState(0);
  const [exDy, setExDy] = useState(0);
  const [exDz, setExDz] = useState(3.4);
  const [exTimes, setExTimes] = useState(1);
  const [exRole, setExRole] = useState<ElementRole3D | 'auto'>('auto');
  const [exMatId, setExMatId] = useState(model.materials[0]?.id ?? '');
  const [exSecId, setExSecId] = useState(model.sections[0]?.id ?? '');

  // --- Divide state ---
  const [divideSegments, setDivideSegments] = useState(2);

  // --- Supports state ---
  const [supRestraint, setSupRestraint] = useState<Restraint6>([true, true, true, true, true, true]);

  // --- Assign Properties state ---
  const [apMatId, setApMatId] = useState('');
  const [apSecId, setApSecId] = useState('');
  const [apRole, setApRole] = useState<'' | ElementRole3D>('');
  const [apBeta, setApBeta] = useState<string>('');
  const [apUdl, setApUdl] = useState<string>('');

  // --- Batch Nodal Load state ---
  const [nlFx, setNlFx] = useState(0);
  const [nlFy, setNlFy] = useState(0);
  const [nlFz, setNlFz] = useState(-50);
  const [nlMx, setNlMx] = useState(0);
  const [nlMy, setNlMy] = useState(0);
  const [nlMz, setNlMz] = useState(0);
  const [nlMode, setNlMode] = useState<'add' | 'replace'>('add');

  // --- Archive save state ---
  const [saveName, setSaveName] = useState('');

  const meta = COMMAND_TITLES[command];
  const HeaderIcon = meta.icon;

  const resolvedCreateMatId = model.materials.some((m) => m.id === createElSettings.materialId)
    ? createElSettings.materialId
    : (model.materials[0]?.id ?? '');
  const resolvedCreateSecId = model.sections.some((s) => s.id === createElSettings.sectionId)
    ? createElSettings.sectionId
    : (model.sections[0]?.id ?? '');

  const resolvedExMatId = model.materials.some((m) => m.id === exMatId)
    ? exMatId
    : (model.materials[0]?.id ?? '');
  const resolvedExSecId = model.sections.some((s) => s.id === exSecId)
    ? exSecId
    : (model.sections[0]?.id ?? '');

  const singleSelectedNode = useMemo(() => {
    if (selectedNodeIds.length !== 1) return null;
    return model.nodes.find((n) => n.id === selectedNodeIds[0]) ?? null;
  }, [selectedNodeIds, model.nodes]);

  const singleSelectedElement = useMemo(() => {
    if (selectedElementIds.length !== 1) return null;
    const el = model.elements.find((e) => e.id === selectedElementIds[0]);
    if (!el) return null;
    const ni = model.nodes.find((n) => n.id === el.iNodeId);
    const nj = model.nodes.find((n) => n.id === el.jNodeId);
    const len = ni && nj ? Math.hypot(nj.x - ni.x, nj.y - ni.y, nj.z - ni.z) : 0;
    const mat = model.materials.find((m) => m.id === el.materialId);
    const sec = model.sections.find((s) => s.id === el.sectionId);
    return { el, len, mat, sec };
  }, [selectedElementIds, model.elements, model.nodes, model.materials, model.sections]);

  const handleGenerateCustomGrid = () => {
    const xSpans = parseSpanArray(xSpansText, [6, 6], 1.5, 25);
    const ySpans = parseSpanArray(ySpansText, [5, 5], 1.5, 25);
    const storyHeights = parseSpanArray(storyHeightsText, [3.6, 3.4, 3.4], 2.0, 12);

    const next = generateBuildingGrid3D({
      title: `${storyHeights.length} 層 ${xSpans.length}×${ySpans.length} 跨 ${
        genSystem === 'steel' ? '鋼構' : 'RC'
      } 建築`,
      description: `參數化產生：X=[${xSpans.join(', ')}]m · Y=[${ySpans.join(', ')}]m · H=[${storyHeights.join(', ')}]m${
        genRigidDiaphragm ? ' · 剛性橫隔版' : ''
      }`,
      xSpans,
      ySpans,
      storyHeights,
      systemType: genSystem,
      bracePattern: genBrace,
      topSetback: genSetback,
      enableRigidDiaphragm: genRigidDiaphragm,
      floorLoadKNm2: genFloorLoad,
      spectrumOverrides: {
        ...model.spectrumConfig,
        structuralSystemId: genSystem === 'steel' ? 'mf_1_1' : 'mf_1_2',
        isIrregularBuilding: genBrace === 'eccentric_west_north' || genSetback,
        floorLoadKNm2: genFloorLoad,
      },
    });
    next.unitSystem = model.unitSystem;
    onChangeModel(next, `已生成 ${next.title}（${next.nodes.length}N / ${next.elements.length}E）`);
    onChangeSelection([], []);
  };

  const handleApplyPreset = (presetId: string) => {
    const found = FEM3D_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    const built = found.build();
    built.unitSystem = model.unitSystem;
    onChangeModel(built, `已載入範例：${built.title}`);
    onChangeSelection([], []);
  };

  return (
    <div className="space-y-3 rounded-[6px] border border-slate-200 bg-slate-50/70 p-3 dark:border-[#212c3d] dark:bg-[#151c27]">
      {/* Dialog Title Header */}
      <div className="border-b border-slate-200 pb-2 dark:border-[#212c3d]">
        <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-slate-800 dark:text-[#f1f5f9]">
          <HeaderIcon className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-[#38bdf8]" />
          <span className="truncate">{meta.title}</span>
        </div>
        <div className="mt-1 text-[11px] leading-snug text-slate-500 dark:text-[#8494a7]">
          {meta.subtitle}
        </div>
      </div>

      {/* === 1. SELECT / INSPECTOR === */}
      {command === 'select' && (
        <div className="space-y-3">
          {selectedNodeIds.length === 0 && selectedElementIds.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-3.5 text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                尚未選取任何物件
              </p>
              <ul className="space-y-1 text-[11px] list-disc pl-4">
                <li>直接點擊 3D 視窗中的節點或桿件可單選。</li>
                <li>按住 <span className="font-mono font-bold">Shift</span> 點擊可多選多個節點或桿件。</li>
                <li>也可切換至左側「Works 工程樹」依樓層、類型、斷面一鍵整批選取。</li>
              </ul>
            </div>
          ) : (
            <>
              <div className="rounded-lg border border-amber-300/80 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20 p-2.5 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-amber-900 dark:text-amber-300">
                  <span>
                    已選取：{selectedNodeIds.length} 節點 · {selectedElementIds.length} 桿件
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeSelection([], [])}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  >
                    清除
                  </button>
                </div>

                {/* Quick Actions for current selection */}
                <div className="grid grid-cols-2 gap-1.5">
                  {selectedNodeIds.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenCommand('extrude')}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        擠出桿件 (Extrude)
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenCommand('supports')}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        指派支承 (Supports)
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenCommand('nodal_loads')}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        施加節點力 (Load)
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenCommand('translate')}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        平移複製 (Translate)
                      </button>
                    </>
                  )}
                  {selectedElementIds.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenCommand('assign_props')}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        指派材斷 (Props)
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenCommand('divide')}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        等分切割 (Divide)
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenCommand('translate')}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        平移複製 (Translate)
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={onDeleteSelected}
                    className="px-2 py-1 rounded border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-100 cursor-pointer"
                  >
                    刪除選取 (Del)
                  </button>
                </div>
              </div>

              {/* Single Node Quick Property Editor */}
              {singleSelectedNode && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2.5 space-y-2">
                  <div className="text-xs font-bold font-mono text-slate-900 dark:text-white">
                    節點 {singleSelectedNode.id} 座標與束制
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['x', 'y', 'z'] as const).map((axis) => (
                      <label key={axis} className="text-[10px] text-slate-500 dark:text-slate-400">
                        {axis.toUpperCase()} (m)
                        <Fem3DNumberInput
                          value={singleSelectedNode[axis]}
                          decimals={3}
                          onChange={(val) =>
                            onChangeModel({
                              ...model,
                              nodes: model.nodes.map((n) =>
                                n.id === singleSelectedNode.id ? { ...n, [axis]: val } : n
                              ),
                            })
                          }
                          className={`mt-0.5 font-mono ${INPUT_CLS}`}
                        />
                      </label>
                    ))}
                  </div>
                  <div className="grid grid-cols-6 gap-1 pt-1">
                    {DOF_LABELS.map((dof, i) => (
                      <label
                        key={dof}
                        className="flex flex-col items-center gap-0.5 text-[10px] font-mono text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        <span>{dof}</span>
                        <input
                          type="checkbox"
                          checked={singleSelectedNode.restraint[i]}
                          onChange={(e) => {
                            const nextR = [...singleSelectedNode.restraint] as Restraint6;
                            nextR[i] = e.target.checked;
                            onChangeModel({
                              ...model,
                              nodes: model.nodes.map((n) =>
                                n.id === singleSelectedNode.id ? { ...n, restraint: nextR } : n
                              ),
                            });
                          }}
                          className="rounded border-slate-300 text-blue-600"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Single Element Quick Property Editor */}
              {singleSelectedElement && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between font-mono font-bold text-slate-900 dark:text-white">
                    <span>
                      桿件 {singleSelectedElement.el.id} ({singleSelectedElement.el.iNodeId}→
                      {singleSelectedElement.el.jNodeId})
                    </span>
                    <span className="text-[11px] text-slate-500">
                      L={singleSelectedElement.len.toFixed(2)}m
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="text-[10px] text-slate-500 dark:text-slate-400">
                      材料
                      <select
                        value={singleSelectedElement.el.materialId}
                        onChange={(e) =>
                          onChangeModel({
                            ...model,
                            elements: model.elements.map((el) =>
                              el.id === singleSelectedElement.el.id
                                ? { ...el, materialId: e.target.value }
                                : el
                            ),
                          })
                        }
                        className={`mt-0.5 ${INPUT_CLS}`}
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
                        value={singleSelectedElement.el.sectionId}
                        onChange={(e) =>
                          onChangeModel({
                            ...model,
                            elements: model.elements.map((el) =>
                              el.id === singleSelectedElement.el.id
                                ? { ...el, sectionId: e.target.value }
                                : el
                            ),
                          })
                        }
                        className={`mt-0.5 ${INPUT_CLS}`}
                      >
                        {model.sections.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* === 2. STRUCTURE WIZARD === */}
      {command === 'structure_wizard' && (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-blue-500" />
              內建經典 3D 結構範例
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {FEM3D_PRESETS.map((p) => {
                const isCurrent = model.title === p.name;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleApplyPreset(p.id)}
                    className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                      isCurrent
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-sky-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:border-blue-300 dark:hover:border-sky-700 bg-slate-50/50 dark:bg-slate-950/50'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900 dark:text-white">{p.name}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                      {p.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                參數化不等跨 / 不等高構架精靈
              </span>
              <span className="text-[10px] text-slate-400">逗號分隔 (m)</span>
            </div>
            <div className="space-y-2">
              <label className="block text-[11px] text-slate-600 dark:text-slate-300">
                X 向各跨跨距 (m，例：6, 8, 6)
                <input
                  type="text"
                  value={xSpansText}
                  onChange={(e) => setXSpansText(e.target.value)}
                  className={`mt-0.5 font-mono ${INPUT_CLS}`}
                />
              </label>
              <label className="block text-[11px] text-slate-600 dark:text-slate-300">
                Y 向各跨跨距 (m，例：5, 6.5)
                <input
                  type="text"
                  value={ySpansText}
                  onChange={(e) => setYSpansText(e.target.value)}
                  className={`mt-0.5 font-mono ${INPUT_CLS}`}
                />
              </label>
              <label className="block text-[11px] text-slate-600 dark:text-slate-300">
                1F 至頂層各層高度 (m，例：4.2, 3.5, 3.5)
                <input
                  type="text"
                  value={storyHeightsText}
                  onChange={(e) => setStoryHeightsText(e.target.value)}
                  className={`mt-0.5 font-mono ${INPUT_CLS}`}
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] text-slate-600 dark:text-slate-300">
                樓板面載重 (kN/m²)
                <Fem3DNumberInput
                  value={genFloorLoad}
                  min={0}
                  max={40}
                  decimals={1}
                  onChange={setGenFloorLoad}
                  className={`mt-0.5 font-mono ${INPUT_CLS}`}
                />
              </label>
              <label className="text-[11px] text-slate-600 dark:text-slate-300">
                結構材料系統
                <select
                  value={genSystem}
                  onChange={(e) => setGenSystem(e.target.value as 'rc' | 'steel')}
                  className={`mt-0.5 ${INPUT_CLS}`}
                >
                  <option value="rc">RC 鋼筋混凝土</option>
                  <option value="steel">鋼結構 (BOX + H)</option>
                </select>
              </label>
            </div>

            <label className="block text-[11px] text-slate-600 dark:text-slate-300">
              斜撐配置
              <select
                value={genBrace}
                onChange={(e) =>
                  setGenBrace(
                    e.target.value as 'none' | 'eccentric_west_north' | 'symmetric_perimeter'
                  )
                }
                className={`mt-0.5 ${INPUT_CLS}`}
              >
                <option value="none">純抗彎矩構架（無斜撐）</option>
                <option value="symmetric_perimeter">周邊對稱同心斜撐</option>
                <option value="eccentric_west_north">西＋北側偏心斜撐（平扭耦合）</option>
              </select>
            </label>

            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={genRigidDiaphragm}
                  onChange={(e) => setGenRigidDiaphragm(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                自動啟用各樓層剛性橫隔版 (Rigid Diaphragm)
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={genSetback}
                  onChange={(e) => setGenSetback(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                頂部兩層立面退縮（縮減最右一跨）
              </label>
            </div>

            <button type="button" onClick={handleGenerateCustomGrid} className={APPLY_BTN_CLS}>
              <Check className="h-3.5 w-3.5" />
              套用並生成 3D 結構模型
            </button>
          </div>
        </div>
      )}

      {/* === 3. CREATE NODE === */}
      {command === 'create_node' && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <label className="text-[11px] text-slate-600 dark:text-slate-300">
              X (m)
              <Fem3DNumberInput
                value={cnX}
                decimals={3}
                onChange={setCnX}
                className={`mt-0.5 font-mono ${INPUT_CLS}`}
              />
            </label>
            <label className="text-[11px] text-slate-600 dark:text-slate-300">
              Y (m)
              <Fem3DNumberInput
                value={cnY}
                decimals={3}
                onChange={setCnY}
                className={`mt-0.5 font-mono ${INPUT_CLS}`}
              />
            </label>
            <label className="text-[11px] text-slate-600 dark:text-slate-300">
              Z (m)
              <Fem3DNumberInput
                value={cnZ}
                decimals={3}
                onChange={setCnZ}
                className={`mt-0.5 font-mono ${INPUT_CLS}`}
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
              <span>初始邊界束制</span>
              <div className="flex gap-1">
                {(['free', 'fixed', 'pin'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setCnRestraint([...SUPPORT_PRESETS[k].restraint] as Restraint6)}
                    className="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {SUPPORT_PRESETS[k].short}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-6 gap-1 rounded-lg border border-slate-200 dark:border-slate-800 p-2 bg-slate-50/70 dark:bg-slate-950/60">
              {DOF_LABELS.map((dof, i) => (
                <label
                  key={dof}
                  className="flex flex-col items-center gap-0.5 text-[10px] font-mono text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  <span>{dof}</span>
                  <input
                    type="checkbox"
                    checked={cnRestraint[i]}
                    onChange={(e) => {
                      const next = [...cnRestraint] as Restraint6;
                      next[i] = e.target.checked;
                      setCnRestraint(next);
                    }}
                    className="rounded border-slate-300 text-blue-600"
                  />
                </label>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              onApplyModelOp(
                createNodeOp(model, { x: cnX, y: cnY, z: cnZ, restraint: cnRestraint }),
                true
              )
            }
            className={APPLY_BTN_CLS}
          >
            <PlusCircle className="h-3.5 w-3.5" />
            Apply 新增節點
          </button>
        </div>
      )}

      {/* === 4. CREATE ELEMENTS (Interactive 3D Node-to-Node + Form) === */}
      {command === 'create_element' && (
        <div className="space-y-3">
          <div className="rounded-lg border border-cyan-300/80 dark:border-cyan-800 bg-cyan-50/60 dark:bg-cyan-950/30 p-2.5 text-[11px] text-cyan-950 dark:text-cyan-200 space-y-1">
            <div className="font-bold">3D 視窗直接點選兩節點連線建模</div>
            <p className="text-[11px] leading-relaxed">
              {pendingStartNodeId ? (
                <>
                  起點已選取：<span className="font-mono font-bold">{pendingStartNodeId}</span>，請點擊下一個目標節點完成拉桿。
                </>
              ) : (
                '請在右側 3D 畫面點擊起點節點 (I-Node)，移動滑鼠可即時預覽連線。'
              )}
            </p>
            {pendingStartNodeId && (
              <button
                type="button"
                onClick={onClearPendingStartNode}
                className="text-[11px] font-semibold text-cyan-700 dark:text-cyan-300 underline cursor-pointer"
              >
                取消目前起點 ({pendingStartNodeId})
              </button>
            )}
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] text-slate-600 dark:text-slate-300">
                構件角色
                <select
                  value={createElSettings.role}
                  onChange={(e) =>
                    onChangeCreateElSettings({
                      ...createElSettings,
                      role: e.target.value as ElementRole3D | 'auto',
                    })
                  }
                  className={`mt-0.5 ${INPUT_CLS}`}
                >
                  <option value="auto">自動判斷（垂直柱/水平梁/斜撐）</option>
                  <option value="column">柱 (Column)</option>
                  <option value="beam">梁 (Beam)</option>
                  <option value="brace">斜撐 (Brace)</option>
                </select>
              </label>
              <label className="text-[11px] text-slate-600 dark:text-slate-300">
                斷面轉角 β (°)
                <Fem3DNumberInput
                  value={createElSettings.betaDeg}
                  min={-180}
                  max={180}
                  decimals={0}
                  onChange={(v) => onChangeCreateElSettings({ ...createElSettings, betaDeg: v })}
                  className={`mt-0.5 font-mono ${INPUT_CLS}`}
                />
              </label>
            </div>

            <label className="block text-[11px] text-slate-600 dark:text-slate-300">
              材料 (Material)
              <select
                value={resolvedCreateMatId}
                onChange={(e) =>
                  onChangeCreateElSettings({ ...createElSettings, materialId: e.target.value })
                }
                className={`mt-0.5 ${INPUT_CLS}`}
              >
                {model.materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-[11px] text-slate-600 dark:text-slate-300">
              斷面 (Section)
              <select
                value={resolvedCreateSecId}
                onChange={(e) =>
                  onChangeCreateElSettings({ ...createElSettings, sectionId: e.target.value })
                }
                className={`mt-0.5 ${INPUT_CLS}`}
              >
                {model.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={createElSettings.chainMode}
                onChange={(e) =>
                  onChangeCreateElSettings({ ...createElSettings, chainMode: e.target.checked })
                }
                className="rounded border-slate-300 text-blue-600"
              />
              連續拉桿模式（完成後自動以終點為下一根起點）
            </label>
          </div>

          {/* Also allow explicit dropdown I/J creation */}
          <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              或直接指定起訖節點建立
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={manualNodeI}
                onChange={(e) => setManualNodeI(e.target.value)}
                className={`font-mono ${INPUT_CLS}`}
              >
                <option value="">起點 I-Node…</option>
                {model.nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.id} ({n.x},{n.y},{n.z})
                  </option>
                ))}
              </select>
              <select
                value={manualNodeJ}
                onChange={(e) => setManualNodeJ(e.target.value)}
                className={`font-mono ${INPUT_CLS}`}
              >
                <option value="">訖點 J-Node…</option>
                {model.nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.id} ({n.x},{n.y},{n.z})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() =>
                onApplyModelOp(
                  createElementOp(model, {
                    iNodeId: manualNodeI,
                    jNodeId: manualNodeJ,
                    role: createElSettings.role,
                    materialId: resolvedCreateMatId,
                    sectionId: resolvedCreateSecId,
                    betaDeg: createElSettings.betaDeg,
                    udlGravityKNm: createElSettings.udlGravityKNm,
                  }),
                  true
                )
              }
              className={APPLY_BTN_CLS}
            >
              <Spline className="h-3.5 w-3.5" />
              Apply 建立桿件
            </button>
          </div>
        </div>
      )}

      {/* === 5. TRANSLATE NODES / ELEMENTS === */}
      {command === 'translate' && (
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2 text-[11px] font-mono text-slate-600 dark:text-slate-300">
            目前選取：{selectedNodeIds.length} 節點 · {selectedElementIds.length} 桿件
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setTrCopy(true)}
              className={`py-1.5 rounded-md border text-xs font-bold cursor-pointer ${
                trCopy
                  ? 'border-blue-600 bg-blue-50 dark:bg-sky-950/50 text-blue-700 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Copy 複製
            </button>
            <button
              type="button"
              onClick={() => setTrCopy(false)}
              className={`py-1.5 rounded-md border text-xs font-bold cursor-pointer ${
                !trCopy
                  ? 'border-blue-600 bg-blue-50 dark:bg-sky-950/50 text-blue-700 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Move 移動
            </button>
          </div>

          <label className="block text-[11px] text-slate-600 dark:text-slate-300">
            作用對象
            <select
              value={trTarget}
              onChange={(e) => setTrTarget(e.target.value as 'auto' | 'nodes' | 'elements')}
              className={`mt-0.5 ${INPUT_CLS}`}
            >
              <option value="auto">自動依選取項目（桿件優先）</option>
              <option value="elements">僅選取桿件 ({selectedElementIds.length})</option>
              <option value="nodes">僅選取節點 ({selectedNodeIds.length})</option>
            </select>
          </label>

          <div className="grid grid-cols-3 gap-2">
            <label className="text-[11px] text-slate-600 dark:text-slate-300">
              dx (m)
              <Fem3DNumberInput
                value={trDx}
                decimals={2}
                onChange={setTrDx}
                className={`mt-0.5 font-mono ${INPUT_CLS}`}
              />
            </label>
            <label className="text-[11px] text-slate-600 dark:text-slate-300">
              dy (m)
              <Fem3DNumberInput
                value={trDy}
                decimals={2}
                onChange={setTrDy}
                className={`mt-0.5 font-mono ${INPUT_CLS}`}
              />
            </label>
            <label className="text-[11px] text-slate-600 dark:text-slate-300">
              dz (m)
              <Fem3DNumberInput
                value={trDz}
                decimals={2}
                onChange={setTrDz}
                className={`mt-0.5 font-mono ${INPUT_CLS}`}
              />
            </label>
          </div>

          {/* Quick CAD vector shortcuts */}
          <div className="flex flex-wrap gap-1">
            {[
              { label: '+X 6m', dx: 6, dy: 0, dz: 0 },
              { label: '+Y 5m', dx: 0, dy: 5, dz: 0 },
              { label: '+Z 3.4m (加層)', dx: 0, dy: 0, dz: 3.4 },
            ].map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => {
                  setTrDx(q.dx);
                  setTrDy(q.dy);
                  setTrDz(q.dz);
                }}
                className="px-2 py-0.5 text-[10px] font-mono rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 cursor-pointer"
              >
                {q.label}
              </button>
            ))}
          </div>

          {trCopy && (
            <label className="block text-[11px] text-slate-600 dark:text-slate-300">
              重複複製次數 (Number of Times)
              <Fem3DNumberInput
                value={trTimes}
                min={1}
                max={20}
                integer
                onChange={setTrTimes}
                className={`mt-0.5 font-mono ${INPUT_CLS}`}
              />
            </label>
          )}

          <button
            type="button"
            onClick={() => {
              const useEls =
                trTarget === 'elements' ||
                (trTarget === 'auto' && selectedElementIds.length > 0);
              const res = useEls
                ? translateElementsOp(model, selectedElementIds, {
                    dx: trDx,
                    dy: trDy,
                    dz: trDz,
                    times: trTimes,
                    copy: trCopy,
                  })
                : translateNodesOp(model, selectedNodeIds, {
                    dx: trDx,
                    dy: trDy,
                    dz: trDz,
                    times: trTimes,
                    copy: trCopy,
                  });
              onApplyModelOp(res, true);
            }}
            className={APPLY_BTN_CLS}
          >
            <Copy className="h-3.5 w-3.5" />
            Apply 執行平移{trCopy ? '複製' : '移動'}
          </button>
        </div>
      )}

      {/* === 6. EXTRUDE NODES -> LINE ELEMENTS === */}
      {command === 'extrude' && (
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2 text-[11px] font-mono text-slate-600 dark:text-slate-300">
            目標節點：{selectedNodeIds.length} 個（點選 Works 樹任一樓層可整層擠出！）
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="text-[11px] text-slate-600 dark:text-slate-300">
              dx (m)
              <Fem3DNumberInput
                value={exDx}
                decimals={2}
                onChange={setExDx}
                className={`mt-0.5 font-mono ${INPUT_CLS}`}
              />
            </label>
            <label className="text-[11px] text-slate-600 dark:text-slate-300">
              dy (m)
              <Fem3DNumberInput
                value={exDy}
                decimals={2}
                onChange={setExDy}
                className={`mt-0.5 font-mono ${INPUT_CLS}`}
              />
            </label>
            <label className="text-[11px] text-slate-600 dark:text-slate-300">
              dz (m)
              <Fem3DNumberInput
                value={exDz}
                decimals={2}
                onChange={setExDz}
                className={`mt-0.5 font-mono ${INPUT_CLS}`}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-[11px] text-slate-600 dark:text-slate-300">
              擠出段數 (Times)
              <Fem3DNumberInput
                value={exTimes}
                min={1}
                max={20}
                integer
                onChange={setExTimes}
                className={`mt-0.5 font-mono ${INPUT_CLS}`}
              />
            </label>
            <label className="text-[11px] text-slate-600 dark:text-slate-300">
              桿件類型
              <select
                value={exRole}
                onChange={(e) => setExRole(e.target.value as ElementRole3D | 'auto')}
                className={`mt-0.5 ${INPUT_CLS}`}
              >
                <option value="auto">自動判斷</option>
                <option value="column">柱 (Column)</option>
                <option value="beam">梁 (Beam)</option>
                <option value="brace">斜撐 (Brace)</option>
              </select>
            </label>
          </div>

          <label className="block text-[11px] text-slate-600 dark:text-slate-300">
            材料
            <select
              value={resolvedExMatId}
              onChange={(e) => setExMatId(e.target.value)}
              className={`mt-0.5 ${INPUT_CLS}`}
            >
              {model.materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-[11px] text-slate-600 dark:text-slate-300">
            斷面
            <select
              value={resolvedExSecId}
              onChange={(e) => setExSecId(e.target.value)}
              className={`mt-0.5 ${INPUT_CLS}`}
            >
              {model.sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() =>
              onApplyModelOp(
                extrudeNodesOp(model, selectedNodeIds, {
                  dx: exDx,
                  dy: exDy,
                  dz: exDz,
                  times: exTimes,
                  role: exRole,
                  materialId: resolvedExMatId,
                  sectionId: resolvedExSecId,
                }),
                true
              )
            }
            className={APPLY_BTN_CLS}
          >
            <ArrowUpRight className="h-3.5 w-3.5" />
            Apply 節點擠出桿件
          </button>
        </div>
      )}

      {/* === 7. DIVIDE ELEMENTS === */}
      {command === 'divide' && (
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2 text-[11px] font-mono text-slate-600 dark:text-slate-300">
            目標桿件：{selectedElementIds.length} 根
          </div>
          <label className="block text-[11px] text-slate-600 dark:text-slate-300">
            等分段數 (Number of Divisions: 2 ~ 12)
            <Fem3DNumberInput
              value={divideSegments}
              min={2}
              max={12}
              integer
              onChange={setDivideSegments}
              className={`mt-0.5 font-mono ${INPUT_CLS}`}
            />
          </label>
          <button
            type="button"
            onClick={() =>
              onApplyModelOp(divideElementsOp(model, selectedElementIds, divideSegments), true)
            }
            className={APPLY_BTN_CLS}
          >
            <Scissors className="h-3.5 w-3.5" />
            Apply 等分切割桿件
          </button>
        </div>
      )}

      {/* === 8. TABLE EDITOR (Nodes & Elements full list) === */}
      {command === 'table_editor' && (
        <Fem3DGeometryEditor
          model={model}
          selectedNodeId={selectedNodeIds[0] ?? null}
          selectedElementId={selectedElementIds[0] ?? null}
          onChangeModel={(next) => onChangeModel(next)}
          onSelectNode={(id) => onChangeSelection(id ? [id] : [], [])}
          onSelectElement={(id) => onChangeSelection([], id ? [id] : [])}
        />
      )}

      {/* === 9. BATCH ASSIGN PROPERTIES TO SELECTED ELEMENTS === */}
      {command === 'assign_props' && (
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2 text-[11px] font-mono text-slate-600 dark:text-slate-300">
            目標桿件：{selectedElementIds.length} 根（未更動欄位留空即維持原值）
          </div>

          <label className="block text-[11px] text-slate-600 dark:text-slate-300">
            指派材料
            <select
              value={apMatId}
              onChange={(e) => setApMatId(e.target.value)}
              className={`mt-0.5 ${INPUT_CLS}`}
            >
              <option value="">（不變更材料）</option>
              {model.materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-[11px] text-slate-600 dark:text-slate-300">
            指派斷面
            <select
              value={apSecId}
              onChange={(e) => setApSecId(e.target.value)}
              className={`mt-0.5 ${INPUT_CLS}`}
            >
              <option value="">（不變更斷面）</option>
              {model.sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-[11px] text-slate-600 dark:text-slate-300">
              構件類型
              <select
                value={apRole}
                onChange={(e) => setApRole(e.target.value as '' | ElementRole3D)}
                className={`mt-0.5 ${INPUT_CLS}`}
              >
                <option value="">（不變更）</option>
                <option value="column">柱 (Column)</option>
                <option value="beam">梁 (Beam)</option>
                <option value="brace">斜撐 (Brace)</option>
              </select>
            </label>
            <label className="text-[11px] text-slate-600 dark:text-slate-300">
              轉角 β (°)
              <input
                type="number"
                value={apBeta}
                onChange={(e) => setApBeta(e.target.value)}
                placeholder="留空不變"
                className={`mt-0.5 font-mono ${INPUT_CLS}`}
              />
            </label>
          </div>

          <label className="block text-[11px] text-slate-600 dark:text-slate-300">
            梁均佈載重 UDL ({udlUnit})
            <input
              type="number"
              step="0.5"
              value={apUdl}
              onChange={(e) => setApUdl(e.target.value)}
              placeholder="留空不變，輸入 0 可清除"
              className={`mt-0.5 font-mono ${INPUT_CLS}`}
            />
          </label>

          <button
            type="button"
            onClick={() => {
              const patch: Parameters<typeof assignElementPropertiesOp>[2] = {};
              if (apMatId) patch.materialId = apMatId;
              if (apSecId) patch.sectionId = apSecId;
              if (apRole) patch.role = apRole;
              if (apBeta.trim() !== '' && Number.isFinite(Number(apBeta))) {
                patch.betaDeg = Number(apBeta);
              }
              if (apUdl.trim() !== '' && Number.isFinite(Number(apUdl))) {
                patch.udlGravityKNm = Math.max(0, Number(toKN(Number(apUdl)).toFixed(2)));
              }
              if (Object.keys(patch).length === 0) {
                onToast?.('請至少選擇或輸入一項要變更的桿件性質。');
                return;
              }
              onApplyModelOp(assignElementPropertiesOp(model, selectedElementIds, patch));
            }}
            className={APPLY_BTN_CLS}
          >
            <Check className="h-3.5 w-3.5" />
            Apply 套用性質至選取桿件
          </button>
        </div>
      )}

      {/* === 10. MATERIALS & SECTIONS LIBRARY === */}
      {command === 'materials_sections' && (
        <Fem3DMaterialsSectionsTab model={model} onChangeModel={(next) => onChangeModel(next)} />
      )}

      {/* === 11. DEFINE SUPPORTS === */}
      {command === 'supports' && (
        <div className="space-y-3">
          <div className="rounded-[4px] border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-blue-700 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#38bdf8]">
            目標節點：{selectedNodeIds.length} 個（可由 3D 窗選或 Works 樹點選）
          </div>

          <div>
            <div className="mb-1.5 text-[10px] font-bold tracking-wider text-slate-500 dark:text-[#8494a7]">
              預設範本 (Templates)
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(['fixed', 'pin', 'roller_z', 'free'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSupRestraint([...SUPPORT_PRESETS[k].restraint] as Restraint6)}
                  className="rounded-[4px] border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:border-blue-500 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#0f141c] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6] dark:hover:text-[#38bdf8] cursor-pointer"
                >
                  {SUPPORT_PRESETS[k].label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[10px] font-bold tracking-wider text-slate-500 dark:text-[#8494a7]">
              6-DOF 束制矩陣
            </div>
            <div className="grid grid-cols-6 gap-1 rounded-[4px] border border-slate-200 bg-white p-2 dark:border-[#212c3d] dark:bg-[#0f141c]">
              {DOF_LABELS.map((dof, i) => (
                <label
                  key={dof}
                  className="flex flex-col items-center gap-1 font-mono text-[10px] font-bold text-slate-600 dark:text-[#8494a7] cursor-pointer"
                >
                  <span>{dof}</span>
                  <input
                    type="checkbox"
                    checked={supRestraint[i]}
                    onChange={(e) => {
                      const next = [...supRestraint] as Restraint6;
                      next[i] = e.target.checked;
                      setSupRestraint(next);
                    }}
                    className="accent-[#2563eb] cursor-pointer"
                  />
                </label>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onApplyModelOp(assignSupportsOp(model, selectedNodeIds, supRestraint))}
            className={APPLY_BTN_CLS}
          >
            <Anchor className="h-3.5 w-3.5" />
            Apply 指派邊界束制
          </button>

          <div className="rounded-[4px] border border-slate-200 bg-white p-2.5 font-mono text-[10.5px] leading-relaxed text-slate-600 dark:border-[#212c3d] dark:bg-[#0f141c] dark:text-[#8494a7]">
            <div>
              已指派支承節點：
              <span className="font-semibold text-emerald-600 dark:text-[#10b981]">
                {model.nodes.filter((n) => n.restraint.some(Boolean)).length} 個
              </span>
            </div>
            <div>
              剛性橫隔版：
              <span className="text-slate-900 dark:text-[#f1f5f9]">
                {(model.diaphragms ?? []).filter((d) => d.type === 'rigid').length} 層 (MPC)
              </span>
            </div>
          </div>
        </div>
      )}

      {/* === 12. RIGID DIAPHRAGMS === */}
      {command === 'diaphragm' && (
        <Fem3DDiaphragmTab model={model} onChangeModel={(next) => onChangeModel(next)} />
      )}

      {/* === 13. BATCH NODAL LOADS === */}
      {command === 'nodal_loads' && (
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2 text-[11px] font-mono text-slate-600 dark:text-slate-300">
            目標節點：{selectedNodeIds.length} 個（向下重力為 -Fz）
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <label className="text-[10px] text-slate-500 dark:text-slate-400">
              Fx ({fUnit})
              <Fem3DNumberInput value={nlFx} decimals={1} onChange={setNlFx} className={`mt-0.5 font-mono ${INPUT_CLS}`} />
            </label>
            <label className="text-[10px] text-slate-500 dark:text-slate-400">
              Fy ({fUnit})
              <Fem3DNumberInput value={nlFy} decimals={1} onChange={setNlFy} className={`mt-0.5 font-mono ${INPUT_CLS}`} />
            </label>
            <label className="text-[10px] text-slate-500 dark:text-slate-400">
              Fz ({fUnit})
              <Fem3DNumberInput value={nlFz} decimals={1} onChange={setNlFz} className={`mt-0.5 font-mono ${INPUT_CLS}`} />
            </label>
            <label className="text-[10px] text-slate-500 dark:text-slate-400">
              Mx ({mUnit})
              <Fem3DNumberInput value={nlMx} decimals={1} onChange={setNlMx} className={`mt-0.5 font-mono ${INPUT_CLS}`} />
            </label>
            <label className="text-[10px] text-slate-500 dark:text-slate-400">
              My ({mUnit})
              <Fem3DNumberInput value={nlMy} decimals={1} onChange={setNlMy} className={`mt-0.5 font-mono ${INPUT_CLS}`} />
            </label>
            <label className="text-[10px] text-slate-500 dark:text-slate-400">
              Mz ({mUnit})
              <Fem3DNumberInput value={nlMz} decimals={1} onChange={setNlMz} className={`mt-0.5 font-mono ${INPUT_CLS}`} />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setNlMode('add')}
              className={`py-1 rounded border text-[11px] font-bold cursor-pointer ${
                nlMode === 'add'
                  ? 'border-blue-600 bg-blue-50 dark:bg-sky-950/50 text-blue-700 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Add 疊加
            </button>
            <button
              type="button"
              onClick={() => setNlMode('replace')}
              className={`py-1 rounded border text-[11px] font-bold cursor-pointer ${
                nlMode === 'replace'
                  ? 'border-blue-600 bg-blue-50 dark:bg-sky-950/50 text-blue-700 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Replace 取代
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() =>
                onApplyModelOp(
                  assignNodalLoadsOp(
                    model,
                    selectedNodeIds,
                    {
                      fx: toKN(nlFx),
                      fy: toKN(nlFy),
                      fz: toKN(nlFz),
                      mx: toKN(nlMx),
                      my: toKN(nlMy),
                      mz: toKN(nlMz),
                    },
                    nlMode
                  )
                )
              }
              className={`col-span-2 ${APPLY_BTN_CLS}`}
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              Apply 施加載重
            </button>
            <button
              type="button"
              onClick={() =>
                onApplyModelOp(
                  assignNodalLoadsOp(
                    model,
                    selectedNodeIds,
                    { fx: 0, fy: 0, fz: 0, mx: 0, my: 0, mz: 0 },
                    'clear'
                  )
                )
              }
              className="py-1.5 px-2 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 text-xs font-bold hover:bg-rose-100 cursor-pointer"
            >
              清除
            </button>
          </div>
        </div>
      )}

      {/* === 14. FULL LOADS & MASS MANAGER === */}
      {command === 'loads_manager' && (
        <Fem3DLoadsTab
          model={model}
          selectedNodeId={selectedNodeIds[0] ?? null}
          selectedElementId={selectedElementIds[0] ?? null}
          onChangeModel={(next) => onChangeModel(next)}
          onSelectNode={(id) => onChangeSelection(id ? [id] : [], [])}
          onSelectElement={(id) => onChangeSelection([], id ? [id] : [])}
        />
      )}

      {/* === 15. TAIWAN SEISMIC RESPONSE SPECTRUM === */}
      {command === 'spectrum' && (
        <Fem3DSpectrumPanel
          model={model}
          onChangeModel={(next) => onChangeModel(next)}
          onToast={onToast}
        />
      )}

      {/* === 16. MODEL ARCHIVE === */}
      {command === 'archive' && (
        <div className="space-y-3">
          <div className="flex gap-1.5">
            <input
              type="text"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="輸入專案名稱以儲存..."
              className={INPUT_CLS}
            />
            <button
              type="button"
              onClick={() => {
                const trimmed = saveName.trim() || model.title || '未命名 3D 結構模型';
                onSaveRecord(trimmed);
                setSaveName('');
              }}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              儲存
            </button>
          </div>

          {savedRecords.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
              尚未儲存任何 3D 結構分析模型。
            </p>
          ) : (
            <div className="space-y-1.5">
              {savedRecords.map((rec) => (
                <div
                  key={rec.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => onLoadRecord(rec)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                      {rec.name}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                      T1={rec.summary.t1Sec.toFixed(3)}s · {rec.summary.locationLabel} ·{' '}
                      {rec.summary.nodeCount}N/{rec.summary.elementCount}E
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteRecord(rec.id)}
                    className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                    title="刪除紀錄"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
