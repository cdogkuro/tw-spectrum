import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Download,
  HardDrive,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ModuleId } from '../modules/registry';
import {
  ALL_MODULE_IDS,
  MODULE_SHORT_LABELS,
  extractProjectMeta,
  type AnySavedRecord,
  type CloudProjectDoc,
  type LocalRecordsByModule,
} from '../services/cloudProjectSync';

type SyncRowStatus = 'synced' | 'local-only' | 'cloud-only' | 'local-newer' | 'cloud-newer';

interface MergedProjectRow {
  key: string;
  moduleId: ModuleId;
  recordId: string;
  name: string;
  siteLabel: string;
  metricLabel: string;
  localUpdatedAt: number | null;
  cloudUpdatedAt: number | null;
  status: SyncRowStatus;
  localRecord?: AnySavedRecord;
  cloudDoc?: CloudProjectDoc;
}

export interface CloudSyncModalProps {
  open: boolean;
  onClose: () => void;
  userEmail: string | null | undefined;
  isAuthorized: boolean;
  isOnline: boolean;
  autoSyncEnabled: boolean;
  onToggleAutoSync: (enabled: boolean) => void;
  syncBusy: boolean;
  loadingCloud: boolean;
  lastSyncedAt: number | null;
  localByModule: LocalRecordsByModule;
  cloudDocs: CloudProjectDoc[];
  visibleModuleIds: Set<ModuleId>;
  onRefreshCloud: () => Promise<void>;
  onSyncAll: (mode: 'merge' | 'push-all' | 'pull-all') => Promise<void>;
  onUploadSingle: (moduleId: ModuleId, record: AnySavedRecord) => Promise<void>;
  onDownloadSingle: (cloudDoc: CloudProjectDoc) => Promise<void>;
  onDeleteCloudSingle: (cloudDoc: CloudProjectDoc) => Promise<void>;
  onOpenRecord: (moduleId: ModuleId, recordId: string) => void;
  onExportJson: () => void;
  onImportJson: (file: File) => Promise<void>;
}

function formatDateTime(epochMs: number | null): string {
  if (!epochMs) return '—';
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function getStatusBadge(status: SyncRowStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'synced':
      return {
        label: '已同步',
        className:
          'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
      };
    case 'local-only':
      return {
        label: '僅本機',
        className:
          'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      };
    case 'cloud-only':
      return {
        label: '僅雲端',
        className:
          'bg-blue-50 text-blue-700 border-blue-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
      };
    case 'local-newer':
      return {
        label: '本機較新',
        className:
          'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
      };
    case 'cloud-newer':
      return {
        label: '雲端較新',
        className:
          'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
      };
  }
}

export const CloudSyncModal: React.FC<CloudSyncModalProps> = ({
  open,
  onClose,
  userEmail,
  isAuthorized,
  isOnline,
  autoSyncEnabled,
  onToggleAutoSync,
  syncBusy,
  loadingCloud,
  lastSyncedAt,
  localByModule,
  cloudDocs,
  visibleModuleIds,
  onRefreshCloud,
  onSyncAll,
  onUploadSingle,
  onDownloadSingle,
  onDeleteCloudSingle,
  onOpenRecord,
  onExportJson,
  onImportJson,
}) => {
  const [moduleFilter, setModuleFilter] = useState<'all' | ModuleId>('all');
  const [rowBusyKey, setRowBusyKey] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmDeleteKey(null);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const mergedRows = useMemo<MergedProjectRow[]>(() => {
    const map = new Map<string, MergedProjectRow>();

    for (const moduleId of ALL_MODULE_IDS) {
      if (!visibleModuleIds.has(moduleId)) continue;
      for (const rec of localByModule[moduleId] as AnySavedRecord[]) {
        const meta = extractProjectMeta(moduleId, rec);
        const key = `${moduleId}:${rec.id}`;
        map.set(key, {
          key,
          moduleId,
          recordId: rec.id,
          name: meta.name,
          siteLabel: meta.siteLabel,
          metricLabel: meta.metricLabel,
          localUpdatedAt: meta.updatedAt,
          cloudUpdatedAt: null,
          status: 'local-only',
          localRecord: rec,
        });
      }
    }

    for (const docItem of cloudDocs) {
      if (!visibleModuleIds.has(docItem.moduleId)) continue;
      const key = `${docItem.moduleId}:${docItem.recordId}`;
      const existing = map.get(key);
      if (existing && existing.localUpdatedAt !== null) {
        let status: SyncRowStatus = 'synced';
        if (existing.localUpdatedAt > docItem.clientUpdatedAt + 1000) {
          status = 'local-newer';
        } else if (docItem.clientUpdatedAt > existing.localUpdatedAt + 1000) {
          status = 'cloud-newer';
        }
        existing.cloudUpdatedAt = docItem.clientUpdatedAt;
        existing.status = status;
        existing.cloudDoc = docItem;
      } else {
        map.set(key, {
          key,
          moduleId: docItem.moduleId,
          recordId: docItem.recordId,
          name: docItem.name,
          siteLabel: docItem.siteLabel,
          metricLabel: docItem.metricLabel,
          localUpdatedAt: null,
          cloudUpdatedAt: docItem.clientUpdatedAt,
          status: 'cloud-only',
          cloudDoc: docItem,
        });
      }
    }

    return Array.from(map.values()).sort(
      (a, b) =>
        Math.max(b.localUpdatedAt ?? 0, b.cloudUpdatedAt ?? 0) -
        Math.max(a.localUpdatedAt ?? 0, a.cloudUpdatedAt ?? 0)
    );
  }, [localByModule, cloudDocs, visibleModuleIds]);

  const counts = useMemo(() => {
    let localCount = 0;
    let cloudCount = 0;
    let syncedCount = 0;
    let pendingCount = 0;
    for (const row of mergedRows) {
      if (row.localUpdatedAt !== null) localCount += 1;
      if (row.cloudUpdatedAt !== null) cloudCount += 1;
      if (row.status === 'synced') syncedCount += 1;
      else pendingCount += 1;
    }
    return { localCount, cloudCount, syncedCount, pendingCount };
  }, [mergedRows]);

  const filteredRows = useMemo(
    () =>
      moduleFilter === 'all'
        ? mergedRows
        : mergedRows.filter((row) => row.moduleId === moduleFilter),
    [mergedRows, moduleFilter]
  );

  if (!open) return null;

  const canCloud = isAuthorized && isOnline;

  const handleRowUpload = async (row: MergedProjectRow) => {
    if (!row.localRecord || rowBusyKey) return;
    setRowBusyKey(row.key);
    try {
      await onUploadSingle(row.moduleId, row.localRecord);
    } finally {
      setRowBusyKey(null);
    }
  };

  const handleRowDownload = async (row: MergedProjectRow) => {
    if (!row.cloudDoc || rowBusyKey) return;
    setRowBusyKey(row.key);
    try {
      await onDownloadSingle(row.cloudDoc);
    } finally {
      setRowBusyKey(null);
    }
  };

  const handleRowDeleteCloud = async (row: MergedProjectRow) => {
    if (!row.cloudDoc || rowBusyKey) return;
    setRowBusyKey(row.key);
    try {
      await onDeleteCloudSingle(row.cloudDoc);
      setConfirmDeleteKey(null);
    } finally {
      setRowBusyKey(null);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await onImportJson(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cloud-sync-modal-title"
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[8px] border border-slate-200 bg-white shadow-2xl dark:border-[#212c3d] dark:bg-[#0f141c]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-[#212c3d]">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[6px] border border-blue-200 bg-blue-50 text-blue-700 dark:border-[#3b82f6]/40 dark:bg-[#2563eb]/15 dark:text-[#38bdf8]">
              {canCloud ? <Cloud className="h-5 w-5" /> : <CloudOff className="h-5 w-5" />}
            </div>
            <div>
              <h2
                id="cloud-sync-modal-title"
                className="text-base font-bold text-slate-950 dark:text-[#f1f5f9]"
              >
                專案雲端同步與備份中心
              </h2>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-[#8494a7]">
                <span>{userEmail ?? '尚未登入授權帳號'}</span>
                <span aria-hidden="true">·</span>
                <span className={isOnline ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                  {isOnline ? '網路連線正常' : '離線狀態（本機模式）'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">上次同步：{formatDateTime(lastSyncedAt)}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="關閉雲端同步視窗"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Summary KPI Strip & Primary Actions */}
        <div className="space-y-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3.5 dark:border-[#212c3d] dark:bg-[#0b0f15]">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-[6px] border border-slate-200 bg-white px-3 py-2 dark:border-[#212c3d] dark:bg-[#0f141c]">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#8494a7]">
                <HardDrive className="h-3.5 w-3.5" />
                <span>本機案件</span>
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-950 dark:text-[#f1f5f9]">
                {counts.localCount}
              </div>
            </div>
            <div className="rounded-[6px] border border-slate-200 bg-white px-3 py-2 dark:border-[#212c3d] dark:bg-[#0f141c]">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#8494a7]">
                <Cloud className="h-3.5 w-3.5 text-blue-600 dark:text-[#38bdf8]" />
                <span>雲端備份</span>
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-blue-700 dark:text-[#38bdf8]">
                {counts.cloudCount}
              </div>
            </div>
            <div className="rounded-[6px] border border-slate-200 bg-white px-3 py-2 dark:border-[#212c3d] dark:bg-[#0f141c]">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#8494a7]">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>已一致</span>
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                {counts.syncedCount}
              </div>
            </div>
            <div className="rounded-[6px] border border-slate-200 bg-white px-3 py-2 dark:border-[#212c3d] dark:bg-[#0f141c]">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#8494a7]">
                <AlertCircle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                <span>待同步差異</span>
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-amber-700 dark:text-amber-400">
                {counts.pendingCount}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canCloud || syncBusy || loadingCloud}
                onClick={() => void onSyncAll('merge')}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[5px] bg-[#2563eb] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
                <span>{syncBusy ? '同步中…' : '立即雙向同步'}</span>
              </button>

              <button
                type="button"
                disabled={!canCloud || syncBusy || counts.localCount === 0}
                onClick={() => void onSyncAll('push-all')}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[5px] border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6] whitespace-nowrap"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                <span>全部備份至雲端</span>
              </button>

              <button
                type="button"
                disabled={!canCloud || syncBusy || counts.cloudCount === 0}
                onClick={() => void onSyncAll('pull-all')}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[5px] border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6] whitespace-nowrap"
              >
                <CloudDownload className="h-3.5 w-3.5" />
                <span>從雲端還原全部</span>
              </button>

              <button
                type="button"
                disabled={!canCloud || syncBusy || loadingCloud}
                onClick={() => void onRefreshCloud()}
                title="重新讀取雲端清單"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[5px] border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingCloud ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">重整</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onExportJson}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[5px] border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>匯出總備份</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[5px] border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>匯入總備份</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-slate-500 dark:text-[#8494a7]">
            <label className="inline-flex cursor-pointer items-center gap-2 select-none">
              <input
                type="checkbox"
                checked={autoSyncEnabled}
                onChange={(e) => onToggleAutoSync(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-800"
              />
              <span className="font-medium text-slate-700 dark:text-slate-300">
                儲存專案時自動備份至雲端資料庫
              </span>
            </label>
            <span>雲端資料僅限您的 Google 帳號私人存取，本機離線仍可正常使用</span>
          </div>
        </div>

        {/* Module Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 px-5 py-2.5 dark:border-[#212c3d]">
          <button
            type="button"
            onClick={() => setModuleFilter('all')}
            className={`rounded-[4px] border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              moduleFilter === 'all'
                ? 'border-blue-600 bg-blue-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-slate-300'
            }`}
          >
            全部 ({mergedRows.length})
          </button>
          {ALL_MODULE_IDS.filter((id) => visibleModuleIds.has(id)).map((modId) => {
            const modCount = mergedRows.filter((r) => r.moduleId === modId).length;
            return (
              <button
                key={modId}
                type="button"
                onClick={() => setModuleFilter(modId)}
                className={`rounded-[4px] border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  moduleFilter === modId
                    ? 'border-blue-600 bg-blue-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-slate-300'
                }`}
              >
                {MODULE_SHORT_LABELS[modId]} ({modCount})
              </button>
            );
          })}
        </div>

        {/* Merged Table */}
        <div className="min-h-[220px] flex-1 overflow-auto">
          {filteredRows.length === 0 ? (
            <div className="flex h-full min-h-[220px] flex-col items-center justify-center px-6 py-10 text-center">
              <Cloud className="h-8 w-8 text-slate-300 dark:text-slate-600" />
              <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
                目前篩選條件下沒有本機或雲端案件
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-[#8494a7]">
                在任一計算模組儲存案件後，即可在此管理雲端備份、跨裝置還原與 JSON 匯出匯入。
              </p>
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-[#212c3d] dark:bg-[#0b0f15] dark:text-[#8494a7]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">案件名稱 / 模組</th>
                  <th className="hidden px-4 py-2.5 font-medium md:table-cell">關鍵指標</th>
                  <th className="px-4 py-2.5 font-medium">同步狀態</th>
                  <th className="hidden px-4 py-2.5 font-medium sm:table-cell">本機 / 雲端時間</th>
                  <th className="px-4 py-2.5 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#212c3d]">
                {filteredRows.map((row) => {
                  const badge = getStatusBadge(row.status);
                  const isBusy = rowBusyKey === row.key || syncBusy;
                  const confirmingDelete = confirmDeleteKey === row.key;
                  return (
                    <tr
                      key={row.key}
                      className="transition-colors hover:bg-slate-50 dark:hover:bg-[#151c27]/70"
                    >
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900 dark:text-[#f1f5f9]">
                          {row.name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8494a7]">
                          <span>{MODULE_SHORT_LABELS[row.moduleId]}</span>
                          {row.siteLabel && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span>{row.siteLabel}</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="hidden px-4 py-2.5 font-mono font-semibold text-slate-800 md:table-cell dark:text-[#38bdf8]">
                        {row.metricLabel || '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="hidden px-4 py-2.5 font-mono text-[11px] text-slate-500 sm:table-cell dark:text-[#8494a7]">
                        <div>本：{formatDateTime(row.localUpdatedAt)}</div>
                        <div>雲：{formatDateTime(row.cloudUpdatedAt)}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {confirmingDelete ? (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleRowDeleteCloud(row)}
                                className="rounded-[4px] bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-500 disabled:opacity-50"
                              >
                                確認刪除雲端
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteKey(null)}
                                className="rounded-[4px] border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                              >
                                取消
                              </button>
                            </>
                          ) : (
                            <>
                              {row.localRecord && (
                                <button
                                  type="button"
                                  disabled={!canCloud || isBusy}
                                  onClick={() => void handleRowUpload(row)}
                                  title="上傳至雲端資料庫"
                                  className="inline-flex items-center gap-1 rounded-[4px] border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700 disabled:opacity-45 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-slate-200 dark:hover:border-[#3b82f6] dark:hover:text-[#38bdf8]"
                                >
                                  <CloudUpload className="h-3 w-3" />
                                  <span className="hidden lg:inline">備份</span>
                                </button>
                              )}
                              {row.cloudDoc && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleRowDownload(row)}
                                  title="從雲端下載還原至本機"
                                  className="inline-flex items-center gap-1 rounded-[4px] border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700 disabled:opacity-45 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-slate-200 dark:hover:border-[#3b82f6] dark:hover:text-[#38bdf8]"
                                >
                                  <CloudDownload className="h-3 w-3" />
                                  <span className="hidden lg:inline">還原</span>
                                </button>
                              )}
                              {row.localRecord && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onOpenRecord(row.moduleId, row.recordId);
                                  }}
                                  title="進入模組開啟此案件"
                                  className="inline-flex items-center gap-1 rounded-[4px] bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:bg-[#2563eb]/20 dark:text-[#38bdf8] dark:hover:bg-[#2563eb]/30"
                                >
                                  <span>開啟</span>
                                  <ArrowRight className="h-3 w-3" />
                                </button>
                              )}
                              {row.cloudDoc && (
                                <button
                                  type="button"
                                  disabled={!canCloud || isBusy}
                                  onClick={() => setConfirmDeleteKey(row.key)}
                                  title="刪除雲端備份（不影響本機檔案）"
                                  className="inline-flex items-center rounded-[4px] border border-transparent p-1 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:hover:border-red-500/30 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3 text-xs text-slate-500 dark:border-[#212c3d] dark:text-[#8494a7]">
          <span>
            刪除雲端備份不會刪除本機案件；「雙向同步」會以較新修改時間自動合併。
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] rounded-[5px] bg-slate-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-[#2563eb] dark:hover:bg-blue-500"
          >
            關閉
          </button>
        </div>
      </div>
    </div>
  );
};
