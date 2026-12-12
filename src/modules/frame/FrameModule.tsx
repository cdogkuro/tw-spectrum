import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckSquare,
  Compass,
  Database,
  FileDown,
  FileEdit,
  FileText,
  Layers,
  LogOut,
  Moon,
  RotateCcw,
  Save,
  Shield,
  Sun,
  TrendingUp,
  X,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import type { ContentAdminTab } from '../../components/ContentAdminModal';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import type { VersionInfoContent } from '../../config/version';
import { FrameComparisonView } from './components/FrameComparisonView';
import { FrameDiagramCanvas } from './components/FrameDiagramCanvas';
import { FrameExportWordModal } from './components/FrameExportWordModal';
import { FrameInfluenceLineView } from './components/FrameInfluenceLineView';
import { FrameParameterPanel } from './components/FrameParameterPanel';
import { FrameSavedRecordsView } from './components/FrameSavedRecordsView';
import { FrameSolutionsView } from './components/FrameSolutionsView';
import { FrameSummaryTablesView } from './components/FrameSummaryTablesView';
import { DEFAULT_FRAME_MODEL } from './data/framePresets';
import { runFrameAnalysis } from './engine/frameSolver';
import {
  DEFAULT_TRUSS_CASTIGLIANO_CONFIG,
  type TrussCastiglianoConfig,
} from './engine/trussCastiglianoSolver';
import type { InfluenceTarget } from './engine/influenceLineSolver';
import {
  type FrameDraft,
  createFrameRecordId,
  deleteFrameRecord,
  importFrameRecords,
  listFrameRecords,
  loadFrameDraft,
  loadFrameDraftFromIndexedDB,
  saveFrameDraft,
  saveFrameDraftToIndexedDB,
  saveFrameRecord,
} from './storage/frameStorage';
import { logUsageEvent } from '../../utils/usageLogger';
import {
  cloneCastiglianoConfig,
  getSavedRecordParamTags,
  type DisplacementQuery,
  type FrameModel,
  type FrameSolutionMethod,
  type SavedFrameRecord,
} from './types/frame';

type FrameActiveTab = 'diagrams' | 'solutions' | 'influence' | 'compare' | 'saved';

export interface FrameModuleProps {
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
  onRecordsChanged?: (records: SavedFrameRecord[]) => void;
}

export const FrameModule: React.FC<FrameModuleProps> = ({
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
  const [activeTab, setActiveTab] = useState<FrameActiveTab>(() => {
    const draft = loadFrameDraft();
    return draft?.activeTab ?? 'diagrams';
  });

  const [model, setModel] = useState<FrameModel>(() => {
    const draft = loadFrameDraft();
    return draft?.model ?? DEFAULT_FRAME_MODEL;
  });

  const [activeRecordId, setActiveRecordId] = useState<string | null>(() => {
    const draft = loadFrameDraft();
    return draft?.activeRecordId ?? null;
  });

  const [activeRecordName, setActiveRecordName] = useState<string>(() => {
    const draft = loadFrameDraft();
    return draft?.activeRecordName ?? '';
  });

  const { user, isAdmin, pendingRequestCount, signOut } = useAuth();
  const [savedRecords, setSavedRecords] = useState<SavedFrameRecord[]>([]);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [exportWordModalOpen, setExportWordModalOpen] = useState(false);
  const [activeInfluenceSelection, setActiveInfluenceSelection] = useState<
    { pathId: string; target: InfluenceTarget } | undefined
  >(undefined);
  const [activeSolutionMethod, setActiveSolutionMethod] = useState<FrameSolutionMethod>(() => {
    const draft = loadFrameDraft();
    return draft?.activeSolutionMethod ?? 'slope_deflection';
  });
  const [castiglianoConfig, setCastiglianoConfig] = useState<TrussCastiglianoConfig>(() => {
    const draft = loadFrameDraft();
    return cloneCastiglianoConfig(draft?.castiglianoConfig ?? DEFAULT_TRUSS_CASTIGLIANO_CONFIG);
  });
  const [configLoadToken, setConfigLoadToken] = useState(0);
  const [draftName, setDraftName] = useState('');
  const [draftNotes, setDraftNotes] = useState('');

  const initialSyncDraft = useRef<FrameDraft | null>(loadFrameDraft());
  const draftHydratedRef = useRef(false);
  const hasUserMutatedRef = useRef(false);

  // Hydrate latest auto-backup draft from IndexedDB on startup
  useEffect(() => {
    let cancelled = false;
    loadFrameDraftFromIndexedDB()
      .then((idbDraft) => {
        if (cancelled) return;
        const syncTs = initialSyncDraft.current?.updatedAt ?? 0;
        const idbTs = idbDraft?.updatedAt ?? 0;
        if (
          idbDraft &&
          !hasUserMutatedRef.current &&
          !initialRecordId &&
          (!initialSyncDraft.current || idbTs > syncTs)
        ) {
          setModel(idbDraft.model);
          setActiveRecordId(idbDraft.activeRecordId ?? null);
          setActiveRecordName(idbDraft.activeRecordName ?? '');
          if (idbDraft.castiglianoConfig) {
            setCastiglianoConfig(cloneCastiglianoConfig(idbDraft.castiglianoConfig));
            setConfigLoadToken((t) => t + 1);
          }
          if (idbDraft.activeSolutionMethod) {
            setActiveSolutionMethod(idbDraft.activeSolutionMethod);
          }
          if (idbDraft.activeTab) {
            setActiveTab(idbDraft.activeTab);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) draftHydratedRef.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, [initialRecordId]);

  // Auto-save draft (including model, custom redundants, Castigliano effects, active method & tab)
  useEffect(() => {
    if (!draftHydratedRef.current) return;
    const payload: FrameDraft = {
      model,
      activeRecordId,
      activeRecordName,
      castiglianoConfig: cloneCastiglianoConfig(castiglianoConfig),
      activeSolutionMethod,
      activeTab: activeTab === 'saved' ? undefined : activeTab,
      updatedAt: Date.now(),
    };
    saveFrameDraft(payload);
    const timer = window.setTimeout(() => {
      void saveFrameDraftToIndexedDB(payload);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [model, activeRecordId, activeRecordName, castiglianoConfig, activeSolutionMethod, activeTab]);

  // Load saved records
  useEffect(() => {
    let cancelled = false;
    listFrameRecords()
      .then((list) => {
        if (cancelled) return;
        setSavedRecords(list);
        onRecordsChanged?.(list);
        if (initialRecordId) {
          const target = list.find((r) => r.id === initialRecordId);
          if (target) {
            const clonedModel = JSON.parse(JSON.stringify(target.model)) as FrameModel;
            const restoredCfg = cloneCastiglianoConfig(target.castiglianoConfig);
            const paramTags = getSavedRecordParamTags(clonedModel, restoredCfg);
            setModel(clonedModel);
            setCastiglianoConfig(restoredCfg);
            setConfigLoadToken((t) => t + 1);
            if (target.activeSolutionMethod) {
              setActiveSolutionMethod(target.activeSolutionMethod);
            }
            setActiveRecordId(target.id);
            setActiveRecordName(target.name);
            setActiveTab(
              target.activeTab ?? (paramTags.length > 0 ? 'solutions' : 'diagrams')
            );
            showToast(
              paramTags.length > 0
                ? `已載入剛架題目「${target.name}」（含${paramTags.join('、')}）`
                : `已載入剛架題目「${target.name}」`
            );
          }
          onConsumeInitialRecord?.();
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initialRecordId, onConsumeInitialRecord, onRecordsChanged, showToast]);

  const { result, error } = useMemo(() => runFrameAnalysis(model), [model]);

  const handleModelChange = (updater: (prev: FrameModel) => FrameModel) => {
    hasUserMutatedRef.current = true;
    setModel((prev) => updater(prev));
  };

  const handleLoadPreset = (presetModel: FrameModel, presetName: string) => {
    hasUserMutatedRef.current = true;
    setModel(presetModel);
    setCastiglianoConfig(cloneCastiglianoConfig(DEFAULT_TRUSS_CASTIGLIANO_CONFIG));
    setConfigLoadToken((t) => t + 1);
    setActiveRecordId(null);
    setActiveRecordName('');
    showToast(`已載入範本「${presetName}」`);
  };

  const handleChangeDisplacementQuery = (query: DisplacementQuery) => {
    hasUserMutatedRef.current = true;
    setModel((prev) => ({ ...prev, displacementQuery: query }));
  };

  const handleChangeCustomRedundants = (customRedundantIds: string[] | undefined) => {
    hasUserMutatedRef.current = true;
    setModel((prev) => ({
      ...prev,
      customRedundantIds:
        customRedundantIds && customRedundantIds.length > 0 ? customRedundantIds : undefined,
    }));
  };

  const handleResetDefaults = () => {
    hasUserMutatedRef.current = true;
    setModel(DEFAULT_FRAME_MODEL);
    setCastiglianoConfig(cloneCastiglianoConfig(DEFAULT_TRUSS_CASTIGLIANO_CONFIG));
    setConfigLoadToken((t) => t + 1);
    setActiveRecordId(null);
    setActiveRecordName('');
    showToast('已重設為預設平面剛架題目');
  };

  const openSaveModal = () => {
    const existing = savedRecords.find((r) => r.id === activeRecordId);
    setDraftName(activeRecordName || model.title || '平面剛架題目');
    setDraftNotes(existing?.notes ?? model.description ?? '');
    setSaveModalOpen(true);
  };

  const currentParamTags = useMemo(
    () => getSavedRecordParamTags(model, castiglianoConfig),
    [model, castiglianoConfig]
  );

  const handleConfirmSave = async (asNew: boolean) => {
    const name = draftName.trim() || model.title || '平面剛架題目';
    const now = Date.now();
    const existing =
      !asNew && activeRecordId ? savedRecords.find((r) => r.id === activeRecordId) : undefined;
    const id = existing ? existing.id : createFrameRecordId();
    const maxMoment = result
      ? Math.max(
          ...result.members.map((m) =>
            Math.max(Math.abs(m.maxPosM.value), Math.abs(m.maxNegM.value))
          ),
          0
        )
      : 0;

    const clonedModel = JSON.parse(JSON.stringify({ ...model, title: name })) as FrameModel;
    const clonedCastigliano = cloneCastiglianoConfig(castiglianoConfig);
    const paramTags = getSavedRecordParamTags(clonedModel, clonedCastigliano);
    const savedTab: 'diagrams' | 'solutions' | 'influence' | 'compare' =
      activeTab === 'saved' ? 'diagrams' : activeTab;

    const record: SavedFrameRecord = {
      id,
      name,
      notes: draftNotes.trim() || undefined,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      model: clonedModel,
      castiglianoConfig: clonedCastigliano,
      activeSolutionMethod,
      activeTab: savedTab,
      summary: {
        nodeCount: model.nodes.length,
        memberCount: model.members.length,
        indeterminacy: result?.staticCheck.staticIndeterminacy ?? 0,
        maxMoment,
        unitSystem: model.unitSystem,
        paramTags,
      },
    };
    await saveFrameRecord(record);
    void logUsageEvent({
      action: 'save_record',
      moduleId: 'frame',
      detail: `${existing ? '更新' : '儲存'}結構題目：${name}`,
    });
    const updatedList = await listFrameRecords();
    setSavedRecords(updatedList);
    onRecordsChanged?.(updatedList);
    setActiveRecordId(id);
    setActiveRecordName(name);
    setSaveModalOpen(false);
    showToast(
      paramTags.length > 0
        ? `${existing ? '已更新' : '已儲存'}題目「${name}」（含${paramTags.join('、')}）`
        : existing
          ? `已更新剛架題目「${name}」`
          : `已儲存剛架題目「${name}」`
    );
  };

  const handleLoadRecord = (record: SavedFrameRecord) => {
    hasUserMutatedRef.current = true;
    const clonedModel = JSON.parse(JSON.stringify(record.model)) as FrameModel;
    const restoredCfg = cloneCastiglianoConfig(record.castiglianoConfig);
    const paramTags = getSavedRecordParamTags(clonedModel, restoredCfg);
    setModel(clonedModel);
    setCastiglianoConfig(restoredCfg);
    setConfigLoadToken((t) => t + 1);
    if (record.activeSolutionMethod) {
      setActiveSolutionMethod(record.activeSolutionMethod);
    }
    setActiveRecordId(record.id);
    setActiveRecordName(record.name);
    setActiveTab(record.activeTab ?? (paramTags.length > 0 ? 'solutions' : 'diagrams'));
    showToast(
      paramTags.length > 0
        ? `已載入題目「${record.name}」（已還原${paramTags.join('、')}）`
        : `已載入剛架題目「${record.name}」`
    );
  };

  const handleDeleteRecord = async (id: string) => {
    await deleteFrameRecord(id);
    const updatedList = await listFrameRecords();
    setSavedRecords(updatedList);
    onRecordsChanged?.(updatedList);
    if (activeRecordId === id) {
      setActiveRecordId(null);
      setActiveRecordName('');
    }
    showToast('已刪除該筆剛架題目');
  };

  const handleImportRecords = async (records: SavedFrameRecord[]) => {
    await importFrameRecords(records);
    const updatedList = await listFrameRecords();
    setSavedRecords(updatedList);
    onRecordsChanged?.(updatedList);
  };

  return (
    <>
      {/* Top Bar Contract: 3 clean single-line zones */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 pt-safe px-safe backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6">
          {/* Zone 1: Back to Portal + Title + Version */}
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onBackHome}
              title="返回主頁選單"
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-sky-700 dark:hover:bg-sky-950/60 dark:hover:text-sky-300 whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span>主頁</span>
            </button>
            <span className="hidden text-slate-300 sm:inline dark:text-slate-700" aria-hidden="true">
              /
            </span>
            <span className="min-w-0 truncate text-sm font-bold tracking-tight text-slate-950 sm:text-base dark:text-white">
              平面結構學解題系統
            </span>
            <button
              type="button"
              onClick={onOpenVersionModal}
              title={`目前版本 ${versionInfo.currentVersion}（點擊檢視版本紀錄）`}
              className="shrink-0 font-mono text-xs font-semibold text-slate-500 underline-offset-4 transition-colors hover:text-blue-700 hover:underline dark:text-slate-400 dark:hover:text-sky-300 whitespace-nowrap"
            >
              {versionInfo.currentVersion}
            </button>
          </div>

          {/* Zone 2: Desktop Navigation Tabs */}
          <nav className="hidden items-center gap-5 text-sm font-medium md:flex">
            {(
              [
                { id: 'diagrams', label: '內力與變位圖' },
                { id: 'solutions', label: '考題詳解（12法）' },
                { id: 'influence', label: '影響線分析' },
                { id: 'compare', label: '方法對照檢核' },
                { id: 'saved', label: `已儲存題庫（${savedRecords.length}）` },
              ] as Array<{ id: FrameActiveTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[40px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 ${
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
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:bg-sky-600 dark:hover:bg-sky-500 whitespace-nowrap shrink-0"
            >
              <Save className="h-4 w-4 shrink-0" />
              <span>儲存題目</span>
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
            <span className="font-mono">
              {model.nodes.length} 節點 / {model.members.length} 桿件
            </span>
            {result && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">
                  靜不定度 r = {result.staticCheck.staticIndeterminacy}
                  {model.ignoreAxialDeformation && result.staticCheck.axialIndeterminacy > 0
                    ? '（不計軸向）'
                    : ''}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {result.staticCheck.swayModeCount === 0
                    ? '無側移'
                    : `有側移（${result.staticCheck.swayModeCount} 模態）`}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setExportWordModalOpen(true)}
              disabled={!result}
              title="匯出高解析度結構學計算書（Word .docx / PDF .pdf，含內力圖與影響線）"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-50 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:bg-sky-900/60 whitespace-nowrap cursor-pointer"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>匯出 Word / PDF</span>
            </button>

            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>重設題目</span>
            </button>

            <button
              type="button"
              onClick={onToggleDark}
              aria-label={isDark ? '切換為淺色模式' : '切換為深色模式'}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-slate-500" />}
              <span>{isDark ? '淺色' : '深色'}</span>
            </button>

            <button
              type="button"
              onClick={onExportManual}
              disabled={exportingManual}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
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
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
                >
                  <FileEdit className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                  <span>說明後台</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenAllowlistModal}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 whitespace-nowrap"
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
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>登出</span>
              </button>
            )}
          </div>
        </div>

        {/* Main Content Area */}
        {activeTab === 'saved' ? (
          <FrameSavedRecordsView
            records={savedRecords}
            activeRecordId={activeRecordId}
            onLoad={handleLoadRecord}
            onDelete={(id) => void handleDeleteRecord(id)}
            onImport={handleImportRecords}
            onToast={showToast}
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[360px_minmax(0,1fr)] xl:grid-cols-[390px_minmax(0,1fr)]">
            <aside className="no-print">
              <FrameParameterPanel
                model={model}
                onChange={handleModelChange}
                onLoadPreset={handleLoadPreset}
              />
            </aside>

            <section className="min-w-0 space-y-5">
              {activeTab === 'diagrams' ? (
                <>
                  <FrameDiagramCanvas
                    result={result}
                    model={model}
                    error={error}
                    isDark={isDark}
                    onChangeModel={handleModelChange}
                  />
                  {result && <FrameSummaryTablesView result={result} />}
                </>
              ) : error ? (
                <div className="flex items-start gap-3 rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
                  <div>
                    <div className="font-bold">結構模型無法求解</div>
                    <p className="mt-1">{error}</p>
                  </div>
                </div>
              ) : result ? (
                activeTab === 'solutions' ? (
                  <FrameSolutionsView
                    result={result}
                    onChangeDisplacementQuery={handleChangeDisplacementQuery}
                    onChangeCustomRedundants={handleChangeCustomRedundants}
                    activeMethod={activeSolutionMethod}
                    onChangeActiveMethod={setActiveSolutionMethod}
                    castiglianoConfig={castiglianoConfig}
                    onChangeCastiglianoConfig={setCastiglianoConfig}
                    configLoadToken={configLoadToken}
                  />
                ) : activeTab === 'influence' ? (
                  <FrameInfluenceLineView
                    result={result}
                    onSelectionChange={setActiveInfluenceSelection}
                  />
                ) : (
                  <FrameComparisonView result={result} />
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
        <div className="grid grid-cols-5">
          {(
            [
              { id: 'diagrams', label: '內力變位', Icon: Layers },
              { id: 'solutions', label: '12法詳解', Icon: FileText },
              { id: 'influence', label: '影響線', Icon: TrendingUp },
              { id: 'compare', label: '對照檢核', Icon: CheckSquare },
              { id: 'saved', label: '題庫', Icon: Database },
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

      {/* Save Problem Modal */}
      {saveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setSaveModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="frame-save-modal-title"
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Compass className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                <h3
                  id="frame-save-modal-title"
                  className="text-sm font-bold text-slate-950 dark:text-white"
                >
                  儲存平面剛架題目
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
                  題目名稱
                </label>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  placeholder="例如：112 土木技師結構學第 2 題"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                  題目備註（選填）
                </label>
                <textarea
                  rows={3}
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  placeholder="例如：有側移門型剛架，比較傾角變位法與綜合彎矩分配法"
                />
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  本次將完整儲存以下參數：
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <span className="rounded bg-white px-1.5 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700">
                    幾何／支承／載重／EI・EA
                  </span>
                  <span className="rounded bg-white px-1.5 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700">
                    目前解法與檢視頁籤
                  </span>
                  {currentParamTags.length > 0 ? (
                    currentParamTags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-700 ring-1 ring-blue-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800"
                      >
                        {tag}
                      </span>
                    ))
                  ) : (
                    <span className="text-slate-400 dark:text-slate-500">
                      （未額外設定溫差／桿差／支承位移／自訂贅力）
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="min-h-[36px] rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                取消
              </button>
              {activeRecordId && (
                <button
                  type="button"
                  onClick={() => void handleConfirmSave(true)}
                  className="min-h-[36px] rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
                >
                  另存新題
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleConfirmSave(false)}
                className="min-h-[36px] rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                {activeRecordId ? '更新題目' : '儲存'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Export Word / PDF Calculation Book Modal */}
      {result && (
        <FrameExportWordModal
          isOpen={exportWordModalOpen}
          onClose={() => setExportWordModalOpen(false)}
          result={result}
          activeMethod={activeSolutionMethod}
          castiglianoConfig={castiglianoConfig}
          activeInfluenceSelection={activeInfluenceSelection}
          defaultTitle={activeRecordName || model.title || '平面結構學解答'}
          onExportSuccess={(fileName) => showToast(`已匯出高解析計算書「${fileName}」`)}
        />
      )}
    </>
  );
};
