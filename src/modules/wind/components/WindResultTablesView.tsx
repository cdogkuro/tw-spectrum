import React, { useMemo, useState } from 'react';
import { AlertTriangle, Download, RefreshCw, Table as TableIcon } from 'lucide-react';
import type { WindCalculationResult } from '../types/wind';
import { exportWindTableCsv } from '../utils/windReportExport';
import { buildWindResultTables } from '../utils/windResultTables';

export interface WindResultTablesViewProps {
  result: WindCalculationResult;
  projectName?: string;
  onSyncSurfacesToGeometry?: (mode: 'regenerate' | 'auto') => void;
}

export const WindResultTablesView: React.FC<WindResultTablesViewProps> = ({
  result,
  projectName,
  onSyncSurfacesToGeometry,
}) => {
  const tables = useMemo(() => buildWindResultTables(result), [result]);
  const [activeId, setActiveId] = useState<string>(() => tables[0]?.id ?? 'summary');

  const currentTable = useMemo(
    () => tables.find((t) => t.id === activeId) ?? tables[0],
    [tables, activeId]
  );

  const surfaceMismatch = useMemo(() => {
    if (
      result.method !== 'general' ||
      result.open_structure ||
      result.calculation_method !== 'surface' ||
      result.surface_input_source !== 'user'
    ) {
      return null;
    }
    const levels = result.directions?.primary.levels ?? [];
    if (levels.length === 0) return null;
    const maxZ = levels[levels.length - 1]?.z_top ?? 0;
    const heightDiff = Math.abs(maxZ - result.input.h) > 0.05;
    const levelDiff = levels.length !== result.input.n_levels;
    if (!heightDiff && !levelDiff) return null;
    return {
      surfaceLevels: levels.length,
      surfaceMaxZ: maxZ,
      inputH: result.input.h,
      inputLevels: result.input.n_levels,
    };
  }, [result]);

  if (!currentTable) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <TableIcon className="h-4 w-4 text-blue-600 dark:text-sky-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            風力計算參數與結果表格
          </h3>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            h = {result.input.h} m · {result.input.n_levels} 層
          </span>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            共 {tables.length} 張表
          </span>
        </div>

        <button
          type="button"
          onClick={() => exportWindTableCsv(currentTable, projectName || result.input.location)}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:border-sky-700 dark:hover:bg-sky-950/60"
        >
          <Download className="h-3.5 w-3.5" />
          <span>匯出此表 CSV</span>
        </button>
      </div>

      {surfaceMismatch && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-amber-200 bg-amber-50/90 px-4 py-2.5 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              目前建築幾何為 <strong className="font-mono">h = {surfaceMismatch.inputH} m、{surfaceMismatch.inputLevels} 層</strong>，但自訂逐表面資料為{' '}
              <strong className="font-mono">最高 z = {surfaceMismatch.surfaceMaxZ.toFixed(2)} m、共 {surfaceMismatch.surfaceLevels} 層</strong>，導致逐層表與幾何設定不同。
            </span>
          </div>
          {onSyncSurfacesToGeometry && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onSyncSurfacesToGeometry('regenerate')}
                className="inline-flex items-center gap-1 rounded-md border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-950/60"
              >
                <RefreshCw className="h-3 w-3" />
                <span>依目前幾何重設矩形表面</span>
              </button>
              <button
                type="button"
                onClick={() => onSyncSurfacesToGeometry('auto')}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <span>切回自動建立</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Sub-tabs for each table */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 bg-slate-50/70 px-4 py-2 dark:border-slate-800 dark:bg-slate-950/50">
        {tables.map((t) => {
          const isActive = t.id === currentTable.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveId(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                isActive
                  ? 'bg-blue-600 text-white shadow-2xs dark:bg-sky-600'
                  : 'bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {t.title}
            </button>
          );
        })}
      </div>

      {/* Table body */}
      <div className="max-h-[620px] overflow-auto">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
            <tr>
              {currentTable.columns.map((col) => (
                <th
                  key={col.id}
                  className={`whitespace-nowrap px-3 py-2.5 font-semibold ${
                    col.align === 'right'
                      ? 'text-right'
                      : col.align === 'center'
                        ? 'text-center'
                        : 'text-left'
                  }`}
                >
                  {col.heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {currentTable.rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className="transition-colors odd:bg-white even:bg-slate-50/50 hover:bg-blue-50/40 dark:odd:bg-slate-900 dark:even:bg-slate-950/35 dark:hover:bg-sky-950/25"
              >
                {row.map((cell, cIdx) => {
                  const align = currentTable.columns[cIdx]?.align ?? 'left';
                  return (
                    <td
                      key={cIdx}
                      className={`whitespace-nowrap px-3 py-2 ${
                        align === 'right'
                          ? 'text-right font-mono tabular-nums text-slate-900 dark:text-slate-100'
                          : align === 'center'
                            ? 'text-center text-slate-700 dark:text-slate-300'
                            : 'text-left text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {cell}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1.5 border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 text-right font-mono text-xs font-semibold leading-relaxed text-blue-900 dark:border-slate-800 dark:bg-slate-950/50 dark:text-sky-300">
        {currentTable.footer.split('｜').map((segment, idx, arr) => (
          <React.Fragment key={idx}>
            <span>{segment}</span>
            {idx < arr.length - 1 && (
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                ｜
              </span>
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};
