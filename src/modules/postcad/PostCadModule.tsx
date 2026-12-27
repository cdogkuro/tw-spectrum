import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, FolderOpen, Save } from 'lucide-react';
import type { ContentAdminTab } from '../../components/ContentAdminModal';
import type { VersionInfoContent } from '../../config/version';
import { logUsageEvent } from '../../utils/usageLogger';
import { BridgeModalTab, EtabsBridgeModal } from './components/EtabsBridgeModal';
import { ProjectManagerModal } from './components/ProjectManagerModal';
import { RebarDetailingView } from './components/RebarDetailingView';
import { StructuralViewport3D } from './components/StructuralViewport3D';
import { DEMO_RC_OFFICE } from './data/demoModels';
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
  getLastActiveProjectId,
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
  const [model, setModel] = useState<StructuralModel>(DEMO_RC_OFFICE);
  const [activeTab, setActiveTab] = useState<ActiveTab>('rebarCad');
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null);
  const [focusRequestCounter, setFocusRequestCounter] = useState<number>(0);
  const [jumpRequestCounter, setJumpRequestCounter] = useState<number>(0);
  const [concreteParams, setConcreteParams] = useState<ConcreteDesignParams>(
    DEFAULT_CONCRETE_PARAMS
  );
  const [rebarSourceMode, setRebarSourceMode] = useState<RebarSourceMode>('recalc');
  const [midasRebarSortMode, setMidasRebarSortMode] = useState<MidasRebarSortMode>('property');

  const activeResults = useMemo(() => getGoverningEnvelopeResults(model), [model]);
  const drawingCatalog = useMemo(
    () =>
      buildDrawingCatalog(
        model,
        activeResults,
        rebarSourceMode,
        concreteParams,
        midasRebarSortMode
      ),
    [model, activeResults, rebarSourceMode, concreteParams, midasRebarSortMode]
  );

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [currentProjectName, setCurrentProjectName] = useState<string>(DEMO_RC_OFFICE.metadata.name);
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
    setModel(proj.model);
    setActiveTab(proj.workspace.activeTab === 'viewport3d' ? 'viewport3d' : 'rebarCad');
    setSelectedFrameId(proj.workspace.selectedFrameId ?? null);
    const derivedBase = deriveInitialConcreteParams(proj.model, DEFAULT_CONCRETE_PARAMS);
    setConcreteParams({
      ...derivedBase,
      ...(proj.workspace.concreteParams || {}),
    });
    setRebarSourceMode(
      proj.workspace.rebarSourceMode === 'midas' && hasMidasRebarData(proj.model)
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

  // Auto-restore requested record or last active project on module mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await listSavedProjects();
        if (cancelled) return;
        setProjects(list);

        const targetId = initialRecordId || (await getLastActiveProjectId());
        if (cancelled) return;
        if (targetId) {
          const restored = await getSavedProject(targetId);
          if (!cancelled && restored) {
            applySavedProjectToState(restored);
            if (initialRecordId) {
              await setLastActiveProjectId(restored.id);
              showToast(`已載入專案「${restored.name}」`);
              onConsumeInitialRecord();
            } else {
              showToast(`已自動載入上次專案「${restored.name}」`);
            }
          } else if (initialRecordId) {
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
    (id: string, name: string, notes: string, createdAt: string): SavedProject => {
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
      const now = new Date().toISOString();
      const targetId = currentProjectId || createProjectId();
      const targetName = (nameOverride ?? currentProjectName).trim() || model.metadata.name;
      const targetNotes = notesOverride ?? currentProjectNotes;
      const createdAt = currentProjectId ? currentProjectCreatedAt : now;

      const payload = buildCurrentProjectPayload(targetId, targetName, targetNotes, createdAt);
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
      currentProjectId,
      currentProjectName,
      currentProjectNotes,
      currentProjectCreatedAt,
      model.metadata.name,
      buildCurrentProjectPayload,
      refreshProjectList,
      showToast,
    ]
  );

  const handleSaveAsNewProject = useCallback(
    async (name: string, notes: string) => {
      const now = new Date().toISOString();
      const newId = createProjectId();
      const payload = buildCurrentProjectPayload(newId, name, notes, now);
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
    [buildCurrentProjectPayload, refreshProjectList, showToast]
  );

  // Ctrl+S / Cmd+S shortcut to save current project
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (currentProjectId) {
          void handleSaveCurrentProject();
        } else {
          setIsProjectModalOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentProjectId, handleSaveCurrentProject]);

  const handleLoadModel = (
    nextModel: StructuralModel,
    toastMsg: string,
    options?: { midasRebarSortMode?: MidasRebarSortMode }
  ) => {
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

    const mMat = nextModel.midasMaterial;
    const matNote = mMat
      ? `（已套用 .mgn 材料：f'c=${
          nextModel.midasMaterials && nextModel.midasMaterials.length > 1
            ? Array.from(new Set(nextModel.midasMaterials.map((x) => x.fcKgfCm2))).sort((a, b) => a - b).join('/')
            : nextConcreteParams.fc
        } · fy=${nextConcreteParams.fy} · fys=${nextConcreteParams.fyt} kgf/cm²）`
      : '';
    const finalToast = matNote && !toastMsg.includes('f\'c=') ? `${toastMsg}${matNote}` : toastMsg;

    setModel(nextModel);
    setSelectedFrameId(null);
    setConcreteParams(nextConcreteParams);
    setRebarSourceMode(nextRebarSourceMode);
    setMidasRebarSortMode(nextMidasSortMode);

    if (nextModel.metadata.source === 'demo') {
      setCurrentProjectId(null);
      setCurrentProjectName(nextModel.metadata.name);
      setCurrentProjectNotes('');
      setLastSavedAt(null);
      setHasUnsavedChanges(false);
      showToast(finalToast);
      return;
    }

    // Automatically persist imported ETABS / Midas Gen models to IndexedDB
    const now = new Date().toISOString();
    const isSameModelUpdate = Boolean(
      currentProjectId && nextModel.metadata.id === model.metadata.id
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
    const id = currentProjectId || createProjectId();
    const payload = buildCurrentProjectPayload(id, name, notes, currentProjectCreatedAt);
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
    if (hasMidasRebarData(model) && rebarSourceMode !== 'midas') {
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

  const handleSwitchToRcDemo = () => {
    handleLoadModel(DEMO_RC_OFFICE, `已切換至「${DEMO_RC_OFFICE.metadata.name}」進行 RC 配筋設計`);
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
              <span className="truncate font-medium">{currentProjectName}</span>
              {hasUnsavedChanges && (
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
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`h-full inline-flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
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
              onClick={() => {
                if (currentProjectId) {
                  void handleSaveCurrentProject();
                } else {
                  setIsProjectModalOpen(true);
                }
              }}
              title={currentProjectId ? '儲存目前專案 (Ctrl+S)' : '存檔為工程專案 (Ctrl+S)'}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                hasUnsavedChanges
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
        {activeTab === 'rebarCad' && (
          <RebarDetailingView
            model={model}
            selectedFrameId={selectedFrameId}
            onSelectFrame={setSelectedFrameId}
            onLocateIn3D={handleLocateMemberIn3D}
            onSwitchToRcDemo={handleSwitchToRcDemo}
            concreteParams={concreteParams}
            onChangeConcreteParams={handleChangeConcreteParams}
            rebarSourceMode={rebarSourceMode}
            onChangeRebarSourceMode={handleChangeRebarSourceMode}
            midasRebarSortMode={midasRebarSortMode}
            onChangeMidasRebarSortMode={handleChangeMidasRebarSortMode}
            drawingCatalog={drawingCatalog}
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
            drawingCatalog={drawingCatalog}
          />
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
