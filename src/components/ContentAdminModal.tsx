import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Compass,
  Download,
  Eye,
  EyeOff,
  FileEdit,
  History,
  Layers,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import {
  DEFAULT_PUBLISHED_MODULES,
  type PublishedModulesMap,
} from '../config/moduleVisibility';
import {
  DEFAULT_USER_MANUAL_CONTENT,
  type ManualChapter,
  type UserManualContent,
} from '../config/userManualDefaults';
import {
  DEFAULT_VERSION_INFO_CONTENT,
  type VersionHistoryEntry,
  type VersionInfoContent,
} from '../config/version';
import { PLATFORM_MODULES, type ModuleId } from '../modules/registry';
import {
  AUTHOR_MAX_LENGTH,
  CHANGELOG_MAX_ENTRIES,
  MANUAL_AUDIENCE_MAX_LENGTH,
  MANUAL_CHAPTERS_MAX_COUNT,
  MANUAL_CHAPTER_BODY_MAX_LENGTH,
  MANUAL_CHAPTER_TITLE_MAX_LENGTH,
  MANUAL_CODE_MAX_LENGTH,
  MANUAL_PLATFORMS_MAX_LENGTH,
  MANUAL_QUICK_BODY_MAX_LENGTH,
  MANUAL_QUICK_TITLE_MAX_LENGTH,
  MANUAL_SUBTITLE_MAX_LENGTH,
  MANUAL_SYSTEM_NAME_MAX_LENGTH,
  MANUAL_TITLE_MAX_LENGTH,
  SEMVER_DESC_MAX_LENGTH,
  SEMVER_TITLE_MAX_LENGTH,
  VERSION_MAX_LENGTH,
} from '../firebase';
import {
  sanitizeUserManualPayload,
  sanitizeVersionInfoPayload,
} from '../hooks/useAppDocs';
import { exportUserManualDocx } from '../utils/userManualDocx';

export type ContentAdminTab = 'modules' | 'version' | 'manual';

interface ContentAdminModalProps {
  open: boolean;
  initialTab?: ContentAdminTab;
  versionInfo: VersionInfoContent;
  userManual: UserManualContent;
  publishedModules: PublishedModulesMap;
  versionCustomized: boolean;
  manualCustomized: boolean;
  moduleVisibilityCustomized: boolean;
  onSaveVersionInfo: (draft: VersionInfoContent) => Promise<void>;
  onResetVersionInfo: () => Promise<void>;
  onSaveUserManual: (draft: UserManualContent) => Promise<void>;
  onResetUserManual: () => Promise<void>;
  onSaveModuleVisibility: (draft: PublishedModulesMap) => Promise<void>;
  onResetModuleVisibility: () => Promise<void>;
  onClose: () => void;
  onToast: (message: string) => void;
}

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function bumpSemver(version: string, part: 'minor' | 'patch'): string {
  const match = version.trim().match(/^v(\d+)\.(\d+)\.(\d+)/);
  if (!match) return 'v1.0.1';
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (part === 'minor') {
    return `v${major}.${minor + 1}.0`;
  }
  return `v${major}.${minor}.${patch + 1}`;
}

/** 輕量級章節排版預覽渲染器（與 Word 匯出語法一致） */
const ChapterMarkupPreview: React.FC<{ title: string; body: string }> = ({ title, body }) => {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i += 1;
      continue;
    }

    if (line.startsWith('|') && line.endsWith('|')) {
      const tableRows: string[][] = [];
      while (i < lines.length) {
        const cand = lines[i].trim();
        if (cand.startsWith('|') && cand.endsWith('|')) {
          const cells = cand
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((c) => c.trim());
          const isDivider = cells.every((c) => /^:?-{2,}:?$/.test(c));
          if (!isDivider) tableRows.push(cells);
          i += 1;
        } else {
          break;
        }
      }
      if (tableRows.length >= 2) {
        blocks.push(
          <div key={`tbl-${i}`} className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="bg-blue-50/80 text-slate-800 dark:bg-slate-800 dark:text-slate-100">
                <tr>
                  {tableRows[0].map((h, idx) => (
                    <th key={idx} className="border-b border-slate-200 px-2.5 py-1.5 font-semibold dark:border-slate-700">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {tableRows.slice(1).map((row, rIdx) => (
                  <tr key={rIdx}>
                    {tableRows[0].map((_, cIdx) => (
                      <td
                        key={cIdx}
                        className={`px-2.5 py-1.5 ${
                          cIdx === 0 ? 'font-medium text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {row[cIdx] ?? ''}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      continue;
    }

    if (line.startsWith('### ') || line.startsWith('## ')) {
      blocks.push(
        <h5 key={`h-${i}`} className="pt-2 text-xs font-bold text-blue-700 dark:text-sky-400">
          {line.replace(/^#{2,3}\s+/, '')}
        </h5>
      );
      i += 1;
      continue;
    }

    if (line.startsWith('> ')) {
      const content = line.slice(2).trim();
      const splitIdx = content.indexOf('｜');
      const calloutTitle = splitIdx > 0 ? content.slice(0, splitIdx).trim() : '提示說明';
      const calloutBody = splitIdx > 0 ? content.slice(splitIdx + 1).trim() : content;
      blocks.push(
        <div
          key={`q-${i}`}
          className="rounded-lg border border-slate-200 border-l-4 border-l-blue-600 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:border-l-sky-400 dark:bg-slate-900"
        >
          <div className="text-[11px] font-bold text-slate-900 dark:text-white">{calloutTitle}</div>
          <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">{calloutBody}</div>
        </div>
      );
      i += 1;
      continue;
    }

    if (line.startsWith('- ') || line.startsWith('• ')) {
      blocks.push(
        <div key={`b-${i}`} className="flex gap-2 pl-2 text-xs text-slate-700 dark:text-slate-300">
          <span className="font-bold text-blue-600 dark:text-sky-400">•</span>
          <span>{line.slice(2).trim()}</span>
        </div>
      );
      i += 1;
      continue;
    }

    const stepMatch = line.match(/^(\d+)\.\s+(.*)$/);
    if (stepMatch) {
      blocks.push(
        <div key={`s-${i}`} className="flex gap-2 pl-1 text-xs text-slate-700 dark:text-slate-300">
          <span className="shrink-0 font-mono font-bold text-blue-600 dark:text-sky-400">
            步驟 {stepMatch[1]}
          </span>
          <span>{stepMatch[2]}</span>
        </div>
      );
      i += 1;
      continue;
    }

    blocks.push(
      <p key={`p-${i}`} className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
        {line}
      </p>
    );
    i += 1;
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/60">
      <h4 className="border-b-2 border-blue-600 pb-1.5 text-sm font-bold text-slate-950 dark:border-sky-400 dark:text-white">
        {title || '（未命名章節）'}
      </h4>
      {blocks.length > 0 ? (
        blocks
      ) : (
        <p className="text-xs italic text-slate-400">尚無章節內文。</p>
      )}
    </div>
  );
};

export const ContentAdminModal: React.FC<ContentAdminModalProps> = ({
  open,
  initialTab = 'version',
  versionInfo,
  userManual,
  publishedModules,
  versionCustomized,
  manualCustomized,
  moduleVisibilityCustomized,
  onSaveVersionInfo,
  onResetVersionInfo,
  onSaveUserManual,
  onResetUserManual,
  onSaveModuleVisibility,
  onResetModuleVisibility,
  onClose,
  onToast,
}) => {
  const [tab, setTab] = useState<ContentAdminTab>(initialTab);
  const [versionDraft, setVersionDraft] = useState<VersionInfoContent>(versionInfo);
  const [manualDraft, setManualDraft] = useState<UserManualContent>(userManual);
  const [modulesDraft, setModulesDraft] = useState<PublishedModulesMap>(publishedModules);
  const [selectedChapterIdx, setSelectedChapterIdx] = useState(0);
  const [manualPreviewMode, setManualPreviewMode] = useState(false);
  const [coverMetaOpen, setCoverMetaOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exportingPreview, setExportingPreview] = useState(false);
  const [confirmReset, setConfirmReset] = useState<ContentAdminTab | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setVersionDraft(structuredClone(versionInfo));
    setManualDraft(structuredClone(userManual));
    setModulesDraft({ ...publishedModules });
    setSelectedChapterIdx(0);
    setManualPreviewMode(false);
    setConfirmReset(null);
    setErrorMsg(null);
  }, [open, initialTab, versionInfo, userManual, publishedModules]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const activeChapter: ManualChapter | undefined =
    manualDraft.chapters[selectedChapterIdx] ?? manualDraft.chapters[0];

  // --- Version handlers ---
  const handleAddRelease = (bump: 'minor' | 'patch') => {
    if (versionDraft.changelog.length >= CHANGELOG_MAX_ENTRIES) {
      setErrorMsg(`版本紀錄最多支援 ${CHANGELOG_MAX_ENTRIES} 筆。`);
      return;
    }
    const nextVer = bumpSemver(versionDraft.currentVersion, bump);
    const today = getTodayIsoDate();
    const newEntry: VersionHistoryEntry = {
      version: nextVer,
      date: today,
      summary: '請輸入此版本更新重點摘要。',
      changes: ['請輸入更新項目（每行一項）'],
    };
    setVersionDraft((prev) => ({
      ...prev,
      currentVersion: nextVer,
      releaseDate: today,
      changelog: [newEntry, ...prev.changelog],
    }));
    setErrorMsg(null);
  };

  const updateChangelogEntry = (
    idx: number,
    patch: Partial<VersionHistoryEntry>
  ) => {
    setVersionDraft((prev) => {
      const next = prev.changelog.map((item, i) =>
        i === idx ? { ...item, ...patch } : item
      );
      return {
        ...prev,
        changelog: next,
        ...(idx === 0 && patch.version ? { currentVersion: patch.version } : {}),
        ...(idx === 0 && patch.date ? { releaseDate: patch.date } : {}),
      };
    });
  };

  const moveChangelogEntry = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= versionDraft.changelog.length) return;
    setVersionDraft((prev) => {
      const copy = [...prev.changelog];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return {
        ...prev,
        changelog: copy,
      };
    });
  };

  const deleteChangelogEntry = (idx: number) => {
    if (versionDraft.changelog.length <= 1) {
      setErrorMsg('版本更新紀錄至少須保留一筆。');
      return;
    }
    setVersionDraft((prev) => {
      const next = prev.changelog.filter((_, i) => i !== idx);
      return {
        ...prev,
        changelog: next,
        currentVersion: next[0]?.version ?? prev.currentVersion,
        releaseDate: next[0]?.date ?? prev.releaseDate,
      };
    });
    setErrorMsg(null);
  };

  const handleSaveVersion = async () => {
    setErrorMsg(null);
    const check = sanitizeVersionInfoPayload(versionDraft);
    if (!check.valid) {
      setErrorMsg(check.error || '請檢查版本說明欄位格式。');
      return;
    }
    setSaving(true);
    try {
      await onSaveVersionInfo(versionDraft);
      onToast(`已發佈版本說明（${check.sanitized?.currentVersion}）`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '儲存版本說明失敗，請稍後再試。');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmResetVersion = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      await onResetVersionInfo();
      setVersionDraft(structuredClone(DEFAULT_VERSION_INFO_CONTENT));
      setConfirmReset(null);
      onToast('已還原版本說明為系統預設內容');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '還原失敗，請稍後再試。');
    } finally {
      setSaving(false);
    }
  };

  // --- Manual handlers ---
  const updateChapter = (idx: number, patch: Partial<ManualChapter>) => {
    setManualDraft((prev) => ({
      ...prev,
      chapters: prev.chapters.map((ch, i) => (i === idx ? { ...ch, ...patch } : ch)),
    }));
  };

  const handleAddChapter = () => {
    if (manualDraft.chapters.length >= MANUAL_CHAPTERS_MAX_COUNT) {
      setErrorMsg(`使用說明書最多支援 ${MANUAL_CHAPTERS_MAX_COUNT} 個章節。`);
      return;
    }
    const nextNum = manualDraft.chapters.length + 1;
    const newChapter: ManualChapter = {
      id: `ch_${Date.now().toString(36)}`,
      title: `第 ${nextNum} 章、新增說明章節`,
      body: '請於此輸入章節說明文字。\n\n### 小標題範例\n- 項目名稱：說明內容\n1. 操作步驟：步驟說明\n> 提示標題｜補充注意事項',
    };
    setManualDraft((prev) => ({
      ...prev,
      chapters: [...prev.chapters, newChapter],
    }));
    setSelectedChapterIdx(manualDraft.chapters.length);
    setManualPreviewMode(false);
    setErrorMsg(null);
  };

  const moveChapter = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= manualDraft.chapters.length) return;
    setManualDraft((prev) => {
      const copy = [...prev.chapters];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return { ...prev, chapters: copy };
    });
    setSelectedChapterIdx(target);
  };

  const deleteChapter = (idx: number) => {
    if (manualDraft.chapters.length <= 1) {
      setErrorMsg('使用說明書至少須保留一個章節。');
      return;
    }
    setManualDraft((prev) => ({
      ...prev,
      chapters: prev.chapters.filter((_, i) => i !== idx),
    }));
    setSelectedChapterIdx((prevIdx) => Math.max(0, Math.min(prevIdx, manualDraft.chapters.length - 2)));
    setErrorMsg(null);
  };

  const appendSnippetToChapter = (snippet: string) => {
    if (!activeChapter) return;
    const current = activeChapter.body;
    const sep = current.length > 0 && !current.endsWith('\n') ? '\n' : '';
    updateChapter(selectedChapterIdx, { body: `${current}${sep}${snippet}` });
  };

  const handleSaveManual = async () => {
    setErrorMsg(null);
    const check = sanitizeUserManualPayload(manualDraft);
    if (!check.valid) {
      setErrorMsg(check.error || '請檢查使用說明書欄位格式。');
      return;
    }
    setSaving(true);
    try {
      await onSaveUserManual(manualDraft);
      onToast('已發佈 APP 使用說明書內容');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '儲存使用說明書失敗，請稍後再試。');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmResetManual = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      await onResetUserManual();
      setManualDraft(structuredClone(DEFAULT_USER_MANUAL_CONTENT));
      setSelectedChapterIdx(0);
      setConfirmReset(null);
      onToast('已還原 APP 使用說明書為系統預設內容');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '還原失敗，請稍後再試。');
    } finally {
      setSaving(false);
    }
  };

  // --- Module visibility handlers ---
  const publishedDraftCount = PLATFORM_MODULES.filter((m) => modulesDraft[m.id]).length;

  const toggleModuleDraft = (moduleId: ModuleId) => {
    setModulesDraft((prev) => ({
      ...prev,
      [moduleId]: !prev[moduleId],
    }));
    setErrorMsg(null);
  };

  const setAllModulesDraft = (published: boolean) => {
    setModulesDraft({
      seismic: published,
      wind: published,
      frame: published,
      fem3d: published,
      dynamics: published,
      shearwall: published,
    });
    setErrorMsg(null);
  };

  const handleSaveModules = async () => {
    setErrorMsg(null);
    setSaving(true);
    try {
      await onSaveModuleVisibility(modulesDraft);
      const count = PLATFORM_MODULES.filter((m) => modulesDraft[m.id]).length;
      onToast(`已儲存模組上架設定（目前上架 ${count} / ${PLATFORM_MODULES.length} 個模組）`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '儲存模組上架設定失敗，請稍後再試。');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmResetModules = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      await onResetModuleVisibility();
      setModulesDraft({ ...DEFAULT_PUBLISHED_MODULES });
      setConfirmReset(null);
      onToast('已還原全部模組為上架狀態');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '還原失敗，請稍後再試。');
    } finally {
      setSaving(false);
    }
  };

  const handlePreviewWordExport = async () => {
    setErrorMsg(null);
    const manualCheck = sanitizeUserManualPayload(manualDraft);
    if (!manualCheck.valid || !manualCheck.sanitized) {
      setErrorMsg(manualCheck.error || '請先修正使用說明書格式再匯出。');
      return;
    }
    const verCheck = sanitizeVersionInfoPayload(versionDraft);
    const verToUse = verCheck.valid && verCheck.sanitized ? verCheck.sanitized : versionInfo;
    setExportingPreview(true);
    try {
      await exportUserManualDocx(manualCheck.sanitized, verToUse);
      onToast('已匯出目前編輯草稿之 Word 說明書 (.docx)');
    } catch {
      setErrorMsg('Word 說明書預覽匯出失敗，請重試。');
    } finally {
      setExportingPreview(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="content-admin-modal-title"
    >
      <div
        className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileEdit className="h-5 w-5 shrink-0 text-blue-600 dark:text-sky-400" />
            <div className="min-w-0">
              <h2
                id="content-admin-modal-title"
                className="truncate text-base font-bold text-slate-950 dark:text-white"
              >
                平台管理後台
              </h2>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                管理模組上架／下架、版本更新紀錄與 APP 使用說明書，儲存後即時同步至所有使用者
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉平台管理後台"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-2.5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setTab('modules');
                setErrorMsg(null);
                setConfirmReset(null);
              }}
              className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                tab === 'modules'
                  ? 'bg-blue-600 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              模組上架管理（{publishedDraftCount}/{PLATFORM_MODULES.length}）
              {moduleVisibilityCustomized && (
                <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px]">自訂</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('version');
                setErrorMsg(null);
                setConfirmReset(null);
              }}
              className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                tab === 'version'
                  ? 'bg-blue-600 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              版本說明與更新紀錄
              {versionCustomized && (
                <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px]">自訂</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('manual');
                setErrorMsg(null);
                setConfirmReset(null);
              }}
              className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                tab === 'manual'
                  ? 'bg-blue-600 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              APP 使用說明書（{manualDraft.chapters.length} 章）
              {manualCustomized && (
                <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px]">自訂</span>
              )}
            </button>
          </div>

          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            現行版本：{versionDraft.currentVersion} · {versionDraft.releaseDate}
          </span>
        </div>

        {/* Error Banner */}
        {errorMsg && (
          <div className="border-b border-rose-200 bg-rose-50 px-5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        {/* Main Scrollable Body */}
        {tab === 'modules' ? (
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs dark:border-sky-800/70 dark:bg-sky-950/35">
              <div className="space-y-0.5 text-blue-950 dark:text-sky-100">
                <div className="font-bold">
                  模組上架／下架權限規則（目前草稿已上架 {publishedDraftCount} / {PLATFORM_MODULES.length} 個模組）
                </div>
                <p className="text-[11px] text-blue-800/90 dark:text-sky-300/90">
                  管理員永遠可在主頁檢視與進入所有模組以便開發測試；一般授權使用者僅看得到「已上架」模組，下架模組將從首頁清單、最近紀錄與直接網址路由全面隱藏。
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAllModulesDraft(true)}
                  className="min-h-[32px] rounded-lg border border-emerald-300 bg-white px-2.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                >
                  全部上架
                </button>
                <button
                  type="button"
                  onClick={() => setAllModulesDraft(false)}
                  className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  全部下架
                </button>
              </div>
            </div>

            <div className="space-y-3">
              {PLATFORM_MODULES.map((mod) => {
                const isPublished = modulesDraft[mod.id];
                const changed = isPublished !== publishedModules[mod.id];
                return (
                  <div
                    key={mod.id}
                    className={`flex flex-col gap-4 rounded-xl border p-4 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                      isPublished
                        ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950/50'
                        : 'border-dashed border-amber-300/90 bg-amber-50/35 dark:border-amber-800/70 dark:bg-amber-950/15'
                    }`}
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
                          isPublished
                            ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-400'
                            : 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-400'
                        }`}
                      >
                        {mod.id === 'wind' ? (
                          <Wind className="h-5 w-5" />
                        ) : mod.id === 'frame' ? (
                          <Compass className="h-5 w-5" />
                        ) : (
                          <Activity className="h-5 w-5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-blue-700 dark:text-sky-400">
                            模組 {mod.code}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            #/{mod.id}
                          </span>
                          {changed && (
                            <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-sky-900/60 dark:text-sky-300">
                              尚未儲存變更
                            </span>
                          )}
                        </div>
                        <h3 className="mt-1 text-sm font-bold text-slate-950 dark:text-white">
                          {mod.name}
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {mod.codeStandard}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-4 border-t border-slate-100 pt-3 sm:justify-end sm:border-t-0 sm:pt-0 dark:border-slate-800">
                      <div className="text-right">
                        <div
                          className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                            isPublished
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {isPublished ? (
                            <Eye className="h-3.5 w-3.5" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5" />
                          )}
                          <span>{isPublished ? '已上架' : '已下架'}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {isPublished ? '一般使用者可見' : '僅管理員可見'}
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={isPublished}
                        aria-label={`${mod.shortName} 目前${isPublished ? '已上架，點擊下架' : '已下架，點擊上架'}`}
                        onClick={() => toggleModuleDraft(mod.id)}
                        className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                          isPublished
                            ? 'bg-emerald-600 dark:bg-emerald-500'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                            isPublished ? 'translate-x-5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : tab === 'version' ? (
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {/* Version Metadata Card */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  目前版本設定（會同步顯示於介面標頭、計算書 PDF／Word 與說明書）
                </h3>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleAddRelease('patch')}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-950"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    新增修訂進版 ({bumpSemver(versionDraft.currentVersion, 'patch')})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddRelease('minor')}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    新增功能進版 ({bumpSemver(versionDraft.currentVersion, 'minor')})
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    目前版本號（格式 vX.Y.Z）
                  </span>
                  <input
                    type="text"
                    maxLength={VERSION_MAX_LENGTH}
                    value={versionDraft.currentVersion}
                    onChange={(e) =>
                      setVersionDraft((prev) => ({
                        ...prev,
                        currentVersion: e.target.value,
                      }))
                    }
                    placeholder="例如 v1.1.0"
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    發佈日期（YYYY-MM-DD）
                  </span>
                  <input
                    type="date"
                    value={versionDraft.releaseDate}
                    onChange={(e) =>
                      setVersionDraft((prev) => ({
                        ...prev,
                        releaseDate: e.target.value,
                      }))
                    }
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    作者
                  </span>
                  <input
                    type="text"
                    maxLength={AUTHOR_MAX_LENGTH}
                    value={versionDraft.author}
                    onChange={(e) =>
                      setVersionDraft((prev) => ({
                        ...prev,
                        author: e.target.value,
                      }))
                    }
                    placeholder="例如：黃鴻祥"
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>
              </div>

              <div className="space-y-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    版號規則說明標題
                  </span>
                  <input
                    type="text"
                    maxLength={SEMVER_TITLE_MAX_LENGTH}
                    value={versionDraft.semverTitle}
                    onChange={(e) =>
                      setVersionDraft((prev) => ({ ...prev, semverTitle: e.target.value }))
                    }
                    className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    版號規則說明文字
                  </span>
                  <textarea
                    rows={2}
                    maxLength={SEMVER_DESC_MAX_LENGTH}
                    value={versionDraft.semverDescription}
                    onChange={(e) =>
                      setVersionDraft((prev) => ({
                        ...prev,
                        semverDescription: e.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>
              </div>
            </div>

            {/* Changelog Entries */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  版本更新紀錄清單（共 {versionDraft.changelog.length} 筆，最上方為最新版本）
                </h3>
              </div>

              {versionDraft.changelog.map((entry, idx) => (
                <div
                  key={`${idx}-${entry.version}`}
                  className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-950/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        #{idx + 1}
                      </span>
                      {idx === 0 && (
                        <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white dark:bg-sky-500">
                          最新版本
                        </span>
                      )}
                      <input
                        type="text"
                        maxLength={VERSION_MAX_LENGTH}
                        value={entry.version}
                        onChange={(e) => updateChangelogEntry(idx, { version: e.target.value })}
                        placeholder="v1.0.0"
                        className="min-h-[34px] w-28 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <input
                        type="date"
                        value={entry.date}
                        onChange={(e) => updateChangelogEntry(idx, { date: e.target.value })}
                        className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveChangelogEntry(idx, -1)}
                        aria-label="上移此版本紀錄"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === versionDraft.changelog.length - 1}
                        onClick={() => moveChangelogEntry(idx, 1)}
                        aria-label="下移此版本紀錄"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={versionDraft.changelog.length <= 1}
                        onClick={() => deleteChangelogEntry(idx)}
                        aria-label="刪除此版本紀錄"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50 disabled:opacity-35 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      版本重點摘要
                    </span>
                    <input
                      type="text"
                      maxLength={300}
                      value={entry.summary}
                      onChange={(e) => updateChangelogEntry(idx, { summary: e.target.value })}
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      詳細更新項目（每行一項）
                    </span>
                    <textarea
                      rows={4}
                      value={entry.changes.join('\n')}
                      onChange={(e) =>
                        updateChangelogEntry(idx, {
                          changes: e.target.value.split('\n'),
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                </div>
              ))}
            </div>
          </div>
        ) : (
          /* Manual Editor Tab */
          <div className="flex flex-1 flex-col overflow-hidden">
            {/* Collapsible Cover Metadata Drawer */}
            <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
              <button
                type="button"
                onClick={() => setCoverMetaOpen((prev) => !prev)}
                className="flex w-full items-center justify-between text-left text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                <span>
                  封面標題、規範依據與快速導覽框設定（{manualDraft.docTitle} — {manualDraft.docSubtitle}）
                </span>
                <span className="text-[11px] text-blue-600 dark:text-sky-400">
                  {coverMetaOpen ? '收合設定 ▲' : '展開編輯 ▼'}
                </span>
              </button>

              {coverMetaOpen && (
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 pb-1">
                  <label className="space-y-1">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      封面主標題
                    </span>
                    <input
                      type="text"
                      maxLength={MANUAL_TITLE_MAX_LENGTH}
                      value={manualDraft.docTitle}
                      onChange={(e) =>
                        setManualDraft((prev) => ({ ...prev, docTitle: e.target.value }))
                      }
                      className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      封面副標題
                    </span>
                    <input
                      type="text"
                      maxLength={MANUAL_SUBTITLE_MAX_LENGTH}
                      value={manualDraft.docSubtitle}
                      onChange={(e) =>
                        setManualDraft((prev) => ({ ...prev, docSubtitle: e.target.value }))
                      }
                      className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      系統名稱
                    </span>
                    <input
                      type="text"
                      maxLength={MANUAL_SYSTEM_NAME_MAX_LENGTH}
                      value={manualDraft.systemName}
                      onChange={(e) =>
                        setManualDraft((prev) => ({ ...prev, systemName: e.target.value }))
                      }
                      className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      適用對象
                    </span>
                    <input
                      type="text"
                      maxLength={MANUAL_AUDIENCE_MAX_LENGTH}
                      value={manualDraft.targetAudience}
                      onChange={(e) =>
                        setManualDraft((prev) => ({ ...prev, targetAudience: e.target.value }))
                      }
                      className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      依據規範
                    </span>
                    <input
                      type="text"
                      maxLength={MANUAL_CODE_MAX_LENGTH}
                      value={manualDraft.applicableCode}
                      onChange={(e) =>
                        setManualDraft((prev) => ({ ...prev, applicableCode: e.target.value }))
                      }
                      className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      支援平台
                    </span>
                    <input
                      type="text"
                      maxLength={MANUAL_PLATFORMS_MAX_LENGTH}
                      value={manualDraft.supportedPlatforms}
                      onChange={(e) =>
                        setManualDraft((prev) => ({ ...prev, supportedPlatforms: e.target.value }))
                      }
                      className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      快速導覽框標題（選填）
                    </span>
                    <input
                      type="text"
                      maxLength={MANUAL_QUICK_TITLE_MAX_LENGTH}
                      value={manualDraft.quickGuideTitle}
                      onChange={(e) =>
                        setManualDraft((prev) => ({ ...prev, quickGuideTitle: e.target.value }))
                      }
                      className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      快速導覽框內文（選填）
                    </span>
                    <textarea
                      rows={2}
                      maxLength={MANUAL_QUICK_BODY_MAX_LENGTH}
                      value={manualDraft.quickGuideBody}
                      onChange={(e) =>
                        setManualDraft((prev) => ({ ...prev, quickGuideBody: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs leading-relaxed dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Split Chapter Sidebar + Editor */}
            <div className="grid flex-1 grid-cols-1 overflow-hidden md:grid-cols-[240px_minmax(0,1fr)]">
              {/* Chapter List */}
              <div className="flex flex-col border-b border-slate-200 bg-slate-50/40 md:border-r md:border-b-0 dark:border-slate-800 dark:bg-slate-950/30">
                <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    說明書章節目錄
                  </span>
                  <button
                    type="button"
                    onClick={handleAddChapter}
                    className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500"
                  >
                    <Plus className="h-3 w-3" />
                    新增章節
                  </button>
                </div>
                <div className="flex max-h-36 gap-1.5 overflow-x-auto p-2 md:max-h-none md:flex-1 md:flex-col md:overflow-y-auto">
                  {manualDraft.chapters.map((ch, idx) => {
                    const isActive = idx === selectedChapterIdx;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => setSelectedChapterIdx(idx)}
                        className={`shrink-0 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors md:w-full ${
                          isActive
                            ? 'border-blue-300 bg-blue-50 font-semibold text-blue-900 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200'
                            : 'border-transparent text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/80'
                        }`}
                      >
                        <div className="truncate">{ch.title || `章節 ${idx + 1}`}</div>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                          {ch.body.length.toLocaleString()} 字元
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Active Chapter Editor */}
              {activeChapter && (
                <div className="flex flex-1 flex-col overflow-y-auto p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      type="text"
                      maxLength={MANUAL_CHAPTER_TITLE_MAX_LENGTH}
                      value={activeChapter.title}
                      onChange={(e) =>
                        updateChapter(selectedChapterIdx, { title: e.target.value })
                      }
                      placeholder="輸入章節標題（例如：一、系統簡介與核心功能）"
                      className="min-h-[38px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setManualPreviewMode((prev) => !prev)}
                        className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium ${
                          manualPreviewMode
                            ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {manualPreviewMode ? '返回編輯' : '排版預覽'}
                      </button>
                      <button
                        type="button"
                        disabled={selectedChapterIdx === 0}
                        onClick={() => moveChapter(selectedChapterIdx, -1)}
                        aria-label="上移章節"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={selectedChapterIdx === manualDraft.chapters.length - 1}
                        onClick={() => moveChapter(selectedChapterIdx, 1)}
                        aria-label="下移章節"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={manualDraft.chapters.length <= 1}
                        onClick={() => deleteChapter(selectedChapterIdx)}
                        aria-label="刪除此章節"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50 disabled:opacity-35 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {!manualPreviewMode && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400">快速插入格式：</span>
                      {[
                        { label: '小標題', snippet: '### 小節標題' },
                        { label: '條列項目', snippet: '- 項目名稱：說明內容' },
                        { label: '操作步驟', snippet: '1. 步驟標題：詳細操作說明' },
                        { label: '重點提示框', snippet: '> 提示標題｜補充提醒內容' },
                        {
                          label: '雙欄表格',
                          snippet: '| 項目 | 說明 |\n| --- | --- |\n| 欄位一 | 內容說明 |',
                        },
                      ].map((btn) => (
                        <button
                          key={btn.label}
                          type="button"
                          onClick={() => appendSnippetToChapter(btn.snippet)}
                          className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-sky-600 dark:hover:text-sky-300"
                        >
                          ＋{btn.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {manualPreviewMode ? (
                    <ChapterMarkupPreview
                      title={activeChapter.title}
                      body={activeChapter.body}
                    />
                  ) : (
                    <textarea
                      value={activeChapter.body}
                      maxLength={MANUAL_CHAPTER_BODY_MAX_LENGTH}
                      onChange={(e) =>
                        updateChapter(selectedChapterIdx, { body: e.target.value })
                      }
                      placeholder="輸入章節說明內文..."
                      className="min-h-[300px] flex-1 w-full rounded-xl border border-slate-300 bg-white p-3.5 font-mono text-xs leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Footer Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center gap-2">
            {confirmReset === tab ? (
              <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs dark:border-amber-800 dark:bg-amber-950/50">
                <span className="font-medium text-amber-900 dark:text-amber-200">
                  確定還原為系統預設內容？
                </span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void (tab === 'modules'
                      ? handleConfirmResetModules()
                      : tab === 'version'
                        ? handleConfirmResetVersion()
                        : handleConfirmResetManual())
                  }
                  className="rounded bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  確定還原
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(null)}
                  className="rounded px-2 py-1 text-[11px] text-slate-600 hover:bg-white/60 dark:text-slate-300"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmReset(tab)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {tab === 'modules' ? '還原全部上架' : '還原系統預設'}
              </button>
            )}

            {tab === 'manual' && (
              <button
                type="button"
                disabled={exportingPreview}
                onClick={() => void handlePreviewWordExport()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:bg-sky-950"
              >
                <Download className="h-3.5 w-3.5" />
                {exportingPreview ? '產生 Word 中…' : '匯出草稿 Word (.docx)'}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              關閉
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void (tab === 'modules'
                  ? handleSaveModules()
                  : tab === 'version'
                    ? handleSaveVersion()
                    : handleSaveManual())
              }
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <Save className="h-3.5 w-3.5" />
              {saving
                ? '儲存發佈中…'
                : tab === 'modules'
                  ? '儲存並套用上架設定'
                  : tab === 'version'
                    ? '儲存並發佈版本說明'
                    : '儲存並發佈使用說明書'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
