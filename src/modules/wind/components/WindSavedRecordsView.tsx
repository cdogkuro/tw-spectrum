import React, { useRef } from 'react';
import { Download, FolderOpen, Trash2, Upload } from 'lucide-react';
import { downloadWindBlob } from '../storage/windStorage';
import type { SavedWindRecord } from '../types/wind';

export interface WindSavedRecordsViewProps {
  records: SavedWindRecord[];
  activeRecordId: string | null;
  onLoad: (record: SavedWindRecord) => void;
  onDelete: (id: string) => void;
  onImport: (records: SavedWindRecord[]) => Promise<void>;
  onToast: (msg: string) => void;
}

export const WindSavedRecordsView: React.FC<WindSavedRecordsViewProps> = ({
  records,
  activeRecordId,
  onLoad,
  onDelete,
  onImport,
  onToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' });
    downloadWindBlob(blob, `風力計算專案備份_${new Date().toISOString().slice(0, 10)}.json`);
    onToast(`已匯出 ${records.length} 筆風力專案 JSON 備份`);
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      await onImport(list as SavedWindRecord[]);
      onToast(`已匯入 ${list.length} 筆風力專案`);
    } catch {
      onToast('匯入失敗：JSON 格式無效');
    } finally {
      e.target.value = '';
    }
  };

  const fmtDate = (ts: number) =>
    new Date(ts).toLocaleString('zh-TW', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h3 className="text-sm font-bold text-slate-950 dark:text-white">
            已儲存之風力分析專案（{records.length} 筆）
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            專案儲存於本機 IndexedDB，支援離線載入與 JSON 匯出／匯入備份。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleFileSelected(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>匯入 JSON</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            disabled={records.length === 0}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>匯出備份</span>
          </button>
        </div>
      </div>

      {records.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
          尚未儲存任何風力計算專案。請點擊右上角「儲存專案」以建立第一筆紀錄。
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {records.map((rec) => {
            const isActive = rec.id === activeRecordId;
            return (
              <article
                key={rec.id}
                className={`rounded-xl border p-4 transition-colors ${
                  isActive
                    ? 'border-blue-500 bg-blue-50/40 dark:border-sky-500 dark:bg-sky-950/25'
                    : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h4 className="truncate text-sm font-bold text-slate-950 dark:text-white">
                        {rec.name}
                      </h4>
                      {isActive && (
                        <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white dark:bg-sky-600">
                          目前開啟
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {rec.summary.methodLabel} · {rec.summary.locationLabel} · {rec.summary.terrainLabel}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {rec.summary.dimensionsLabel} · V10={rec.summary.v10c} m/s · V_D=
                      {rec.summary.baseShearDTf.toFixed(2)} tf
                    </p>
                    {rec.notes && (
                      <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        備註：{rec.notes}
                      </p>
                    )}
                    <p className="mt-1.5 font-mono text-[10px] text-slate-400">
                      更新：{fmtDate(rec.updatedAt)}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onLoad(rec)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>載入</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(rec.id)}
                      aria-label={`刪除 ${rec.name}`}
                      className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-slate-200 px-2 text-slate-500 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-400 dark:hover:border-rose-800 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
