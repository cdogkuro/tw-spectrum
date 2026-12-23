import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Box,
  CircleDot,
  Columns3,
  Compass,
  Eye,
  EyeOff,
  FileEdit,
  History,
  Layers,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Waves,
  Wind,
  Wrench,
  X,
} from 'lucide-react';
import {
  DEFAULT_MODULE_DESCRIPTIONS,
  cloneModuleDescriptions,
  isModuleDescriptionDifferentFromDefault,
  type ModuleDescriptionEntry,
  type ModuleDescriptionsMap,
} from '../config/moduleDescriptions';
import {
  DEFAULT_PUBLISHED_MODULES,
  type PublishedModulesMap,
} from '../config/moduleVisibility';
import {
  DEFAULT_VERSION_INFO_CONTENT,
  type VersionHistoryEntry,
  type VersionInfoContent,
} from '../config/version';
import { PLATFORM_MODULES, type ModuleId } from '../modules/registry';
import {
  AUTHOR_MAX_LENGTH,
  CHANGELOG_MAX_ENTRIES,
  MODULE_CAPABILITIES_MAX_ITEMS,
  MODULE_CAPABILITY_MAX_LENGTH,
  MODULE_DESC_MAX_LENGTH,
  MODULE_NAME_MAX_LENGTH,
  MODULE_STANDARD_MAX_LENGTH,
  SEMVER_DESC_MAX_LENGTH,
  SEMVER_TITLE_MAX_LENGTH,
  VERSION_MAX_LENGTH,
} from '../firebase';
import {
  sanitizeModuleDescriptionsPayload,
  sanitizeVersionInfoPayload,
} from '../hooks/useAppDocs';

export type ContentAdminTab = 'modules' | 'descriptions' | 'version';

interface ContentAdminModalProps {
  open: boolean;
  initialTab?: ContentAdminTab;
  versionInfo: VersionInfoContent;
  publishedModules: PublishedModulesMap;
  moduleDescriptions: ModuleDescriptionsMap;
  versionCustomized: boolean;
  moduleVisibilityCustomized: boolean;
  moduleDescriptionsCustomized: boolean;
  onSaveVersionInfo: (draft: VersionInfoContent) => Promise<void>;
  onResetVersionInfo: () => Promise<void>;
  onSaveModuleVisibility: (draft: PublishedModulesMap) => Promise<void>;
  onResetModuleVisibility: () => Promise<void>;
  onSaveModuleDescriptions: (draft: ModuleDescriptionsMap) => Promise<void>;
  onResetModuleDescriptions: () => Promise<void>;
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

export const ContentAdminModal: React.FC<ContentAdminModalProps> = ({
  open,
  initialTab = 'version',
  versionInfo,
  publishedModules,
  moduleDescriptions,
  versionCustomized,
  moduleVisibilityCustomized,
  moduleDescriptionsCustomized,
  onSaveVersionInfo,
  onResetVersionInfo,
  onSaveModuleVisibility,
  onResetModuleVisibility,
  onSaveModuleDescriptions,
  onResetModuleDescriptions,
  onClose,
  onToast,
}) => {
  const [tab, setTab] = useState<ContentAdminTab>(initialTab);
  const [versionDraft, setVersionDraft] = useState<VersionInfoContent>(versionInfo);
  const [modulesDraft, setModulesDraft] = useState<PublishedModulesMap>(publishedModules);
  const [descriptionsDraft, setDescriptionsDraft] = useState<ModuleDescriptionsMap>(() =>
    cloneModuleDescriptions(moduleDescriptions)
  );
  const [selectedDescModuleId, setSelectedDescModuleId] = useState<ModuleId>('seismic');
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState<ContentAdminTab | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setVersionDraft(structuredClone(versionInfo));
    setModulesDraft({ ...publishedModules });
    setDescriptionsDraft(cloneModuleDescriptions(moduleDescriptions));
    setConfirmReset(null);
    setErrorMsg(null);
  }, [open, initialTab, versionInfo, publishedModules, moduleDescriptions]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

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
      steel: published,
      pipe: published,
      postcad: published,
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

  // --- Module descriptions handlers ---
  const activeDescEntry = descriptionsDraft[selectedDescModuleId];
  const activeDescModuleMeta =
    PLATFORM_MODULES.find((m) => m.id === selectedDescModuleId) ?? PLATFORM_MODULES[0];

  const updateModuleDescriptionDraft = (
    moduleId: ModuleId,
    patch: Partial<ModuleDescriptionEntry>
  ) => {
    setDescriptionsDraft((prev) => ({
      ...prev,
      [moduleId]: {
        ...prev[moduleId],
        ...patch,
      },
    }));
    setErrorMsg(null);
  };

  const updateDescCapability = (moduleId: ModuleId, idx: number, value: string) => {
    setDescriptionsDraft((prev) => ({
      ...prev,
      [moduleId]: {
        ...prev[moduleId],
        capabilities: prev[moduleId].capabilities.map((cap, i) => (i === idx ? value : cap)),
      },
    }));
    setErrorMsg(null);
  };

  const addDescCapability = (moduleId: ModuleId) => {
    setDescriptionsDraft((prev) => {
      if (prev[moduleId].capabilities.length >= MODULE_CAPABILITIES_MAX_ITEMS) return prev;
      return {
        ...prev,
        [moduleId]: {
          ...prev[moduleId],
          capabilities: [...prev[moduleId].capabilities, ''],
        },
      };
    });
    setErrorMsg(null);
  };

  const removeDescCapability = (moduleId: ModuleId, idx: number) => {
    setDescriptionsDraft((prev) => {
      if (prev[moduleId].capabilities.length <= 1) return prev;
      return {
        ...prev,
        [moduleId]: {
          ...prev[moduleId],
          capabilities: prev[moduleId].capabilities.filter((_, i) => i !== idx),
        },
      };
    });
    setErrorMsg(null);
  };

  const moveDescCapability = (moduleId: ModuleId, idx: number, delta: -1 | 1) => {
    setDescriptionsDraft((prev) => {
      const list = prev[moduleId].capabilities;
      const target = idx + delta;
      if (target < 0 || target >= list.length) return prev;
      const copy = [...list];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return {
        ...prev,
        [moduleId]: {
          ...prev[moduleId],
          capabilities: copy,
        },
      };
    });
  };

  const resetSingleModuleDescInDraft = (moduleId: ModuleId) => {
    setDescriptionsDraft((prev) => ({
      ...prev,
      [moduleId]: {
        ...DEFAULT_MODULE_DESCRIPTIONS[moduleId],
        capabilities: [...DEFAULT_MODULE_DESCRIPTIONS[moduleId].capabilities],
      },
    }));
    setErrorMsg(null);
  };

  const formatModalSaveError = (err: unknown, fallback: string): string => {
    if (!(err instanceof Error)) return fallback;
    const raw = err.message;
    try {
      const parsed = JSON.parse(raw) as {
        error?: string;
        operationType?: string;
        path?: string;
        authInfo?: { email?: string | null; emailVerified?: boolean | null };
      };
      if (parsed && typeof parsed.error === 'string') {
        const detail = [
          parsed.operationType ? `op=${parsed.operationType}` : '',
          parsed.path ? `path=${parsed.path}` : '',
          parsed.authInfo?.email ? `email=${parsed.authInfo.email}` : '',
          parsed.error,
        ]
          .filter(Boolean)
          .join(' · ');
        if (parsed.error.toLowerCase().includes('permission')) {
          return `Firestore 權限或安全規則驗證未通過（${detail}）`;
        }
        return `${fallback}（${detail}）`;
      }
    } catch {
      // Not a JSON-encoded FirestoreErrorInfo
    }
    return raw || fallback;
  };

  const handleSaveDescriptions = async () => {
    setErrorMsg(null);
    const check = sanitizeModuleDescriptionsPayload(descriptionsDraft);
    if (!check.valid || !check.sanitized) {
      setErrorMsg(check.error || '請檢查各模組說明欄位內容。');
      return;
    }
    setSaving(true);
    try {
      await onSaveModuleDescriptions(check.sanitized);
      setDescriptionsDraft(cloneModuleDescriptions(check.sanitized));
      onToast('已儲存並同步各模組說明');
    } catch (err) {
      setErrorMsg(formatModalSaveError(err, '儲存模組說明失敗，請稍後再試。'));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmResetDescriptions = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      await onResetModuleDescriptions();
      setDescriptionsDraft(cloneModuleDescriptions(DEFAULT_MODULE_DESCRIPTIONS));
      setConfirmReset(null);
      onToast('已還原全部模組說明為系統預設內容');
    } catch (err) {
      setErrorMsg(formatModalSaveError(err, '還原失敗，請稍後再試。'));
    } finally {
      setSaving(false);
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
                管理模組上架／下架、各模組說明文字與版本更新紀錄，儲存後即時同步至所有使用者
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
                setTab('descriptions');
                setErrorMsg(null);
                setConfirmReset(null);
              }}
              className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                tab === 'descriptions'
                  ? 'bg-blue-600 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Pencil className="h-3.5 w-3.5" />
              模組說明編輯
              {moduleDescriptionsCustomized && (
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
                        ) : mod.id === 'fem3d' ? (
                          <Box className="h-5 w-5" />
                        ) : mod.id === 'dynamics' ? (
                          <Waves className="h-5 w-5" />
                        ) : mod.id === 'shearwall' ? (
                          <Columns3 className="h-5 w-5" />
                        ) : mod.id === 'steel' ? (
                          <Wrench className="h-5 w-5" />
                        ) : mod.id === 'pipe' ? (
                          <CircleDot className="h-5 w-5" />
                        ) : mod.id === 'postcad' ? (
                          <Layers className="h-5 w-5" />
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
                          {moduleDescriptions[mod.id].name}
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {moduleDescriptions[mod.id].codeStandard}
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
        ) : tab === 'descriptions' ? (
          <div className="flex flex-1 flex-col overflow-hidden md:flex-row">
            {/* Left sidebar: Module list */}
            <div className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-slate-200 bg-slate-50/70 p-3 md:w-64 md:flex-col md:overflow-y-auto md:border-r md:border-b-0 dark:border-slate-800 dark:bg-slate-950/40">
              {PLATFORM_MODULES.map((mod) => {
                const draftItem = descriptionsDraft[mod.id];
                const savedItem = moduleDescriptions[mod.id];
                const isSelected = selectedDescModuleId === mod.id;
                const isCustom = isModuleDescriptionDifferentFromDefault(mod.id, draftItem);
                const isDirty =
                  draftItem.name !== savedItem.name ||
                  draftItem.codeStandard !== savedItem.codeStandard ||
                  draftItem.description !== savedItem.description ||
                  draftItem.capabilities.join('\n') !== savedItem.capabilities.join('\n');
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => {
                      setSelectedDescModuleId(mod.id);
                      setErrorMsg(null);
                    }}
                    className={`flex shrink-0 items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors md:w-full ${
                      isSelected
                        ? 'border-blue-300 bg-blue-50/90 text-blue-950 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-100'
                        : 'border-transparent bg-white text-slate-700 hover:border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="mt-0.5 font-mono text-xs font-bold text-blue-700 dark:text-sky-400">
                      {mod.code}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold">
                          {mod.shortName}
                        </span>
                        {isDirty && (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600 dark:bg-sky-400" title="有尚未儲存的變更" />
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                        <span>{isCustom ? '自訂內容' : '系統預設'}</span>
                        <span>·</span>
                        <span>{draftItem.capabilities.length} 項功能</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right panel: Active module description editor */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                <div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-blue-700 dark:text-sky-400">
                      模組 {activeDescModuleMeta.code}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      #/{activeDescModuleMeta.id}
                    </span>
                    {isModuleDescriptionDifferentFromDefault(
                      activeDescModuleMeta.id,
                      activeDescEntry
                    ) && (
                      <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-sky-950/60 dark:text-sky-300">
                        已自訂
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    此處設定會即時呈現於主頁模組卡片（您也可直接在主頁各模組卡片點選「編輯說明」修改）
                  </p>
                </div>

                <button
                  type="button"
                  disabled={
                    !isModuleDescriptionDifferentFromDefault(
                      activeDescModuleMeta.id,
                      activeDescEntry
                    )
                  }
                  onClick={() => resetSingleModuleDescInDraft(activeDescModuleMeta.id)}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>重設此模組為預設</span>
                </button>
              </div>

              <div className="space-y-3.5">
                <label className="block space-y-1">
                  <span className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <span>模組名稱</span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {activeDescEntry.name.length}/{MODULE_NAME_MAX_LENGTH}
                    </span>
                  </span>
                  <input
                    type="text"
                    maxLength={MODULE_NAME_MAX_LENGTH}
                    value={activeDescEntry.name}
                    onChange={(e) =>
                      updateModuleDescriptionDraft(activeDescModuleMeta.id, {
                        name: e.target.value,
                      })
                    }
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-950 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <span>規範依據／副標題</span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {activeDescEntry.codeStandard.length}/{MODULE_STANDARD_MAX_LENGTH}
                    </span>
                  </span>
                  <input
                    type="text"
                    maxLength={MODULE_STANDARD_MAX_LENGTH}
                    value={activeDescEntry.codeStandard}
                    onChange={(e) =>
                      updateModuleDescriptionDraft(activeDescModuleMeta.id, {
                        codeStandard: e.target.value,
                      })
                    }
                    className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <span>模組簡介說明</span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {activeDescEntry.description.length}/{MODULE_DESC_MAX_LENGTH}
                    </span>
                  </span>
                  <textarea
                    rows={4}
                    maxLength={MODULE_DESC_MAX_LENGTH}
                    value={activeDescEntry.description}
                    onChange={(e) =>
                      updateModuleDescriptionDraft(activeDescModuleMeta.id, {
                        description: e.target.value,
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white p-3 text-xs leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      核心功能項目清單（{activeDescEntry.capabilities.length}/
                      {MODULE_CAPABILITIES_MAX_ITEMS}）
                    </span>
                    <button
                      type="button"
                      disabled={
                        activeDescEntry.capabilities.length >= MODULE_CAPABILITIES_MAX_ITEMS
                      }
                      onClick={() => addDescCapability(activeDescModuleMeta.id)}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-40 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-950"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      新增功能項目
                    </button>
                  </div>

                  <div className="space-y-2">
                    {activeDescEntry.capabilities.map((cap, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <span className="w-5 shrink-0 font-mono text-xs text-slate-400">
                          {idx + 1}.
                        </span>
                        <input
                          type="text"
                          maxLength={MODULE_CAPABILITY_MAX_LENGTH}
                          value={cap}
                          onChange={(e) =>
                            updateDescCapability(activeDescModuleMeta.id, idx, e.target.value)
                          }
                          placeholder="請輸入模組核心功能說明…"
                          className="min-h-[36px] min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveDescCapability(activeDescModuleMeta.id, idx, -1)}
                          aria-label="上移此項目"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === activeDescEntry.capabilities.length - 1}
                          onClick={() => moveDescCapability(activeDescModuleMeta.id, idx, 1)}
                          aria-label="下移此項目"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={activeDescEntry.capabilities.length <= 1}
                          onClick={() => removeDescCapability(activeDescModuleMeta.id, idx)}
                          aria-label="刪除此項目"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50 disabled:opacity-35 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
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
                      : tab === 'descriptions'
                        ? handleConfirmResetDescriptions()
                        : handleConfirmResetVersion())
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
                {tab === 'modules'
                  ? '還原全部上架'
                  : tab === 'descriptions'
                    ? '還原全部模組說明'
                    : '還原系統預設'}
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
                  : tab === 'descriptions'
                    ? handleSaveDescriptions()
                    : handleSaveVersion())
              }
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <Save className="h-3.5 w-3.5" />
              {saving
                ? '儲存發佈中…'
                : tab === 'modules'
                  ? '儲存並套用上架設定'
                  : tab === 'descriptions'
                    ? '儲存並發佈模組說明'
                    : '儲存並發佈版本說明'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
