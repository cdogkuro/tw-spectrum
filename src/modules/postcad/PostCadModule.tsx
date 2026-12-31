import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, FileUp, FolderOpen, HardDrive, Layers, Save } from 'lucide-react';
import type { ContentAdminTab } from '../../components/ContentAdminModal';
import type { VersionInfoContent } from '../../config/version';
import { logUsageEvent } from '../../utils/usageLogger';
import { BridgeModalTab, EtabsBridgeModal } from './components/EtabsBridgeModal';
import { ProjectManagerModal } from './components/ProjectManagerModal';
import { RebarDetailingView } from './components/RebarDetailingView';
import { StructuralViewport3D } from './components/StructuralViewport3D';
import {
  listPostCadRecords,
  type SavedPostCadRecord,
} from './storage/postCadAdapter';
import {
  type ActiveTab,
  hasMidasRebarData,
  type MidasRebarSortMode,
  type StructuralModel,
} from './types/structural';
import {
  createProjectId,
  deleteProjectFromDb,
  exportProjectToFile,
  formatProjectTimestamp,
  getSavedProject,
  listSavedProjects,
  type ProjectSummary,
  type RebarSourceMode,
  renameProjectInDb,
  type SavedProject,
  saveProjectToDb,
  setLastActiveProjectId,
} from './utils/projectStorage';
import { buildDrawingCatalog } from './utils/drawingCatalog';
import { normalizeModelColumnStories } from './utils/storyConvention';
import {
  type ConcreteDesignParams,
  DEFAULT_CONCRETE_PARAMS,
  deriveConcreteParamsFromModel,
  getGoverningEnvelopeResults,
} from './utils/twConcreteCode';

export interface PostCadModuleProps {
  isDark: boolean;
  onToggleDark: () => void;
  onBackHome: () => void;
  initialRecordId: string | null;
  onConsumeInitialRecord: () => void;
  versionInfo: VersionInfoContent;
  onOpenVersionModal: () => void;
  onOpenAllowlistModal: () => void;
  onOpenContentAdmin: (tab: ContentAdminTab) => void;
  onExportManual: () => void;
  exportingManual: boolean;
  showToast: (msg: string) => void;
  onRecordsChanged: (records: SavedPostCadRecord[]) => void;
}

const NAV_TABS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'rebarCad', label: 'CAD 配筋圖' },
  { id: 'viewport3d', label: '3D 結構視圖' },
];

function deriveInitialConcreteParams(
  nextModel: StructuralModel,
  base: ConcreteDesignParams = DEFAULT_CONCRETE_PARAMS
): ConcreteDesignParams {
  return deriveConcreteParamsFromModel(nextModel, base);
}

export const PostCadModule: React.FC<PostCadModuleProps> = ({
  onBackHome,
  initialRecordId,
  onConsumeInitialRecord,
  showToast,
  onRecordsChanged,
}) => {
  const [model, setModel] = useState<StructuralModel | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('rebarCad');
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null);
  const [focusRequestCounter, setFocusRequestCounter] = useState<number>(0);
  const [jumpRequestCounter, setJumpRequestCounter] = useState<number>(0);
  const [concreteParams, setConcreteParams] = useState<ConcreteDesignParams>(
    DEFAULT_CONCRETE_PARAMS
  );
  const [rebarSourceMode, setRebarSourceMode] = useState<RebarSourceMode>('recalc');
  const [midasRebarSortMode, setMidasRebarSortMode] = useState<MidasRebarSortMode>('property');

  const activeResults = useMemo(
    () => (model ? getGoverningEnvelopeResults(model) : null),
    [model]
  );
  const drawingCatalog = useMemo(
    () =>
      model
        ? buildDrawingCatalog(
            model,
            activeResults,
            rebarSourceMode,
            concreteParams,
            midasRebarSortMode
          )
        : null,
    [model, activeResults, rebarSourceMode, concreteParams, midasRebarSortMode]
  );

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [currentProjectName, setCurrentProjectName] = useState<string>('');
  const [currentProjectNotes, setCurrentProjectNotes] = useState<string>('');
  const [currentProjectCreatedAt, setCurrentProjectCreatedAt] = useState<string>(
    new Date().toISOString()
  );
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);

  const [isBridgeModalOpen, setIsBridgeModalOpen] = useState<boolean>(false);
  const [isProjectModalOpen, setIsProjectModalOpen] = useState<boolean>(false);
  const [modalInitialTab, setModalInitialTab] = useState<BridgeModalTab>('import');

  const isRestoringRef = useRef<boolean>(true);

  const refreshProjectList = useCallback(async () => {
    try {
      const list = await listSavedProjects();
      setProjects(list);
      const records = await listPostCadRecords();
      onRecordsChanged(records);
    } catch {
      // ignore IndexedDB unavailable errors
    }
  }, [onRecordsChanged]);

  const applySavedProjectToState = useCallback((proj: SavedProject) => {
    const normalizedModel = normalizeModelColumnStories(proj.model);
    setModel(normalizedModel);
    setActiveTab(proj.workspace.activeTab === 'viewport3d' ? 'viewport3d' : 'rebarCad');
    setSelectedFrameId(proj.workspace.selectedFrameId ?? null);
    const derivedBase = deriveInitialConcreteParams(normalizedModel, DEFAULT_CONCRETE_PARAMS);
    setConcreteParams({
      ...derivedBase,
      ...(proj.workspace.concreteParams || {}),
    });
    setRebarSourceMode(
      proj.workspace.rebarSourceMode === 'midas' && hasMidasRebarData(normalizedModel)
        ? 'midas'
        : 'recalc'
    );
    setMidasRebarSortMode(
      proj.workspace.midasRebarSortMode === 'member' ? 'member' : 'property'
    );
    setCurrentProjectId(proj.id);
    setCurrentProjectName(proj.name);
    setCurrentProjectNotes(proj.notes || '');
    setCurrentProjectCreatedAt(proj.createdAt);
    setLastSavedAt(proj.updatedAt);
    setHasUnsavedChanges(false);
  }, []);

  // Load saved project index on mount; only load a project when explicitly requested from Portal Home
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await listSavedProjects();
        if (cancelled) return;
        setProjects(list);

        if (initialRecordId) {
          const restored = await getSavedProject(initialRecordId);
          if (!cancelled && restored) {
            applySavedProjectToState(restored);
            await setLastActiveProjectId(restored.id);
            showToast(`已載入專案「${restored.name}」`);
          }
          if (!cancelled) {
            onConsumeInitialRecord();
          }
        }
      } catch {
        // IndexedDB may be disabled in private browsing
      } finally {
        if (!cancelled) {
          isRestoringRef.current = false;
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applySavedProjectToState, initialRecordId, onConsumeInitialRecord, showToast]);

  const buildCurrentProjectPayload = useCallback(
    (id: string, name: string, notes: string, createdAt: string): SavedProject | null => {
      if (!model) return null;
      const now = new Date().toISOString();
      return {
        id,
        name: name.trim() || model.metadata.name || '未命名工程專案',
        notes,
        createdAt,
        updatedAt: now,
        model,
        workspace: {
          activeCaseId: '',
          selectedFrameId,
          activeTab,
          concreteParams,
          rebarSourceMode,
          midasRebarSortMode,
        },
      };
    },
    [model, selectedFrameId, activeTab, concreteParams, rebarSourceMode, midasRebarSortMode]
  );

  const handleSaveCurrentProject = useCallback(
    async (nameOverride?: string, notesOverride?: string) => {
      if (!model) {
        showToast('請先匯入 ETABS / Midas Gen 模型或開啟已儲存專案');
        return;
      }
      const now = new Date().toISOString();
      const targetId = currentProjectId || createProjectId();
      const targetName = (nameOverride ?? currentProjectName).trim() || model.metadata.name;
      const targetNotes = notesOverride ?? currentProjectNotes;
      const createdAt = currentProjectId ? currentProjectCreatedAt : now;

      const payload = buildCurrentProjectPayload(targetId, targetName, targetNotes, createdAt);
      if (!payload) return;
      await saveProjectToDb(payload);
      await setLastActiveProjectId(payload.id);

      setCurrentProjectId(payload.id);
      setCurrentProjectName(payload.name);
      setCurrentProjectNotes(payload.notes || '');
      setCurrentProjectCreatedAt(payload.createdAt);
      setLastSavedAt(payload.updatedAt);
      setHasUnsavedChanges(false);
      await refreshProjectList();
      void logUsageEvent({
        action: 'save_record',
        moduleId: 'postcad',
        detail: `儲存專案：${payload.name}`,
      });
      showToast(`已存檔工程專案「${payload.name}」`);
    },
    [
      model,
      currentProjectId,
      currentProjectName,
      currentProjectNotes,
      currentProjectCreatedAt,
      buildCurrentProjectPayload,
      refreshProjectList,
      showToast,
    ]
  );

  const handleSaveAsNewProject = useCallback(
    async (name: string, notes: string) => {
      if (!model) return;
      const now = new Date().toISOString();
      const newId = createProjectId();
      const payload = buildCurrentProjectPayload(newId, name, notes, now);
      if (!payload) return;
      await saveProjectToDb(payload);
      await setLastActiveProjectId(payload.id);

      setCurrentProjectId(payload.id);
      setCurrentProjectName(payload.name);
      setCurrentProjectNotes(payload.notes || '');
      setCurrentProjectCreatedAt(payload.createdAt);
      setLastSavedAt(payload.updatedAt);
      setHasUnsavedChanges(false);
      await refreshProjectList();
      void logUsageEvent({
        action: 'save_record',
        moduleId: 'postcad',
        detail: `另存專案：${payload.name}`,
      });
      showToast(`已另存新專案「${payload.name}」`);
    },
    [model, buildCurrentProjectPayload, refreshProjectList, showToast]
  );

  // Ctrl+S / Cmd+S shortcut to save current project
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!model) {
          showToast('目前尚未載入任何分析模型');
          return;
        }
        if (currentProjectId) {
          void handleSaveCurrentProject();
        } else {
          setIsProjectModalOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [model, currentProjectId, handleSaveCurrentProject, showToast]);

  const handleLoadModel = (
    rawNextModel: StructuralModel,
    toastMsg: string,
    options?: { midasRebarSortMode?: MidasRebarSortMode }
  ) => {
    const nextModel = normalizeModelColumnStories(rawNextModel);
    const nextConcreteParams = deriveInitialConcreteParams(nextModel, concreteParams);
    const hasMidas = hasMidasRebarData(nextModel);
    const nextRebarSourceMode: RebarSourceMode = hasMidas ? 'midas' : 'recalc';
    const nextMidasSortMode: MidasRebarSortMode = options?.midasRebarSortMode
      ? options.midasRebarSortMode
      : nextModel.midasRebarByProperty
        ? 'property'
        : nextModel.midasRebarByMember
          ? 'member'
          : 'property';

    const mMat = nextModel.midasMaterial ?? nextModel.etabsMaterial;
    const matList = nextModel.midasMaterial ? nextModel.midasMaterials : nextModel.etabsMaterials;
    const matSrcLabel = nextModel.midasMaterial ? '.mgn' : '.accdb';
    const matNote = mMat
      ? `（已套用 ${matSrcLabel} 材料：f'c=${
          matList && matList.length > 1
            ? Array.from(new Set(matList.map((x) => x.fcKgfCm2))).sort((a, b) => a - b).join('/')
            : nextConcreteParams.fc
        } · fy=${nextConcreteParams.fy} · fys=${nextConcreteParams.fyt} kgf/cm²）`
      : '';
    const finalToast = matNote && !toastMsg.includes('f\'c=') ? `${toastMsg}${matNote}` : toastMsg;

    setModel(nextModel);
    setSelectedFrameId(null);
    setConcreteParams(nextConcreteParams);
    setRebarSourceMode(nextRebarSourceMode);
    setMidasRebarSortMode(nextMidasSortMode);

    // Automatically persist imported ETABS / Midas Gen models to IndexedDB
    const now = new Date().toISOString();
    const isSameModelUpdate = Boolean(
      currentProjectId && model && nextModel.metadata.id === model.metadata.id
    );
    const projectId =
      isSameModelUpdate && currentProjectId ? currentProjectId : createProjectId();
    const projectName =
      isSameModelUpdate && currentProjectName.trim()
        ? currentProjectName
        : nextModel.metadata.name;
    const createdAt = isSameModelUpdate ? currentProjectCreatedAt : now;
    const notes = isSameModelUpdate ? currentProjectNotes : '';

    const payload: SavedProject = {
      id: projectId,
      name: projectName,
      notes,
      createdAt,
      updatedAt: now,
      model: nextModel,
      workspace: {
        activeCaseId: '',
        selectedFrameId: null,
        activeTab,
        concreteParams: nextConcreteParams,
        rebarSourceMode: nextRebarSourceMode,
        midasRebarSortMode: nextMidasSortMode,
      },
    };

    setCurrentProjectId(projectId);
    setCurrentProjectName(projectName);
    setCurrentProjectNotes(notes);
    setCurrentProjectCreatedAt(createdAt);
    setLastSavedAt(now);
    setHasUnsavedChanges(false);

    void saveProjectToDb(payload)
      .then(() => setLastActiveProjectId(projectId))
      .then(() => refreshProjectList())
      .then(() => {
        showToast(`${finalToast}（已自動存檔至本機專案）`);
      })
      .catch(() => {
        setHasUnsavedChanges(true);
        showToast(finalToast);
      });
  };

  const handleOpenSavedProject = async (id: string) => {
    const proj = await getSavedProject(id);
    if (!proj) {
      throw new Error('找不到該工程專案存檔。');
    }
    applySavedProjectToState(proj);
    await setLastActiveProjectId(proj.id);
    showToast(`已開啟專案「${proj.name}」`);
  };

  const handleDeleteSavedProject = async (id: string) => {
    await deleteProjectFromDb(id);
    if (currentProjectId === id) {
      setCurrentProjectId(null);
      setLastSavedAt(null);
      setHasUnsavedChanges(true);
    }
    await refreshProjectList();
    showToast('已刪除工程專案存檔');
  };

  const handleRenameSavedProject = async (id: string, name: string) => {
    const updated = await renameProjectInDb(id, name);
    if (updated && currentProjectId === id) {
      setCurrentProjectName(updated.name);
      setLastSavedAt(updated.updatedAt);
    }
    await refreshProjectList();
    showToast(`已重新命名專案為「${name}」`);
  };

  const handleExportCurrentFile = (name: string, notes: string) => {
    if (!model) return;
    const id = currentProjectId || createProjectId();
    const payload = buildCurrentProjectPayload(id, name, notes, currentProjectCreatedAt);
    if (!payload) return;
    exportProjectToFile(payload);
    showToast(`已匯出專案檔「${payload.name}.fsp.json」`);
  };

  const handleExportSavedFile = async (id: string) => {
    const proj = await getSavedProject(id);
    if (!proj) return;
    exportProjectToFile(proj);
    showToast(`已匯出專案檔「${proj.name}.fsp.json」`);
  };

  const handleImportProjectFile = async (imported: SavedProject) => {
    await saveProjectToDb(imported);
    await setLastActiveProjectId(imported.id);
    applySavedProjectToState(imported);
    await refreshProjectList();
    showToast(`已載入並存檔專案「${imported.name}」`);
  };

  const handleChangeConcreteParams: React.Dispatch<React.SetStateAction<ConcreteDesignParams>> = (
    updater
  ) => {
    setConcreteParams(updater);
    if (!isRestoringRef.current) setHasUnsavedChanges(true);
  };

  const handleChangeRebarSourceMode = (mode: RebarSourceMode) => {
    setRebarSourceMode(mode);
    if (!isRestoringRef.current) setHasUnsavedChanges(true);
  };

  const handleChangeMidasRebarSortMode = (sortMode: MidasRebarSortMode) => {
    setMidasRebarSortMode(sortMode);
    if (model && hasMidasRebarData(model) && rebarSourceMode !== 'midas') {
      setRebarSourceMode('midas');
    }
    if (!isRestoringRef.current) setHasUnsavedChanges(true);
  };

  const handleLocateMemberIn3D = (frameId: string) => {
    setSelectedFrameId(frameId);
    setActiveTab('viewport3d');
    setFocusRequestCounter((c) => c + 1);
  };

  const handleOpenRebar = (frameId: string) => {
    setSelectedFrameId(frameId);
    setActiveTab('rebarCad');
    setJumpRequestCounter((c) => c + 1);
  };

  return (
    <div className="dark h-screen w-full flex flex-col overflow-hidden bg-[#090d16] text-slate-100">
      {/* Top Bar: Back to Portal + FrameScope Wordmark + Nav + Project/Import Controls */}
      <header className="pt-safe shrink-0 bg-[#0b101b] border-b border-slate-800/90 z-30">
        <div className="h-14 flex items-center justify-between gap-4 px-4 sm:px-6">
          {/* Zone 1: Back to Portal + Brand Wordmark + Active Project Indicator */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              title="返回工程計算平台首頁"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-300 bg-slate-800/70 border border-slate-700/80 hover:text-white hover:bg-slate-700/80 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">返回首頁</span>
            </button>

            <span className="text-slate-700 hidden md:inline">|</span>

            <button
              type="button"
              onClick={() => setActiveTab('rebarCad')}
              className="flex items-center gap-2 text-left whitespace-nowrap shrink-0"
            >
              <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                09
              </span>
              <span className="text-base sm:text-lg font-bold tracking-tight text-slate-100">
                FrameScope
              </span>
            </button>

            <span className="text-slate-700 hidden lg:inline">/</span>
            <button
              type="button"
              onClick={() => setIsProjectModalOpen(true)}
              title="點擊管理或切換工程專案"
              className="hidden lg:inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-slate-300 hover:text-slate-100 hover:bg-slate-800/80 transition-colors max-w-[200px]"
            >
              <span className="truncate font-medium">
                {model ? currentProjectName || model.metadata.name : '尚未載入模型'}
              </span>
              {model && hasUnsavedChanges && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                  title="有未儲存變更"
                />
              )}
            </button>
          </div>

          {/* Zone 2: Clean Single-Line Navigation Links */}
          <nav className="flex items-center gap-5 overflow-x-auto h-full" aria-label="主視圖切換">
            {NAV_TABS.map((tab) => {
              const isActive = Boolean(model) && activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  disabled={!model}
                  onClick={() => setActiveTab(tab.id)}
                  className={`h-full inline-flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                    isActive
                      ? 'border-sky-400 text-slate-100'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Project Save/Manage + Import Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!model}
              onClick={() => {
                if (!model) return;
                if (currentProjectId) {
                  void handleSaveCurrentProject();
                } else {
                  setIsProjectModalOpen(true);
                }
              }}
              title={
                !model
                  ? '請先匯入模型或開啟專案'
                  : currentProjectId
                    ? '儲存目前專案 (Ctrl+S)'
                    : '存檔為工程專案 (Ctrl+S)'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                model && hasUnsavedChanges
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-200 hover:bg-amber-500/25'
                  : 'bg-slate-800/80 border-slate-700 text-slate-200 hover:bg-slate-700'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">儲存專案</span>
            </button>
            <button
              type="button"
              onClick={() => setIsProjectModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium rounded-md bg-slate-800/80 border border-slate-700 text-slate-200 hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">專案管理</span>
              {projects.length > 0 && (
                <span className="px-1.5 py-0.2 rounded bg-slate-700 text-[10px] font-mono text-sky-300">
                  {projects.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setModalInitialTab('import');
                setIsBridgeModalOpen(true);
              }}
              className="px-3 sm:px-4 py-2 text-xs font-semibold rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0"
            >
              匯入模型
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace Viewport */}
      <main className="flex-1 min-h-0 relative overflow-hidden">
        {!model ? (
          <div className="h-full overflow-y-auto flex items-center justify-center p-6">
            <div className="w-full max-w-3xl space-y-6">
              <div className="text-center space-y-2">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-500/10 border border-sky-500/30 text-sky-300 text-xs font-mono">
                  <Layers className="w-3.5 h-3.5" />
                  <span>模組 09 · POST-CAD 結構配筋後處理</span>
                </div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-100">
                  請匯入結構分析資料或開啟既有專案
                </h1>
                <p className="text-xs sm:text-sm text-slate-400 max-w-xl mx-auto leading-relaxed">
                  本模組用於 ETABS 與 Midas Gen 結構分析後處理與台灣混凝土規範配筋繪圖，不預設載入範例資料。請選擇下方方式開始作業。
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setModalInitialTab('import');
                    setIsBridgeModalOpen(true);
                  }}
                  className="group text-left rounded-xl bg-[#111827] border border-sky-500/35 hover:border-sky-400 p-5 space-y-3 transition-colors"
                >
                  <div className="w-10 h-10 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 group-hover:bg-sky-500/25 transition-colors">
                    <FileUp className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-slate-100 group-hover:text-sky-300 transition-colors">
                      匯入 ETABS / Midas Gen 模型
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      支援 Midas Gen（<span className="font-mono text-slate-300">.mgn / .mgt / 內力表</span>）與 ETABS（<span className="font-mono text-slate-300">.accdb / .mdb / .json</span>）直接於本機解析並產生配筋圖與 DXF。
                    </p>
                  </div>
                  <div className="pt-1 text-xs font-semibold text-sky-400">
                    開啟匯入視窗 →
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setIsProjectModalOpen(true)}
                  className="group text-left rounded-xl bg-[#111827] border border-slate-700/90 hover:border-slate-500 p-5 space-y-3 transition-colors"
                >
                  <div className="w-10 h-10 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-amber-300 group-hover:bg-slate-700/80 transition-colors">
                    <HardDrive className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-100 group-hover:text-amber-300 transition-colors">
                        載入先前儲存的專案
                      </span>
                      {projects.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono text-sky-300">
                          {projects.length} 筆
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      從本機瀏覽器專案資料庫開啟既有案件，或從電腦匯入先前匯出的{' '}
                      <span className="font-mono text-slate-300">.fsp.json</span> 工程專案檔。
                    </p>
                  </div>
                  <div className="pt-1 text-xs font-semibold text-amber-300">
                    開啟專案管理 →
                  </div>
                </button>
              </div>

              {projects.length > 0 && (
                <div className="rounded-xl bg-[#111827] border border-slate-800 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                      最近儲存的工程專案
                    </h2>
                    <button
                      type="button"
                      onClick={() => setIsProjectModalOpen(true)}
                      className="text-[11px] text-sky-400 hover:text-sky-300"
                    >
                      管理全部 ({projects.length})
                    </button>
                  </div>
                  <div className="divide-y divide-slate-800/80">
                    {projects.slice(0, 6).map((proj) => (
                      <button
                        key={proj.id}
                        type="button"
                        onClick={() => void handleOpenSavedProject(proj.id)}
                        className="w-full py-2.5 px-2 -mx-2 rounded-md hover:bg-slate-800/60 flex items-center justify-between gap-3 text-left transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-100 truncate">
                            {proj.name}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                            {proj.storyCount} 層 · {proj.frameCount} 構件 · 更新於{' '}
                            {formatProjectTimestamp(proj.updatedAt)}
                          </div>
                        </div>
                        <span className="text-xs font-medium text-sky-400 shrink-0">開啟</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            {activeTab === 'rebarCad' && (
              <RebarDetailingView
                model={model}
                selectedFrameId={selectedFrameId}
                onSelectFrame={setSelectedFrameId}
                onLocateIn3D={handleLocateMemberIn3D}
                concreteParams={concreteParams}
                onChangeConcreteParams={handleChangeConcreteParams}
                rebarSourceMode={rebarSourceMode}
                onChangeRebarSourceMode={handleChangeRebarSourceMode}
                midasRebarSortMode={midasRebarSortMode}
                onChangeMidasRebarSortMode={handleChangeMidasRebarSortMode}
                drawingCatalog={drawingCatalog ?? undefined}
                jumpRequestCounter={jumpRequestCounter}
              />
            )}
            {activeTab === 'viewport3d' && (
              <StructuralViewport3D
                model={model}
                selectedFrameId={selectedFrameId}
                onSelectFrame={setSelectedFrameId}
                onOpenRebar={handleOpenRebar}
                focusRequestCounter={focusRequestCounter}
                drawingCatalog={drawingCatalog ?? undefined}
              />
            )}
          </>
        )}
      </main>

      {/* Engineering Project Save / Load Manager Modal */}
      <ProjectManagerModal
        isOpen={isProjectModalOpen}
        onClose={() => setIsProjectModalOpen(false)}
        projects={projects}
        currentProjectId={currentProjectId}
        currentProjectName={currentProjectName}
        currentProjectNotes={currentProjectNotes}
        hasUnsavedChanges={hasUnsavedChanges}
        lastSavedAt={lastSavedAt}
        currentModel={model}
        onSaveCurrent={handleSaveCurrentProject}
        onSaveAsNew={handleSaveAsNewProject}
        onOpenProject={handleOpenSavedProject}
        onDeleteProject={handleDeleteSavedProject}
        onRenameProject={handleRenameSavedProject}
        onExportCurrentFile={handleExportCurrentFile}
        onExportSavedFile={handleExportSavedFile}
        onImportProjectFile={handleImportProjectFile}
      />

      {/* ETABS / Midas Gen Local Bridge & File Import Modal */}
      <EtabsBridgeModal
        isOpen={isBridgeModalOpen}
        onClose={() => setIsBridgeModalOpen(false)}
        currentModel={model}
        onLoadModel={handleLoadModel}
        initialTab={modalInitialTab}
      />
    </div>
  );
};
