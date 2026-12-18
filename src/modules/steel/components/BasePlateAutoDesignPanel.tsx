import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, Loader2, Sparkles, Wand2, AlertTriangle } from 'lucide-react';
import {
  autoDesignSteelBasePlate,
  type BasePlateAutoDesignCandidate,
  type BasePlateAutoDesignOptions,
  type BasePlateAutoDesignOutput,
} from '../engine/basePlateAutoDesign';
import type {
  SteelBasePlateInput,
  SteelDesignMethod,
  SteelUnitSystem,
} from '../types/steel';

interface Props {
  input: SteelBasePlateInput;
  method: SteelDesignMethod;
  unit: SteelUnitSystem;
  onApply: (nextInput: SteelBasePlateInput, label: string) => void;
}

const SHEAR_MODE_SHORT: Record<string, string> = {
  anchor_only: '僅錨栓抗剪',
  anchor_friction: '底板摩擦＋錨栓',
  shear_lug: '配置剪力榫',
};

export const BasePlateAutoDesignPanel: React.FC<Props> = ({
  input,
  method,
  unit,
  onApply,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [running, setRunning] = useState(false);
  const [options, setOptions] = useState<BasePlateAutoDesignOptions>({
    targetMaxRatio: 0.95,
    lockPedestalSize: true,
    lockAnchorDia: false,
    allowShearLug: true,
  });
  const [output, setOutput] = useState<BasePlateAutoDesignOutput | null>(null);
  const [appliedId, setAppliedId] = useState<string | null>(null);

  const handleRun = () => {
    setExpanded(true);
    setRunning(true);
    setAppliedId(null);
    window.setTimeout(() => {
      try {
        const res = autoDesignSteelBasePlate(input, method, unit, options);
        setOutput(res);
      } finally {
        setRunning(false);
      }
    }, 20);
  };

  const handleApplyCandidate = (cand: BasePlateAutoDesignCandidate) => {
    onApply(cand.input, `${cand.label}（${cand.input.plateNMm}×${cand.input.plateBMm}×${cand.input.plateThicknessMm}mm · ${cand.result.totalAnchorCount}-M${cand.input.anchorDiaMm}）`);
    setAppliedId(cand.id);
  };

  return (
    <div className="rounded-[6px] border border-indigo-200 bg-gradient-to-r from-indigo-50/80 via-white to-sky-50/70 px-3.5 py-2.5 dark:border-indigo-500/30 dark:from-indigo-950/35 dark:via-[#151c27] dark:to-sky-950/25">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-600 text-white dark:bg-indigo-500">
            <Wand2 className="h-3.5 w-3.5" />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
              自動設計柱底板（Auto-Design）
            </div>
            <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
              依現行載重與鋼柱自動反算最經濟底板尺寸 N×B、標準板厚 tp、錨栓規格與埋深 hef（2D FEM ＋ Ch.17 全檢核）
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-[5px] border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0f172a] dark:text-slate-200 dark:hover:bg-slate-800"
          >
            設計條件
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            disabled={running}
            onClick={handleRun}
            className="inline-flex items-center gap-1.5 rounded-[5px] bg-indigo-600 px-3 py-1 text-[11.5px] font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:opacity-60 dark:bg-indigo-500 dark:hover:bg-indigo-400 dark:text-slate-950"
          >
            {running ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                搜尋最佳方案中…
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                一鍵自動設計
              </>
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-2.5 space-y-2.5 border-t border-indigo-200/70 pt-2.5 dark:border-indigo-500/20">
          {/* Options row */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-slate-700 dark:text-slate-300">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-600 dark:text-slate-400">目標 D/C 上限：</span>
              <div className="inline-flex overflow-hidden rounded border border-indigo-200 bg-white dark:border-indigo-800 dark:bg-[#0f172a]">
                {([0.85, 0.9, 0.95, 1.0] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setOptions((o) => ({ ...o, targetMaxRatio: r }))}
                    className={`px-2 py-0.5 font-mono text-[10.5px] font-semibold transition-colors ${
                      options.targetMaxRatio === r
                        ? 'bg-indigo-600 text-white dark:bg-indigo-500 dark:text-slate-950'
                        : 'text-slate-600 hover:bg-indigo-50 dark:text-slate-300 dark:hover:bg-indigo-950/60'
                    }`}
                  >
                    {r.toFixed(2)}
                  </button>
                ))}
              </div>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
              <input
                type="checkbox"
                checked={options.lockPedestalSize}
                onChange={(e) => setOptions((o) => ({ ...o, lockPedestalSize: e.target.checked }))}
                className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>鎖定基座尺寸 ({input.pedestalNMm}×{input.pedestalBMm} mm)</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
              <input
                type="checkbox"
                checked={options.lockAnchorDia}
                onChange={(e) => setOptions((o) => ({ ...o, lockAnchorDia: e.target.checked }))}
                className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>鎖定錨栓直徑 (M{input.anchorDiaMm})</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
              <input
                type="checkbox"
                checked={options.allowShearLug}
                onChange={(e) => setOptions((o) => ({ ...o, allowShearLug: e.target.checked }))}
                className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>剪力不足時自動啟用底板摩擦／剪力榫</span>
            </label>
          </div>

          {/* Results */}
          {output && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5 font-semibold">
                  {output.success ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-emerald-700 dark:text-emerald-400">
                        已找到 {output.alternatives.length} 組滿足 D/C ≤ {options.targetMaxRatio.toFixed(2)} 之可行方案
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                      <span className="text-amber-700 dark:text-amber-400">
                        目前鎖定條件下尚未完全達標，以下列出最接近之參考方案
                      </span>
                    </>
                  )}
                </div>
                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  已評估 {output.evaluatedCount} 組配置 · 耗時 {output.elapsedMs.toFixed(0)} ms
                </span>
              </div>

              {output.diagnostics.length > 0 && (
                <div className="rounded border border-amber-200 bg-amber-50/80 px-2.5 py-1.5 text-[11px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200">
                  {output.diagnostics.map((d, i) => (
                    <div key={i}>• {d}</div>
                  ))}
                </div>
              )}

              {output.alternatives.length > 0 && (
                <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-3">
                  {output.alternatives.map((cand) => {
                    const isApplied = appliedId === cand.id;
                    const r = cand.result;
                    const pass = r.overallPass && r.governingRatio <= options.targetMaxRatio + 1e-6;
                    return (
                      <div
                        key={cand.id}
                        className={`flex flex-col justify-between rounded-[6px] border p-3 transition-colors ${
                          isApplied
                            ? 'border-emerald-400 bg-emerald-50/60 dark:border-emerald-500/60 dark:bg-emerald-950/25'
                            : 'border-slate-200 bg-white dark:border-[#212c3d] dark:bg-[#0f172a]'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="inline-flex items-center rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300">
                              {cand.badge}
                            </span>
                            <span
                              className={`font-mono text-[11px] font-bold ${
                                pass
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              D/C {r.governingRatio.toFixed(3)}
                            </span>
                          </div>

                          <div className="mt-2 space-y-1 font-mono text-[11px] text-slate-800 dark:text-slate-200">
                            <div className="flex justify-between">
                              <span className="text-slate-500 dark:text-slate-400">底板 N×B×tp</span>
                              <span className="font-bold">
                                {cand.input.plateNMm}×{cand.input.plateBMm}×{cand.input.plateThicknessMm} mm
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-500 dark:text-slate-400">錨栓配置</span>
                              <span className="font-bold">
                                {r.totalAnchorCount}-M{cand.input.anchorDiaMm} · hef={cand.input.anchorEmbedmentMm}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-500 dark:text-slate-400">剪力 / 總鋼重</span>
                              <span>
                                {SHEAR_MODE_SHORT[cand.input.shearTransferMode ?? 'anchor_only']} ·{' '}
                                <b>{cand.totalSteelWeightKg.toFixed(0)} kg</b>
                              </span>
                            </div>
                          </div>

                          <div className="mt-2 flex flex-wrap gap-1 font-mono text-[10px] text-slate-600 dark:text-slate-400">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800">
                              板厚 {r.plateThicknessRatio.toFixed(2)}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800">
                              承壓 {r.bearingRatio.toFixed(2)}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800">
                              Ch.17 {r.concreteCh17.governingRatio.toFixed(2)}
                            </span>
                          </div>

                          <div className="mt-1.5 space-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                            {cand.summaryNotes.slice(0, 3).map((note, idx) => (
                              <div key={idx} className="truncate">
                                • {note}
                              </div>
                            ))}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleApplyCandidate(cand)}
                          className={`mt-2.5 w-full rounded-[5px] py-1.5 text-[11px] font-semibold transition-colors ${
                            isApplied
                              ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                              : 'bg-slate-900 text-white hover:bg-indigo-600 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-indigo-400'
                          }`}
                        >
                          {isApplied ? '✓ 已套用此方案' : '套用此方案'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
