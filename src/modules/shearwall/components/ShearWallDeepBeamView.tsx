import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import type {
  ShearWallDeepBeamModel,
  ShearWallDeepBeamSubMode,
  UnitSystem,
} from '../types/shearwall';
import {
  AccidentalTorsionMode,
  DEEP_BEAM_PRESETS,
  DeepBeamInput,
  DeepBeamLoadType,
  SHEAR_WALL_PRESETS,
  ShearWallItem,
  ShearWallSystemInput,
  WallBoundary,
  WallOrientation,
  analyzeDeepBeam,
  analyzeShearWallSystem,
} from '../engine/shearWallDeepBeamSolver';
import { MathBlock, MathInline } from './MathFormula';

interface ShearWallDeepBeamViewProps {
  model: ShearWallDeepBeamModel;
  onChangeModel: (updater: (prev: ShearWallDeepBeamModel) => ShearWallDeepBeamModel) => void;
}

function fmt(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return '0';
  const cleaned = Math.abs(n) < 1e-9 ? 0 : n;
  return cleaned.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtSigned(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return '0';
  const cleaned = Math.abs(n) < 1e-9 ? 0 : n;
  const sign = cleaned > 0 ? '+' : '';
  return `${sign}${cleaned.toFixed(digits)}`;
}

export const ShearWallDeepBeamView: React.FC<ShearWallDeepBeamViewProps> = ({
  model,
  onChangeModel,
}) => {
  const { unitSystem, subMode, wallPresetId, wallState, beamPresetId, beamState } = model;

  const setSubMode = (next: ShearWallDeepBeamSubMode) => {
    onChangeModel((prev) => ({ ...prev, subMode: next }));
  };

  const onChangeUnitSystem = (next: UnitSystem) => {
    onChangeModel((prev) => ({ ...prev, unitSystem: next }));
  };

  const setWallPresetId = (next: string) => {
    onChangeModel((prev) => ({ ...prev, wallPresetId: next }));
  };

  const setWallState = (
    updater:
      | Omit<ShearWallSystemInput, 'unitSystem'>
      | ((prev: Omit<ShearWallSystemInput, 'unitSystem'>) => Omit<ShearWallSystemInput, 'unitSystem'>)
  ) => {
    onChangeModel((prev) => ({
      ...prev,
      wallState: typeof updater === 'function' ? updater(prev.wallState) : updater,
    }));
  };

  const setBeamPresetId = (next: string) => {
    onChangeModel((prev) => ({ ...prev, beamPresetId: next }));
  };

  const setBeamState = (
    updater:
      | Omit<DeepBeamInput, 'unitSystem'>
      | ((prev: Omit<DeepBeamInput, 'unitSystem'>) => Omit<DeepBeamInput, 'unitSystem'>)
  ) => {
    onChangeModel((prev) => ({
      ...prev,
      beamState: typeof updater === 'function' ? updater(prev.beamState) : updater,
    }));
  };

  const [selectedWallId, setSelectedWallId] = useState<string | null>(
    wallState.walls[0]?.id ?? null
  );

  useEffect(() => {
    if (!wallState.walls.some((w) => w.id === selectedWallId)) {
      setSelectedWallId(wallState.walls[0]?.id ?? null);
    }
  }, [wallState.walls, selectedWallId]);

  const [showStmOverlay, setShowStmOverlay] = useState<boolean>(true);
  const [showDimensions, setShowDimensions] = useState<boolean>(true);

  const wallResult = useMemo(
    () => analyzeShearWallSystem({ ...wallState, unitSystem }),
    [wallState, unitSystem]
  );

  const beamResult = useMemo(
    () => analyzeDeepBeam({ ...beamState, unitSystem }),
    [beamState, unitSystem]
  );

  // === Shear Wall Handlers ===
  const handleSelectWallPreset = (presetId: string) => {
    const preset = SHEAR_WALL_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setWallPresetId(presetId);
    setWallState({
      ...preset.input,
      walls: preset.input.walls.map((w) => ({ ...w })),
    });
    setSelectedWallId(preset.input.walls[0]?.id ?? null);
  };

  const handleUpdateWall = <K extends keyof ShearWallItem>(
    id: string,
    key: K,
    value: ShearWallItem[K]
  ) => {
    setWallState((prev) => ({
      ...prev,
      walls: prev.walls.map((w) => (w.id === id ? { ...w, [key]: value } : w)),
    }));
  };

  const handleAddWall = (orientation: WallOrientation) => {
    const existingCount = wallState.walls.filter((w) => w.orientation === orientation).length;
    const newId = `W${orientation}${existingCount + 1}`;
    const newWall: ShearWallItem = {
      id: newId,
      label: orientation === 'X' ? `新增 X 向剪力牆` : `新增 Y 向剪力牆`,
      orientation,
      x: Number((wallState.planWidthX * 0.5).toFixed(1)),
      y: Number((wallState.planDepthY * 0.5).toFixed(1)),
      length: 3.5,
      thickness: 0.3,
      height: 3.6,
      boundary: 'cantilever',
      E_GPa: 25,
      poisson: 0.2,
      stiffnessFactor: 1.0,
    };
    setWallState((prev) => ({
      ...prev,
      walls: [...prev.walls, newWall],
    }));
    setSelectedWallId(newId);
  };

  const handleDeleteWall = (id: string) => {
    if (wallState.walls.length <= 1) return;
    setWallState((prev) => {
      const next = prev.walls.filter((w) => w.id !== id);
      if (selectedWallId === id) {
        setSelectedWallId(next[0]?.id ?? null);
      }
      return { ...prev, walls: next };
    });
  };

  // === Deep Beam Handlers ===
  const handleSelectBeamPreset = (presetId: string) => {
    const preset = DEEP_BEAM_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setBeamPresetId(presetId);
    setBeamState({ ...preset.input });
  };

  const forceUnit = unitSystem === 'tf-m' ? 'tf' : 'kN';
  const momentUnit = unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const udlUnit = unitSystem === 'tf-m' ? 'tf/m' : 'kN/m';

  return (
    <div className="space-y-4">
      {/* Top Mode & Preset Control Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5">
            <button
              type="button"
              onClick={() => setSubMode('shear_wall')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subMode === 'shear_wall'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              剪力牆與側向載重分配
            </button>
            <button
              type="button"
              onClick={() => setSubMode('deep_beam')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subMode === 'deep_beam'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              深樑受力與壓拉桿分析
            </button>
          </div>

          <span className="text-xs text-slate-500 dark:text-slate-400 hidden xl:inline">
            {subMode === 'shear_wall'
              ? '剛性樓板假設 · 撓曲＋剪力複合勁度 · 剛心 CR 與直接／扭轉剪力分配'
              : 'Timoshenko 含剪力變形理論 · ACI 318 / 台灣混凝土規範壓拉桿模式（STM）'}
          </span>
        </div>

        {/* Unit & Preset Selector */}
        <div className="flex items-center gap-2.5 flex-wrap">
          {onChangeUnitSystem && (
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5">
              {(['kN-m', 'tf-m'] as UnitSystem[]).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => onChangeUnitSystem(u)}
                  className={`px-2 py-1 text-[11px] font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                    unitSystem === u
                      ? 'bg-slate-900 text-white dark:bg-blue-600'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
              工程範例
            </label>
          {subMode === 'shear_wall' ? (
            <select
              value={wallPresetId}
              onChange={(e) => handleSelectWallPreset(e.target.value)}
              className="text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {SHEAR_WALL_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={beamPresetId}
              onChange={(e) => handleSelectBeamPreset(e.target.value)}
              className="text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {DEEP_BEAM_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          </div>
        </div>
      </div>

      {subMode === 'shear_wall' ? (
        <div className="grid grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)] gap-4 items-start">
          {/* === LEFT PARAMETER COLUMN: SHEAR WALL === */}
          <div className="space-y-4">
            {/* Lateral Loads & Floor Diaphragm Panel */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                <h2 className="text-xs font-bold tracking-wider uppercase text-slate-700 dark:text-slate-200">
                  側向載重與樓板條件
                </h2>
                <span className="text-[11px] font-mono text-slate-400">
                  剛性樓板 · {forceUnit} / m
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    X 向側力 Vx ({forceUnit})
                  </label>
                  <input
                    type="number"
                    step="50"
                    value={wallState.Vx}
                    onChange={(e) =>
                      setWallState((p) => ({ ...p, Vx: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Y 向側力 Vy ({forceUnit})
                  </label>
                  <input
                    type="number"
                    step="50"
                    value={wallState.Vy}
                    onChange={(e) =>
                      setWallState((p) => ({ ...p, Vy: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    外加扭矩 ({momentUnit})
                  </label>
                  <input
                    type="number"
                    step="50"
                    value={wallState.T_ext}
                    onChange={(e) =>
                      setWallState((p) => ({ ...p, T_ext: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    載重作用點 xM (m)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={wallState.loadX}
                    onChange={(e) =>
                      setWallState((p) => ({ ...p, loadX: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    載重作用點 yM (m)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={wallState.loadY}
                    onChange={(e) =>
                      setWallState((p) => ({ ...p, loadY: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    平面寬度 Bx (m)
                  </label>
                  <input
                    type="number"
                    min="2"
                    step="1"
                    value={wallState.planWidthX}
                    onChange={(e) =>
                      setWallState((p) => ({
                        ...p,
                        planWidthX: Math.max(2, Number(e.target.value) || 2),
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    平面深度 By (m)
                  </label>
                  <input
                    type="number"
                    min="2"
                    step="1"
                    value={wallState.planDepthY}
                    onChange={(e) =>
                      setWallState((p) => ({
                        ...p,
                        planDepthY: Math.max(2, Number(e.target.value) || 2),
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  意外扭矩（耐震規範 ±5% 平面尺寸）
                </label>
                <div className="grid grid-cols-3 gap-1 bg-slate-50 dark:bg-slate-950 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
                  {(
                    [
                      { id: 'none', label: '不計入' },
                      { id: 'plus', label: '+5% CCW' },
                      { id: 'minus', label: '-5% CW' },
                    ] as { id: AccidentalTorsionMode; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setWallState((p) => ({ ...p, accidentalTorsion: opt.id }))
                      }
                      className={`py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                        wallState.accidentalTorsion === opt.id
                          ? 'bg-slate-900 text-white dark:bg-blue-600'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Shear Walls Editor */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                <h2 className="text-xs font-bold tracking-wider uppercase text-slate-700 dark:text-slate-200">
                  剪力牆清單 ({wallState.walls.length})
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleAddWall('X')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />X 牆
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddWall('Y')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border border-cyan-200 dark:border-cyan-800 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-50 dark:hover:bg-cyan-950/50 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />Y 牆
                  </button>
                </div>
              </div>

              <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                {wallState.walls.map((w) => {
                  const isSelected = selectedWallId === w.id;
                  const resRow = wallResult.walls.find((r) => r.id === w.id);
                  return (
                    <div
                      key={w.id}
                      onClick={() => setSelectedWallId(w.id)}
                      className={`rounded-lg border p-2.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20 dark:border-blue-500'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`text-xs font-mono font-bold ${
                              w.orientation === 'X'
                                ? 'text-blue-600 dark:text-blue-400'
                                : 'text-cyan-600 dark:text-cyan-400'
                            }`}
                          >
                            {w.id}
                          </span>
                          <input
                            type="text"
                            value={w.label}
                            onChange={(e) => handleUpdateWall(w.id, 'label', e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            className="text-xs font-medium bg-transparent border-b border-transparent focus:border-blue-500 focus:outline-none text-slate-800 dark:text-slate-100 w-32 truncate"
                          />
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {resRow && (
                            <span className="text-[11px] font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                              V={fmtSigned(resRow.vTotal, 1)} {forceUnit}
                            </span>
                          )}
                          <button
                            type="button"
                            disabled={wallState.walls.length <= 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteWall(w.id);
                            }}
                            title="刪除此剪力牆"
                            className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div
                        className="grid grid-cols-4 gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div>
                          <label className="block text-[10px] text-slate-400">方向</label>
                          <select
                            value={w.orientation}
                            onChange={(e) =>
                              handleUpdateWall(
                                w.id,
                                'orientation',
                                e.target.value as WallOrientation
                              )
                            }
                            className="w-full px-1.5 py-1 text-[11px] font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                          >
                            <option value="X">X 向</option>
                            <option value="Y">Y 向</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-400">x (m)</label>
                          <input
                            type="number"
                            step="0.5"
                            value={w.x}
                            onChange={(e) =>
                              handleUpdateWall(w.id, 'x', Number(e.target.value) || 0)
                            }
                            className="w-full px-1.5 py-1 text-[11px] font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-400">y (m)</label>
                          <input
                            type="number"
                            step="0.5"
                            value={w.y}
                            onChange={(e) =>
                              handleUpdateWall(w.id, 'y', Number(e.target.value) || 0)
                            }
                            className="w-full px-1.5 py-1 text-[11px] font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-400">牆長 Lw</label>
                          <input
                            type="number"
                            min="0.5"
                            step="0.2"
                            value={w.length}
                            onChange={(e) =>
                              handleUpdateWall(
                                w.id,
                                'length',
                                Math.max(0.2, Number(e.target.value) || 0.2)
                              )
                            }
                            className="w-full px-1.5 py-1 text-[11px] font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-400">牆厚 tw</label>
                          <input
                            type="number"
                            min="0.1"
                            step="0.05"
                            value={w.thickness}
                            onChange={(e) =>
                              handleUpdateWall(
                                w.id,
                                'thickness',
                                Math.max(0.08, Number(e.target.value) || 0.1)
                              )
                            }
                            className="w-full px-1.5 py-1 text-[11px] font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-400">牆高 H</label>
                          <input
                            type="number"
                            min="1"
                            step="0.2"
                            value={w.height}
                            onChange={(e) =>
                              handleUpdateWall(
                                w.id,
                                'height',
                                Math.max(0.5, Number(e.target.value) || 0.5)
                              )
                            }
                            className="w-full px-1.5 py-1 text-[11px] font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-400">E (GPa)</label>
                          <input
                            type="number"
                            min="5"
                            step="1"
                            value={w.E_GPa}
                            onChange={(e) =>
                              handleUpdateWall(
                                w.id,
                                'E_GPa',
                                Math.max(1, Number(e.target.value) || 1)
                              )
                            }
                            className="w-full px-1.5 py-1 text-[11px] font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-400">邊界</label>
                          <select
                            value={w.boundary}
                            onChange={(e) =>
                              handleUpdateWall(
                                w.id,
                                'boundary',
                                e.target.value as WallBoundary
                              )
                            }
                            className="w-full px-1 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                          >
                            <option value="cantilever">懸臂</option>
                            <option value="fixed_fixed">雙固</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* === RIGHT VIEWPORT & CALCULATIONS: SHEAR WALL === */}
          <div className="space-y-4 min-w-0">
            {/* Warnings */}
            {wallResult.warnings.length > 0 && (
              <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-xl px-4 py-2.5 space-y-1">
                {wallResult.warnings.map((msg, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{msg}</span>
                  </div>
                ))}
              </div>
            )}

            {/* KPI Strip */}
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-400">
                  剛心座標 CR (xR, yR)
                </div>
                <div className="mt-1 text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  ({fmt(wallResult.xR, 2)}, {fmt(wallResult.yR, 2)})
                  <span className="text-xs font-normal text-slate-400 ml-1">m</span>
                </div>
                <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  偏心 ex={fmtSigned(wallResult.ex, 2)}, ey={fmtSigned(wallResult.ey, 2)} m
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-400">
                  總設計扭矩 T_total
                </div>
                <div className="mt-1 text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {fmtSigned(wallResult.T_total, 1)}
                  <span className="text-xs font-normal text-slate-400 ml-1">
                    {momentUnit}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  自然 {fmtSigned(wallResult.T_natural, 1)} · 意外{' '}
                  {fmtSigned(wallResult.T_accidental, 1)}
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-400">
                  樓板轉角 θz / 最大變位角
                </div>
                <div className="mt-1 text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {(wallResult.maxDriftRatio * 1000).toFixed(3)}
                  <span className="text-xs font-normal text-slate-400 ml-1">‰</span>
                </div>
                <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  θz = {fmtSigned(wallResult.thetaZ_mrad, 4)} mrad
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-400">
                  整體靜力平衡檢核
                </div>
                <div
                  className={`mt-1 text-lg font-mono font-bold flex items-center gap-1.5 ${
                    wallResult.equilibrium.passed
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {wallResult.equilibrium.passed ? (
                    <>
                      <CheckCircle2 className="w-5 h-5" />
                      平衡閉合
                    </>
                  ) : (
                    <>
                      <XCircle className="w-5 h-5" />
                      未完全閉合
                    </>
                  )}
                </div>
                <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  主控剪力牆：{wallResult.maxShearWallId || '—'}
                </div>
              </div>
            </div>

            {/* Floor Plan SVG & Force Distribution Visual */}
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] gap-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      樓層剪力牆平面配置、剛心 CR 與側向力分配圖
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      藍線：X 向剪力牆 · 青線：Y 向剪力牆 · 紅十字：質心 CM · 綠靶點：剛心 CR（點擊牆體可選取編輯）
                    </p>
                  </div>
                </div>
                <ShearWallPlanSvg
                  input={{ ...wallState, unitSystem }}
                  result={wallResult}
                  selectedWallId={selectedWallId}
                  onSelectWall={setSelectedWallId}
                />
              </div>

              {/* Direct vs Torsional Shear Bar Breakdown */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  各剪力牆直接／扭轉剪力與剪力變形佔比
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                  檢視直接分配 <MathInline tex="V_d" />、扭轉附加 <MathInline tex="V_t" /> 與牆體高寬比剪力效應
                </p>

                <div className="space-y-3 flex-1 overflow-y-auto pr-1">
                  {(() => {
                    const maxV = Math.max(
                      1,
                      ...wallResult.walls.map((r) => Math.abs(r.vTotal))
                    );
                    return wallResult.walls.map((w) => {
                      const pctTotal = (Math.abs(w.vTotal) / maxV) * 100;
                      const isSel = selectedWallId === w.id;
                      return (
                        <div
                          key={w.id}
                          onClick={() => setSelectedWallId(w.id)}
                          className={`p-2.5 rounded-lg border transition-colors cursor-pointer ${
                            isSel
                              ? 'border-blue-500 bg-blue-50/30 dark:bg-blue-950/20'
                              : 'border-slate-100 dark:border-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="font-mono font-bold text-slate-800 dark:text-slate-100">
                              {w.id} ({w.orientation})
                              <span className="ml-1.5 font-sans font-normal text-slate-500 dark:text-slate-400">
                                H/Lw={w.aspectRatio.toFixed(2)}
                              </span>
                            </span>
                            <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                              {fmtSigned(w.vTotal, 1)} {forceUnit}
                            </span>
                          </div>
                          <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                w.orientation === 'X'
                                  ? 'bg-blue-600 dark:bg-blue-500'
                                  : 'bg-cyan-600 dark:bg-cyan-500'
                              }`}
                              style={{ width: `${Math.max(3, pctTotal)}%` }}
                            />
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            <span>
                              Vd={fmtSigned(w.vDirect, 1)} / Vt={fmtSigned(w.vTorsion, 1)}
                            </span>
                            <span>
                              剪力變形 {w.shearDeformationPct.toFixed(0)}%
                            </span>
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>
            </div>

            {/* Detailed Results Table */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  剪力牆側向勁度、內力分配與變位明細表
                </h3>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  ΣKx = {fmt(wallResult.sumKx / 1000, 1)}×10³ · ΣKy ={' '}
                  {fmt(wallResult.sumKy / 1000, 1)}×10³ {wallResult.stiffnessUnit}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-3 text-left font-semibold">牆號</th>
                      <th className="py-2.5 px-2 text-center font-semibold">向別 / 邊界</th>
                      <th className="py-2.5 px-2 text-right font-semibold">Lw×tw×H (m)</th>
                      <th className="py-2.5 px-2 text-right font-semibold">H/Lw (行為)</th>
                      <th className="py-2.5 px-2 text-right font-semibold">
                        勁度 Ki (10³ {wallResult.stiffnessUnit})
                      </th>
                      <th className="py-2.5 px-2 text-right font-semibold">力臂 d (m)</th>
                      <th className="py-2.5 px-2 text-right font-semibold">
                        直接 Vd ({forceUnit})
                      </th>
                      <th className="py-2.5 px-2 text-right font-semibold">
                        扭轉 Vt ({forceUnit})
                      </th>
                      <th className="py-2.5 px-2 text-right font-semibold">
                        總剪力 V ({forceUnit})
                      </th>
                      <th className="py-2.5 px-2 text-right font-semibold">
                        底彎矩 M ({momentUnit})
                      </th>
                      <th className="py-2.5 px-2 text-right font-semibold">τ (MPa)</th>
                      <th className="py-2.5 px-3 text-right font-semibold">δ (mm)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {wallResult.walls.map((r) => {
                      const behaviorLabel =
                        r.wallBehavior === 'squat'
                          ? '矮牆'
                          : r.wallBehavior === 'intermediate'
                            ? '中高'
                            : '細長';
                      return (
                        <tr
                          key={r.id}
                          onClick={() => setSelectedWallId(r.id)}
                          className={`cursor-pointer transition-colors ${
                            selectedWallId === r.id
                              ? 'bg-blue-50/60 dark:bg-blue-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-2 px-3 font-bold text-slate-900 dark:text-white">
                            {r.id}
                          </td>
                          <td className="py-2 px-2 text-center font-sans text-slate-600 dark:text-slate-300">
                            <span
                              className={
                                r.orientation === 'X'
                                  ? 'font-mono font-bold text-blue-600 dark:text-blue-400'
                                  : 'font-mono font-bold text-cyan-600 dark:text-cyan-400'
                              }
                            >
                              {r.orientation}
                            </span>
                            {' · '}
                            {r.boundary === 'cantilever' ? '懸臂' : '雙固'}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-700 dark:text-slate-300">
                            {r.length.toFixed(1)}×{r.thickness.toFixed(2)}×{r.height.toFixed(1)}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-700 dark:text-slate-300">
                            {r.aspectRatio.toFixed(2)}{' '}
                            <span className="font-sans text-[11px] text-slate-400">
                              ({behaviorLabel})
                            </span>
                          </td>
                          <td className="py-2 px-2 text-right text-slate-800 dark:text-slate-200">
                            {fmt(r.stiffnessK / 1000, 1)}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-700 dark:text-slate-300">
                            {fmtSigned(r.leverArm, 2)}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-700 dark:text-slate-300">
                            {fmtSigned(r.vDirect, 1)}
                          </td>
                          <td className="py-2 px-2 text-right text-amber-700 dark:text-amber-400">
                            {fmtSigned(r.vTorsion, 1)}
                          </td>
                          <td className="py-2 px-2 text-right font-bold text-slate-900 dark:text-white">
                            {fmtSigned(r.vTotal, 1)}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-700 dark:text-slate-300">
                            {fmt(r.baseMoment, 1)}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-700 dark:text-slate-300">
                            {r.avgShearStressMPa.toFixed(2)}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300">
                            {fmtSigned(r.driftMm, 2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Step-by-Step Theoretical Formulas */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2">
                理論推導與靜力平衡檢核
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-700 dark:text-slate-300">
                <div className="space-y-1.5">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    1. 剪力牆含剪力變形側向勁度
                  </div>
                  <MathBlock tex="K_i = \alpha_{\text{eff}} \left( \frac{H^3}{c\, E I_i} + \frac{1.2 H}{G A_i} \right)^{-1}, \quad c = \begin{cases} 3 & \text{(懸臂牆)} \\ 12 & \text{(兩端固定)} \end{cases}" />
                  <div className="font-semibold text-slate-900 dark:text-white pt-1">
                    2. 剛心座標 CR 與整體抗扭剛度
                  </div>
                  <MathBlock
                    tex={`x_R = \\frac{\\sum K_{yj} x_j}{\\sum K_{yj}} = ${fmt(wallResult.xR, 2)}\\,\\text{m}, \\quad y_R = \\frac{\\sum K_{xi} y_i}{\\sum K_{xi}} = ${fmt(wallResult.yR, 2)}\\,\\text{m}`}
                  />
                  <MathBlock
                    tex={`J_R = \\sum K_{xi}(y_i - y_R)^2 + \\sum K_{yj}(x_j - x_R)^2 = ${fmt(wallResult.JR / 1e6, 2)} \\times 10^6\\,\\text{${momentUnit}/rad}`}
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    3. 剛性樓板側向載重分配公式
                  </div>
                  <MathBlock tex="V_{xi} = V_x \frac{K_{xi}}{\sum K_x} - T_{\text{total}} \frac{K_{xi}(y_i - y_R)}{J_R}" />
                  <MathBlock tex="V_{yj} = V_y \frac{K_{yj}}{\sum K_y} + T_{\text{total}} \frac{K_{yj}(x_j - x_R)}{J_R}" />
                  <div className="font-semibold text-slate-900 dark:text-white pt-1">
                    4. 平衡閉合檢核
                  </div>
                  <div className="font-mono tabular-nums text-[11px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 space-y-1">
                    <div>
                      ΣVx = {fmt(wallResult.equilibrium.sumVxWalls, 2)} {forceUnit}（目標{' '}
                      {fmt(wallState.Vx, 2)} {forceUnit}）
                    </div>
                    <div>
                      ΣVy = {fmt(wallResult.equilibrium.sumVyWalls, 2)} {forceUnit}（目標{' '}
                      {fmt(wallState.Vy, 2)} {forceUnit}）
                    </div>
                    <div>
                      ΣM_CR = {fmt(wallResult.equilibrium.sumMomentCR, 2)} {momentUnit}（目標{' '}
                      {fmt(wallResult.T_total, 2)} {momentUnit}）
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* === DEEP BEAM MODE === */
        <div className="grid grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)] gap-4 items-start">
          {/* === LEFT PARAMETER COLUMN: DEEP BEAM === */}
          <div className="space-y-4">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                <h2 className="text-xs font-bold tracking-wider uppercase text-slate-700 dark:text-slate-200">
                  深樑幾何與材料參數
                </h2>
                <span className="text-[11px] font-mono text-slate-400">ACI 318 · STM</span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    支承中心跨度 L (m)
                  </label>
                  <input
                    type="number"
                    min="1.0"
                    step="0.2"
                    value={beamState.spanL}
                    onChange={(e) =>
                      setBeamState((p) => ({
                        ...p,
                        spanL: Math.max(0.8, Number(e.target.value) || 0.8),
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    樑總深 h (m)
                  </label>
                  <input
                    type="number"
                    min="0.4"
                    step="0.1"
                    value={beamState.depthH}
                    onChange={(e) =>
                      setBeamState((p) => ({
                        ...p,
                        depthH: Math.max(0.3, Number(e.target.value) || 0.3),
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    樑寬 bw (m)
                  </label>
                  <input
                    type="number"
                    min="0.2"
                    step="0.05"
                    value={beamState.widthB}
                    onChange={(e) =>
                      setBeamState((p) => ({
                        ...p,
                        widthB: Math.max(0.15, Number(e.target.value) || 0.15),
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    支承墊板寬 lb (m)
                  </label>
                  <input
                    type="number"
                    min="0.15"
                    step="0.05"
                    value={beamState.bearingWidth}
                    onChange={(e) =>
                      setBeamState((p) => ({
                        ...p,
                        bearingWidth: Math.max(0.15, Number(e.target.value) || 0.15),
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    底筋重心距 cb (m)
                  </label>
                  <input
                    type="number"
                    min="0.05"
                    step="0.01"
                    value={beamState.bottomCover}
                    onChange={(e) =>
                      setBeamState((p) => ({
                        ...p,
                        bottomCover: Math.max(0.05, Number(e.target.value) || 0.05),
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    頂節點重心 ct (m)
                  </label>
                  <input
                    type="number"
                    min="0.05"
                    step="0.01"
                    value={beamState.topCover}
                    onChange={(e) =>
                      setBeamState((p) => ({
                        ...p,
                        topCover: Math.max(0.05, Number(e.target.value) || 0.05),
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    混凝土 f&apos;c (MPa)
                  </label>
                  <input
                    type="number"
                    min="17.5"
                    step="3.5"
                    value={beamState.fcMPa}
                    onChange={(e) =>
                      setBeamState((p) => ({
                        ...p,
                        fcMPa: Math.max(14, Number(e.target.value) || 21),
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    鋼筋降伏 fy (MPa)
                  </label>
                  <input
                    type="number"
                    min="280"
                    step="20"
                    value={beamState.fyMPa}
                    onChange={(e) =>
                      setBeamState((p) => ({
                        ...p,
                        fyMPa: Math.max(240, Number(e.target.value) || 420),
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </section>

            {/* Load Configuration */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                <h2 className="text-xs font-bold tracking-wider uppercase text-slate-700 dark:text-slate-200">
                  外加載重配置
                </h2>
                <span className="text-[11px] font-mono text-slate-400">
                  設計載重 ({forceUnit})
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1 bg-slate-50 dark:bg-slate-950 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
                {(
                  [
                    { id: 'single_point', label: '單點載重 P' },
                    { id: 'two_point_sym', label: '對稱雙點 2P' },
                    { id: 'udl', label: '均佈載重 w' },
                  ] as { id: DeepBeamLoadType; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setBeamState((p) => ({ ...p, loadType: opt.id }))}
                    className={`py-1.5 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                      beamState.loadType === opt.id
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {beamState.loadType === 'udl' ? (
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    均佈載重強度 w ({udlUnit})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="50"
                    value={beamState.udlW}
                    onChange={(e) =>
                      setBeamState((p) => ({
                        ...p,
                        udlW: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {beamState.loadType === 'two_point_sym'
                        ? `單點柱載重 P（左右各一點，${forceUnit}）`
                        : `集中載重 P（${forceUnit}）`}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      value={beamState.pointLoadP}
                      onChange={(e) =>
                        setBeamState((p) => ({
                          ...p,
                          pointLoadP: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="font-medium text-slate-500 dark:text-slate-400">
                        剪跨距 a（距支承中心）
                      </span>
                      <span className="font-mono font-bold tabular-nums text-blue-600 dark:text-blue-400">
                        a = {beamResult.stm.aLeft.toFixed(2)} m（a/h ={' '}
                        {(beamResult.stm.aLeft / beamState.depthH).toFixed(2)}）
                      </span>
                    </div>
                    <input
                      type="range"
                      min={Number((beamState.bearingWidth * 0.6).toFixed(2))}
                      max={Number(
                        (
                          beamState.loadType === 'two_point_sym'
                            ? beamState.spanL * 0.46
                            : beamState.spanL - beamState.bearingWidth * 0.6
                        ).toFixed(2)
                      )}
                      step="0.05"
                      value={beamResult.stm.aLeft}
                      onChange={(e) =>
                        setBeamState((p) => ({ ...p, loadPosA: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>
                </div>
              )}

              {/* Quick Code Summary */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">彈性模數 Ec</span>
                  <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {fmt(beamResult.Ec_MPa, 0)} MPa
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">剪力模數 G</span>
                  <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {fmt(beamResult.G_MPa, 0)} MPa
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">深樑內力臂 z</span>
                  <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {beamResult.stm.leverArmZ.toFixed(2)} m（淺樑 0.9d ={' '}
                    {beamResult.stm.shallowLeverArm.toFixed(2)} m）
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* === RIGHT VIEWPORT & CALCULATIONS: DEEP BEAM === */}
          <div className="space-y-4 min-w-0">
            {beamResult.warnings.length > 0 && (
              <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-xl px-4 py-2.5 space-y-1">
                {beamResult.warnings.map((msg, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{msg}</span>
                  </div>
                ))}
              </div>
            )}

            {/* KPI Strip */}
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-400">
                  規範深樑判定 (ln / h)
                </div>
                <div className="mt-1 text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {beamResult.clearSpanToDepthRatio.toFixed(2)}
                  <span
                    className={`ml-2 text-xs font-sans font-semibold ${
                      beamResult.isDeepBeam
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-slate-500'
                    }`}
                  >
                    {beamResult.isDeepBeam ? '● 符合深樑' : '○ 一般淺樑'}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  ln = {beamResult.clearSpanLn.toFixed(2)} m · 規範門檻 ≤ 4.0
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-400">
                  剪力變形佔比 Δs / Δtotal
                </div>
                <div className="mt-1 text-lg font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400">
                  {beamResult.shearDeflectionPct.toFixed(1)}
                  <span className="text-xs font-normal text-slate-400 ml-1">%</span>
                </div>
                <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Timoshenko 放大 {beamResult.timoshenkoAmplification.toFixed(2)}×
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-400">
                  壓桿傾角 θ / 最大壓力 Fs
                </div>
                <div className="mt-1 text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {beamResult.stm.minThetaDeg.toFixed(1)}°
                  <span className="text-xs font-normal text-slate-400 ml-1.5">
                    / {fmt(beamResult.stm.FsMax, 0)} {forceUnit}
                  </span>
                </div>
                <div
                  className={`mt-0.5 text-[11px] font-mono ${
                    beamResult.stm.angleOk
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {beamResult.stm.angleOk ? '● 符合 θ ≥ 25°' : '✖ 低於 25° 限值'}
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-400">
                  底部拉桿需求鋼筋 As,req
                </div>
                <div className="mt-1 text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {beamResult.stm.AsReqCm2.toFixed(1)}
                  <span className="text-xs font-normal text-slate-400 ml-1">cm²</span>
                </div>
                <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Ft={fmt(beamResult.stm.Ft, 0)} {forceUnit} · 約{' '}
                  {beamResult.stm.suggestedD25Count}-D25
                </div>
              </div>
            </div>

            {/* Deep Beam STM Elevation SVG */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    深樑立面與壓拉桿模式（Strut-and-Tie Model）力流圖
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    紅橘斜帶：混凝土斜壓桿（Strut） · 藍實線：底部主拉力筋（Tie） · 節點區：CCC／CCT 承壓節點
                  </p>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={showStmOverlay}
                      onChange={(e) => setShowStmOverlay(e.target.checked)}
                      className="rounded border-slate-300 accent-blue-600"
                    />
                    顯示壓拉桿桁架
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={showDimensions}
                      onChange={(e) => setShowDimensions(e.target.checked)}
                      className="rounded border-slate-300 accent-blue-600"
                    />
                    顯示幾何標註
                  </label>
                </div>
              </div>

              <DeepBeamStmSvg
                input={{ ...beamState, unitSystem }}
                result={beamResult}
                showStm={showStmOverlay}
                showDimensions={showDimensions}
              />
            </div>

            {/* Timoshenko vs Euler-Bernoulli Deflection Chart + Code Checks */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {/* Deflection Curve SVG */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="mb-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Timoshenko（含剪力變形）vs. Euler-Bernoulli 撓度曲線
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    於 {beamResult.criticalLabel}：純彎 Δb = {beamResult.deltaBendingMm.toFixed(3)} mm · 剪力 Δs ={' '}
                    {beamResult.deltaShearMm.toFixed(3)} mm · 總撓度 Δ ={' '}
                    {beamResult.deltaTotalMm.toFixed(3)} mm
                  </p>
                </div>
                <DeepBeamDeflectionSvg result={beamResult} spanL={beamState.spanL} />
              </div>

              {/* ACI 318 / Taiwan Code Check Table */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  ACI 318 / 台灣混凝土規範強度與配筋檢核
                </h3>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {[
                    {
                      title: '斜壓桿傾角檢核 (§23.2.7)',
                      demand: `θ_min = ${beamResult.stm.minThetaDeg.toFixed(1)}°`,
                      capacity: '≥ 25.0°',
                      ratio: null,
                      ok: beamResult.stm.angleOk,
                    },
                    {
                      title: '瓶狀斜壓桿承壓強度 (βs = 0.75)',
                      demand: `Fs = ${fmt(beamResult.stm.FsMax, 1)} ${forceUnit}`,
                      capacity: `φFns = ${fmt(beamResult.stm.phiFnStrut, 1)} ${forceUnit}`,
                      ratio: beamResult.stm.strutDCR,
                      ok: beamResult.stm.strutOk,
                    },
                    {
                      title: 'CCT 支承節點承壓強度 (βn = 0.80)',
                      demand: `R_max = ${fmt(beamResult.Vmax, 1)} ${forceUnit}`,
                      capacity: `φFnn = ${fmt(beamResult.stm.phiFnBearing, 1)} ${forceUnit}`,
                      ratio: beamResult.stm.bearingDCR,
                      ok: beamResult.stm.bearingOk,
                    },
                    {
                      title: '深樑斷面最大剪力上限 (§9.9.2.1)',
                      demand: `Vu = ${fmt(beamResult.Vmax, 1)} ${forceUnit}`,
                      capacity: `φVn,max = ${fmt(beamResult.stm.phiVnMax, 1)} ${forceUnit}`,
                      ratio: beamResult.stm.shearLimitDCR,
                      ok: beamResult.stm.shearLimitOk,
                    },
                  ].map((chk, idx) => (
                    <div
                      key={idx}
                      className="py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          {chk.title}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          需求 {chk.demand} · 容量 {chk.capacity}
                        </div>
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <div
                          className={`font-bold ${
                            chk.ok
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {chk.ok ? '● OK' : '✖ NG'}
                        </div>
                        {chk.ratio !== null && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            DCR = {chk.ratio.toFixed(2)}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                  <div className="pt-2.5 flex items-center justify-between text-[11px]">
                    <span className="text-slate-600 dark:text-slate-300 font-medium">
                      最小雙向防裂腹筋 (§9.9.3.1, ρ ≥ 0.0025)
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                      ≥ {beamResult.stm.minWebSteelCm2PerM.toFixed(1)} cm²/m · s ≤{' '}
                      {beamResult.stm.maxWebSpacingMm} mm
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Step-by-Step Formulas */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2">
                深樑力學公式與壓拉桿推導
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-700 dark:text-slate-300">
                <div className="space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    1. Timoshenko 深樑總變位（彎曲＋剪力變形）
                  </div>
                  <MathBlock tex="\Delta_{\text{total}} = \Delta_b + \Delta_s = \int_0^L \frac{M(x)\bar{m}(x)}{E_c I}\,dx + \int_0^L \frac{1.2\, V(x)\bar{v}(x)}{G A}\,dx" />
                  <MathBlock
                    tex={`\\Delta_b = ${beamResult.deltaBendingMm.toFixed(3)}\\,\\text{mm}, \\quad \\Delta_s = ${beamResult.deltaShearMm.toFixed(3)}\\,\\text{mm}\\; (${beamResult.shearDeflectionPct.toFixed(1)}\\%)`}
                  />
                </div>
                <div className="space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    2. 壓拉桿幾何與桿件力平衡
                  </div>
                  <MathBlock
                    tex={`\\theta_L = \\arctan\\left(\\frac{z}{a_L}\\right) = ${beamResult.stm.thetaLeftDeg.toFixed(1)}^\\circ, \\quad F_{sL} = \\frac{R_A}{\\sin\\theta_L} = ${fmt(beamResult.stm.FsLeft, 1)}\\,\\text{${forceUnit}}`}
                  />
                  <MathBlock
                    tex={`F_t = \\frac{M_{\\max}}{z} = ${fmt(beamResult.stm.Ft, 1)}\\,\\text{${forceUnit}}, \\quad A_{s,\\text{req}} = \\frac{F_t}{\\phi f_y} = ${beamResult.stm.AsReqCm2.toFixed(2)}\\,\\text{cm}^2`}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// Sub-Component 1: Interactive Shear Wall Floor Plan SVG
// ============================================================================

interface ShearWallPlanSvgProps {
  input: ShearWallSystemInput;
  result: ReturnType<typeof analyzeShearWallSystem>;
  selectedWallId: string | null;
  onSelectWall: (id: string) => void;
}

const ShearWallPlanSvg: React.FC<ShearWallPlanSvgProps> = ({
  input,
  result,
  selectedWallId,
  onSelectWall,
}) => {
  const W = 620;
  const H = 410;
  const pad = 54;

  // Compute bounding box including plan rectangle, all walls, CM, CR
  const xs: number[] = [0, input.planWidthX, input.loadX, result.xR];
  const ys: number[] = [0, input.planDepthY, input.loadY, result.yR];
  for (const w of input.walls) {
    if (w.orientation === 'X') {
      xs.push(w.x - w.length / 2, w.x + w.length / 2);
      ys.push(w.y);
    } else {
      xs.push(w.x);
      ys.push(w.y - w.length / 2, w.y + w.length / 2);
    }
  }
  const minX = Math.min(...xs) - 1.5;
  const maxX = Math.max(...xs) + 1.5;
  const minY = Math.min(...ys) - 1.5;
  const maxY = Math.max(...ys) + 1.5;
  const spanX = Math.max(2, maxX - minX);
  const spanY = Math.max(2, maxY - minY);

  const scale = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanY);
  const offsetX = pad + (W - pad * 2 - spanX * scale) / 2;
  const offsetY = pad + (H - pad * 2 - spanY * scale) / 2;

  const toSx = (x: number) => offsetX + (x - minX) * scale;
  const toSy = (y: number) => H - (offsetY + (y - minY) * scale);

  const cmX = toSx(input.loadX);
  const cmY = toSy(input.loadY);
  const crX = toSx(result.xR);
  const crY = toSy(result.yR);

  const maxV = Math.max(1, ...result.walls.map((r) => Math.abs(r.vTotal)));

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 select-none"
      >
        <defs>
          <marker
            id="arrow-red"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#e11d48" />
          </marker>
          <marker
            id="arrow-amber"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#d97706" />
          </marker>
        </defs>

        {/* Plan Diaphragm Slab */}
        <rect
          x={toSx(0)}
          y={toSy(input.planDepthY)}
          width={input.planWidthX * scale}
          height={input.planDepthY * scale}
          className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-600"
          strokeWidth={1.5}
          strokeDasharray="5 3"
        />

        {/* Origin & Dimension Labels */}
        <text
          x={toSx(0)}
          y={toSy(0) + 16}
          className="fill-slate-500 dark:fill-slate-300 text-[10px] font-mono"
        >
          (0, 0)
        </text>
        <text
          x={toSx(input.planWidthX / 2)}
          y={toSy(0) + 18}
          textAnchor="middle"
          className="fill-slate-600 dark:fill-slate-200 text-[10px] font-mono"
        >
          Bx = {input.planWidthX.toFixed(1)} m
        </text>
        <text
          x={toSx(0) - 10}
          y={toSy(input.planDepthY / 2)}
          textAnchor="end"
          className="fill-slate-600 dark:fill-slate-200 text-[10px] font-mono"
        >
          By = {input.planDepthY.toFixed(1)} m
        </text>

        {/* Eccentricity Connector CR -> CM */}
        {(Math.abs(result.ex) > 0.01 || Math.abs(result.ey) > 0.01) && (
          <line
            x1={crX}
            y1={crY}
            x2={cmX}
            y2={cmY}
            stroke="#f59e0b"
            strokeWidth={1.5}
            strokeDasharray="4 3"
          />
        )}

        {/* Shear Walls */}
        {result.walls.map((w) => {
          const isX = w.orientation === 'X';
          const isSel = selectedWallId === w.id;
          const visualThick = Math.max(7, w.thickness * scale * 1.4);
          const lenPx = Math.max(12, w.length * scale);
          const cx = toSx(w.x);
          const cy = toSy(w.y);

          const rx = isX ? cx - lenPx / 2 : cx - visualThick / 2;
          const ry = isX ? cy - visualThick / 2 : cy - lenPx / 2;
          const rw = isX ? lenPx : visualThick;
          const rh = isX ? visualThick : lenPx;

          // Wall shear vector arrow
          const arrowLen = 14 + (Math.abs(w.vTotal) / maxV) * 30;
          const dirSign = w.vTotal >= 0 ? 1 : -1;

          return (
            <g
              key={w.id}
              onClick={() => onSelectWall(w.id)}
              className="cursor-pointer"
            >
              <rect
                x={rx}
                y={ry}
                width={rw}
                height={rh}
                rx={2}
                fill={
                  isSel
                    ? '#f59e0b'
                    : isX
                      ? '#2563eb'
                      : '#0891b2'
                }
                stroke={isSel ? '#b45309' : '#0f172a'}
                strokeOpacity={0.35}
                strokeWidth={isSel ? 2 : 1}
              />

              {/* Distributed Shear Arrow */}
              {Math.abs(w.vTotal) > 0.1 &&
                (isX ? (
                  <line
                    x1={cx - (dirSign * arrowLen) / 2}
                    y1={cy - visualThick / 2 - 7}
                    x2={cx + (dirSign * arrowLen) / 2}
                    y2={cy - visualThick / 2 - 7}
                    stroke="#d97706"
                    strokeWidth={2}
                    markerEnd="url(#arrow-amber)"
                  />
                ) : (
                  <line
                    x1={cx + visualThick / 2 + 7}
                    y1={cy + (dirSign * arrowLen) / 2}
                    x2={cx + visualThick / 2 + 7}
                    y2={cy - (dirSign * arrowLen) / 2}
                    stroke="#d97706"
                    strokeWidth={2}
                    markerEnd="url(#arrow-amber)"
                  />
                ))}

              {/* Wall ID + Force Tag */}
              <text
                x={isX ? cx : cx - visualThick / 2 - 5}
                y={isX ? cy + visualThick / 2 + 12 : cy + 3}
                textAnchor={isX ? 'middle' : 'end'}
                className="fill-slate-800 dark:fill-slate-100 text-[10px] font-mono font-bold"
              >
                {w.id}: {fmtSigned(w.vTotal, 0)}
              </text>
            </g>
          );
        })}

        {/* Applied Lateral Force Arrows at CM */}
        {Math.abs(input.Vx) > 0.1 && (
          <g>
            <line
              x1={cmX - (input.Vx >= 0 ? 48 : -48)}
              y1={cmY}
              x2={cmX - (input.Vx >= 0 ? 8 : -8)}
              y2={cmY}
              stroke="#e11d48"
              strokeWidth={2.5}
              markerEnd="url(#arrow-red)"
            />
            <text
              x={cmX - (input.Vx >= 0 ? 52 : -52)}
              y={cmY - 6}
              textAnchor={input.Vx >= 0 ? 'end' : 'start'}
              className="fill-rose-600 dark:fill-rose-400 text-[11px] font-mono font-bold"
            >
              Vx={fmt(input.Vx, 0)}
            </text>
          </g>
        )}

        {Math.abs(input.Vy) > 0.1 && (
          <g>
            <line
              x1={cmX}
              y1={cmY + (input.Vy >= 0 ? 46 : -46)}
              x2={cmX}
              y2={cmY + (input.Vy >= 0 ? 8 : -8)}
              stroke="#e11d48"
              strokeWidth={2.5}
              markerEnd="url(#arrow-red)"
            />
            <text
              x={cmX + 8}
              y={cmY + (input.Vy >= 0 ? 42 : -36)}
              className="fill-rose-600 dark:fill-rose-400 text-[11px] font-mono font-bold"
            >
              Vy={fmt(input.Vy, 0)}
            </text>
          </g>
        )}

        {/* Center of Rigidity (CR) Target */}
        <g transform={`translate(${crX}, ${crY})`}>
          <circle r={6.5} fill="none" stroke="#10b981" strokeWidth={2} />
          <circle r={2.2} fill="#10b981" />
          <text
            x={9}
            y={-8}
            className="fill-emerald-700 dark:fill-emerald-400 text-[10px] font-mono font-bold"
          >
            CR({result.xR.toFixed(1)},{result.yR.toFixed(1)})
          </text>
        </g>

        {/* Center of Mass / Load Point (CM) Crosshair */}
        <g transform={`translate(${cmX}, ${cmY})`}>
          <line x1={-6} y1={0} x2={6} y2={0} stroke="#e11d48" strokeWidth={2} />
          <line x1={0} y1={-6} x2={0} y2={6} stroke="#e11d48" strokeWidth={2} />
          <circle r={4} fill="none" stroke="#e11d48" strokeWidth={1.5} />
          <text
            x={9}
            y={13}
            className="fill-rose-600 dark:fill-rose-400 text-[10px] font-mono font-bold"
          >
            CM({input.loadX.toFixed(1)},{input.loadY.toFixed(1)})
          </text>
        </g>
      </svg>
    </div>
  );
};

// ============================================================================
// Sub-Component 2: Deep Beam Elevation & Strut-and-Tie Model SVG
// ============================================================================

interface DeepBeamStmSvgProps {
  input: DeepBeamInput;
  result: ReturnType<typeof analyzeDeepBeam>;
  showStm: boolean;
  showDimensions: boolean;
}

const DeepBeamStmSvg: React.FC<DeepBeamStmSvgProps> = ({
  input,
  result,
  showStm,
  showDimensions,
}) => {
  const W = 740;
  const H = 310;
  const padX = 72;
  const padTop = 62;
  const padBot = 58;

  const totalL = input.spanL + input.bearingWidth;
  const scale = Math.min(
    (W - padX * 2) / Math.max(1, totalL),
    (H - padTop - padBot) / Math.max(0.4, input.depthH)
  );

  const beamW = totalL * scale;
  const beamH = input.depthH * scale;
  const x0 = (W - beamW) / 2;
  const y0 = padTop + (H - padTop - padBot - beamH) / 2;

  // Support center X positions (x = 0 and x = L)
  const toBx = (xFromLeftSupport: number) =>
    x0 + (input.bearingWidth / 2 + xFromLeftSupport) * scale;
  const toBy = (yFromTop: number) => y0 + yFromTop * scale;

  const xSupL = toBx(0);
  const xSupR = toBx(input.spanL);
  const yTie = toBy(input.depthH - input.bottomCover);
  const yTopStrut = toBy(input.depthH - input.bottomCover - result.stm.leverArmZ);

  const xLoadL = toBx(result.stm.aLeft);
  const xLoadR =
    input.loadType === 'single_point'
      ? xLoadL
      : toBx(input.spanL - result.stm.aRight);

  const forceUnit = result.forceUnit;

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 select-none"
      >
        <defs>
          <marker
            id="db-arrow-red"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#e11d48" />
          </marker>
          <marker
            id="db-arrow-emerald"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669" />
          </marker>
        </defs>

        {/* Concrete Deep Beam Outline */}
        <rect
          x={x0}
          y={y0}
          width={beamW}
          height={beamH}
          className="fill-white dark:fill-slate-900 stroke-slate-400 dark:stroke-slate-500"
          strokeWidth={1.75}
        />

        {/* Bearing Plates & Supports */}
        {[
          { cx: xSupL, label: `RA = ${fmt(result.RA, 1)} ${forceUnit}`, isRoller: false },
          { cx: xSupR, label: `RB = ${fmt(result.RB, 1)} ${forceUnit}`, isRoller: true },
        ].map((sup, idx) => {
          const bwPx = input.bearingWidth * scale;
          return (
            <g key={idx}>
              <rect
                x={sup.cx - bwPx / 2}
                y={y0 + beamH}
                width={bwPx}
                height={6}
                className="fill-slate-600 dark:fill-slate-400"
              />
              <polygon
                points={`${sup.cx},${y0 + beamH + 6} ${sup.cx - 10},${y0 + beamH + 22} ${sup.cx + 10},${y0 + beamH + 22}`}
                className="fill-slate-300 dark:fill-slate-700 stroke-slate-600 dark:stroke-slate-400"
                strokeWidth={1.2}
              />
              {sup.isRoller && (
                <line
                  x1={sup.cx - 12}
                  y1={y0 + beamH + 26}
                  x2={sup.cx + 12}
                  y2={y0 + beamH + 26}
                  className="stroke-slate-600 dark:stroke-slate-400"
                  strokeWidth={1.5}
                />
              )}
              <text
                x={sup.cx}
                y={y0 + beamH + 40}
                textAnchor="middle"
                className="fill-emerald-700 dark:fill-emerald-400 text-[10px] font-mono font-bold"
              >
                {sup.label}
              </text>
            </g>
          );
        })}

        {/* Applied External Loads */}
        {input.loadType === 'udl' ? (
          <g>
            <line
              x1={xSupL}
              y1={y0 - 34}
              x2={xSupR}
              y2={y0 - 34}
              stroke="#e11d48"
              strokeWidth={2}
            />
            {Array.from({ length: 9 }).map((_, idx) => {
              const lx = xSupL + ((xSupR - xSupL) * idx) / 8;
              return (
                <line
                  key={idx}
                  x1={lx}
                  y1={y0 - 34}
                  x2={lx}
                  y2={y0 - 4}
                  stroke="#e11d48"
                  strokeWidth={1.5}
                  markerEnd="url(#db-arrow-red)"
                />
              );
            })}
            <text
              x={(xSupL + xSupR) / 2}
              y={y0 - 41}
              textAnchor="middle"
              className="fill-rose-600 dark:fill-rose-400 text-[11px] font-mono font-bold"
            >
              w = {fmt(input.udlW, 1)} {result.udlUnit}
            </text>
          </g>
        ) : input.loadType === 'single_point' ? (
          <g>
            <line
              x1={xLoadL}
              y1={y0 - 40}
              x2={xLoadL}
              y2={y0 - 4}
              stroke="#e11d48"
              strokeWidth={2.5}
              markerEnd="url(#db-arrow-red)"
            />
            <text
              x={xLoadL}
              y={y0 - 45}
              textAnchor="middle"
              className="fill-rose-600 dark:fill-rose-400 text-[11px] font-mono font-bold"
            >
              P = {fmt(input.pointLoadP, 1)} {forceUnit}
            </text>
          </g>
        ) : (
          <g>
            {[xLoadL, xLoadR].map((lx, idx) => (
              <g key={idx}>
                <line
                  x1={lx}
                  y1={y0 - 40}
                  x2={lx}
                  y2={y0 - 4}
                  stroke="#e11d48"
                  strokeWidth={2.5}
                  markerEnd="url(#db-arrow-red)"
                />
                <text
                  x={lx}
                  y={y0 - 45}
                  textAnchor="middle"
                  className="fill-rose-600 dark:fill-rose-400 text-[11px] font-mono font-bold"
                >
                  P = {fmt(input.pointLoadP, 1)} {forceUnit}
                </text>
              </g>
            ))}
          </g>
        )}

        {/* Strut-and-Tie Model Overlay */}
        {showStm && (
          <g>
            {/* Bottle-shaped Compression Struts (Translucent Band + Dashed Centerline) */}
            <line
              x1={xSupL}
              y1={yTie}
              x2={xLoadL}
              y2={yTopStrut}
              stroke="#f59e0b"
              strokeOpacity={0.25}
              strokeWidth={18}
              strokeLinecap="round"
            />
            <line
              x1={xSupL}
              y1={yTie}
              x2={xLoadL}
              y2={yTopStrut}
              stroke="#d97706"
              strokeWidth={2.5}
              strokeDasharray="6 4"
            />

            <line
              x1={xSupR}
              y1={yTie}
              x2={xLoadR}
              y2={yTopStrut}
              stroke="#f59e0b"
              strokeOpacity={0.25}
              strokeWidth={18}
              strokeLinecap="round"
            />
            <line
              x1={xSupR}
              y1={yTie}
              x2={xLoadR}
              y2={yTopStrut}
              stroke="#d97706"
              strokeWidth={2.5}
              strokeDasharray="6 4"
            />

            {/* Top Horizontal Compression Strut (when two-point or UDL arch) */}
            {input.loadType !== 'single_point' && (
              <>
                <line
                  x1={xLoadL}
                  y1={yTopStrut}
                  x2={xLoadR}
                  y2={yTopStrut}
                  stroke="#f59e0b"
                  strokeOpacity={0.22}
                  strokeWidth={14}
                />
                <line
                  x1={xLoadL}
                  y1={yTopStrut}
                  x2={xLoadR}
                  y2={yTopStrut}
                  stroke="#d97706"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                />
                <text
                  x={(xLoadL + xLoadR) / 2}
                  y={yTopStrut - 8}
                  textAnchor="middle"
                  className="fill-amber-700 dark:fill-amber-400 text-[10px] font-mono font-bold"
                >
                  C = {fmt(result.stm.Ftop, 0)} {forceUnit}
                </text>
              </>
            )}

            {/* Bottom Tension Tie */}
            <line
              x1={xSupL}
              y1={yTie}
              x2={xSupR}
              y2={yTie}
              stroke="#2563eb"
              strokeWidth={3.2}
            />
            <text
              x={(xSupL + xSupR) / 2}
              y={yTie - 7}
              textAnchor="middle"
              className="fill-blue-700 dark:fill-blue-400 text-[10px] font-mono font-bold"
            >
              Tie Ft = {fmt(result.stm.Ft, 0)} {forceUnit} (As ≥{' '}
              {result.stm.AsReqCm2.toFixed(1)} cm²)
            </text>

            {/* Strut Force & Angle Annotations */}
            <text
              x={(xSupL + xLoadL) / 2 - 8}
              y={(yTie + yTopStrut) / 2 - 6}
              textAnchor="end"
              className="fill-amber-800 dark:fill-amber-300 text-[10px] font-mono font-bold"
            >
              FsL={fmt(result.stm.FsLeft, 0)}
            </text>
            <text
              x={(xSupL + xLoadL) / 2 - 8}
              y={(yTie + yTopStrut) / 2 + 8}
              textAnchor="end"
              className="fill-amber-700 dark:fill-amber-400 text-[10px] font-mono"
            >
              θL={result.stm.thetaLeftDeg.toFixed(1)}°
            </text>

            <text
              x={(xSupR + xLoadR) / 2 + 8}
              y={(yTie + yTopStrut) / 2 - 6}
              textAnchor="start"
              className="fill-amber-800 dark:fill-amber-300 text-[10px] font-mono font-bold"
            >
              FsR={fmt(result.stm.FsRight, 0)}
            </text>
            <text
              x={(xSupR + xLoadR) / 2 + 8}
              y={(yTie + yTopStrut) / 2 + 8}
              textAnchor="start"
              className="fill-amber-700 dark:fill-amber-400 text-[10px] font-mono"
            >
              θR={result.stm.thetaRightDeg.toFixed(1)}°
            </text>

            {/* Nodal Zones: CCT & CCC */}
            {[
              { x: xSupL, y: yTie, tag: 'CCT' },
              { x: xSupR, y: yTie, tag: 'CCT' },
              { x: xLoadL, y: yTopStrut, tag: 'CCC' },
              ...(input.loadType !== 'single_point'
                ? [{ x: xLoadR, y: yTopStrut, tag: 'CCC' }]
                : []),
            ].map((node, idx) => (
              <g key={idx} transform={`translate(${node.x}, ${node.y})`}>
                <circle
                  r={5}
                  fill={node.tag === 'CCC' ? '#d97706' : '#2563eb'}
                  stroke="#ffffff"
                  strokeWidth={1.5}
                />
              </g>
            ))}
          </g>
        )}

        {/* Dimension Annotations */}
        {showDimensions && (
          <g className="text-[10px] font-mono fill-slate-500 dark:fill-slate-400">
            {/* Depth h on left */}
            <line
              x1={x0 - 20}
              y1={y0}
              x2={x0 - 20}
              y2={y0 + beamH}
              className="stroke-slate-400"
              strokeWidth={1}
            />
            <text
              x={x0 - 26}
              y={y0 + beamH / 2 + 3}
              textAnchor="end"
            >
              h={input.depthH.toFixed(2)}m
            </text>
            {/* Lever arm z on right */}
            <line
              x1={x0 + beamW + 18}
              y1={yTopStrut}
              x2={x0 + beamW + 18}
              y2={yTie}
              stroke="#0891b2"
              strokeWidth={1.2}
            />
            <text
              x={x0 + beamW + 24}
              y={(yTopStrut + yTie) / 2 + 3}
              className="fill-cyan-700 dark:fill-cyan-400"
            >
              z={result.stm.leverArmZ.toFixed(2)}m
            </text>
            {/* Span L at bottom */}
            <text
              x={(xSupL + xSupR) / 2}
              y={H - 8}
              textAnchor="middle"
            >
              L = {input.spanL.toFixed(2)} m · 淨跨 ln = {result.clearSpanLn.toFixed(2)} m
            </text>
          </g>
        )}
      </svg>
    </div>
  );
};

// ============================================================================
// Sub-Component 3: Timoshenko vs Euler-Bernoulli Deflection Comparison Chart
// ============================================================================

interface DeepBeamDeflectionSvgProps {
  result: ReturnType<typeof analyzeDeepBeam>;
  spanL: number;
}

const DeepBeamDeflectionSvg: React.FC<DeepBeamDeflectionSvgProps> = ({
  result,
  spanL,
}) => {
  const W = 440;
  const H = 205;
  const padL = 46;
  const padR = 18;
  const padT = 22;
  const padB = 34;

  const maxY = Math.max(
    1e-4,
    ...result.profile.map((p) => Math.max(p.yTotalMm, p.yBendingMm))
  );

  const toX = (x: number) => padL + (x / Math.max(0.1, spanL)) * (W - padL - padR);
  const toY = (mm: number) => padT + (mm / maxY) * (H - padT - padB);

  const bendingPath = result.profile
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.x).toFixed(1)} ${toY(p.yBendingMm).toFixed(1)}`)
    .join(' ');
  const totalPath = result.profile
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.x).toFixed(1)} ${toY(p.yTotalMm).toFixed(1)}`)
    .join(' ');

  // Area between Euler-Bernoulli and Timoshenko (= Shear Deformation Contribution)
  const shearBandPoints = [
    ...result.profile.map((p) => `${toX(p.x).toFixed(1)},${toY(p.yBendingMm).toFixed(1)}`),
    ...[...result.profile]
      .reverse()
      .map((p) => `${toX(p.x).toFixed(1)},${toY(p.yTotalMm).toFixed(1)}`),
  ].join(' ');

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
      >
        {/* Horizontal Grid Lines */}
        {[0, 0.5, 1].map((frac) => {
          const val = maxY * frac;
          const gy = toY(val);
          return (
            <g key={frac}>
              <line
                x1={padL}
                y1={gy}
                x2={W - padR}
                y2={gy}
                className={frac === 0 ? 'stroke-slate-300 dark:stroke-slate-500' : 'stroke-slate-200 dark:stroke-slate-700'}
                strokeWidth={frac === 0 ? 1.2 : 1}
                strokeDasharray={frac === 0 ? undefined : '3 3'}
              />
              <text
                x={padL - 6}
                y={gy + 3}
                textAnchor="end"
                className="fill-slate-600 dark:fill-slate-200 text-[9px] font-mono"
              >
                {val.toFixed(2)}
              </text>
            </g>
          );
        })}

        {/* Shaded Shear Deformation Band */}
        <polygon points={shearBandPoints} fill="#f59e0b" fillOpacity={0.22} />

        {/* Euler-Bernoulli Curve */}
        <path
          d={bendingPath}
          fill="none"
          className="stroke-cyan-600 dark:stroke-cyan-400"
          strokeWidth={1.8}
          strokeDasharray="5 3"
        />

        {/* Timoshenko Total Curve */}
        <path
          d={totalPath}
          fill="none"
          className="stroke-blue-600 dark:stroke-sky-400"
          strokeWidth={2.4}
        />

        {/* Axis Labels */}
        <text
          x={padL}
          y={13}
          className="fill-slate-600 dark:fill-slate-200 text-[9px] font-mono font-medium"
        >
          向下撓度 (mm)
        </text>
        <text
          x={W - padR}
          y={H - 8}
          textAnchor="end"
          className="fill-slate-600 dark:fill-slate-200 text-[9px] font-mono"
        >
          x = {spanL.toFixed(1)} m
        </text>
        <text
          x={padL}
          y={H - 8}
          className="fill-slate-600 dark:fill-slate-200 text-[9px] font-mono"
        >
          0 m
        </text>

        {/* Compact Legend */}
        <g transform={`translate(${W - 225}, 8)`} className="text-[9px] font-sans">
          <line x1={0} y1={4} x2={16} y2={4} className="stroke-cyan-600 dark:stroke-cyan-400" strokeWidth={1.8} strokeDasharray="4 2" />
          <text x={20} y={7} className="fill-slate-600 dark:fill-slate-200">
            純彎 (Euler)
          </text>
          <line x1={82} y1={4} x2={98} y2={4} className="stroke-blue-600 dark:stroke-sky-400" strokeWidth={2.4} />
          <text x={102} y={7} className="fill-slate-700 dark:fill-slate-100 font-medium">
            含剪力 (Timoshenko)
          </text>
        </g>
      </svg>
    </div>
  );
};
