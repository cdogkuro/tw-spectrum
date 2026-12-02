import React, { useRef, useState } from 'react';
import { Download, FolderOpen, GitCompare, Search, Trash2, Upload } from 'lucide-react';
import { exportRecordsJson } from '../storage/spectrumStorage';
import type { SavedSpectrumRecord } from '../types/spectrum';

interface SavedRecordsViewProps {
  records: SavedSpectrumRecord[];
  activeRecordId: string | null;
  compareRecordId: string | null;
  onLoadRecord: (record: SavedSpectrumRecord) => void;
  onToggleCompare: (record: SavedSpectrumRecord) => void;
  onDeleteRecord: (id: string) => void;
  onImportRecords: (records: SavedSpectrumRecord[]) => Promise<void>;
}

export const SavedRecordsView: React.FC<SavedRecordsViewProps> = ({
  records,
  activeRecordId,
  compareRecordId,
  onLoadRecord,
  onToggleCompare,
  onDeleteRecord,
  onImportRecords,
}) => {
  const [query, setQuery] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = records.filter((rec) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      rec.name.toLowerCase().includes(q) ||
      rec.summary.locationLabel.toLowerCase().includes(q) ||
      rec.notes.toLowerCase().includes(q)
    );
  });

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list: SavedSpectrumRecord[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.records)
          ? parsed.records
          : [];
      if (list.length === 0) {
        setFeedback('檔案中未找到有效的儲存專案資料');
      } else {
        await onImportRecords(list);
        setFeedback(`已成功匯入 ${list.length} 筆離線專案`);
      }
    } catch {
      setFeedback('無法讀取 JSON 備份檔案，請確認格式是否正確');
    } finally {
      e.target.value = '';
      setTimeout(() => setFeedback(null), 3200);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜尋已儲存的專案名稱、地區或備註..."
            className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-slate-50 pr-3 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-sky-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
          >
            <Upload className="h-4 w-4" />
            匯入 JSON
          </button>
          <button
            type="button"
            disabled={records.length === 0}
            onClick={() => {
              exportRecordsJson(records);
              setFeedback(`已匯出 ${records.length} 筆離線專案備份檔`);
              setTimeout(() => setFeedback(null), 2600);
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            備份 JSON
          </button>
        </div>
      </div>

      {feedback && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-800 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200">
          {feedback}
        </div>
      )}

      {/* Records List */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {records.length === 0 ? '尚未儲存任何專案資料' : '找不到符合條件的儲存專案'}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {records.length === 0
              ? '所有專案皆儲存在平板本機資料庫（IndexedDB），完全離線即可隨時載入、輸出計算書與疊圖比較。'
              : '請更改搜尋關鍵字，或清空搜尋欄檢視全部專案。'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {filtered.map((rec) => {
            const isActive = rec.id === activeRecordId;
            const isComparing = rec.id === compareRecordId;
            const updatedLabel = new Date(rec.updatedAt).toLocaleString('zh-TW', {
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            });
            const vdVal = typeof rec.summary.Vd === 'number' ? rec.summary.Vd : null;
            const periodVal =
              typeof rec.summary.usedPeriod === 'number' ? rec.summary.usedPeriod : 0.9;
            const sadVal =
              typeof rec.summary.saDStruct === 'number' ? rec.summary.saDStruct : rec.summary.Sds;

            return (
              <div
                key={rec.id}
                className="flex flex-col gap-4 p-5 transition-colors hover:bg-slate-50/70 md:flex-row md:items-center md:justify-between dark:hover:bg-slate-800/40"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <h3 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                      {rec.name}
                    </h3>
                    {isActive && (
                      <span className="text-xs font-medium text-blue-700 dark:text-sky-400">
                        目前載入中
                      </span>
                    )}
                    {isComparing && (
                      <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                        疊圖對照中
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span>{rec.summary.locationLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{rec.summary.soilLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">ξ = {rec.summary.dampingRatio.toFixed(1)}%</span>
                    {rec.summary.nearFaultActive && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-700 dark:text-amber-400">含近斷層效應</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{updatedLabel}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pt-1 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {vdVal !== null && (
                      <span className="font-semibold text-blue-700 dark:text-sky-400">
                        Vd = {vdVal.toFixed(2)} tf
                      </span>
                    )}
                    <span>SDS = {rec.summary.Sds.toFixed(3)} g</span>
                    <span>T0D = {rec.summary.T0Damped.toFixed(3)} s</span>
                    <span>
                      SaD({periodVal.toFixed(3)}s) = {sadVal.toFixed(4)} g
                    </span>
                  </div>

                  {rec.notes && (
                    <p className="pt-0.5 text-xs text-slate-500 dark:text-slate-400">{rec.notes}</p>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onLoadRecord(rec)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 whitespace-nowrap"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    載入
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleCompare(rec)}
                    className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                      isComparing
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <GitCompare className="h-3.5 w-3.5" />
                    {isComparing ? '取消疊圖' : '疊圖比較'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteRecord(rec.id)}
                    aria-label={`刪除 ${rec.name}`}
                    className="inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:border-rose-800 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
