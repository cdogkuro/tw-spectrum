import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookMarked,
  BookOpen,
  Box,
  CircleDot,
  Cloud,
  CloudOff,
  Columns3,
  Compass,
  Eye,
  EyeOff,
  FileEdit,
  FolderKanban,
  Layers,
  LogOut,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Sun,
  Trash2,
  Waves,
  Wind,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import type { ContentAdminTab } from './ContentAdminModal';
import { PWAInstallButton } from './PWAInstallButton';
import {
  isModuleDescriptionDifferentFromDefault,
  type ModuleDescriptionEntry,
  type ModuleDescriptionsMap,
} from '../config/moduleDescriptions';
import type { PublishedModulesMap } from '../config/moduleVisibility';
import type { VersionInfoContent } from '../config/version';
import {
  MODULE_CAPABILITIES_MAX_ITEMS,
  MODULE_CAPABILITY_MAX_LENGTH,
  MODULE_DESC_MAX_LENGTH,
  MODULE_NAME_MAX_LENGTH,
  MODULE_STANDARD_MAX_LENGTH,
} from '../firebase';
import { sanitizeModuleDescriptionEntry } from '../hooks/useAppDocs';
import { PLATFORM_MODULES, type ModuleId } from '../modules/registry';
import type { SavedSpectrumRecord } from '../modules/seismic/types/spectrum';
import type { SavedWindRecord } from '../modules/wind/types/wind';
import type { SavedFrameRecord } from '../modules/frame/types/frame';
import type { SavedFem3DRecord } from '../modules/fem3d/types/fem3d';
import type { SavedDynamicsRecord } from '../modules/dynamics/types/dynamics';
import type { SavedShearWallRecord } from '../modules/shearwall/types/shearwall';
import type { SavedSteelRecord } from '../modules/steel/types/steel';
import type { SavedPipeRecord } from '../modules/pipe/types/pipe';
import type { SavedPostCadRecord } from '../modules/postcad/storage/postCadAdapter';

export interface PortalHomeProps {
  isDark: boolean;
  onToggleDark: () => void;
  onSelectModule: (moduleId: ModuleId, recordId?: string) => void;
  publishedModules: PublishedModulesMap;
  moduleDescriptions: ModuleDescriptionsMap;
  moduleVisibilityReady: boolean;
  onToggleModulePublished: (moduleId: ModuleId) => Promise<void>;
  onSaveSingleModuleDescription: (
    moduleId: ModuleId,
    entry: ModuleDescriptionEntry
  ) => Promise<void>;
  onResetSingleModuleDescription: (moduleId: ModuleId) => Promise<void>;
  savedSeismicRecords: SavedSpectrumRecord[];
  savedWindRecords: SavedWindRecord[];
  savedFrameRecords: SavedFrameRecord[];
  savedFem3DRecords: SavedFem3DRecord[];
  savedDynamicsRecords: SavedDynamicsRecord[];
  savedShearWallRecords: SavedShearWallRecord[];
  savedSteelRecords: SavedSteelRecord[];
  savedPipeRecords: SavedPipeRecord[];
  savedPostCadRecords: SavedPostCadRecord[];
  onDeleteLocalRecord: (moduleId: ModuleId, recordId: string, recordName: string) => Promise<void>;
  cloudDocsCount: number;
  cloudSyncTimeMap: Map<string, number>;
  cloudSyncBusy: boolean;
  isOnline: boolean;
  onOpenCloudSyncModal: () => void;
  onOpenMaterialLookup: () => void;
  versionInfo: VersionInfoContent;
  onOpenVersionModal: () => void;
  onOpenAllowlistModal: () => void;
  onOpenContentAdmin: (initialTab: ContentAdminTab) => void;
  onExportManual: () => void;
  exportingManual: boolean;
}

function getTimeGreeting(date: Date): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return '早安';
  if (hour >= 12 && hour < 18) return '午安';
  return '晚安';
}

function getAvatarInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '工';
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

export const PortalHome: React.FC<PortalHomeProps> = ({
  isDark,
  onToggleDark,
  onSelectModule,
  publishedModules,
  moduleDescriptions,
  moduleVisibilityReady,
  onToggleModulePublished,
  onSaveSingleModuleDescription,
  onResetSingleModuleDescription,
  savedSeismicRecords,
  savedWindRecords,
  savedFrameRecords,
  savedFem3DRecords,
  savedDynamicsRecords,
  savedShearWallRecords,
  savedSteelRecords,
  savedPipeRecords,
  savedPostCadRecords,
  onDeleteLocalRecord,
  cloudDocsCount,
  cloudSyncTimeMap,
  cloudSyncBusy,
  isOnline,
  onOpenCloudSyncModal,
  onOpenMaterialLookup,
  versionInfo,
  onOpenVersionModal,
  onOpenAllowlistModal,
  onOpenContentAdmin,
  onExportManual,
  exportingManual,
}) => {
  const { user, allowlistEntry, isAdmin, pendingRequestCount, signOut } = useAuth();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [previewAsUser, setPreviewAsUser] = useState(false);
  const [togglingModuleId, setTogglingModuleId] = useState<ModuleId | null>(null);
  const [editingModuleId, setEditingModuleId] = useState<ModuleId | null>(null);
  const [editDraft, setEditDraft] = useState<ModuleDescriptionEntry | null>(null);
  const [savingDescription, setSavingDescription] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmResetSingle, setConfirmResetSingle] = useState(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deletingRecordKey, setDeletingRecordKey] = useState<string | null>(null);

  const effectiveAdminView = isAdmin && !previewAsUser;
  const awaitingUserVisibility = !isAdmin && !moduleVisibilityReady;

  const publishedModuleList = useMemo(
    () =>
      awaitingUserVisibility
        ? []
        : PLATFORM_MODULES.filter((mod) => publishedModules[mod.id]),
    [awaitingUserVisibility, publishedModules]
  );

  const visibleModules = useMemo(
    () => (effectiveAdminView ? PLATFORM_MODULES : publishedModuleList),
    [effectiveAdminView, publishedModuleList]
  );

  const visibleModuleIdSet = useMemo(
    () => new Set<ModuleId>(visibleModules.map((mod) => mod.id)),
    [visibleModules]
  );

  const totalSavedCount =
    (visibleModuleIdSet.has('seismic') ? savedSeismicRecords.length : 0) +
    (visibleModuleIdSet.has('wind') ? savedWindRecords.length : 0) +
    (visibleModuleIdSet.has('frame') ? savedFrameRecords.length : 0) +
    (visibleModuleIdSet.has('fem3d') ? savedFem3DRecords.length : 0) +
    (visibleModuleIdSet.has('dynamics') ? savedDynamicsRecords.length : 0) +
    (visibleModuleIdSet.has('shearwall') ? savedShearWallRecords.length : 0) +
    (visibleModuleIdSet.has('steel') ? savedSteelRecords.length : 0) +
    (visibleModuleIdSet.has('pipe') ? savedPipeRecords.length : 0) +
    (visibleModuleIdSet.has('postcad') ? savedPostCadRecords.length : 0);

  const recentRecords = useMemo(() => {
    const seismicItems = visibleModuleIdSet.has('seismic')
      ? savedSeismicRecords.map((rec) => ({
          id: rec.id,
          moduleId: 'seismic' as ModuleId,
          moduleLabel: '01 · 耐震反應譜',
          name: rec.name,
          siteLabel: `${rec.summary.locationLabel} · ${rec.summary.soilLabel}`,
          metricLabel: `Vd ${rec.summary.Vd.toFixed(2)} tf`,
          updatedAt: rec.updatedAt,
        }))
      : [];
    const windItems = visibleModuleIdSet.has('wind')
      ? savedWindRecords.map((rec) => ({
          id: rec.id,
          moduleId: 'wind' as ModuleId,
          moduleLabel: '02 · 耐風設計風力',
          name: rec.name,
          siteLabel: `${rec.summary.locationLabel} · ${rec.summary.terrainLabel}`,
          metricLabel: `V_D ${rec.summary.baseShearDTf.toFixed(2)} tf`,
          updatedAt: rec.updatedAt,
        }))
      : [];
    const frameItems = visibleModuleIdSet.has('frame')
      ? savedFrameRecords.map((rec) => ({
          id: rec.id,
          moduleId: 'frame' as ModuleId,
          moduleLabel: '03 · 平面結構學解題系統',
          name: rec.name,
          siteLabel: `${rec.summary.nodeCount} 節點 · ${rec.summary.memberCount} 桿件 · r=${rec.summary.indeterminacy}`,
          metricLabel: `Mmax ${rec.summary.maxMoment.toFixed(2)} ${rec.summary.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m'}`,
          updatedAt: rec.updatedAt,
        }))
      : [];
    const fem3dItems = visibleModuleIdSet.has('fem3d')
      ? savedFem3DRecords.map((rec) => ({
          id: rec.id,
          moduleId: 'fem3d' as ModuleId,
          moduleLabel: '04 · 3D 有限元素與反應譜',
          name: rec.name,
          siteLabel: `${rec.summary.locationLabel} · ${rec.summary.nodeCount}N/${rec.summary.elementCount}E`,
          metricLabel: `T1 ${rec.summary.t1Sec.toFixed(3)}s · Vx ${
            rec.summary.unitSystem === 'tf-m'
              ? `${(rec.summary.baseShearXKN / 9.80665).toFixed(1)} tf`
              : `${rec.summary.baseShearXKN.toFixed(1)} kN`
          }`,
          updatedAt: rec.updatedAt,
        }))
      : [];
    const dynamicsItems = visibleModuleIdSet.has('dynamics')
      ? savedDynamicsRecords.map((rec) => ({
          id: rec.id,
          moduleId: 'dynamics' as ModuleId,
          moduleLabel: '05 · 結構動力與反應譜',
          name: rec.name,
          siteLabel: `${rec.summary.locationLabel} · ${rec.summary.storyCount}F 剪力屋架`,
          metricLabel: `T1 ${rec.summary.t1Sec.toFixed(3)}s · CQC ${
            rec.summary.unitSystem === 'tf-m'
              ? `${(rec.summary.vCqcKN / 9.80665).toFixed(1)} tf`
              : `${rec.summary.vCqcKN.toFixed(1)} kN`
          }`,
          updatedAt: rec.updatedAt,
        }))
      : [];
    const shearwallItems = visibleModuleIdSet.has('shearwall')
      ? savedShearWallRecords.map((rec) => ({
          id: rec.id,
          moduleId: 'shearwall' as ModuleId,
          moduleLabel: '06 · 剪力牆與深樑',
          name: rec.name,
          siteLabel: rec.summary.detailLabel,
          metricLabel: rec.summary.metricLabel,
          updatedAt: rec.updatedAt,
        }))
      : [];
    const steelItems = visibleModuleIdSet.has('steel')
      ? savedSteelRecords.map((rec) => ({
          id: rec.id,
          moduleId: 'steel' as ModuleId,
          moduleLabel: '07 · 鋼構造與抗彎接頭',
          name: rec.name,
          siteLabel: `${rec.summary.sectionLabel} · ${rec.summary.designMethod}`,
          metricLabel: `${rec.summary.metricLabel} (${rec.summary.pass ? 'OK' : 'NG'})`,
          updatedAt: rec.updatedAt,
        }))
      : [];
    const pipeItems = visibleModuleIdSet.has('pipe')
      ? savedPipeRecords.map((rec) => ({
          id: rec.id,
          moduleId: 'pipe' as ModuleId,
          moduleLabel: '08 · 埋地鋼管變形檢核',
          name: rec.name,
          siteLabel: `DN${rec.summary.diameterMm}×t${rec.summary.thicknessMm}mm · H1=${rec.summary.coverDepth1M}m / H2=${rec.summary.coverDepth2M}m`,
          metricLabel: `Δx/D ${Math.max(rec.summary.case1DeflectionPct, rec.summary.case2DeflectionPct).toFixed(2)}% (${rec.summary.overallPass ? 'OK' : 'NG'})`,
          updatedAt: rec.updatedAt,
        }))
      : [];
    const postCadItems = visibleModuleIdSet.has('postcad')
      ? savedPostCadRecords.map((rec) => ({
          id: rec.id,
          moduleId: 'postcad' as ModuleId,
          moduleLabel: '09 · 配筋後處理 CAD',
          name: rec.name,
          siteLabel: `${rec.summary.designCode || 'RC'} · ${rec.summary.storyCount}F / ${rec.summary.frameCount} 構件`,
          metricLabel: `${rec.summary.loadCaseCount} 載重組合${rec.summary.hasMidasRebar ? ' · Midas 配筋' : ''}`,
          updatedAt: rec.updatedAt,
        }))
      : [];
    return [
      ...seismicItems,
      ...windItems,
      ...frameItems,
      ...fem3dItems,
      ...dynamicsItems,
      ...shearwallItems,
      ...steelItems,
      ...pipeItems,
      ...postCadItems,
    ]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 8);
  }, [
    savedSeismicRecords,
    savedWindRecords,
    savedFrameRecords,
    savedFem3DRecords,
    savedDynamicsRecords,
    savedShearWallRecords,
    savedSteelRecords,
    savedPipeRecords,
    savedPostCadRecords,
    visibleModuleIdSet,
  ]);

  const handleQuickToggleModule = async (moduleId: ModuleId) => {
    if (!isAdmin || togglingModuleId) return;
    setTogglingModuleId(moduleId);
    try {
      await onToggleModulePublished(moduleId);
    } finally {
      setTogglingModuleId(null);
    }
  };

  const handleStartEditDescription = (moduleId: ModuleId) => {
    const current = moduleDescriptions[moduleId];
    setEditingModuleId(moduleId);
    setEditDraft({
      name: current.name,
      codeStandard: current.codeStandard,
      description: current.description,
      capabilities: [...current.capabilities],
    });
    setEditError(null);
    setConfirmResetSingle(false);
  };

  const handleCancelEditDescription = () => {
    setEditingModuleId(null);
    setEditDraft(null);
    setEditError(null);
    setConfirmResetSingle(false);
  };

  const handleUpdateDraftCapability = (idx: number, value: string) => {
    setEditDraft((prev) => {
      if (!prev) return prev;
      const nextCaps = prev.capabilities.map((cap, i) => (i === idx ? value : cap));
      return { ...prev, capabilities: nextCaps };
    });
    setEditError(null);
  };

  const handleAddDraftCapability = () => {
    setEditDraft((prev) => {
      if (!prev || prev.capabilities.length >= MODULE_CAPABILITIES_MAX_ITEMS) return prev;
      return { ...prev, capabilities: [...prev.capabilities, ''] };
    });
    setEditError(null);
  };

  const handleRemoveDraftCapability = (idx: number) => {
    setEditDraft((prev) => {
      if (!prev || prev.capabilities.length <= 1) return prev;
      return { ...prev, capabilities: prev.capabilities.filter((_, i) => i !== idx) };
    });
    setEditError(null);
  };

  const handleMoveDraftCapability = (idx: number, delta: -1 | 1) => {
    setEditDraft((prev) => {
      if (!prev) return prev;
      const target = idx + delta;
      if (target < 0 || target >= prev.capabilities.length) return prev;
      const copy = [...prev.capabilities];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return { ...prev, capabilities: copy };
    });
  };

  const formatInlineSaveError = (err: unknown, fallback: string): string => {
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

  const handleSaveInlineDescription = async (moduleId: ModuleId, moduleCode: string) => {
    if (!editDraft || savingDescription) return;
    const check = sanitizeModuleDescriptionEntry(editDraft, `模組 ${moduleCode}`);
    if (!check.valid || !check.sanitized) {
      setEditError(check.error || '請檢查模組說明欄位。');
      return;
    }
    setSavingDescription(true);
    setEditError(null);
    try {
      await onSaveSingleModuleDescription(moduleId, check.sanitized);
      setEditingModuleId(null);
      setEditDraft(null);
      setConfirmResetSingle(false);
    } catch (err) {
      setEditError(formatInlineSaveError(err, '儲存模組說明失敗，請稍後再試。'));
    } finally {
      setSavingDescription(false);
    }
  };

  const handleResetInlineDescription = async (moduleId: ModuleId) => {
    if (savingDescription) return;
    setSavingDescription(true);
    setEditError(null);
    try {
      await onResetSingleModuleDescription(moduleId);
      setEditingModuleId(null);
      setEditDraft(null);
      setConfirmResetSingle(false);
    } catch (err) {
      setEditError(formatInlineSaveError(err, '還原模組說明失敗，請稍後再試。'));
    } finally {
      setSavingDescription(false);
    }
  };

  const { greeting, todayLabel } = useMemo(() => {
    const now = new Date();
    return {
      greeting: getTimeGreeting(now),
      todayLabel: now.toLocaleDateString('zh-TW', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        weekday: 'long',
      }),
    };
  }, []);

  const displayName =
    allowlistEntry?.displayName?.trim() ||
    user?.displayName?.trim() ||
    user?.email?.split('@')[0] ||
    '工程師';
  const roleLabel = isAdmin ? '系統管理員' : '授權使用者';
  const showPhoto = Boolean(user?.photoURL) && !avatarFailed;

  const formatDate = (ts: number) =>
    new Date(ts).toLocaleDateString('zh-TW', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#090c10] dark:text-[#f1f5f9]">
      {/* Top Bar Contract: 3 clean single-line zones */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 pt-safe px-safe backdrop-blur-sm dark:border-[#212c3d] dark:bg-[#0f141c]/95">
        <div className="mx-auto flex h-12 max-w-[1440px] items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6">
          {/* Zone 1: Platform Brand Wordmark */}
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/assets/aistudio/Structural_Beam_Analysis_App_Icon_934625fc.png"
              alt="結構工程計算平台圖示"
              className="h-6 w-6 shrink-0 rounded-[4px] object-contain"
            />
            <span className="truncate text-sm font-bold tracking-tight text-slate-950 sm:text-[15px] dark:text-[#f1f5f9] whitespace-nowrap">
              結構工程計算平台
            </span>
            <button
              type="button"
              onClick={onOpenVersionModal}
              title={`目前版本 ${versionInfo.currentVersion}（點擊檢視版本紀錄）`}
              className="shrink-0 rounded-[3px] bg-blue-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:bg-[#38bdf8]/10 dark:text-[#38bdf8] dark:hover:bg-[#38bdf8]/20 whitespace-nowrap"
            >
              {versionInfo.currentVersion}
            </button>
          </div>

          {/* Zone 2: Clean Single-Line Navigation Links */}
          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex dark:text-slate-300">
            <button
              type="button"
              onClick={onOpenMaterialLookup}
              className="inline-flex min-h-[40px] items-center gap-1.5 transition-colors hover:text-slate-950 dark:hover:text-white whitespace-nowrap shrink-0"
              title="快速查詢 CNS 鋼筋、混凝土與型鋼斷面（Alt+M）"
            >
              <BookMarked className="h-3.5 w-3.5 text-blue-600 dark:text-[#38bdf8]" />
              <span>材料速查</span>
            </button>
            <button
              type="button"
              onClick={onOpenCloudSyncModal}
              className="inline-flex min-h-[40px] items-center gap-1.5 transition-colors hover:text-slate-950 dark:hover:text-white whitespace-nowrap shrink-0"
            >
              {cloudSyncBusy ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-blue-600 dark:text-[#38bdf8]" />
              ) : isOnline ? (
                <Cloud className="h-3.5 w-3.5 text-blue-600 dark:text-[#38bdf8]" />
              ) : (
                <CloudOff className="h-3.5 w-3.5 text-amber-500" />
              )}
              <span>雲端同步</span>
              <span className="font-mono text-xs text-slate-400 dark:text-slate-500">
                ({cloudDocsCount})
              </span>
            </button>
            <button
              type="button"
              onClick={onExportManual}
              disabled={exportingManual}
              className="min-h-[40px] transition-colors hover:text-slate-950 disabled:opacity-60 dark:hover:text-white whitespace-nowrap shrink-0"
            >
              {exportingManual ? '產生說明書中…' : '使用說明'}
            </button>
            <button
              type="button"
              onClick={onOpenVersionModal}
              className="min-h-[40px] transition-colors hover:text-slate-950 dark:hover:text-white whitespace-nowrap shrink-0"
            >
              版本紀錄
            </button>
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenContentAdmin('modules')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 transition-colors hover:text-slate-950 dark:hover:text-white whitespace-nowrap shrink-0"
                >
                  <span>模組上架</span>
                  <span className="font-mono text-xs text-slate-400 dark:text-slate-500">
                    ({publishedModuleList.length}/{PLATFORM_MODULES.length})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenContentAdmin('version')}
                  className="min-h-[40px] transition-colors hover:text-slate-950 dark:hover:text-white whitespace-nowrap shrink-0"
                >
                  說明後台
                </button>
                <button
                  type="button"
                  onClick={onOpenAllowlistModal}
                  className="inline-flex min-h-[40px] items-center gap-1.5 transition-colors hover:text-slate-950 dark:hover:text-white whitespace-nowrap shrink-0"
                >
                  <span>白名單管理</span>
                  {pendingRequestCount > 0 && (
                    <span className="font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
                      ({pendingRequestCount})
                    </span>
                  )}
                </button>
              </>
            )}
          </nav>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-[1200px] px-4 py-8 pb-16 sm:px-6 lg:py-10">
        {/* Workspace Utility Row (Theme, PWA Install, Account, Mobile Admin Actions) */}
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-[#212c3d]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-[#8494a7]">
            <span className="font-medium text-slate-800 dark:text-[#f1f5f9]">
              主頁選單
            </span>
            <span aria-hidden="true">·</span>
            <span>共用 Firebase 帳號授權</span>
            {versionInfo.author && (
              <>
                <span aria-hidden="true">·</span>
                <span>作者：{versionInfo.author}</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={isDark ? '切換為淺色模式' : '切換為深色模式'}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[5px] border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6] whitespace-nowrap shrink-0"
            >
              {isDark ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-slate-500" />
              )}
              <span>{isDark ? '淺色' : '深色'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenMaterialLookup}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[5px] border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 md:hidden dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] whitespace-nowrap shrink-0"
            >
              <BookMarked className="h-4 w-4 text-blue-600 dark:text-[#38bdf8]" />
              <span>材料速查</span>
            </button>

            <button
              type="button"
              onClick={onOpenCloudSyncModal}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[5px] border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 md:hidden dark:border-[#3b82f6]/40 dark:bg-[#2563eb]/15 dark:text-[#38bdf8] whitespace-nowrap shrink-0"
            >
              {cloudSyncBusy ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : isOnline ? (
                <Cloud className="h-4 w-4" />
              ) : (
                <CloudOff className="h-4 w-4 text-amber-500" />
              )}
              <span>雲端同步 ({cloudDocsCount})</span>
            </button>

            <button
              type="button"
              onClick={onExportManual}
              disabled={exportingManual}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[5px] border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 md:hidden dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6] whitespace-nowrap shrink-0"
            >
              <BookOpen className="h-4 w-4 text-blue-600 dark:text-[#38bdf8]" />
              <span>使用說明</span>
            </button>

            <PWAInstallButton />

            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenContentAdmin('modules')}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[5px] border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 md:hidden dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] whitespace-nowrap shrink-0"
                >
                  <Layers className="h-4 w-4 text-blue-600 dark:text-[#38bdf8]" />
                  <span>模組上架</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenContentAdmin('version')}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[5px] border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 md:hidden dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] whitespace-nowrap shrink-0"
                >
                  <FileEdit className="h-4 w-4 text-blue-600 dark:text-[#38bdf8]" />
                  <span>說明後台</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenAllowlistModal}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[5px] border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 md:hidden dark:border-[#3b82f6]/40 dark:bg-[#2563eb]/15 dark:text-[#38bdf8] whitespace-nowrap shrink-0"
                >
                  <Shield className="h-4 w-4" />
                  <span>白名單</span>
                </button>
              </>
            )}

            {user?.email && (
              <button
                type="button"
                onClick={() => void signOut()}
                title={`目前登入：${user.email}（點擊登出）`}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[5px] border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300 dark:hover:bg-red-500/25 whitespace-nowrap shrink-0"
              >
                <span className="hidden max-w-[160px] truncate font-mono text-[11px] sm:inline">
                  {user.email}
                </span>
                <LogOut className="h-3.5 w-3.5 shrink-0" />
                <span>登出</span>
              </button>
            )}
          </div>
        </div>

        {/* Personalized Welcome Section */}
        <section
          aria-labelledby="portal-welcome-heading"
          className="mb-10 rounded-[8px] border border-slate-200 bg-white p-6 dark:border-[#212c3d] dark:bg-[#0f141c]"
        >
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              {showPhoto ? (
                <img
                  src={user!.photoURL!}
                  alt={`${displayName} 的頭像`}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="h-12 w-12 shrink-0 rounded-full border border-slate-200 object-cover dark:border-[#212c3d]"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-blue-200 bg-blue-50 font-mono text-sm font-bold text-blue-700 dark:border-[#3b82f6]/40 dark:bg-[#2563eb]/15 dark:text-[#38bdf8]"
                >
                  {getAvatarInitials(displayName)}
                </div>
              )}

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-[#8494a7]">
                  <span>{todayLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-blue-700 dark:text-[#38bdf8]">
                    {roleLabel}
                  </span>
                  {user?.email && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate font-mono text-[11px]">{user.email}</span>
                    </>
                  )}
                </div>

                <h1
                  id="portal-welcome-heading"
                  className="mt-1.5 text-2xl font-bold tracking-tight text-slate-950 text-balance sm:text-3xl dark:text-[#f1f5f9]"
                >
                  {greeting}，{displayName}
                </h1>

                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-[#8494a7]">
                  歡迎回到結構工程計算平台。請從下方選擇要執行的工程計算模組，或直接開啟最近儲存的本機專案接續分析。
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-100 pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6 dark:border-[#212c3d]">
              <div>
                <div className="text-xs text-slate-500 dark:text-[#8494a7]">
                  {effectiveAdminView ? '已上架模組' : '可用模組'}
                </div>
                <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-[#f1f5f9]">
                  {effectiveAdminView
                    ? `${publishedModuleList.length} / ${PLATFORM_MODULES.length}`
                    : visibleModules.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-[#8494a7]">本機專案</div>
                <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-[#38bdf8]">
                  {totalSavedCount}
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenCloudSyncModal}
                className="group text-left transition-opacity hover:opacity-80"
                title="開啟專案雲端同步與備份中心"
              >
                <div className="flex items-center gap-1 text-xs text-slate-500 group-hover:text-blue-600 dark:text-[#8494a7] dark:group-hover:text-[#38bdf8]">
                  <Cloud className="h-3.5 w-3.5" />
                  <span>雲端備份</span>
                </div>
                <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-blue-700 dark:text-emerald-400">
                  {cloudDocsCount}
                </div>
              </button>
            </div>
          </div>
        </section>

        {/* Registered Modules Grid */}
        <section aria-labelledby="modules-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h2
                id="modules-heading"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                {effectiveAdminView ? '計算模組管理與入口' : '已上線計算模組'}
              </h2>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {effectiveAdminView
                  ? `已上架 ${publishedModuleList.length} / 共 ${PLATFORM_MODULES.length} 個模組`
                  : `共 ${visibleModules.length} 個模組`}
              </span>
            </div>

            {isAdmin && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewAsUser((prev) => {
                      const next = !prev;
                      if (next) {
                        handleCancelEditDescription();
                      }
                      return next;
                    });
                  }}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-[5px] border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    previewAsUser
                      ? 'border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-[#3b82f6] dark:bg-[#2563eb]/15 dark:text-[#38bdf8]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6]'
                  }`}
                >
                  {previewAsUser ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  <span>{previewAsUser ? '返回管理員視角' : '預覽一般使用者視角'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenContentAdmin('descriptions')}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[5px] border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6] dark:hover:text-[#38bdf8] whitespace-nowrap"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>編輯模組說明</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenContentAdmin('modules')}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[5px] border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6] dark:hover:text-[#38bdf8] whitespace-nowrap"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>上架下架管理</span>
                </button>
              </div>
            )}
          </div>

          {isAdmin && previewAsUser && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-blue-200 bg-blue-50/70 px-4 py-2.5 text-xs text-blue-900 dark:border-[#3b82f6]/40 dark:bg-[#2563eb]/15 dark:text-[#38bdf8]">
              <span>
                目前正以「一般使用者視角」預覽首頁，僅顯示已上架之 {publishedModuleList.length} 個模組（下架模組與其專案紀錄已隱藏）。
              </span>
              <button
                type="button"
                onClick={() => setPreviewAsUser(false)}
                className="font-semibold underline underline-offset-4 hover:text-blue-700 dark:hover:text-white"
              >
                返回管理員視角
              </button>
            </div>
          )}

          {awaitingUserVisibility ? (
            <div className="flex flex-col items-center justify-center rounded-[8px] border border-slate-200 bg-white px-6 py-12 text-center dark:border-[#212c3d] dark:bg-[#0f141c]">
              <p className="text-xs font-medium text-slate-500 dark:text-[#8494a7]">
                正在載入已上架模組清單…
              </p>
            </div>
          ) : visibleModules.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-[8px] border border-dashed border-slate-300 bg-white px-6 py-12 text-center dark:border-[#212c3d] dark:bg-[#0f141c]">
              <Layers className="h-8 w-8 text-slate-400 dark:text-[#4c5d73]" />
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-[#f1f5f9]">
                目前尚無已上架開放的計算模組
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-[#8494a7]">
                {isAdmin
                  ? '您目前在「一般使用者視角」預覽中，所有模組皆設定為下架。請開啟「上架下架管理」上架至少一個模組。'
                  : '系統模組目前正在開發維護中，待管理員完成上架後將自動顯示於此。'}
              </p>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onOpenContentAdmin('modules')}
                  className="mt-4 inline-flex min-h-[38px] items-center gap-1.5 rounded-[5px] bg-[#2563eb] px-4 text-xs font-semibold text-white hover:bg-blue-500"
                >
                  <Layers className="h-3.5 w-3.5" />
                  前往模組上架管理
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {visibleModules.map((mod) => {
                const isPublished = publishedModules[mod.id];
                const isToggling = togglingModuleId === mod.id;
                const desc = moduleDescriptions[mod.id];
                const isCustomized = isModuleDescriptionDifferentFromDefault(mod.id, desc);
                const isEditing = effectiveAdminView && editingModuleId === mod.id && editDraft !== null;
                const modRecordCount =
                  mod.id === 'seismic'
                    ? savedSeismicRecords.length
                    : mod.id === 'wind'
                      ? savedWindRecords.length
                      : mod.id === 'frame'
                        ? savedFrameRecords.length
                        : mod.id === 'fem3d'
                          ? savedFem3DRecords.length
                          : mod.id === 'dynamics'
                            ? savedDynamicsRecords.length
                            : mod.id === 'shearwall'
                              ? savedShearWallRecords.length
                              : mod.id === 'steel'
                                ? savedSteelRecords.length
                                : mod.id === 'pipe'
                                  ? savedPipeRecords.length
                                  : savedPostCadRecords.length;
                return (
                  <article
                    key={mod.id}
                    className={`flex flex-col justify-between rounded-[8px] border p-6 transition-colors ${
                      isEditing
                        ? 'border-blue-400 bg-white ring-2 ring-blue-500/15 dark:border-[#3b82f6] dark:bg-[#0f141c] dark:ring-[#2563eb]/25'
                        : effectiveAdminView && !isPublished
                          ? 'border-dashed border-amber-300 bg-amber-50/25 hover:border-amber-400 dark:border-amber-500/40 dark:bg-amber-950/15 dark:hover:border-amber-500/70'
                          : 'border-slate-200 bg-white hover:border-blue-300 dark:border-[#212c3d] dark:bg-[#0f141c] dark:hover:border-[#3b82f6]'
                    }`}
                  >
                    <div>
                      {isEditing && editDraft ? (
                        <div className="space-y-3.5">
                          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-mono font-bold text-blue-700 dark:text-sky-400">
                                編輯模組 {mod.code} 說明
                              </span>
                              {isCustomized && (
                                <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-sky-950/60 dark:text-sky-300">
                                  已自訂
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={handleCancelEditDescription}
                              aria-label="取消編輯模組說明"
                              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>

                          {editError && (
                            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
                              {editError}
                            </div>
                          )}

                          <label className="block space-y-1">
                            <span className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                              <span>模組名稱</span>
                              <span className="font-mono text-[10px] text-slate-400">
                                {editDraft.name.length}/{MODULE_NAME_MAX_LENGTH}
                              </span>
                            </span>
                            <input
                              type="text"
                              maxLength={MODULE_NAME_MAX_LENGTH}
                              value={editDraft.name}
                              onChange={(e) => {
                                setEditDraft((prev) =>
                                  prev ? { ...prev, name: e.target.value } : prev
                                );
                                setEditError(null);
                              }}
                              className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-950 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                            />
                          </label>

                          <label className="block space-y-1">
                            <span className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                              <span>規範依據／副標題</span>
                              <span className="font-mono text-[10px] text-slate-400">
                                {editDraft.codeStandard.length}/{MODULE_STANDARD_MAX_LENGTH}
                              </span>
                            </span>
                            <input
                              type="text"
                              maxLength={MODULE_STANDARD_MAX_LENGTH}
                              value={editDraft.codeStandard}
                              onChange={(e) => {
                                setEditDraft((prev) =>
                                  prev ? { ...prev, codeStandard: e.target.value } : prev
                                );
                                setEditError(null);
                              }}
                              className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                          </label>

                          <label className="block space-y-1">
                            <span className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                              <span>模組簡介說明</span>
                              <span className="font-mono text-[10px] text-slate-400">
                                {editDraft.description.length}/{MODULE_DESC_MAX_LENGTH}
                              </span>
                            </span>
                            <textarea
                              rows={3}
                              maxLength={MODULE_DESC_MAX_LENGTH}
                              value={editDraft.description}
                              onChange={(e) => {
                                setEditDraft((prev) =>
                                  prev ? { ...prev, description: e.target.value } : prev
                                );
                                setEditError(null);
                              }}
                              className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                          </label>

                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                                核心功能項目（{editDraft.capabilities.length}/{MODULE_CAPABILITIES_MAX_ITEMS}）
                              </span>
                              <button
                                type="button"
                                disabled={editDraft.capabilities.length >= MODULE_CAPABILITIES_MAX_ITEMS}
                                onClick={handleAddDraftCapability}
                                className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-40 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                              >
                                <Plus className="h-3 w-3" />
                                新增項目
                              </button>
                            </div>

                            <div className="space-y-1.5">
                              {editDraft.capabilities.map((cap, idx) => (
                                <div key={idx} className="flex items-center gap-1.5">
                                  <span className="w-4 shrink-0 font-mono text-[11px] text-slate-400">
                                    {idx + 1}.
                                  </span>
                                  <input
                                    type="text"
                                    maxLength={MODULE_CAPABILITY_MAX_LENGTH}
                                    value={cap}
                                    onChange={(e) =>
                                      handleUpdateDraftCapability(idx, e.target.value)
                                    }
                                    placeholder="輸入功能特色說明…"
                                    className="min-h-[34px] min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                  />
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => handleMoveDraftCapability(idx, -1)}
                                    aria-label="上移功能項目"
                                    className="flex h-8 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
                                  >
                                    <ArrowUp className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === editDraft.capabilities.length - 1}
                                    onClick={() => handleMoveDraftCapability(idx, 1)}
                                    aria-label="下移功能項目"
                                    className="flex h-8 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
                                  >
                                    <ArrowDown className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={editDraft.capabilities.length <= 1}
                                    onClick={() => handleRemoveDraftCapability(idx)}
                                    aria-label="刪除此功能項目"
                                    className="flex h-8 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 text-rose-600 hover:bg-rose-50 disabled:opacity-30 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                            <div>
                              {confirmResetSingle ? (
                                <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] dark:border-amber-800 dark:bg-amber-950/50">
                                  <span className="font-medium text-amber-900 dark:text-amber-200">
                                    確定還原此模組預設？
                                  </span>
                                  <button
                                    type="button"
                                    disabled={savingDescription}
                                    onClick={() => void handleResetInlineDescription(mod.id)}
                                    className="rounded bg-amber-600 px-2 py-0.5 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                                  >
                                    確定
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmResetSingle(false)}
                                    className="rounded px-1.5 py-0.5 text-slate-600 hover:bg-white/60 dark:text-slate-300"
                                  >
                                    取消
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={savingDescription || !isCustomized}
                                  onClick={() => setConfirmResetSingle(true)}
                                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  <span>還原預設</span>
                                </button>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={savingDescription}
                                onClick={handleCancelEditDescription}
                                className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                取消
                              </button>
                              <button
                                type="button"
                                disabled={savingDescription}
                                onClick={() => void handleSaveInlineDescription(mod.id, mod.code)}
                                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                              >
                                <Save className="h-3.5 w-3.5" />
                                <span>{savingDescription ? '儲存中…' : '儲存說明'}</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-[#8494a7]">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-blue-700 dark:text-[#38bdf8]">
                                模組 {mod.code}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{desc.codeStandard}</span>
                            </div>
                            {effectiveAdminView && (
                              <div className="flex items-center gap-1.5">
                                {isCustomized && (
                                  <span className="rounded-[3px] bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-[#38bdf8]/10 dark:text-[#38bdf8]">
                                    已自訂
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleStartEditDescription(mod.id)}
                                  title={`編輯模組 ${mod.code} 說明`}
                                  className="inline-flex items-center gap-1 rounded-[4px] border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6] dark:hover:text-[#38bdf8]"
                                >
                                  <Pencil className="h-3 w-3" />
                                  <span>編輯說明</span>
                                </button>
                                <span
                                  className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-semibold ${
                                    isPublished
                                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                                      : 'bg-amber-100/90 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                                  }`}
                                >
                                  {isPublished ? (
                                    <Eye className="h-3 w-3" />
                                  ) : (
                                    <EyeOff className="h-3 w-3" />
                                  )}
                                  {isPublished ? '已上架' : '已下架（僅管理員可見）'}
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="mt-3 flex items-start gap-3">
                            <div
                              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[6px] border ${
                                effectiveAdminView && !isPublished
                                  ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-400'
                                  : 'border-blue-200 bg-blue-50 text-blue-700 dark:border-[#3b82f6]/35 dark:bg-[#2563eb]/15 dark:text-[#38bdf8]'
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
                            <h3 className="text-lg font-bold tracking-tight text-slate-950 dark:text-[#f1f5f9]">
                              {desc.name}
                            </h3>
                          </div>

                          <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-[#8494a7]">
                            {desc.description}
                          </p>

                          <ul className="mt-4 space-y-1.5 border-t border-slate-100 pt-4 text-xs text-slate-600 dark:border-[#212c3d] dark:text-[#cbd5e1]">
                            {desc.capabilities.map((cap, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <span className="mt-0.5 font-mono text-slate-400 dark:text-[#4c5d73]">
                                  —
                                </span>
                                <span>{cap}</span>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </div>

                    <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-[#212c3d]">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-[#8494a7]">
                        <span
                          className={
                            effectiveAdminView && !isPublished
                              ? 'font-medium text-amber-700 dark:text-amber-400'
                              : ''
                          }
                        >
                          {effectiveAdminView
                            ? isPublished
                              ? '一般使用者可見'
                              : '開發中・已對一般使用者隱藏'
                            : '狀態：已啟用'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          本機已存 {modRecordCount} 筆專案
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {effectiveAdminView && (
                          <button
                            type="button"
                            disabled={isToggling}
                            onClick={() => void handleQuickToggleModule(mod.id)}
                            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-[5px] border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap ${
                              isPublished
                                ? 'border-slate-300 bg-white text-slate-700 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-amber-500/60 dark:hover:text-amber-300'
                                : 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-400 dark:hover:bg-emerald-500/25'
                            }`}
                          >
                            {isPublished ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {isToggling ? '更新中…' : isPublished ? '下架模組' : '上架模組'}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectModule(mod.id)}
                          className="inline-flex min-h-[40px] items-center gap-2 rounded-[5px] bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3b82f6] whitespace-nowrap"
                        >
                          <span>{effectiveAdminView && !isPublished ? '管理員測試進入' : '進入模組'}</span>
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}

              {/* Clean Architectural Guide Panel (Admin-only so unpublished module paths are never exposed to regular users) */}
              {effectiveAdminView && (
                <aside className="flex flex-col justify-between rounded-[8px] border border-dashed border-slate-300 bg-slate-100/50 p-6 lg:col-span-2 dark:border-[#212c3d] dark:bg-[#0f141c]/70">
              <div>
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-[#8494a7]">
                  <span className="font-mono font-semibold text-slate-600 dark:text-[#cbd5e1]">
                    模組擴充架構
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>獨立歸檔與共用權限</span>
                </div>

                <div className="mt-3 flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[6px] border border-slate-200 bg-white text-slate-600 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#8494a7]">
                    <FolderKanban className="h-5 w-5" />
                  </div>
                  <h3 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                    後續模組擴充保留位
                  </h3>
                </div>

                <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  平台已完成模組化拆分，未來新增其他工程計算模組（例如基礎承載力、RC／鋼構斷面檢核等）時，只需建立獨立模組資料夾並於模組註冊表登錄即可上線。
                </p>

                <dl className="mt-4 grid grid-cols-1 gap-x-8 gap-y-2 border-t border-slate-200/80 pt-4 text-xs sm:grid-cols-2 dark:border-slate-800">
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400">共用認證與權限</dt>
                    <dd className="font-mono text-slate-700 dark:text-slate-300">
                      src/auth/ · src/firebase.ts
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400">模組註冊表</dt>
                    <dd className="font-mono text-slate-700 dark:text-slate-300">
                      src/modules/registry.ts
                    </dd>
                  </div>
                  {PLATFORM_MODULES.map((mod) => (
                    <div key={mod.id} className="flex items-baseline justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">
                        第 {mod.code} 模組（{mod.shortName}）
                      </dt>
                      <dd className="font-mono text-slate-700 dark:text-slate-300">
                        {mod.folderPath}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div className="mt-4 border-t border-slate-200/80 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                新模組將自動繼承現有 Firebase 帳號登入、白名單審核、深淺色模式與 PWA 離線安裝能力。
              </div>
                </aside>
              )}
            </div>
          )}
        </section>

        {/* Recent Saved Projects Quick Access */}
        <section aria-labelledby="recent-projects-heading" className="mt-12 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2
                id="recent-projects-heading"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                最近儲存之本機專案
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                點擊任一紀錄可直接進入對應模組並載入該專案參數
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {totalSavedCount > 0 && (
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  顯示最近 {recentRecords.length} / {totalSavedCount} 筆
                </span>
              )}
              <button
                type="button"
                onClick={onOpenCloudSyncModal}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[5px] border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-[#3b82f6]/40 dark:bg-[#2563eb]/15 dark:text-[#38bdf8] dark:hover:bg-[#2563eb]/25 whitespace-nowrap"
              >
                {cloudSyncBusy ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Cloud className="h-3.5 w-3.5" />
                )}
                <span>管理雲端同步與備份</span>
              </button>
            </div>
          </div>

          {recentRecords.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-[8px] border border-slate-200 bg-white px-6 py-5 dark:border-[#212c3d] dark:bg-[#0f141c]">
              <div>
                <p className="text-sm font-medium text-slate-800 dark:text-[#f1f5f9]">
                  目前尚未儲存任何專案紀錄
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-[#8494a7]">
                  進入任一工程計算模組並點擊右上角「儲存專案」後，紀錄將顯示於此處供快速開啟。
                </p>
              </div>
              {visibleModules.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {visibleModules.map((mod) => (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => onSelectModule(mod.id)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[5px] border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6] dark:hover:text-[#38bdf8] whitespace-nowrap"
                    >
                      <span>開啟{mod.shortName}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-[8px] border border-slate-200 bg-white dark:border-[#212c3d] dark:bg-[#0f141c]">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-[#212c3d] dark:bg-[#0b0f15] dark:text-[#8494a7]">
                  <tr>
                    <th className="px-4 py-3 font-medium">專案名稱</th>
                    <th className="px-4 py-3 font-medium">所屬模組</th>
                    <th className="hidden px-4 py-3 font-medium sm:table-cell">工址 / 條件</th>
                    <th className="px-4 py-3 text-right font-medium">關鍵指標</th>
                    <th className="hidden px-4 py-3 text-right font-medium md:table-cell">
                      更新日期
                    </th>
                    <th className="px-4 py-3 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-[#212c3d]">
                  {recentRecords.map((rec) => {
                    const rowKey = `${rec.moduleId}:${rec.id}`;
                    const cloudTime = cloudSyncTimeMap.get(rowKey);
                    const isSynced = cloudTime !== undefined && rec.updatedAt <= cloudTime + 1000;
                    const isOutdated = cloudTime !== undefined && rec.updatedAt > cloudTime + 1000;
                    const isConfirmingDelete = confirmDeleteKey === rowKey;
                    const isDeleting = deletingRecordKey === rowKey;
                    return (
                    <tr
                      key={`${rec.moduleId}-${rec.id}`}
                      className="transition-colors hover:bg-slate-50 dark:hover:bg-[#151c27]"
                    >
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-[#f1f5f9]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span>{rec.name}</span>
                          {isSynced ? (
                            <span
                              title="已備份至雲端資料庫"
                              className="inline-flex items-center gap-1 rounded-[3px] border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                            >
                              <Cloud className="h-2.5 w-2.5" />
                              已備份
                            </span>
                          ) : isOutdated ? (
                            <span
                              title="本機較新，等待同步至雲端"
                              className="inline-flex items-center gap-1 rounded-[3px] border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
                            >
                              待同步
                            </span>
                          ) : (
                            <span
                              title="僅存於本機，點擊「管理雲端同步與備份」可上傳"
                              className="inline-flex items-center rounded-[3px] border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
                            >
                              僅本機
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-[#cbd5e1]">
                        {rec.moduleLabel}
                      </td>
                      <td className="hidden px-4 py-3 text-slate-500 sm:table-cell dark:text-[#8494a7]">
                        {rec.siteLabel}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-[#38bdf8]">
                        {rec.metricLabel}
                      </td>
                      <td className="hidden px-4 py-3 text-right font-mono tabular-nums text-slate-500 md:table-cell dark:text-[#8494a7]">
                        {formatDate(rec.updatedAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {isConfirmingDelete ? (
                            <div className="inline-flex items-center gap-1 rounded-[4px] border border-rose-200 bg-rose-50 px-2 py-1 dark:border-rose-500/35 dark:bg-rose-950/50">
                              <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300 whitespace-nowrap">
                                刪除本機紀錄？
                              </span>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeletingRecordKey(rowKey);
                                  void onDeleteLocalRecord(rec.moduleId, rec.id, rec.name)
                                    .catch(() => {
                                      // Toast is handled by parent
                                    })
                                    .finally(() => {
                                      setDeletingRecordKey((prev) => (prev === rowKey ? null : prev));
                                      setConfirmDeleteKey((prev) => (prev === rowKey ? null : prev));
                                    });
                                }}
                                className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-50 whitespace-nowrap"
                              >
                                {isDeleting ? '刪除中…' : '確認刪除'}
                              </button>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDeleteKey(null);
                                }}
                                className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-600 transition-colors hover:bg-white/70 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => onSelectModule(rec.moduleId, rec.id)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-[4px] px-2.5 py-1 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-50 dark:text-[#38bdf8] dark:hover:bg-[#2563eb]/20 whitespace-nowrap"
                              >
                                <span>開啟</span>
                                <ArrowRight className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                title={`刪除本機專案「${rec.name}」`}
                                aria-label={`刪除本機專案 ${rec.name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDeleteKey(rowKey);
                                }}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-[4px] px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 whitespace-nowrap"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>刪除</span>
                              </button>
                            </>
                          )}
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
      </main>
    </div>
  );
};
