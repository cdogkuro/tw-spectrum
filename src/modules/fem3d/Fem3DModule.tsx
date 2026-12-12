import React, { useEffect, useMemo, useState } from 'react';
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
  Loader2,
  LogOut,
  Moon,
  RotateCcw,
  Save,
  Shield,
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
import { Fem3DParameterPanel } from './components/Fem3DParameterPanel';
import {
  Fem3DForcesStoriesView,
  Fem3DModalSpectrumView,
} from './components/Fem3DResultsView';
import { Viewport3D, type ViewportDisplayMode } from './components/Viewport3D';
import { DEFAULT_MODEL_3D } from './data/fem3dPresets';
import { runFem3DAnalysis } from './engine/fem3dSolver';
import {
  createFem3DRecordId,
  deleteFem3DRecord,
  listFem3DRecords,
  loadFem3DDraft,
  saveFem3DDraft,
  saveFem3DRecord,
} from './storage/fem3dStorage';
import type {
  LoadCaseKey3D,
  Model3D,
  SavedFem3DRecord,
} from './types/fem3d';
import {
  exportFem3DPdfReport,
  exportFem3DWordReport,
} from './utils/fem3dReportExport';

type Fem3DActiveTab = 'viewport' | 'spectrum' | 'forces' | 'saved';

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
  const [displayMode, setDisplayMode] = useState<ViewportDisplayMode>('modal');
  const [activeModeIndex, setActiveModeIndex] = useState<number>(0);
  const [activeLoadCase, setActiveLoadCase] = useState<LoadCaseKey3D>('combo_xy');
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const [model, setModel] = useState<Model3D>(() => {
    const draft = loadFem3DDraft();
    return draft?.model ?? DEFAULT_MODEL_3D;
  });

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
            setActiveRecordId(target.id);
            setActiveRecordName(target.name);
            setActiveTab('viewport');
            setActiveModeIndex(0);
            setSelectedElementId(null);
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

  const handleDirectModelChange = (next: Model3D) => {
    setModel(next);
  };

  const handleResetDefaults = () => {
    setModel(DEFAULT_MODEL_3D);
    setActiveRecordId(null);
    setActiveRecordName('');
    setActiveModeIndex(0);
    setSelectedElementId(null);
    setSelectedNodeId(null);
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
    setModel(rec.model);
    setActiveRecordId(rec.id);
    setActiveRecordName(rec.name);
    setActiveModeIndex(0);
    setSelectedElementId(null);
    setSelectedNodeId(null);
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
    setSelectedElementId(elementId);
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

  return (
    <>
      {/* Top Bar Contract: 3 clean single-line zones */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 pt-safe px-safe backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6">
          {/* Zone 1: Back Home + Brand */}
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={onBackHome}
              title="返回工程計算平台首頁"
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">主頁</span>
            </button>
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white dark:bg-sky-500">
              <Box className="h-4 w-4" />
            </div>
            <span className="truncate text-sm font-bold tracking-tight text-slate-950 sm:text-base dark:text-white whitespace-nowrap">
              3D 空間有限元素與反應譜
            </span>
            <button
              type="button"
              onClick={onOpenVersionModal}
              title={`目前版本 ${versionInfo.currentVersion}（點擊檢視版本紀錄）`}
              className="hidden shrink-0 font-mono text-xs font-semibold text-slate-500 underline-offset-4 transition-colors hover:text-blue-700 hover:underline sm:inline dark:text-slate-400 dark:hover:text-sky-300 whitespace-nowrap"
            >
              {versionInfo.currentVersion}
            </button>
          </div>

          {/* Zone 2: Clean Single-Line Navigation Links */}
          <nav className="hidden items-center gap-6 text-sm font-medium md:flex">
            {(
              [
                { id: 'viewport', label: '3D 互動模型' },
                { id: 'spectrum', label: '模態與反應譜' },
                { id: 'forces', label: '樓層與內力表' },
                { id: 'saved', label: `已儲存專案（${savedRecords.length}）` },
              ] as Array<{ id: Fem3DActiveTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[40px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === tab.id
                    ? 'border-blue-600 text-slate-950 dark:border-sky-400 dark:text-white'
                    : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Save Primary Action */}
          <div className="flex shrink-0 items-center">
            <button
              type="button"
              onClick={openSaveModal}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:bg-sky-600 dark:hover:bg-sky-500 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="h-4 w-4 shrink-0" />
              <span>儲存專案</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="mx-auto max-w-[1440px] px-4 pt-4 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] sm:px-6 md:pb-8">
        {/* Workspace Utility Strip */}
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-800 dark:text-slate-200">
              {activeRecordName || model.title}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {model.nodes.length} 節點 / {model.elements.length} 桿件
            </span>
            {result && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {result.freeDofs} 自由度（{result.masterMassDofs} 動力縮聚自由度
                  {(result.activeRigidDiaphragms ?? 0) > 0
                    ? ` · ${result.activeRigidDiaphragms} 層剛性橫隔版`
                    : ''}
                  ）
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  求解 {result.solveTimeMs.toFixed(0)} ms
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExportWord()}
              disabled={!result || exportingWord || exportingPdf}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500 whitespace-nowrap cursor-pointer"
            >
              {exportingWord ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileDown className="h-3.5 w-3.5" />
              )}
              <span>{exportingWord ? '產生 Word…' : '匯出 Word'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportPdf()}
              disabled={!result || exportingPdf || exportingWord}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-50 dark:bg-rose-600 dark:hover:bg-rose-500 whitespace-nowrap cursor-pointer"
            >
              {exportingPdf ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileText className="h-3.5 w-3.5" />
              )}
              <span>{exportingPdf ? '產生 PDF…' : '匯出 PDF'}</span>
            </button>

            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>重設模型</span>
            </button>

            <button
              type="button"
              onClick={onToggleDark}
              aria-label={isDark ? '切換為淺色模式' : '切換為深色模式'}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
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
              onClick={onExportManual}
              disabled={exportingManual}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <BookOpen className="h-4 w-4 text-blue-600 dark:text-sky-400" />
              <span>{exportingManual ? '產生中…' : '說明書'}</span>
            </button>

            <PWAInstallButton />

            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenContentAdmin('version')}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap cursor-pointer"
                >
                  <FileEdit className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                  <span>說明後台</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenAllowlistModal}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 whitespace-nowrap cursor-pointer"
                >
                  <Shield className="h-3.5 w-3.5" />
                  <span>白名單{pendingRequestCount > 0 ? ` (${pendingRequestCount})` : ''}</span>
                </button>
              </>
            )}

            {user?.email && (
              <button
                type="button"
                onClick={() => void signOut()}
                title={`目前登入：${user.email}（點擊登出）`}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>登出</span>
              </button>
            )}
          </div>
        </div>

        {/* Main Content Area */}
        {activeTab === 'saved' ? (
          <section className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  已儲存之 3D 空間有限元素專案
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  所有 3D 結構幾何、斷面參數與台灣反應譜設定皆自動儲存於本機瀏覽器
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                共 {savedRecords.length} 筆
              </span>
            </div>

            {savedRecords.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900">
                <Database className="h-8 w-8 text-slate-400 dark:text-slate-500" />
                <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  尚未儲存任何 3D 結構專案
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  建立或調整好 3D 結構與台灣耐震反應譜條件後，點擊右上角「儲存專案」即可保存供後續比較。
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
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
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {savedRecords.map((rec) => {
                      const recIsTf = rec.summary.unitSystem === 'tf-m';
                      const shearDisp = recIsTf
                        ? `${(rec.summary.baseShearXKN / TF_DIV).toFixed(1)} tf`
                        : `${rec.summary.baseShearXKN.toFixed(1)} kN`;
                      return (
                        <tr
                          key={rec.id}
                          className={`transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                            activeRecordId === rec.id
                              ? 'bg-blue-50/40 dark:bg-sky-950/25'
                              : ''
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {rec.name}
                            </div>
                            {rec.notes && (
                              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                                {rec.notes}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-slate-600 dark:text-slate-300">
                            {rec.summary.locationLabel}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {rec.summary.nodeCount}N / {rec.summary.elementCount}E
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                            {rec.summary.t1Sec.toFixed(3)} s
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                            {shearDisp}
                          </td>
                          <td className="hidden px-3 py-3 text-right font-mono tabular-nums text-slate-500 md:table-cell dark:text-slate-400">
                            {formatDate(rec.updatedAt)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleLoadRecord(rec)}
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 cursor-pointer"
                              >
                                <FolderOpen className="h-3.5 w-3.5" />
                                <span>載入</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteRecord(rec.id)}
                                aria-label={`刪除專案 ${rec.name}`}
                                className="inline-flex min-h-[32px] items-center justify-center rounded-md border border-slate-200 px-2 py-1 text-slate-500 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-400 dark:hover:border-rose-800 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 cursor-pointer"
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
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[360px_minmax(0,1fr)] xl:grid-cols-[380px_minmax(0,1fr)]">
            {/* Left Parameter Panel */}
            <aside className="no-print">
              <Fem3DParameterPanel
                model={model}
                selectedNodeId={selectedNodeId}
                selectedElementId={selectedElementId}
                onChangeModel={handleDirectModelChange}
                onSelectNode={setSelectedNodeId}
                onSelectElement={setSelectedElementId}
                savedRecords={savedRecords}
                onSaveRecord={(name) => void handleQuickSaveRecord(name)}
                onLoadRecord={handleLoadRecord}
                onDeleteRecord={(id) => void handleDeleteRecord(id)}
                onToast={showToast}
              />
            </aside>

            {/* Right Analysis Workspace */}
            <section className="min-w-0 space-y-4">
              {/* Top 4-Card Engineering Telemetry Strip */}
              {result && (
                <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      基本振動週期 T1
                    </div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-white">
                        {(result.modes[0]?.periodSec ?? 0).toFixed(3)} s
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {(result.modes[0]?.freqHz ?? 0).toFixed(2)} Hz
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      主導行為：{result.modes[0]?.dominantType ?? '—'}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      設計動力基底剪力 Vx / Vy
                    </div>
                    <div className="mt-1 font-mono text-lg font-bold tabular-nums text-blue-700 dark:text-sky-400">
                      {(result.spectrumSummary.VdynScaledX_KN * fScale).toFixed(1)} /{' '}
                      {(result.spectrumSummary.VdynScaledY_KN * fScale).toFixed(1)}{' '}
                      <span className="text-xs font-semibold">{fUnit}</span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      §3.3 標定 {result.spectrumSummary.scaleFactorX.toFixed(2)}× /{' '}
                      {result.spectrumSummary.scaleFactorY.toFixed(2)}×
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      最大層間變位角（限值 5.0‰）
                    </div>
                    <div
                      className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                        result.maxDriftRatio <= 0.005
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {(result.maxDriftRatio * 1000).toFixed(2)} ‰
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {result.maxDriftRatio <= 0.005
                        ? '● 符合耐震規範層間變位限值'
                        : '✖ 超出 0.005 限值，建議提升側向勁度'}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      累計有效模態質量 ΣMx / ΣMy
                    </div>
                    <div
                      className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                        result.passes90PctMassRule
                          ? 'text-slate-950 dark:text-white'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {result.totalCumMassRatioX.toFixed(1)}% /{' '}
                      {result.totalCumMassRatioY.toFixed(1)}%
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {result.passes90PctMassRule
                        ? `● 已達規範 90%（共 ${result.modes.length} 階）`
                        : '未達 90%，可增加納入振態數'}
                    </div>
                  </div>
                </div>
              )}

              {/* Solver Error or Engineering Warnings */}
              {error && (
                <div className="flex items-start gap-3 rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
                  <div>
                    <div className="font-bold">3D 有限元素模型無法求解</div>
                    <p className="mt-1">{error}</p>
                  </div>
                </div>
              )}

              {result && result.warnings.length > 0 && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <ul className="space-y-0.5">
                    {result.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Active View */}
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
                  selectedElementId={selectedElementId}
                  onSelectElement={setSelectedElementId}
                  selectedNodeId={selectedNodeId}
                  onSelectNode={setSelectedNodeId}
                />
              ) : result ? (
                activeTab === 'spectrum' ? (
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
                )
              ) : null}
            </section>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="行動版分頁導覽"
        className="no-print fixed right-0 bottom-0 left-0 z-30 border-t border-slate-200 bg-white/95 pb-safe backdrop-blur-sm md:hidden dark:border-slate-800 dark:bg-slate-950/95"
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
                    ? 'text-blue-600 dark:text-sky-400'
                    : 'text-slate-500 dark:text-slate-400'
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setSaveModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="fem3d-save-modal-title"
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Box className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                <h3
                  id="fem3d-save-modal-title"
                  className="text-sm font-bold text-slate-950 dark:text-white"
                >
                  儲存 3D 結構分析專案
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 p-5 text-xs">
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                  專案名稱
                </label>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  placeholder="例如：台北市信義區 5F 鋼構退縮大樓反應譜分析"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                  工程備註（選填）
                </label>
                <textarea
                  rows={3}
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  placeholder="例如：檢核偏心斜撐對第 1 階扭轉振態與層間變位角之影響"
                />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="min-h-[36px] rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              >
                取消
              </button>
              {activeRecordId && (
                <button
                  type="button"
                  onClick={() => void handleConfirmSave(true)}
                  className="min-h-[36px] rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 cursor-pointer"
                >
                  另存新案
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleConfirmSave(false)}
                className="min-h-[36px] rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
              >
                {activeRecordId ? '更新專案' : '儲存'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
