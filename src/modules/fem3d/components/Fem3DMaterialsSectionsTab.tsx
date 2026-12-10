import React, { useState } from 'react';
import { Layers, Plus, Trash2, Check } from 'lucide-react';
import type {
  ElementRole3D,
  Material3D,
  Model3D,
  Section3D,
  SectionShape3D,
} from '../types/fem3d';
import { computeSectionProps3D } from '../engine/fem3dSolver';
import { MATERIAL_TEMPLATES_3D } from '../data/fem3dPresets';
import { Fem3DNumberInput } from './Fem3DNumberInput';

interface Fem3DMaterialsSectionsTabProps {
  model: Model3D;
  onChangeModel: (next: Model3D) => void;
}

const INPUT_CLS =
  'w-full px-2 py-1 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500';

const ROLE_LABELS: Record<ElementRole3D, string> = {
  column: '所有柱 (Column)',
  beam: '所有梁 (Beam)',
  brace: '所有斜撐 (Brace)',
};

export const Fem3DMaterialsSectionsTab: React.FC<Fem3DMaterialsSectionsTabProps> = ({
  model,
  onChangeModel,
}) => {
  const [selectedTemplateIdx, setSelectedTemplateIdx] = useState(0);
  const [newSecShape, setNewSecShape] = useState<SectionShape3D>('rect');
  const [assignFeedback, setAssignFeedback] = useState<string | null>(null);

  const flashFeedback = (msg: string) => {
    setAssignFeedback(msg);
    window.setTimeout(() => setAssignFeedback(null), 1800);
  };

  // --- Material CRUD ---
  const handleUpdateMaterial = (matId: string, patch: Partial<Material3D>) => {
    onChangeModel({
      ...model,
      materials: model.materials.map((m) => (m.id === matId ? { ...m, ...patch } : m)),
    });
  };

  const handleAddTemplateMaterial = () => {
    const tpl = MATERIAL_TEMPLATES_3D[selectedTemplateIdx] ?? MATERIAL_TEMPLATES_3D[0];
    const nextId = `mat_custom_${Date.now().toString(36).slice(-4)}`;
    onChangeModel({
      ...model,
      materials: [...model.materials, { id: nextId, ...tpl }],
    });
    flashFeedback(`已新增材質：${tpl.name}`);
  };

  const handleDeleteMaterial = (matId: string) => {
    const usedCount = model.elements.filter((el) => el.materialId === matId).length;
    if (usedCount > 0 || model.materials.length <= 1) return;
    onChangeModel({
      ...model,
      materials: model.materials.filter((m) => m.id !== matId),
    });
  };

  const handleBulkAssignMaterial = (role: ElementRole3D, materialId: string) => {
    const count = model.elements.filter((el) => el.role === role).length;
    if (count === 0) return;
    onChangeModel({
      ...model,
      elements: model.elements.map((el) => (el.role === role ? { ...el, materialId } : el)),
    });
    const matName = model.materials.find((m) => m.id === materialId)?.name ?? materialId;
    flashFeedback(`已將 ${count} 根${role === 'column' ? '柱' : role === 'beam' ? '梁' : '斜撐'}改為 ${matName}`);
  };

  // --- Section CRUD ---
  const handleUpdateSection = (secId: string, patch: Partial<Section3D>) => {
    onChangeModel({
      ...model,
      sections: model.sections.map((s) => (s.id === secId ? { ...s, ...patch } : s)),
    });
  };

  const handleAddSection = () => {
    const nextId = `sec_custom_${Date.now().toString(36).slice(-4)}`;
    const defaults: Record<SectionShape3D, Omit<Section3D, 'id'>> = {
      rect: { name: '自訂矩形 50×50 cm', shape: 'rect', b: 0.5, h: 0.5 },
      i_beam: {
        name: '自訂 H 型鋼 40×20',
        shape: 'i_beam',
        b: 0.2,
        h: 0.4,
        tw: 0.009,
        tf: 0.015,
      },
      box: {
        name: '自訂箱型柱 40×40×1.6',
        shape: 'box',
        b: 0.4,
        h: 0.4,
        tw: 0.016,
        tf: 0.016,
      },
      circle: { name: '自訂圓柱 D=60 cm', shape: 'circle', b: 0.6, h: 0.6 },
    };
    const nextSec: Section3D = { id: nextId, ...defaults[newSecShape] };
    onChangeModel({
      ...model,
      sections: [...model.sections, nextSec],
    });
    flashFeedback(`已新增斷面：${nextSec.name}`);
  };

  const handleDeleteSection = (secId: string) => {
    const usedCount = model.elements.filter((el) => el.sectionId === secId).length;
    if (usedCount > 0 || model.sections.length <= 1) return;
    onChangeModel({
      ...model,
      sections: model.sections.filter((s) => s.id !== secId),
    });
  };

  const handleBulkAssignSection = (role: ElementRole3D, sectionId: string) => {
    const count = model.elements.filter((el) => el.role === role).length;
    if (count === 0) return;
    onChangeModel({
      ...model,
      elements: model.elements.map((el) => (el.role === role ? { ...el, sectionId } : el)),
    });
    const secName = model.sections.find((s) => s.id === sectionId)?.name ?? sectionId;
    flashFeedback(`已將 ${count} 根${role === 'column' ? '柱' : role === 'beam' ? '梁' : '斜撐'}斷面改為 ${secName}`);
  };

  const getCurrentRoleValue = (role: ElementRole3D, key: 'materialId' | 'sectionId') => {
    const matching = model.elements.filter((el) => el.role === role);
    if (matching.length === 0) return '';
    const first = matching[0][key];
    return matching.every((el) => el[key] === first) ? first : '';
  };

  return (
    <div className="space-y-4">
      {assignFeedback && (
        <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
          <Check className="h-3.5 w-3.5 shrink-0" />
          {assignFeedback}
        </div>
      )}

      {/* === 1. Material Library === */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
            材質性質設定 (E, ν, γ)
          </h4>
          <span className="text-[11px] font-mono text-slate-400">{model.materials.length} 種</span>
        </div>

        {/* Add Material from Taiwan Standard Templates */}
        <div className="flex gap-1.5">
          <select
            value={selectedTemplateIdx}
            onChange={(e) => setSelectedTemplateIdx(Number(e.target.value))}
            className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100"
          >
            {MATERIAL_TEMPLATES_3D.map((tpl, idx) => (
              <option key={tpl.name} value={idx}>
                {tpl.name} (E={tpl.E_GPa} GPa)
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleAddTemplateMaterial}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            新增
          </button>
        </div>

        <div className="space-y-2">
          {model.materials.map((mat) => {
            const usedCount = model.elements.filter((el) => el.materialId === mat.id).length;
            const canDelete = usedCount === 0 && model.materials.length > 1;
            return (
              <div
                key={mat.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2.5 space-y-2"
              >
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={mat.name}
                    onChange={(e) => handleUpdateMaterial(mat.id, { name: e.target.value })}
                    className="flex-1 min-w-0 px-2 py-1 text-xs font-bold rounded border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-blue-500 bg-transparent text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none"
                  />
                  <span className="shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {usedCount} 根
                  </span>
                  <button
                    type="button"
                    disabled={!canDelete}
                    onClick={() => handleDeleteMaterial(mat.id)}
                    title={canDelete ? '刪除材質' : '尚有桿件使用此材質，請先重新指派'}
                    className={`p-1 rounded ${
                      canDelete
                        ? 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer'
                        : 'text-slate-300 dark:text-slate-700 cursor-not-allowed'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <label className="text-[10px] text-slate-500 dark:text-slate-400">
                    E (GPa)
                    <Fem3DNumberInput
                      value={mat.E_GPa}
                      min={0.5}
                      max={500}
                      decimals={2}
                      onChange={(val) => handleUpdateMaterial(mat.id, { E_GPa: val })}
                      className={`mt-0.5 ${INPUT_CLS}`}
                    />
                  </label>
                  <label className="text-[10px] text-slate-500 dark:text-slate-400">
                    柏松比 ν
                    <Fem3DNumberInput
                      value={mat.poisson}
                      min={0.05}
                      max={0.45}
                      decimals={2}
                      onChange={(val) => handleUpdateMaterial(mat.id, { poisson: val })}
                      className={`mt-0.5 ${INPUT_CLS}`}
                    />
                  </label>
                  <label className="text-[10px] text-slate-500 dark:text-slate-400">
                    單位重 γ (kN/m³)
                    <Fem3DNumberInput
                      value={mat.densityKNm3}
                      min={0}
                      max={200}
                      decimals={1}
                      onChange={(val) => handleUpdateMaterial(mat.id, { densityKNm3: val })}
                      className={`mt-0.5 ${INPUT_CLS}`}
                    />
                  </label>
                </div>
              </div>
            );
          })}
        </div>

        {/* Bulk Assign Material by Role */}
        <div className="rounded-lg border border-blue-200/70 dark:border-sky-900/60 bg-blue-50/40 dark:bg-sky-950/20 p-2.5 space-y-1.5">
          <div className="text-[11px] font-bold text-blue-800 dark:text-sky-300">
            依桿件類型批次指派材質
          </div>
          {(['column', 'beam', 'brace'] as ElementRole3D[]).map((role) => {
            const count = model.elements.filter((el) => el.role === role).length;
            if (count === 0) return null;
            return (
              <div key={role} className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600 dark:text-slate-300 shrink-0">
                  {ROLE_LABELS[role]} ({count})
                </span>
                <select
                  value={getCurrentRoleValue(role, 'materialId')}
                  onChange={(e) => {
                    if (e.target.value) handleBulkAssignMaterial(role, e.target.value);
                  }}
                  className="max-w-[165px] px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                >
                  <option value="">（混合材質，點選統一指派）</option>
                  {model.materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      </div>

      {/* === 2. Section Library === */}
      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            斷面庫設定 (A, Iy, Iz, J)
          </h4>
          <span className="text-[11px] font-mono text-slate-400">{model.sections.length} 種</span>
        </div>

        <div className="flex gap-1.5">
          <select
            value={newSecShape}
            onChange={(e) => setNewSecShape(e.target.value as SectionShape3D)}
            className="flex-1 px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100"
          >
            <option value="rect">矩形實心 (RC 柱/梁)</option>
            <option value="i_beam">H / I 型鋼</option>
            <option value="box">箱型鋼柱 (BOX)</option>
            <option value="circle">圓形實心斷面</option>
          </select>
          <button
            type="button"
            onClick={handleAddSection}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            新增
          </button>
        </div>

        <div className="space-y-2">
          {model.sections.map((sec) => {
            const props = computeSectionProps3D(sec);
            const usedCount = model.elements.filter((el) => el.sectionId === sec.id).length;
            const canDelete = usedCount === 0 && model.sections.length > 1;
            const hasWall = sec.shape === 'i_beam' || sec.shape === 'box';

            return (
              <div
                key={sec.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2.5 space-y-2"
              >
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={sec.name}
                    onChange={(e) => handleUpdateSection(sec.id, { name: e.target.value })}
                    className="flex-1 min-w-0 px-1.5 py-0.5 text-xs font-bold rounded border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-blue-500 bg-transparent text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none"
                  />
                  <select
                    value={sec.shape}
                    onChange={(e) => {
                      const shape = e.target.value as SectionShape3D;
                      handleUpdateSection(sec.id, {
                        shape,
                        tw: shape === 'i_beam' || shape === 'box' ? (sec.tw ?? 0.014) : undefined,
                        tf: shape === 'i_beam' || shape === 'box' ? (sec.tf ?? 0.018) : undefined,
                      });
                    }}
                    className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
                  >
                    <option value="rect">RECT</option>
                    <option value="i_beam">H-BEAM</option>
                    <option value="box">BOX</option>
                    <option value="circle">CIRCLE</option>
                  </select>
                  <span className="text-[10px] font-mono text-slate-400">{usedCount}根</span>
                  <button
                    type="button"
                    disabled={!canDelete}
                    onClick={() => handleDeleteSection(sec.id)}
                    title={canDelete ? '刪除斷面' : '尚有桿件使用此斷面'}
                    className={`p-1 rounded ${
                      canDelete
                        ? 'text-slate-400 hover:text-rose-600 cursor-pointer'
                        : 'text-slate-300 dark:text-slate-700 cursor-not-allowed'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className={`grid ${hasWall ? 'grid-cols-4' : 'grid-cols-2'} gap-1.5`}>
                  <label className="text-[10px] text-slate-500 dark:text-slate-400">
                    {sec.shape === 'circle' ? '直徑 D (m)' : '寬度 b (m)'}
                    <Fem3DNumberInput
                      value={sec.b}
                      min={0.05}
                      max={3.0}
                      decimals={3}
                      onChange={(val) =>
                        handleUpdateSection(
                          sec.id,
                          sec.shape === 'circle' ? { b: val, h: val } : { b: val }
                        )
                      }
                      className={`mt-0.5 ${INPUT_CLS}`}
                    />
                  </label>
                  {sec.shape !== 'circle' && (
                    <label className="text-[10px] text-slate-500 dark:text-slate-400">
                      深度 h (m)
                      <Fem3DNumberInput
                        value={sec.h}
                        min={0.05}
                        max={3.0}
                        decimals={3}
                        onChange={(val) => handleUpdateSection(sec.id, { h: val })}
                        className={`mt-0.5 ${INPUT_CLS}`}
                      />
                    </label>
                  )}
                  {hasWall && (
                    <>
                      <label className="text-[10px] text-slate-500 dark:text-slate-400">
                        tw (mm)
                        <Fem3DNumberInput
                          value={Number(((sec.tw ?? 0.014) * 1000).toFixed(1))}
                          min={3}
                          max={200}
                          decimals={1}
                          onChange={(val) => handleUpdateSection(sec.id, { tw: val / 1000 })}
                          className={`mt-0.5 ${INPUT_CLS}`}
                        />
                      </label>
                      <label className="text-[10px] text-slate-500 dark:text-slate-400">
                        tf (mm)
                        <Fem3DNumberInput
                          value={Number(((sec.tf ?? 0.018) * 1000).toFixed(1))}
                          min={3}
                          max={200}
                          decimals={1}
                          onChange={(val) => handleUpdateSection(sec.id, { tf: val / 1000 })}
                          className={`mt-0.5 ${INPUT_CLS}`}
                        />
                      </label>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  <span>A={(props.A * 1e4).toFixed(0)} cm²</span>
                  <span>Iy={(props.Iy * 1e8).toFixed(0)} cm⁴</span>
                  <span>Iz={(props.Iz * 1e8).toFixed(0)} cm⁴</span>
                  <span>J={(props.J * 1e8).toFixed(0)} cm⁴</span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Bulk Assign Section by Role */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-2.5 space-y-1.5">
          <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
            依桿件類型批次指派斷面
          </div>
          {(['column', 'beam', 'brace'] as ElementRole3D[]).map((role) => {
            const count = model.elements.filter((el) => el.role === role).length;
            if (count === 0) return null;
            return (
              <div key={role} className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600 dark:text-slate-300 shrink-0">
                  {ROLE_LABELS[role]} ({count})
                </span>
                <select
                  value={getCurrentRoleValue(role, 'sectionId')}
                  onChange={(e) => {
                    if (e.target.value) handleBulkAssignSection(role, e.target.value);
                  }}
                  className="max-w-[165px] px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                >
                  <option value="">（混合斷面，點選統一指派）</option>
                  {model.sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
