import React, { useRef } from 'react';
import { Download, FolderOpen, Trash2, Upload } from 'lucide-react';
import { getSavedRecordParamTags, type SavedFrameRecord } from '../types/frame';
import { fmtNum } from '../engine/matrixMath';

interface FrameSavedRecordsViewProps {
  records: SavedFrameRecord[];
  activeRecordId: string | null;
  onLoad: (record: SavedFrameRecord) => void;
  onDelete: (id: string) => void;
  onImport: (records: SavedFrameRecord[]) => Promise<void>;
  onToast: (msg: string) => void;
}

export const FrameSavedRecordsView: React.FC<FrameSavedRecordsViewProps> = ({
  records,
  activeRecordId,
  onLoad,
  onDelete,
  onImport,
  onToast,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `plane-frame-records-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('已匯出剛架題庫 JSON 備份檔');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as SavedFrameRecord[];
      if (!Array.isArray(parsed)) throw new Error('格式錯誤');
      await onImport(parsed);
      onToast(`已匯入 ${parsed.length} 筆平面剛架題目`);
    } catch {
      onToast('匯入失敗，請確認檔案為有效 JSON 題庫檔');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            已儲存平面剛架題庫（本機）
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            完整儲存自訂考題模型、載重、贅力設定、溫差、桿差、支承位移與目前解法，隨時一鍵還原。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>匯入 JSON</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            disabled={records.length === 0}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>匯出 JSON</span>
          </button>
        </div>
      </div>

      {records.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
          尚未儲存任何平面剛架題目。點擊右上角「儲存題目」即可將目前結構加入題庫。
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2.5 font-medium">題目名稱與附加條件</th>
                <th className="px-3 py-2.5 font-medium">規模</th>
                <th className="px-3 py-2.5 font-medium">靜不定度</th>
                <th className="px-3 py-2.5 text-right font-medium">最大彎矩</th>
                <th className="px-3 py-2.5 text-right font-medium">更新時間</th>
                <th className="px-3 py-2.5 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {records.map((rec) => {
                const isActive = rec.id === activeRecordId;
                const mUnit = rec.summary.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
                const paramTags =
                  rec.summary.paramTags ?? getSavedRecordParamTags(rec.model, rec.castiglianoConfig);
                return (
                  <tr
                    key={rec.id}
                    className={isActive ? 'bg-blue-50/50 dark:bg-sky-950/25' : ''}
                  >
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-slate-900 dark:text-white">{rec.name}</div>
                      {rec.notes && (
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {rec.notes}
                        </div>
                      )}
                      {paramTags.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {paramTags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 ring-1 ring-blue-200/80 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800/80"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-slate-300">
                      {rec.summary.nodeCount} 點 · {rec.summary.memberCount} 桿
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-slate-300">
                      r = {rec.summary.indeterminacy}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums">
                      {fmtNum(rec.summary.maxMoment, 2)} {mUnit}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500">
                      {new Date(rec.updatedAt).toLocaleDateString('zh-TW')}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onLoad(rec)}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                          <span>載入</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(rec.id)}
                          aria-label={`刪除 ${rec.name}`}
                          className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
