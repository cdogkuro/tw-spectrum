import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookMarked, FileEdit, X } from 'lucide-react';
import { useAuth } from './auth/AuthContext';
import { AllowlistManagerModal } from './components/AllowlistManagerModal';
import { CloudSyncModal } from './components/CloudSyncModal';
import {
  ContentAdminModal,
  type ContentAdminTab,
} from './components/ContentAdminModal';
import { MaterialLookupModal } from './components/MaterialLookupModal';
import { PortalHome } from './components/PortalHome';
import type { MaterialApplyPayload } from './data/engineeringMaterialsCatalog';
import { OfflineIndicator } from './components/PWAInstallButton';
import { useAppDocs } from './hooks/useAppDocs';
import type { ModuleDescriptionEntry } from './config/moduleDescriptions';
import { PLATFORM_MODULES, getModuleById, type ModuleId } from './modules/registry';
import { SeismicModule } from './modules/seismic/SeismicModule';
import type { SavedSpectrumRecord } from './modules/seismic/types/spectrum';
import { WindModule } from './modules/wind/WindModule';
import type { SavedWindRecord } from './modules/wind/types/wind';
import { FrameModule } from './modules/frame/FrameModule';
import type { SavedFrameRecord } from './modules/frame/types/frame';
import { Fem3DModule } from './modules/fem3d/Fem3DModule';
import type { SavedFem3DRecord } from './modules/fem3d/types/fem3d';
import { DynamicsModule } from './modules/dynamics/DynamicsModule';
import type { SavedDynamicsRecord } from './modules/dynamics/types/dynamics';
import { ShearWallModule } from './modules/shearwall/ShearWallModule';
import type { SavedShearWallRecord } from './modules/shearwall/types/shearwall';
import { SteelModule } from './modules/steel/SteelModule';
import type { SavedSteelRecord } from './modules/steel/types/steel';
import { PipeModule } from './modules/pipe/PipeModule';
import type { SavedPipeRecord } from './modules/pipe/types/pipe';
import { PostCadModule } from './modules/postcad/PostCadModule';
import type { SavedPostCadRecord } from './modules/postcad/storage/postCadAdapter';
import { exportUserManualDocx } from './utils/userManualDocx';
import { logSessionLoginOnce, logUsageEvent } from './utils/usageLogger';
import {
  deleteCloudProject,
  deleteLocalProject,
  exportUnifiedBackupFile,
  importUnifiedBackupFile,
  listCloudProjects,
  loadAllLocalRecords,
  loadAutoSyncPreference,
  loadLastSyncTime,
  restoreCloudProjectToLocal,
  saveAutoSyncPreference,
  saveLastSyncTime,
  syncAllProjects,
  upsertCloudProject,
  type AnySavedRecord,
  type CloudProjectDoc,
  type LocalRecordsByModule,
} from './services/cloudProjectSync';

type PlatformRoute = 'home' | ModuleId;

function parseRouteFromHash(): PlatformRoute {
  if (typeof window === 'undefined') return 'home';
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  if (!raw) return 'home';
  const mod = getModuleById(raw);
  return mod ? mod.id : 'home';
}

export default function App() {
  const [route, setRoute] = useState<PlatformRoute>(() => parseRouteFromHash());
  const [pendingSeismicRecordId, setPendingSeismicRecordId] = useState<string | null>(null);
  const [pendingWindRecordId, setPendingWindRecordId] = useState<string | null>(null);
  const [pendingFrameRecordId, setPendingFrameRecordId] = useState<string | null>(null);
  const [pendingFem3DRecordId, setPendingFem3DRecordId] = useState<string | null>(null);
  const [pendingDynamicsRecordId, setPendingDynamicsRecordId] = useState<string | null>(null);
  const [pendingShearWallRecordId, setPendingShearWallRecordId] = useState<string | null>(null);
  const [pendingSteelRecordId, setPendingSteelRecordId] = useState<string | null>(null);
  const [pendingPipeRecordId, setPendingPipeRecordId] = useState<string | null>(null);
  const [pendingPostCadRecordId, setPendingPostCadRecordId] = useState<string | null>(null);
  const [savedSeismicRecords, setSavedSeismicRecords] = useState<SavedSpectrumRecord[]>([]);
  const [savedWindRecords, setSavedWindRecords] = useState<SavedWindRecord[]>([]);
  const [savedFrameRecords, setSavedFrameRecords] = useState<SavedFrameRecord[]>([]);
  const [savedFem3DRecords, setSavedFem3DRecords] = useState<SavedFem3DRecord[]>([]);
  const [savedDynamicsRecords, setSavedDynamicsRecords] = useState<SavedDynamicsRecord[]>([]);
  const [savedShearWallRecords, setSavedShearWallRecords] = useState<SavedShearWallRecord[]>([]);
  const [savedSteelRecords, setSavedSteelRecords] = useState<SavedSteelRecord[]>([]);
  const [savedPipeRecords, setSavedPipeRecords] = useState<SavedPipeRecord[]>([]);
  const [savedPostCadRecords, setSavedPostCadRecords] = useState<SavedPostCadRecord[]>([]);

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('tw_spectrum_theme');
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });

  const { user, isAuthorized, isAdmin } = useAuth();
  const {
    versionInfo,
    userManual,
    publishedModules,
    moduleDescriptions,
    versionCustomized,
    moduleVisibilityCustomized,
    moduleDescriptionsCustomized,
    moduleVisibilityReady,
    saveVersionInfo,
    resetVersionInfo,
    saveModuleVisibility,
    toggleModulePublished,
    resetModuleVisibility,
    saveModuleDescriptions,
    saveSingleModuleDescription,
    resetModuleDescriptions,
    resetSingleModuleDescription,
  } = useAppDocs();

  const [allowlistModalOpen, setAllowlistModalOpen] = useState(false);
  const [contentAdminModalOpen, setContentAdminModalOpen] = useState(false);
  const [contentAdminInitialTab, setContentAdminInitialTab] =
    useState<ContentAdminTab>('version');
  const [versionModalOpen, setVersionModalOpen] = useState(false);
  const [exportingManual, setExportingManual] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [cloudSyncModalOpen, setCloudSyncModalOpen] = useState(false);
  const [materialLookupOpen, setMaterialLookupOpen] = useState(false);
  const [pendingShearWallMaterialPreset, setPendingShearWallMaterialPreset] =
    useState<MaterialApplyPayload | null>(null);
  const [pendingSteelMaterialPreset, setPendingSteelMaterialPreset] =
    useState<MaterialApplyPayload | null>(null);
  const [cloudDocs, setCloudDocs] = useState<CloudProjectDoc[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(() => loadLastSyncTime());
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() => loadAutoSyncPreference());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const cloudProjectIdsRef = useRef<Set<string>>(new Set());
  const prevLocalRecordsRef = useRef<LocalRecordsByModule>({
    seismic: [],
    wind: [],
    frame: [],
    fem3d: [],
    dynamics: [],
    shearwall: [],
    steel: [],
    pipe: [],
    postcad: [],
  });
  const localHydratedRef = useRef(false);

  // Sync browser online/offline state
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Keep cloudProjectIdsRef synchronized with cloudDocs
  useEffect(() => {
    cloudProjectIdsRef.current = new Set(cloudDocs.map((d) => d.projectId));
  }, [cloudDocs]);

  // Sync browser Back/Forward hash navigation
  useEffect(() => {
    const handleHashChange = () => {
      setRoute(parseRouteFromHash());
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const refreshLocalRecords = useCallback(async () => {
    const all = await loadAllLocalRecords();
    prevLocalRecordsRef.current = all;
    localHydratedRef.current = true;
    setSavedSeismicRecords(all.seismic);
    setSavedWindRecords(all.wind);
    setSavedFrameRecords(all.frame);
    setSavedFem3DRecords(all.fem3d);
    setSavedDynamicsRecords(all.dynamics);
    setSavedShearWallRecords(all.shearwall);
    setSavedSteelRecords(all.steel);
    setSavedPipeRecords(all.pipe);
    setSavedPostCadRecords(all.postcad);
    return all;
  }, []);

  // Load saved records for Portal Home quick access
  useEffect(() => {
    void refreshLocalRecords();
  }, [refreshLocalRecords]);

  useEffect(() => {
    if (!versionModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setVersionModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [versionModalOpen]);

  // Global Alt+M shortcut to open Material & Section Quick Lookup
  useEffect(() => {
    const handleShortcut = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        setMaterialLookupOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const themeColorMetas = document.querySelectorAll('meta[name="theme-color"]');
    themeColorMetas.forEach((meta) => {
      meta.setAttribute('content', isDark ? '#090c10' : '#ffffff');
    });
    try {
      localStorage.setItem('tw_spectrum_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  const navigateTo = useCallback((target: PlatformRoute) => {
    setRoute(target);
    const targetHash = target === 'home' ? '#/' : `#/${target}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2800);
  }, []);

  const handleDeleteLocalRecord = useCallback(
    async (moduleId: ModuleId, recordId: string, recordName: string) => {
      try {
        await deleteLocalProject(moduleId, recordId);
        await refreshLocalRecords();
        showToast(`已刪除本機專案「${recordName}」`);
      } catch (err) {
        console.error('[App] Failed to delete local project:', err);
        showToast(`刪除本機專案「${recordName}」失敗，請重試`);
        throw err;
      }
    },
    [refreshLocalRecords, showToast]
  );

  // Log one login event per browser tab session once authorized
  useEffect(() => {
    if (isAuthorized && user?.uid) {
      logSessionLoginOnce(user.uid);
    }
  }, [isAuthorized, user?.uid]);

  const refreshCloudDocs = useCallback(
    async (silent = false) => {
      if (!isAuthorized || !user?.uid) {
        setCloudDocs([]);
        return;
      }
      if (!isOnline) {
        if (!silent) showToast('目前處於離線狀態，無法讀取雲端清單');
        return;
      }
      setLoadingCloud(true);
      try {
        const docs = await listCloudProjects(user.uid);
        setCloudDocs(docs);
        const now = Date.now();
        setLastSyncedAt(now);
        saveLastSyncTime(now);
      } catch {
        if (!silent) showToast('讀取雲端專案清單失敗，請稍後再試');
      } finally {
        setLoadingCloud(false);
      }
    },
    [isAuthorized, user?.uid, isOnline, showToast]
  );

  // Load cloud backup index once per authorized user session
  useEffect(() => {
    if (isAuthorized && user?.uid && isOnline) {
      void refreshCloudDocs(true);
    } else if (!isAuthorized) {
      setCloudDocs([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthorized, user?.uid]);

  const localByModule = useMemo<LocalRecordsByModule>(
    () => ({
      seismic: savedSeismicRecords,
      wind: savedWindRecords,
      frame: savedFrameRecords,
      fem3d: savedFem3DRecords,
      dynamics: savedDynamicsRecords,
      shearwall: savedShearWallRecords,
      steel: savedSteelRecords,
      pipe: savedPipeRecords,
      postcad: savedPostCadRecords,
    }),
    [
      savedSeismicRecords,
      savedWindRecords,
      savedFrameRecords,
      savedFem3DRecords,
      savedDynamicsRecords,
      savedShearWallRecords,
      savedSteelRecords,
      savedPipeRecords,
      savedPostCadRecords,
    ]
  );

  const cloudSyncKeySet = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of cloudDocs) {
      map.set(`${d.moduleId}:${d.recordId}`, d.clientUpdatedAt);
    }
    return map;
  }, [cloudDocs]);

  const visibleModuleIdsForSync = useMemo(() => {
    if (isAdmin) return new Set<ModuleId>(PLATFORM_MODULES.map((m) => m.id));
    return new Set<ModuleId>(
      PLATFORM_MODULES.filter((m) => publishedModules[m.id]).map((m) => m.id)
    );
  }, [isAdmin, publishedModules]);

  const handleToggleAutoSync = useCallback(
    (enabled: boolean) => {
      setAutoSyncEnabled(enabled);
      saveAutoSyncPreference(enabled);
      showToast(enabled ? '已開啟儲存時自動雲端備份' : '已切換為手動雲端同步模式');
    },
    [showToast]
  );

  const handleAutoBackupChangedRecords = useCallback(
    (moduleId: ModuleId, nextRecords: AnySavedRecord[]) => {
      const prevList = prevLocalRecordsRef.current[moduleId] as AnySavedRecord[];
      prevLocalRecordsRef.current = {
        ...prevLocalRecordsRef.current,
        [moduleId]: nextRecords,
      } as LocalRecordsByModule;

      if (!localHydratedRef.current || !isAuthorized || !user?.uid || !autoSyncEnabled || !isOnline) {
        return;
      }

      const prevTimeMap = new Map<string, number>();
      for (const r of prevList) {
        prevTimeMap.set(r.id, typeof r.updatedAt === 'number' ? r.updatedAt : 0);
      }

      const changed = nextRecords.filter((rec) => {
        const prevTime = prevTimeMap.get(rec.id);
        const nextTime = typeof rec.updatedAt === 'number' ? rec.updatedAt : 0;
        return prevTime === undefined || nextTime > prevTime;
      });

      if (changed.length === 0) return;

      void (async () => {
        const uploadedDocs: CloudProjectDoc[] = [];
        for (const rec of changed) {
          try {
            const res = await upsertCloudProject(
              user.uid,
              moduleId,
              rec,
              cloudProjectIdsRef.current
            );
            if (res.doc) uploadedDocs.push(res.doc);
          } catch {
            // Keep local save intact; user can manually retry in CloudSyncModal
          }
        }
        if (uploadedDocs.length > 0) {
          setCloudDocs((prev) => {
            const map = new Map<string, CloudProjectDoc>();
            for (const d of prev) map.set(d.projectId, d);
            for (const d of uploadedDocs) map.set(d.projectId, d);
            return Array.from(map.values()).sort(
              (a, b) => b.clientUpdatedAt - a.clientUpdatedAt
            );
          });
          const now = Date.now();
          setLastSyncedAt(now);
          saveLastSyncTime(now);
        }
      })();
    },
    [isAuthorized, user?.uid, autoSyncEnabled, isOnline]
  );

  const handleSeismicRecordsChanged = useCallback(
    (next: SavedSpectrumRecord[]) => {
      setSavedSeismicRecords(next);
      handleAutoBackupChangedRecords('seismic', next);
    },
    [handleAutoBackupChangedRecords]
  );
  const handleWindRecordsChanged = useCallback(
    (next: SavedWindRecord[]) => {
      setSavedWindRecords(next);
      handleAutoBackupChangedRecords('wind', next);
    },
    [handleAutoBackupChangedRecords]
  );
  const handleFrameRecordsChanged = useCallback(
    (next: SavedFrameRecord[]) => {
      setSavedFrameRecords(next);
      handleAutoBackupChangedRecords('frame', next);
    },
    [handleAutoBackupChangedRecords]
  );
  const handleFem3DRecordsChanged = useCallback(
    (next: SavedFem3DRecord[]) => {
      setSavedFem3DRecords(next);
      handleAutoBackupChangedRecords('fem3d', next);
    },
    [handleAutoBackupChangedRecords]
  );
  const handleDynamicsRecordsChanged = useCallback(
    (next: SavedDynamicsRecord[]) => {
      setSavedDynamicsRecords(next);
      handleAutoBackupChangedRecords('dynamics', next);
    },
    [handleAutoBackupChangedRecords]
  );
  const handleShearWallRecordsChanged = useCallback(
    (next: SavedShearWallRecord[]) => {
      setSavedShearWallRecords(next);
      handleAutoBackupChangedRecords('shearwall', next);
    },
    [handleAutoBackupChangedRecords]
  );
  const handleSteelRecordsChanged = useCallback(
    (next: SavedSteelRecord[]) => {
      setSavedSteelRecords(next);
      handleAutoBackupChangedRecords('steel', next);
    },
    [handleAutoBackupChangedRecords]
  );
  const handlePipeRecordsChanged = useCallback(
    (next: SavedPipeRecord[]) => {
      setSavedPipeRecords(next);
      handleAutoBackupChangedRecords('pipe', next);
    },
    [handleAutoBackupChangedRecords]
  );
  const handlePostCadRecordsChanged = useCallback(
    (next: SavedPostCadRecord[]) => {
      setSavedPostCadRecords(next);
      handleAutoBackupChangedRecords('postcad', next);
    },
    [handleAutoBackupChangedRecords]
  );

  const handleSyncAll = useCallback(
    async (mode: 'merge' | 'push-all' | 'pull-all') => {
      if (!isAuthorized || !user?.uid) {
        showToast('請先登入授權帳號再執行雲端同步');
        return;
      }
      if (!isOnline) {
        showToast('目前處於離線狀態，無法連線雲端資料庫');
        return;
      }
      setSyncBusy(true);
      try {
        const latestCloud = await listCloudProjects(user.uid);
        const latestLocal = await loadAllLocalRecords();
        const { summary, cloudDocs: nextDocs } = await syncAllProjects(
          user.uid,
          latestLocal,
          latestCloud,
          mode
        );
        setCloudDocs(nextDocs);
        await refreshLocalRecords();
        const now = Date.now();
        setLastSyncedAt(now);
        saveLastSyncTime(now);

        if (summary.errors.length > 0 && summary.uploaded === 0 && summary.downloaded === 0) {
          showToast(summary.errors[0]);
        } else {
          const parts: string[] = [];
          if (summary.uploaded > 0) parts.push(`上傳 ${summary.uploaded} 筆`);
          if (summary.downloaded > 0) parts.push(`還原 ${summary.downloaded} 筆`);
          if (summary.skipped > 0) parts.push(`略過 ${summary.skipped} 筆`);
          showToast(parts.length > 0 ? `雲端同步完成（${parts.join('，')}）` : '本機與雲端資料皆已一致');
        }
      } catch {
        showToast('雲端同步失敗，請檢查網路或權限後重試');
      } finally {
        setSyncBusy(false);
      }
    },
    [isAuthorized, user?.uid, isOnline, refreshLocalRecords, showToast]
  );

  const handleUploadSingle = useCallback(
    async (moduleId: ModuleId, record: AnySavedRecord) => {
      if (!isAuthorized || !user?.uid || !isOnline) {
        showToast('目前無法連線雲端資料庫');
        return;
      }
      try {
        const res = await upsertCloudProject(
          user.uid,
          moduleId,
          record,
          cloudProjectIdsRef.current
        );
        if (res.skippedReason) {
          showToast(res.skippedReason);
          return;
        }
        if (res.doc) {
          setCloudDocs((prev) => {
            const map = new Map<string, CloudProjectDoc>();
            for (const d of prev) map.set(d.projectId, d);
            map.set(res.doc!.projectId, res.doc!);
            return Array.from(map.values()).sort(
              (a, b) => b.clientUpdatedAt - a.clientUpdatedAt
            );
          });
          const now = Date.now();
          setLastSyncedAt(now);
          saveLastSyncTime(now);
          showToast(`已備份「${record.name}」至雲端`);
        }
      } catch {
        showToast(`備份「${record.name}」失敗`);
      }
    },
    [isAuthorized, user?.uid, isOnline, showToast]
  );

  const handleDownloadSingle = useCallback(
    async (cloudDoc: CloudProjectDoc) => {
      try {
        await restoreCloudProjectToLocal(cloudDoc);
        await refreshLocalRecords();
        showToast(`已將「${cloudDoc.name}」還原至本機`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : `還原「${cloudDoc.name}」失敗`);
      }
    },
    [refreshLocalRecords, showToast]
  );

  const handleDeleteCloudSingle = useCallback(
    async (cloudDoc: CloudProjectDoc) => {
      if (!isAuthorized || !user?.uid || !isOnline) {
        showToast('目前無法連線雲端資料庫');
        return;
      }
      try {
        await deleteCloudProject(user.uid, cloudDoc.projectId);
        setCloudDocs((prev) => prev.filter((d) => d.projectId !== cloudDoc.projectId));
        showToast(`已刪除「${cloudDoc.name}」的雲端備份`);
      } catch {
        showToast(`刪除雲端備份失敗`);
      }
    },
    [isAuthorized, user?.uid, isOnline, showToast]
  );

  const handleExportBackupJson = useCallback(() => {
    try {
      const count = exportUnifiedBackupFile(localByModule);
      showToast(`已匯出總備份 JSON（共 ${count} 筆案件）`);
    } catch {
      showToast('匯出總備份失敗');
    }
  }, [localByModule, showToast]);

  const handleImportBackupJson = useCallback(
    async (file: File) => {
      try {
        const result = await importUnifiedBackupFile(file);
        await refreshLocalRecords();
        showToast(`已從備份檔匯入 ${result.importedCount} 筆案件至本機`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '匯入備份檔失敗');
      }
    },
    [refreshLocalRecords, showToast]
  );

  const handleSelectModule = useCallback(
    (moduleId: ModuleId, recordId?: string) => {
      if (!isAdmin && !publishedModules[moduleId]) {
        showToast('此模組目前尚未上架開放使用');
        return;
      }
      if (moduleId === 'seismic' && recordId) {
        setPendingSeismicRecordId(recordId);
      } else if (moduleId === 'wind' && recordId) {
        setPendingWindRecordId(recordId);
      } else if (moduleId === 'frame' && recordId) {
        setPendingFrameRecordId(recordId);
      } else if (moduleId === 'fem3d' && recordId) {
        setPendingFem3DRecordId(recordId);
      } else if (moduleId === 'dynamics' && recordId) {
        setPendingDynamicsRecordId(recordId);
      } else if (moduleId === 'shearwall' && recordId) {
        setPendingShearWallRecordId(recordId);
      } else if (moduleId === 'steel' && recordId) {
        setPendingSteelRecordId(recordId);
      } else if (moduleId === 'pipe' && recordId) {
        setPendingPipeRecordId(recordId);
      } else if (moduleId === 'postcad' && recordId) {
        setPendingPostCadRecordId(recordId);
      }
      const modMeta = getModuleById(moduleId);
      void logUsageEvent({
        action: 'open_module',
        moduleId,
        detail: recordId
          ? `開啟${modMeta?.shortName ?? moduleId}（載入專案）`
          : `進入${modMeta?.shortName ?? moduleId}`,
      });
      navigateTo(moduleId);
    },
    [isAdmin, publishedModules, navigateTo, showToast]
  );

  // Route guard: redirect regular users away from unpublished modules (including direct URL hashes)
  useEffect(() => {
    if (route === 'home') return;
    if (isAdmin) return;
    if (!moduleVisibilityReady) return;
    if (!publishedModules[route]) {
      navigateTo('home');
      showToast('此模組目前尚未上架開放使用');
    }
  }, [route, isAdmin, moduleVisibilityReady, publishedModules, navigateTo, showToast]);

  const handleToggleModulePublished = useCallback(
    async (moduleId: ModuleId) => {
      const mod = getModuleById(moduleId);
      const label = mod?.shortName ?? moduleId;
      try {
        const nextPublished = await toggleModulePublished(moduleId);
        showToast(
          nextPublished
            ? `已上架「${label}」（所有授權使用者可見）`
            : `已下架「${label}」（僅管理員可見）`
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : '更新模組上架狀態失敗，請稍後再試'
        );
      }
    },
    [toggleModulePublished, showToast]
  );

  const handleSaveSingleModuleDescription = useCallback(
    async (moduleId: ModuleId, entry: ModuleDescriptionEntry) => {
      const mod = getModuleById(moduleId);
      const label = mod ? `模組 ${mod.code}` : moduleId;
      await saveSingleModuleDescription(moduleId, entry);
      showToast(`已儲存「${label}」說明並同步至所有使用者`);
    },
    [saveSingleModuleDescription, showToast]
  );

  const handleResetSingleModuleDescription = useCallback(
    async (moduleId: ModuleId) => {
      const mod = getModuleById(moduleId);
      const label = mod ? `模組 ${mod.code}` : moduleId;
      await resetSingleModuleDescription(moduleId);
      showToast(`已還原「${label}」為系統預設說明`);
    },
    [resetSingleModuleDescription, showToast]
  );

  const handleBackHome = useCallback(() => {
    navigateTo('home');
  }, [navigateTo]);

  const handleConsumeInitialRecord = useCallback(() => {
    setPendingSeismicRecordId(null);
  }, []);

  const handleConsumeInitialWindRecord = useCallback(() => {
    setPendingWindRecordId(null);
  }, []);

  const handleConsumeInitialFrameRecord = useCallback(() => {
    setPendingFrameRecordId(null);
  }, []);

  const handleConsumeInitialFem3DRecord = useCallback(() => {
    setPendingFem3DRecordId(null);
  }, []);

  const handleConsumeInitialDynamicsRecord = useCallback(() => {
    setPendingDynamicsRecordId(null);
  }, []);

  const handleConsumeInitialShearWallRecord = useCallback(() => {
    setPendingShearWallRecordId(null);
  }, []);

  const handleConsumeInitialSteelRecord = useCallback(() => {
    setPendingSteelRecordId(null);
  }, []);

  const handleConsumeInitialPipeRecord = useCallback(() => {
    setPendingPipeRecordId(null);
  }, []);

  const handleConsumeInitialPostCadRecord = useCallback(() => {
    setPendingPostCadRecordId(null);
  }, []);

  const handleExportUserManual = useCallback(async () => {
    if (exportingManual) return;
    setExportingManual(true);
    try {
      await exportUserManualDocx(userManual, versionInfo);
      void logUsageEvent({
        action: 'export_manual',
        moduleId: route === 'home' ? 'portal' : route,
        detail: `匯出使用說明書 (${versionInfo.currentVersion})`,
      });
      showToast('已匯出使用說明書 Word 檔 (.docx)');
    } catch {
      showToast('使用說明書匯出失敗，請重試');
    } finally {
      setExportingManual(false);
    }
  }, [exportingManual, userManual, versionInfo, route, showToast]);

  const openContentAdmin = useCallback((initialTab: ContentAdminTab) => {
    setContentAdminInitialTab(initialTab);
    setContentAdminModalOpen(true);
  }, []);

  const handleToggleDark = useCallback(() => {
    setIsDark((prev) => !prev);
  }, []);

  const awaitingDeepLinkVisibilityCheck =
    route !== 'home' && !isAdmin && !moduleVisibilityReady;
  const effectiveRoute: PlatformRoute =
    route !== 'home' && !isAdmin && !publishedModules[route] ? 'home' : route;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#090c10] dark:text-[#f1f5f9]">
      {awaitingDeepLinkVisibilityCheck ? (
        <div className="flex min-h-screen items-center justify-center p-6">
          <div className="rounded-md border border-slate-200 bg-white px-6 py-4 text-xs font-medium text-slate-600 shadow-sm dark:border-[#212c3d] dark:bg-[#0f141c] dark:text-[#8494a7]">
            正在確認模組開放狀態…
          </div>
        </div>
      ) : effectiveRoute === 'home' ? (
        <PortalHome
          isDark={isDark}
          onToggleDark={handleToggleDark}
          onSelectModule={handleSelectModule}
          publishedModules={publishedModules}
          moduleDescriptions={moduleDescriptions}
          moduleVisibilityReady={moduleVisibilityReady}
          onToggleModulePublished={handleToggleModulePublished}
          onSaveSingleModuleDescription={handleSaveSingleModuleDescription}
          onResetSingleModuleDescription={handleResetSingleModuleDescription}
          savedSeismicRecords={savedSeismicRecords}
          savedWindRecords={savedWindRecords}
          savedFrameRecords={savedFrameRecords}
          savedFem3DRecords={savedFem3DRecords}
          savedDynamicsRecords={savedDynamicsRecords}
          savedShearWallRecords={savedShearWallRecords}
          savedSteelRecords={savedSteelRecords}
          savedPipeRecords={savedPipeRecords}
          savedPostCadRecords={savedPostCadRecords}
          onDeleteLocalRecord={handleDeleteLocalRecord}
          cloudDocsCount={cloudDocs.filter((d) => visibleModuleIdsForSync.has(d.moduleId)).length}
          cloudSyncTimeMap={cloudSyncKeySet}
          cloudSyncBusy={syncBusy || loadingCloud}
          isOnline={isOnline}
          onOpenCloudSyncModal={() => {
            setCloudSyncModalOpen(true);
            if (isAuthorized && user?.uid && isOnline) {
              void refreshCloudDocs(true);
            }
          }}
          onOpenMaterialLookup={() => setMaterialLookupOpen(true)}
          versionInfo={versionInfo}
          onOpenVersionModal={() => setVersionModalOpen(true)}
          onOpenAllowlistModal={() => setAllowlistModalOpen(true)}
          onOpenContentAdmin={openContentAdmin}
          onExportManual={() => void handleExportUserManual()}
          exportingManual={exportingManual}
        />
      ) : effectiveRoute === 'wind' ? (
        <WindModule
          isDark={isDark}
          onToggleDark={handleToggleDark}
          onBackHome={handleBackHome}
          initialRecordId={pendingWindRecordId}
          onConsumeInitialRecord={handleConsumeInitialWindRecord}
          versionInfo={versionInfo}
          onOpenVersionModal={() => setVersionModalOpen(true)}
          onOpenAllowlistModal={() => setAllowlistModalOpen(true)}
          onOpenContentAdmin={openContentAdmin}
          onExportManual={() => void handleExportUserManual()}
          exportingManual={exportingManual}
          showToast={showToast}
          onRecordsChanged={handleWindRecordsChanged}
        />
      ) : effectiveRoute === 'frame' ? (
        <FrameModule
          isDark={isDark}
          onToggleDark={handleToggleDark}
          onBackHome={handleBackHome}
          initialRecordId={pendingFrameRecordId}
          onConsumeInitialRecord={handleConsumeInitialFrameRecord}
          versionInfo={versionInfo}
          onOpenVersionModal={() => setVersionModalOpen(true)}
          onOpenAllowlistModal={() => setAllowlistModalOpen(true)}
          onOpenContentAdmin={openContentAdmin}
          onExportManual={() => void handleExportUserManual()}
          exportingManual={exportingManual}
          showToast={showToast}
          onRecordsChanged={handleFrameRecordsChanged}
        />
      ) : effectiveRoute === 'fem3d' ? (
        <Fem3DModule
          isDark={isDark}
          onToggleDark={handleToggleDark}
          onBackHome={handleBackHome}
          initialRecordId={pendingFem3DRecordId}
          onConsumeInitialRecord={handleConsumeInitialFem3DRecord}
          versionInfo={versionInfo}
          onOpenVersionModal={() => setVersionModalOpen(true)}
          onOpenAllowlistModal={() => setAllowlistModalOpen(true)}
          onOpenContentAdmin={openContentAdmin}
          onExportManual={() => void handleExportUserManual()}
          exportingManual={exportingManual}
          showToast={showToast}
          onRecordsChanged={handleFem3DRecordsChanged}
        />
      ) : effectiveRoute === 'dynamics' ? (
        <DynamicsModule
          isDark={isDark}
          onToggleDark={handleToggleDark}
          onBackHome={handleBackHome}
          initialRecordId={pendingDynamicsRecordId}
          onConsumeInitialRecord={handleConsumeInitialDynamicsRecord}
          versionInfo={versionInfo}
          onOpenVersionModal={() => setVersionModalOpen(true)}
          onOpenAllowlistModal={() => setAllowlistModalOpen(true)}
          onOpenContentAdmin={openContentAdmin}
          onExportManual={() => void handleExportUserManual()}
          exportingManual={exportingManual}
          showToast={showToast}
          onRecordsChanged={handleDynamicsRecordsChanged}
        />
      ) : effectiveRoute === 'shearwall' ? (
        <ShearWallModule
          isDark={isDark}
          onToggleDark={handleToggleDark}
          onBackHome={handleBackHome}
          initialRecordId={pendingShearWallRecordId}
          onConsumeInitialRecord={handleConsumeInitialShearWallRecord}
          pendingMaterialPreset={pendingShearWallMaterialPreset}
          onConsumeMaterialPreset={() => setPendingShearWallMaterialPreset(null)}
          versionInfo={versionInfo}
          onOpenVersionModal={() => setVersionModalOpen(true)}
          onOpenAllowlistModal={() => setAllowlistModalOpen(true)}
          onOpenContentAdmin={openContentAdmin}
          onExportManual={() => void handleExportUserManual()}
          exportingManual={exportingManual}
          showToast={showToast}
          onRecordsChanged={handleShearWallRecordsChanged}
        />
      ) : effectiveRoute === 'steel' ? (
        <SteelModule
          isDark={isDark}
          onToggleDark={handleToggleDark}
          onBackHome={handleBackHome}
          initialRecordId={pendingSteelRecordId}
          onConsumeInitialRecord={handleConsumeInitialSteelRecord}
          pendingMaterialPreset={pendingSteelMaterialPreset}
          onConsumeMaterialPreset={() => setPendingSteelMaterialPreset(null)}
          versionInfo={versionInfo}
          onOpenVersionModal={() => setVersionModalOpen(true)}
          onOpenAllowlistModal={() => setAllowlistModalOpen(true)}
          onOpenContentAdmin={openContentAdmin}
          onExportManual={() => void handleExportUserManual()}
          exportingManual={exportingManual}
          showToast={showToast}
          onRecordsChanged={handleSteelRecordsChanged}
        />
      ) : effectiveRoute === 'pipe' ? (
        <PipeModule
          isDark={isDark}
          onToggleDark={handleToggleDark}
          onBackHome={handleBackHome}
          initialRecordId={pendingPipeRecordId}
          onConsumeInitialRecord={handleConsumeInitialPipeRecord}
          versionInfo={versionInfo}
          onOpenVersionModal={() => setVersionModalOpen(true)}
          onOpenAllowlistModal={() => setAllowlistModalOpen(true)}
          onOpenContentAdmin={openContentAdmin}
          onExportManual={() => void handleExportUserManual()}
          exportingManual={exportingManual}
          showToast={showToast}
          onRecordsChanged={handlePipeRecordsChanged}
        />
      ) : effectiveRoute === 'postcad' ? (
        <PostCadModule
          isDark={isDark}
          onToggleDark={handleToggleDark}
          onBackHome={handleBackHome}
          initialRecordId={pendingPostCadRecordId}
          onConsumeInitialRecord={handleConsumeInitialPostCadRecord}
          versionInfo={versionInfo}
          onOpenVersionModal={() => setVersionModalOpen(true)}
          onOpenAllowlistModal={() => setAllowlistModalOpen(true)}
          onOpenContentAdmin={openContentAdmin}
          onExportManual={() => void handleExportUserManual()}
          exportingManual={exportingManual}
          showToast={showToast}
          onRecordsChanged={handlePostCadRecordsChanged}
        />
      ) : (
        <SeismicModule
          isDark={isDark}
          onToggleDark={handleToggleDark}
          onBackHome={handleBackHome}
          initialRecordId={pendingSeismicRecordId}
          onConsumeInitialRecord={handleConsumeInitialRecord}
          versionInfo={versionInfo}
          onOpenVersionModal={() => setVersionModalOpen(true)}
          onOpenAllowlistModal={() => setAllowlistModalOpen(true)}
          onOpenContentAdmin={openContentAdmin}
          onExportManual={() => void handleExportUserManual()}
          exportingManual={exportingManual}
          showToast={showToast}
          onRecordsChanged={handleSeismicRecordsChanged}
        />
      )}

      {/* Shared Version & Changelog Modal */}
      {versionModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setVersionModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="version-modal-title"
        >
          <div
            className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xl dark:border-[#212c3d] dark:bg-[#0f141c]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-[#212c3d]">
              <div>
                <h3
                  id="version-modal-title"
                  className="text-sm font-bold text-slate-950 sm:text-base dark:text-white"
                >
                  系統版本資訊與更新紀錄
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono">
                    目前版本：{versionInfo.currentVersion} · 發佈日期：{versionInfo.releaseDate}
                  </span>
                  {versionInfo.author && <span> · 作者：{versionInfo.author}</span>}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setVersionModalOpen(false)}
                aria-label="關閉版本資訊視窗"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto px-5 py-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              {(versionInfo.semverTitle || versionInfo.semverDescription) && (
                <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 dark:border-sky-800/70 dark:bg-sky-950/35">
                  {versionInfo.semverTitle && (
                    <div className="font-semibold text-blue-900 dark:text-sky-200">
                      {versionInfo.semverTitle}
                    </div>
                  )}
                  {versionInfo.semverDescription && (
                    <p className="mt-1 whitespace-pre-line text-[11px] text-blue-800/90 dark:text-sky-300/90">
                      {versionInfo.semverDescription}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-3">
                {versionInfo.changelog.map((entry, idx) => (
                  <div
                    key={`${entry.version}-${idx}`}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-bold text-slate-950 dark:text-white">
                          {entry.version}
                        </span>
                        {idx === 0 && (
                          <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white dark:bg-sky-500">
                            目前版本
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {entry.date}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs font-medium text-slate-800 dark:text-slate-200">
                      {entry.summary}
                    </p>
                    {entry.changes.length > 0 && (
                      <ul className="mt-2 space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                        {entry.changes.map((item, i) => (
                          <li key={i}>• {item}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
              <div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setVersionModalOpen(false);
                      openContentAdmin('version');
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:bg-sky-950"
                  >
                    <FileEdit className="h-3.5 w-3.5" />
                    後台編輯版本與說明
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setVersionModalOpen(false)}
                className="min-h-[38px] rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                關閉
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shared Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`no-print fixed right-4 z-40 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg dark:bg-slate-100 dark:text-slate-900 ${
            effectiveRoute !== 'home' ? 'bottom-32 md:bottom-16' : 'bottom-20 md:bottom-5'
          }`}
        >
          {toast}
        </div>
      )}

      {/* Shared Admin Modals */}
      <AllowlistManagerModal
        open={allowlistModalOpen}
        onClose={() => setAllowlistModalOpen(false)}
        onToast={showToast}
      />

      {isAdmin && (
        <ContentAdminModal
          open={contentAdminModalOpen}
          initialTab={contentAdminInitialTab}
          versionInfo={versionInfo}
          publishedModules={publishedModules}
          moduleDescriptions={moduleDescriptions}
          versionCustomized={versionCustomized}
          moduleVisibilityCustomized={moduleVisibilityCustomized}
          moduleDescriptionsCustomized={moduleDescriptionsCustomized}
          onSaveVersionInfo={saveVersionInfo}
          onResetVersionInfo={resetVersionInfo}
          onSaveModuleVisibility={saveModuleVisibility}
          onResetModuleVisibility={resetModuleVisibility}
          onSaveModuleDescriptions={saveModuleDescriptions}
          onResetModuleDescriptions={resetModuleDescriptions}
          onClose={() => setContentAdminModalOpen(false)}
          onToast={showToast}
        />
      )}

      <CloudSyncModal
        open={cloudSyncModalOpen}
        onClose={() => setCloudSyncModalOpen(false)}
        userEmail={user?.email}
        isAuthorized={isAuthorized}
        isOnline={isOnline}
        autoSyncEnabled={autoSyncEnabled}
        onToggleAutoSync={handleToggleAutoSync}
        syncBusy={syncBusy}
        loadingCloud={loadingCloud}
        lastSyncedAt={lastSyncedAt}
        localByModule={localByModule}
        cloudDocs={cloudDocs}
        visibleModuleIds={visibleModuleIdsForSync}
        onRefreshCloud={() => refreshCloudDocs(false)}
        onSyncAll={handleSyncAll}
        onUploadSingle={handleUploadSingle}
        onDownloadSingle={handleDownloadSingle}
        onDeleteCloudSingle={handleDeleteCloudSingle}
        onOpenRecord={handleSelectModule}
        onExportJson={handleExportBackupJson}
        onImportJson={handleImportBackupJson}
      />

      <MaterialLookupModal
        open={materialLookupOpen}
        onClose={() => setMaterialLookupOpen(false)}
        onNotify={showToast}
        onApplyToModule={(target, payload) => {
          if (!isAdmin && !publishedModules[target]) {
            showToast('目標模組目前尚未上架開放使用');
            return;
          }
          if (target === 'shearwall') {
            setPendingShearWallMaterialPreset(payload);
            navigateTo('shearwall');
          } else {
            setPendingSteelMaterialPreset(payload);
            navigateTo('steel');
          }
        }}
      />

      {effectiveRoute !== 'home' && (
        <button
          type="button"
          onClick={() => setMaterialLookupOpen(true)}
          title="開啟工程材料與斷面性質速查表（Alt+M）"
          className="no-print fixed right-4 bottom-20 z-30 inline-flex items-center gap-1.5 rounded-full border border-blue-300 bg-white/95 px-3.5 py-2 text-xs font-semibold text-blue-700 shadow-lg backdrop-blur-xs transition-colors hover:bg-blue-50 md:bottom-5 dark:border-[#3b82f6]/50 dark:bg-[#0f141c]/95 dark:text-[#38bdf8] dark:hover:bg-[#151c27]"
        >
          <BookMarked className="h-3.5 w-3.5" />
          <span>材料速查</span>
        </button>
      )}

      <OfflineIndicator />
    </div>
  );
}
