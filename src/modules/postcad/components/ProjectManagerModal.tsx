import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CopyPlus,
  Download,
  FolderOpen,
  HardDrive,
  Pencil,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { StructuralModel } from '../types/structural';
import {
  formatProjectTimestamp,
  parseProjectFileContent,
  ProjectSummary,
  SavedProject,
} from '../utils/projectStorage';

interface ProjectManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  projects: ProjectSummary[];
  currentProjectId: string | null;
  currentProjectName: string;
  currentProjectNotes: string;
  hasUnsavedChanges: boolean;
  lastSavedAt: string | null;
  currentModel: StructuralModel | null;
  onSaveCurrent: (name: string, notes: string) => Promise<void>;
  onSaveAsNew: (name: string, notes: string) => Promise<void>;
  onOpenProject: (id: string) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onRenameProject: (id: string, name: string) => Promise<void>;
  onExportCurrentFile: (name: string, notes: string) => void;
  onExportSavedFile: (id: string) => Promise<void>;
  onImportProjectFile: (project: SavedProject) => Promise<void>;
}

const SOURCE_LABELS: Record<StructuralModel['metadata']['source'], string> = {
  accdb: 'ETABS (.accdb)',
  midas: 'Midas Gen',
  bridge: 'ETABS OAPI',
  json: 'JSON 專案',
  csv: 'CSV 匯入',
  demo: '歷史專案',
};

export const ProjectManagerModal: React.FC<ProjectManagerModalProps> = ({
  isOpen,
  onClose,
  projects,
  currentProjectId,
  currentProjectName,
  currentProjectNotes,
  hasUnsavedChanges,
  lastSavedAt,
  currentModel,
  onSaveCurrent,
  onSaveAsNew,
  onOpenProject,
  onDeleteProject,
  onRenameProject,
  onExportCurrentFile,
  onExportSavedFile,
  onImportProjectFile,
}) => {
  const [nameInput, setNameInput] = useState(currentProjectName);
  const [notesInput, setNotesInput] = useState(currentProjectNotes);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setNameInput(currentProjectName);
    setNotesInput(currentProjectNotes);
    setErrorMsg(null);
    setRenamingId(null);
    setConfirmDeleteId(null);
  }, [isOpen, currentProjectName, currentProjectNotes]);

  if (!isOpen) return null;

  const handleSave = async () => {
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setErrorMsg('請輸入工程專案名稱。');
      return;
    }
    setErrorMsg(null);
    setBusyAction('save');
    try {
      await onSaveCurrent(trimmed, notesInput.trim());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '儲存專案失敗。');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveAs = async () => {
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setErrorMsg('請輸入新專案名稱。');
      return;
    }
    setErrorMsg(null);
    setBusyAction('saveAs');
    try {
      await onSaveAsNew(trimmed, notesInput.trim());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '另存新專案失敗。');
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpen = async (id: string) => {
    setErrorMsg(null);
    setBusyAction(`open:${id}`);
    try {
      await onOpenProject(id);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '開啟專案失敗。');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelete = async (project: ProjectSummary) => {
    setErrorMsg(null);
    setBusyAction(`del:${project.id}`);
    try {
      await onDeleteProject(project.id);
      setConfirmDeleteId((prev) => (prev === project.id ? null : prev));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '刪除專案失敗。');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCommitRename = async (id: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenamingId(null);
      return;
    }
    setErrorMsg(null);
    setBusyAction(`rename:${id}`);
    try {
      await onRenameProject(id, trimmed);
      setRenamingId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '重新命名失敗。');
    } finally {
      setBusyAction(null);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setBusyAction('importFile');
    try {
      const text = await file.text();
      const baseName = file.name.replace(/\.fsp\.json$/i, '').replace(/\.json$/i, '');
      const parsed = parseProjectFileContent(text, baseName);
      await onImportProjectFile(parsed);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '載入專案檔失敗。');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="工程專案存檔管理"
    >
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-xl bg-[#0e1524] border border-slate-700/80 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#0b101b]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-100">工程專案存檔管理</h2>
              <p className="text-xs text-slate-400">
                儲存完整 ETABS / Midas Gen 模型與配筋設計參數於本機資料庫，可隨時重新載入
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉專案管理視窗"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-2.5 text-xs text-red-200"
            >
              {errorMsg}
            </div>
          )}

          {/* Current Project Save Card (or .fsp.json import prompt when no model loaded) */}
          {currentModel ? (
            <section className="rounded-lg border border-slate-800 bg-[#111827] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-sky-400">
                    目前工作專案
                  </span>
                  <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-slate-800 text-slate-300 border border-slate-700">
                    {SOURCE_LABELS[currentModel.metadata.source] || '結構模型'}
                  </span>
                  {currentProjectId ? (
                    hasUnsavedChanges ? (
                      <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        有未儲存變更
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        已存檔
                      </span>
                    )
                  ) : (
                    <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-slate-700/60 text-slate-300">
                      尚未存檔
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  {currentModel.stories.length} 層 · {currentModel.frames.length} 構件
                  {lastSavedAt ? ` · 上次存檔 ${formatProjectTimestamp(lastSavedAt)}` : ''}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    專案名稱
                  </label>
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="例如：台北信義辦公大樓 RC 配筋"
                    className="w-full px-3 py-2 text-xs rounded-md bg-[#090d16] border border-slate-700 text-slate-100 focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    工程備註（選填）
                  </label>
                  <input
                    type="text"
                    value={notesInput}
                    onChange={(e) => setNotesInput(e.target.value)}
                    placeholder="例如：Rev.2 地震力檢核版 / f'c=350"
                    className="w-full px-3 py-2 text-xs rounded-md bg-[#090d16] border border-slate-700 text-slate-100 focus:outline-none focus:border-sky-400"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleSave}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-50 transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{currentProjectId ? '儲存專案' : '存檔為工程專案'}</span>
                </button>

                {currentProjectId && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={handleSaveAs}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 border border-slate-700 disabled:opacity-50 transition-colors"
                  >
                    <CopyPlus className="w-3.5 h-3.5" />
                    <span>另存新專案</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    onExportCurrentFile(nameInput.trim() || currentProjectName, notesInput.trim())
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 border border-slate-700 disabled:opacity-50 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>匯出 .fsp.json 檔</span>
                </button>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-slate-800 text-sky-300 hover:bg-slate-700 border border-sky-500/30 disabled:opacity-50 transition-colors ml-auto"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>從電腦開啟 .fsp.json</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.fsp.json"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </div>
            </section>
          ) : (
            <section className="rounded-lg border border-slate-800 bg-[#111827] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-slate-200">尚未載入工作模型</div>
                <p className="text-[11px] text-slate-400">
                  請從下方開啟先前儲存的工程專案，或從電腦載入 .fsp.json 專案檔。
                </p>
              </div>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-slate-800 text-sky-300 hover:bg-slate-700 border border-sky-500/30 disabled:opacity-50 transition-colors shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>從電腦開啟 .fsp.json</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.fsp.json"
                onChange={handleFileChange}
                className="hidden"
              />
            </section>
          )}

          {/* Saved Projects List */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                已存檔的工程專案 ({projects.length})
              </h3>
              <span className="text-[11px] text-slate-500">
                儲存於本機瀏覽器 IndexedDB（支援大型模型）
              </span>
            </div>

            {projects.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-700/80 bg-[#0b101b] p-8 text-center space-y-1.5">
                <p className="text-sm font-medium text-slate-300">目前尚無已存檔的工程專案</p>
                <p className="text-xs text-slate-500">
                  匯入 ETABS (.accdb) 或 Midas Gen 檔案時會自動存檔，您也可點擊上方「存檔為工程專案」手動建立存檔。
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {projects.map((proj) => {
                  const isCurrent = proj.id === currentProjectId;
                  const isRenaming = renamingId === proj.id;
                  return (
                    <div
                      key={proj.id}
                      className={`rounded-lg border px-4 py-3 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                        isCurrent
                          ? 'border-sky-500/50 bg-sky-950/20'
                          : 'border-slate-800 bg-[#111827] hover:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {isRenaming ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleCommitRename(proj.id);
                                  if (e.key === 'Escape') setRenamingId(null);
                                }}
                                autoFocus
                                className="px-2 py-1 text-xs rounded bg-[#090d16] border border-sky-400 text-slate-100 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleCommitRename(proj.id)}
                                className="p-1 rounded bg-sky-500 text-slate-950 hover:bg-sky-400"
                                aria-label="確認重新命名"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-sm font-semibold text-slate-100 truncate">
                              {proj.name}
                            </span>
                          )}

                          {isCurrent && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-500/20 text-sky-300 border border-sky-500/40">
                              目前開啟
                            </span>
                          )}
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-800 text-slate-300">
                            {SOURCE_LABELS[proj.source]}
                          </span>
                          {proj.hasMidasRebar && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/15 text-emerald-300">
                              含 Midas 配筋
                            </span>
                          )}
                        </div>

                        <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span className="font-mono">
                            {proj.storyCount} 層 · {proj.frameCount} 構件 · {proj.loadCaseCount} 組合
                          </span>
                          <span>更新：{formatProjectTimestamp(proj.updatedAt)}</span>
                          {proj.notes && (
                            <span className="text-slate-300 truncate max-w-[260px]">
                              備註：{proj.notes}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {confirmDeleteId === proj.id ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-red-300 hidden sm:inline">
                              確定刪除？
                            </span>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => void handleDelete(proj)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md bg-red-600 text-white hover:bg-red-500 disabled:opacity-50 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{busyAction === `del:${proj.id}` ? '刪除中…' : '確認刪除'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1.5 text-xs font-medium rounded-md bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700 disabled:opacity-50 transition-colors"
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <>
                            {!isCurrent && (
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() => handleOpen(proj.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25 disabled:opacity-50 transition-colors"
                              >
                                <FolderOpen className="w-3.5 h-3.5" />
                                <span>開啟</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => {
                                setConfirmDeleteId(null);
                                setRenamingId(proj.id);
                                setRenameDraft(proj.name);
                              }}
                              title="重新命名"
                              className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-50 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => onExportSavedFile(proj.id)}
                              title="匯出 .fsp.json 備份檔"
                              className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-50 transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => {
                                setRenamingId(null);
                                setConfirmDeleteId(proj.id);
                              }}
                              title="刪除專案"
                              aria-label={`刪除專案 ${proj.name}`}
                              className="p-1.5 rounded-md text-slate-400 hover:text-red-400 hover:bg-red-950/40 disabled:opacity-50 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
