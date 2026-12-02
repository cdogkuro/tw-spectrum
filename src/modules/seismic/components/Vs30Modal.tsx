import React, { useMemo } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import { calculateVs30 } from '../engine/spectrumEngine';
import type { SoilLayerInput, SoilLayerType } from '../types/spectrum';

interface Vs30ModalProps {
  open: boolean;
  layers: SoilLayerInput[];
  onLayersChange: (layers: SoilLayerInput[]) => void;
  onApplySoilClass: (soilClass: 1 | 2 | 3) => void;
  onClose: () => void;
}

function getParamPlaceholder(type: SoilLayerType): string {
  switch (type) {
    case 'cohesive_qu':
      return 'qu (kgf/cm²)';
    case 'cohesive':
      return 'SPT-N (2~25)';
    case 'sandy':
      return 'SPT-N (1~50)';
    case 'measured':
      return '實測 Vsi (m/s)';
  }
}

function getLayerTypeShortLabel(type: SoilLayerType): string {
  switch (type) {
    case 'cohesive_qu':
      return '黏性土 (N<2)';
    case 'cohesive':
      return '黏性土 (2≤N≤25)';
    case 'sandy':
      return '砂質土';
    case 'measured':
      return '實測波速';
  }
}

function formatLayerParam(type: SoilLayerType, value: number): string {
  switch (type) {
    case 'cohesive_qu':
      return `qu=${value} kgf/cm²`;
    case 'cohesive':
    case 'sandy':
      return `N=${value}`;
    case 'measured':
      return `Vsi=${value} m/s`;
  }
}

export const Vs30Modal: React.FC<Vs30ModalProps> = ({
  open,
  layers,
  onLayersChange,
  onApplySoilClass,
  onClose,
}) => {
  const result = useMemo(() => calculateVs30(layers), [layers]);

  if (!open) return null;

  const addLayer = () => {
    onLayersChange([
      ...layers,
      {
        id: `layer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'sandy',
        thickness: '5',
        value: '10',
      },
    ]);
  };

  const updateLayer = (id: string, patch: Partial<SoilLayerInput>) => {
    onLayersChange(layers.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const removeLayer = (id: string) => {
    if (layers.length <= 1) return;
    onLayersChange(layers.filter((l) => l.id !== id));
  };

  const hasResult = !('error' in result);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              地質 Vs30 剪力波速與地盤種類計算器
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              依耐震設計規範 2.4 節公式 (2-5a/b/c) 計算地表下 30 公尺平均剪力波速，自動判定第一～三類地盤
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉地質計算器"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {/* Layer Inputs */}
          <div className="space-y-2.5">
            <div className="hidden grid-cols-[52px_190px_1fr_1fr_44px] gap-2.5 px-1 text-xs font-medium text-slate-500 sm:grid dark:text-slate-400">
              <span>層次</span>
              <span>土層性質與公式依據</span>
              <span>層厚 di (m)</span>
              <span>qu (kgf/cm²) / N 值 / Vsi</span>
              <span />
            </div>

            {layers.map((layer, idx) => (
              <div
                key={layer.id}
                className="grid grid-cols-2 items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 sm:grid-cols-[52px_190px_1fr_1fr_44px] sm:border-0 sm:bg-transparent sm:p-0 dark:border-slate-800 dark:bg-slate-950/50 sm:dark:bg-transparent"
              >
                <span className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300">
                  第 {idx + 1} 層
                </span>

                <select
                  value={layer.type}
                  onChange={(e) =>
                    updateLayer(layer.id, { type: e.target.value as SoilLayerType })
                  }
                  className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="cohesive_qu">黏性土層 (N&lt;2，輸入 qu)</option>
                  <option value="cohesive">黏性土層 (2≤N≤25，輸入 N)</option>
                  <option value="sandy">砂質土層 (1≤N≤50，輸入 N)</option>
                  <option value="measured">實測剪力波速 (輸入 Vsi)</option>
                </select>

                <input
                  type="number"
                  min="0.1"
                  step="0.5"
                  placeholder="厚度 (m)"
                  value={layer.thickness}
                  onChange={(e) => updateLayer(layer.id, { thickness: e.target.value })}
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />

                <input
                  type="number"
                  min={layer.type === 'cohesive_qu' ? '0.01' : '0.1'}
                  step={layer.type === 'cohesive_qu' ? '0.1' : layer.type === 'measured' ? '10' : '1'}
                  placeholder={getParamPlaceholder(layer.type)}
                  value={layer.value}
                  onChange={(e) => updateLayer(layer.id, { value: e.target.value })}
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />

                <button
                  type="button"
                  onClick={() => removeLayer(layer.id)}
                  disabled={layers.length <= 1}
                  aria-label={`刪除第 ${idx + 1} 層`}
                  className="flex h-[42px] w-[42px] items-center justify-center justify-self-end rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-35 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}

            <button
              type="button"
              onClick={addLayer}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-blue-500 hover:text-blue-700 dark:border-slate-700 dark:text-slate-300 dark:hover:border-sky-400 dark:hover:text-sky-300"
            >
              <Plus className="h-4 w-4" />
              新增土層
            </button>
          </div>

          {/* Norm Formula Reference (2.4節) */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
            <div className="font-medium text-slate-700 dark:text-slate-300">規範 2.4 節經驗公式依據：</div>
            <div>
              • 黏性土層（式 2-5b）：N &lt; 2 時 Vsi = 120·qu^0.36（qu 為單壓無圍壓縮強度，kgf/cm²）；2 ≤ N ≤ 25 時 Vsi = 100·N^(1/3)
            </div>
            <div>
              • 砂質土層（式 2-5c）：1 ≤ N ≤ 50 時 Vsi = 80·N^(1/3)；或直接採用實測剪力波速 Vsi (m/s)
            </div>
          </div>

          {/* Calculation Breakdown */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/70">
            {!hasResult ? (
              <p className="text-xs font-medium text-rose-700 dark:text-rose-400">
                {result.error}
              </p>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      平均剪力波速 Vs30（採計深度 {result.usedThickness.toFixed(2)} m）
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5 font-mono text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                      <span>{result.vs30.toFixed(2)}</span>
                      <span className="text-xs font-normal text-slate-500">m/s</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-500 dark:text-slate-400">地盤種類判定</div>
                    <div className="mt-1 text-sm font-semibold text-blue-700 dark:text-sky-400">
                      {result.soilName}
                    </div>
                  </div>
                </div>

                {result.truncatedAt30m && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    註：輸入總厚度 {result.totalInputThickness.toFixed(2)} m 超過 30 m，已依規範自動截斷至地表下 30.00 m。
                  </p>
                )}

                {result.insufficientDepth && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    註：目前輸入總厚度 {result.totalInputThickness.toFixed(2)} m 未達規範 2.4 節之 30.00 m，建議補足地表下 30 m 內完整土層資料。
                  </p>
                )}

                {result.warnings.length > 0 && (
                  <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                    {result.warnings.map((msg, i) => (
                      <p key={i}>⚠ {msg}</p>
                    ))}
                  </div>
                )}

                <div className="overflow-x-auto border-t border-slate-200 pt-2.5 dark:border-slate-800">
                  <table className="w-full text-left font-mono text-xs tabular-nums">
                    <thead>
                      <tr className="text-slate-500 dark:text-slate-400">
                        <th className="py-1 pr-3 font-sans font-medium">層次</th>
                        <th className="px-2 py-1 font-sans font-medium">土層性質</th>
                        <th className="px-2 py-1 font-medium">di (m)</th>
                        <th className="px-2 py-1 font-medium">輸入參數</th>
                        <th className="px-2 py-1 font-sans font-medium">採用公式</th>
                        <th className="px-2 py-1 font-medium">Vsi (m/s)</th>
                        <th className="py-1 pl-2 font-medium">di / Vsi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                      {result.layers.map((item) => (
                        <tr key={item.index}>
                          <td className="py-1.5 pr-3 font-sans">第 {item.index} 層</td>
                          <td className="px-2 py-1.5 font-sans">
                            {getLayerTypeShortLabel(item.type)}
                          </td>
                          <td className="px-2 py-1.5">{item.usedThickness.toFixed(2)}</td>
                          <td className="px-2 py-1.5">{formatLayerParam(item.type, item.value)}</td>
                          <td className="px-2 py-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                            {item.formulaLabel}
                          </td>
                          <td className="px-2 py-1.5">{item.vsi.toFixed(2)}</td>
                          <td className="py-1.5 pl-2">{(item.usedThickness / item.vsi).toFixed(4)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="font-mono text-xs text-slate-600 dark:text-slate-400">
                  公式 (2-5a)：Vs30 = Σdi / Σ(di/Vsi) = {result.usedThickness.toFixed(2)} /{' '}
                  {result.sumDiOverVsi.toFixed(4)} = {result.vs30.toFixed(2)} m/s
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-6 py-4 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            關閉
          </button>
          <button
            type="button"
            disabled={!hasResult}
            onClick={() => {
              if (hasResult) {
                onApplySoilClass(result.soilClass);
                onClose();
              }
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-blue-600 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-40 dark:bg-sky-600 dark:hover:bg-sky-500"
          >
            <Check className="h-4 w-4" />
            套用至地盤分類
          </button>
        </div>
      </div>
    </div>
  );
};
