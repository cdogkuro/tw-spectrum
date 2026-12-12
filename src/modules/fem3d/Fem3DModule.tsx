import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Box,
  Database,
  FileDown,
  FileEdit,
  FileText,
  FolderOpen,
  FolderTree,
  Loader2,
  LogOut,
  Moon,
  RotateCcw,
  Save,
  Shield,
  Sliders,
  Sun,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import type { ContentAdminTab } from '../../components/ContentAdminModal';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import type { VersionInfoContent } from '../../config/version';
import { logUsageEvent } from '../../utils/usageLogger';
import {
  MidasCommandDialog,
  type CreateElementDraftSettings,
} from './components/MidasCommandDialog';
import {
  MidasRibbonBar,
  type MainWorkspaceTab,
  type MidasCommandId,
  type MidasRibbonTab,
} from './components/MidasRibbonBar';
import { MidasWorksTree } from './components/MidasWorksTree';
import {
  Fem3DForcesStoriesView,
  Fem3DModalSpectrumView,
} from './components/Fem3DResultsView';
import {
  Viewport3D,
  type CameraPresetKey,
  type ViewportDisplayMode,
  type ViewportRenderStyle,
} from './components/Viewport3D';
import { DEFAULT_MODEL_3D } from './data/fem3dPresets';
import { runFem3DAnalysis } from './engine/fem3dSolver';
import {
  assignSupportsOp,
  createElementOp,
  deleteSelectionOp,
  type MidasOpResult,
} from './engine/midasModelOps';
import {
  createFem3DRecordId,
  deleteFem3DRecord,
  listFem3DRecords,
  loadFem3DDraft,
  saveFem3DDraft,
  saveFem3DRecord,
} from './storage/fem3dStorage';
import type {
  ElementRole3D,
  LoadCaseKey3D,
  Model3D,
  Restraint6,
  SavedFem3DRecord,
  UnitSystem3D,
} from './types/fem3d';
import {
  exportFem3DPdfReport,
  exportFem3DWordReport,
} from './utils/fem3dReportExport';

type Fem3DActiveTab = 'viewport' | 'spectrum' | 'forces' | 'saved';
const MAX_HISTORY = 30;

export interface Fem3DModuleProps {
  isDark: boolean;
  onToggleDark: () => void;
  onBackHome: () => void;
  initialRecordId?: string | null;
  onConsumeInitialRecord?: () => void;
  versionInfo: VersionInfoContent;
  onOpenVersionModal: () => void;
  onOpenAllowlistModal: () => void;
  onOpenContentAdmin: (initialTab: ContentAdminTab) => void;
  onExportManual: () => void;
  exportingManual: boolean;
  showToast: (msg: string) => void;
  onRecordsChanged?: (records: SavedFem3DRecord[]) => void;
}

const TF_DIV = 9.80665;

export const Fem3DModule: React.FC<Fem3DModuleProps> = ({
  isDark,
  onToggleDark,
  onBackHome,
  initialRecordId,
  onConsumeInitialRecord,
  versionInfo,
  onOpenVersionModal,
  onOpenAllowlistModal,
  onOpenContentAdmin,
  onExportManual,
  exportingManual,
  showToast,
  onRecordsChanged,
}) => {
  const [activeTab, setActiveTab] = useState<Fem3DActiveTab>('viewport');
  const [displayMode, setDisplayMode] = useState<ViewportDisplayMode>('model');
  const [activeModeIndex, setActiveModeIndex] = useState<number>(0);
  const [activeLoadCase, setActiveLoadCase] = useState<LoadCaseKey3D>('combo_xy');

  // MIDAS Gen Workstation state (multi-selection, Ribbon, Works Tree / Command Dialog, CAD view)
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [selectedElementIds, setSelectedElementIds] = useState<string[]>([]);
  const [activeRibbonTab, setActiveRibbonTab] = useState<MidasRibbonTab>('node_elem');
  const [activeCommand, setActiveCommand] = useState<MidasCommandId>('select');
  const [leftSidebarTab, setLeftSidebarTab] = useState<'works' | 'command'>('works');
  const [pendingStartNodeId, setPendingStartNodeId] = useState<string | null>(null);
  const [renderStyle, setRenderStyle] = useState<ViewportRenderStyle>('solid');
  const [showNodeLabels, setShowNodeLabels] = useState(false);
  const [showElementLabels, setShowElementLabels] = useState(false);
  const [cameraRequest, setCameraRequest] = useState<{
    preset: CameraPresetKey;
    seq: number;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState(
    '就緒 · 滑鼠拖曳旋轉視角，點擊選取（Shift+點擊多選），或由上方 Ribbon 執行建模指令'
  );

  const [model, setModel] = useState<Model3D>(() => {
    const draft = loadFem3DDraft();
    return draft?.model ?? DEFAULT_MODEL_3D;
  });
  const [historyPast, setHistoryPast] = useState<Model3D[]>([]);
  const [historyFuture, setHistoryFuture] = useState<Model3D[]>([]);

  const [createElSettings, setCreateElSettings] = useState<CreateElementDraftSettings>(() => ({
    role: 'auto',
    materialId: DEFAULT_MODEL_3D.materials[0]?.id ?? 'mat_rc',
    sectionId: DEFAULT_MODEL_3D.sections[0]?.id ?? 'sec_col',
    betaDeg: 0,
    udlGravityKNm: 0,
    chainMode: false,
  }));

  const [activeRecordId, setActiveRecordId] = useState<string | null>(() => {
    const draft = loadFem3DDraft();
    return draft?.activeRecordId ?? null;
  });

  const [activeRecordName, setActiveRecordName] = useState<string>(() => {
    const draft = loadFem3DDraft();
    return draft?.activeRecordName ?? '';
  });

  const { user, isAdmin, pendingRequestCount, signOut } = useAuth();
  const [savedRecords, setSavedRecords] = useState<SavedFem3DRecord[]>([]);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [exportingWord, setExportingWord] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Auto-save draft to localStorage
  useEffect(() => {
    saveFem3DDraft({
      model,
      activeRecordId,
      activeRecordName,
      updatedAt: Date.now(),
    });
  }, [model, activeRecordId, activeRecordName]);

  // Load saved records and handle Portal deep-link record open
  useEffect(() => {
    let cancelled = false;
    listFem3DRecords()
      .then((list) => {
        if (cancelled) return;
        setSavedRecords(list);
        onRecordsChanged?.(list);
        if (initialRecordId) {
          const target = list.find((r) => r.id === initialRecordId);
          if (target) {
            setModel(target.model);
            setHistoryPast([]);
            setHistoryFuture([]);
            setActiveRecordId(target.id);
            setActiveRecordName(target.name);
            setActiveTab('viewport');
            setActiveModeIndex(0);
            setSelectedElementIds([]);
            setSelectedNodeIds([]);
            showToast(`已載入 3D 結構專案「${target.name}」`);
          }
          onConsumeInitialRecord?.();
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initialRecordId, onConsumeInitialRecord, onRecordsChanged, showToast]);

  // Run 3D 6-DOF FEM + Modal + Taiwan RSA solver
  const { result, error } = useMemo(() => runFem3DAnalysis(model), [model]);

  // Keep activeModeIndex within bounds when model changes
  useEffect(() => {
    if (result && activeModeIndex >= result.modes.length) {
      setActiveModeIndex(0);
    }
  }, [result, activeModeIndex]);

  const commitModelChange = useCallback((next: Model3D, msg?: string) => {
    setModel((prev) => {
      setHistoryPast((past) => [...past.slice(-(MAX_HISTORY - 1)), prev]);
      setHistoryFuture([]);
      return next;
    });
    if (msg) setStatusMessage(msg);
  }, []);

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setModel((curr) => {
        setHistoryFuture((fut) => [curr, ...fut.slice(0, MAX_HISTORY - 1)]);
        return previous;
      });
      setStatusMessage('已復原上一步建模操作 (Undo)');
      return past.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistoryFuture((fut) => {
      if (fut.length === 0) return fut;
      const next = fut[0];
      setModel((curr) => {
        setHistoryPast((past) => [...past.slice(-(MAX_HISTORY - 1)), curr]);
        return next;
      });
      setStatusMessage('已重做建模操作 (Redo)');
      return fut.slice(1);
    });
  }, []);

  const handleApplyModelOp = useCallback(
    (res: MidasOpResult, selectCreated = false) => {
      if (res.error) {
        setStatusMessage(`⚠ ${res.error}`);
        showToast(res.error);
        return;
      }
      commitModelChange(res.model, res.message);
      if (selectCreated) {
        if (res.createdElementIds && res.createdElementIds.length > 0) {
          setSelectedNodeIds(res.createdNodeIds ?? []);
          setSelectedElementIds(res.createdElementIds);
        } else if (res.createdNodeIds && res.createdNodeIds.length > 0) {
          setSelectedNodeIds(res.createdNodeIds);
          setSelectedElementIds([]);
        }
      }
    },
    [commitModelChange, showToast]
  );

  const handleSelectCommand = useCallback((cmd: MidasCommandId) => {
    setActiveCommand(cmd);
    if (cmd !== 'create_element') {
      setPendingStartNodeId(null);
    }
    if (cmd !== 'select') {
      setLeftSidebarTab('command');
    }
    // Sync ribbon tab when command opened from Works Tree or Inspector
    if (cmd === 'structure_wizard' || cmd === 'diaphragm' || cmd === 'archive') {
      setActiveRibbonTab('structure');
    } else if (
      cmd === 'select' ||
      cmd === 'create_node' ||
      cmd === 'create_element' ||
      cmd === 'translate' ||
      cmd === 'extrude' ||
      cmd === 'divide' ||
      cmd === 'table_editor'
    ) {
      setActiveRibbonTab('node_elem');
    } else if (cmd === 'assign_props' || cmd === 'materials_sections') {
      setActiveRibbonTab('properties');
    } else if (cmd === 'supports') {
      setActiveRibbonTab('boundary');
    } else if (cmd === 'nodal_loads' || cmd === 'loads_manager') {
      setActiveRibbonTab('load');
    } else if (cmd === 'spectrum') {
      setActiveRibbonTab('analysis');
    }
  }, []);

  const handleClickNodeInCreateMode = useCallback(
    (nodeId: string) => {
      if (!pendingStartNodeId) {
        setPendingStartNodeId(nodeId);
        setStatusMessage(`互動拉桿：已鎖定起點 ${nodeId}，請點選終點節點 (J-Node)`);
        return;
      }
      if (pendingStartNodeId === nodeId) {
        setPendingStartNodeId(null);
        setStatusMessage('已取消起點節點選取');
        return;
      }
      const matId = model.materials.some((m) => m.id === createElSettings.materialId)
        ? createElSettings.materialId
        : (model.materials[0]?.id ?? 'mat_rc');
      const secId = model.sections.some((s) => s.id === createElSettings.sectionId)
        ? createElSettings.sectionId
        : (model.sections[0]?.id ?? 'sec_col');

      const res = createElementOp(model, {
        iNodeId: pendingStartNodeId,
        jNodeId: nodeId,
        role: createElSettings.role,
        materialId: matId,
        sectionId: secId,
        betaDeg: createElSettings.betaDeg,
        udlGravityKNm: createElSettings.udlGravityKNm,
      });
      if (res.error) {
        setStatusMessage(`⚠ ${res.error}`);
        showToast(res.error);
        return;
      }
      commitModelChange(res.model, res.message);
      setPendingStartNodeId(createElSettings.chainMode ? nodeId : null);
    },
    [pendingStartNodeId, model, createElSettings, commitModelChange, showToast]
  );

  const handleDeleteSelected = useCallback(() => {
    const res = deleteSelectionOp(model, selectedNodeIds, selectedElementIds);
    if (res.error) {
      setStatusMessage(`⚠ ${res.error}`);
      showToast(res.error);
      return;
    }
    commitModelChange(res.model, res.message);
    setSelectedNodeIds([]);
    setSelectedElementIds([]);
  }, [model, selectedNodeIds, selectedElementIds, commitModelChange, showToast]);

  const handleQuickAssignSupport = useCallback(
    (restraint: Restraint6, label: string) => {
      const res = assignSupportsOp(model, selectedNodeIds, restraint);
      handleApplyModelOp(res);
      if (!res.error) setStatusMessage(`已一鍵指派 ${selectedNodeIds.length} 個節點為 ${label}`);
    },
    [model, selectedNodeIds, handleApplyModelOp]
  );

  const handleQuickSelect = useCallback(
    (
      kind:
        | 'all_nodes'
        | 'all_elements'
        | 'supports'
        | 'clear'
        | { type: 'role'; role: ElementRole3D }
        | { type: 'story'; z: number }
    ) => {
      if (kind === 'clear') {
        setSelectedNodeIds([]);
        setSelectedElementIds([]);
        setStatusMessage('已取消所有選取');
      } else if (kind === 'all_nodes') {
        const ids = model.nodes.map((n) => n.id);
        setSelectedNodeIds(ids);
        setSelectedElementIds([]);
        setStatusMessage(`已全選 ${ids.length} 個節點`);
      } else if (kind === 'all_elements') {
        const ids = model.elements.map((e) => e.id);
        setSelectedNodeIds([]);
        setSelectedElementIds(ids);
        setStatusMessage(`已全選 ${ids.length} 根桿件`);
      } else if (kind === 'supports') {
        const ids = model.nodes
          .filter((n) => n.restraint.some(Boolean))
          .map((n) => n.id);
        setSelectedNodeIds(ids);
        setSelectedElementIds([]);
        setStatusMessage(`已選取 ${ids.length} 個支承節點`);
      } else if (kind.type === 'role') {
        const ids = model.elements.filter((e) => e.role === kind.role).map((e) => e.id);
        setSelectedNodeIds([]);
        setSelectedElementIds(ids);
        setStatusMessage(`已選取 ${ids.length} 根 ${kind.role.toUpperCase()} 桿件`);
      } else if (kind.type === 'story') {
        const ids = model.nodes
          .filter((n) => Math.abs(n.z - kind.z) < 0.12)
          .map((n) => n.id);
        setSelectedNodeIds(ids);
        setSelectedElementIds([]);
        setStatusMessage(`已選取 Z=${kind.z}m 樓層共 ${ids.length} 個節點`);
      }
    },
    [model.nodes, model.elements]
  );

  // CAD Keyboard Shortcuts: Ctrl+Z (Undo), Ctrl+Y (Redo), Delete, Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !isEditingText) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !isEditingText) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (e.key === 'Escape') {
        if (pendingStartNodeId) {
          setPendingStartNodeId(null);
          setStatusMessage('已取消目前拉桿起點');
        } else if (activeCommand === 'create_element') {
          setActiveCommand('select');
          setStatusMessage('已返回選取模式 (Select)');
        } else if (selectedNodeIds.length > 0 || selectedElementIds.length > 0) {
          setSelectedNodeIds([]);
          setSelectedElementIds([]);
          setStatusMessage('已清除選取');
        }
        return;
      }
      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        !isEditingText &&
        (selectedNodeIds.length > 0 || selectedElementIds.length > 0)
      ) {
        e.preventDefault();
        handleDeleteSelected();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    handleDeleteSelected,
    pendingStartNodeId,
    activeCommand,
    selectedNodeIds.length,
    selectedElementIds.length,
  ]);

  const handleResetDefaults = () => {
    commitModelChange(DEFAULT_MODEL_3D, '已重設為預設 3F RC 空間剛架模型');
    setActiveRecordId(null);
    setActiveRecordName('');
    setActiveModeIndex(0);
    setSelectedElementIds([]);
    setSelectedNodeIds([]);
    setPendingStartNodeId(null);
    showToast('已重設為預設 3F RC 空間剛架模型');
  };

  const handleExportWord = async () => {
    if (!result) {
      showToast('目前尚無有效分析結果，無法匯出計算書');
      return;
    }
    try {
      setExportingWord(true);
      await exportFem3DWordReport(model, result, activeRecordName || model.title);
      void logUsageEvent({
        action: 'export_word',
        moduleId: 'fem3d',
        detail: `匯出 3D FEM 分析計算書 Word（${activeRecordName || model.title}）`,
      });
      showToast('已匯出 3D 結構動力計算書 Word (.docx，含 300 DPI 圖表)');
    } catch {
      showToast('Word 計算書匯出失敗，請重試');
    } finally {
      setExportingWord(false);
    }
  };

  const handleExportPdf = async () => {
    if (!result) {
      showToast('目前尚無有效分析結果，無法匯出計算書');
      return;
    }
    try {
      setExportingPdf(true);
      await exportFem3DPdfReport(model, result, activeRecordName || model.title);
      void logUsageEvent({
        action: 'export_pdf',
        moduleId: 'fem3d',
        detail: `匯出 3D FEM 分析計算書 PDF（${activeRecordName || model.title}）`,
      });
      showToast('已匯出 3D 結構動力計算書 PDF (.pdf，含 300 DPI 圖表)');
    } catch {
      showToast('PDF 計算書匯出失敗，請重試');
    } finally {
      setExportingPdf(false);
    }
  };

  const openSaveModal = () => {
    const existing = savedRecords.find((r) => r.id === activeRecordId);
    setDraftName(activeRecordName || model.title || '3D 空間結構模型');
    setDraftNotes(existing?.notes ?? model.description ?? '');
    setSaveModalOpen(true);
  };

  const handleConfirmSave = async (asNew: boolean) => {
    const name = draftName.trim() || model.title || '3D 空間結構模型';
    const now = Date.now();
    const existing =
      !asNew && activeRecordId ? savedRecords.find((r) => r.id === activeRecordId) : undefined;
    const id = existing ? existing.id : createFem3DRecordId();

    const record: SavedFem3DRecord = {
      id,
      name,
      notes: draftNotes.trim() || undefined,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      model,
      summary: {
        nodeCount: model.nodes.length,
        elementCount: model.elements.length,
        t1Sec: result?.modes[0]?.periodSec ?? 0,
        baseShearXKN: result?.spectrumSummary.VdynScaledX_KN ?? 0,
        locationLabel:
          result?.spectrumSummary.locationLabel ||
          `${model.spectrumConfig.city}${model.spectrumConfig.district}`,
        unitSystem: model.unitSystem,
      },
    };

    await saveFem3DRecord(record);
    const updated = await listFem3DRecords();
    setSavedRecords(updated);
    onRecordsChanged?.(updated);
    setActiveRecordId(id);
    setActiveRecordName(name);
    setSaveModalOpen(false);
    void logUsageEvent({
      action: 'save_record',
      moduleId: 'fem3d',
      detail: `${existing ? '更新' : '儲存'} 3D 模型「${name}」`,
    });
    showToast(existing ? `已更新專案「${name}」` : `已儲存專案「${name}」`);
  };

  const handleQuickSaveRecord = async (nameInput: string) => {
    const name = nameInput.trim() || model.title || '3D 空間結構模型';
    const now = Date.now();
    const id = createFem3DRecordId();
    const record: SavedFem3DRecord = {
      id,
      name,
      notes: model.description || undefined,
      createdAt: now,
      updatedAt: now,
      model,
      summary: {
        nodeCount: model.nodes.length,
        elementCount: model.elements.length,
        t1Sec: result?.modes[0]?.periodSec ?? 0,
        baseShearXKN: result?.spectrumSummary.VdynScaledX_KN ?? 0,
        locationLabel:
          result?.spectrumSummary.locationLabel ||
          `${model.spectrumConfig.city}${model.spectrumConfig.district}`,
        unitSystem: model.unitSystem,
      },
    };
    await saveFem3DRecord(record);
    const updated = await listFem3DRecords();
    setSavedRecords(updated);
    onRecordsChanged?.(updated);
    setActiveRecordId(id);
    setActiveRecordName(name);
    showToast(`已儲存專案「${name}」`);
  };

  const handleLoadRecord = (rec: SavedFem3DRecord) => {
    commitModelChange(rec.model, `已載入專案「${rec.name}」`);
    setActiveRecordId(rec.id);
    setActiveRecordName(rec.name);
    setActiveModeIndex(0);
    setSelectedElementIds([]);
    setSelectedNodeIds([]);
    setPendingStartNodeId(null);
    setActiveTab('viewport');
    showToast(`已載入專案「${rec.name}」`);
  };

  const handleDeleteRecord = async (id: string) => {
    await deleteFem3DRecord(id);
    const updated = await listFem3DRecords();
    setSavedRecords(updated);
    onRecordsChanged?.(updated);
    if (activeRecordId === id) {
      setActiveRecordId(null);
      setActiveRecordName('');
    }
    showToast('已刪除 3D 結構專案');
  };

  const handleAnimateModeIn3D = (modeIdx: number) => {
    setActiveModeIndex(modeIdx);
    setDisplayMode('modal');
    setActiveTab('viewport');
  };

  const handleInspectElementIn3D = (elementId: string) => {
    setSelectedNodeIds([]);
    setSelectedElementIds([elementId]);
    setDisplayMode('contour');
    setActiveTab('viewport');
  };

  const isTf = model.unitSystem === 'tf-m';
  const fUnit = isTf ? 'tf' : 'kN';
  const fScale = isTf ? 1 / TF_DIV : 1;

  const formatDate = (ts: number) =>
    new Date(ts).toLocaleDateString('zh-TW', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });

  const cadBtnCls =
    'inline-flex items-center gap-1.5 rounded-[4px] border border-slate-300 bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-800 transition-colors hover:border-blue-500 hover:text-blue-700 disabled:opacity-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6] dark:hover:text-[#38bdf8] whitespace-nowrap shrink-0 cursor-pointer';

  const cadBtnSmCls =
    'inline-flex items-center gap-1 rounded-[4px] border border-slate-300 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700 transition-colors hover:border-blue-500 hover:text-blue-700 disabled:opacity-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6] dark:hover:text-[#38bdf8] whitespace-nowrap shrink-0 cursor-pointer';

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 lg:h-screen lg:overflow-hidden dark:bg-[#090c10] dark:text-[#f1f5f9]">
      {/* Row 1: Top Technical CAD Header (48px) */}
      <header className="no-print sticky top-0 z-40 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 pt-safe px-safe sm:px-4 dark:border-[#212c3d] dark:bg-[#0f141c]">
        {/* Left: Back + Brand + Version */}
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBackHome}
            title="返回工程計算平台首頁"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-[4px] border border-slate-300 bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-700 transition-colors hover:border-blue-500 hover:text-slate-950 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#8494a7] dark:hover:border-[#3b82f6] dark:hover:text-[#f1f5f9] whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="h-3 w-3 shrink-0" />
            <span className="hidden sm:inline">主頁</span>
          </button>

          <div className="flex min-w-0 items-center gap-2">
            <div className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-[4px] bg-[#2563eb] text-white">
              <Box className="h-3.5 w-3.5" />
            </div>
            <span className="truncate text-[13px] font-bold tracking-tight text-slate-950 dark:text-[#f1f5f9] whitespace-nowrap">
              3D 空間有限元素與反應譜
            </span>
            <button
              type="button"
              onClick={onOpenVersionModal}
              title={`目前版本 ${versionInfo.currentVersion}（點擊檢視版本紀錄）`}
              className="hidden shrink-0 rounded-[3px] bg-sky-500/12 px-1.5 py-0.5 font-mono text-[11px] font-medium text-sky-700 transition-colors hover:bg-sky-500/20 sm:inline dark:bg-[#38bdf8]/10 dark:text-[#38bdf8] dark:hover:bg-[#38bdf8]/20 whitespace-nowrap cursor-pointer"
            >
              {versionInfo.currentVersion}
            </button>
          </div>
        </div>

        {/* Center: Full-Height Main Navigation Tabs */}
        <nav className="hidden h-full items-stretch md:flex">
          {(
            [
              { id: 'viewport', label: '3D 互動模型' },
              { id: 'spectrum', label: '模態與反應譜' },
              { id: 'forces', label: '樓層與內力表' },
              { id: 'saved', label: `已儲存專案（${savedRecords.length}）` },
            ] as Array<{ id: Fem3DActiveTab; label: string }>
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center border-b-2 px-3.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-[#2563eb] bg-gradient-to-b from-transparent via-transparent to-blue-500/10 text-slate-950 dark:border-[#38bdf8] dark:to-[#38bdf8]/10 dark:text-[#f1f5f9]'
                    : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Right: CAD Header Actions */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={openSaveModal}
            className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#2563eb] bg-[#2563eb] px-2.5 py-1 font-mono text-[11px] font-semibold text-white transition-colors hover:bg-blue-500 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="h-3 w-3 shrink-0" />
            <span>儲存專案</span>
          </button>

          <button
            type="button"
            onClick={onExportManual}
            disabled={exportingManual}
            className={`hidden sm:inline-flex ${cadBtnCls}`}
          >
            <BookOpen className="h-3 w-3 text-blue-600 dark:text-[#38bdf8]" />
            <span>{exportingManual ? '產生中…' : '說明書'}</span>
          </button>

          <div className="hidden lg:inline-flex">
            <PWAInstallButton compact />
          </div>

          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => onOpenContentAdmin('version')}
                className={`hidden xl:inline-flex ${cadBtnCls}`}
              >
                <FileEdit className="h-3 w-3 text-blue-600 dark:text-[#38bdf8]" />
                <span>說明後台</span>
              </button>
              <button
                type="button"
                onClick={onOpenAllowlistModal}
                className={`hidden md:inline-flex ${cadBtnCls}`}
              >
                <Shield className="h-3 w-3 text-blue-600 dark:text-[#38bdf8]" />
                <span>白名單{pendingRequestCount > 0 ? ` (${pendingRequestCount})` : ''}</span>
              </button>
            </>
          )}

          {user?.email && (
            <button
              type="button"
              onClick={() => void signOut()}
              title={`目前登入：${user.email}（點擊登出）`}
              className="inline-flex items-center gap-1 rounded-[4px] border border-red-300 bg-red-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-500/30 dark:bg-red-500/15 dark:text-[#fca5a5] dark:hover:bg-red-500/25 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="h-3 w-3 shrink-0" />
              <span className="hidden sm:inline">登出</span>
            </button>
          )}
        </div>
      </header>

      {/* Row 2: Compact Model Summary & Export Strip */}
      <div className="no-print flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/90 px-3 py-1.5 font-mono text-[11px] sm:px-4 dark:border-[#212c3d] dark:bg-[#0b0f15]">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-slate-600 dark:text-[#8494a7]">
          <span className="font-sans text-[11px] font-semibold text-slate-900 dark:text-[#f1f5f9]">
            {activeRecordName || model.title}
          </span>
          <span className="tabular-nums">
            節點/桿件:{' '}
            <strong className="font-semibold text-slate-900 dark:text-[#f1f5f9]">
              {model.nodes.length} N / {model.elements.length} E
            </strong>
          </span>
          {result && (
            <>
              <span className="hidden sm:inline tabular-nums">
                縮聚自由度:{' '}
                <strong className="font-semibold text-slate-900 dark:text-[#f1f5f9]">
                  {result.freeDofs} DOF ({result.masterMassDofs} Dyn
                  {(result.activeRigidDiaphragms ?? 0) > 0
                    ? ` · ${result.activeRigidDiaphragms} Diaphragms`
                    : ''}
                  )
                </strong>
              </span>
              <span className="tabular-nums">
                求解時間:{' '}
                <strong className="font-semibold text-blue-700 dark:text-[#38bdf8]">
                  {result.solveTimeMs.toFixed(0)} ms
                </strong>
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleExportWord()}
            disabled={!result || exportingWord || exportingPdf}
            className={cadBtnSmCls}
          >
            {exportingWord ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <FileDown className="h-3 w-3 text-blue-600 dark:text-[#38bdf8]" />
            )}
            <span>{exportingWord ? '產生 Word…' : '匯出 Word'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={!result || exportingPdf || exportingWord}
            className={cadBtnSmCls}
          >
            {exportingPdf ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <FileText className="h-3 w-3 text-rose-600 dark:text-rose-400" />
            )}
            <span>{exportingPdf ? '產生 PDF…' : '匯出 PDF'}</span>
          </button>

          <button type="button" onClick={handleResetDefaults} className={cadBtnSmCls}>
            <RotateCcw className="h-3 w-3" />
            <span>重設模型</span>
          </button>

          <button
            type="button"
            onClick={onToggleDark}
            aria-label={isDark ? '切換為淺色模式' : '切換為深色模式'}
            className={cadBtnSmCls}
          >
            {isDark ? (
              <Sun className="h-3 w-3 text-amber-400" />
            ) : (
              <Moon className="h-3 w-3 text-slate-600" />
            )}
            <span>{isDark ? '切換淺色' : '切換深色'}</span>
          </button>
        </div>
      </div>

      {/* Main Edge-to-Edge CAD Content Area */}
      {activeTab === 'saved' ? (
        <main className="flex-1 overflow-y-auto bg-slate-50 px-4 py-6 pb-24 md:pb-8 dark:bg-[#090c10]">
          <section className="mx-auto max-w-[1280px] space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-[#f1f5f9]">
                  已儲存之 3D 空間有限元素專案
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8494a7]">
                  所有 3D 結構幾何、斷面參數與台灣反應譜設定皆自動儲存於本機瀏覽器
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-[#8494a7]">
                共 {savedRecords.length} 筆
              </span>
            </div>

            {savedRecords.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-slate-300 bg-white px-6 py-14 text-center dark:border-[#212c3d] dark:bg-[#0f141c]">
                <Database className="h-8 w-8 text-slate-400 dark:text-[#4c5d73]" />
                <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-[#f1f5f9]">
                  尚未儲存任何 3D 結構專案
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-[#8494a7]">
                  建立或調整好 3D 結構與台灣耐震反應譜條件後，點擊右上角「儲存專案」即可保存供後續比較。
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-md border border-slate-200 bg-white dark:border-[#212c3d] dark:bg-[#0f141c]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-[#212c3d] dark:bg-[#0b0f15] dark:text-[#8494a7]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">專案名稱</th>
                      <th className="px-3 py-3 font-semibold">工址震區</th>
                      <th className="px-3 py-3 text-right font-semibold">模型規模</th>
                      <th className="px-3 py-3 text-right font-semibold">基本週期 T1</th>
                      <th className="px-3 py-3 text-right font-semibold">X 向基底剪力</th>
                      <th className="hidden px-3 py-3 text-right font-semibold md:table-cell">
                        更新日期
                      </th>
                      <th className="px-4 py-3 text-right font-semibold">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-[#212c3d]">
                    {savedRecords.map((rec) => {
                      const recIsTf = rec.summary.unitSystem === 'tf-m';
                      const shearDisp = recIsTf
                        ? `${(rec.summary.baseShearXKN / TF_DIV).toFixed(1)} tf`
                        : `${rec.summary.baseShearXKN.toFixed(1)} kN`;
                      return (
                        <tr
                          key={rec.id}
                          className={`transition-colors hover:bg-slate-50 dark:hover:bg-[#151c27] ${
                            activeRecordId === rec.id
                              ? 'bg-blue-50/40 dark:bg-[#2563eb]/10'
                              : ''
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900 dark:text-[#f1f5f9]">
                              {rec.name}
                            </div>
                            {rec.notes && (
                              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8494a7] line-clamp-1">
                                {rec.notes}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-slate-600 dark:text-[#8494a7]">
                            {rec.summary.locationLabel}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-[#8494a7]">
                            {rec.summary.nodeCount}N / {rec.summary.elementCount}E
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-[#f1f5f9]">
                            {rec.summary.t1Sec.toFixed(3)} s
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-[#38bdf8]">
                            {shearDisp}
                          </td>
                          <td className="hidden px-3 py-3 text-right font-mono tabular-nums text-slate-500 md:table-cell dark:text-[#8494a7]">
                            {formatDate(rec.updatedAt)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleLoadRecord(rec)}
                                className="inline-flex min-h-[30px] items-center gap-1 rounded-[4px] border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#38bdf8] dark:hover:border-[#3b82f6] cursor-pointer"
                              >
                                <FolderOpen className="h-3.5 w-3.5" />
                                <span>載入</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteRecord(rec.id)}
                                aria-label={`刪除專案 ${rec.name}`}
                                className="inline-flex min-h-[30px] items-center justify-center rounded-[4px] border border-slate-200 px-2 py-1 text-slate-500 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-[#212c3d] dark:text-[#8494a7] dark:hover:border-red-500/40 dark:hover:bg-red-500/15 dark:hover:text-[#fca5a5] cursor-pointer"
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
        </main>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Row 3: Full-Width MIDAS Gen Ribbon Bar */}
          <div className="no-print shrink-0">
            <MidasRibbonBar
              model={model}
              activeRibbonTab={activeRibbonTab}
              onChangeRibbonTab={setActiveRibbonTab}
              activeCommand={activeCommand}
              onSelectCommand={handleSelectCommand}
              selectedNodeCount={selectedNodeIds.length}
              selectedElementCount={selectedElementIds.length}
              canUndo={historyPast.length > 0}
              canRedo={historyFuture.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onDeleteSelected={handleDeleteSelected}
              onQuickAssignSupport={handleQuickAssignSupport}
              onQuickSelect={handleQuickSelect}
              renderStyle={renderStyle}
              onToggleRenderStyle={() =>
                setRenderStyle((s) => (s === 'solid' ? 'wireframe' : 'solid'))
              }
              showNodeLabels={showNodeLabels}
              onToggleNodeLabels={() => setShowNodeLabels((v) => !v)}
              showElementLabels={showElementLabels}
              onToggleElementLabels={() => setShowElementLabels((v) => !v)}
              onTriggerCamera={(preset) =>
                setCameraRequest((prev) => ({ preset, seq: (prev?.seq ?? 0) + 1 }))
              }
              mainWorkspaceTab={activeTab as MainWorkspaceTab}
              onChangeMainWorkspaceTab={(tab) => setActiveTab(tab)}
              displayMode={displayMode}
              onChangeDisplayMode={setDisplayMode}
            />
          </div>

          {/* Row 4: Edge-to-Edge CAD Viewport Grid (Left Docked Sidebar + Center 3D Canvas Stage) */}
          <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[304px_minmax(0,1fr)] xl:grid-cols-[316px_minmax(0,1fr)]">
            {/* Left Docked CAD Sidebar */}
            <aside className="no-print flex min-h-0 flex-col border-b border-slate-200 bg-white lg:border-r lg:border-b-0 dark:border-[#212c3d] dark:bg-[#0f141c]">
              {/* Dual Tab Switcher: Works Tree | Command Dialog */}
              <div className="grid shrink-0 grid-cols-2 border-b border-slate-200 bg-slate-100 text-[11px] font-semibold dark:border-[#212c3d] dark:bg-[#0a0d13]">
                <button
                  type="button"
                  onClick={() => setLeftSidebarTab('works')}
                  className={`inline-flex items-center justify-center gap-1.5 border-b-2 px-3 py-2 transition-colors cursor-pointer ${
                    leftSidebarTab === 'works'
                      ? 'border-[#2563eb] bg-white text-[#2563eb] dark:border-[#38bdf8] dark:bg-[#0f141c] dark:text-[#38bdf8]'
                      : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
                  }`}
                >
                  <FolderTree className="h-3.5 w-3.5" />
                  Works 工程樹
                </button>
                <button
                  type="button"
                  onClick={() => setLeftSidebarTab('command')}
                  className={`inline-flex items-center justify-center gap-1.5 border-b-2 px-3 py-2 transition-colors cursor-pointer ${
                    leftSidebarTab === 'command'
                      ? 'border-[#2563eb] bg-white text-[#2563eb] dark:border-[#38bdf8] dark:bg-[#0f141c] dark:text-[#38bdf8]'
                      : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
                  }`}
                >
                  <Sliders className="h-3.5 w-3.5" />
                  指令面板
                </button>
              </div>

              {/* Scrollable Dock Body */}
              <div className="max-h-[440px] flex-1 overflow-y-auto p-3.5 lg:max-h-none">
                {leftSidebarTab === 'works' ? (
                  <MidasWorksTree
                    model={model}
                    result={result}
                    selectedNodeIds={selectedNodeIds}
                    selectedElementIds={selectedElementIds}
                    onChangeSelection={(nIds, eIds) => {
                      setSelectedNodeIds(nIds);
                      setSelectedElementIds(eIds);
                    }}
                    onOpenCommand={handleSelectCommand}
                  />
                ) : (
                  <MidasCommandDialog
                    command={activeCommand}
                    model={model}
                    selectedNodeIds={selectedNodeIds}
                    selectedElementIds={selectedElementIds}
                    pendingStartNodeId={pendingStartNodeId}
                    createElSettings={createElSettings}
                    onChangeCreateElSettings={setCreateElSettings}
                    onClearPendingStartNode={() => setPendingStartNodeId(null)}
                    onApplyModelOp={handleApplyModelOp}
                    onChangeModel={commitModelChange}
                    onChangeSelection={(nIds, eIds) => {
                      setSelectedNodeIds(nIds);
                      setSelectedElementIds(eIds);
                    }}
                    onOpenCommand={handleSelectCommand}
                    onDeleteSelected={handleDeleteSelected}
                    savedRecords={savedRecords}
                    onSaveRecord={(name) => void handleQuickSaveRecord(name)}
                    onLoadRecord={handleLoadRecord}
                    onDeleteRecord={(id) => void handleDeleteRecord(id)}
                    onToast={showToast}
                  />
                )}
              </div>
            </aside>

            {/* Right Primary 3D Canvas / Analysis Stage */}
            <main className="flex min-h-0 min-w-0 flex-col bg-slate-100 dark:bg-[#090c10]">
              {/* Inline Solver Error / Warning Strip (Only rendered when present) */}
              {error && (
                <div className="flex shrink-0 items-center gap-2.5 border-b border-rose-300 bg-rose-50 px-4 py-2 text-xs text-rose-900 dark:border-red-500/35 dark:bg-red-950/50 dark:text-red-200">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-red-400" />
                  <span className="font-bold">3D 模型無法求解：</span>
                  <span className="truncate">{error}</span>
                </div>
              )}

              {result && result.warnings.length > 0 && (
                <div className="flex shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50/90 px-4 py-1.5 text-[11px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/35 dark:text-amber-200">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span className="truncate">{result.warnings.join(' · ')}</span>
                </div>
              )}

              <section className="flex min-h-0 flex-1 flex-col">
                {activeTab === 'viewport' ? (
                  <Viewport3D
                    model={model}
                    result={result}
                    isDark={isDark}
                    displayMode={displayMode}
                    onChangeDisplayMode={setDisplayMode}
                    activeModeIndex={activeModeIndex}
                    onChangeActiveModeIndex={setActiveModeIndex}
                    activeLoadCase={activeLoadCase}
                    onChangeActiveLoadCase={setActiveLoadCase}
                    selectedElementIds={selectedElementIds}
                    selectedNodeIds={selectedNodeIds}
                    onChangeSelection={(nIds, eIds) => {
                      setSelectedNodeIds(nIds);
                      setSelectedElementIds(eIds);
                    }}
                    activeTool={activeCommand === 'create_element' ? 'create_element' : 'select'}
                    pendingStartNodeId={pendingStartNodeId}
                    onClickNodeInCreateMode={handleClickNodeInCreateMode}
                    renderStyle={renderStyle}
                    showNodeLabels={showNodeLabels}
                    showElementLabels={showElementLabels}
                    cameraRequest={cameraRequest}
                    heightClassName="h-[500px] lg:h-full lg:min-h-[380px]"
                  />
                ) : result ? (
                  <div className="flex-1 overflow-y-auto p-4 sm:p-5">
                    {activeTab === 'spectrum' ? (
                      <Fem3DModalSpectrumView
                        result={result}
                        unitSystem={model.unitSystem}
                        activeModeIndex={activeModeIndex}
                        onAnimateModeIn3D={handleAnimateModeIn3D}
                      />
                    ) : (
                      <Fem3DForcesStoriesView
                        result={result}
                        unitSystem={model.unitSystem}
                        activeLoadCase={activeLoadCase}
                        onChangeActiveLoadCase={setActiveLoadCase}
                        onInspectElementIn3D={handleInspectElementIn3D}
                      />
                    )}
                  </div>
                ) : (
                  <div className="flex flex-1 items-center justify-center p-8 text-center text-xs text-slate-500 dark:text-[#8494a7]">
                    模型求解失敗，請檢查支承條件或幾何拓撲。
                  </div>
                )}
              </section>

              {/* Slim Functional Command Status & Unit Bar */}
              <div className="no-print flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-100/90 px-3 py-1 text-[11px] dark:border-[#212c3d] dark:bg-[#0b0f15]">
                <div className="min-w-0 truncate text-slate-600 dark:text-[#8494a7]">
                  {statusMessage}
                </div>
                <div className="flex shrink-0 items-center gap-3 font-mono text-[10px] text-slate-500 dark:text-[#8494a7]">
                  <span>
                    選取：{selectedNodeIds.length}N / {selectedElementIds.length}E
                  </span>
                  <div className="inline-flex rounded-[4px] border border-slate-300 bg-white p-0.5 dark:border-[#212c3d] dark:bg-[#0a0d13]">
                    {(['kN-m', 'tf-m'] as UnitSystem3D[]).map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => {
                          commitModelChange({ ...model, unitSystem: u }, `已切換單位制為 ${u}`);
                        }}
                        className={`rounded-[3px] px-1.5 py-0.5 font-bold cursor-pointer transition-colors ${
                          model.unitSystem === u
                            ? 'bg-[#2563eb] text-white'
                            : 'text-slate-500 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
                        }`}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </main>
          </div>

          {/* Row 5: Bottom Engineering KPI Stat Tiles Footer (Variation 2 Telemetry Dashboard) */}
          {result && (
            <footer className="grid shrink-0 grid-cols-2 gap-2.5 border-t border-slate-200 bg-white px-3 py-2.5 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] sm:px-4 md:pb-2.5 lg:grid-cols-4 dark:border-[#212c3d] dark:bg-[#0f141c]">
              <div className="flex flex-col justify-between rounded-[6px] border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#212c3d] dark:bg-[#151c27]">
                <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                  <span className="truncate">基本振動週期 T1</span>
                  <span className="hidden font-mono text-[10px] text-slate-400 sm:inline dark:text-[#4c5d73]">
                    1ST MODE
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="font-mono text-lg font-bold tabular-nums text-slate-950 sm:text-xl dark:text-[#f1f5f9]">
                    {(result.modes[0]?.periodSec ?? 0).toFixed(3)}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-[#4c5d73]">
                    s ({(result.modes[0]?.freqHz ?? 0).toFixed(2)} Hz)
                  </span>
                </div>
                <div className="mt-0.5 truncate font-mono text-[10.5px] text-slate-500 dark:text-[#8494a7]">
                  主導行為：{result.modes[0]?.dominantType ?? '—'}
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-[6px] border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#212c3d] dark:bg-[#151c27]">
                <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                  <span className="truncate">設計動力基底剪力 Vx / Vy</span>
                  <span className="hidden font-mono text-[10px] text-slate-400 sm:inline dark:text-[#4c5d73]">
                    BASE SHEAR
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="font-mono text-lg font-bold tabular-nums text-blue-700 sm:text-xl dark:text-[#38bdf8]">
                    {(result.spectrumSummary.VdynScaledX_KN * fScale).toFixed(1)} /{' '}
                    {(result.spectrumSummary.VdynScaledY_KN * fScale).toFixed(1)}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-[#4c5d73]">
                    {fUnit}
                  </span>
                </div>
                <div className="mt-0.5 truncate font-mono text-[10.5px] text-slate-500 dark:text-[#8494a7]">
                  §3.3 標定 {result.spectrumSummary.scaleFactorX.toFixed(2)}× /{' '}
                  {result.spectrumSummary.scaleFactorY.toFixed(2)}×
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-[6px] border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#212c3d] dark:bg-[#151c27]">
                <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                  <span className="truncate">最大層間變位角 (限值 5.0‰)</span>
                  <span className="hidden font-mono text-[10px] text-slate-400 sm:inline dark:text-[#4c5d73]">
                    DRIFT RATIO
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span
                    className={`font-mono text-lg font-bold tabular-nums sm:text-xl ${
                      result.maxDriftRatio <= 0.005
                        ? 'text-emerald-600 dark:text-[#10b981]'
                        : 'text-rose-600 dark:text-[#ef4444]'
                    }`}
                  >
                    {(result.maxDriftRatio * 1000).toFixed(2)}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-[#4c5d73]">
                    ‰
                  </span>
                </div>
                <div className="mt-0.5 truncate font-mono text-[10.5px] text-slate-500 dark:text-[#8494a7]">
                  {result.maxDriftRatio <= 0.005
                    ? '符合耐震規範層間變位限值'
                    : '超出 0.005 限值，建議提升側向勁度'}
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-[6px] border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#212c3d] dark:bg-[#151c27]">
                <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                  <span className="truncate">累計有效模態質量 ΣMx / ΣMy</span>
                  <span className="hidden font-mono text-[10px] text-slate-400 sm:inline dark:text-[#4c5d73]">
                    MASS PART.
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span
                    className={`font-mono text-lg font-bold tabular-nums sm:text-xl ${
                      result.passes90PctMassRule
                        ? 'text-slate-950 dark:text-[#f1f5f9]'
                        : 'text-amber-600 dark:text-[#f59e0b]'
                    }`}
                  >
                    {result.totalCumMassRatioX.toFixed(1)}% /{' '}
                    {result.totalCumMassRatioY.toFixed(1)}%
                  </span>
                </div>
                <div className="mt-0.5 truncate font-mono text-[10.5px] text-slate-500 dark:text-[#8494a7]">
                  {result.passes90PctMassRule
                    ? `已達規範 90%（共 ${result.modes.length} 階）`
                    : '未達 90%，可增加納入振態數'}
                </div>
              </div>
            </footer>
          )}
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="行動版分頁導覽"
        className="no-print fixed right-0 bottom-0 left-0 z-30 border-t border-slate-200 bg-white/95 pb-safe backdrop-blur-sm md:hidden dark:border-[#212c3d] dark:bg-[#0f141c]/95"
      >
        <div className="grid grid-cols-4">
          {(
            [
              { id: 'viewport', label: '3D 模型', Icon: Box },
              { id: 'spectrum', label: '模態譜', Icon: Activity },
              { id: 'forces', label: '內力表', Icon: Table2 },
              { id: 'saved', label: '專案庫', Icon: Database },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium ${
                  active
                    ? 'text-blue-600 dark:text-[#38bdf8]'
                    : 'text-slate-500 dark:text-[#8494a7]'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Save Project Modal */}
      {saveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          onClick={() => setSaveModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="fem3d-save-modal-title"
        >
          <div
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white shadow-2xl dark:border-[#212c3d] dark:bg-[#0f141c]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-[#212c3d]">
              <div className="flex items-center gap-2">
                <Box className="h-4 w-4 text-blue-600 dark:text-[#38bdf8]" />
                <h3
                  id="fem3d-save-modal-title"
                  className="text-sm font-bold text-slate-950 dark:text-[#f1f5f9]"
                >
                  儲存 3D 結構分析專案
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:text-[#8494a7] dark:hover:bg-[#151c27]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 p-5 text-xs">
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-[#8494a7]">
                  專案名稱
                </label>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="w-full rounded-[4px] border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#3b82f6] focus:outline-none dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]"
                  placeholder="例如：台北市信義區 5F 鋼構退縮大樓反應譜分析"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-[#8494a7]">
                  工程備註（選填）
                </label>
                <textarea
                  rows={3}
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                  className="w-full rounded-[4px] border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#3b82f6] focus:outline-none dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]"
                  placeholder="例如：檢核偏心斜撐對第 1 階扭轉振態與層間變位角之影響"
                />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-[#212c3d]">
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="min-h-[34px] rounded-[4px] border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#8494a7] dark:hover:text-[#f1f5f9] cursor-pointer"
              >
                取消
              </button>
              {activeRecordId && (
                <button
                  type="button"
                  onClick={() => void handleConfirmSave(true)}
                  className="min-h-[34px] rounded-[4px] border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-[#3b82f6]/50 dark:bg-[#2563eb]/15 dark:text-[#38bdf8] cursor-pointer"
                >
                  另存新案
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleConfirmSave(false)}
                className="min-h-[34px] rounded-[4px] bg-[#2563eb] px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
              >
                {activeRecordId ? '更新專案' : '儲存'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
